import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import type { ManualPaymentSubmission } from "@/services/manualPaymentsService";
import type { OrganiserSubscription, SubscriptionPlan } from "@/services/organiserService";

interface CountdownParts {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function getCountdown(targetIso?: string): CountdownParts | null {
  if (!targetIso) return null;
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return null;
  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  return {
    expired: false,
    days: Math.floor(totalSec / 86400),
    hours: Math.floor((totalSec % 86400) / 3600),
    minutes: Math.floor((totalSec % 3600) / 60),
    seconds: totalSec % 60,
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function formatExpiry(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function OrganiserSubscriptionCard({
  subscription,
  currentPlan,
  pendingPayment,
  onTrackPayments,
  onRenewNow,
}: {
  subscription: OrganiserSubscription;
  currentPlan?: SubscriptionPlan | null;
  pendingPayment?: ManualPaymentSubmission | null;
  onTrackPayments: () => void;
  onRenewNow?: () => void;
}) {
  const palette = useOrganiserPalette();
  const [countdown, setCountdown] = useState<CountdownParts | null>(() =>
    getCountdown(subscription.renewsAt),
  );

  useEffect(() => {
    setCountdown(getCountdown(subscription.renewsAt));
    if (!subscription.renewsAt) return;
    const timer = setInterval(() => {
      setCountdown(getCountdown(subscription.renewsAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [subscription.renewsAt]);

  const isLowTime = Boolean(countdown && !countdown.expired && countdown.days < 5);
  const isExpired = Boolean(countdown?.expired);
  const postsLeft = subscription.postsRemaining;
  const isPostPack = postsLeft !== undefined && !subscription.renewsAt;
  const outOfPosts = postsLeft === 0;

  const statusTone = isExpired
    ? palette.danger
    : isLowTime || outOfPosts
    ? palette.warning
    : palette.positive;
  const statusLabel = isExpired
    ? "Expired"
    : outOfPosts
    ? "0 posts left"
    : isLowTime
    ? "Expiring soon"
    : "Active";

  const planTitle =
    currentPlan?.name ?? (isPostPack ? "Pay-per-post pack" : "Organiser plan");

  const billingSub = currentPlan
    ? `${currentPlan.price.toLocaleString()} RWF / ${
        currentPlan.interval === "month"
          ? "mo"
          : currentPlan.interval === "quarter"
          ? "3 mo"
          : currentPlan.interval === "year"
          ? "yr"
          : "post"
      }`
    : isPostPack
    ? `${postsLeft} ${postsLeft === 1 ? "post" : "posts"} left`
    : undefined;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: `${palette.blue}48` },
      ]}
    >
      {/* Header: Current Plan + Status Pill */}
      <View style={styles.topRow}>
        <View style={styles.flex}>
          <Text numberOfLines={1} style={[styles.planName, { color: palette.text }]}>
            {planTitle}
          </Text>
          {billingSub ? (
            <Text numberOfLines={1} style={[styles.planSub, { color: palette.muted }]}>
              {billingSub}
              {subscription.renewsAt ? ` · Ends ${formatExpiry(subscription.renewsAt)}` : ""}
            </Text>
          ) : null}
        </View>

        <View style={[styles.statusPill, { backgroundColor: `${statusTone}1A` }]}>
          <View style={[styles.statusDot, { backgroundColor: statusTone }]} />
          <Text style={[styles.statusText, { color: statusTone }]}>{statusLabel}</Text>
        </View>
      </View>

      {/* Compact Live Countdown */}
      {countdown && subscription.renewsAt ? (
        <View style={styles.countdownGrid}>
          {[
            { label: "Days", value: String(countdown.days) },
            { label: "Hrs", value: pad2(countdown.hours) },
            { label: "Min", value: pad2(countdown.minutes) },
            { label: "Sec", value: pad2(countdown.seconds) },
          ].map((unit, idx) => (
            <React.Fragment key={unit.label}>
              {idx > 0 ? <Text style={[styles.colon, { color: palette.muted }]}>:</Text> : null}
              <View
                style={[
                  styles.timeCell,
                  { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
                ]}
              >
                <Text
                  style={[
                    styles.timeNum,
                    { color: isLowTime || isExpired ? statusTone : palette.blue },
                  ]}
                >
                  {unit.value}
                </Text>
                <Text style={[styles.timeUnit, { color: palette.muted }]}>{unit.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      ) : null}

      {/* Post Balance (when applicable) */}
      {postsLeft !== undefined ? (
        <View
          style={[
            styles.postsRow,
            { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
          ]}
        >
          <Ionicons
            name="ticket-outline"
            size={16}
            color={outOfPosts ? palette.warning : palette.blue}
          />
          <Text style={[styles.postsTitle, { color: palette.text }]}>
            {postsLeft} {postsLeft === 1 ? "post" : "posts"} remaining
          </Text>
        </View>
      ) : null}

      {/* Pending Payment Strip */}
      {pendingPayment ? (
        <Pressable
          onPress={onTrackPayments}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.pendingBanner,
            {
              backgroundColor: palette.blueSoft,
              borderColor: `${palette.blue}38`,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Ionicons name="sync-outline" size={14} color={palette.blue} />
          <Text numberOfLines={1} style={[styles.pendingTitle, { color: palette.blue }]}>
            {pendingPayment.plan.name} under review · #{pendingPayment.reference}
          </Text>
          <Ionicons name="chevron-forward" size={14} color={palette.blue} />
        </Pressable>
      ) : null}

      {/* Clean 2-pill Action Row */}
      <View style={styles.actionsRow}>
        {onRenewNow && currentPlan ? (
          <Pressable
            onPress={onRenewNow}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.actionBtn,
              {
                backgroundColor: palette.blue,
                opacity: pressed ? 0.86 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            <Ionicons name="refresh-outline" size={15} color={palette.onBlue} />
            <Text style={[styles.actionBtnText, { color: palette.onBlue }]}>
              {isPostPack ? "Buy posts" : "Renew plan"}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={onTrackPayments}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.actionBtn,
            {
              backgroundColor: palette.surfaceRaised,
              borderColor: palette.line,
              borderWidth: StyleSheet.hairlineWidth,
              opacity: pressed ? 0.8 : 1,
              transform: [{ scale: pressed ? 0.98 : 1 }],
            },
          ]}
        >
          <Ionicons name="receipt-outline" size={15} color={palette.text} />
          <Text style={[styles.actionBtnText, { color: palette.text }]}>Payments</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  flex: { flex: 1, minWidth: 0 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  planName: {
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.25,
  },
  planSub: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, fontFamily: "Inter_700Bold" },

  countdownGrid: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  timeCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  timeNum: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    fontVariant: ["tabular-nums"],
  },
  timeUnit: {
    fontSize: 9.5,
    fontFamily: "Inter_600SemiBold",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  colon: { fontSize: 14, fontFamily: "Inter_700Bold" },

  postsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  postsTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },

  pendingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pendingTitle: { flex: 1, fontSize: 12, fontFamily: "Inter_600SemiBold" },

  actionsRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  actionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  actionBtnText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
