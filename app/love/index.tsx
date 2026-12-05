import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { FindLoveSplash } from "@/components/love/FindLoveSplash";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useColors } from "@/hooks/useColors";
import { claimFindLoveIntro } from "@/services/findLoveIntro";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";

/** The welcome page stays visible to people who haven't created a FindLove profile. */
export default function LoveIndex() {
  const router = useRouter();
  const colors = useColors();
  const { user } = useAuth();
  const { myProfile, onboardingStep, status, error, reload } = useMyLoveProfile();
  const [intro, setIntro] = useState<{ userId: string; show: boolean; done: boolean } | null>(null);
  const accountId = user?.id;
  const hasProfile = !!myProfile;
  const splashDone = intro?.userId === accountId && intro?.done;

  useEffect(() => {
    if (!accountId || status !== "ready") return;
    let cancelled = false;
    void claimFindLoveIntro(accountId, hasProfile).catch(() => false).then(show => {
      if (!cancelled) setIntro({ userId: accountId, show, done: !show });
    });
    return () => { cancelled = true; };
  }, [accountId, status, hasProfile]);
  const navigated = useRef(false);

  useEffect(() => {
    if (!splashDone || navigated.current || (user && status !== "ready")) return;
    navigated.current = true;
    router.replace((myProfile ? loveOnboardingRoute(onboardingStep) : "/love/onboarding") as any);
  }, [splashDone, user, status, myProfile, onboardingStep, router]);

  if (status === "error") {
    return <LoveScreenShell title="FindLove" onBack={() => router.replace("/(tabs)")}>
      <SectionState kind="error" message={error ?? "We couldn't load FindLove."} onRetry={() => void reload()} />
    </LoveScreenShell>;
  }
  if (intro?.userId === accountId && intro?.show && !intro.done) {
    return <View style={{ flex: 1, backgroundColor: colors.background }}><FindLoveSplash onDone={() => setIntro(current => current ? { ...current, done: true } : current)} /></View>;
  }
  return <LoveScreenShell title="FindLove" onBack={() => router.replace("/(tabs)")}>
    <SectionState kind="loading" message="Opening FindLove…" />
  </LoveScreenShell>;
}
