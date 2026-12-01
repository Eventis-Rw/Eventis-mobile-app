import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { MyLoveProfile, MyLoveProfileInput } from "@/constants/loveProfiles";
import { useAuth } from "@/context/AuthContext";
import { describeError } from "@/services/organiserService";
import {
  USE_FINDLOVE_API,
  buyMembership,
  fetchAgeVerification,
  fetchMyLoveProfile,
  resetDemoAgeVerification,
  saveMyLoveProfile,
  submitAgeVerification,
  type AgeVerificationInput,
  type LoveCheckoutResult,
  type LoveDemoOutcome,
  type LoveDemoVerificationOutcome,
  type LovePaymentMethod,
} from "@/services/findLoveService";
import { AGE_VERIFICATION_NOT_STARTED, type AgeVerification } from "@/utils/findLoveAgeVerification";
import {
  activeAccountType,
  hasActiveMembership,
  type LoveAccountType,
  type MembershipInterval,
} from "@/utils/findLoveMembership";

import { apiFetchLoveOnboarding } from "@/services/findLoveApi";
import { loveOnboardingStep, type LoveOnboardingStep } from "@/utils/findLoveOnboarding";

type Status = "idle" | "loading" | "ready" | "error";

interface MyLoveProfileContextValue {
  /** null once loaded means the member has not created a FindLove profile yet. */
  myProfile: MyLoveProfile | null;
  status: Status;
  error: string | null;
  /** Starts the first load. Safe to call repeatedly. */
  ensureLoaded: () => void;
  reload: () => Promise<void>;
  /** Creates or updates the profile. Throws so the form can show the error. */
  save: (input: MyLoveProfileInput) => Promise<MyLoveProfile>;
  /** Whose connection rules apply now: Private only with an active, paid Private membership. */
  accountType: LoveAccountType;
  /** Whether a paid plan is active. Public interactions are free after age approval. */
  hasMembership: boolean;
  canInteract: boolean;
  onboardingStep: LoveOnboardingStep;
  requiresPayment: boolean;
  /** Pays for a plan, then reloads the profile so the membership comes from the server. */
  buyMembership: (
    input: { type: LoveAccountType; interval: MembershipInterval; paymentMethod: LovePaymentMethod; payerPhone: string },
    demoOutcome?: LoveDemoOutcome,
  ) => Promise<LoveCheckoutResult>;
  /** The ID age check, as the server reports it. Browsing is available while it is reviewed. */
  verification: AgeVerification;
  /** Sends the ID photos; resolves with the new status. Throws on network errors. */
  submitVerification: (input: AgeVerificationInput, demoOutcome?: LoveDemoVerificationOutcome) => Promise<AgeVerification>;
  /** Re-reads only the ID check status. */
  refreshVerification: () => Promise<void>;
  /** Demo only: start the ID check again. */
  resetDemoVerification: () => Promise<void>;
}

const MyLoveProfileContext = createContext<MyLoveProfileContextValue | null>(null);

export function MyLoveProfileProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [myProfile, setMyProfile] = useState<MyLoveProfile | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<AgeVerification>(AGE_VERIFICATION_NOT_STARTED);
  const [onboardingStep, setOnboardingStep] = useState<LoveOnboardingStep>("verification");
  const demoPaymentSubmitted = useRef(false);
  const currentUser = useRef(userId);
  currentUser.current = userId;
  const loadedFor = useRef<string | null>(null);

  // A different account must never see the previous one's profile.
  useEffect(() => {
    if (loadedFor.current && loadedFor.current !== userId) {
      loadedFor.current = null;
      setMyProfile(null);
      setOnboardingStep("verification");
      demoPaymentSubmitted.current = false;
      setVerification(AGE_VERIFICATION_NOT_STARTED);
      setStatus("idle");
      setError(null);
    }
  }, [userId]);

  const reload = useCallback(async () => {
    if (!userId) return;
    loadedFor.current = userId;
    setStatus("loading");
    setError(null);
    try {
      // The ID check belongs to the account and comes before the profile exists.
      const [profile, ageCheck, serverStep] = await Promise.all([
        fetchMyLoveProfile(userId), fetchAgeVerification(userId),
        USE_FINDLOVE_API ? apiFetchLoveOnboarding() : Promise.resolve(null),
      ]);
      if (currentUser.current !== userId) return;
      setOnboardingStep(serverStep ?? loveOnboardingStep(profile, ageCheck, demoPaymentSubmitted.current));
      setVerification(ageCheck);
      setMyProfile(profile);
      setStatus("ready");
    } catch (err) {
      if (currentUser.current !== userId) return;
      setError(describeError(err, "We couldn't load your FindLove profile. Please try again."));
      setStatus("error");
    }
  }, [userId]);

  const ensureLoaded = useCallback(() => {
    if (userId && loadedFor.current !== userId) void reload();
  }, [userId, reload]);

  const save = useCallback(
    async (input: MyLoveProfileInput) => {
      if (!userId) throw new Error("Sign in to create your FindLove profile.");
      const saved = await saveMyLoveProfile(userId, input, myProfile === null);
      const step = USE_FINDLOVE_API ? await apiFetchLoveOnboarding() : loveOnboardingStep(saved, verification, demoPaymentSubmitted.current);
      if (currentUser.current !== userId) return saved;
      setMyProfile(saved);
      setOnboardingStep(step);
      setStatus("ready");
      return saved;
    },
    [userId, myProfile, verification],
  );

  const buyPlan = useCallback(
    async (
      input: { type: LoveAccountType; interval: MembershipInterval; paymentMethod: LovePaymentMethod; payerPhone: string },
      demoOutcome?: LoveDemoOutcome,
    ) => {
      if (!userId) throw new Error("Sign in to use FindLove.");
      const result = await buyMembership(userId, input, demoOutcome);
      if (result.status === "succeeded" || result.status === "pending") {
        try {
          const profile = await fetchMyLoveProfile(userId);
          if (!USE_FINDLOVE_API) demoPaymentSubmitted.current = true;
          const step = USE_FINDLOVE_API ? await apiFetchLoveOnboarding() : loveOnboardingStep(profile, verification, demoPaymentSubmitted.current);
          if (currentUser.current === userId) {
            setMyProfile(profile);
            setOnboardingStep(step);
          }
        } catch {
          // The payment result stands; the next reload picks up the membership.
        }
      }
      return result;
    },
    [userId, verification],
  );

  const submitVerification = useCallback(
    async (input: AgeVerificationInput, demoOutcome?: LoveDemoVerificationOutcome) => {
      if (!userId) throw new Error("Sign in to use FindLove.");
      const next = await submitAgeVerification(userId, input, demoOutcome);
      const step = USE_FINDLOVE_API ? await apiFetchLoveOnboarding() : loveOnboardingStep(myProfile, next, demoPaymentSubmitted.current);
      if (currentUser.current === userId) {
        setVerification(next);
        setOnboardingStep(step);
      }
      return next;
    },
    [userId, myProfile],
  );

  const refreshVerification = useCallback(async () => {
    if (!userId) return;
    const next = await fetchAgeVerification(userId);
    const step = USE_FINDLOVE_API ? await apiFetchLoveOnboarding() : loveOnboardingStep(myProfile, next, demoPaymentSubmitted.current);
    if (currentUser.current === userId) {
      setVerification(next);
      setOnboardingStep(step);
    }
  }, [userId, myProfile]);

  const resetDemoVerification = useCallback(async () => {
    if (!userId) return;
    await resetDemoAgeVerification(userId);
    const next = await fetchAgeVerification(userId);
    const step = USE_FINDLOVE_API ? await apiFetchLoveOnboarding() : loveOnboardingStep(myProfile, next, demoPaymentSubmitted.current);
    if (currentUser.current === userId) {
      setVerification(next);
      setOnboardingStep(step);
    }
  }, [userId, myProfile]);

  const accountType = activeAccountType(myProfile?.membership);
  const hasMembership = hasActiveMembership(myProfile?.membership);
  const requiresPayment = myProfile?.membership.type === "private" && !hasMembership;
  const canInteract = onboardingStep === "complete" && !!myProfile && verification.status === "verified" && !requiresPayment;

  const value = useMemo(
    () => ({
      myProfile,
      status,
      error,
      ensureLoaded,
      reload,
      save,
      accountType,
      hasMembership,
      canInteract,
      onboardingStep,
      requiresPayment,
      buyMembership: buyPlan,
      verification,
      submitVerification,
      refreshVerification,
      resetDemoVerification,
    }),
    [myProfile, status, error, ensureLoaded, reload, save, accountType, hasMembership, canInteract, onboardingStep, requiresPayment, buyPlan, verification, submitVerification, refreshVerification, resetDemoVerification],
  );

  return <MyLoveProfileContext.Provider value={value}>{children}</MyLoveProfileContext.Provider>;
}

/** Profile state without triggering a load, for providers that derive from it. */
export function useMyLoveProfileState() {
  const context = useContext(MyLoveProfileContext);
  if (!context) throw new Error("useMyLoveProfile must be used within MyLoveProfileProvider");
  return context;
}

/** For FindLove screens: loads the member's profile the first time one of them opens. */
export function useMyLoveProfile() {
  const context = useMyLoveProfileState();
  const { ensureLoaded } = context;
  useEffect(() => {
    ensureLoaded();
  }, [ensureLoaded]);
  return context;
}
