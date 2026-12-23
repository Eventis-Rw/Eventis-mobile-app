import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import { useChatAppearance, type ChatTheme } from "@/utils/chatThemes";
import {
  createListEntryId,
  formatEventCountdown,
  formatListAmount,
  formatListAmountOrZero,
  getChatListPermissions,
  ikibinaStatusLabel,
  modeLabel,
  nextToggleStatus,
  statusLabelForMode,
  type ChatListEntry,
  type ChatListEntryStatus,
  type GroupRoleHint,
  type IkibinaPaymentStatus,
  type ResolvedChatList,
} from "@/utils/chatLists";

const MAX_INLINE_ROWS = 4;
const QUICK_RWF = [5000, 10000, 20000];
const QUICK_SMALL = [10, 25, 50];

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

function ListAvatar({
  uri,
  name,
  size,
  fallbackBg,
  initialColor,
}: {
  uri?: string;
  name: string;
  size: number;
  fallbackBg: string;
  initialColor: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        resizeMode="cover"
        onError={() => setFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: fallbackBg,
        }}
      />
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: fallbackBg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={[
          styles.avatarInitial,
          { color: initialColor, fontSize: size <= 24 ? 9.5 : 11 },
        ]}
      >
        {initialsOf(name)}
      </Text>
    </View>
  );
}

function ikibinaPillPalette(
  status: IkibinaPaymentStatus,
  isDarkSurface: boolean,
) {
  switch (status) {
    case "paid":
      return {
        bg: isDarkSurface ? "rgba(34, 197, 94, 0.18)" : "rgba(22, 163, 74, 0.12)",
        color: isDarkSurface ? "#4ADE80" : "#15803D",
        icon: "checkmark-circle" as const,
      };
    case "submitted":
    case "verification":
      return {
        bg: isDarkSurface
          ? "rgba(245, 184, 46, 0.20)"
          : "rgba(245, 158, 11, 0.16)",
        color: isDarkSurface ? "#FCD34D" : "#B45309",
        icon: "hourglass-outline" as const,
      };
    case "rejected":
      return {
        bg: isDarkSurface
          ? "rgba(248, 113, 113, 0.18)"
          : "rgba(220, 38, 38, 0.12)",
        color: isDarkSurface ? "#FCA5A5" : "#DC2626",
        icon: "close-circle-outline" as const,
      };
    default:
      return {
        bg: isDarkSurface
          ? "rgba(248, 113, 113, 0.14)"
          : "rgba(239, 68, 68, 0.10)",
        color: isDarkSurface ? "#FCA5A5" : "#DC2626",
        icon: "ellipse-outline" as const,
      };
  }
}

export interface ChatListCardProps {
  list: ResolvedChatList;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  groupRole?: GroupRoleHint;
  resolveAvatar?: (userId?: string) => string | undefined;
  onPrimary?: boolean;
  chatTheme?: ChatTheme;
  busy?: boolean;
  onQuickToggleStatus: (entry: ChatListEntry) => void;
  onInlineSave: (payload: {
    entryId: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    shares?: number;
    status: ChatListEntryStatus;
  }) => Promise<void>;
  onOpenSheet: (initialAction?: {
    mode: "view" | "add" | "edit" | "pay" | "verify";
    entry?: ChatListEntry;
  }) => void;
}

export function ChatListCard({
  list,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  groupRole,
  resolveAvatar,
  onPrimary = false,
  chatTheme: chatThemeProp,
  busy = false,
  onQuickToggleStatus,
  onInlineSave,
  onOpenSheet,
}: ChatListCardProps) {
  const colors = useChatColors();
  const { theme: appearanceTheme } = useChatAppearance();
  const activeTheme = chatThemeProp ?? appearanceTheme;

  // Outgoing bubbles are always rich dark tones across every Eventis chat theme;
  // incoming bubbles are light ONLY on light chat themes (e.g. Soft Light).
  const isDarkSurface = onPrimary ? true : !activeTheme.isLight;

  const perms = getChatListPermissions(list, {
    userId: currentUserId,
    groupRole,
  });

  const myEntry = list.entries.find(
    (entry) =>
      (currentUserId && entry.userId === currentUserId) ||
      (currentUserName &&
        entry.name.trim().toLowerCase() === currentUserName.trim().toLowerCase()),
  );

  const [inlineEditing, setInlineEditing] = useState(false);
  const [amountDraft, setAmountDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState<ChatListEntryStatus>("pending");
  const [savingInline, setSavingInline] = useState(false);
  const [copiedPayment, setCopiedPayment] = useState(false);

  const handleCopyPaymentNumber = async () => {
    if (!list.paymentDetails?.accountNumber) return;
    await Clipboard.setStringAsync(list.paymentDetails.accountNumber).catch(() => {});
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setCopiedPayment(true);
    setTimeout(() => setCopiedPayment(false), 2000);
  };

  const fg = onPrimary
    ? activeTheme.outgoingText
    : activeTheme.incomingText;
  const muted = onPrimary
    ? activeTheme.outgoingMeta
    : activeTheme.incomingMeta;
  const surfaceBg = isDarkSurface
    ? onPrimary
      ? "rgba(0, 0, 0, 0.22)"
      : "rgba(255, 255, 255, 0.055)"
    : "rgba(15, 23, 42, 0.045)";
  const insetBg = isDarkSurface
    ? "rgba(255, 255, 255, 0.08)"
    : "#FFFFFF";
  const rowBorder = isDarkSurface
    ? "rgba(255, 255, 255, 0.11)"
    : "rgba(15, 23, 42, 0.09)";
  const accent = activeTheme.accent || colors.primary;
  const accentSoftBg = isDarkSurface
    ? `${accent}24`
    : `${colors.primary}18`;
  const trackBg = isDarkSurface
    ? "rgba(255, 255, 255, 0.14)"
    : "rgba(15, 23, 42, 0.10)";
  const fillColor = accent;
  const positiveColor = isDarkSurface ? "#4ADE80" : "#15803D";
  const positiveBarColor = isDarkSurface ? "#4ADE80" : "#16A34A";
  const negativeColor = isDarkSurface ? "#FCA5A5" : "#DC2626";
  const negativeBarColor = isDarkSurface ? "#F87171" : "#DC2626";
  const warningColor = isDarkSurface ? "#FCD34D" : "#B45309";
  const ctaBg = colors.primary;
  const ctaInk = colors.primaryForeground;

  const isIkibina = list.mode === "ikibina";
  const isAttendance = list.mode === "attendance";
  const isContribution = list.mode === "contribution";
  const orderedEntries =
    isAttendance && myEntry
      ? [myEntry, ...list.entries.filter((e) => e.id !== myEntry.id)]
      : list.entries;
  const maxRows = isAttendance ? 15 : MAX_INLINE_ROWS;
  const previewEntries = orderedEntries.slice(0, maxRows);
  const hiddenCount = Math.max(0, list.entries.length - maxRows);

  const dashboard = list.ikibinaDashboard;
  const currentPeriodSummary =
    isIkibina && dashboard
      ? list.resolvedPeriods?.find((p) => p.period.id === dashboard.currentPeriodId)
      : undefined;
  const previewIkibinaRecords = (currentPeriodSummary?.records ?? []).slice(
    0,
    MAX_INLINE_ROWS,
  );

  const paidLabel = statusLabelForMode(list.mode, "paid", list.attendanceLabels);
  const pendingLabel = statusLabelForMode(
    list.mode,
    "pending",
    list.attendanceLabels,
  );
  const declinedLabel = statusLabelForMode(
    list.mode,
    "declined",
    list.attendanceLabels,
  );
  const eventCountdown = isAttendance
    ? formatEventCountdown(list.eventDate)
    : null;
  const savingsCloseCountdown =
    isIkibina && dashboard?.currentPeriodDueDate
      ? formatEventCountdown(dashboard.currentPeriodDueDate)
      : null;
  const savingsCloseLabel = savingsCloseCountdown
    ? savingsCloseCountdown.isPast
      ? "Closed"
      : savingsCloseCountdown.isToday
        ? "Closes today"
        : savingsCloseCountdown.daysRemaining === 1
          ? "Closes tomorrow"
          : `Closes in ${savingsCloseCountdown.daysRemaining}d`
    : "";

  const collectedText = formatListAmountOrZero(list.totalCollected, list.currency);
  const remainingText = formatListAmountOrZero(list.remainingBalance, list.currency);

  const presets =
    list.currency === "USD" || list.currency === "EUR"
      ? QUICK_SMALL
      : QUICK_RWF;

  const openInlineEditor = () => {
    setAmountDraft(
      myEntry?.amount && myEntry.amount > 0
        ? String(myEntry.amount)
        : list.suggestedAmount
          ? String(list.suggestedAmount)
          : "",
    );
    setStatusDraft(
      myEntry?.status ?? (isAttendance ? "paid" : "pending"),
    );
    setInlineEditing(true);
  };

  const handleSaveInline = async () => {
    const displayName = (myEntry?.name || currentUserName || "Member").trim();
    if (!displayName || savingInline) return;
    const digits = amountDraft.replace(/[^\d]/g, "");
    const parsed = digits ? Math.round(Number(digits)) : undefined;
    setSavingInline(true);
    try {
      await onInlineSave({
        entryId: myEntry?.id ?? createListEntryId(),
        name: displayName,
        avatarUrl: currentUserAvatarUrl || myEntry?.avatarUrl,
        amount:
          isContribution && parsed && Number.isFinite(parsed) && parsed > 0
            ? parsed
            : undefined,
        status: statusDraft,
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      setInlineEditing(false);
    } finally {
      setSavingInline(false);
    }
  };

  const totalAttendance = list.entries.length;
  const respondedAttendance = list.paidCount + list.declinedCount;
  const presentPct =
    totalAttendance > 0
      ? Math.round((list.paidCount / totalAttendance) * 100)
      : 0;
  const absentPct =
    totalAttendance > 0
      ? Math.round((list.declinedCount / totalAttendance) * 100)
      : 0;

  const showProgressBar =
    isIkibina ||
    (isContribution &&
      Boolean(
        (list.targetAmount && list.targetAmount > 0) || list.totalPledged > 0,
      )) ||
    list.entries.length > 0;

  const headerSubtitle = isIkibina
    ? `${dashboard?.currentPeriodLabel ?? "Period 1"}${savingsCloseLabel ? ` · ${savingsCloseLabel}` : ""}`
    : isAttendance
      ? eventCountdown
        ? `${eventCountdown.dateLabel} · ${eventCountdown.countdownLabel}`
        : `${list.paidCount} ${paidLabel.toLowerCase()} · ${list.declinedCount} ${declinedLabel.toLowerCase()}`
      : `${list.paidCount} ${paidLabel.toLowerCase()} · ${list.pendingCount} ${pendingLabel.toLowerCase()}${
          list.targetAmount
            ? ` · Goal ${formatListAmount(list.targetAmount, list.currency)}`
            : ""
        }`;

  return (
    <View style={styles.container}>
      {/* Compact Header */}
      <Pressable
        onPress={() => onOpenSheet({ mode: "view" })}
        style={({ pressed }) => [styles.header, { opacity: pressed ? 0.8 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel={`Open ${list.title}`}
      >
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: accentSoftBg,
              borderColor: isDarkSurface
                ? `${accent}36`
                : `${colors.primary}28`,
            },
          ]}
        >
          <Ionicons
            name={
              isIkibina || isContribution
                ? "wallet-outline"
                : isAttendance
                  ? "people-outline"
                  : "checkbox-outline"
            }
            size={16}
            color={accent}
          />
        </View>
        <View style={styles.headerCopy}>
          <Text style={[styles.typeKicker, { color: accent }]} numberOfLines={1}>
            {modeLabel(list.mode)}
          </Text>
          <Text style={[styles.title, { color: fg }]} numberOfLines={2}>
            {list.title}
          </Text>
          <Text style={[styles.countLine, { color: muted }]} numberOfLines={1}>
            {headerSubtitle}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={muted} />
      </Pressable>

      {/* Ikibina Live Summary Box */}
      {isIkibina && dashboard ? (
        <Pressable
          onPress={() => onOpenSheet({ mode: "view" })}
          style={[
            styles.summaryBox,
            { backgroundColor: surfaceBg, borderColor: rowBorder },
          ]}
        >
          <View style={styles.totalsRow}>
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Collected</Text>
              <Text
                style={[styles.totalValue, { color: positiveColor }]}
                numberOfLines={1}
              >
                {formatListAmountOrZero(dashboard.totalConfirmedCollected, list.currency)}
              </Text>
            </View>
            <View style={[styles.totalDivider, { backgroundColor: rowBorder }]} />
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Target</Text>
              <Text style={[styles.totalValue, { color: fg }]} numberOfLines={1}>
                {formatListAmountOrZero(dashboard.totalExpected, list.currency)}
              </Text>
            </View>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: trackBg }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.max(dashboard.totalConfirmedCollected > 0 ? 5 : 0, list.progressPercent)}%`,
                  backgroundColor:
                    list.progressPercent >= 100
                      ? positiveBarColor
                      : fillColor,
                },
              ]}
            />
          </View>
          <View style={styles.ikibinaMetaRow}>
            <Text style={[styles.ikibinaMetaText, { color: muted }]} numberOfLines={1}>
              {dashboard.paidMembersCount}/{dashboard.totalMembersCount} paid
              {dashboard.payoutRecipientName
                ? ` · Turn: ${dashboard.payoutRecipientName}`
                : ""}
            </Text>
            {dashboard.awaitingVerificationCount > 0 ? (
              <View
                style={[
                  styles.verifyBadge,
                  {
                    backgroundColor: isDarkSurface
                      ? "rgba(245, 184, 46, 0.20)"
                      : "rgba(245, 158, 11, 0.16)",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.verifyBadgeText,
                    { color: warningColor },
                  ]}
                >
                  {dashboard.awaitingVerificationCount} to verify
                </Text>
              </View>
            ) : null}
          </View>
          {list.paymentDetails ? (
            <View
              style={[
                styles.payToStrip,
                {
                  borderTopColor: rowBorder,
                },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={[styles.payToTitle, { color: fg }]}
                  numberOfLines={1}
                >
                  {list.paymentDetails.provider} ·{" "}
                  {list.paymentDetails.accountNumber}
                </Text>
                <Text
                  style={[styles.payToSub, { color: muted }]}
                  numberOfLines={1}
                >
                  {list.paymentDetails.accountHolderName}
                </Text>
              </View>
              <Pressable
                onPress={() => void handleCopyPaymentNumber()}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Copy payment number"
                style={({ pressed }) => [
                  styles.payCopyBtn,
                  {
                    backgroundColor: insetBg,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: rowBorder,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={copiedPayment ? "checkmark" : "copy-outline"}
                  size={12}
                  color={copiedPayment ? positiveColor : accent}
                />
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      ) : null}

      {/* Legacy Contribution Live Totals */}
      {isContribution ? (
        <View
          style={[
            styles.summaryBox,
            { backgroundColor: surfaceBg, borderColor: rowBorder },
          ]}
        >
          <View style={styles.totalsRow}>
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Collected</Text>
              <Text
                style={[styles.totalValue, { color: positiveColor }]}
                numberOfLines={1}
              >
                {collectedText}
              </Text>
            </View>
            <View style={[styles.totalDivider, { backgroundColor: rowBorder }]} />
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Remaining</Text>
              <Text
                style={[
                  styles.totalValue,
                  {
                    color:
                      list.remainingBalance === 0 && list.totalCollected > 0
                        ? positiveColor
                        : fg,
                  },
                ]}
                numberOfLines={1}
              >
                {list.remainingBalance === 0 && list.totalCollected > 0
                  ? "Settled ✓"
                  : remainingText}
              </Text>
            </View>
          </View>
          {showProgressBar ? (
            <View style={[styles.progressTrack, { backgroundColor: trackBg }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(list.totalCollected > 0 ? 5 : 0, list.progressPercent)}%`,
                    backgroundColor:
                      list.progressPercent >= 100
                        ? positiveBarColor
                        : fillColor,
                  },
                ]}
              />
            </View>
          ) : null}
          {list.paymentDetails ? (
            <View
              style={[
                styles.payToStrip,
                {
                  borderTopColor: rowBorder,
                },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={[styles.payToTitle, { color: fg }]}
                  numberOfLines={1}
                >
                  {list.paymentDetails.provider} ·{" "}
                  {list.paymentDetails.accountNumber}
                </Text>
                <Text
                  style={[styles.payToSub, { color: muted }]}
                  numberOfLines={1}
                >
                  {list.paymentDetails.accountHolderName}
                  {list.paymentDetails.branch
                    ? ` · ${list.paymentDetails.branch}`
                    : ""}
                </Text>
              </View>
              <Pressable
                onPress={() => void handleCopyPaymentNumber()}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Copy payment number"
                style={({ pressed }) => [
                  styles.payCopyBtn,
                  {
                    backgroundColor: insetBg,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: rowBorder,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={copiedPayment ? "checkmark" : "copy-outline"}
                  size={12}
                  color={copiedPayment ? positiveColor : accent}
                />
              </Pressable>
              <Pressable
                onPress={() => onOpenSheet({ mode: "pay" })}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Pay now"
                style={({ pressed }) => [
                  styles.payCopyBtn,
                  {
                    backgroundColor: ctaBg,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Ionicons name="wallet-outline" size={12} color={ctaInk} />
                <Text style={[styles.payCopyText, { color: ctaInk }]}>Pay</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Attendance Live KPI Box */}
      {isAttendance ? (
        <Pressable
          onPress={() => onOpenSheet({ mode: "view" })}
          style={[
            styles.summaryBox,
            { backgroundColor: surfaceBg, borderColor: rowBorder },
          ]}
        >
          <View style={styles.totalsRow}>
            <View style={styles.totalCol}>
              <Text
                style={[styles.totalLabel, { color: muted }]}
                numberOfLines={1}
              >
                {paidLabel}
              </Text>
              <Text
                style={[styles.totalValue, { color: positiveColor }]}
                numberOfLines={1}
              >
                {list.paidCount} ({presentPct}%)
              </Text>
            </View>
            <View style={[styles.totalDivider, { backgroundColor: rowBorder }]} />
            <View style={styles.totalCol}>
              <Text
                style={[styles.totalLabel, { color: muted }]}
                numberOfLines={1}
              >
                {declinedLabel}
              </Text>
              <Text
                style={[styles.totalValue, { color: negativeColor }]}
                numberOfLines={1}
              >
                {list.declinedCount} ({absentPct}%)
              </Text>
            </View>
          </View>
          {totalAttendance > 0 ? (
            <View
              style={[
                styles.progressTrack,
                styles.segmentedTrack,
                { backgroundColor: trackBg },
              ]}
            >
              {presentPct > 0 ? (
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${presentPct}%`,
                      backgroundColor: positiveBarColor,
                      borderRadius: 0,
                    },
                  ]}
                />
              ) : null}
              {absentPct > 0 ? (
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${absentPct}%`,
                      backgroundColor: negativeBarColor,
                      borderRadius: 0,
                    },
                  ]}
                />
              ) : null}
            </View>
          ) : null}
        </Pressable>
      ) : null}

      {/* Ikibina Member Period Rows */}
      {isIkibina ? (
        previewIkibinaRecords.length > 0 ? (
          <View
            style={[
              styles.rowsWrap,
              {
                borderColor: rowBorder,
                backgroundColor: isDarkSurface
                  ? "rgba(255, 255, 255, 0.025)"
                  : "rgba(255, 255, 255, 0.65)",
              },
            ]}
          >
            {previewIkibinaRecords.map((rec, idx) => {
              const isMe = Boolean(
                (currentUserId && rec.userId === currentUserId) ||
                  (myEntry && rec.entryId === myEntry.id),
              );
              const avatarUri =
                (isMe ? currentUserAvatarUrl : undefined) ||
                resolveAvatar?.(rec.userId) ||
                rec.avatarUrl;
              const palette = ikibinaPillPalette(rec.status, isDarkSurface);
              return (
                <Pressable
                  key={rec.entryId}
                  onPress={() => onOpenSheet({ mode: isMe ? "pay" : "view" })}
                  style={[
                    styles.entryRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: rowBorder,
                    },
                  ]}
                >
                  <View style={styles.entryMainPress}>
                    <ListAvatar
                      uri={avatarUri}
                      name={rec.memberName}
                      size={28}
                      fallbackBg={accentSoftBg}
                      initialColor={accent}
                    />
                    <View style={styles.entryCopy}>
                      <View style={styles.nameRow}>
                        <Text
                          style={[styles.entryName, { color: fg }]}
                          numberOfLines={1}
                        >
                          {rec.memberName}
                        </Text>
                        {isMe ? (
                          <Text style={[styles.youBadge, { color: accent }]}>
                            You
                          </Text>
                        ) : null}
                      </View>
                      <Text
                        style={[styles.entryAmount, { color: muted }]}
                        numberOfLines={1}
                      >
                        {rec.shares} {rec.shares === 1 ? "share" : "shares"} ·{" "}
                        {rec.verifiedPaidAmount > 0 && rec.outstandingBalance > 0
                          ? `${formatListAmountOrZero(rec.verifiedPaidAmount, list.currency)} / ${formatListAmountOrZero(rec.expectedAmount, list.currency)}`
                          : formatListAmountOrZero(rec.expectedAmount, list.currency)}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: palette.bg }]}>
                    <Ionicons name={palette.icon} size={12} color={palette.color} />
                    <Text style={[styles.statusPillText, { color: palette.color }]}>
                      {ikibinaStatusLabel(rec.status)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={[styles.emptyBox, { borderColor: rowBorder }]}>
            <Text style={[styles.emptyText, { color: muted }]}>
              No members yet — tap Details to get started.
            </Text>
          </View>
        )
      ) : previewEntries.length > 0 ? (
        /* Attendance / Contribution / Checklist Rows */
        <View
          style={[
            styles.rowsWrap,
            {
              borderColor: rowBorder,
              backgroundColor: isDarkSurface
                ? "rgba(255, 255, 255, 0.025)"
                : "rgba(255, 255, 255, 0.65)",
            },
          ]}
        >
          {previewEntries.map((entry, idx) => {
            const isPaid = entry.status === "paid";
            const isDeclined = entry.status === "declined";
            const isMe = Boolean(
              (currentUserId && entry.userId === currentUserId) ||
                (myEntry && entry.id === myEntry.id),
            );
            const canEditThis = perms.canEditEntry(entry) || isMe;
            const avatarUri =
              (isMe ? currentUserAvatarUrl : undefined) ||
              resolveAvatar?.(entry.userId) ||
              entry.avatarUrl;
            const statusLabel = statusLabelForMode(
              list.mode,
              entry.status,
              list.attendanceLabels,
            );
            const pillBg = isPaid
              ? isDarkSurface
                ? "rgba(34, 197, 94, 0.18)"
                : "rgba(22, 163, 74, 0.12)"
              : isDeclined
                ? isDarkSurface
                  ? "rgba(248, 113, 113, 0.18)"
                  : "rgba(220, 38, 38, 0.12)"
                : isDarkSurface
                  ? "rgba(245, 184, 46, 0.18)"
                  : "rgba(245, 158, 11, 0.14)";
            const pillColor = isPaid
              ? positiveColor
              : isDeclined
                ? negativeColor
                : warningColor;
            const amountText =
              isContribution && entry.amount && entry.amount > 0
                ? formatListAmount(entry.amount, list.currency)
                : "";

            return (
              <View
                key={entry.id}
                style={[
                  styles.entryRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: rowBorder,
                  },
                ]}
              >
                <Pressable
                  onPress={() =>
                    isAttendance
                      ? isMe
                        ? onQuickToggleStatus(entry)
                        : onOpenSheet({ mode: "view" })
                      : isMe
                        ? openInlineEditor()
                        : perms.canManageParticipants
                          ? onOpenSheet({ mode: "edit", entry })
                          : onOpenSheet({ mode: "view" })
                  }
                  style={styles.entryMainPress}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${entry.name}`}
                >
                  <ListAvatar
                    uri={avatarUri}
                    name={entry.name}
                    size={28}
                    fallbackBg={accentSoftBg}
                    initialColor={accent}
                  />

                  <View style={styles.entryCopy}>
                    <View style={styles.nameRow}>
                      <Text
                        style={[styles.entryName, { color: fg }]}
                        numberOfLines={1}
                      >
                        {entry.name}
                      </Text>
                      {isMe ? (
                        <Text style={[styles.youBadge, { color: accent }]}>
                          You
                        </Text>
                      ) : null}
                    </View>
                    {amountText ? (
                      <Text
                        style={[styles.entryAmount, { color: muted }]}
                        numberOfLines={1}
                      >
                        {amountText}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>

                <Pressable
                  disabled={busy || savingInline || !canEditThis}
                  onPress={() => {
                    if (!canEditThis) return;
                    if (Platform.OS !== "web") {
                      void Haptics.selectionAsync().catch(() => {});
                    }
                    onQuickToggleStatus(entry);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Mark ${entry.name} as ${statusLabelForMode(list.mode, nextToggleStatus(entry.status, list.mode), list.attendanceLabels)}`}
                  style={({ pressed }) => [
                    styles.statusPill,
                    {
                      backgroundColor: pillBg,
                      opacity: busy || savingInline ? 0.55 : pressed && canEditThis ? 0.72 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      isPaid
                        ? "checkmark-circle"
                        : isDeclined
                          ? "close-circle"
                          : "time-outline"
                    }
                    size={12}
                    color={pillColor}
                  />
                  <Text style={[styles.statusPillText, { color: pillColor }]}>
                    {statusLabel}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={[styles.emptyBox, { borderColor: rowBorder }]}>
          <Text style={[styles.emptyText, { color: muted }]}>
            No one joined yet — tap below to add yourself.
          </Text>
        </View>
      )}

      {/* Inline Self-Join / Status Editor (for Attendance & Legacy Contribution) */}
      {!isIkibina && inlineEditing ? (
        <View
          style={[
            styles.inlineForm,
            {
              backgroundColor: surfaceBg,
              borderColor: rowBorder,
            },
          ]}
        >
          <View style={styles.inlineHeader}>
            <View style={styles.inlineIdentity}>
              <ListAvatar
                uri={currentUserAvatarUrl}
                name={currentUserName || "You"}
                size={22}
                fallbackBg={accentSoftBg}
                initialColor={accent}
              />
              <Text style={[styles.inlineName, { color: fg }]} numberOfLines={1}>
                {isAttendance
                  ? myEntry
                    ? "Update your attendance"
                    : "Mark your attendance"
                  : myEntry
                    ? "Update your contribution"
                    : currentUserName || "Add yourself"}
              </Text>
            </View>
            <Pressable
              onPress={() => setInlineEditing(false)}
              hitSlop={8}
              accessibilityLabel="Cancel"
            >
              <Ionicons name="close" size={17} color={muted} />
            </Pressable>
          </View>

          {isContribution ? (
            <>
              {list.paymentDetails ? (
                <View
                  style={[
                    styles.inlinePayToBox,
                    {
                      borderColor: rowBorder,
                      backgroundColor: insetBg,
                    },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={[styles.payToTitle, { color: fg }]}
                      numberOfLines={1}
                    >
                      Send to {list.paymentDetails.provider} ·{" "}
                      {list.paymentDetails.accountNumber}
                    </Text>
                    <Text
                      style={[styles.payToSub, { color: muted }]}
                      numberOfLines={1}
                    >
                      {list.paymentDetails.accountHolderName}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void handleCopyPaymentNumber()}
                    hitSlop={6}
                    style={[
                      styles.payCopyBtn,
                      {
                        backgroundColor: surfaceBg,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: rowBorder,
                      },
                    ]}
                  >
                    <Ionicons
                      name={copiedPayment ? "checkmark" : "copy-outline"}
                      size={12}
                      color={copiedPayment ? positiveColor : accent}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => onOpenSheet({ mode: "pay" })}
                    hitSlop={6}
                    style={[
                      styles.payCopyBtn,
                      { backgroundColor: ctaBg },
                    ]}
                  >
                    <Ionicons name="wallet-outline" size={12} color={ctaInk} />
                    <Text style={[styles.payCopyText, { color: ctaInk }]}>
                      Pay
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              <TextInput
                autoFocus
                value={amountDraft}
                onChangeText={(t) => setAmountDraft(t.replace(/[^\d]/g, ""))}
                placeholder={`Contribution (${list.currency})`}
                placeholderTextColor={muted}
                keyboardType="number-pad"
                maxLength={12}
                style={[
                  styles.inlineInput,
                  {
                    color: fg,
                    borderColor: rowBorder,
                    backgroundColor: insetBg,
                  },
                ]}
              />
              <View style={styles.presetRow}>
                {presets.map((val) => {
                  const selected = Number(amountDraft) === val;
                  return (
                    <Pressable
                      key={val}
                      onPress={() => setAmountDraft(String(val))}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: selected ? accentSoftBg : insetBg,
                          borderColor: selected ? accent : rowBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          { color: selected ? accent : fg },
                        ]}
                      >
                        {formatListAmount(val, list.currency)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={styles.inlineStatusRow}>
            {(
              isAttendance
                ? [
                    { id: "paid" as const, label: paidLabel, icon: "checkmark-circle" as const },
                    { id: "declined" as const, label: declinedLabel, icon: "close-circle" as const },
                  ]
                : [
                    { id: "paid" as const, label: paidLabel, icon: "checkmark-circle" as const },
                    { id: "pending" as const, label: pendingLabel, icon: "time-outline" as const },
                  ]
            ).map((opt) => {
              const active = statusDraft === opt.id;
              const optColor =
                opt.id === "paid"
                  ? positiveColor
                  : opt.id === "declined"
                    ? negativeColor
                    : warningColor;
              const optBg =
                opt.id === "paid"
                  ? isDarkSurface
                    ? "rgba(34, 197, 94, 0.20)"
                    : "rgba(22, 163, 74, 0.14)"
                  : opt.id === "declined"
                    ? isDarkSurface
                      ? "rgba(248, 113, 113, 0.20)"
                      : "rgba(220, 38, 38, 0.14)"
                    : isDarkSurface
                      ? "rgba(245, 184, 46, 0.20)"
                      : "rgba(245, 158, 11, 0.14)";
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setStatusDraft(opt.id)}
                  style={[
                    styles.inlineStatusOption,
                    {
                      backgroundColor: active ? optBg : "transparent",
                      borderColor: active ? optColor : rowBorder,
                    },
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={13}
                    color={active ? optColor : muted}
                  />
                  <Text
                    style={[
                      styles.inlineStatusOptionText,
                      { color: active ? optColor : muted },
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            disabled={savingInline || busy}
            onPress={() => void handleSaveInline()}
            accessibilityRole="button"
            accessibilityLabel="Save"
            style={({ pressed }) => [
              styles.inlineSaveBtn,
              {
                backgroundColor: ctaBg,
                opacity: savingInline || busy ? 0.55 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {savingInline ? (
              <ActivityIndicator size="small" color={ctaInk} />
            ) : (
              <>
                <Ionicons name="checkmark" size={16} color={ctaInk} />
                <Text style={[styles.inlineSaveText, { color: ctaInk }]}>
                  {myEntry ? "Save changes" : "Join list"}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      ) : isAttendance ? (
        hiddenCount > 0 ? (
          <View style={styles.actionsRow}>
            <Pressable
              disabled={busy}
              onPress={() => onOpenSheet({ mode: "view" })}
              accessibilityRole="button"
              accessibilityLabel={`View all ${list.entries.length} members`}
              style={({ pressed }) => [
                styles.secondaryBtn,
                {
                  flex: 1,
                  backgroundColor: surfaceBg,
                  borderColor: rowBorder,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text style={[styles.secondaryBtnText, { color: fg }]}>
                +{hiddenCount} more members
              </Text>
            </Pressable>
          </View>
        ) : null
      ) : (
        /* Compact Footer Actions */
        <View style={styles.actionsRow}>
          {isIkibina ? (
            <>
              <Pressable
                disabled={busy}
                onPress={() =>
                  onOpenSheet({
                    mode:
                      perms.canVerifyPayments &&
                      (dashboard?.awaitingVerificationCount ?? 0) > 0
                        ? "verify"
                        : myEntry
                          ? "pay"
                          : "add",
                  })
                }
                accessibilityRole="button"
                accessibilityLabel="Open Group Savings"
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: ctaBg,
                    opacity: busy ? 0.6 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={
                    perms.canVerifyPayments &&
                    (dashboard?.awaitingVerificationCount ?? 0) > 0
                      ? "shield-checkmark-outline"
                      : myEntry
                        ? "wallet-outline"
                        : "person-add-outline"
                  }
                  size={15}
                  color={ctaInk}
                />
                <Text style={[styles.primaryBtnText, { color: ctaInk }]}>
                  {perms.canVerifyPayments &&
                  (dashboard?.awaitingVerificationCount ?? 0) > 0
                    ? `Review (${dashboard?.awaitingVerificationCount})`
                    : myEntry
                      ? "Pay now"
                      : "Join list"}
                </Text>
              </Pressable>
              <Pressable
                disabled={busy}
                onPress={() => onOpenSheet({ mode: "view" })}
                accessibilityRole="button"
                accessibilityLabel="View details"
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    backgroundColor: surfaceBg,
                    borderColor: rowBorder,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: fg }]}>
                  {hiddenCount > 0 ? `+${hiddenCount}` : "Details"}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                disabled={busy}
                onPress={openInlineEditor}
                accessibilityRole="button"
                accessibilityLabel={
                  myEntry ? "Update mine" : "Add me to the list"
                }
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: ctaBg,
                    opacity: busy ? 0.6 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={myEntry ? "create-outline" : "person-add-outline"}
                  size={15}
                  color={ctaInk}
                />
                <Text style={[styles.primaryBtnText, { color: ctaInk }]}>
                  {myEntry ? "Update mine" : "Add me"}
                </Text>
              </Pressable>

              {list.entries.length > 0 ? (
                <Pressable
                  disabled={busy}
                  onPress={() => onOpenSheet({ mode: "view" })}
                  accessibilityRole="button"
                  accessibilityLabel={`View all ${list.entries.length} participants`}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    {
                      backgroundColor: surfaceBg,
                      borderColor: rowBorder,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: fg }]}>
                    {hiddenCount > 0
                      ? `+${hiddenCount} more`
                      : `All (${list.entries.length})`}
                  </Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 280,
    maxWidth: "100%",
    gap: 10,
    paddingTop: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1.5,
  },
  typeKicker: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 15,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  countLine: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  summaryBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 9.5,
    gap: 8,
  },
  totalsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  totalCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  totalDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
    marginHorizontal: 10,
  },
  totalLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  totalValue: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  segmentedTrack: {
    flexDirection: "row",
  },
  attendanceQuickBtn: {
    flex: 1,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 8,
  },
  attendanceQuickText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  ikibinaMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  ikibinaMetaText: {
    flex: 1,
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  verifyBadge: {
    paddingHorizontal: 7.5,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  verifyBadgeText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  rowsWrap: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  entryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 9,
    paddingVertical: 7.5,
    gap: 8,
  },
  entryMainPress: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8.5,
  },
  avatarInitial: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  entryCopy: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  entryName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  youBadge: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  entryAmount: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    paddingHorizontal: 8.5,
    paddingVertical: 4.5,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  emptyBox: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: "dashed",
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
  inlineForm: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 11,
    gap: 9,
  },
  inlineHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  inlineIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  inlineName: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    flex: 1,
  },
  inlineInput: {
    height: 40,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  presetRow: {
    flexDirection: "row",
    gap: 6,
  },
  presetChip: {
    flex: 1,
    height: 30,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  presetChipText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  inlineStatusRow: {
    flexDirection: "row",
    gap: 6,
  },
  inlineStatusOption: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
  },
  inlineStatusOptionText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  inlineSaveBtn: {
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  inlineSaveText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  primaryBtn: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  secondaryBtn: {
    height: 38,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  payToStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingTop: 8,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlinePayToBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  payToTitle: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  payToSub: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  payCopyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 9,
    height: 26,
    borderRadius: 999,
  },
  payCopyText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
});
