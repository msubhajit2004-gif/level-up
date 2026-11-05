#!/usr/bin/env node
/**
 * Builds the foods seed from the USDA FoodData Central "SR Legacy" CSV archive (public domain, CC0).
 *
 *   node supabase/seed/build-foods.mjs <path/to/sr_legacy.zip> [outDir=supabase/seed/foods]
 *
 * The archive is treated as untrusted data: it is read and decompressed IN MEMORY only (nothing is
 * extracted to disk, nothing from it is executed). Output is deterministic (sorted by fdc_id), so
 * re-running on the same archive produces byte-identical files.
 *
 * Source: https://fdc.nal.usda.gov/download-datasets  (SR Legacy, April 2018)
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "csv-parse/sync";
import { unzipSync, strFromU8 } from "fflate";

const CHUNK = 1000;
const SOURCE = "USDA FoodData Central SR Legacy (2018-04)";

// Nutrients are looked up by (name, unit) in the archive's own nutrient.csv, never by hard-coded id.
const WANTED = {
  kcal: { name: "Energy", unit: "KCAL" },
  protein: { name: "Protein", unit: "G" },
  fat: { name: "Total lipid (fat)", unit: "G" },
  carbs: { name: "Carbohydrate, by difference", unit: "G" },
  fiber: { name: "Fiber, total dietary", unit: "G" },
};

const [zipArg, outArg] = process.argv.slice(2);
if (!zipArg) {
  console.error("usage: build-foods.mjs <sr_legacy.zip> [outDir]");
  process.exit(2);
}
const zipPath = resolve(zipArg);
const outDir = resolve(outArg ?? join(import.meta.dirname, "foods"));

const zipBytes = readFileSync(zipPath);
const sha = createHash("sha256").update(zipBytes).digest("hex");
const wantedFiles = new Set(["food.csv", "food_nutrient.csv", "nutrient.csv", "food_category.csv"]);
const files = unzipSync(new Uint8Array(zipBytes), {
  filter: (f) => wantedFiles.has(f.name.split("/").pop()),
});
const text = (name) => {
  const key = Object.keys(files).find((k) => k.split("/").pop() === name);
  if (!key) throw new Error(`archive is missing ${name}`);
  return strFromU8(files[key]);
};
const csv = (name) => parse(text(name), { columns: true, skip_empty_lines: true, bom: true });

// ---- resolve nutrient ids by name + unit; each must match exactly one row
const nutrients = csv("nutrient.csv");
const idOf = {};
for (const [key, w] of Object.entries(WANTED)) {
  const hits = nutrients.filter((n) => n.name === w.name && n.unit_name === w.unit);
  if (hits.length !== 1) throw new Error(`expected exactly one nutrient "${w.name}" (${w.unit}), found ${hits.length}`);
  idOf[key] = hits[0].id;
}
const keyById = new Map(Object.entries(idOf).map(([k, v]) => [v, k]));

// ---- categories and foods
const categories = new Map(csv("food_category.csv").map((c) => [c.id, c.description]));
const foods = new Map();
for (const f of csv("food.csv")) {
  if (f.data_type !== "sr_legacy_food") continue;
  foods.set(f.fdc_id, { fdc_id: Number(f.fdc_id), description: f.description.trim(), category: categories.get(f.food_category_id) ?? null });
}

// ---- nutrient amounts per food (per 100 g in FDC); keep null when absent, never default to 0
for (const row of csv("food_nutrient.csv")) {
  const key = keyById.get(row.nutrient_id);
  if (!key) continue;
  const food = foods.get(row.fdc_id);
  if (!food || row.amount === "") continue;
  const amount = Number(row.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`bad amount for fdc_id ${row.fdc_id}: ${row.amount}`);
  food[key] = amount;
}

// ---- keep foods that have all four core values; fiber may be null
const core = ["kcal", "protein", "carbs", "fat"];
const kept = [...foods.values()].filter((f) => core.every((k) => typeof f[k] === "number")).sort((a, b) => a.fdc_id - b.fdc_id);
const skipped = foods.size - kept.length;
if (kept.length < 5000) throw new Error(`only ${kept.length} usable foods; the archive layout may have changed`);

// ---- sanity: report (never filter on) how far energy is from 4P+4C+9F
const dev = kept.map((f) => (f.kcal > 0 ? Math.abs(f.kcal - (4 * f.protein + 4 * f.carbs + 9 * f.fat)) / f.kcal : 0));
dev.sort((a, b) => a - b);
const pct = (p) => Number(dev[Math.floor((dev.length - 1) * p)].toFixed(3));
const stats = { within10pct: Number((dev.filter((d) => d <= 0.1).length / dev.length).toFixed(3)), p50: pct(0.5), p90: pct(0.9), p99: pct(0.99) };
const bad = kept.filter((f) => f.kcal > 950 || f.protein > 100 || f.carbs > 100 || f.fat > 100 || f.protein + f.carbs + f.fat > 105);
if (bad.length) throw new Error(`implausible per-100g values, e.g. ${bad[0].description}`);

// ---- emit chunked, idempotent SQL
const esc = (s) => (s == null ? "null" : `'${String(s).replace(/'/g, "''")}'`);
const num = (n) => (n == null ? "null" : String(n));
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const written = [];
for (let i = 0; i * CHUNK < kept.length; i++) {
  const rows = kept.slice(i * CHUNK, (i + 1) * CHUNK).map(
    (f) => `(${f.fdc_id}, ${esc(f.description)}, ${esc(f.category)}, ${num(f.kcal)}, ${num(f.protein)}, ${num(f.carbs)}, ${num(f.fat)}, ${num(f.fiber)}, ${esc(SOURCE)})`,
  );
  const name = `${String(i + 1).padStart(3, "0")}_foods.sql`;
  writeFileSync(
    join(outDir, name),
    `-- ${SOURCE}. Public domain (CC0). Generated by build-foods.mjs; do not edit.\n` +
      `insert into public.foods (fdc_id, description, category, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source) values\n` +
      rows.join(",\n") +
      `\non conflict (fdc_id) do nothing;\n`,
  );
  written.push(name);
}
writeFileSync(
  join(outDir, "manifest.json"),
  JSON.stringify({ source: SOURCE, archiveSha256: sha, nutrientIds: idOf, foods: kept.length, skippedMissingCoreNutrient: skipped, atwaterDeviation: stats, files: written }, null, 2) + "\n",
);
console.log(`wrote ${written.length} files, ${kept.length} foods (skipped ${skipped} lacking a core nutrient)`);
console.log("nutrient ids:", idOf, "| energy vs 4/4/9 deviation:", stats);
console.log("stale files in outDir:", readdirSync(outDir).filter((f) => !written.includes(f) && f !== "manifest.json").length);
