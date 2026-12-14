import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";
import { isAgeVerified } from "@/utils/findLoveAgeVerification";
import { Redirect, Stack, useRouter, useSegments } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { FindLovePasscodeScreen } from "@/components/love/FindLovePasscodeScreen";
import { LoveExitProvider, useExitFindLove } from "@/components/love/LoveHeader";
import {
  FindLovePasscodeProvider,
  useFindLovePasscode,
} from "@/context/FindLovePasscodeContext";
import { ColorScopeContext, useColors } from "@/hooks/useColors";
import { ThemeProvider } from "@/context/ThemeContext";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";

// Every /love/* screen goes through here, so links cannot open FindLove while it is switched off.
// FindLove runs as its own section on top of Eventis: Midnight Obsidian + Vivid Rose, own tabs, optional 6-digit passcode lock.
export default function LoveLayout() {
  if (!FIND_LOVE_ENABLED) return <Redirect href="/(tabs)" />;

  return (
    <ThemeProvider>
      <ColorScopeContext.Provider value="love">
        <LoveExitProvider>
          <FindLovePasscodeProvider>
            <View style={{ flex: 1, backgroundColor: "#07070B" }}>
              <LoveStack />
            </View>
          </FindLovePasscodeProvider>
        </LoveExitProvider>
      </ColorScopeContext.Provider>
    </ThemeProvider>
  );
}

// Inside the provider so the screens' background picks up the FindLove palette.
function LoveStack() {
  const colors = useColors();
  const router = useRouter();
  const exit = useExitFindLove();
  const segments = useSegments() as string[];
  const {
    myProfile,
    verification,
    requiresPayment,
    status,
    onboardingStep,
    sessionStatus,
    signOut,
  } = useMyLoveProfile();
  const passcode = useFindLovePasscode();
  const [confirmForgot, setConfirmForgot] = useState(false);
  const [resetting, setResetting] = useState(false);

  const onOnboarding = segments.includes("onboarding");
  const onPasscode = segments.includes("passcode");
  const onVerify = segments.includes("verify");

  if (sessionStatus !== "active" && sessionStatus !== "loading" && !onOnboarding) {
    return <Redirect href="/love/onboarding" />;
  }
  if (sessionStatus === "loading") {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  // If the member enabled a 6-digit privacy passcode, gate FindLove until unlocked.
  if (sessionStatus === "active" && !onOnboarding && passcode.isLoading) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }
  if (sessionStatus === "active" && !onOnboarding && passcode.hasPasscode && passcode.isLocked) {
    const handleResetForgot = async () => {
      setResetting(true);
      try {
        await passcode.removePasscode();
        await signOut().catch(() => {});
        setConfirmForgot(false);
        router.replace("/love/onboarding");
      } finally {
        setResetting(false);
      }
    };

    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <FindLovePasscodeScreen
          stepKey="unlock"
          icon="lock-closed"
          title="Enter Passcode"
          backLabel="Eventis"
          onBack={exit}
          auxiliaryLabel="Forgot?"
          onAuxiliaryPress={() => setConfirmForgot(true)}
          onComplete={async (pin) => {
            const ok = await passcode.unlockWithPin(pin);
            return ok ? true : "Incorrect passcode";
          }}
        />
        <ChatConfirmDialog
          visible={confirmForgot}
          title="Reset FindLove passcode?"
          description="To protect your privacy, resetting your passcode will log you out of FindLove. You'll stay signed in to Eventis and can sign back in to set a new passcode."
          confirmLabel="Log out & reset"
          destructive
          busy={resetting}
          onConfirm={() => void handleResetForgot()}
          onClose={() => setConfirmForgot(false)}
        />
      </View>
    );
  }

  // After age verification completes, offer the 6-digit passcode setup screen once.
  if (
    sessionStatus === "active" &&
    status === "ready" &&
    isAgeVerified(verification) &&
    !passcode.isLoading &&
    !passcode.hasPasscode &&
    !passcode.hasSeenSetupPrompt &&
    !onPasscode &&
    !onOnboarding &&
    !onVerify
  ) {
    return <Redirect href={"/love/passcode?mode=setup" as any} />;
  }

  const interactive = segments.includes("chat") || segments.includes("messages");
  const browsing =
    segments.includes("[id]") ||
    segments.includes("(tabs)") ||
    segments.includes("connected");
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
      <Stack.Screen name="passcode" options={{ animation: "fade" }} />
      <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
      <Stack.Screen name="create" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="verify" options={{ animation: "slide_from_right" }} />
      <Stack.Screen name="wallet" options={{ animation: "slide_from_bottom" }} />
      <Stack.Screen name="membership" options={{ animation: "slide_from_bottom" }} />
      <Stack.Screen name="payments" options={{ animation: "slide_from_bottom" }} />
    </Stack>
  );
}
