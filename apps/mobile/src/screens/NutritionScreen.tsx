import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Image, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import {
  MEAL_LABELS,
  MEAL_TYPES,
  addDays,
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
  type Food,
  type MealType,
} from "@levelup/shared";
import { Button, Field, GlassCard, PageTitle, ProgressBar } from "../components/ui";
import { useAction, useDashboard, useDebounced, useFoodCount, useFoodSearch, useMealPhotos, useMeals, useToday } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

const n1 = (n: number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 1 });

function MealTypePicker({ value, onChange, allowNone }: { value: MealType | ""; onChange: (m: MealType | "") => void; allowNone?: boolean }) {
  return (
    <View className="mb-3 flex-row flex-wrap gap-2">
      {allowNone && (
        <Pressable onPress={() => onChange("")} className={`rounded-full border px-3 py-1 ${value === "" ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}>
          <Text className="text-xs text-white">Any</Text>
        </Pressable>
      )}
      {MEAL_TYPES.map((m) => (
        <Pressable
          key={m}
          onPress={() => onChange(m)}
          accessibilityRole="radio"
          accessibilityState={{ selected: value === m }}
          className={`rounded-full border px-3 py-1 ${value === m ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}
        >
          <Text className="text-xs text-white">{MEAL_LABELS[m]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function NutritionScreen({ userId }: { userId: string }) {
  const toast = useToastStore((s) => s.push);
  const { data: today } = useToday(userId);
  const foodCount = useFoodCount();
  const dash = useDashboard(userId);
  const [dayOverride, setDayOverride] = useState("");
  const day = dayOverride || today;
  const meals = useMeals(userId, day);
  const photos = useMealPhotos(userId, day);

  const [term, setTerm] = useState("");
  const debounced = useDebounced(term, 300);
  const search = useFoodSearch(debounced);
  const [picked, setPicked] = useState<Food | null>(null);
  const [grams, setGrams] = useState("100");
  const [mealType, setMealType] = useState<MealType>("lunch");
  const [addErr, setAddErr] = useState<string | undefined>();
  const [editId, setEditId] = useState<string | null>(null);
  const [editGrams, setEditGrams] = useState("");
  const [goalInput, setGoalInput] = useState("");
  const [goalErr, setGoalErr] = useState<string | undefined>();
  const [photoMeal, setPhotoMeal] = useState<MealType | "">("");

  const add = useAction((v: { day: string; mealType: MealType; foodId: number; grams: number }) => addMeal(supabase, userId, v), () => {
    setPicked(null);
    setTerm("");
    return "Added to your log";
  });
  const edit = useAction((v: { id: string; grams: number }) => updateMeal(supabase, v.id, { grams: v.grams }), () => {
    setEditId(null);
    return "Amount updated";
  });
  const del = useAction((id: string) => deleteMeal(supabase, id), () => ({ kind: "info" as const, message: "Entry removed" }));
  const goal = useAction((kcal: number | null) => setCalorieGoal(supabase, userId, kcal), (_r, kcal) => {
    setGoalInput("");
    return kcal == null ? "Calorie goal cleared" : "Calorie goal saved";
  });
  const upload = useAction(
    (v: { data: ArrayBuffer; contentType: string; day: string; meal: MealType | null }) =>
      uploadMealPhoto(supabase, userId, { day: v.day, data: v.data, contentType: v.contentType, mealType: v.meal }),
    () => "Photo saved privately",
  );
  const delPhoto = useAction((p: { id: string; storage_path: string }) => deleteMealPhoto(supabase, p), () => ({ kind: "info" as const, message: "Photo deleted" }));

  if (!today || !day) return <Text className="p-6 text-white/50">Loading…</Text>;

  const rows = meals.data ?? [];
  const totals = sumNutrition(rows);
  const calGoal = dash.data?.profile?.daily_calorie_goal ?? null;
  const share = macroEnergyShare(totals);
  const g = validateGrams(grams);
  const preview = picked && g.value != null ? scaleNutrition(picked, g.value) : null;
  const isToday = day === today;

  function submitAdd() {
    setAddErr(g.error ?? undefined);
    if (picked && g.value != null) add.mutate({ day: day!, mealType, foodId: picked.fdc_id, grams: g.value });
  }
  function submitGoal() {
    const r = validateCalorieGoal(goalInput);
    setGoalErr(r.error ?? undefined);
    if (r.value != null) goal.mutate(r.value);
  }

  async function pickPhoto(fromCamera: boolean) {
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return toast("error", "Camera permission is needed to take a photo");
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
      const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      const data = await (await fetch(asset.uri)).arrayBuffer();
      const contentType = asset.mimeType ?? "image/jpeg";
      const err = validatePhoto(contentType, data.byteLength);
      if (err) return toast("error", err);
      upload.mutate({ data, contentType, day: day!, meal: photoMeal || null });
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not read that photo");
    }
  }

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Nutrition" subtitle="Nutrition values come from the USDA FoodData Central food database. Amounts are in grams." />

      {foodCount.data === 0 && (
        <Text className="mb-4 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-yellow-200">
          The food database has not been imported yet, so food search is unavailable. Run the files in supabase/seed/foods once in the Supabase SQL editor (see the README, "Import the food database").
        </Text>
      )}

      <View className="mb-4 flex-row items-center gap-2">
        <Pressable onPress={() => setDayOverride(addDays(day, -1))} accessibilityLabel="Previous day" className="rounded-xl border border-white/10 px-4 py-2"><Text className="text-white">‹</Text></Pressable>
        <Text className="flex-1 text-center text-white">{isToday ? `Today · ${day}` : day}</Text>
        <Pressable disabled={isToday} onPress={() => setDayOverride(addDays(day, 1))} accessibilityLabel="Next day" className={`rounded-xl border border-white/10 px-4 py-2 ${isToday ? "opacity-30" : ""}`}><Text className="text-white">›</Text></Pressable>
      </View>

      <GlassCard title={isToday ? "Today" : day}>
        <View className="flex-row items-end justify-between">
          <Text className="text-4xl font-bold text-white">{n1(totals.kcal)} <Text className="text-lg text-white/50">kcal</Text></Text>
          {calGoal && <Text className="text-sm text-white/50">goal {calGoal.toLocaleString()}</Text>}
        </View>
        {calGoal ? (
          <View className="mt-3">
            <ProgressBar value={calorieProgress(totals.kcal, calGoal)} />
            <Text className="mt-1 text-xs text-white/40">{totals.kcal <= calGoal ? `${n1(calGoal - totals.kcal)} kcal left` : `${n1(totals.kcal - calGoal)} kcal over`}</Text>
          </View>
        ) : (
          <Text className="mt-2 text-xs text-white/40">Set a daily calorie goal below to track progress.</Text>
        )}
        <View className="mt-4 flex-row justify-around">
          {[
            ["Protein", totals.protein_g],
            ["Carbs", totals.carbs_g],
            ["Fat", totals.fat_g],
          ].map(([label, v]) => (
            <View key={label as string} className="items-center">
              <Text className="text-lg font-semibold text-white">{n1(v as number)} g</Text>
              <Text className="text-[11px] text-white/40">{label}</Text>
            </View>
          ))}
        </View>
        {share && (
          <Text className="mt-3 text-center text-[11px] text-white/40">
            Energy from protein {Math.round(share.protein * 100)}% · carbs {Math.round(share.carbs * 100)}% · fat {Math.round(share.fat * 100)}%
          </Text>
        )}
        <View className="mt-4">
          <Field label="Daily calorie goal (kcal)" value={goalInput} onChangeText={setGoalInput} keyboardType="number-pad" placeholder={calGoal ? String(calGoal) : "e.g. 2200"} error={goalErr} />
          <Button label="Set goal" onPress={submitGoal} disabled={goal.isPending} />
          {calGoal && <View className="mt-2"><Button variant="ghost" label="Clear goal" onPress={() => goal.mutate(null)} /></View>}
        </View>
      </GlassCard>

      <GlassCard title="Add food">
        <TextInput
          value={term}
          onChangeText={(t) => { setTerm(t); setPicked(null); }}
          editable={foodCount.data !== 0}
          placeholder="Search foods, e.g. chicken breast"
          placeholderTextColor="rgba(255,255,255,0.3)"
          autoCapitalize="none"
          className="rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-white"
        />
        {debounced.trim().length >= 2 && !picked && (
          <View className="mt-2">
            {search.isLoading && <Text className="text-xs text-white/40">Searching…</Text>}
            {search.data?.length === 0 && <Text className="text-xs text-white/40">No foods found.</Text>}
            {search.data?.map((f) => (
              <Pressable key={f.fdc_id} onPress={() => setPicked(f)} className="mb-1 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <Text className="text-sm text-white" numberOfLines={2}>{f.description}</Text>
                <Text className="text-[11px] text-white/40">per 100 g: {n1(f.kcal_100g)} kcal · P {n1(f.protein_100g)} · C {n1(f.carbs_100g)} · F {n1(f.fat_100g)}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {picked && (
          <View className="mt-3">
            <Text className="mb-2 text-sm font-medium text-white">{picked.description}</Text>
            <Field label="Amount (g)" value={grams} onChangeText={setGrams} keyboardType="decimal-pad" error={addErr} />
            <MealTypePicker value={mealType} onChange={(m) => m && setMealType(m)} />
            {preview && <Text className="mb-3 text-xs text-white/50">Preview: {n1(preview.kcal)} kcal · P {n1(preview.protein_g)} g · C {n1(preview.carbs_g)} g · F {n1(preview.fat_g)} g</Text>}
            <Button label={`Add to ${isToday ? "today" : day}`} onPress={submitAdd} disabled={add.isPending} />
            <View className="mt-2"><Button variant="ghost" label="Cancel" onPress={() => setPicked(null)} /></View>
          </View>
        )}
      </GlassCard>

      <GlassCard title="Meals">
        {meals.isLoading && <Text className="text-sm text-white/50">Loading…</Text>}
        {rows.length === 0 && !meals.isLoading && <Text className="text-sm text-white/40">Nothing logged for this day yet.</Text>}
        {MEAL_TYPES.map((m) => {
          const list = rows.filter((r) => r.meal_type === m);
          if (list.length === 0) return null;
          const sub = sumNutrition(list);
          return (
            <View key={m} className="mb-4">
              <View className="mb-1 flex-row justify-between">
                <Text className="text-xs font-semibold uppercase tracking-widest text-white/50">{MEAL_LABELS[m]}</Text>
                <Text className="text-xs text-white/50">{n1(sub.kcal)} kcal</Text>
              </View>
              {list.map((r) => (
                <View key={r.id} className="mb-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
                  <Text className="text-sm text-white" numberOfLines={2}>{r.foods?.description ?? `Food #${r.food_id}`}</Text>
                  <Text className="text-[11px] text-white/40">{n1(r.kcal)} kcal · P {n1(r.protein_g)} · C {n1(r.carbs_g)} · F {n1(r.fat_g)}</Text>
                  {editId === r.id ? (
                    <View className="mt-2">
                      <Field label="Grams" value={editGrams} onChangeText={setEditGrams} keyboardType="decimal-pad" />
                      <Button label="Save" onPress={() => { const gv = validateGrams(editGrams); if (gv.value != null) edit.mutate({ id: r.id, grams: gv.value }); }} />
                      <Pressable onPress={() => setEditId(null)} className="mt-2"><Text className="text-center text-xs text-white/40">Cancel</Text></Pressable>
                    </View>
                  ) : (
                    <View className="mt-1 flex-row justify-between">
                      <Pressable onPress={() => { setEditId(r.id); setEditGrams(String(r.grams)); }} hitSlop={8}><Text className="text-xs text-white/60">{n1(r.grams)} g (edit)</Text></Pressable>
                      <Pressable onPress={() => del.mutate(r.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
                    </View>
                  )}
                </View>
              ))}
            </View>
          );
        })}
      </GlassCard>

      <GlassCard title="Meal photos">
        <Text className="mb-3 text-xs text-white/40">Photos are stored privately for you. They are not analyzed.</Text>
        <Text className="mb-1 text-xs text-white/50">Meal (optional)</Text>
        <MealTypePicker value={photoMeal} onChange={setPhotoMeal} allowNone />
        <View className="flex-row gap-2">
          <View className="flex-1"><Button label="Choose photo" onPress={() => pickPhoto(false)} disabled={upload.isPending} /></View>
          <View className="flex-1"><Button variant="ghost" label="Take photo" onPress={() => pickPhoto(true)} disabled={upload.isPending} /></View>
        </View>
        <View className="mt-4 flex-row flex-wrap gap-2">
          {(photos.data ?? []).map((p) => (
            <View key={p.id} className="w-[48%] overflow-hidden rounded-xl border border-white/10 bg-black/20">
              {p.url ? <Image source={{ uri: p.url }} accessibilityLabel={p.caption ?? "Meal photo"} className="h-32 w-full" resizeMode="cover" /> : <View className="h-32 items-center justify-center"><Text className="text-xs text-white/40">Unavailable</Text></View>}
              <View className="flex-row items-center justify-between px-2 py-1">
                <Text className="text-[11px] text-white/50">{p.meal_type ? MEAL_LABELS[p.meal_type] : "Photo"}</Text>
                <Pressable onPress={() => delPhoto.mutate(p)} hitSlop={8}><Text className="text-[11px] text-white/50">Delete</Text></Pressable>
              </View>
            </View>
          ))}
        </View>
        {photos.data?.length === 0 && <Text className="mt-3 text-sm text-white/40">No photos for this day.</Text>}
      </GlassCard>
    </ScrollView>
  );
}
