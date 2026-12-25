import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";

import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { OrganiserFlowHeader } from "@/components/OrganiserFlowHeader";
import { OrganiserSurface } from "@/components/OrganiserSurface";
import { COUNTRIES, PhoneInput, type Country } from "@/components/PhoneInput";
import { CurrentPlanCard, membershipPlanInterval } from "@/components/love/CurrentPlanCard";
import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { describeError } from "@/services/organiserService";
import { apiFetchInstallmentPlans, type ApiInstallmentPlan } from "@/services/findLoveApi";
import type { LovePaymentMethod } from "@/services/findLoveService";
import type { LoveMembership } from "@/constants/loveProfiles";
import {
  automaticPaymentStatusLabel,
  createFindLovePayment,
  fetchFindLovePaymentStatus,
  fetchMyPendingFindLovePayment,
  pollPaymentStatus,
  type AutomaticPaymentStatus,
} from "@/services/automaticPaymentsService";
import { MEMBERSHIP_BENEFITS, MEMBERSHIP_INTERVALS, type LoveAccountType } from "@/utils/findLoveMembership";

/** Splits a stored number like "+250 788 587 420" into a known country and the local digits. */
function splitPhone(phone?: string): { country: Country; local: string } {
  const compact = (phone ?? "").replace(/\s/g, "");
  const country = COUNTRIES.find((c) => compact.startsWith(c.code));
  return country ? { country, local: compact.slice(country.code.length) } : { country: COUNTRIES[0], local: compact.replace(/^\+/, "") };
}

const METHODS: { id: LovePaymentMethod; label: string; badge: string; color: string }[] = [
  { id: "mtn_momo", label: "MTN MoMo", badge: "*182#", color: "#F59E0B" },
  { id: "airtel_money", label: "Airtel Money", badge: "*500#", color: "#EF4444" },
];

type Step = "plan" | "phone" | "processing" | "result";
type ResultKind = Exclude<AutomaticPaymentStatus, "pending"> | "timeout";

/**
 * Automatic (Paypack Mobile Money) FindLove Private Membership checkout — shown instead of
 * ManualMembershipCheckout's screenshot flow when the admin has switched the FindLove
 * platform to Automatic (see GET /api/v1/payments/mode?platform=findlove).
 */
export function AutomaticFindLoveCheckout() {
  const palette = useOrganiserPalette();
  const router = useRouter();
  const { from, accountType: accountTypeParam } = useLocalSearchParams<{ from?: string; accountType?: string }>();
  const { user } = useAuth();
  const { myProfile, status, error, hasMembership, reload, sessionStatus, sessionError, retrySession } = useMyLoveProfile();

  const [selectedType, setSelectedType] = useState<LoveAccountType>(
    accountTypeParam === "public" ? "public" : accountTypeParam === "private" || from === "upgrade" ? "private" : "public",
  );
  const [step, setStep] = useState<Step>("plan");
  const [checkingPending, setCheckingPending] = useState(true);
  const [processingInfo, setProcessingInfo] = useState<{ amountLabel: string; phone: string } | null>(null);
  const [catalog, setCatalog] = useState<Record<LoveAccountType, ApiInstallmentPlan[]>>({ public: [], private: [] });
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const plans = catalog[selectedType];

  const initialPhone = splitPhone(user?.phone);
  const [country, setCountry] = useState<Country>(initialPhone.country);
  const [phone, setPhone] = useState(initialPhone.local);
  const [method, setMethod] = useState<LovePaymentMethod>("mtn_momo");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [result, setResult] = useState<ResultKind>("failed");
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const pollAbort = useRef({ aborted: false });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPlansLoading(true);
      setPlansError(null);
      try {
        const [publicPlans, privatePlans] = await Promise.all([
          apiFetchInstallmentPlans("public").catch(() => []),
          apiFetchInstallmentPlans("private").catch(() => []),
        ]);
        if (cancelled) return;
        setCatalog({ public: publicPlans, private: privatePlans });
        const initialList = selectedType === "private" ? privatePlans : publicPlans;
        setSelectedPlanId((current) => current ?? initialList.find((p) => p.interval === "month")?.id ?? initialList[0]?.id ?? null);
      } catch (error) {
        if (!cancelled) setPlansError(describeError(error, "We couldn't load membership prices."));
      } finally {
        if (!cancelled) setPlansLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const list = catalog[selectedType];
    if (!list.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(list.find((p) => p.interval === "month")?.id ?? list[0]?.id ?? null);
    }
  }, [catalog, selectedType, selectedPlanId]);

  useEffect(() => {
    return () => {
      pollAbort.current.aborted = true;
    };
  }, []);

  // Start on the plan the member has (or last had) once both the plans and the profile are in.
  const currentInterval = membershipPlanInterval(myProfile?.membership);
  const currentPlanId = currentInterval ? plans.find((p) => p.interval === currentInterval)?.id ?? null : null;
  const presetDone = useRef(false);
  useEffect(() => {
    if (presetDone.current || !currentPlanId) return;
    presetDone.current = true;
    setSelectedPlanId(currentPlanId);
  }, [currentPlanId]);

  const activePlan = plans.find((p) => p.id === selectedPlanId) ?? null;
  const resumePaymentRef = useRef<((paymentId: string) => Promise<void>) | null>(null);

  // Before showing the plan picker, check whether this member already has a payment in
  // flight (app relaunched mid-authorization, or they navigated back to this screen) —
  // show its real, live status instead of silently letting them start a second one.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pending = await fetchMyPendingFindLovePayment();
        if (cancelled || !pending) return;
        setProcessingInfo({
          amountLabel: `${pending.currency} ${Number(pending.amountMinor || "0").toLocaleString("en-US")}`,
          phone: pending.phoneNumber,
        });
        setStep("processing");
        pollAbort.current = { aborted: false };
        await resumePaymentRef.current?.(pending.paymentId);
      } catch (error) {
        // Non-fatal: worst case the member sees the normal plan picker and the backend's
        // own reuse guard in initiate() still prevents a real duplicate payment.
        console.warn("Could not check for a pending FindLove payment:", error);
      } finally {
        if (!cancelled) setCheckingPending(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const periodLabel = activePlan ? MEMBERSHIP_INTERVALS.find((i) => i.id === activePlan.interval)?.periodLabel ?? "period" : "";

  const onSettled = useCallback(
    (kind: ResultKind, message: string | null) => {
      setResult(kind);
      setFailureMessage(message);
      setSubmitting(false);
      setStep("result");
      if (kind === "succeeded" && Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else if ((kind === "failed" || kind === "expired") && Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      if (kind === "succeeded") {
        void reload().catch((error) => {
          console.warn("Could not reload FindLove profile:", error);
        });
      }
    },
    [reload],
  );

  const resumePayment = useCallback(
    async (paymentId: string) => {
      const { result: polled, settled } = await pollPaymentStatus(
        () => fetchFindLovePaymentStatus(paymentId),
        (r) => r.status,
        { signal: pollAbort.current },
      );
      if (pollAbort.current.aborted) return;
      if (!settled) {
        onSettled("timeout", null);
        return;
      }
      onSettled(
        polled.status === "succeeded" || polled.status === "failed" || polled.status === "cancelled" || polled.status === "expired"
          ? polled.status
          : "timeout",
        polled.failureReason,
      );
    },
    [onSettled],
  );
  resumePaymentRef.current = resumePayment;

  const startPayment = useCallback(async () => {
    if (!activePlan) return;
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 6) {
      setPhoneError("Enter a valid mobile money number.");
      return;
    }
    setPhoneError(null);
    setSubmitError(null);
    setSubmitting(true);
    try {
      const phoneNumber = `${country.code}${digits}`;
      const created = await createFindLovePayment({
        accountType: selectedType,
        installmentId: activePlan.id,
        paymentMethod: method,
        phoneNumber,
      });
      setProcessingInfo({
        amountLabel: `${activePlan.currency} ${formatPlanAmount(activePlan)}`,
        phone: phoneNumber,
      });
      setStep("processing");
      pollAbort.current = { aborted: false };

      if (created.status === "succeeded") {
        onSettled("succeeded", null);
        return;
      }
      if (created.status === "failed" || created.status === "cancelled" || created.status === "expired") {
        onSettled(created.status, created.failureReason);
        return;
      }

      await resumePayment(created.paymentId);
    } catch (error) {
      setSubmitError(describeError(error, "We couldn't start this payment. Please try again."));
      setSubmitting(false);
    }
  }, [activePlan, country, method, phone, onSettled, resumePayment]);

  const retry = () => {
    setSubmitError(null);
    setStep("phone");
  };

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/love" as any));

  if (checkingPending || !user || status !== "ready" || !myProfile) {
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
        ) : checkingPending || status === "loading" || status === "idle" ? (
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

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <OrganiserAtmosphere />
      <OrganiserFlowHeader
        title={step === "plan" ? "Choose a plan" : step === "phone" ? "Pay with Mobile Money" : "Payment"}
        // The payment itself runs server-side (webhook-driven), and the "check for a
        // pending payment" effect on mount already resumes its live status — so there is
        // no need to trap the member on this screen while it is in flight; leaving and
        // coming back just shows the same status again.
        canGoBack
        onBack={step === "phone" ? () => setStep("plan") : leave}
      />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {step === "plan" ? (
          <PlanStep
            plans={plans}
            selectedType={selectedType}
            onSelectType={setSelectedType}
            loading={plansLoading}
            error={plansError}
            selectedPlanId={selectedPlanId}
            onSelect={setSelectedPlanId}
            onContinue={() => setStep("phone")}
            hasMembership={hasMembership}
            membership={myProfile?.membership}
            currentPlanId={currentPlanId}
            onRenew={
              currentPlanId
                ? () => {
                    setSelectedPlanId(currentPlanId);
                    setStep("phone");
                  }
                : undefined
            }
            palette={palette}
          />
        ) : null}
        {step === "phone" && activePlan ? (
          <PhoneStep
            plan={activePlan}
            periodLabel={periodLabel}
            method={method}
            onSelectMethod={setMethod}
            country={country}
            onSelectCountry={setCountry}
            phone={phone}
            onChangePhone={setPhone}
            phoneError={phoneError}
            submitError={submitError}
            submitting={submitting}
            onSubmit={startPayment}
            palette={palette}
          />
        ) : null}
        {step === "processing" && processingInfo ? (
          <ProcessingStep amountLabel={processingInfo.amountLabel} phone={processingInfo.phone} palette={palette} />
        ) : null}
        {step === "result" ? (
          <ResultStep kind={result} failureMessage={failureMessage} onRetry={retry} onContinue={leave} palette={palette} />
        ) : null}
      </ScrollView>
    </View>
  );
}

type Palette = ReturnType<typeof useOrganiserPalette>;

function formatPlanAmount(plan: ApiInstallmentPlan): string {
  try {
    return BigInt(plan.priceMinor || "0").toLocaleString("en-US");
  } catch {
    return plan.priceMinor;
  }
}

function PlanStep({
  plans,
  selectedType,
  onSelectType,
  loading,
  error,
  selectedPlanId,
  onSelect,
  onContinue,
  hasMembership,
  membership,
  currentPlanId,
  onRenew,
  palette,
}: {
  plans: ApiInstallmentPlan[];
  selectedType: LoveAccountType;
  onSelectType: (type: LoveAccountType) => void;
  loading: boolean;
  error: string | null;
  selectedPlanId: string | null;
  onSelect: (id: string) => void;
  onContinue: () => void;
  hasMembership: boolean;
  membership: LoveMembership | undefined;
  currentPlanId: string | null;
  onRenew?: () => void;
  palette: Palette;
}) {
  if (loading) {
    return (
      <View style={styles.centerPad}>
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }
  if (error) {
    return <Text style={[styles.errorText, { color: palette.danger }]}>{error}</Text>;
  }
  return (
    <Animated.View entering={FadeIn}>
      <CurrentPlanCard membership={membership} hasMembership={hasMembership} onRenew={onRenew} />
      <View style={[styles.tierTrack, { backgroundColor: palette.surface, borderColor: palette.line }]} accessibilityRole="radiogroup">
        {(["public", "private"] as LoveAccountType[]).map((tierOption) => {
          const active = selectedType === tierOption;
          return (
            <Pressable
              key={tierOption}
              onPress={() => onSelectType(tierOption)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              style={[styles.tierTab, active && { backgroundColor: palette.accent }]}
            >
              <Text style={[styles.tierTabText, { color: active ? "#FFFFFF" : palette.text }]}>
                {tierOption === "private" ? "Private VIP" : "Public"}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {currentPlanId || hasMembership ? (
        <Text style={[styles.planName, { color: palette.text, marginBottom: 8 }]}>
          {hasMembership ? "Extend or change your plan" : "Renew or pick a different plan"}
        </Text>
      ) : null}
      {plans.map((plan) => {
        const selected = plan.id === selectedPlanId;
        const period = MEMBERSHIP_INTERVALS.find((i) => i.id === plan.interval)?.periodLabel ?? plan.interval;
        return (
          <Pressable
            key={plan.id}
            onPress={() => onSelect(plan.id)}
            style={[styles.planCard, { backgroundColor: palette.surface, borderColor: selected ? palette.accent : palette.line }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.planName, { color: palette.text }]}>
                {selectedType === "private" ? "Private VIP Membership" : "Public Membership"}
                {plan.id === currentPlanId ? (
                  <Text style={{ color: hasMembership ? palette.positive : palette.muted }}>
                    {hasMembership ? "  · Current" : "  · Last plan"}
                  </Text>
                ) : null}
              </Text>
              <Text style={[styles.planPrice, { color: palette.muted }]}>
                {plan.currency} {formatPlanAmount(plan)} / {period}
              </Text>
            </View>
            <View style={[styles.radio, { borderColor: selected ? palette.accent : palette.line }]}>
              {selected ? <View style={[styles.radioDot, { backgroundColor: palette.accent }]} /> : null}
            </View>
          </Pressable>
        );
      })}
      <View style={[styles.planCard, { backgroundColor: palette.surface, borderColor: palette.line, flexDirection: "column", alignItems: "flex-start", gap: 6 }]}>
        {MEMBERSHIP_BENEFITS[selectedType].map((b) => (
          <Text key={b} style={{ color: palette.muted, fontSize: 12.5, fontFamily: "Inter_500Medium" }}>
            • {b}
          </Text>
        ))}
      </View>
      <Pressable
        disabled={!selectedPlanId}
        onPress={onContinue}
        style={[styles.primaryBtn, { backgroundColor: palette.accent, opacity: selectedPlanId ? 1 : 0.5 }]}
      >
        <Text style={styles.primaryBtnText}>Continue</Text>
      </Pressable>
    </Animated.View>
  );
}

function PhoneStep({
  plan,
  periodLabel,
  method,
  onSelectMethod,
  country,
  onSelectCountry,
  phone,
  onChangePhone,
  phoneError,
  submitError,
  submitting,
  onSubmit,
  palette,
}: {
  plan: ApiInstallmentPlan;
  periodLabel: string;
  method: LovePaymentMethod;
  onSelectMethod: (m: LovePaymentMethod) => void;
  country: Country;
  onSelectCountry: (c: Country) => void;
  phone: string;
  onChangePhone: (v: string) => void;
  phoneError: string | null;
  submitError: string | null;
  submitting: boolean;
  onSubmit: () => void;
  palette: Palette;
}) {
  return (
    <Animated.View entering={FadeInDown}>
      <OrganiserSurface style={styles.summaryCard}>
        <Text style={[styles.summaryLabel, { color: palette.muted }]}>Private Membership · {periodLabel}</Text>
        <Text style={[styles.summaryAmount, { color: palette.text }]}>
          {plan.currency} {formatPlanAmount(plan)}
        </Text>
      </OrganiserSurface>

      <Text style={[styles.sectionLabel, { color: palette.muted }]}>Payment method</Text>
      <View style={styles.methodRow}>
        {METHODS.map((m) => {
          const selected = m.id === method;
          return (
            <Pressable
              key={m.id}
              onPress={() => onSelectMethod(m.id)}
              style={[styles.methodCard, { backgroundColor: palette.surface, borderColor: selected ? m.color : palette.line }]}
            >
              <Text style={[styles.methodLabel, { color: palette.text }]}>{m.label}</Text>
              <Text style={[styles.methodBadge, { color: m.color }]}>{m.badge}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.sectionLabel, { color: palette.muted }]}>Mobile money number</Text>
      <PhoneInput value={phone} onChangeText={onChangePhone} selectedCountry={country} onSelectCountry={onSelectCountry} error={phoneError ?? undefined} />

      {submitError ? <Text style={[styles.errorText, { color: palette.danger }]}>{submitError}</Text> : null}

      <Pressable disabled={submitting} onPress={onSubmit} style={[styles.primaryBtn, { backgroundColor: palette.accent, opacity: submitting ? 0.6 : 1 }]}>
        {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Pay with Mobile Money</Text>}
      </Pressable>
    </Animated.View>
  );
}

function ProcessingStep({ amountLabel, phone, palette }: { amountLabel: string; phone: string; palette: Palette }) {
  return (
    <Animated.View entering={FadeIn} style={styles.status}>
      <ActivityIndicator size="large" color={palette.accent} />
      <Text style={[styles.statusTitle, { color: palette.text }]}>Waiting for Payment</Text>
      <Text style={[styles.statusText, { color: palette.muted }]}>
        A prompt for {amountLabel} has been sent to {phone}.
      </Text>
      <View style={[styles.promptTip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Ionicons name="shield-checkmark-outline" size={18} color={palette.accent} />
        <Text style={[styles.promptTipText, { color: palette.muted }]}>Authorize on your handset. Keep this screen open until confirmed.</Text>
      </View>
    </Animated.View>
  );
}

function ResultStep({
  kind,
  failureMessage,
  onRetry,
  onContinue,
  palette,
}: {
  kind: ResultKind;
  failureMessage: string | null;
  onRetry: () => void;
  onContinue: () => void;
  palette: Palette;
}) {
  const config =
    kind === "succeeded"
      ? { icon: "checkmark-circle" as const, tint: palette.positive, title: "Membership activated", text: "Your Private Membership is now active." }
      : kind === "timeout"
        ? {
            icon: "time-outline" as const,
            tint: palette.warning,
            title: "Still processing",
            text: "This is taking longer than expected. We'll keep checking — your membership activates automatically once the payment clears.",
          }
        : {
            icon: "close-circle" as const,
            tint: palette.danger,
            title: kind === "cancelled" ? "Payment cancelled" : kind === "expired" ? "Payment expired" : "Payment unsuccessful",
            text: failureMessage || automaticPaymentStatusLabel(kind),
          };

  return (
    <Animated.View entering={FadeIn} style={styles.status}>
      <View style={[styles.statusIconWrap, { backgroundColor: config.tint + "20", borderColor: config.tint + "40" }]}>
        <Ionicons name={config.icon} size={48} color={config.tint} />
      </View>
      <Text style={[styles.statusTitle, { color: palette.text }]}>{config.title}</Text>
      <Text style={[styles.statusText, { color: palette.muted }]}>{config.text}</Text>
      <Pressable style={[styles.primaryBtn, { backgroundColor: palette.accent }]} onPress={kind === "succeeded" || kind === "timeout" ? onContinue : onRetry}>
        <Text style={styles.primaryBtnText}>{kind === "succeeded" ? "Continue" : kind === "timeout" ? "Back" : "Try again"}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40, gap: 14 },
  centerPad: { paddingVertical: 60, alignItems: "center" },
  errorText: { fontSize: 13, fontFamily: "Inter_500Medium", marginBottom: 10 },


  planCard: { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderRadius: 16, padding: 16, marginBottom: 10 },
  planName: { fontSize: 15, fontFamily: "Inter_700Bold" },
  planPrice: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },

  summaryCard: { padding: 16, marginBottom: 6 },
  summaryLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  summaryAmount: { fontSize: 22, fontFamily: "Inter_700Bold", marginTop: 4 },

  sectionLabel: { fontSize: 12, fontFamily: "Inter_700Bold", letterSpacing: 0.4, marginTop: 6, marginBottom: 2, textTransform: "uppercase" },
  methodRow: { flexDirection: "row", gap: 10 },
  methodCard: { flex: 1, borderWidth: 1.5, borderRadius: 14, padding: 14, gap: 4 },
  methodLabel: { fontSize: 14, fontFamily: "Inter_700Bold" },
  methodBadge: { fontSize: 12, fontFamily: "Inter_500Medium" },

  primaryBtn: { marginTop: 18, borderRadius: 14, paddingVertical: 15, alignItems: "center" },
  primaryBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },

  status: { alignItems: "center", paddingTop: 40, paddingHorizontal: 8 },
  statusIconWrap: { width: 92, height: 92, borderRadius: 46, borderWidth: 1, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  statusTitle: { fontSize: 18, fontFamily: "Inter_700Bold", marginBottom: 8, textAlign: "center" },
  statusText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 21, textAlign: "center" },
  promptTip: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 20, padding: 12, borderRadius: 12, borderWidth: 1 },
  promptTipText: { flex: 1, fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  tierTrack: { flexDirection: "row", borderRadius: 999, borderWidth: 1, padding: 4, gap: 4, marginBottom: 14 },
  tierTab: { flex: 1, height: 38, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  tierTabText: { fontSize: 13.5, fontFamily: "Inter_700Bold" },
});
