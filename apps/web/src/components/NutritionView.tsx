"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  MEAL_LABELS,
  MEAL_TYPES,
  addMeal,
  calorieProgress,
  deleteMeal,
  deleteMealPhoto,
  macroEnergyShare,
  scaleNutrition,
  setCalorieGoal,
  sumNutrition,
  updateMeal,
  uploadMealPhoto,
  validateCalorieGoal,
  validateGrams,
  validatePhoto,
  addDays,
  type Food,
  type MealType,
} from "@levelup/shared";
import { Card, Empty, PageTitle } from "@/components/ui";
import { MacroBar, Ring } from "@/components/charts";
import { TodayRings } from "@/components/TodayRings";
import { fmtDay } from "@/lib/format";
import {
  useAction,
  useDashboard,
  useDebounced,
  useIndianFoodCount,
  useFoodDetails,
  useFoodSearch,
  useIndianCategories,
  useMealPhotos,
  useMeals,
  useSupabase,
  useToday,
} from "@/lib/hooks";

const n1 = (n: number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 1 });

/** Colour-coded per-100 g macros, used in search results and the picked-food summary. */
function MacroChips({ kcal, p, c, f }: { kcal: number; p: number; c: number; f: number }) {
  return (
    <span className="num flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
      <span className="font-semibold text-white">{n1(kcal)} kcal</span>
      <span className="text-neon-300">P {n1(p)}</span>
      <span className="text-sky-300">C {n1(c)}</span>
      <span className="text-amber-300">F {n1(f)}</span>
    </span>
  );
}

export function NutritionView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);
  const foodCount = useIndianFoodCount();
  const dash = useDashboard(userId);
  const [dayOverride, setDayOverride] = useState("");
  const day = dayOverride || today;
  const meals = useMeals(userId, day);
  const photos = useMealPhotos(userId, day);
  const searchRef = useRef<HTMLInputElement>(null);

  const [term, setTerm] = useState("");
  const debounced = useDebounced(term, 300);
  const [category, setCategory] = useState<string | null>(null);
  const search = useFoodSearch(debounced, category);
  const categories = useIndianCategories();
  const [picked, setPicked] = useState<Food | null>(null);
  const details = useFoodDetails(picked?.fdc_id ?? null);
  const [grams, setGrams] = useState("100");
  /** What the person is typing in the custom servings box; null means "show the servings worked out from the grams". */
  const [servingsText, setServingsText] = useState<string | null>(null);
  const [mealType, setMealType] = useState<MealType>("lunch");
  const [addErr, setAddErr] = useState<string | null>(null);

  const [editId, setEditId] = useState<string | null>(null);
  const [editGrams, setEditGrams] = useState("");
  const [goalInput, setGoalInput] = useState("");
  const [goalErr, setGoalErr] = useState<string | null>(null);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [photoMeal, setPhotoMeal] = useState<MealType | "">("");
  const [fileKey, setFileKey] = useState(0);

  const add = useAction(
    (v: { day: string; mealType: MealType; foodId: number; grams: number }) => addMeal(supabase, userId, v),
    () => {
      setPicked(null);
      setTerm("");
      return "Added to your log";
    },
  );
  const edit = useAction(
    (v: { id: string; grams: number }) => updateMeal(supabase, v.id, { grams: v.grams }),
    () => {
      setEditId(null);
      return "Amount updated";
    },
  );
  const del = useAction((id: string) => deleteMeal(supabase, id), () => ({ kind: "info" as const, message: "Entry removed" }));
  const goal = useAction(
    (kcal: number | null) => setCalorieGoal(supabase, userId, kcal),
    (_r, kcal) => {
      setGoalInput("");
      return kcal == null ? "Calorie goal cleared" : "Calorie goal saved";
    },
  );
  const upload = useAction(
    (v: { file: File; day: string; meal: MealType | null }) =>
      uploadMealPhoto(supabase, userId, { day: v.day, data: v.file, contentType: v.file.type, mealType: v.meal }),
    () => {
      setFileKey((k) => k + 1);
      return "Photo saved privately";
    },
  );
  const delPhoto = useAction((p: { id: string; storage_path: string }) => deleteMealPhoto(supabase, p), () => ({ kind: "info" as const, message: "Photo deleted" }));

  if (!today || !day) return <p className="text-white/65">Loading…</p>;

  const rows = meals.data ?? [];
  const totals = sumNutrition(rows);
  const calGoal = dash.data?.profile?.daily_calorie_goal ?? null;
  const share = macroEnergyShare(totals);
  const preview = picked && validateGrams(grams).value ? scaleNutrition(picked, Number(validateGrams(grams).value)) : null;
  // Live feedback on the amount: an invalid value is explained as you type, and a value with more than one decimal is shown as it will be stored (0.1 g).
  const typed = validateGrams(grams);
  const typedRaw = Number(grams.replace(",", "."));
  const amountNote =
    grams.trim() === "" ? null
    : typed.error ? { isError: true, text: typed.error }
    : Math.abs(typedRaw - typed.value!) > 1e-9 ? { isError: false, text: `Amounts are stored to 0.1 g, so ${grams.trim()} g will be saved as ${n1(typed.value!)} g.` }
    : null;
  // The custom servings box shows how many servings the current grams are (to 2 decimals), unless the person is typing in it.
  const servingG = details.data?.serving?.grams;
  const servingsFromGrams = servingG && typed.value != null ? String(Math.round((typed.value / servingG) * 100) / 100) : "";
  const isToday = day === today;
  const calPct = calGoal ? calorieProgress(totals.kcal, calGoal) : 0;

  function submitAdd(e: FormEvent) {
    e.preventDefault();
    const g = validateGrams(grams);
    setAddErr(g.error);
    if (picked && g.value != null) add.mutate({ day: day!, mealType, foodId: picked.fdc_id, grams: g.value });
  }
  function submitGoal(e: FormEvent) {
    e.preventDefault();
    const r = validateCalorieGoal(goalInput);
    setGoalErr(r.error);
    if (r.value != null) goal.mutate(r.value);
  }
  /** "Add" on a meal category: aim the next food at that meal and jump to the search box. */
  function addTo(m: MealType) {
    setMealType(m);
    searchRef.current?.focus();
    searchRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <>
      <PageTitle title="Nutrition" subtitle="Meals, calories and macros (Indian Nutrient Databank, INDB)." />

      {foodCount.data === 0 && (
        <p className="mb-4 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-yellow-200" role="alert">
          The INDB food database has not been imported yet, so foods cannot be logged. Run <code>supabase/seed/foods-indian/001_indian_foods.sql</code> once in the
          Supabase SQL editor (see the README).
        </p>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button className="btn-ghost !px-4" onClick={() => setDayOverride(addDays(day, -1))} aria-label="Previous day">‹</button>
        <input type="date" className="input !w-auto min-w-0 flex-1 sm:flex-none" value={day} max={today} onChange={(e) => e.target.value && setDayOverride(e.target.value)} aria-label="Day" />
        <button className="btn-ghost !px-4" disabled={isToday} onClick={() => setDayOverride(addDays(day, 1))} aria-label="Next day">›</button>
        {!isToday && <button className="btn-ghost" onClick={() => setDayOverride("")}>Today</button>}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <TodayRings userId={userId} today={day} kcal={totals.kcal} kcalGoal={calGoal ?? 0} proteinG={totals.protein_g} title={isToday ? "Today's targets" : `Targets for ${fmtDay(day, true)}`} />
        </div>
        <Card title={isToday ? "Today" : fmtDay(day, true)}>
          <div className="flex items-center gap-4">
            {calGoal ? (
              <Ring value={calPct} size={104} stroke={10} label="Share of calorie goal" color={totals.kcal > calGoal ? "#fbbf24" : "#c6f432"}>
                <span className="num text-xl font-semibold">{Math.round(calPct * 100)}%</span>
                <span className="text-[11px] text-white/65">of goal</span>
              </Ring>
            ) : null}
            <div className="min-w-0">
              <p className="num text-4xl font-semibold leading-tight">{n1(totals.kcal)} <span className="text-lg font-medium text-white/65">kcal</span></p>
              {calGoal ? (
                <p className="num mt-0.5 text-sm text-white/75">
                  goal {calGoal.toLocaleString()} · {totals.kcal <= calGoal ? `${n1(calGoal - totals.kcal)} kcal left` : `${n1(totals.kcal - calGoal)} kcal over`}
                </p>
              ) : (
                <p className="mt-1 text-xs text-white/65">Set a daily calorie goal below to track progress.</p>
              )}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <MacroBar label="Protein" grams={totals.protein_g} color="bg-neon-400" share={share?.protein} />
            <MacroBar label="Carbs" grams={totals.carbs_g} color="bg-sky-400" share={share?.carbs} />
            <MacroBar label="Fat" grams={totals.fat_g} color="bg-amber-400" share={share?.fat} />
          </div>
          {share && (
            <p className="mt-3 text-[11px] text-white/65">
              Energy from protein {Math.round(share.protein * 100)}% · carbs {Math.round(share.carbs * 100)}% · fat {Math.round(share.fat * 100)}%
            </p>
          )}
          <form onSubmit={submitGoal} noValidate className="mt-4 flex gap-2">
            <input className="input" inputMode="numeric" placeholder={calGoal ? `Goal: ${calGoal} kcal` : "Daily calorie goal"} aria-label="Daily calorie goal" value={goalInput} onChange={(e) => setGoalInput(e.target.value)} />
            <button className="btn shrink-0 whitespace-nowrap" disabled={goal.isPending}>Set goal</button>
            {calGoal && <button type="button" className="btn-ghost shrink-0" onClick={() => goal.mutate(null)}>Clear</button>}
          </form>
          {goalErr && <p className="mt-1 text-xs text-red-300">{goalErr}</p>}
        </Card>

        <Card title="Add food">
          <input
            ref={searchRef}
            className="input"
            placeholder="Search INDB foods, e.g. paneer, rice, chicken curry"
            aria-label="Search foods"
            value={term}
            disabled={foodCount.data === 0}
            onChange={(e) => {
              setTerm(e.target.value);
              setPicked(null);
            }}
          />
          {categories.data && categories.data.length > 0 && !picked && (
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Indian food categories">
              {categories.data.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  aria-pressed={category === c.name}
                  onClick={() => setCategory(category === c.name ? null : c.name)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${category === c.name ? "border-neon-400 bg-neon-500/20 text-white" : "border-white/10 bg-black/20 text-white/75 hover:border-neon-400"}`}
                >
                  {c.name} <span className="text-white/50">{c.count}</span>
                </button>
              ))}
            </div>
          )}
          {debounced.trim().length < 2 && !category && !picked && <p className="mt-2 text-xs text-white/65">Type at least 2 letters or pick a category. Foods come from the Indian Nutrient Databank (INDB). Results show nutrition per 100 g; you choose the amount next.</p>}
          {(debounced.trim().length >= 2 || category) && !picked && (
            <>
              {search.data && search.data.length > 0 && <p className="mt-2 text-xs text-white/65">{search.data.length} results, best matches first</p>}
              <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label="Search results">
                {search.isLoading && <li className="text-xs text-white/65">Searching…</li>}
                {search.data?.length === 0 && <li className="text-xs text-white/65" role="status">Food not available in INDB</li>}
                {search.data?.map((f) => (
                  <li key={f.fdc_id}>
                    <button type="button" onClick={() => { setPicked(f); setServingsText(null); }} className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-left transition hover:border-neon-400 hover:bg-white/5">
                      <span className="line-clamp-2 text-sm font-medium">{f.description}</span>
                      <span className="block text-[11px]  text-white/50">INDB · {f.category ?? "Other"}</span>
                      <MacroChips kcal={f.kcal_100g} p={f.protein_100g} c={f.carbs_100g} f={f.fat_100g} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {picked && (
            <form onSubmit={submitAdd} noValidate className="mt-3 space-y-3">
              <div className="rounded-xl border border-neon-500/30 bg-neon-500/[0.07] p-3">
                <p className="text-sm font-medium">{picked.description}</p>
                <p className="mt-1 text-xs text-white/65">per 100 g</p>
                <MacroChips kcal={picked.kcal_100g} p={picked.protein_100g} c={picked.carbs_100g} f={picked.fat_100g} />
                {details.data && (
                  <p className="num mt-1.5 text-xs text-white/60">
                    {[
                      picked.fiber_100g != null && `Fibre ${n1(picked.fiber_100g)} g`,
                      details.data.extras.freeSugarG != null && `Free sugar ${n1(details.data.extras.freeSugarG)} g`,
                      details.data.extras.sodiumMg != null && `Sodium ${n1(details.data.extras.sodiumMg)} mg`,
                      details.data.extras.calciumMg != null && `Calcium ${n1(details.data.extras.calciumMg)} mg`,
                      details.data.extras.ironMg != null && `Iron ${n1(details.data.extras.ironMg)} mg`,
                      details.data.extras.potassiumMg != null && `Potassium ${n1(details.data.extras.potassiumMg)} mg`,
                    ].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              {details.data?.serving && (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Portion size">
                  <span className="text-xs text-white/65">Portion ({details.data.serving.unit} ≈ {details.data.serving.grams} g):</span>
                  {[0.5, 1, 2].map((q) => (
                    <button key={q} type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => { setGrams(String(Math.round(details.data!.serving!.grams * q * 10) / 10)); setServingsText(null); setAddErr(null); }}>
                      {q === 0.5 ? "½" : q} × {details.data!.serving!.unit}
                    </button>
                  ))}
                  <label className="flex items-center gap-1.5 text-xs text-white/65">
                    or enter
                    <input
                      className="input !w-20 !px-2 !py-1.5 text-xs"
                      inputMode="decimal"
                      aria-label={`Number of ${details.data.serving.unit} servings`}
                      placeholder="e.g. 1.5"
                      value={servingsText ?? servingsFromGrams}
                      onChange={(e) => {
                        const v = e.target.value;
                        setServingsText(v);
                        setAddErr(null);
                        const q = Number(v.replace(",", "."));
                        if (v.trim() !== "" && Number.isFinite(q) && q > 0) setGrams(String(Math.round(details.data!.serving!.grams * q * 10) / 10));
                      }}
                    />
                    × {details.data.serving.unit}
                  </label>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <label className="label">
                  Amount (g)
                  <input className="input mt-1" inputMode="decimal" value={grams} onChange={(e) => { setGrams(e.target.value); setServingsText(null); setAddErr(null); }} />
                </label>
                <label className="label">
                  Meal
                  <select className="input mt-1" value={mealType} onChange={(e) => setMealType(e.target.value as MealType)}>
                    {MEAL_TYPES.map((m) => <option key={m} value={m}>{MEAL_LABELS[m]}</option>)}
                  </select>
                </label>
              </div>
              {amountNote && <p className={`text-xs ${amountNote.isError ? "text-red-300" : "text-white/65"}`} role={amountNote.isError ? "alert" : "status"}>{amountNote.text}</p>}
              {preview && (
                <p className="num rounded-lg bg-white/[0.04] px-3 py-2 text-xs text-white/80">
                  Preview: <strong className="text-white">{n1(preview.kcal)} kcal</strong> · P {n1(preview.protein_g)} g · C {n1(preview.carbs_g)} g · F {n1(preview.fat_g)} g
                </p>
              )}
              {addErr && <p className="text-xs text-red-300">{addErr}</p>}
              <div className="flex gap-2">
                <button className="btn flex-1" disabled={add.isPending}>Add to {isToday ? "today" : fmtDay(day)}</button>
                <button type="button" className="btn-ghost" onClick={() => setPicked(null)}>Cancel</button>
              </div>
            </form>
          )}
        </Card>


        <Card title="Meals" className="lg:col-span-2">
          {meals.isLoading && <p className="text-sm text-white/65">Loading…</p>}
          <div className="grid gap-3 md:grid-cols-2">
            {MEAL_TYPES.map((m) => {
              const list = rows.filter((r) => r.meal_type === m);
              const sub = sumNutrition(list);
              return (
                <section key={m} aria-label={MEAL_LABELS[m]} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold  text-white/75">{MEAL_LABELS[m]}</h3>
                    <div className="flex items-center gap-2">
                      <span className="num text-xs text-white/75">{list.length ? `${n1(sub.kcal)} kcal` : ""}</span>
                      <button type="button" className="btn-text !min-h-9 !text-neon-300 hover:!text-neon-200" onClick={() => addTo(m)} aria-label={`Add food to ${MEAL_LABELS[m]}`}>
                        + Add
                      </button>
                    </div>
                  </div>
                  {list.length > 0 && (
                    <p className="num mb-2 text-[11px] text-white/65">
                      P {n1(sub.protein_g)} g · C {n1(sub.carbs_g)} g · F {n1(sub.fat_g)} g
                    </p>
                  )}
                  {list.length === 0 ? (
                    <p className="py-2 text-xs text-white/60">Nothing logged.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {list.map((r) => (
                        <li key={r.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm">
                          <p className="line-clamp-2 break-words">{r.foods?.description ?? `Food #${r.food_id}`}</p>
                          {editId === r.id ? (
                            <form
                              className="mt-1.5 flex flex-wrap items-center gap-2"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const g = validateGrams(editGrams);
                                if (g.value != null) edit.mutate({ id: r.id, grams: g.value });
                              }}
                            >
                              <input className="input !w-24" inputMode="decimal" aria-label="Grams" value={editGrams} onChange={(e) => setEditGrams(e.target.value)} />
                              <button className="btn-ghost">Save</button>
                              <button type="button" className="btn-text" onClick={() => setEditId(null)}>Cancel</button>
                            </form>
                          ) : (
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              <button
                                className="btn-text !min-h-8 !px-1 !text-white/85 underline decoration-dotted underline-offset-4 hover:!text-white"
                                title="Edit amount"
                                onClick={() => {
                                  setEditId(r.id);
                                  setEditGrams(String(r.grams));
                                }}
                              >
                                {n1(r.grams)} g
                              </button>
                              <span className="num text-xs font-semibold">{n1(r.kcal)} kcal</span>
                              <span className="num text-[11px] text-white/65">P {n1(r.protein_g)} · C {n1(r.carbs_g)} · F {n1(r.fat_g)}</span>
                              <button className="btn-text ml-auto" onClick={() => del.mutate(r.id)}>Delete</button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
          {rows.length === 0 && !meals.isLoading && <p className="mt-3 text-sm text-white/65">Nothing logged for this day yet.</p>}
        </Card>

        <Card title="Meal photos" className="lg:col-span-2">
          <p className="mb-3 text-xs text-white/65">Photos are stored privately for you. They are not analyzed. JPEG, PNG, WebP or HEIC.</p>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <label className="label">
              Photo
              <input
                key={fileKey}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic"
                className="input mt-1 cursor-pointer !p-1.5 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-neon-400 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-[#0b1204] hover:file:bg-neon-300"
                disabled={upload.isPending}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const err = validatePhoto(file.type, file.size);
                  setPhotoErr(err);
                  if (err) setFileKey((k) => k + 1);
                  else upload.mutate({ file, day: day!, meal: photoMeal || null });
                }}
              />
            </label>
            <label className="label">
              Meal (optional)
              <select className="input mt-1" value={photoMeal} onChange={(e) => setPhotoMeal(e.target.value as MealType | "")}>
                <option value="">Not specified</option>
                {MEAL_TYPES.map((m) => <option key={m} value={m}>{MEAL_LABELS[m]}</option>)}
              </select>
            </label>
          </div>
          {upload.isPending && <p className="mt-2 text-xs text-white/65">Uploading…</p>}
          {photoErr && <p className="mt-1 text-xs text-red-300">{photoErr}</p>}
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {(photos.data ?? []).map((p) => (
              <figure key={p.id} className="overflow-hidden rounded-xl border border-white/10 bg-black/20">
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt={p.caption ?? "Meal photo"} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center text-xs text-white/65">Unavailable</div>
                )}
                <figcaption className="flex items-center justify-between gap-2 px-2 py-0.5 text-xs text-white/75">
                  <span className="min-w-0 truncate">{p.meal_type ? MEAL_LABELS[p.meal_type] : "Photo"}{p.caption ? ` · ${p.caption}` : ""}</span>
                  <button className="btn-text shrink-0" onClick={() => delPhoto.mutate(p)}>Delete</button>
                </figcaption>
              </figure>
            ))}
          </div>
          {photos.data?.length === 0 && <div className="mt-3"><Empty>No photos for this day.</Empty></div>}
        </Card>
      </div>
    </>
  );
}
