import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { FindLoveSplash } from "@/components/love/FindLoveSplash";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";

/** The welcome page stays visible to people who haven't created a FindLove profile. */
export default function LoveIndex() {
  const router = useRouter();
  const { user } = useAuth();
  const { myProfile, onboardingStep, status, error, reload } = useMyLoveProfile();
  const [splashDone, setSplashDone] = useState(false);
  const navigated = useRef(false);

  useEffect(() => {
    if (!splashDone || navigated.current || (user && status !== "ready")) return;
    navigated.current = true;
    router.replace((myProfile ? loveOnboardingRoute(onboardingStep) : "/love/onboarding") as any);
  }, [splashDone, user, status, myProfile, onboardingStep, router]);

  if (splashDone && status === "error") {
    return <LoveScreenShell title="FindLove" onBack={() => router.replace("/(tabs)")}>
      <SectionState kind="error" message={error ?? "We couldn't load FindLove."} onRetry={() => void reload()} />
    </LoveScreenShell>;
  }
  return <View style={{ flex: 1, backgroundColor: "#000000" }}><FindLoveSplash onDone={() => setSplashDone(true)} /></View>;
}
