import { useRouter } from "expo-router";
import { useCallback } from "react";

import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";

/** Check access before mounting chat, including its recorder and message-loading effects. */
export function useLoveMessageNavigation() {
  const router = useRouter();
  const { sessionStatus, status, onboardingStep, myProfile, verification, requiresPayment } = useMyLoveProfile();
  return useCallback((profileId: string, onAllowed?: () => void) => {
    if (sessionStatus === "loading") return;
    if (sessionStatus !== "active") { router.push("/love/onboarding"); return; }
    if (status === "loading" || status === "idle") return;
    if (status === "error") { router.push("/love"); return; }
    if (onboardingStep !== "complete") { router.push(loveOnboardingRoute(onboardingStep) as any); return; }
    if (!myProfile) { router.push("/love/create"); return; }
    if (verification.status !== "verified") {
      router.push({ pathname: "/love/verify", params: { from: "interaction" } });
      return;
    }
    if (requiresPayment) {
      router.push({ pathname: "/love/membership", params: { from: "interaction" } });
      return;
    }
    if (onAllowed) onAllowed();
    else router.push({ pathname: "/love/chat/[id]", params: { id: profileId } });
  }, [router, sessionStatus, status, onboardingStep, myProfile, verification.status, requiresPayment]);
}
