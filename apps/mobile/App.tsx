import "./global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ErrorBoundary } from "./src/components/ErrorBoundary";
import { Toasts } from "./src/components/ui";
import { isSupabaseConfigured, supabase } from "./src/lib/supabase";
import { AuthScreen } from "./src/screens/AuthScreen";
import { MainTabs } from "./src/screens/MainTabs";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) queryClient.clear();
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <ErrorBoundary>
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <SafeAreaView className="flex-1 bg-[#05050a]">
          <StatusBar style="light" />
          {!ready ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color="#a78bfa" />
            </View>
          ) : session ? (
            <MainTabs userId={session.user.id} />
          ) : (
            <AuthScreen />
          )}
          <Toasts />
        </SafeAreaView>
      </QueryClientProvider>
    </SafeAreaProvider>
    </ErrorBoundary>
  );
}
