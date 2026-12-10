import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  MEMBERSHIP_INTERVALS,
  membershipDaysLeft,
  type LoveMembership,
  type MembershipInterval,
} from "@/utils/findLoveMembership";
import { formatDateOfBirth } from "@/utils/findLoveProfile";

const TYPE_LABEL = { public: "Public", private: "Private" } as const;
const ENDING_SOON_DAYS = 3;

function intervalLabel(interval: MembershipInterval | undefined): string | null {
  return interval ? MEMBERSHIP_INTERVALS.find((option) => option.id === interval)?.label ?? null : null;
}

function formatDay(iso: string): string {
  return formatDateOfBirth(iso.slice(0, 10));
}

/** The plan to preselect on the plan screen: the one the member has, or last had. */
export function membershipPlanInterval(membership: LoveMembership | undefined): MembershipInterval | undefined {
  return membership?.planInterval ?? membership?.previous?.interval;
}

/**
 * Top of both FindLove checkouts (manual and automatic): what the member has now and the
 * one-tap way to keep it going.
 *  - active: plan, end date, days left; a renewal is added after the current end date
 *    (the server stacks it), so renewing early loses nothing;
 *  - ended: which plan ran out and when, with "Renew" preselecting that same plan;
 *  - never paid: renders nothing, so the plan list speaks for itself.
 */
export function CurrentPlanCard({
  membership,
  hasMembership,
  onRenew,
  renewDisabled,
}: {
  membership: LoveMembership | undefined;
  hasMembership: boolean;
  /** Continue with the current/last plan preselected. Omitted when there's no such plan on offer. */
  onRenew?: () => void;
  renewDisabled?: boolean;
}) {
  const palette = useOrganiserPalette();
  if (!membership) return null;

  if (hasMembership) {
    const daysLeft = membershipDaysLeft(membership.expiresAt);
    const endingSoon = daysLeft !== null && daysLeft <= ENDING_SOON_DAYS;
    const period = intervalLabel(membership.planInterval);
    const tone = endingSoon ? palette.warning : palette.positive;
    return (
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: endingSoon ? tone : palette.line }]}>
        <View style={styles.headerRow}>
          <Ionicons name={endingSoon ? "time-outline" : "checkmark-circle"} size={18} color={tone} />
          <Text style={[styles.eyebrow, { color: tone }]}>{endingSoon ? "ENDING SOON" : "YOUR CURRENT PLAN"}</Text>
        </View>
        <Text style={[styles.title, { color: palette.text }]}>
          {TYPE_LABEL[membership.type]}
          {period ? ` · ${period}` : ""}
        </Text>
        {membership.expiresAt ? (
          <Text style={[styles.body, { color: palette.muted }]}>
            Active until {formatDay(membership.expiresAt)}
            {daysLeft !== null ? ` · ${daysLeft === 1 ? "1 day" : `${daysLeft} days`} left` : ""}
          </Text>
        ) : null}
        <Text style={[styles.body, { color: palette.muted }]}>
          Renewing or choosing a longer plan adds its days after your current plan ends, so you don't lose any time.
        </Text>
        {onRenew && period ? (
          <RenewButton label={`Extend ${period} plan`} onPress={onRenew} disabled={renewDisabled} color={palette.accent} />
        ) : null}
      </View>
    );
  }

  const previous = membership.previous;
  if (membership.status !== "expired" || !previous) return null;
  const period = intervalLabel(previous.interval);
  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.danger }]}>
      <View style={styles.headerRow}>
        <Ionicons name="alert-circle" size={18} color={palette.danger} />
        <Text style={[styles.eyebrow, { color: palette.danger }]}>YOUR PLAN HAS ENDED</Text>
      </View>
      <Text style={[styles.title, { color: palette.text }]}>
        {TYPE_LABEL[previous.type]}
        {period ? ` · ${period}` : ""}
      </Text>
      <Text style={[styles.body, { color: palette.muted }]}>
        Ended on {formatDay(previous.endedAt)}. Renew to get your {TYPE_LABEL[previous.type]} access back, or pick a
        different plan below.
      </Text>
      {onRenew && period ? (
        <RenewButton label={`Renew ${period} plan`} onPress={onRenew} disabled={renewDisabled} color={palette.accent} />
      ) : null}
    </View>
  );
}

function RenewButton({
  label,
  onPress,
  disabled,
  color,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  color: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.renewBtn, { backgroundColor: color, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}
    >
      <Text style={styles.renewText}>{label}</Text>
      <Ionicons name="arrow-forward" size={16} color="#fff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 6, marginBottom: 16 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 0.8 },
  title: { fontFamily: "Inter_700Bold", fontSize: 18 },
  body: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19 },
  renewBtn: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    paddingVertical: 12,
  },
  renewText: { color: "#fff", fontFamily: "Inter_700Bold", fontSize: 14 },
});
