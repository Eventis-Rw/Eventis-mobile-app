import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, BackHandler, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { OrganiserFlowHeader } from "@/components/OrganiserFlowHeader";
import { AutomaticFindLoveCheckout } from "@/components/payments/AutomaticFindLoveCheckout";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { CurrentPlanCard, membershipPlanInterval } from "@/components/love/CurrentPlanCard";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { Section } from "@/components/love/LoveProfileForm";
import { COUNTRIES, PhoneInput, type Country } from "@/components/PhoneInput";
import { InlineError, SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { usePaymentMode } from "@/hooks/usePaymentMode";
import { describeError } from "@/services/organiserService";
import { apiFetchInstallmentPlans, apiFindInstallmentPlan, type ApiInstallmentPlan } from "@/services/findLoveApi";
import {
  USE_FINDLOVE_API,
  type LoveDemoOutcome,
  type LovePaymentMethod,
} from "@/services/findLoveService";
import {
  fetchManualPaymentMethods,
  fetchMyManualPayments,
  formatManualMethodUssd,
  formatMinorAmount,
  isDuplicateManualPaymentError,
  submitManualPayment,
  uploadPaymentReceipt,
  type ManualPaymentMethod,
  type ManualPaymentSubmission,
} from "@/services/manualPaymentsService";
import {
  formatMembershipPrice,
  MEMBERSHIP_BENEFITS,
  MEMBERSHIP_INTERVALS,
  membershipPlan,
  type LoveAccountType,
  type MembershipInterval,
} from "@/utils/findLoveMembership";
import { formatDateOfBirth } from "@/utils/findLoveProfile";

const METHODS: { id: LovePaymentMethod; label: string; badge: string; color: string }[] = [
  { id: "mtn_momo", label: "MTN MoMo", badge: "*182#", color: "#F59E0B" },
  { id: "airtel_money", label: "Airtel Money", badge: "*500#", color: "#EF4444" },
];

const SHOW_DEMO_CONTROLS = __DEV__ && !USE_FINDLOVE_API;

const TYPE_LABEL: Record<LoveAccountType, string> = { public: "Public", private: "Private" };

const TYPE_DESCRIPTION: Record<LoveAccountType, string> = {
  public: "Affordable tier · Discover & connect with Public members, basic filters & text/photo chat.",
  private: "VIP tier · Hidden from Public accounts, discover everyone, advanced filters, calls & passcode lock.",
};

const PROVIDER_LABEL: Record<ManualPaymentMethod["provider"], string> = { mtn_momo: "MTN MoMo", airtel_money: "Airtel Money" };

const MTN_LOGO = require("@/assets/images/mtn-logo.png");
const AIRTEL_LOGO = require("@/assets/images/airtel-logo.png");

const USSD_CODES: Record<ManualPaymentMethod["provider"], string> = {
  mtn_momo: "*182*8*1*0202565#",
  airtel_money: "*185*9*33918481#",
};

const MERCHANT_NAME = "Travelis Rwanda Ltd";

const DEFAULT_FINDLOVE_METHODS: ManualPaymentMethod[] = [
  {
    id: "fallback-mtn-momo",
    provider: "mtn_momo",
    platform: "findlove",
    accountName: MERCHANT_NAME,
    momoCode: "0202565",
    phoneNumber: "",
    instructions: "Dial *182*8*1*0202565# to pay Travelis Rwanda Ltd, then upload your confirmation screenshot.",
    currency: "RWF",
    displayOrder: 1,
  },
  {
    id: "fallback-airtel-money",
    provider: "airtel_money",
    platform: "findlove",
    accountName: MERCHANT_NAME,
    momoCode: "33918481",
    phoneNumber: "",
    instructions: "Dial *185*9*33918481# to pay Travelis Rwanda Ltd, then upload your confirmation screenshot.",
    currency: "RWF",
    displayOrder: 2,
  },
];

function isFallbackMethodId(id: string): boolean {
  return id.startsWith("fallback-");
}

/** Splits a stored number like "+250 788 587 420" into a known country and the local digits. */
function splitPhone(phone?: string): { country: Country; local: string } {
  const compact = (phone ?? "").replace(/\s/g, "");
  const country = COUNTRIES.find((c) => compact.startsWith(c.code));
  return country
    ? { country, local: compact.slice(country.code.length) }
    : { country: COUNTRIES[0], local: compact.replace(/^\+/, "") };
}

/**
 * FindLove membership checkout. Two entirely separate flows, picked once at
 * the top so neither one's hooks or JSX ever mix:
 *  - ManualMembershipCheckout (EXPO_PUBLIC_USE_FINDLOVE_API=true): the real
 *    manual-payment flow (pick a method, pay out of band, upload a
 *    screenshot, wait for admin review).
 *  - DemoMembershipCheckout (flag off): the original local demo, untouched.
 */
/**
 * Which of ManualMembershipCheckout / AutomaticFindLoveCheckout renders is decided by the
 * admin's live payment-mode switch (GET /api/v1/payments/mode?platform=findlove), never by
 * anything the client chooses — see docs/guides/paypack-subscriptions.md in Eventis-api.
 */
export default function LoveMembershipScreen() {
  const router = useRouter();
  const { mode, recheck, retry } = usePaymentMode("findlove", USE_FINDLOVE_API);

  if (!USE_FINDLOVE_API) return <DemoMembershipCheckout />;
  if (mode === "loading") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (mode === "error") {
    return (
      <LoveScreenShell
        title="Membership"
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/love" as any))}
      >
        <SectionState kind="error" message="We couldn't check how payments work right now." onRetry={retry} />
      </LoveScreenShell>
    );
  }
  return mode === "automatic" ? (
    <AutomaticFindLoveCheckout />
  ) : (
    <ManualMembershipCheckout onPaymentModeMaybeChanged={recheck} />
  );
}


// ---------------------------------------------------------------------------
// Real flow: manual payment (pick plan -> pick method & pay -> upload receipt -> submitted)
// ---------------------------------------------------------------------------

type RealStep = "plan" | "method" | "result";

function formatWholeAmount(amountMinor: string): string {
  try {
    const amount = BigInt(amountMinor || "0");
    return amount.toLocaleString("en-US");
  } catch {
    return amountMinor || "0";
  }
}

function ManualMembershipCheckout({ onPaymentModeMaybeChanged }: { onPaymentModeMaybeChanged: () => Promise<void> | undefined }) {
  const colors = useColors();
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { from, interval, accountType: accountTypeParam } = useLocalSearchParams<{ from?: string; interval?: string; accountType?: string }>();
  const { user } = useAuth();
  const { myProfile, status, error, hasMembership, reload, sessionStatus, sessionError, retrySession } = useMyLoveProfile();

  const [selectedType, setSelectedType] = useState<LoveAccountType>(
    accountTypeParam === "public" ? "public" : accountTypeParam === "private" || from === "upgrade" ? "private" : "public",
  );
  const [period, setPeriod] = useState<MembershipInterval>(
    MEMBERSHIP_INTERVALS.find((option) => option.id === interval)?.id ?? "month",
  );
  const [step, setStep] = useState<RealStep>("plan");
  // Once the profile is in, start on the plan the member has (or last had) — unless the
  // link that opened this screen already chose a period or tier.
  const presetPeriodDone = React.useRef(false);
  useEffect(() => {
    if (presetPeriodDone.current || !myProfile) return;
    presetPeriodDone.current = true;
    const current = membershipPlanInterval(myProfile.membership);
    if (!MEMBERSHIP_INTERVALS.some((option) => option.id === interval) && current) setPeriod(current);
    if (!accountTypeParam && from !== "upgrade") {
      setSelectedType(myProfile.membership.type === "private" ? "private" : "public");
    }
  }, [myProfile, interval, accountTypeParam, from]);
  const [resolvingPlan, setResolvingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [realPlan, setRealPlan] = useState<ApiInstallmentPlan | null>(null);

  // Live plans from backend for BOTH Public and Private tiers
  const [planCatalog, setPlanCatalog] = useState<Record<LoveAccountType, ApiInstallmentPlan[]>>({
    public: [],
    private: [],
  });
  const [planCatalogLoading, setPlanCatalogLoading] = useState(true);
  const [planCatalogError, setPlanCatalogError] = useState<string | null>(null);

  const loadPlanCatalog = async () => {
    setPlanCatalogLoading(true);
    setPlanCatalogError(null);
    try {
      const [publicPlans, privatePlans] = await Promise.all([
        apiFetchInstallmentPlans("public").catch(() => []),
        apiFetchInstallmentPlans("private").catch(() => []),
      ]);
      if (publicPlans.length === 0 && privatePlans.length === 0) {
        throw new Error("No membership plans are available right now.");
      }
      setPlanCatalog({ public: publicPlans, private: privatePlans });
    } catch (err) {
      setPlanCatalogError(describeError(err, "We couldn't load membership prices."));
    } finally {
      setPlanCatalogLoading(false);
    }
  };

  useEffect(() => {
    void loadPlanCatalog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A member who already submitted a payment and is waiting on admin review
  // must see that status, not the plan picker again — letting them re-submit
  // while one is already pending would create a duplicate the server has to
  // sort out, and hides the fact that one is already on its way.
  const [pendingCheckDone, setPendingCheckDone] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const page = await fetchMyManualPayments({ platform: "findlove", limit: 5 });
        const open = page.items.find((item) => item.status === "pending" || item.status === "under_review");
        if (!cancelled && open) {
          setSubmission(open);
          setStep("result");
        }
      } catch {
        // If this check fails, fall through to the normal flow rather than blocking it.
      } finally {
        if (!cancelled) setPendingCheckDone(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const planFor = (accountType: LoveAccountType, intervalId: MembershipInterval) =>
    planCatalog[accountType].find((row) => row.interval === intervalId);
  const periodLabelFor = (intervalId: MembershipInterval) =>
    MEMBERSHIP_INTERVALS.find((option) => option.id === intervalId)?.periodLabel ?? intervalId;

  const [methods, setMethods] = useState<ManualPaymentMethod[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [confirmModalVisible, setConfirmModalVisible] = useState(false);
  const [receiptUri, setReceiptUri] = useState<string | undefined>();
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicatePayment, setDuplicatePayment] = useState(false);
  const [submission, setSubmission] = useState<ManualPaymentSubmission | null>(null);
  const [receiptCropSource, setReceiptCropSource] = useState<{
    uri: string;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (!submitting && !confirmModalVisible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (submitting) return true;
      if (confirmModalVisible) {
        setConfirmModalVisible(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [submitting, confirmModalVisible]);

  const leave = () => {
    if (from === "create" || !router.canGoBack()) router.replace("/love" as any);
    else router.back();
  };

  if (!user || status !== "ready" || !myProfile) {
    return (
      <LoveScreenShell title="Membership" onBack={leave}>
        {sessionStatus === "error" ? (
          // Without this branch, a session that fails to restore (sessionStatus never
          // reaches "active") leaves ensureLoaded()'s guard permanently unmet, so `status`
          // never leaves "idle" — this screen would otherwise show "Loading your
          // membership…" forever with no way to recover.
          <SectionState
            kind="error"
            message={sessionError ?? "We couldn't open FindLove. Please try again."}
            onRetry={() => void retrySession()}
          />
        ) : status === "error" ? (
          <SectionState
            kind="error"
            message={error ?? "We couldn't load your membership. Please try again."}
            onRetry={() => void reload()}
          />
        ) : status === "loading" || status === "idle" ? (
          <SectionState kind="loading" message="Loading your membership…" />
        ) : (
          <SectionState
            kind="empty"
            icon="heart-outline"
            title="Create your FindLove profile first"
            message="Your membership is added to your FindLove profile."
            actionLabel="Create profile"
            onAction={() => router.replace("/love/create" as any)}
          />
        )}
      </LoveScreenShell>
    );
  }

  if (!pendingCheckDone) {
    return (
      <LoveScreenShell title="Membership" onBack={leave}>
        <SectionState kind="loading" message="Checking your membership…" />
      </LoveScreenShell>
    );
  }

  const type: LoveAccountType = selectedType;
  const plan = planFor(type, period);
  const periodLabel = periodLabelFor(period);

  const currentInterval = membershipPlanInterval(myProfile.membership);

  // Order plans with Monthly (Recommended) first, matching organiser subscribe screen
  const orderedIntervals: MembershipInterval[] = ["month", "week", "year"];

  const goToMethods = async (intervalId: MembershipInterval = period) => {
    setPeriod(intervalId);
    setPlanError(null);
    setResolvingPlan(true);
    try {
      const found = planFor(type, intervalId) ?? (await apiFindInstallmentPlan(type, intervalId));
      if (!found) {
        setPlanError("This plan isn't available right now. Try a different billing period.");
        return;
      }
      const list = await fetchManualPaymentMethods("findlove").catch(() => []);
      const resolved = list.length > 0 ? list : DEFAULT_FINDLOVE_METHODS;
      setRealPlan(found);
      setMethods(resolved);
      setSelectedMethodId(resolved[0]?.id ?? null);
      setStep("method");
    } catch (err) {
      setPlanError(describeError(err, "We couldn't load this plan. Please try again."));
    } finally {
      setResolvingPlan(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await Clipboard.setStringAsync(code);
      if (Platform.OS !== "web") {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 3500);
    } catch {}
  };

  const dialToPay = async (targetMethod: ManualPaymentMethod) => {
    const code =
      formatManualMethodUssd(targetMethod) ??
      USSD_CODES[targetMethod.provider] ??
      (targetMethod.provider === "mtn_momo" ? "*182*8*1*0202565#" : "*185*9*33918481#");
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    try {
      await Clipboard.setStringAsync(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 4000);
    } catch {}

    const dialUrl = `tel:${encodeURIComponent(code)}`;
    const fallbackNum = targetMethod.phoneNumber.replace(/\s+/g, "");
    const fallbackUrl = fallbackNum ? `tel:${encodeURIComponent(fallbackNum)}` : null;
    try {
      const canOpen = await Linking.canOpenURL(dialUrl).catch(() => false);
      if (canOpen) {
        await Linking.openURL(dialUrl);
      } else if (fallbackUrl) {
        await Linking.openURL(fallbackUrl);
      }
    } catch {
      if (fallbackUrl) void Linking.openURL(fallbackUrl).catch(() => {});
    }
  };

  const chooseFromGallery = async () => {
    setPhotoError(null);
    try {
      if (Platform.OS === "ios") {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted && permission.accessPrivileges !== "limited") {
          setPhotoError("Allow photo library access to select your payment screenshot.");
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setReceiptUri(result.assets[0].uri);
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      }
    } catch {
      setPhotoError("We couldn't open your photos. Check photo permissions and try again.");
    }
  };

  const takeCameraPhoto = async () => {
    setPhotoError(null);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setPhotoError("Allow camera access to photograph your payment confirmation, or upload a screenshot instead.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setReceiptUri(result.assets[0].uri);
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      }
    } catch {
      setPhotoError("We couldn't open the camera. Try uploading a screenshot instead.");
    }
  };

  const submit = async () => {
    if (!receiptUri || !selectedMethodId || !realPlan) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      let methodIdToSend = selectedMethodId;
      if (isFallbackMethodId(methodIdToSend)) {
        const selectedFallback = methods.find((m) => m.id === methodIdToSend);
        const liveMethods = await fetchManualPaymentMethods("findlove").catch(() => []);
        const matched =
          liveMethods.find((m) => m.provider === selectedFallback?.provider) ?? liveMethods[0];
        if (matched) {
          methodIdToSend = matched.id;
        }
      }
      const receiptUploadId = await uploadPaymentReceipt(receiptUri);
      const created = await submitManualPayment({
        platform: "findlove",
        installmentPlanId: realPlan.id,
        paymentMethodId: methodIdToSend,
        receiptUploadId,
      });
      await reload();
      setSubmission(created);
      setConfirmModalVisible(false);
      setStep("result");
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setSubmitError(describeError(err, "We couldn't submit your payment. Please try again."));
      setDuplicatePayment(isDuplicateManualPaymentError(err));
      // The admin may have switched FindLove to Automatic while this screen was open; the
      // server then refuses screenshot submissions, and re-reading the mode swaps in the
      // automatic checkout.
      void onPaymentModeMaybeChanged();
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSubmitting(false);
    }
  };

  // Step 3: Confirmation Screen (matching organiser post-payment layout)
  if (step === "result" && submission) {
    const formattedAmount = realPlan
      ? `${formatWholeAmount(realPlan.priceMinor)} ${realPlan.currency || "RWF"}`
      : formatMinorAmount(submission.amountMinor, submission.currency || "RWF");

    return (
      <View style={[styles.orgRoot, { backgroundColor: palette.canvas }]}>
        <LoveAtmosphere variant="hero" />
        <ScrollView
          contentContainerStyle={[
            styles.orgStatusWrap,
            { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 28 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Animated.View entering={Platform.OS !== "web" ? FadeIn : undefined} style={styles.orgStatus}>
            <View style={[styles.orgStatusIconWrap, { backgroundColor: palette.surfaceRaised, borderColor: palette.line }]}>
              <Ionicons name="checkmark-circle" size={44} color={palette.accent} />
            </View>

            <Text style={[styles.orgStatusTitle, { color: palette.text }]}>You're all set!</Text>

            <Text style={[styles.orgStatusText, { color: palette.muted }]}>
              We've received your payment of{" "}
              <Text style={{ fontFamily: "Inter_700Bold", color: palette.text }}>{formattedAmount}</Text> for{" "}
              <Text style={{ fontFamily: "Inter_600SemiBold", color: palette.text }}>
                {submission.plan.name || `${TYPE_LABEL[type]} ${periodLabel}`}
              </Text>
              !
              {"\n\n"}
              Our team is reviewing your confirmation right now, and we'll let you know as soon as your FindLove {TYPE_LABEL[type]} membership is activated.
              {"\n\n"}
              <Text style={{ fontSize: 13, color: palette.muted }}>Reference: #{submission.reference}</Text>
            </Text>

            {/* Enhanced Live Tracking Card */}
            <View style={[styles.enhancedTrackCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <View style={styles.trackCardHeader}>
                <View style={styles.trackStatusIndicatorRow}>
                  <View style={[styles.pulseDot, { backgroundColor: palette.accent }]} />
                  <Text style={[styles.trackStatusLabel, { color: palette.accent }]}>Under review</Text>
                </View>
                <Text style={[styles.trackReferenceTag, { color: palette.muted }]}>#{submission.reference}</Text>
              </View>

              <View style={styles.trackTimeline}>
                <View style={styles.timelineItem}>
                  <View style={[styles.timelineIconActive, { backgroundColor: colors.success }]}>
                    <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.timelineTextActive, { color: palette.text }]}>Submitted</Text>
                </View>
                <View style={[styles.timelineLine, { backgroundColor: palette.accent }]} />
                <View style={styles.timelineItem}>
                  <View style={[styles.timelineIconPending, { backgroundColor: palette.accent }]}>
                    <Ionicons name="time" size={12} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.timelineTextPending, { color: palette.accent }]}>Reviewing</Text>
                </View>
                <View style={[styles.timelineLine, { backgroundColor: palette.line }]} />
                <View style={styles.timelineItem}>
                  <View style={[styles.timelineIconUpcoming, { backgroundColor: palette.surfaceRaised, borderColor: palette.line }]}>
                    <Ionicons name="shield-checkmark-outline" size={12} color={palette.muted} />
                  </View>
                  <Text style={[styles.timelineTextUpcoming, { color: palette.muted }]}>Activated</Text>
                </View>
              </View>
            </View>

            <View style={[styles.orgStatusActions, { marginTop: 18 }]}>
              <Pressable
                style={[styles.orgPrimaryBtn, { backgroundColor: colors.primary }]}
                onPress={() => router.replace("/love" as any)}
                accessibilityRole="button"
                accessibilityLabel="Explore profiles while you wait"
              >
                <Text style={styles.orgPrimaryBtnText}>Explore profiles while you wait</Text>
              </Pressable>

              <Pressable
                onPress={() => router.push("/love/payments" as any)}
                style={styles.trackTextLink}
                accessibilityRole="link"
                accessibilityLabel="Track this payment"
              >
                <Text style={[styles.trackTextLinkText, { color: palette.muted }]}>Track this payment</Text>
                <Ionicons name="chevron-forward" size={14} color={palette.muted} />
              </Pressable>
            </View>
          </Animated.View>
        </ScrollView>
      </View>
    );
  }

  // Duplicate payment state (matching organiser layout)
  if (submitError && duplicatePayment) {
    return (
      <View style={[styles.orgRoot, { backgroundColor: palette.canvas }]}>
        <LoveAtmosphere variant="hero" />
        <OrganiserFlowHeader title="Membership" step={2} canGoBack={true} onBack={() => router.replace("/love/(tabs)" as any)} />
        <ScrollView contentContainerStyle={[styles.orgStatusWrap, { paddingBottom: insets.bottom + 24 }]}>
          <Animated.View entering={Platform.OS !== "web" ? FadeIn : undefined} style={styles.orgStatus}>
            <View style={[styles.orgStatusIconWrap, { backgroundColor: `${colors.warning}20`, borderColor: `${colors.primary}40` }]}>
              <Ionicons name="time-outline" size={44} color={colors.warning} />
            </View>
            <Text style={[styles.orgStatusTitle, { color: palette.text }]}>Payment already submitted</Text>
            <Text style={[styles.orgStatusText, { color: palette.muted }]}>{submitError}</Text>
            <View style={styles.orgStatusActions}>
              <Pressable
                style={[styles.orgPrimaryBtn, { backgroundColor: colors.primary }]}
                onPress={() => router.push("/love/payments" as any)}
              >
                <Text style={styles.orgPrimaryBtnText}>View my payments</Text>
              </Pressable>
              <Pressable
                onPress={() => router.replace("/love/(tabs)" as any)}
                style={styles.modalCancelBtn}
                accessibilityRole="button"
              >
                <Text style={[styles.modalCancelText, { color: palette.muted }]}>Back to FindLove</Text>
              </Pressable>
            </View>
          </Animated.View>
        </ScrollView>
      </View>
    );
  }

  // Step 2: Pay and continue (exact organiser checkout screen + Confirm Payment bottom sheet modal)
  if (step === "method") {
    const selectedMethod = methods.find((m) => m.id === selectedMethodId) ?? methods[0] ?? null;

    return (
      <View style={[styles.orgRoot, { backgroundColor: palette.canvas }]}>
        <LoveAtmosphere variant="hero" />
        <Stack.Screen options={{ gestureEnabled: !submitting }} />
        <OrganiserFlowHeader title="Pay and continue" step={2} canGoBack={!submitting} onBack={() => setStep("plan")} />
        <ScrollView
          contentContainerStyle={[styles.orgContent, { paddingBottom: insets.bottom + 40 }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Top Amount to Pay to Travelis Rwanda Ltd Invoice Card */}
          {realPlan ? (
            <View style={[styles.invoiceCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <View style={styles.invoiceRow}>
                <View style={styles.invoiceColLeft}>
                  <Text style={[styles.invoiceLabel, { color: palette.muted }]}>Amount to pay</Text>
                  <View style={styles.invoiceAmountRow}>
                    <Text style={[styles.invoiceCurrencyTag, { color: palette.accent }]}>{realPlan.currency || "RWF"}</Text>
                    <Text style={[styles.invoiceAmountValue, { color: palette.text }]}>
                      {formatWholeAmount(realPlan.priceMinor)}
                    </Text>
                  </View>
                  <Text style={[styles.invoicePlanName, { color: palette.muted }]}>
                    {TYPE_LABEL[type]} · {MEMBERSHIP_INTERVALS.find((i) => i.id === realPlan.interval)?.label ?? realPlan.interval}
                  </Text>
                </View>

                <View style={[styles.invoiceVerticalDivider, { backgroundColor: palette.line }]} />

                <View style={styles.invoiceColRight}>
                  <Text style={[styles.invoiceLabel, { color: palette.muted }]}>Pay to</Text>
                  <Text style={[styles.invoicePayToName, { color: palette.text }]} numberOfLines={2}>
                    {selectedMethod?.accountName || MERCHANT_NAME}
                  </Text>
                  <View style={styles.merchantBadge}>
                    <Ionicons name="shield-checkmark" size={12} color={palette.accent} />
                    <Text style={[styles.merchantBadgeText, { color: palette.accent }]}>Official Merchant</Text>
                  </View>
                </View>
              </View>
            </View>
          ) : null}

          {/* Network Selection */}
          <View style={styles.methodSelectionSection}>
            <Text style={[styles.orgSectionTitle, { color: palette.text }]}>Select payment network</Text>
            <View style={styles.methodsVerticalList}>
              {methods.map((m) => {
                const isSelected = m.id === selectedMethod?.id;
                const isMtn = m.provider === "mtn_momo";
                const logo = isMtn ? MTN_LOGO : AIRTEL_LOGO;
                const ussdCode =
                  formatManualMethodUssd(m) ??
                  USSD_CODES[m.provider] ??
                  (isMtn ? "*182*8*1*0202565#" : "*185*9*33918481#");
                const isCodeCopied = copiedCode === ussdCode;

                return (
                  <Pressable
                    key={m.id}
                    onPress={() => setSelectedMethodId(m.id)}
                    style={[
                      styles.logoMethodCard,
                      {
                        backgroundColor: isSelected
                          ? palette.dark
                            ? "rgba(56,189,248,0.10)"
                            : "rgba(14,165,233,0.07)"
                          : palette.surface,
                        borderColor: isSelected ? palette.accent : palette.line,
                        borderWidth: isSelected ? 2 : 1,
                      },
                    ]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={[styles.logoContainer, { backgroundColor: isMtn ? "#FFCC00" : "#FFFFFF" }]}>
                      <Image source={logo} style={styles.providerLogoImg} resizeMode="contain" />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, paddingLeft: 12 }}>
                      <Text style={[styles.methodTitleText, { color: palette.text }]}>{PROVIDER_LABEL[m.provider]}</Text>
                      <View style={styles.methodCodeRow}>
                        <Text style={[styles.methodUssdCodeBadge, { color: palette.accent }]}>{ussdCode}</Text>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            void copyCode(ussdCode);
                          }}
                          style={[
                            styles.miniCopyBtn,
                            {
                              backgroundColor: isCodeCopied ? palette.accent + "25" : palette.surfaceRaised,
                              borderColor: isCodeCopied ? palette.accent : palette.line,
                            },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Copy ${PROVIDER_LABEL[m.provider]} code`}
                        >
                          <Ionicons
                            name={isCodeCopied ? "checkmark" : "copy-outline"}
                            size={12}
                            color={isCodeCopied ? palette.accent : palette.text}
                          />
                          <Text style={[styles.miniCopyText, { color: isCodeCopied ? palette.accent : palette.text }]}>
                            {isCodeCopied ? "Copied" : "Copy"}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                    <View
                      style={[
                        styles.premiumRadio,
                        {
                          borderColor: isSelected ? palette.accent : palette.line,
                          backgroundColor: isSelected
                            ? palette.dark
                              ? "rgba(56,189,248,0.18)"
                              : "rgba(14,165,233,0.12)"
                            : "transparent",
                        },
                      ]}
                    >
                      {isSelected ? <View style={[styles.premiumRadioDot, { backgroundColor: palette.accent }]} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Copied Feedback Toast */}
          {copiedCode ? (
            <View style={[styles.copiedAlertPill, { backgroundColor: palette.accent + "18", borderColor: palette.accent + "40" }]}>
              <Ionicons name="checkmark-circle" size={16} color={palette.accent} />
              <Text style={[styles.copiedAlertText, { color: palette.accent }]}>
                Code {copiedCode} copied to clipboard!
              </Text>
            </View>
          ) : null}

          {/* Dial to Pay Button */}
          {selectedMethod ? (
            <Pressable
              style={[styles.dialPayBtn, { backgroundColor: palette.accent }]}
              onPress={() => void dialToPay(selectedMethod)}
              accessibilityRole="button"
            >
              <Ionicons name="call" size={18} color="#000000" />
              <Text style={styles.dialPayBtnText}>Dial to pay</Text>
            </Pressable>
          ) : null}

          {/* NB Notice Card */}
          {selectedMethod && realPlan ? (
            <View style={[styles.nbNoticeCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <View style={styles.nbHeaderRow}>
                <Ionicons name="information-circle" size={17} color={palette.accent} />
                <Text style={[styles.nbTitle, { color: palette.accent }]}>NB:</Text>
              </View>
              <Text style={[styles.nbBodyText, { color: palette.text }]}>
                Please keep a screenshot of your payment confirmation message for verification. Tap{" "}
                <Text style={{ color: palette.accent, fontFamily: "Inter_700Bold" }}>I have paid</Text> below to upload your screenshot or take a photo to confirm.
              </Text>
            </View>
          ) : null}

          {/* I have paid Button */}
          <Pressable
            disabled={!selectedMethod || submitting}
            style={[
              styles.orgPrimaryBtn,
              {
                backgroundColor: colors.primary,
                opacity: !selectedMethod || submitting ? 0.6 : 1,
                marginTop: 10,
              },
            ]}
            onPress={() => {
              setPhotoError(null);
              setSubmitError(null);
              setConfirmModalVisible(true);
            }}
            accessibilityRole="button"
          >
            <Ionicons name="checkmark-circle-outline" size={20} color="#FFFFFF" />
            <Text style={styles.orgPrimaryBtnText}>I have paid</Text>
          </Pressable>
        </ScrollView>

        {/* Confirm Payment In-Tree Bottom Sheet (avoids native Modal vs ImagePicker / Camera deadlock on iOS & Android) */}
        {confirmModalVisible ? (
          <View style={styles.sheetHost}>
            <Pressable
              style={styles.modalOverlay}
              onPress={() => {
                if (!submitting) setConfirmModalVisible(false);
              }}
            >
              <Pressable
                style={[
                  styles.confirmModalCard,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.line,
                    paddingBottom: insets.bottom + 20,
                  },
                ]}
                onPress={(e) => e.stopPropagation()}
              >
                <View style={styles.modalHandle} />

                {!receiptUri ? (
                  <>
                    <View style={styles.modalHeader}>
                      <Ionicons name="receipt-outline" size={26} color={palette.accent} />
                      <Text style={[styles.modalTitle, { color: palette.text }]}>Confirm payment</Text>
                      <Text style={[styles.modalSubtitle, { color: palette.muted }]}>
                        Upload a screenshot or take a photo of your payment confirmation.
                      </Text>
                    </View>

                    <View style={styles.modalActionButtons}>
                      <Pressable
                        style={({ pressed }) => [
                          styles.modalActionBtn,
                          { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                        ]}
                        onPress={() => void chooseFromGallery()}
                        accessibilityRole="button"
                      >
                        <Ionicons name="images-outline" size={20} color="#FFFFFF" />
                        <Text style={styles.modalActionBtnTextDark}>Upload screenshot</Text>
                      </Pressable>

                      <Pressable
                        style={({ pressed }) => [
                          styles.modalActionBtn,
                          {
                            backgroundColor: palette.surfaceRaised,
                            borderColor: palette.line,
                            borderWidth: 1,
                            opacity: pressed ? 0.82 : 1,
                          },
                        ]}
                        onPress={() => void takeCameraPhoto()}
                        accessibilityRole="button"
                      >
                        <Ionicons name="camera-outline" size={20} color={palette.text} />
                        <Text style={[styles.modalActionBtnText, { color: palette.text }]}>Take photo</Text>
                      </Pressable>
                    </View>
                  </>
                ) : (
                  <>
                    <View style={styles.modalHeader}>
                      <Text style={[styles.modalTitle, { color: palette.text }]}>Confirm payment</Text>
                      <Text style={[styles.modalSubtitle, { color: palette.muted }]}>
                        Receipt ready — submit for verification.
                      </Text>
                    </View>

                    <View style={styles.modalPreviewWrap}>
                      <Image source={{ uri: receiptUri }} style={styles.modalPreviewImage} resizeMode="contain" />
                      <Pressable
                        onPress={() => setReceiptUri(undefined)}
                        style={styles.modalRemoveBtn}
                        accessibilityRole="button"
                        accessibilityLabel="Remove screenshot"
                      >
                        <Ionicons name="close-circle" size={26} color="#EF4444" />
                      </Pressable>
                    </View>

                    <View style={styles.modalConfirmActions}>
                      <Pressable
                        disabled={submitting}
                        style={({ pressed }) => [
                          styles.orgPrimaryBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity: submitting || pressed ? 0.72 : 1,
                          },
                        ]}
                        onPress={() => void submit()}
                        accessibilityRole="button"
                      >
                        {submitting ? (
                          <ActivityIndicator color="#fff" />
                        ) : (
                          <>
                            <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
                            <Text style={styles.orgPrimaryBtnText}>Confirm and submit</Text>
                          </>
                        )}
                      </Pressable>

                      <View style={styles.modalSwapRow}>
                        <Pressable
                          disabled={submitting}
                          onPress={() => void chooseFromGallery()}
                          style={styles.modalRetakeBtn}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.modalRetakeText, { color: palette.accent }]}>Choose photo</Text>
                        </Pressable>
                        <Text style={{ color: palette.muted }}>·</Text>
                        <Pressable
                          disabled={submitting}
                          onPress={() => void takeCameraPhoto()}
                          style={styles.modalRetakeBtn}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.modalRetakeText, { color: palette.accent }]}>Take photo</Text>
                        </Pressable>
                      </View>
                    </View>
                  </>
                )}

                {photoError ? <InlineError message={photoError} /> : null}
                {submitError ? <InlineError message={submitError} /> : null}

                {!submitting ? (
                  <Pressable
                    onPress={() => setConfirmModalVisible(false)}
                    style={styles.modalCancelBtn}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.modalCancelText, { color: palette.muted }]}>Cancel</Text>
                  </Pressable>
                ) : null}
              </Pressable>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  // Step 1: Choose packages (matching organiser Choose access screen)
  return (
    <View style={[styles.orgRoot, { backgroundColor: palette.canvas }]}>
      <LoveAtmosphere variant="hero" />
      <OrganiserFlowHeader title="Choose packages" step={1} canGoBack={true} onBack={leave} />
      <ScrollView
        contentContainerStyle={[styles.orgContent, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <CurrentPlanCard
          membership={myProfile.membership}
          hasMembership={hasMembership}
          renewDisabled={resolvingPlan || planCatalogLoading}
          onRenew={
            currentInterval && planFor(type, currentInterval)
              ? () => void goToMethods(currentInterval)
              : undefined
          }
        />

        <View style={styles.orgHeaderBlock}>
          <Text style={[styles.orgHeading, { color: palette.text }]}>
            {hasMembership
              ? "Extend or switch your plan"
              : currentInterval
                ? `Renew your ${TYPE_LABEL[type]} access`
                : "Choose your FindLove plan"}
          </Text>
          <Text style={[styles.orgSubtitle, { color: palette.muted }]}>
            {TYPE_DESCRIPTION[type]}
          </Text>
        </View>

        {/* Public vs Private Tier Selector */}
        <View style={[styles.tierTrack, { backgroundColor: palette.surface, borderColor: palette.line }]} accessibilityRole="radiogroup">
          {(["public", "private"] as LoveAccountType[]).map((tierOption) => {
            const active = selectedType === tierOption;
            return (
              <Pressable
                key={tierOption}
                onPress={() => {
                  if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
                  setSelectedType(tierOption);
                  setPlanError(null);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[
                  styles.tierTab,
                  active && { backgroundColor: colors.primary },
                ]}
              >
                <Ionicons
                  name={tierOption === "private" ? "diamond" : "globe-outline"}
                  size={14}
                  color={active ? "#FFFFFF" : palette.muted}
                />
                <Text style={[styles.tierTabText, { color: active ? "#FFFFFF" : palette.text }]}>
                  {tierOption === "private" ? "Private VIP" : "Public"}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {planCatalogLoading ? (
          <View style={styles.inlineState}>
            <ActivityIndicator color={palette.accent} />
            <Text style={[styles.orgSubtitle, { color: palette.muted }]}>Loading plans…</Text>
          </View>
        ) : planCatalogError ? (
          <View style={[styles.orgErrorCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <Ionicons name="cloud-offline-outline" size={34} color={colors.destructive} />
            <Text style={[styles.orgSubtitle, { color: palette.muted, textAlign: "center" }]}>{planCatalogError}</Text>
            <Pressable style={[styles.smallBtn, { backgroundColor: colors.primary }]} onPress={() => void loadPlanCatalog()} accessibilityRole="button">
              <Text style={styles.smallBtnText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.gridContainer}>
            {orderedIntervals.map((intervalId) => {
              const option = MEMBERSHIP_INTERVALS.find((i) => i.id === intervalId)!;
              const optionPlan = planFor(type, intervalId);
              const selected = period === intervalId;
              const isRecommended = intervalId === "month";
              const subtext =
                intervalId === "month"
                  ? "30 days · Most popular"
                  : intervalId === "week"
                    ? "7 days · Quick try"
                    : "1 year · Best rate";

              return (
                <Pressable
                  key={intervalId}
                  onPress={() => {
                    if (Platform.OS !== "web") {
                      Haptics.selectionAsync().catch(() => {});
                    }
                    setPeriod(intervalId);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={intervalId === "year" ? styles.gridFullWrapper : styles.gridItemWrapper}
                >
                  <View
                    style={[
                      styles.gridCard,
                      {
                        backgroundColor: selected
                          ? palette.dark
                            ? "rgba(56,189,248,0.08)"
                            : "rgba(14,165,233,0.06)"
                          : palette.surface,
                        borderColor: selected
                          ? palette.accent
                          : isRecommended
                            ? palette.dark
                              ? "rgba(56,189,248,0.45)"
                              : "rgba(14,165,233,0.4)"
                            : palette.line,
                        borderWidth: selected ? 2 : 1,
                      },
                    ]}
                  >
                    <View style={styles.gridCardTopRow}>
                      {intervalId === currentInterval ? (
                        <View style={[styles.heroBadgePill, { backgroundColor: hasMembership ? palette.positive : palette.muted }]}>
                          <Text style={styles.heroBadgeText}>{hasMembership ? "CURRENT" : "LAST PLAN"}</Text>
                        </View>
                      ) : isRecommended ? (
                        <View style={[styles.heroBadgePill, { backgroundColor: palette.accent }]}>
                          <Text style={styles.heroBadgeText}>RECOMMENDED</Text>
                        </View>
                      ) : (
                        <View style={[styles.subBadgePill, { backgroundColor: palette.surfaceRaised, borderColor: palette.line }]}>
                          <Text style={[styles.subBadgeText, { color: palette.muted }]}>
                            {intervalId === "week" ? "7 DAYS" : "365 DAYS"}
                          </Text>
                        </View>
                      )}

                      <View
                        style={[
                          styles.premiumRadio,
                          {
                            borderColor: selected ? palette.accent : palette.line,
                            backgroundColor: selected
                              ? palette.dark
                                ? "rgba(56,189,248,0.18)"
                                : "rgba(14,165,233,0.12)"
                              : "transparent",
                          },
                        ]}
                      >
                        {selected ? <View style={[styles.premiumRadioDot, { backgroundColor: palette.accent }]} /> : null}
                      </View>
                    </View>

                    <View style={styles.gridCardMiddle}>
                      <Text style={[styles.gridPlanName, { color: palette.text }]}>{option.label}</Text>
                      <Text style={[styles.gridPlanSubtext, { color: palette.muted }]}>{subtext}</Text>
                    </View>

                    <View style={styles.gridCardPriceBlock}>
                      {optionPlan ? (
                        <>
                          <View style={styles.priceRowInline}>
                            <Text style={[styles.priceCurrencyTag, { color: isRecommended ? palette.accent : palette.muted }]}>
                              {optionPlan.currency || "RWF"}
                            </Text>
                            <Text style={[styles.gridPriceNumber, { color: palette.text }]}>
                              {formatWholeAmount(optionPlan.priceMinor)}
                            </Text>
                          </View>
                          <Text style={[styles.gridPricePeriod, { color: palette.muted }]}>/ {option.periodLabel}</Text>
                        </>
                      ) : (
                        <Text style={[styles.gridPlanSubtext, { color: palette.muted }]}>Not available</Text>
                      )}
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Included Benefits Card */}
        <View style={[styles.benefitsCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <View style={styles.benefitsHeaderRow}>
            <MembershipBadge type={type} size="sm" />
            <Text style={[styles.benefitsHeaderText, { color: palette.muted }]}>
              Included with {TYPE_LABEL[type]}
            </Text>
          </View>
          <View style={styles.benefits}>
            {MEMBERSHIP_BENEFITS[type].map((benefit) => (
              <View key={benefit} style={styles.benefit}>
                <Ionicons name="checkmark-circle" size={17} color={palette.accent} />
                <Text style={[styles.benefitText, { color: palette.text, fontSize: 13 }]}>{benefit}</Text>
              </View>
            ))}
          </View>
        </View>

        {planError ? <InlineError message={planError} /> : null}

        <Pressable
          disabled={!plan || resolvingPlan || planCatalogLoading}
          onPress={() => void goToMethods()}
          style={[
            styles.orgPrimaryBtn,
            {
              backgroundColor: colors.primary,
              opacity: !plan || resolvingPlan || planCatalogLoading ? 0.55 : 1,
            },
          ]}
          accessibilityRole="button"
        >
          {resolvingPlan || planCatalogLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.orgPrimaryBtnText}>
              {currentInterval === period ? (hasMembership ? "Extend this plan" : "Renew this plan") : "Continue"}
            </Text>
          )}
        </Pressable>
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Demo flow (EXPO_PUBLIC_USE_FINDLOVE_API off): unchanged local, mocked checkout.
// ---------------------------------------------------------------------------

type Phase = "form" | "processing" | "succeeded" | "pending" | "failed" | "cancelled";

/**
 * FindLove membership: pick Public or Private and a weekly, monthly or yearly
 * period (same periods for both, only the price differs), then pay with mobile
 * money. The plan turns on only when the server confirms the payment. Opened
 * after creating a profile (from=create), from the membership gate, or from an
 * upgrade prompt (from=upgrade, which preselects Private). Paid members can
 * switch between Public and Private from the same screen.
 */
function DemoMembershipCheckout() {
  const colors = useColors();
  const router = useRouter();
  const { from, interval } = useLocalSearchParams<{ from?: string; interval?: string }>();
  const { user } = useAuth();
  const { myProfile, status, error, accountType, hasMembership, buyMembership, reload, sessionStatus, sessionError, retrySession } = useMyLoveProfile();

  const initialPhone = splitPhone(user?.phone);
  const [method, setMethod] = useState<LovePaymentMethod>("mtn_momo");
  const [country, setCountry] = useState<Country>(initialPhone.country);
  const [phone, setPhone] = useState(initialPhone.local);
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const [phase, setPhase] = useState<Phase>("form");
  const [failure, setFailure] = useState("");
  const [checking, setChecking] = useState(false);
  const [demoOutcome, setDemoOutcome] = useState<LoveDemoOutcome>("succeeded");
  const [chosenType, setChosenType] = useState<LoveAccountType | null>("private");
  const [period, setPeriod] = useState<MembershipInterval>(
    MEMBERSHIP_INTERVALS.find((option) => option.id === interval)?.id ?? "month",
  );

  // Leaving mid-payment would hide the result, so the back button waits.
  useEffect(() => {
    if (phase !== "processing") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [phase]);

  const leave = () => {
    if (from === "create" || !router.canGoBack()) router.replace("/love" as any);
    else router.back();
  };

  if (!user || status !== "ready" || !myProfile) {
    return (
      <LoveScreenShell title="Membership" onBack={leave}>
        {sessionStatus === "error" ? (
          // Without this branch, a session that fails to restore (sessionStatus never
          // reaches "active") leaves ensureLoaded()'s guard permanently unmet, so `status`
          // never leaves "idle" — this screen would otherwise show "Loading your
          // membership…" forever with no way to recover.
          <SectionState
            kind="error"
            message={sessionError ?? "We couldn't open FindLove. Please try again."}
            onRetry={() => void retrySession()}
          />
        ) : status === "error" ? (
          <SectionState
            kind="error"
            message={error ?? "We couldn't load your membership. Please try again."}
            onRetry={() => void reload()}
          />
        ) : status === "loading" || status === "idle" ? (
          <SectionState kind="loading" message="Loading your membership…" />
        ) : (
          <SectionState
            kind="empty"
            icon="heart-outline"
            title="Create your FindLove profile first"
            message="Your membership is added to your FindLove profile."
            actionLabel="Create profile"
            onAction={() => router.replace("/love/create" as any)}
          />
        )}
      </LoveScreenShell>
    );
  }

  // Start on the member's current type; an upgrade prompt preselects Private.
  const type: LoveAccountType = chosenType ?? "private";
  const plan = membershipPlan(type, period);
  const price = formatMembershipPrice(plan.price);

  const pay = async () => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 12) {
      setPhoneError("Enter a valid mobile money number.");
      return;
    }
    setPhoneError(undefined);
    setPhase("processing");
    const result = await buyMembership(
      { type, interval: period, paymentMethod: method, payerPhone: `${country.code}${digits}` },
      demoOutcome,
    ).catch(
      (err: unknown) => ({ status: "failed" as const, message: describeError(err, "We couldn't reach the payment service.") }),
    );
    if (Platform.OS !== "web") {
      void Haptics.notificationAsync(
        result.status === "succeeded" ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
      );
    }
    if (result.status === "failed") setFailure(result.message);
    setPhase(result.status);
  };

  const checkAgain = async () => {
    setChecking(true);
    await reload();
    setChecking(false);
  };

  // The result follows the server: "paid" without the plan being active still waits.
  const activeNow = hasMembership && myProfile.membership.type === type;
  const isPrivate = accountType === "private";
  const shownPhase: Phase = phase === "succeeded" && !activeNow ? "pending" : phase === "pending" && activeNow ? "succeeded" : phase;
  const expires = myProfile.membership.expiresAt ? formatDateOfBirth(myProfile.membership.expiresAt.slice(0, 10)) : null;

  if (shownPhase !== "form") {
    const done = activeNow;
    return (
      <LoveScreenShell title="Membership" onBack={phase === "processing" ? () => undefined : leave}>
        <Stack.Screen options={{ gestureEnabled: phase !== "processing" }} />
        <View style={styles.status}>
          {shownPhase === "processing" ? (
            <>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.statusTitle, { color: colors.foreground }]}>Waiting for your payment</Text>
              <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
                Approve the {price} prompt on your phone. Keep this screen open.
              </Text>
            </>
          ) : done ? (
            <>
              <View style={[styles.statusIcon, { backgroundColor: "rgba(255, 31, 107, 0.16)" }]}>
                <Ionicons name={isPrivate ? "diamond" : "people"} size={30} color={colors.primary} />
              </View>
              <Text style={[styles.statusTitle, { color: colors.foreground }]}>Welcome to {TYPE_LABEL[type]}</Text>
              <MembershipBadge type={accountType} />
              <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
                {isPrivate ? "You can now connect with Private and Public members." : "You can now connect and chat with Public members."}
                {expires ? ` Your membership runs until ${expires}.` : ""}
              </Text>
              <PrimaryButton label="Continue to FindLove" onPress={leave} />
            </>
          ) : shownPhase === "pending" ? (
            <>
              <View style={[styles.statusIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons name="time-outline" size={30} color={colors.warning} />
              </View>
              <Text style={[styles.statusTitle, { color: colors.foreground }]}>Waiting for confirmation</Text>
              <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
                We haven't had confirmation of your payment yet. Your {TYPE_LABEL[type]} plan starts as soon as it
                arrives.
              </Text>
              <PrimaryButton label={checking ? "Checking…" : "Check again"} onPress={() => void checkAgain()} busy={checking} />
              <TextButton label="Close" onPress={leave} />
            </>
          ) : (
            <>
              <View style={[styles.statusIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons
                  name={shownPhase === "cancelled" ? "close-circle-outline" : "alert-circle-outline"}
                  size={30}
                  color={shownPhase === "cancelled" ? colors.mutedForeground : colors.destructive}
                />
              </View>
              <Text style={[styles.statusTitle, { color: colors.foreground }]}>
                {shownPhase === "cancelled" ? "Payment cancelled" : "Payment didn't go through"}
              </Text>
              <Text style={[styles.statusText, { color: colors.mutedForeground }]}>
                {shownPhase === "cancelled" ? "You haven't been charged. Your plan hasn't changed." : `${failure} Your plan hasn't changed.`}
              </Text>
              <PrimaryButton label="Try again" onPress={() => setPhase("form")} />
              <TextButton label="Close" onPress={leave} />
            </>
          )}
        </View>
      </LoveScreenShell>
    );
  }

  return (
    <LoveScreenShell title="Membership" onBack={leave} stepLabel={from === "create" ? "Last step" : undefined}>
      <Text style={[styles.note, { color: colors.mutedForeground }]}>
        Public accounts can connect and chat with Public members for free after age verification. Upgrade to Private for Private connection access.
      </Text>
      <Section title="Private membership">
        <View style={styles.types} accessibilityRole="radiogroup">
          {(["private"] as LoveAccountType[]).map((option) => {
            const selected = type === option;
            const optionPlan = membershipPlan(option, period);
            return (
              <Pressable
                key={option}
                onPress={() => setChosenType(option)}
                style={[styles.typeOption, { backgroundColor: colors.card, borderColor: selected ? colors.primary : colors.border }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
              >
                <View style={styles.typeHead}>
                  <MembershipBadge type={option} size="sm" />
                  <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20} color={selected ? colors.primary : colors.mutedForeground} />
                </View>
                <Text style={[styles.typeText, { color: colors.mutedForeground }]}>{TYPE_DESCRIPTION[option]}</Text>
                <Text style={[styles.typeFrom, { color: colors.foreground }]}>
                  {formatMembershipPrice(optionPlan.price)} / {optionPlan.periodLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.periodHeading, { color: colors.foreground }]}>Choose a billing period</Text>
        <View style={[styles.periods, { backgroundColor: colors.secondary }]} accessibilityRole="radiogroup">
          {MEMBERSHIP_INTERVALS.map((option) => {
            const selected = period === option.id;
            return (
              <Pressable
                key={option.id}
                onPress={() => setPeriod(option.id)}
                style={[styles.periodTab, selected && { backgroundColor: colors.card }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
              >
                <Text style={[styles.periodTabText, { color: selected ? colors.foreground : colors.mutedForeground }]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <View style={[styles.plan, { backgroundColor: colors.card, borderColor: type === "private" ? colors.primary : colors.border }]}>
        <MembershipBadge type={type} />
        <Text style={[styles.price, { color: colors.foreground }]}>
          {price}
          <Text style={[styles.period, { color: colors.mutedForeground }]}> / {plan.periodLabel}</Text>
        </Text>
        <View style={styles.benefits}>
          {MEMBERSHIP_BENEFITS[type].map((benefit) => (
            <View key={benefit} style={styles.benefit}>
              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
              <Text style={[styles.benefitText, { color: colors.foreground }]}>{benefit}</Text>
            </View>
          ))}
        </View>
      </View>

      <Section title="Pay with">
        <View style={styles.methods} accessibilityRole="radiogroup">
          {METHODS.map((m) => {
            const selected = method === m.id;
            return (
              <Pressable
                key={m.id}
                onPress={() => setMethod(m.id)}
                style={[styles.method, { backgroundColor: colors.card, borderColor: selected ? m.color : colors.border }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
              >
                <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20} color={selected ? m.color : colors.mutedForeground} />
                <Text style={[styles.methodLabel, { color: colors.foreground }]}>{m.label}</Text>
                <Text style={[styles.methodBadge, { color: m.color }]}>{m.badge}</Text>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title="Mobile money number" hint="You'll get a payment prompt on this phone.">
        <PhoneInput
          value={phone}
          onChangeText={(text) => {
            setPhone(text);
            if (phoneError) setPhoneError(undefined);
          }}
          selectedCountry={country}
          onSelectCountry={setCountry}
          error={phoneError}
        />
      </Section>

      {SHOW_DEMO_CONTROLS ? (
        <View style={[styles.demo, { borderColor: colors.border }]}>
          <Text style={[styles.demoTitle, { color: colors.mutedForeground }]}>DEMO · SIMULATE PAYMENT</Text>
          <View style={styles.demoRow}>
            {(["succeeded", "failed", "cancelled"] as LoveDemoOutcome[]).map((outcome) => (
              <Pressable
                key={outcome}
                onPress={() => setDemoOutcome(outcome)}
                style={[styles.demoChip, { backgroundColor: demoOutcome === outcome ? colors.foreground : colors.secondary }]}
              >
                <Text style={[styles.demoChipText, { color: demoOutcome === outcome ? colors.background : colors.foreground }]}>{outcome}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <PrimaryButton label={`Pay ${price}`} onPress={() => void pay()} />
      <Text style={[styles.note, { color: colors.mutedForeground }]}>
        Your {TYPE_LABEL[type].toUpperCase()} membership starts only after the payment is confirmed.
      </Text>
    </LoveScreenShell>
  );
}

function PrimaryButton({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const colors = useColors();
  const off = busy || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [styles.primary, { backgroundColor: disabled ? colors.disabled : colors.primary, opacity: busy || pressed ? 0.85 : 1 }]}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled }}
    >
      <Text style={styles.primaryText}>{label}</Text>
    </Pressable>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} style={styles.textBtn} accessibilityRole="button">
      <Text style={[styles.textBtnText, { color: colors.mutedForeground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  plan: { borderRadius: 22, borderWidth: 1.5, padding: 18, gap: 10 },
  price: { fontSize: 30, letterSpacing: -0.8, fontFamily: "Inter_700Bold" },
  period: { fontSize: 15, fontFamily: "Inter_500Medium" },
  benefits: { gap: 9, marginTop: 4 },
  benefit: { flexDirection: "row", alignItems: "center", gap: 9 },
  benefitText: { flex: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  types: { flexDirection: "row", gap: 10 },
  typeOption: { flex: 1, borderRadius: 16, borderWidth: 1.5, padding: 12, gap: 8 },
  typeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  typeText: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular" },
  typeFrom: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  periodHeading: { marginTop: 4, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  periods: { flexDirection: "row", borderRadius: 14, padding: 4, gap: 4 },
  periodTab: { flex: 1, minHeight: 40, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  periodTabText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  methods: { flexDirection: "row", gap: 10 },
  method: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, borderWidth: 1.5, padding: 12, minHeight: 52 },
  methodLabel: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  methodBadge: { fontSize: 11, fontFamily: "Inter_700Bold" },
  demo: { borderWidth: 1, borderStyle: "dashed", borderRadius: 14, padding: 12, gap: 8 },
  demoTitle: { fontSize: 11, letterSpacing: 0.8, fontFamily: "Inter_600SemiBold" },
  demoRow: { flexDirection: "row", gap: 8 },
  demoChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99 },
  demoChipText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  primary: { alignSelf: "stretch", minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  primaryText: { color: "#FFFFFF", fontSize: 16, fontFamily: "Inter_600SemiBold" },
  note: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: -6 },
  textBtn: { minHeight: 44, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  textBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  status: { alignItems: "center", paddingVertical: 32, gap: 14 },
  statusIcon: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  goldIcon: { backgroundColor: "rgba(212,160,23,0.16)" },
  statusTitle: { fontSize: 22, fontFamily: "Inter_700Bold", textAlign: "center" },
  statusText: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular", textAlign: "center", maxWidth: 420 },
  lead: { fontSize: 22, letterSpacing: -0.6, fontFamily: "Inter_700Bold" },
  leadText: { fontSize: 14, lineHeight: 21, fontFamily: "Inter_400Regular", marginTop: -8 },
  activeBanner: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, padding: 12 },
  activeBannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: "Inter_500Medium" },
  instructionsCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 12 },
  instructionsRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  instructionsCopy: { flex: 1, minWidth: 0 },
  instructionsLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  instructionsValue: { fontSize: 16, fontFamily: "Inter_700Bold", marginTop: 2 },
  instructionsText: { fontSize: 13, lineHeight: 19, fontFamily: "Inter_400Regular" },
  copyBtn: { width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  divider: { height: StyleSheet.hairlineWidth },

  // Organiser-matched checkout styles
  orgRoot: { flex: 1 },
  orgContent: { paddingHorizontal: 18, paddingTop: 10, gap: 16, width: "100%", maxWidth: 640, alignSelf: "center" },
  orgHeaderBlock: { gap: 4 },
  orgHeading: { fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  orgSubtitle: { fontSize: 13.5, fontFamily: "Inter_400Regular", lineHeight: 20 },
  orgSectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  inlineState: { alignItems: "center", justifyContent: "center", paddingVertical: 36, gap: 10 },
  orgErrorCard: { borderRadius: 16, borderWidth: 1, padding: 24, alignItems: "center", gap: 12 },
  smallBtn: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10 },
  smallBtnText: { color: "#FFFFFF", fontFamily: "Inter_600SemiBold", fontSize: 13 },

  gridContainer: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  gridItemWrapper: { width: "48.3%" },
  gridFullWrapper: { width: "100%" },
  gridCard: { borderRadius: 18, padding: 14, gap: 12, justifyContent: "space-between", minHeight: 146 },
  gridCardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  gridCardMiddle: { gap: 2 },
  gridPlanName: { fontSize: 16, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  gridPlanSubtext: { fontSize: 11.5, fontFamily: "Inter_400Regular" },
  gridCardPriceBlock: { gap: 1 },
  priceRowInline: { flexDirection: "row", alignItems: "baseline", gap: 4 },
  priceCurrencyTag: { fontSize: 11, fontFamily: "Inter_700Bold" },
  gridPriceNumber: { fontSize: 22, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  gridPricePeriod: { fontSize: 11.5, fontFamily: "Inter_400Regular" },

  heroBadgePill: { paddingHorizontal: 9, paddingVertical: 3.5, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  heroBadgeText: { fontSize: 9.5, fontFamily: "Inter_800ExtraBold", color: "#FFFFFF", letterSpacing: 0.5, textTransform: "uppercase" },
  subBadgePill: { paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 5, borderWidth: 1 },
  subBadgeText: { fontSize: 9.5, fontFamily: "Inter_600SemiBold", letterSpacing: 0.3 },
  premiumRadio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  premiumRadioDot: { width: 10, height: 10, borderRadius: 5 },

  benefitsCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  benefitsHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  benefitsHeaderText: { fontSize: 12, fontFamily: "Inter_500Medium" },

  invoiceCard: { borderRadius: 18, borderWidth: 1, padding: 16, marginBottom: 2 },
  invoiceRow: { flexDirection: "row", alignItems: "center" },
  invoiceColLeft: { flex: 1.1, gap: 2 },
  invoiceColRight: { flex: 1, paddingLeft: 14, gap: 3 },
  invoiceLabel: { fontSize: 11.5, fontFamily: "Inter_500Medium", letterSpacing: 0.2, textTransform: "uppercase" },
  invoiceAmountRow: { flexDirection: "row", alignItems: "baseline", gap: 5, marginTop: 2 },
  invoiceCurrencyTag: { fontSize: 12, fontFamily: "Inter_700Bold" },
  invoiceAmountValue: { fontSize: 22, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  invoicePlanName: { fontSize: 11, fontFamily: "Inter_400Regular" },
  invoiceVerticalDivider: { width: 1, alignSelf: "stretch", marginVertical: 2 },
  invoicePayToName: { fontSize: 14, fontFamily: "Inter_700Bold", letterSpacing: -0.2, lineHeight: 18 },
  merchantBadge: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  merchantBadgeText: { fontSize: 10.5, fontFamily: "Inter_600SemiBold" },

  methodSelectionSection: { gap: 12 },
  methodsVerticalList: { gap: 10 },
  logoMethodCard: { flexDirection: "row", alignItems: "center", borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  logoContainer: { width: 46, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 3 },
  providerLogoImg: { width: "100%", height: "100%" },
  methodTitleText: { fontSize: 15, fontFamily: "Inter_700Bold" },
  methodCodeRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  methodUssdCodeBadge: { fontSize: 12.5, fontFamily: "Inter_700Bold", letterSpacing: 0.2 },
  miniCopyBtn: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 6, borderWidth: 1 },
  miniCopyText: { fontSize: 10.5, fontFamily: "Inter_600SemiBold" },

  copiedAlertPill: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, marginTop: -4 },
  copiedAlertText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold", flex: 1 },

  dialPayBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 54, paddingHorizontal: 20, borderRadius: 999, gap: 10, marginTop: 2 },
  dialPayBtnText: { fontSize: 15, fontFamily: "Inter_700Bold", color: "#FFFFFF" },

  nbNoticeCard: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 6, marginTop: 2 },
  nbHeaderRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  nbTitle: { fontSize: 13, fontFamily: "Inter_800ExtraBold", letterSpacing: 0.5 },
  nbBodyText: { fontSize: 12.5, fontFamily: "Inter_400Regular", lineHeight: 18 },

  orgPrimaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 52, paddingHorizontal: 20, borderRadius: 26, gap: 10, overflow: "hidden" },
  orgPrimaryBtnText: { flexShrink: 1, textAlign: "center", fontSize: 15, fontFamily: "Inter_700Bold", color: "#FFFFFF" },

  sheetHost: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 50 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.68)", justifyContent: "flex-end" },
  confirmModalCard: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 20, paddingTop: 12, gap: 14 },
  modalHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: "rgba(150,150,150,0.35)", alignSelf: "center", marginBottom: 6 },
  modalHeader: { alignItems: "center", gap: 6, paddingVertical: 6 },
  modalIconWrap: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  modalTitle: { fontSize: 18, fontFamily: "Inter_700Bold", letterSpacing: -0.3, textAlign: "center" },
  modalSubtitle: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 18, paddingHorizontal: 16 },
  modalActionButtons: { gap: 10, marginTop: 4 },
  modalActionBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 52, borderRadius: 26, gap: 10 },
  modalActionBtnTextDark: { fontSize: 15, fontFamily: "Inter_700Bold", color: "#FFFFFF" },
  modalActionBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  modalPreviewWrap: { width: "100%", height: 220, borderRadius: 16, overflow: "hidden", position: "relative", marginVertical: 4, backgroundColor: "#0B0C12", borderWidth: 1, borderColor: "rgba(255,255,255,0.10)" },
  modalPreviewImage: { width: "100%", height: "100%" },
  modalRemoveBtn: { position: "absolute", top: 8, right: 8, backgroundColor: "#FFFFFF", borderRadius: 13 },
  modalConfirmActions: { gap: 10 },
  modalSwapRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14 },
  modalRetakeBtn: { alignItems: "center", paddingVertical: 8 },
  modalRetakeText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  modalCancelBtn: { alignItems: "center", paddingVertical: 8 },
  modalCancelText: { fontSize: 13.5, fontFamily: "Inter_500Medium" },

  orgStatusWrap: { flexGrow: 1, paddingTop: 24, justifyContent: "center", paddingHorizontal: 24 },
  orgStatus: { alignItems: "center", gap: 14 },
  orgStatusIconWrap: { width: 76, height: 76, borderRadius: 38, borderWidth: 1, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  orgStatusTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.3, textAlign: "center" },
  orgStatusText: { fontSize: 14.5, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 23, paddingHorizontal: 8 },
  orgStatusActions: { width: "100%", gap: 12, marginTop: 14 },

  enhancedTrackCard: { width: "100%", borderRadius: 18, borderWidth: 1, padding: 16, gap: 14, marginTop: 6 },
  trackCardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  trackStatusIndicatorRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  pulseDot: { width: 8, height: 8, borderRadius: 4 },
  trackStatusLabel: { fontSize: 13, fontFamily: "Inter_700Bold", letterSpacing: 0.2 },
  trackReferenceTag: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  trackTimeline: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
  timelineItem: { alignItems: "center", gap: 6 },
  timelineIconActive: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  timelineIconPending: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  timelineIconUpcoming: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  timelineTextActive: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  timelineTextPending: { fontSize: 11, fontFamily: "Inter_700Bold" },
  timelineTextUpcoming: { fontSize: 11, fontFamily: "Inter_500Medium" },
  timelineLine: { flex: 1, height: 2, marginHorizontal: 8, marginBottom: 16, borderRadius: 1 },
  trackTextLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 8 },
  trackTextLinkText: { fontSize: 14, fontFamily: "Inter_500Medium" },
  tierTrack: { flexDirection: "row", borderRadius: 999, borderWidth: 1, padding: 4, gap: 4 },
  tierTab: { flex: 1, height: 40, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  tierTabText: { fontSize: 13.5, fontFamily: "Inter_700Bold" },
});
