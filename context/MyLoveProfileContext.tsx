import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";

import type { MyLoveProfile, MyLoveProfileInput } from "@/constants/loveProfiles";
import { useAuth } from "@/context/AuthContext";
import { describeError } from "@/services/organiserService";
import {
  USE_FINDLOVE_API,
  LoveProfileInputError,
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

import { isFindLoveSignedOut, setFindLoveSignedOut } from "@/services/findLoveSession";

import { confirmFindLovePhonePreview, FINDLOVE_PHONE_VERIFICATION_ENABLED, readFindLovePhoneConfirmation, type FindLovePhoneConfirmation } from "@/services/findLovePhoneVerification";

type SessionStatus = "loading" | "active" | "signed_out" | "error";
type Status = "idle" | "loading" | "ready" | "error";

interface MyLoveProfileContextValue {
  sessionStatus: SessionStatus;
  sessionError: string | null;
  retrySession: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  phoneConfirmation: FindLovePhoneConfirmation | null;
  confirmPhone: (phone: string, code: string) => Promise<void>;
  resetPhoneConfirmation: () => void;
  /** null once loaded means the member has not created a FindLove profile yet. */
  myProfile: MyLoveProfile | null;
  status: Status;
  error: string | null;
  /** Starts the first load. Safe to call repeatedly. */
  ensureLoaded: () => void;
  reload: () => Promise<void>;
  /** Like reload(), but never flips `status` to "loading" — for background resume polling
   * (see the AppState effect below) where a visible loading flicker would be worse than a
   * brief staleness. Safe to call repeatedly; in-flight calls dedupe into one promise. */
  refreshMembershipStatus: () => Promise<void>;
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
  const [session, setSession] = useState<{ userId: string | undefined; status: SessionStatus; error: string | null }>({ userId: undefined, status: "loading", error: null });
  const sessionStatus: SessionStatus = !userId ? "signed_out" : session.userId === userId ? session.status : "loading";
  const sessionError = session.userId === userId ? session.error : null;
  const authUser = useRef(userId);
  authUser.current = userId;
  const sessionRevision = useRef(0);
  const retrySession = useCallback(async () => {
    const revision = ++sessionRevision.current;
    if (!userId) return;
    setSession({ userId, status: "loading", error: null });
    try {
      const signedOut = await isFindLoveSignedOut(userId);
      if (authUser.current === userId && revision === sessionRevision.current) setSession({ userId, status: signedOut ? "signed_out" : "active", error: null });
    } catch (err) {
      if (authUser.current === userId && revision === sessionRevision.current) setSession({ userId, status: "error", error: describeError(err, "We couldn't open FindLove. Please try again.") });
    }
  }, [userId]);
  useEffect(() => { void retrySession(); }, [retrySession]);

  const [phoneConfirmation, setPhoneConfirmation] = useState<FindLovePhoneConfirmation | null>(null);
  const [myProfile, setMyProfile] = useState<MyLoveProfile | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<AgeVerification>(AGE_VERIFICATION_NOT_STARTED);
  const [onboardingStep, setOnboardingStep] = useState<LoveOnboardingStep>("verification");
  const demoPaymentSubmitted = useRef(false);
  const currentUser = useRef(userId);
  currentUser.current = sessionStatus === "active" ? userId : undefined;
  const loadedFor = useRef<string | null>(null);
  const profileRevision = useRef(0);
  const profileUser = useRef(userId);

  // A different account must never see the previous one's profile.
  useEffect(() => {
    if (profileUser.current !== userId) {
      profileUser.current = userId;
      profileRevision.current++;
      loadedFor.current = null;
      setMyProfile(null);
      setPhoneConfirmation(null);
      setOnboardingStep("verification");
      demoPaymentSubmitted.current = false;
      setVerification(AGE_VERIFICATION_NOT_STARTED);
      setStatus("idle");
      setError(null);
    }
  }, [userId]);

  const signOut = useCallback(async () => {
    if (!userId) return;
    const revision = ++sessionRevision.current;
    await setFindLoveSignedOut(userId, true);
    if (authUser.current !== userId || revision !== sessionRevision.current) return;
    profileRevision.current++;
    currentUser.current = undefined;
    loadedFor.current = null;
    setSession({ userId, status: "signed_out", error: null });
    setMyProfile(null);
    setPhoneConfirmation(null);
    setVerification(AGE_VERIFICATION_NOT_STARTED);
    setOnboardingStep("verification");
    setStatus("idle");
    setError(null);
  }, [userId]);

  const signIn = useCallback(async () => {
    if (!userId) throw new Error("Sign in to Eventis to use FindLove.");
    const revision = ++sessionRevision.current;
    await setFindLoveSignedOut(userId, false);
    if (authUser.current !== userId || revision !== sessionRevision.current) return;
    profileRevision.current++;
    loadedFor.current = null;
    setStatus("idle");
    setError(null);
    setSession({ userId, status: "active", error: null });
  }, [userId]);

  const reload = useCallback(async () => {
    if (!userId || sessionStatus !== "active") return;
    const revision = ++profileRevision.current;
    loadedFor.current = userId;
    setStatus("loading");
    setError(null);
    try {
      // The ID check belongs to the account and comes before the profile exists.
      const [profile, ageCheck, serverStep, phone] = await Promise.all([
        fetchMyLoveProfile(userId), fetchAgeVerification(userId),
        USE_FINDLOVE_API ? apiFetchLoveOnboarding() : Promise.resolve(null),
        readFindLovePhoneConfirmation(userId),
      ]);
      if (currentUser.current !== userId || revision !== profileRevision.current) return;
      setOnboardingStep(serverStep ?? loveOnboardingStep(profile, ageCheck, demoPaymentSubmitted.current));
      setVerification(ageCheck);
      setPhoneConfirmation(phone);
      setMyProfile(profile);
      setStatus("ready");
    } catch (err) {
      if (currentUser.current !== userId || revision !== profileRevision.current) return;
      setError(describeError(err, "We couldn't load your FindLove profile. Please try again."));
      setStatus("error");
    }
  }, [userId, sessionStatus]);

  const ensureLoaded = useCallback(() => {
    if (sessionStatus === "active" && userId && loadedFor.current !== userId) void reload();
  }, [userId, reload, sessionStatus]);

  const membershipRefreshInFlight = useRef<Promise<void> | null>(null);
  const refreshMembershipStatus = useCallback(async () => {
    if (membershipRefreshInFlight.current) return membershipRefreshInFlight.current;
    const run = async () => {
      if (!userId || sessionStatus !== "active" || loadedFor.current !== userId) return;
      const revision = profileRevision.current;
      try {
        const [profile, ageCheck] = await Promise.all([fetchMyLoveProfile(userId), fetchAgeVerification(userId)]);
        if (currentUser.current !== userId || revision !== profileRevision.current) return;
        setMyProfile(profile);
        setVerification(ageCheck);
      } catch (err) {
        console.warn("Could not refresh FindLove membership status:", err);
      }
    };
    const pending = run().finally(() => {
      membershipRefreshInFlight.current = null;
    });
    membershipRefreshInFlight.current = pending;
    return pending;
  }, [userId, sessionStatus]);

  // Picks up an automatic (Paypack) membership payment confirming in the background,
  // the same way AuthContext.refreshOrganiserSubscription does for the organiser portal:
  // an immediate check, then every 30s while the app is foregrounded, plus an immediate
  // re-check whenever the app comes back to the foreground. Quiet (no loading flicker).
  useEffect(() => {
    if (!userId || sessionStatus !== "active") return;
    const check = () => void refreshMembershipStatus();
    check();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") check();
    }, 30_000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [userId, sessionStatus, refreshMembershipStatus]);

  const confirmPhone = useCallback(async (phone: string, code: string) => {
    if (!userId || sessionStatus !== "active") throw new Error("Sign in to FindLove first.");
    const confirmation = await confirmFindLovePhonePreview(userId, phone, code);
    if (currentUser.current === userId) setPhoneConfirmation(confirmation);
  }, [userId, sessionStatus]);
  const resetPhoneConfirmation = useCallback(() => setPhoneConfirmation(null), []);

  const save = useCallback(
    async (input: MyLoveProfileInput) => {
      if (!userId || sessionStatus !== "active") throw new Error("Sign in to create your FindLove profile.");
      if (FINDLOVE_PHONE_VERIFICATION_ENABLED && !myProfile && !phoneConfirmation) throw new LoveProfileInputError("phone", "Confirm your phone number to continue.");
      const saved = await saveMyLoveProfile(userId, input, myProfile === null);
      const step = USE_FINDLOVE_API ? await apiFetchLoveOnboarding() : loveOnboardingStep(saved, verification, demoPaymentSubmitted.current);
      if (currentUser.current !== userId) return saved;
      setMyProfile(saved);
      setOnboardingStep(step);
      setStatus("ready");
      return saved;
    },
    [userId, myProfile, verification, phoneConfirmation, sessionStatus],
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
      const localStep = loveOnboardingStep(myProfile, next, demoPaymentSubmitted.current);
      if (currentUser.current === userId) {
        setVerification(next);
        setOnboardingStep(localStep);
      }
      if (USE_FINDLOVE_API) {
        void apiFetchLoveOnboarding()
          .then((serverStep) => {
            if (currentUser.current === userId) setOnboardingStep(serverStep);
          })
          .catch(() => {});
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
  const canInteract = sessionStatus === "active" && onboardingStep === "complete" && !!myProfile && verification.status === "verified" && !requiresPayment;

  const value = useMemo(
    () => ({
      sessionStatus,
      sessionError,
      retrySession,
      signIn,
      signOut,
      phoneConfirmation,
      confirmPhone,
      resetPhoneConfirmation,
      myProfile,
      status,
      error,
      ensureLoaded,
      reload,
      refreshMembershipStatus,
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
    [sessionStatus, sessionError, retrySession, signIn, signOut, phoneConfirmation, confirmPhone, resetPhoneConfirmation, myProfile, status, error, ensureLoaded, reload, refreshMembershipStatus, save, accountType, hasMembership, canInteract, onboardingStep, requiresPayment, buyPlan, verification, submitVerification, refreshVerification, resetDemoVerification],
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
