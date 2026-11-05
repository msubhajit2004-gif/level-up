import {
  DarkTheme,
  NavigationContainer,
  createNavigationContainerRef,
  useNavigation,
  type NavigatorScreenParams,
} from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator, type NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import { fetchTimezone, fetchToday, syncTimezone, unlockAndDescribeAchievements } from "@levelup/shared";
import { useToastStore } from "../store/toast";
import { autoSyncIfDue } from "../lib/health";
import { supabase } from "../lib/supabase";
import { AcademicsScreen } from "./AcademicsScreen";
import { BodyVisionScreen } from "./BodyVisionScreen";
import { DashboardScreen } from "./DashboardScreen";
import { FitnessScreen } from "./FitnessScreen";
import { GoalsScreen } from "./GoalsScreen";
import { HealthConnectScreen } from "./HealthConnectScreen";
import { HabitsScreen } from "./HabitsScreen";
import { LifestyleScreen } from "./LifestyleScreen";
import { MindScreen } from "./MindScreen";
import { NutritionScreen } from "./NutritionScreen";
import { ProgressScreen } from "./ProgressScreen";
import { SelfCareScreen } from "./SelfCareScreen";
import { SettingsScreen } from "./SettingsScreen";

type TabParams = { Dashboard: undefined; Habits: undefined; Goals: undefined; Health: undefined; Grow: undefined };
type StackParams = {
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Fitness: undefined;
  Nutrition: undefined;
  Body: undefined;
  HealthSync: undefined;
  Academics: undefined;
  Lifestyle: undefined;
  Mind: undefined;
  SelfCare: undefined;
  Progress: undefined;
  Settings: undefined;
};

const Tab = createBottomTabNavigator<TabParams>();
const Stack = createNativeStackNavigator<StackParams>();
const navRef = createNavigationContainerRef<StackParams>();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: "#05050a", card: "#0b0b14", border: "rgba(255,255,255,0.1)", primary: "#a78bfa" },
};

type StackRoute = Exclude<keyof StackParams, "Tabs">;
type MenuItem = { route: StackRoute; title: string; description: string };

/** Destinations the dashboard can jump to. Tab screens live inside the nested "Tabs" navigator, so they are
 * reached through it (React Navigation 7 does not navigate into child navigators by plain name). */
export type Destination = "Habits" | "Goals" | StackRoute;

function goTo(dest: Destination) {
  if (!navRef.isReady()) return;
  if (dest === "Habits" || dest === "Goals") navRef.navigate("Tabs", { screen: dest });
  else navRef.navigate(dest);
}

/** A tab that lists a group of modules and opens each one on its own screen. */
function Menu({ title, items }: { title: string; items: MenuItem[] }) {
  const nav = useNavigation<NativeStackNavigationProp<StackParams>>();
  return (
    <ScrollView contentContainerClassName="p-5 pb-24">
      <Text className="mb-5 text-2xl font-bold text-white">{title}</Text>
      {items.map((i) => (
        <Pressable
          key={i.route}
          accessibilityRole="button"
          onPress={() => nav.navigate(i.route)}
          className="mb-3 rounded-2xl border border-white/10 bg-white/5 p-5 active:opacity-80"
        >
          <View className="flex-row items-center justify-between">
            <Text className="text-lg font-semibold text-white">{i.title}</Text>
            <Text className="text-white/40">›</Text>
          </View>
          <Text className="mt-1 text-sm text-white/50">{i.description}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const HEALTH: MenuItem[] = [
  { route: "Fitness", title: "Fitness", description: "Weight, measurements, workouts and steps" },
  { route: "Nutrition", title: "Nutrition", description: "Food log, calories, macros and meal photos" },
  { route: "Body", title: "Body Vision", description: "Photos, BODY LEVEL, projections and calculator" },
  { route: "HealthSync", title: "Steps sync", description: "Import daily steps from Health Connect (Android)" },
];
const GROW: MenuItem[] = [
  { route: "Academics", title: "Academics", description: "Focus timer, planner, DSA tracker and placement" },
  { route: "Lifestyle", title: "Lifestyle", description: "Sleep, water and daily routines" },
  { route: "Mind", title: "Mind", description: "Mood check-ins and a private journal" },
  { route: "SelfCare", title: "Self-care", description: "Skincare, haircare and grooming" },
  { route: "Progress", title: "Progress", description: "Streaks, trends, weekly challenges and achievements" },
  { route: "Settings", title: "Settings", description: "Profile, sign out and account deletion" },
];

/** The five bottom tabs. Defined at module level so navigation state is not reset when the parent re-renders. */
function Tabs({ userId }: { userId: string }) {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false, tabBarLabelStyle: { fontSize: 11 }, tabBarIconStyle: { display: "none" } }}>
      <Tab.Screen name="Dashboard">
        {() => <DashboardScreen userId={userId} onGo={goTo} />}
      </Tab.Screen>
      <Tab.Screen name="Habits">{() => <HabitsScreen userId={userId} />}</Tab.Screen>
      <Tab.Screen name="Goals">{() => <GoalsScreen userId={userId} />}</Tab.Screen>
      <Tab.Screen name="Health">{() => <Menu title="Health" items={HEALTH} />}</Tab.Screen>
      <Tab.Screen name="Grow">{() => <Menu title="Grow" items={GROW} />}</Tab.Screen>
    </Tab.Navigator>
  );
}

export function MainTabs({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const synced = useRef(false);
  const toast = useToastStore((st) => st.push);

  // The server computes "today" and daily XP caps in the stored timezone, so keep it equal to the device's.
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    syncTimezone(supabase, userId)
      .then((changed) => {
        if (changed) void qc.invalidateQueries();
      })
      .catch(() => undefined);
    // Announce newly earned badges once per launch (the server decides what is earned).
    unlockAndDescribeAchievements(supabase)
      .then((titles) => titles.forEach((t) => toast("success", `Achievement unlocked: ${t}`)))
      .catch(() => undefined); // best effort: failures are visible on the Progress screen
  }, [userId, qc, toast]);

  // Pull steps from Health Connect when the app comes to the foreground (only if you connected it; throttled to every 15 minutes).
  useEffect(() => {
    const run = async () => {
      try {
        const [today, tz] = await Promise.all([fetchToday(supabase, userId), fetchTimezone(supabase, userId)]);
        const outcome = await autoSyncIfDue(supabase, today, tz);
        if (outcome && outcome.written > 0) void qc.invalidateQueries();
      } catch {
        // Background sync is best-effort; the Steps sync screen shows errors when you sync by hand.
      }
    };
    void run();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void run();
    });
    return () => sub.remove();
  }, [userId, qc]);

  return (
    <NavigationContainer theme={theme} ref={navRef}>
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: "#0b0b14" }, headerTintColor: "#ffffff", contentStyle: { backgroundColor: "#05050a" } }}>
        <Stack.Screen name="Tabs" options={{ headerShown: false }}>{() => <Tabs userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Fitness" options={{ title: "Fitness" }}>{() => <FitnessScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Nutrition" options={{ title: "Nutrition" }}>{() => <NutritionScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Body" options={{ title: "Body Vision" }}>{() => <BodyVisionScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="HealthSync" options={{ title: "Steps sync" }}>{() => <HealthConnectScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Academics" options={{ title: "Academics" }}>{() => <AcademicsScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Lifestyle" options={{ title: "Lifestyle" }}>{() => <LifestyleScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Mind" options={{ title: "Mind" }}>{() => <MindScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Progress" options={{ title: "Progress" }}>{() => <ProgressScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="Settings" options={{ title: "Settings" }}>{() => <SettingsScreen userId={userId} />}</Stack.Screen>
        <Stack.Screen name="SelfCare" options={{ title: "Self-care" }}>{() => <SelfCareScreen userId={userId} />}</Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
