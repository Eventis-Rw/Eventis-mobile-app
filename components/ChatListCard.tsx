import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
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
import {
  createListEntryId,
  formatEventCountdown,
  formatListAmount,
  formatListAmountOrZero,
  getChatListPermissions,
  ikibinaFrequencyLabel,
  ikibinaStatusLabel,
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

function ikibinaPillPalette(status: IkibinaPaymentStatus, onPrimary: boolean) {
  switch (status) {
    case "paid":
      return {
        bg: onPrimary ? "rgba(134, 239, 172, 0.24)" : "rgba(22, 163, 74, 0.14)",
        color: onPrimary ? "#BBF7D0" : "#15803D",
        icon: "checkmark-circle" as const,
      };
    case "submitted":
    case "verification":
      return {
        bg: onPrimary ? "rgba(253, 224, 71, 0.24)" : "rgba(245, 158, 11, 0.18)",
        color: onPrimary ? "#FEF08A" : "#B45309",
        icon: "hourglass-outline" as const,
      };
    case "rejected":
      return {
        bg: onPrimary ? "rgba(252, 165, 165, 0.26)" : "rgba(220, 38, 38, 0.14)",
        color: onPrimary ? "#FECACA" : "#DC2626",
        icon: "close-circle-outline" as const,
      };
    default:
      return {
        bg: onPrimary ? "rgba(252, 165, 165, 0.22)" : "rgba(239, 68, 68, 0.12)",
        color: onPrimary ? "#FECACA" : "#DC2626",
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
  busy = false,
  onQuickToggleStatus,
  onInlineSave,
  onOpenSheet,
}: ChatListCardProps) {
  const colors = useChatColors();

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

  const fg = onPrimary ? "#FFFFFF" : colors.foreground;
  const muted = onPrimary ? "rgba(255,255,255,0.78)" : colors.mutedForeground;
  const surfaceBg = onPrimary ? "rgba(0,0,0,0.16)" : colors.secondary;
  const rowBorder = onPrimary ? "rgba(255,255,255,0.14)" : colors.border;
  const accent = onPrimary ? "#FFFFFF" : colors.primary;
  const trackBg = onPrimary ? "rgba(255,255,255,0.2)" : colors.border;
  const fillColor = onPrimary ? "#FFFFFF" : colors.primary;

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
        style={styles.header}
        accessibilityRole="button"
        accessibilityLabel={`Open ${list.title}`}
      >
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: onPrimary
                ? "rgba(255,255,255,0.18)"
                : `${colors.primary}18`,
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
          <Text style={[styles.title, { color: fg }]} numberOfLines={2}>
            {list.title}
          </Text>
          <Text style={[styles.countLine, { color: muted }]} numberOfLines={1}>
            {headerSubtitle}
          </Text>
        </View>
      </Pressable>

      {/* Ikibina Live Summary Box */}
      {isIkibina && dashboard ? (
        <Pressable
          onPress={() => onOpenSheet({ mode: "view" })}
          style={[styles.summaryBox, { backgroundColor: surfaceBg }]}
        >
          <View style={styles.totalsRow}>
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Collected</Text>
              <Text style={[styles.totalValue, { color: fg }]} numberOfLines={1}>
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
                      ? onPrimary
                        ? "#86EFAC"
                        : "#16A34A"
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
                    backgroundColor: onPrimary
                      ? "rgba(255,255,255,0.22)"
                      : "rgba(37, 99, 235, 0.14)",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.verifyBadgeText,
                    { color: onPrimary ? "#FFFFFF" : "#1D4ED8" },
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
                  Pay to: {list.paymentDetails.provider} ·{" "}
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
                    backgroundColor: onPrimary
                      ? "rgba(255,255,255,0.18)"
                      : colors.card,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={copiedPayment ? "checkmark" : "copy-outline"}
                  size={12}
                  color={accent}
                />
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      ) : null}

      {/* Legacy Contribution Live Totals */}
      {isContribution ? (
        <View style={[styles.summaryBox, { backgroundColor: surfaceBg }]}>
          <View style={styles.totalsRow}>
            <View style={styles.totalCol}>
              <Text style={[styles.totalLabel, { color: muted }]}>Collected</Text>
              <Text style={[styles.totalValue, { color: fg }]} numberOfLines={1}>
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
                        ? onPrimary
                          ? "#BBF7D0"
                          : "#15803D"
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
                        ? onPrimary
                          ? "#86EFAC"
                          : "#16A34A"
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
                  Pay to: {list.paymentDetails.provider} ·{" "}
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
                    backgroundColor: onPrimary
                      ? "rgba(255,255,255,0.18)"
                      : colors.card,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={copiedPayment ? "checkmark" : "copy-outline"}
                  size={12}
                  color={accent}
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
                    backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="wallet-outline"
                  size={12}
                  color={onPrimary ? colors.primary : "#FFFFFF"}
                />
                <Text
                  style={[
                    styles.payCopyText,
                    { color: onPrimary ? colors.primary : "#FFFFFF" },
                  ]}
                >
                  Pay
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Attendance Live KPI Box */}
      {isAttendance ? (
        <Pressable
          onPress={() => onOpenSheet({ mode: "view" })}
          style={[styles.summaryBox, { backgroundColor: surfaceBg }]}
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
                style={[
                  styles.totalValue,
                  { color: onPrimary ? "#BBF7D0" : "#15803D" },
                ]}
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
                style={[
                  styles.totalValue,
                  { color: onPrimary ? "#FECACA" : "#DC2626" },
                ]}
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
                      backgroundColor: onPrimary ? "#86EFAC" : "#16A34A",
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
                      backgroundColor: onPrimary ? "#FCA5A5" : "#DC2626",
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
          <View style={[styles.rowsWrap, { borderColor: rowBorder }]}>
            {previewIkibinaRecords.map((rec, idx) => {
              const isMe = Boolean(
                (currentUserId && rec.userId === currentUserId) ||
                  (myEntry && rec.entryId === myEntry.id),
              );
              const avatarUri =
                (isMe ? currentUserAvatarUrl : undefined) ||
                resolveAvatar?.(rec.userId) ||
                rec.avatarUrl;
              const palette = ikibinaPillPalette(rec.status, onPrimary);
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
                    {avatarUri ? (
                      <Image source={{ uri: avatarUri }} style={styles.avatar} />
                    ) : (
                      <View
                        style={[
                          styles.avatarFallback,
                          {
                            backgroundColor: onPrimary
                              ? "rgba(255,255,255,0.22)"
                              : `${colors.primary}20`,
                          },
                        ]}
                      >
                        <Text style={[styles.avatarInitial, { color: accent }]}>
                          {initialsOf(rec.memberName)}
                        </Text>
                      </View>
                    )}
                    <View style={styles.entryCopy}>
                      <View style={styles.nameRow}>
                        <Text
                          style={[styles.entryName, { color: fg }]}
                          numberOfLines={1}
                        >
                          {rec.memberName}
                        </Text>
                        {isMe ? (
                          <Text style={[styles.youBadge, { color: muted }]}>
                            (You)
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
              No members yet — tap Open to get started.
            </Text>
          </View>
        )
      ) : previewEntries.length > 0 ? (
        /* Attendance / Contribution / Checklist Rows */
        <View style={[styles.rowsWrap, { borderColor: rowBorder }]}>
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
              ? onPrimary
                ? "rgba(134, 239, 172, 0.24)"
                : "rgba(22, 163, 74, 0.14)"
              : isDeclined
                ? onPrimary
                  ? "rgba(252, 165, 165, 0.26)"
                  : "rgba(220, 38, 38, 0.14)"
                : onPrimary
                  ? "rgba(253, 224, 71, 0.22)"
                  : "rgba(245, 158, 11, 0.14)";
            const pillColor = isPaid
              ? onPrimary
                ? "#BBF7D0"
                : "#15803D"
              : isDeclined
                ? onPrimary
                  ? "#FECACA"
                  : "#DC2626"
                : onPrimary
                  ? "#FEF08A"
                  : "#B45309";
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
                  {avatarUri ? (
                    <Image source={{ uri: avatarUri }} style={styles.avatar} />
                  ) : (
                    <View
                      style={[
                        styles.avatarFallback,
                        {
                          backgroundColor: onPrimary
                            ? "rgba(255,255,255,0.22)"
                            : `${colors.primary}20`,
                        },
                      ]}
                    >
                      <Text style={[styles.avatarInitial, { color: accent }]}>
                        {initialsOf(entry.name)}
                      </Text>
                    </View>
                  )}

                  <View style={styles.entryCopy}>
                    <View style={styles.nameRow}>
                      <Text
                        style={[styles.entryName, { color: fg }]}
                        numberOfLines={1}
                      >
                        {entry.name}
                      </Text>
                      {isMe ? (
                        <Text style={[styles.youBadge, { color: muted }]}>
                          (You)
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
              {currentUserAvatarUrl ? (
                <Image
                  source={{ uri: currentUserAvatarUrl }}
                  style={styles.inlineAvatar}
                />
              ) : (
                <View
                  style={[
                    styles.inlineAvatarFallback,
                    {
                      backgroundColor: onPrimary
                        ? "rgba(255,255,255,0.24)"
                        : `${colors.primary}22`,
                    },
                  ]}
                >
                  <Text style={[styles.avatarInitial, { color: accent }]}>
                    {initialsOf(currentUserName || "You")}
                  </Text>
                </View>
              )}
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
                      backgroundColor: onPrimary
                        ? "rgba(255,255,255,0.1)"
                        : colors.card,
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
                        backgroundColor: onPrimary
                          ? "rgba(255,255,255,0.18)"
                          : colors.secondary,
                      },
                    ]}
                  >
                    <Ionicons
                      name={copiedPayment ? "checkmark" : "copy-outline"}
                      size={12}
                      color={accent}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => onOpenSheet({ mode: "pay" })}
                    hitSlop={6}
                    style={[
                      styles.payCopyBtn,
                      {
                        backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
                      },
                    ]}
                  >
                    <Ionicons
                      name="wallet-outline"
                      size={12}
                      color={onPrimary ? colors.primary : "#FFFFFF"}
                    />
                    <Text
                      style={[
                        styles.payCopyText,
                        { color: onPrimary ? colors.primary : "#FFFFFF" },
                      ]}
                    >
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
                    backgroundColor: onPrimary
                      ? "rgba(255,255,255,0.12)"
                      : colors.card,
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
                          backgroundColor: selected
                            ? onPrimary
                              ? "#FFFFFF"
                              : `${colors.primary}22`
                            : onPrimary
                              ? "rgba(255,255,255,0.12)"
                              : colors.card,
                          borderColor: selected ? accent : rowBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          { color: selected ? colors.primary : fg },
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
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setStatusDraft(opt.id)}
                  style={[
                    styles.inlineStatusOption,
                    {
                      backgroundColor: active
                        ? opt.id === "paid"
                          ? onPrimary
                            ? "rgba(134, 239, 172, 0.28)"
                            : "rgba(22, 163, 74, 0.18)"
                          : opt.id === "declined"
                            ? onPrimary
                              ? "rgba(252, 165, 165, 0.28)"
                              : "rgba(220, 38, 38, 0.18)"
                            : onPrimary
                              ? "rgba(253, 224, 71, 0.25)"
                              : "rgba(245, 158, 11, 0.18)"
                        : "transparent",
                      borderColor: active ? fg : rowBorder,
                    },
                  ]}
                >
                  <Ionicons name={opt.icon} size={13} color={active ? fg : muted} />
                  <Text
                    style={[
                      styles.inlineStatusOptionText,
                      { color: active ? fg : muted },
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
                backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
                opacity: savingInline || busy ? 0.55 : pressed ? 0.85 : 1,
              },
            ]}
          >
            {savingInline ? (
              <ActivityIndicator
                size="small"
                color={onPrimary ? colors.primary : "#FFFFFF"}
              />
            ) : (
              <>
                <Ionicons
                  name="checkmark"
                  size={16}
                  color={onPrimary ? colors.primary : "#FFFFFF"}
                />
                <Text
                  style={[
                    styles.inlineSaveText,
                    { color: onPrimary ? colors.primary : "#FFFFFF" },
                  ]}
                >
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
                    backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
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
                  color={onPrimary ? colors.primary : "#FFFFFF"}
                />
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: onPrimary ? colors.primary : "#FFFFFF" },
                  ]}
                >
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
                    backgroundColor: onPrimary ? "#FFFFFF" : colors.primary,
                    opacity: busy ? 0.6 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={myEntry ? "create-outline" : "person-add-outline"}
                  size={15}
                  color={onPrimary ? colors.primary : "#FFFFFF"}
                />
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: onPrimary ? colors.primary : "#FFFFFF" },
                  ]}
                >
                  {myEntry ? "Update mine" : "Add me to the list"}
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
    width: 274,
    maxWidth: "100%",
    gap: 8,
    paddingTop: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontSize: 15,
    lineHeight: 19,
    fontFamily: "Inter_700Bold",
  },
  countLine: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  summaryBox: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 7,
  },
  totalsRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  totalCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  totalDivider: {
    width: StyleSheet.hairlineWidth,
    height: 26,
    marginHorizontal: 10,
  },
  totalLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  totalValue: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  progressTrack: {
    height: 4.5,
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
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  verifyBadgeText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  rowsWrap: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  entryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 6.5,
    gap: 8,
  },
  entryMainPress: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  avatarFallback: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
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
    gap: 4,
  },
  entryName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  youBadge: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  entryAmount: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginTop: 0.5,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  emptyBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: "dashed",
    paddingVertical: 11,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  inlineForm: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    gap: 8,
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
  inlineAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  inlineAvatarFallback: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineName: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    flex: 1,
  },
  inlineInput: {
    height: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  inlineShareBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  inlineShareTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  inlineShareSub: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  inlineStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  inlineStepBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineStepVal: {
    minWidth: 18,
    textAlign: "center",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  presetRow: {
    flexDirection: "row",
    gap: 6,
  },
  presetChip: {
    flex: 1,
    height: 28,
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
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 4,
  },
  inlineStatusOptionText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  inlineSaveBtn: {
    height: 36,
    borderRadius: 18,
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
    height: 36,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  secondaryBtn: {
    height: 36,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  payToStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 7,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlinePayToBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 10,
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
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 999,
  },
  payCopyText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
});
