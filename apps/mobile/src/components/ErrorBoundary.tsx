import { Component, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

interface State {
  error: Error | null;
}

/** Catches render errors anywhere below it so the app shows a recovery screen instead of crashing to a blank view. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View className="flex-1 items-center justify-center bg-[#05050a] p-6" accessibilityRole="alert">
        <Text className="mb-2 text-2xl font-bold text-white">Something went wrong</Text>
        <Text className="mb-6 text-center text-sm text-white/60">An unexpected error stopped this screen. Your data is safe. Try again, and if it keeps happening, restart the app.</Text>
        <Pressable onPress={() => this.setState({ error: null })} className="rounded-xl bg-brand-600 px-6 py-3">
          <Text className="font-semibold text-white">Try again</Text>
        </Pressable>
      </View>
    );
  }
}
