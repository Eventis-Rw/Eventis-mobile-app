import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";

import { OrganiserAtmosphere } from "@/components/OrganiserAtmosphere";
import { OrganiserFlowHeader } from "@/components/OrganiserFlowHeader";
import { OrganiserSurface } from "@/components/OrganiserSurface";
import { COUNTRIES, PhoneInput, type Country } from "@/components/PhoneInput";
import { useAuth } from "@/context/AuthContext";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  describeError,
  fetchMyOrganiserSubscriptions,
  fetchSubscriptionPlans,
  planCheckoutBreakdown,
  type OrganiserSubscription,
  type PaymentMethod,
  type SubscriptionPlan,
} from "@/services/organiserService";
import {
  automaticPaymentStatusLabel,
  createOrganiserAutomaticSubscription,
  fetchOrganiserPaymentStatus,
  pollPaymentStatus,
  toAutomaticPaymentStatus,
  type AutomaticPaymentStatus,
} from "@/services/automaticPaymentsService";

/** Splits a stored number like "+250 788 587 420" into a known country and the local digits. */
function splitPhone(phone?: string): { country: Country; local: string } {
  const compact = (phone ?? "").replace(/\s/g, "");
  const country = COUNTRIES.find((c) => compact.startsWith(c.code));
  return country ? { country, local: compact.slice(country.code.length) } : { country: COUNTRIES[0], local: compact.replace(/^\+/, "") };
}

const METHODS: { id: PaymentMethod; label: string; badge: string; color: string }[] = [
  { id: "mtn_momo", label: "MTN MoMo", badge: "*182#", color: "#F59E0B" },
  { id: "airtel_money", label: "Airtel Money", badge: "*500#", color: "#EF4444" },
];

/** Matches ManualSubscribeCheckout's tiering so "upgrade" means the same thing
 * in both the manual and automatic checkout flows. */
const TIER_RANK: Record<SubscriptionPlan["interval"], number> = {
  post: 1,
  month: 2,
  quarter: 3,
  year: 4,
};

type Step = "plan" | "phone" | "processing" | "result";
type ResultKind = Exclude<AutomaticPaymentStatus, "pending"> | "timeout";

/**
 * Automatic (Paypack Mobile Money) organiser-plan checkout — shown instead of
 * ManualSubscribeCheckout's screenshot flow when the admin has switched the
 * Organiser platform to Automatic (see /api/v1/payments/mode). The backend
 * itself decides manual vs automatic for POST /api/v1/me/organiser-subscriptions;
 * this component is only reached once that decision is already "automatic".
 */
export function AutomaticOrganiserCheckout() {
  const palette = useOrganiserPalette();
  const router = useRouter();
  const { user, refreshOrganiserSubscription } = useAuth();

  const [step, setStep] = useState<Step>("plan");
  const [checkingPending, setCheckingPending] = useState(true);
  const [processingInfo, setProcessingInfo] = useState<{ amountLabel: string; phone: string | null } | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const initialPhone = splitPhone(user?.phone);
  const [country, setCountry] = useState<Country>(initialPhone.country);
  const [phone, setPhone] = useState(initialPhone.local);
  const [method, setMethod] = useState<PaymentMethod>("mtn_momo");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [subscriptionId, setSubscriptionId] = useState<string | null>(null);
  const [result, setResult] = useState<ResultKind>("failed");
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const pollAbort = useRef({ aborted: false });
  const resumeSubscriptionRef = useRef<((subscriptionId: string) => Promise<void>) | null>(null);

  const currentSub = user?.organiserSubscription;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPlansLoading(true);
      setPlansError(null);
      try {
        const list = await fetchSubscriptionPlans();
        if (cancelled) return;
        setPlans(list);
        setSelectedPlanId((current) => {
          if (current) return current;
          // Already subscribed: default to the next tier up, same as the manual
          // flow, so this reads as "upgrade" rather than a blank first-time pick.
          if (currentSub) {
            const curPlan = list.find((p) => p.id === currentSub.planId);
            const curTier = curPlan ? TIER_RANK[curPlan.interval] ?? 0 : 0;
            const nextUpgrade = [...list]
              .sort((a, b) => (TIER_RANK[a.interval] ?? 0) - (TIER_RANK[b.interval] ?? 0))
              .find((p) => (TIER_RANK[p.interval] ?? 0) > curTier);
            if (nextUpgrade) return nextUpgrade.id;
          }
          return list.find((p) => p.interval === "month")?.id ?? list[0]?.id ?? null;
        });
      } catch (error) {
        if (!cancelled) setPlansError(describeError(error, "We couldn't load subscription plans."));
      } finally {
        if (!cancelled) setPlansLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      pollAbort.current.aborted = true;
    };
  }, []);

  // Before showing the plan picker, check whether this member already has an Organiser
  // subscription payment in flight (app relaunched mid-authorization, or they navigated
  // back to this screen) — show its real, live status instead of silently letting them
  // start a second one.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const subscriptions = await fetchMyOrganiserSubscriptions();
        const pending = subscriptions.find(
          (row) => row.status === "PENDING" && toAutomaticPaymentStatus(row.paymentStatus) === "pending",
        );
        if (cancelled || !pending) return;
        setSubscriptionId(pending.id);
        setProcessingInfo({ amountLabel: "your subscription", phone: null });
        setStep("processing");
        pollAbort.current = { aborted: false };
        await resumeSubscriptionRef.current?.(pending.id);
      } catch (error) {
        // Non-fatal: worst case the member sees the normal plan picker and the backend's
        // own reuse guard in createSubscription() still prevents a real duplicate payment.
        console.warn("Could not check for a pending Organiser subscription:", error);
      } finally {
        if (!cancelled) setCheckingPending(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const activePlan = plans.find((p) => p.id === selectedPlanId) ?? null;
  const currentPlan = currentSub ? plans.find((p) => p.id === currentSub.planId) ?? null : null;
  const currentTierRank = currentPlan ? TIER_RANK[currentPlan.interval] ?? 0 : 0;
  const selectedTierRank = activePlan ? TIER_RANK[activePlan.interval] ?? 0 : 0;
  const isRenewingSame = Boolean(currentSub && activePlan && activePlan.id === currentSub.planId);
  const isUpgradingSelected = Boolean(currentSub && activePlan && selectedTierRank > currentTierRank);

  const resumeSubscription = useCallback(
    async (id: string) => {
      const { result: polled, settled } = await pollPaymentStatus(
        () => fetchOrganiserPaymentStatus(id),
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
        null,
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  resumeSubscriptionRef.current = resumeSubscription;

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
      const breakdown = planCheckoutBreakdown(activePlan);
      const created = await createOrganiserAutomaticSubscription({ planId: activePlan.id, paymentMethod: method, phoneNumber });
      setSubscriptionId(created.subscriptionId);
      setProcessingInfo({ amountLabel: `FRw ${breakdown.total.toLocaleString("en-US")}`, phone: phoneNumber });
      setStep("processing");
      pollAbort.current = { aborted: false };

      if (created.status === "succeeded") {
        onSettled("succeeded", null);
        return;
      }
      if (created.status === "failed" || created.status === "cancelled" || created.status === "expired") {
        onSettled(created.status, null);
        return;
      }

      await resumeSubscription(created.subscriptionId);
    } catch (error) {
      setSubmitError(describeError(error, "We couldn't start this payment. Please try again."));
      setSubmitting(false);
    }
  }, [activePlan, country, method, phone, resumeSubscription]);

  const onSettled = (kind: ResultKind, message: string | null) => {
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
      void refreshOrganiserSubscription().catch((error) => {
        console.warn("Could not refresh organiser access:", error);
      });
    }
  };

  const retry = () => {
    setSubscriptionId(null);
    setSubmitError(null);
    setStep("phone");
  };

  if (checkingPending) {
    return (
      <View style={[styles.root, { backgroundColor: palette.canvas }]}>
        <OrganiserAtmosphere />
        <OrganiserFlowHeader title="Payment" canGoBack={false} />
        <View style={styles.centerPad}>
          <ActivityIndicator color={palette.accent} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <OrganiserAtmosphere />
      <OrganiserFlowHeader
        title={
          step === "plan"
            ? currentSub
              ? "Upgrade or switch plan"
              : "Choose a plan"
            : step === "phone"
              ? "Pay with Mobile Money"
              : "Payment"
        }
        // The payment itself runs server-side (webhook-driven), and the "check for a
        // pending subscription" effect on mount already resumes its live status — so
        // there is no need to trap the member on this screen while it is in flight;
        // leaving and coming back just shows the same status again.
        canGoBack
        onBack={
          step === "phone"
            ? () => setStep("plan")
            : step === "processing"
              ? () => (router.canGoBack() ? router.back() : router.replace("/organiser" as any))
              : undefined
        }
      />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {!currentSub &&
        (step === "plan" || step === "phone") &&
        user?.organiserApplication?.status === "PENDING_PAYMENT" ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: 14,
              paddingVertical: 12,
              borderRadius: 16,
              backgroundColor: palette.surface,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: palette.line,
              marginBottom: 12,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{ color: palette.text, fontSize: 14, fontFamily: "Inter_600SemiBold" }}
              >
                {user.organiserApplication.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: palette.muted, fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 }}
              >
                {user.organiserApplication.location || "Organiser application"}
              </Text>
            </View>
            <Pressable
              onPress={() => router.push("/organiser/application" as any)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Edit application details"
              style={({ pressed }) => ({
                paddingHorizontal: 14,
                height: 34,
                borderRadius: 999,
                backgroundColor: palette.surfaceRaised,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: palette.line,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <Text style={{ color: palette.text, fontSize: 12.5, fontFamily: "Inter_600SemiBold" }}>
                Edit
              </Text>
            </Pressable>
          </View>
        ) : null}
        {step === "plan" ? (
          <PlanStep
            plans={plans}
            loading={plansLoading}
            error={plansError}
            selectedPlanId={selectedPlanId}
            onSelect={setSelectedPlanId}
            onContinue={() => setStep("phone")}
            currentSub={currentSub}
            currentPlan={currentPlan}
            isRenewingSame={isRenewingSame}
            isUpgradingSelected={isUpgradingSelected}
            palette={palette}
          />
        ) : null}
        {step === "phone" && activePlan ? (
          <PhoneStep
            plan={activePlan}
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
          <ResultStep
            kind={result}
            failureMessage={failureMessage}
            onRetry={retry}
            onContinue={() => (router.canGoBack() ? router.back() : router.replace("/organiser" as any))}
            palette={palette}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

type Palette = ReturnType<typeof useOrganiserPalette>;

function PlanStep({
  plans,
  loading,
  error,
  selectedPlanId,
  onSelect,
  onContinue,
  currentSub,
  currentPlan,
  isRenewingSame,
  isUpgradingSelected,
  palette,
}: {
  plans: SubscriptionPlan[];
  loading: boolean;
  error: string | null;
  selectedPlanId: string | null;
  onSelect: (id: string) => void;
  onContinue: () => void;
  currentSub: OrganiserSubscription | undefined;
  currentPlan: SubscriptionPlan | null;
  isRenewingSame: boolean;
  isUpgradingSelected: boolean;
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
  const selectedPlan = plans.find((p) => p.id === selectedPlanId) ?? null;
  const selectedTotal = selectedPlan ? planCheckoutBreakdown(selectedPlan).total : 0;
  const ctaLabel = !selectedPlan
    ? "Continue"
    : isRenewingSame
      ? `Renew ${selectedPlan.name} · FRw ${selectedTotal.toLocaleString("en-US")}`
      : isUpgradingSelected
        ? `Upgrade to ${selectedPlan.name} · FRw ${selectedTotal.toLocaleString("en-US")}`
        : currentSub
          ? `Switch to ${selectedPlan.name} · FRw ${selectedTotal.toLocaleString("en-US")}`
          : "Continue";
  return (
    <Animated.View entering={FadeIn}>
      {currentPlan ? (
        <OrganiserSurface style={styles.currentPlanCard}>
          <Text style={[styles.summaryLabel, { color: palette.muted }]}>Current plan</Text>
          <Text style={[styles.planName, { color: palette.text }]}>{currentPlan.name}</Text>
        </OrganiserSurface>
      ) : null}
      {plans.map((plan) => {
        const selected = plan.id === selectedPlanId;
        const isCurrent = currentSub?.planId === plan.id;
        return (
          <Pressable
            key={plan.id}
            onPress={() => onSelect(plan.id)}
            style={[
              styles.planCard,
              { backgroundColor: palette.surface, borderColor: selected ? palette.accent : palette.line },
            ]}
          >
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={[styles.planName, { color: palette.text }]}>{plan.name}</Text>
                {isCurrent ? (
                  <View style={[styles.currentBadge, { backgroundColor: palette.accent + "20" }]}>
                    <Text style={[styles.currentBadgeText, { color: palette.accent }]}>Current</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.planPrice, { color: palette.muted }]}>
                FRw {plan.price.toLocaleString("en-US")} / {plan.interval}
              </Text>
            </View>
            <View style={[styles.radio, { borderColor: selected ? palette.accent : palette.line }]}>
              {selected ? <View style={[styles.radioDot, { backgroundColor: palette.accent }]} /> : null}
            </View>
          </Pressable>
        );
      })}
      <Pressable
        disabled={!selectedPlanId}
        onPress={onContinue}
        style={[styles.primaryBtn, { backgroundColor: palette.accent, opacity: selectedPlanId ? 1 : 0.5 }]}
      >
        <Text style={styles.primaryBtnText}>{ctaLabel}</Text>
      </Pressable>
    </Animated.View>
  );
}

function PhoneStep({
  plan,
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
  plan: SubscriptionPlan;
  method: PaymentMethod;
  onSelectMethod: (m: PaymentMethod) => void;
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
  const breakdown = planCheckoutBreakdown(plan);
  return (
    <Animated.View entering={FadeInDown}>
      <OrganiserSurface style={styles.summaryCard}>
        <Text style={[styles.summaryLabel, { color: palette.muted }]}>{plan.name}</Text>
        <Text style={[styles.summaryAmount, { color: palette.text }]}>
          FRw {breakdown.total.toLocaleString("en-US")}
        </Text>
        {breakdown.vatAmount > 0 ? (
          <Text style={[styles.summaryLabel, { color: palette.muted, marginTop: 4 }]}>
            Plan FRw {breakdown.subtotal.toLocaleString("en-US")} + {breakdown.vatRatePercent}% VAT (FRw {breakdown.vatAmount.toLocaleString("en-US")})
          </Text>
        ) : null}
      </OrganiserSurface>

      <Text style={[styles.sectionLabel, { color: palette.muted }]}>Payment method</Text>
      <View style={styles.methodRow}>
        {METHODS.map((m) => {
          const selected = m.id === method;
          return (
            <Pressable
              key={m.id}
              onPress={() => onSelectMethod(m.id)}
              style={[
                styles.methodCard,
                { backgroundColor: palette.surface, borderColor: selected ? m.color : palette.line },
              ]}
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

function ProcessingStep({ amountLabel, phone, palette }: { amountLabel: string; phone: string | null; palette: Palette }) {
  return (
    <Animated.View entering={FadeIn} style={styles.status}>
      <ActivityIndicator size="large" color={palette.accent} />
      <Text style={[styles.statusTitle, { color: palette.text }]}>Waiting for Payment</Text>
      <Text style={[styles.statusText, { color: palette.muted }]}>
        {phone ? `A prompt for ${amountLabel} has been sent to ${phone}.` : `We're checking the status of ${amountLabel}.`}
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
      ? { icon: "checkmark-circle" as const, tint: palette.positive, title: "Organiser access activated", text: "You now have full organiser capabilities. Set up your organisation details to start creating events." }
      : kind === "timeout"
        ? { icon: "time-outline" as const, tint: palette.warning, title: "Still processing", text: "This is taking longer than expected. We'll keep checking — you can come back to this later; your plan activates automatically once the payment clears." }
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

  planCard: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
  },
  planName: { fontSize: 15, fontFamily: "Inter_700Bold" },
  planPrice: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },

  currentPlanCard: { padding: 14, marginBottom: 14 },
  currentBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  currentBadgeText: { fontSize: 11, fontFamily: "Inter_700Bold" },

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
});
