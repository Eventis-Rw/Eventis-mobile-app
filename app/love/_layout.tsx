import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";
import { isAgeVerified } from "@/utils/findLoveAgeVerification";
import { Redirect, Stack, useSegments } from "expo-router";
import React from "react";
import { View } from "react-native";

import { LoveExitProvider } from "@/components/love/LoveHeader";
import { ColorScopeContext, useColors } from "@/hooks/useColors";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";

// Every /love/* screen goes through here, so links cannot open FindLove while it is switched off.
// FindLove runs as its own section on top of Eventis: own tabs, pink accent.
export default function LoveLayout() {
  if (!FIND_LOVE_ENABLED) return <Redirect href="/(tabs)" />;

  return (
    <ColorScopeContext.Provider value="love">
      <LoveExitProvider>
        <View style={{ flex: 1 }}>
          <LoveStack />
        </View>
      </LoveExitProvider>
    </ColorScopeContext.Provider>
  );
}

// Inside the provider so the screens' background picks up the FindLove palette.
function LoveStack() {
  const colors = useColors();
  const segments = useSegments() as string[];
  const { myProfile, verification, requiresPayment, status, onboardingStep, sessionStatus } = useMyLoveProfile();
  if (sessionStatus !== "active" && sessionStatus !== "loading" && !segments.includes("onboarding")) return <Redirect href="/love/onboarding" />;
  if (sessionStatus === "loading") return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  const interactive = segments.includes("chat") || segments.includes("messages");
  const browsing = segments.includes("[id]") || segments.includes("(tabs)");
  if ((interactive || browsing) && status === "ready" && onboardingStep !== "complete") return <Redirect href={loveOnboardingRoute(onboardingStep) as any} />;
  if ((interactive || browsing) && status === "error") return <Redirect href="/love" />;
  if ((interactive || browsing) && status !== "ready") return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  if (interactive && !isAgeVerified(verification)) return <Redirect href="/love/verify" />;
  if (interactive && !myProfile) return <Redirect href="/love/create" />;
  if (interactive && requiresPayment) return <Redirect href="/love/membership" />;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: "slide_from_right",
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ animation: "none" }} />
      <Stack.Screen name="onboarding" options={{ animation: "fade" }} />
      <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
      <Stack.Screen name="create" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="verify" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="wallet" options={{ animation: "slide_from_bottom" }} />
      <Stack.Screen name="membership" options={{ animation: "slide_from_bottom" }} />
      <Stack.Screen name="payments" options={{ animation: "slide_from_bottom" }} />
    </Stack>
  );
}
