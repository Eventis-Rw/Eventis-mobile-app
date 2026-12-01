import type { MyLoveProfile } from "@/constants/loveProfiles";
import type { AgeVerification } from "@/utils/findLoveAgeVerification";
import { hasActiveMembership } from "@/utils/findLoveMembership";

export type LoveOnboardingStep = "verification" | "profile" | "payment" | "complete";

export function hasSubmittedAgeVerification(verification: AgeVerification): boolean {
  return ["processing", "manual_review", "verified"].includes(verification.status);
}

/** Demo equivalent of the server's onboarding gate. Approval is needed for interactions. */
export function loveOnboardingStep(profile: MyLoveProfile | null, verification: AgeVerification, submittedPayment = false): LoveOnboardingStep {
  if (!hasSubmittedAgeVerification(verification)) return "verification";
  if (!profile) return "profile";
  if (profile.membership.type === "private" && !hasActiveMembership(profile.membership) && !submittedPayment) return "payment";
  return "complete";
}

export function loveOnboardingRoute(step: LoveOnboardingStep) {
  return { verification: "/love/verify", profile: "/love/create", payment: "/love/membership", complete: "/love/(tabs)" }[step];
}

/** Show only the approvals that are still outstanding. Public never waits for payment. */
export function loveReviewNotice(verification: AgeVerification, requiresPayment: boolean): string | null {
  const waitingForAge = verification.status !== "verified";
  if (waitingForAge && requiresPayment) return "Waiting for age and payment verification";
  if (waitingForAge) return "Waiting for age verification";
  if (requiresPayment) return "Waiting for payment verification";
  return null;
}
