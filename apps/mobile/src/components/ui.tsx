import type { ReactNode } from "react";
import { Pressable, Text, TextInput, View, type TextInputProps } from "react-native";
import { useToastStore } from "../store/toast";

export function GlassCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View className="mb-4 rounded-2xl border border-white/10 bg-white/5 p-5">
      {title && <Text className="mb-3 text-xs font-semibold uppercase tracking-widest text-white/50">{title}</Text>}
      {children}
    </View>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <View className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <View className="h-full rounded-full bg-brand-400" style={{ width: `${Math.round(value * 100)}%` }} />
    </View>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return (
    <View className="mb-4">
      <Text className="mb-1 text-xs text-white/60">{label}</Text>
      <TextInput
        placeholderTextColor="rgba(255,255,255,0.3)"
        className="rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-white"
        {...props}
      />
      {error && <Text className="mt-1 text-xs text-red-300">{error}</Text>}
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  variant = "solid",
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "solid" | "ghost";
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`items-center rounded-xl px-4 py-3 ${
        variant === "solid" ? "bg-brand-600" : "border border-white/10"
      } ${disabled ? "opacity-50" : "active:opacity-80"}`}
    >
      <Text className="text-sm font-semibold text-white">{label}</Text>
    </Pressable>
  );
}

export function Toasts() {
  const { toasts, dismiss } = useToastStore();
  return (
    <View className="absolute bottom-6 left-4 right-4" pointerEvents="box-none">
      {toasts.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => dismiss(t.id)}
          className={`mb-2 rounded-xl border bg-black/80 px-4 py-3 ${
            t.kind === "error" ? "border-red-500/50" : t.kind === "info" ? "border-white/20" : "border-brand-500/50"
          }`}
        >
          <Text className={t.kind === "error" ? "text-red-200" : "text-white"}>{t.message}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View className="mb-5">
      <Text className="text-2xl font-bold text-white">{title}</Text>
      {subtitle && <Text className="mt-1 text-sm text-white/50">{subtitle}</Text>}
    </View>
  );
}

export function Pills<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | "" | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <View className="mb-3">
      {label && <Text className="mb-1 text-xs text-white/60">{label}</Text>}
      <View className="flex-row flex-wrap gap-2">
        {options.map((o) => (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: value === o.value }}
            className={`rounded-full border px-3 py-1 ${value === o.value ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}
          >
            <Text className="text-xs text-white">{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function CheckRow({ checked, label, hint, onToggle, onRemove, disabled }: { checked: boolean; label: string; hint?: string; onToggle: () => void; onRemove?: () => void; disabled?: boolean }) {
  return (
    <View className="mb-1 flex-row items-center rounded-xl border border-white/10 bg-black/20 px-3 py-2">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: !!disabled }}
        accessibilityLabel={label}
        disabled={disabled}
        onPress={onToggle}
        className={`mr-3 h-6 w-6 items-center justify-center rounded-md border ${checked ? "border-brand-400 bg-brand-500" : "border-white/30"}`}
      >
        {checked && <Text className="text-xs text-white">✓</Text>}
      </Pressable>
      <View className="flex-1">
        <Text className={checked ? "text-white/40 line-through" : "text-white"} numberOfLines={2}>{label}</Text>
        {hint ? <Text className="text-xs text-white/40" numberOfLines={2}>{hint}</Text> : null}
      </View>
      {onRemove && (
        <Pressable onPress={onRemove} hitSlop={8}>
          <Text className="text-xs text-white/40">Remove</Text>
        </Pressable>
      )}
    </View>
  );
}
