"""Builds the bundled Indian food data from the Anuvaad INDB 2024.11 workbook.

    python apps/web/scripts/build-indian-foods.py "path/to/Anuvaad_INDB_2024.11.xlsx"

Writes:
  apps/web/src/demo/indian-foods.json              the app's bundled data (works offline)
  supabase/seed/foods-indian/001_indian_foods.sql  the same rows for a real Supabase database (additive: no migration)

Every value is copied from the workbook per 100 g. Nothing is estimated here except two derived fields, both documented:
  * category: the workbook has none, so it is derived from keywords in the food name (rules below).
  * serving grams: the workbook gives nutrients per serving AND per 100 g, so grams = serving energy / energy per 100 g * 100
    (falling back to carbs, protein or fat when energy is 0). Servings that cannot be derived are left out.
The ids are stable: ASC 9,100,000 + n; BFP 9,200,000 + n; OSR 9,300,000 + n (n is the number in the workbook's food_code).
"""
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[3]
SOURCE = "Anuvaad INDB 2024.11"
BASE = {"ASC": 9_100_000, "BFP": 9_200_000, "OSR": 9_300_000}

# First matching rule wins, so the order matters. Words are matched against the lower-cased food name.
RULES = [
    ("Beverages", r"\b(tea|chai|coffee|lassi|buttermilk|chaas|juice|shake|smoothie|sharbat|sherbet|lemonade|nimbu pani|milk\b|badam milk|kahwa|cola|soda|water|jaljeera|thandai|cocoa|horlicks|bournvita|drink|cooler|punch|mocktail|cocktail|gin)"),
    ("Soups", r"\b(soup|shorba|rasam|saaru)\b"),
    ("Chutneys, sauces & pickles", r"(chutney|pickle|achar|sauce|ketchup|dip\b|thokku|podi\b|masala powder|chat masala|garam masala|spice mix|dressing|mayonnaise|jam\b|spread)"),
    ("Salads & raita", r"\b(salad|raita|kachumber|koshimbir|pachadi)\b"),
    ("Sweets & desserts", r"(halwa|halva|kheer|payasam|ladoo|laddu|laddoo|barfi|burfi|jalebi|gulab jamun|rasgulla|rasmalai|peda|sandesh|mithai|kulfi|ice cream|pudding|cake|brownie|cookie|pastry|custard|mousse|sheera|shrikhand|rabri|gajar ka|sweet|dessert|doughnut|donut|cupcake|tart|pie\b|payas|modak|mysore pak|ghevar|sooji ka|chikki|toffee|candy|chocolate|badusha|imarti|malpua|phirni|falooda|souffle|gateau|icing|tukre|murki|mal pua|malpua|gunjia|ghujia|charlotte|gulab|meetha|sooji)"),
    ("Biscuits & bakery", r"(biscuit|bread\b|bun\b|toast|rusk|cracker|muffin|pav\b|bagel|croissant|sandwich|burger|pizza|wafer|pasta|noodle|macaroni|spaghetti|cereal|cornflakes|oats)"),
    ("Breakfast & porridge", r"(porridge|daliya|dalia|oatmeal|flakes|muesli|granola|semiya|seviyan|vermicelli)"),
    ("Rice & biryani", r"(biryani|biriyani|pulao|pulav|khichdi|khichri|\brice\b|bhat\b|fried rice|poha|upma|tehri|bisi bele)"),
    ("Breads & rotis", r"(roti|chapati|chapatti|paratha|parantha|naan|kulcha|puri\b|poori|bhatura|phulka|thepla|dosa|dosai|idli|uttapam|appam|paniyaram|chilla|cheela|pancake|rumali|bhakri|luchi|missi|bajra|appe\b)"),
    ("Dal & legumes", r"(dal\b|daal|dhal|sambar|sambhar|rajma|chole|chana|chhole|lobia|moong|masoor|toor|urad|kadhi|usal|usli|sundal|legume|lentil|beans?\b|hummus|falafel|soya|soy\b)"),
    ("Eggs, meat & fish", r"(egg|omelette|omelet|chicken|mutton|lamb|fish|prawn|shrimp|keema|kebab|kabab|tikka|tandoori|crab|beef|pork|sausage|salmon|tuna|meat|murgh|gosht|machli|macher|seekh|korma)"),
    ("Paneer & dairy", r"(paneer|cheese|curd|yogurt|yoghurt|dahi|khoa|khoya|malai|butter\b|ghee|cream|milk)"),
    ("Snacks & fried items", r"(samosa|pakora|pakoda|bhajiya|bhaji|vada|wada|bonda|kachori|chaat|chat\b|bhel|papdi|dhokla|khandvi|mathri|namkeen|chips|fries|cutlet|tikki|roll\b|momo|spring roll|nuggets|popcorn|murukku|chakli|sev\b|puff|farsan|fafda|patra|handvo|pani puri|golgappa|dabeli|vada pav|bhujia|mixture|makhana|papad)"),
    ("Curries & vegetables", r"(curry|sabzi|sabji|masala|korma|aloo|gobi|bhindi|baingan|palak|saag|matar|mushroom|kofta|bhurji|dum |kadai|karahi|jalfrezi|do pyaza|bharta|poriyal|thoran|kootu|avial|stew|korma|vegetable|veg\b|potato|brinjal|spinach|cabbage|cauliflower|carrot|tomato|pumpkin|gourd|lauki|tinda|karela|capsicum|okra|peas|corn|drumstick|jackfruit|raw banana|yam|colocasia|arbi|beetroot|radish)"),
    ("Fruits & nuts", r"(apple|banana|mango|orange|grape|papaya|guava|pomegranate|melon|watermelon|pineapple|litchi|lychee|strawberry|berry|berries|fruit|almond|cashew|walnut|pistachio|raisin|date\b|dates|fig\b|peanut|nut\b|nuts|seed)"),
]
FALLBACK = "Other"


def categorise(name: str) -> str:
    n = name.lower()
    for cat, pat in RULES:
        if re.search(pat, n):
            return cat
    return FALLBACK


def r2(v):
    return None if v is None else round(float(v), 2)


def main(xlsx: str) -> None:
    ws = openpyxl.load_workbook(xlsx, read_only=True).active
    rows = list(ws.iter_rows(values_only=True))
    head = rows[0]
    out, skipped = [], []
    for raw in rows[1:]:
        d = dict(zip(head, raw))
        code = str(d["food_code"]).strip()
        m = re.fullmatch(r"([A-Z]+)(\d+)", code)
        name = re.sub(r"\s+", " ", str(d["food_name"] or "")).strip()
        try:
            kcal, p, c, f = (float(d[k]) for k in ("energy_kcal", "protein_g", "carb_g", "fat_g"))
        except (TypeError, ValueError):
            skipped.append((code, "missing core nutrient"))
            continue
        # The foods table only allows values the app can use (see migration 0004): skip anything outside it instead of clamping.
        if not m or m.group(1) not in BASE or not name or not (0 <= kcal <= 950 and 0 <= p <= 100 and 0 <= c <= 100 and 0 <= f <= 100):
            skipped.append((code, "outside the allowed ranges"))
            continue
        fiber = d.get("fibre_g")
        # Serving size in grams from the ratio of per-serving to per-100 g values.
        grams = None
        for per100, per_srv in (("energy_kcal", "unit_serving_energy_kcal"), ("carb_g", "unit_serving_carb_g"), ("protein_g", "unit_serving_protein_g"), ("fat_g", "unit_serving_fat_g")):
            a, b = d.get(per100), d.get(per_srv)
            if a and b and float(a) > 1:
                grams = float(b) / float(a) * 100
                break
        unit = str(d.get("servings_unit") or "").strip().lower()
        serving = [unit or "serving", round(grams)] if grams and 5 <= grams <= 1500 else None
        extras = {k: r2(d.get(k)) for k in ("freesugar_g", "sodium_mg", "calcium_mg", "iron_mg", "potassium_mg", "cholesterol_mg", "vitc_mg")}
        out.append({
            "id": BASE[m.group(1)] + int(m.group(2)),
            "name": name,
            "category": categorise(name),
            "kcal": r2(kcal), "protein": r2(p), "carbs": r2(c), "fat": r2(f), "fiber": r2(fiber),
            "serving": serving,
            "extras": extras,
            "code": code,
        })
    ids = [o["id"] for o in out]
    assert len(ids) == len(set(ids)), "duplicate ids"
    out.sort(key=lambda o: o["id"])

    # Compact rows keep the bundle small: [id, name, category, kcal, protein, carbs, fat, fiber, servingUnit, servingG,
    #                                      freeSugar g, sodium mg, calcium mg, iron mg, potassium mg, cholesterol mg, vitC mg]
    compact = [
        [o["id"], o["name"], o["category"], o["kcal"], o["protein"], o["carbs"], o["fat"], o["fiber"],
         o["serving"][0] if o["serving"] else None, o["serving"][1] if o["serving"] else None,
         *[o["extras"][k] for k in ("freesugar_g", "sodium_mg", "calcium_mg", "iron_mg", "potassium_mg", "cholesterol_mg", "vitc_mg")]]
        for o in out
    ]
    (ROOT / "apps/web/src/demo/indian-foods.json").write_text(json.dumps(compact, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    q = lambda s: "'" + s.replace("'", "''") + "'"
    num = lambda v: "null" if v is None else repr(v)
    lines = [
        f"-- {SOURCE} (Anuvaad, Indian Nutrient Database). Per 100 g. Generated by apps/web/scripts/build-indian-foods.py; do not edit.",
        "-- Additive seed: safe to re-run (existing rows are left alone). Categories are derived from the food name.",
        "insert into public.foods (fdc_id, description, category, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source) values",
    ]
    vals = [f"({o['id']}, {q(o['name'])}, {q(o['category'])}, {num(o['kcal'])}, {num(o['protein'])}, {num(o['carbs'])}, {num(o['fat'])}, {num(o['fiber'])}, {q(SOURCE)})" for o in out]
    lines.append(",\n".join(vals) + "\non conflict (fdc_id) do nothing;")
    seed = ROOT / "supabase/seed/foods-indian"
    seed.mkdir(parents=True, exist_ok=True)
    (seed / "001_indian_foods.sql").write_text("\n".join(lines) + "\n", encoding="utf-8")

    cats = {}
    for o in out:
        cats[o["category"]] = cats.get(o["category"], 0) + 1
    print(f"{len(out)} foods written, {len(skipped)} skipped {skipped[:5]}")
    print("with serving:", sum(1 for o in out if o["serving"]))
    for k, v in sorted(cats.items(), key=lambda kv: -kv[1]):
        print(f"  {v:4d}  {k}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path.home() / "Downloads" / "Anuvaad_INDB_2024.11.xlsx"))
