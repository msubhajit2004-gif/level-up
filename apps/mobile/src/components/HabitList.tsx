import { Pressable, Text, View } from "react-native";
import type { HabitStatus } from "@levelup/shared";
import { useHabitToggle } from "../lib/hooks";

/** Today's habits with a completion toggle. Shared by the dashboard and the habits screen. */
export function HabitList({ habits, onArchive }: { habits: HabitStatus[]; onArchive?: (id: string) => void }) {
  const toggle = useHabitToggle();
  return (
    <View>
      {habits.map(({ habit, doneToday, streak }) => (
        <View key={habit.id} className="mb-2 flex-row items-center rounded-xl border border-white/10 bg-black/20 px-3 py-2">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: doneToday, busy: toggle.isPending }}
            accessibilityLabel={`${doneToday ? "Undo" : "Complete"} ${habit.title}`}
            disabled={toggle.isPending}
            onPress={() => toggle.mutate({ habitId: habit.id, done: doneToday })}
            className={`mr-3 h-7 w-7 items-center justify-center rounded-full border ${
              doneToday ? "border-brand-400 bg-brand-500" : "border-white/30"
            }`}
          >
            {doneToday && <Text className="text-white">✓</Text>}
          </Pressable>
          <View className="flex-1">
            <Text className={doneToday ? "text-white/50 line-through" : "text-white"} numberOfLines={1}>
              {habit.title}
            </Text>
            <Text className="text-xs text-white/40">{streak > 0 ? `${streak}-day streak` : "no streak"}</Text>
          </View>
          {onArchive && (
            <Pressable onPress={() => onArchive(habit.id)} hitSlop={8}>
              <Text className="text-xs text-white/40">Archive</Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
}
