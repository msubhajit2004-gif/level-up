"""
Builds apps/web/src/demo/foods.json: a compact, deterministic subset of the REAL USDA SR Legacy foods already committed in
supabase/seed/foods/*.sql. Demo mode searches and logs these exact entries, so no nutrition number in the demo is invented.

    python apps/web/scripts/build-demo-foods.py
"""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[3]
seed_dir = root / "supabase" / "seed" / "foods"
out = root / "apps" / "web" / "src" / "demo" / "foods.json"

LINE = re.compile(r"\((\d+), '((?:[^']|'')*)', (?:'((?:[^']|'')*)'|null), ([\d.]+), ([\d.]+), ([\d.]+), ([\d.]+), ([\d.]+|null),")

# Whole-food categories only. Branded and prepared categories (baked goods, snacks, fast food, baby food, meals...) are left out.
CATEGORIES = {
    "Dairy and Egg Products", "Poultry Products", "Beef Products", "Pork Products", "Lamb, Veal, and Game Products",
    "Finfish and Shellfish Products", "Fruits and Fruit Juices", "Vegetables and Vegetable Products",
    "Cereal Grains and Pasta", "Legumes and Legume Products", "Nut and Seed Products", "Fats and Oils", "Spices and Herbs",
}
# A few staples that live in categories we otherwise skip.
EXTRA_PREFIXES = ("Bread, whole-wheat", "Bread, white, commercially", "Cereals, oats, regular", "Tortillas, ready-to-bake", "Beverages, almond milk")

foods = []
for f in sorted(seed_dir.glob("*_foods.sql")):
    for line in f.read_text(encoding="utf8").splitlines():
        if not line.startswith("("):
            continue
        m = LINE.match(line)
        if not m:
            continue
        fid, desc, cat, kcal, protein, carbs, fat, fiber = m.groups()
        desc = desc.replace("''", "'")
        cat = (cat or "").replace("''", "'")
        keep = (cat in CATEGORIES and len(desc) <= 85 and desc.count(",") <= 6) or desc.startswith(EXTRA_PREFIXES)
        if keep:
            foods.append([int(fid), desc, cat, float(kcal), float(protein), float(carbs), float(fat), None if fiber == "null" else float(fiber)])

foods.sort(key=lambda r: r[0])
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(foods, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
print(f"{len(foods)} foods, {out.stat().st_size // 1024} KB -> {out}")
