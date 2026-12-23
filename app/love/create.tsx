import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { Redirect, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import {
  AboutAndPlanStep,
  GoalStep,
  InterestsStep,
} from "@/components/love/CreateProfileSteps";
import { LovePhoneVerification } from "@/components/love/LovePhoneVerification";
import {
  LoveProfileForm,
  type LoveProfileFormErrors,
  type LoveProfileFormValues,
} from "@/components/love/LoveProfileForm";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { FINDLOVE_PHONE_VERIFICATION_ENABLED } from "@/services/findLovePhoneVerification";
import { LoveProfileInputError } from "@/services/findLoveService";
import { describeError } from "@/services/organiserService";
import { hasSubmittedAgeVerification, loveOnboardingRoute } from "@/utils/findLoveOnboarding";
import { validateLovePhotos } from "@/utils/findLovePhotos";
import {
  isAdult,
  MIN_LOVE_AGE,
  validateLoveBio,
  validateLoveCountry,
  validateLoveGender,
  validateLoveInterestedIn,
  validateLoveInterests,
  validateLoveLookingFor,
  validateLoveNeighborhood,
  validateLoveUsername,
  type LoveRelationshipGoal,
} from "@/utils/findLoveProfile";

type WizardStep = 1 | 2 | 3 | 4;

const CREATE_DRAFT_PREFIX = "@findlove_create_draft_v1:";

interface ExtrasState {
  relationshipGoal?: LoveRelationshipGoal;
  interests: string[];
  bio: string;
  lookingFor: string;
  neighborhood?: string;
}

interface CreateDraftPayload {
  step?: WizardStep;
  values?: Partial<LoveProfileFormValues>;
  extras?: Partial<ExtrasState>;
}

/**
 * 4-step guided FindLove profile creation:
 * 1. Photos, Basics & Phone
 * 2. Why you're here (Relationship goal)
 * 3. Interests & Hobbies
 * 4. Bio, Character, Area & Membership
 */
export default function CreateLoveProfileScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const {
    myProfile,
    status,
    save,
    verification,
    onboardingStep,
    error,
    reload,
    phoneConfirmation,
    confirmPhone,
    resetPhoneConfirmation,
    sessionStatus,
    sessionError,
    retrySession,
  } = useMyLoveProfile();

  const [step, setStep] = useState<WizardStep>(1);
  const [values, setValues] = useState<LoveProfileFormValues>({
    username: "",
    photoUrls: [],
    accountType: "public",
    membershipInterval: "month",
  });
  const [extras, setExtras] = useState<ExtrasState>({
    interests: [],
    bio: "",
    lookingFor: "",
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [step1Attempted, setStep1Attempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<LoveProfileFormErrors>({});
  const [extraErrors, setExtraErrors] = useState<{
    bio?: string;
    interests?: string;
    lookingFor?: string;
    neighborhood?: string;
  }>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draftLoadedFor, setDraftLoadedFor] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const draftKey = user?.id ? `${CREATE_DRAFT_PREFIX}${user.id}` : null;

  // Restore autosaved Create Profile draft for this account
  useEffect(() => {
    if (!draftKey || myProfile) return;
    let active = true;
    AsyncStorage.getItem(draftKey)
      .then((raw) => {
        if (!active) return;
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as CreateDraftPayload;
            if (parsed?.values && typeof parsed.values === "object") {
              setValues((prev) => ({
                ...prev,
                username: typeof parsed.values?.username === "string" ? parsed.values.username : prev.username,
                gender: parsed.values?.gender ?? prev.gender,
                interestedIn: parsed.values?.interestedIn ?? prev.interestedIn,
                country: typeof parsed.values?.country === "string" ? parsed.values.country : prev.country,
                accountType: parsed.values?.accountType ?? prev.accountType,
                membershipInterval: parsed.values?.membershipInterval ?? prev.membershipInterval,
                photoUrls: Array.isArray(parsed.values?.photoUrls)
                  ? parsed.values.photoUrls.map((u) => (typeof u === "string" ? u : ""))
                  : prev.photoUrls,
              }));
            }
            if (parsed?.extras && typeof parsed.extras === "object") {
              setExtras((prev) => ({
                ...prev,
                relationshipGoal: parsed.extras?.relationshipGoal ?? prev.relationshipGoal,
                interests: Array.isArray(parsed.extras?.interests)
                  ? parsed.extras.interests.filter((i): i is string => typeof i === "string")
                  : prev.interests,
                bio: typeof parsed.extras?.bio === "string" ? parsed.extras.bio : prev.bio,
                lookingFor: typeof parsed.extras?.lookingFor === "string" ? parsed.extras.lookingFor : prev.lookingFor,
                neighborhood: typeof parsed.extras?.neighborhood === "string" ? parsed.extras.neighborhood : prev.neighborhood,
              }));
            }
            if (parsed?.step && [1, 2, 3, 4].includes(parsed.step)) {
              setStep(parsed.step);
            }
          } catch {
            // Ignore malformed draft
          }
        }
        setDraftLoadedFor(draftKey);
      })
      .catch(() => {
        if (active) setDraftLoadedFor(draftKey);
      });
    return () => {
      active = false;
    };
  }, [draftKey, myProfile]);

  // Silently autosave draft whenever step, basics, photos, or personality extras change
  useEffect(() => {
    if (!draftKey || draftLoadedFor !== draftKey || myProfile) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const payload: CreateDraftPayload = { step, values, extras };
      void AsyncStorage.setItem(draftKey, JSON.stringify(payload)).catch(() => {});
    }, 250);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [draftKey, draftLoadedFor, myProfile, step, values, extras]);

  const errors = useMemo<LoveProfileFormErrors>(() => {
    const shown = (key: keyof LoveProfileFormErrors) => step1Attempted || touched[key];
    return {
      username: serverErrors.username ?? (shown("username") ? validateLoveUsername(values.username) : undefined),
      gender: shown("gender") ? validateLoveGender(values.gender) : undefined,
      interestedIn: shown("interestedIn") ? validateLoveInterestedIn(values.interestedIn) : undefined,
      country: serverErrors.country ?? (shown("country") ? validateLoveCountry(values.country) : undefined),
      accountType: shown("accountType") && !values.accountType ? "Choose Public or Private." : undefined,
      phone: serverErrors.phone ?? (FINDLOVE_PHONE_VERIFICATION_ENABLED && shown("phone") && !phoneConfirmation ? "Confirm your phone number to continue." : undefined),
      photoUrls: serverErrors.photoUrls ?? (shown("photoUrls") ? validateLovePhotos(values.photoUrls) : undefined),
    };
  }, [values, touched, step1Attempted, serverErrors, phoneConfirmation]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/love" as any));

  const goBack = () => {
    if (saving) return;
    if (step > 1) {
      if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
      setStep((current) => (current - 1) as WizardStep);
      return;
    }
    leave();
  };

  if (!user) {
    return (
      <LoveScreenShell title="Create profile" onBack={leave}>
        <SectionState
          kind="empty"
          icon="person-outline"
          title="Sign in to use FindLove"
          message="Your FindLove profile is linked to your Eventis account."
          actionLabel="Sign in"
          onAction={() => router.replace("/auth/login" as any)}
        />
      </LoveScreenShell>
    );
  }

  if (sessionStatus === "error") {
    // Without this branch, a session that fails to restore (sessionStatus never reaches
    // "active") leaves ensureLoaded()'s guard permanently unmet, so `status` never leaves
    // "idle" — this screen would otherwise show "Checking your FindLove profile…" forever
    // with no way to recover.
    return (
      <LoveScreenShell title="Create profile" onBack={leave}>
        <SectionState kind="error" message={sessionError ?? "We couldn't open FindLove. Please try again."} onRetry={() => void retrySession()} />
      </LoveScreenShell>
    );
  }

  if (status === "loading" || status === "idle") {
    return <View style={[styles.flex, { backgroundColor: colors.background }]} />;
  }

  if (status === "error") {
    return (
      <LoveScreenShell title="Create profile" onBack={leave}>
        <SectionState
          kind="error"
          message={error ?? "We couldn't load your profile."}
          onRetry={() => void reload()}
        />
      </LoveScreenShell>
    );
  }

  if (myProfile && onboardingStep !== "complete" && onboardingStep !== "profile") {
    return <Redirect href={loveOnboardingRoute(onboardingStep) as any} />;
  }

  if (myProfile) {
    return (
      <LoveScreenShell title="Create profile" onBack={leave}>
        <SectionState
          kind="empty"
          icon="heart-outline"
          title="You already have a profile"
          message={`You're on FindLove as ${myProfile.username}.`}
          actionLabel="Edit my profile"
          onAction={() => router.replace("/love/edit" as any)}
        />
      </LoveScreenShell>
    );
  }

  if (!hasSubmittedAgeVerification(verification)) {
    return <Redirect href={{ pathname: "/love/verify", params: { from: "create" } } as any} />;
  }

  const dateOfBirth = verification.dateOfBirth ?? "";

  if (!isAdult(dateOfBirth)) {
    return (
      <LoveScreenShell title="FindLove" onBack={leave}>
        <View style={styles.blocked}>
          <View style={[styles.blockedIcon, { backgroundColor: colors.secondary }]}>
            <Ionicons name="hand-left-outline" size={32} color={colors.primary} />
          </View>
          <Text style={[styles.blockedTitle, { color: colors.foreground }]}>
            FindLove is for adults only
          </Text>
          <Text style={[styles.blockedText, { color: colors.mutedForeground }]}>
            You need to be {MIN_LOVE_AGE} or older to create a FindLove profile. You can keep using
            everything else on Eventis.
          </Text>
          <Pressable
            onPress={() => router.replace("/(tabs)" as any)}
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Back to events</Text>
          </Pressable>
        </View>
      </LoveScreenShell>
    );
  }

  const validateStep1 = (): boolean => {
    setStep1Attempted(true);
    setSaveError(null);
    const hasStep1Errors =
      (FINDLOVE_PHONE_VERIFICATION_ENABLED && !phoneConfirmation) ||
      !!validateLovePhotos(values.photoUrls) ||
      !!validateLoveUsername(values.username) ||
      !!validateLoveGender(values.gender) ||
      !!validateLoveInterestedIn(values.interestedIn) ||
      !!validateLoveCountry(values.country);
    if (hasStep1Errors || !values.gender || !values.interestedIn || !values.country) {
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }
      return false;
    }
    return true;
  };

  const advance = () => {
    if (saving) return;
    if (step === 1 && !validateStep1()) return;
    if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
    setSaveError(null);
    setStep((current) => Math.min(4, current + 1) as WizardStep);
  };

  const submit = async () => {
    if (saving) return;
    if (!validateStep1()) {
      setStep(1);
      return;
    }

    const bioErr = validateLoveBio(extras.bio);
    const interestsErr = validateLoveInterests(extras.interests);
    const lookingErr = validateLoveLookingFor(extras.lookingFor);
    const areaErr = validateLoveNeighborhood(extras.neighborhood, values.country);
    if (bioErr || interestsErr || lookingErr || areaErr || !values.accountType) {
      setExtraErrors({
        bio: bioErr,
        interests: interestsErr,
        lookingFor: lookingErr,
        neighborhood: areaErr,
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      }
      return;
    }

    setExtraErrors({});
    setSaveError(null);
    setSaving(true);
    try {
      await save({
        username: values.username,
        gender: values.gender!,
        interestedIn: values.interestedIn!,
        country: values.country!,
        dateOfBirth,
        accountType: values.accountType,
        photoUrls: values.photoUrls,
        confirmedAdult: true,
        bio: extras.bio.trim() || undefined,
        interests: extras.interests,
        relationshipGoal: extras.relationshipGoal,
        lookingFor: extras.lookingFor.trim() || undefined,
        neighborhood: extras.neighborhood,
      });
      if (draftKey) {
        void AsyncStorage.removeItem(draftKey).catch(() => {});
      }
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      router.replace(
        values.accountType === "private"
          ? ({
              pathname: "/love/membership",
              params: {
                from: "create",
                interval: values.membershipInterval ?? "month",
                accountType: "private",
              },
            } as any)
          : "/love/(tabs)"
      );
    } catch (err) {
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      if (err instanceof LoveProfileInputError) {
        if (
          err.field === "username" ||
          err.field === "country" ||
          err.field === "photoUrls" ||
          err.field === "phone"
        ) {
          setServerErrors({ [err.field]: err.message });
          setStep(1);
        } else if (
          err.field === "bio" ||
          err.field === "interests" ||
          err.field === "lookingFor" ||
          err.field === "neighborhood"
        ) {
          setExtraErrors({ [err.field]: err.message });
          setStep(err.field === "interests" ? 3 : 4);
        } else {
          setSaveError(err.message);
        }
      } else {
        setSaveError(describeError(err, "We couldn't create your profile. Please try again."));
      }
    } finally {
      setSaving(false);
    }
  };

  const step1Ready = Boolean(
    (!FINDLOVE_PHONE_VERIFICATION_ENABLED || phoneConfirmation) &&
      !validateLovePhotos(values.photoUrls) &&
      !validateLoveUsername(values.username) &&
      !validateLoveGender(values.gender) &&
      !validateLoveInterestedIn(values.interestedIn) &&
      !validateLoveCountry(values.country) &&
      values.gender &&
      values.interestedIn &&
      values.country
  );

  const canContinue =
    step === 1
      ? step1Ready
      : step === 2
        ? Boolean(extras.relationshipGoal)
        : step === 3
          ? extras.interests.length >= 3
          : step1Ready &&
            Boolean(values.accountType) &&
            !validateLoveBio(extras.bio) &&
            !validateLoveInterests(extras.interests) &&
            !validateLoveLookingFor(extras.lookingFor) &&
            !validateLoveNeighborhood(extras.neighborhood, values.country);

  const canSkip = step === 2 || step === 3;
  const skipBtn = canSkip ? (
    <Pressable
      onPress={advance}
      disabled={saving}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Skip this step"
      style={({ pressed }) => [styles.skipBtn, { opacity: pressed ? 0.65 : 1 }]}
    >
      <Text style={styles.skipText}>Skip</Text>
    </Pressable>
  ) : undefined;

  const ctaLabel =
    step < 4
      ? "Continue"
      : values.accountType === "private"
        ? "Continue to payment"
        : "Create profile";

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior="padding"
      automaticOffset={Platform.OS !== "web"}
    >
      <LoveScreenShell
        title="Create profile"
        onBack={goBack}
        right={skipBtn}
      >
        {saveError ? <InlineError message={saveError} /> : null}

        <Animated.View
          key={`step-${step}`}
          entering={Platform.OS !== "web" ? FadeInRight.duration(260) : undefined}
        >
          {step === 1 ? (
            <View style={styles.stepWrap}>
              <View style={styles.intro}>
                <Text style={[styles.introTitle, { color: colors.foreground }]}>
                  Build your profile
                </Text>
                <Text style={[styles.introSub, { color: colors.mutedForeground }]}>
                  Your Eventis name and number stay private.
                </Text>
              </View>
              <LoveProfileForm
                showAccountType={false}
                values={values}
                errors={errors}
                onChange={(next) => {
                  setSaveError(null);
                  setServerErrors({});
                  // Clear neighborhood if user switched country
                  if (next.country !== values.country) {
                    setExtras((prev) => ({ ...prev, neighborhood: undefined }));
                  }
                  setValues(next);
                }}
                onBlur={(field) => setTouched((t) => ({ ...t, [field]: true }))}
                phoneSetup={
                  FINDLOVE_PHONE_VERIFICATION_ENABLED ? (
                    <LovePhoneVerification
                      key={user.id}
                      confirmation={phoneConfirmation}
                      onConfirm={confirmPhone}
                      onReset={() => {
                        resetPhoneConfirmation();
                        setServerErrors((previous) => ({ ...previous, phone: undefined }));
                      }}
                      error={errors.phone}
                      disabled={saving}
                    />
                  ) : undefined
                }
                disabled={saving}
              />
            </View>
          ) : step === 2 ? (
            <GoalStep
              value={extras.relationshipGoal}
              onChange={(relationshipGoal) =>
                setExtras((prev) => ({ ...prev, relationshipGoal }))
              }
              disabled={saving}
            />
          ) : step === 3 ? (
            <InterestsStep
              value={extras.interests}
              onChange={(interests) => {
                setExtraErrors((prev) => ({ ...prev, interests: undefined }));
                setExtras((prev) => ({ ...prev, interests }));
              }}
              error={extraErrors.interests}
              disabled={saving}
            />
          ) : (
            <AboutAndPlanStep
              bio={extras.bio}
              lookingFor={extras.lookingFor}
              country={values.country}
              neighborhood={extras.neighborhood}
              accountType={values.accountType}
              membershipInterval={values.membershipInterval ?? "month"}
              onChangeBio={(bio) => {
                setExtraErrors((prev) => ({ ...prev, bio: undefined }));
                setExtras((prev) => ({ ...prev, bio }));
              }}
              onChangeLookingFor={(lookingFor) => {
                setExtraErrors((prev) => ({ ...prev, lookingFor: undefined }));
                setExtras((prev) => ({ ...prev, lookingFor }));
              }}
              onChangeNeighborhood={(neighborhood) => {
                setExtraErrors((prev) => ({ ...prev, neighborhood: undefined }));
                setExtras((prev) => ({ ...prev, neighborhood }));
              }}
              onSelectAccountType={(accountType) =>
                setValues((prev) => ({ ...prev, accountType }))
              }
              onSelectInterval={(membershipInterval) =>
                setValues((prev) => ({ ...prev, membershipInterval }))
              }
              errors={{
                bio: extraErrors.bio,
                lookingFor: extraErrors.lookingFor,
                neighborhood: extraErrors.neighborhood,
                accountType: errors.accountType,
              }}
              disabled={saving}
            />
          )}
        </Animated.View>

        <Pressable
          onPress={step < 4 ? advance : () => void submit()}
          disabled={saving || !canContinue}
          style={({ pressed }) => [
            styles.primaryBtn,
            canContinue
              ? {
                  backgroundColor: colors.primary,
                  shadowColor: colors.primary,
                  shadowOpacity: 0.4,
                  shadowRadius: 16,
                  shadowOffset: { width: 0, height: 6 },
                  elevation: 8,
                }
              : styles.primaryBtnDisabled,
            {
              opacity: saving || (pressed && canContinue) ? 0.86 : 1,
              transform: [{ scale: pressed && !saving && canContinue ? 0.985 : 1 }],
            },
          ]}
          accessibilityRole="button"
          accessibilityState={{ busy: saving, disabled: saving || !canContinue }}
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text
              style={[
                styles.primaryText,
                !canContinue && { color: "rgba(255, 255, 255, 0.36)" },
              ]}
            >
              {ctaLabel}
            </Text>
          )}
        </Pressable>

        {saving ? (
          <Text
            style={[
              styles.savingHint,
              { color: colors.mutedForeground, marginBottom: insets.bottom + 24 },
            ]}
          >
            Saving your profile…
          </Text>
        ) : (
          <View style={{ marginBottom: insets.bottom + 24 }} />
        )}
      </LoveScreenShell>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stepWrap: { gap: 18 },
  intro: { gap: 4 },
  introTitle: { fontSize: 25, fontFamily: "Inter_700Bold", letterSpacing: -0.6 },
  introSub: { fontSize: 13.5, lineHeight: 20, fontFamily: "Inter_400Regular" },
  skipBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  skipText: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  primaryBtn: {
    minHeight: 54,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
    marginTop: 6,
  },
  primaryBtnDisabled: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  primaryText: { color: "#FFFFFF", fontSize: 15.5, fontFamily: "Inter_700Bold" },
  savingHint: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 10,
  },
  blocked: { alignItems: "center", paddingVertical: 40, gap: 14 },
  blockedIcon: {
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  blockedTitle: { fontSize: 22, fontFamily: "Inter_700Bold", textAlign: "center" },
  blockedText: {
    fontSize: 14,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 420,
  },
});
