import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  BlurredSheetModal,
  BlurredSheetSurface,
  useAppBlurTarget,
} from "@/components/BlurredSheet";
import { ChatListPayBox } from "@/components/ChatListPayBox";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import type { ChatGroupMember } from "@/services/chatService";
import {
  createListEntryId,
  formatChatListSummaryText,
  formatEventCountdown,
  formatListAmount,
  formatListAmountOrZero,
  formatPaymentDetailsCopyText,
  formatShortIsoDate,
  getChatListPermissions,
  ikibinaFrequencyLabel,
  ikibinaStatusLabel,
  modeLabel,
  nextToggleStatus,
  paymentMethodLabel,
  statusLabelForMode,
  type ChatListEntry,
  type ChatListEntryStatus,
  type GroupRoleHint,
  type IkibinaMemberPeriodRecord,
  type IkibinaPaymentStatus,
  type ResolvedChatList,
  type ReviewIkibinaPaymentInput,
  type SubmitIkibinaPaymentInput,
} from "@/utils/chatLists";

const RWF_PRESETS = [5000, 10000, 20000, 50000];
const SMALL_CURRENCY_PRESETS = [10, 25, 50, 100];

function statusBadgeColors(status: IkibinaPaymentStatus, isDark: boolean) {
  switch (status) {
    case "paid":
      return {
        bg: isDark ? "rgba(34, 197, 94, 0.18)" : "rgba(22, 163, 74, 0.14)",
        color: isDark ? "#4ADE80" : "#15803D",
        icon: "checkmark-circle" as const,
      };
    case "submitted":
    case "verification":
      return {
        bg: isDark ? "rgba(245, 184, 46, 0.20)" : "rgba(245, 158, 11, 0.18)",
        color: isDark ? "#FCD34D" : "#B45309",
        icon: "hourglass-outline" as const,
      };
    case "rejected":
      return {
        bg: isDark ? "rgba(248, 113, 113, 0.18)" : "rgba(220, 38, 38, 0.14)",
        color: isDark ? "#FCA5A5" : "#DC2626",
        icon: "close-circle-outline" as const,
      };
    default:
      return {
        bg: isDark ? "rgba(248, 113, 113, 0.14)" : "rgba(239, 68, 68, 0.12)",
        color: isDark ? "#FCA5A5" : "#DC2626",
        icon: "ellipse-outline" as const,
      };
  }
}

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

function SheetAvatar({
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
          { color: initialColor, fontSize: size <= 30 ? 11 : 12 },
        ]}
      >
        {initialsOf(name)}
      </Text>
    </View>
  );
}

export interface ChatListSheetModalProps {
  visible: boolean;
  list: ResolvedChatList | null;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  groupRole?: GroupRoleHint;
  groupMembers?: ChatGroupMember[];
  resolveAvatar?: (userId?: string) => string | undefined;
  initialMode?: "view" | "add" | "edit" | "pay" | "verify";
  initialEntry?: ChatListEntry | null;
  busy?: boolean;
  onClose: () => void;
  onOpenSettings?: (
    list: ResolvedChatList,
    focusSection?: "general" | "payment",
  ) => void;
  onUpsertEntry: (payload: {
    entryId: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
    shares?: number;
    status: ChatListEntryStatus;
    note?: string;
    userId?: string;
  }) => Promise<void>;
  onToggleStatus: (
    entry: ChatListEntry,
    nextStatus: ChatListEntryStatus,
  ) => Promise<void>;
  onRemoveEntry: (entry: ChatListEntry) => Promise<void>;
  onSubmitPayment?: (input: SubmitIkibinaPaymentInput) => Promise<void>;
  onReviewPayment?: (input: ReviewIkibinaPaymentInput) => Promise<void>;
  onOpenNextPeriod?: () => Promise<void>;
  onSetTreasurer?: (userId: string, isTreasurer: boolean) => Promise<void>;
}

export function ChatListSheetModal({
  visible,
  list,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  groupRole,
  groupMembers = [],
  resolveAvatar,
  initialMode = "view",
  initialEntry = null,
  busy = false,
  onClose,
  onOpenSettings,
  onUpsertEntry,
  onToggleStatus,
  onRemoveEntry,
  onSubmitPayment,
  onReviewPayment,
  onOpenNextPeriod,
  onSetTreasurer,
}: ChatListSheetModalProps) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const blurTarget = useAppBlurTarget();
  const isDark = colors.isDark;
  const positiveInk = isDark ? "#4ADE80" : "#15803D";
  const positiveBar = isDark ? "#4ADE80" : "#16A34A";
  const positiveSoftBg = isDark
    ? "rgba(34, 197, 94, 0.18)"
    : "rgba(22, 163, 74, 0.14)";
  const negativeInk = isDark ? "#FCA5A5" : "#DC2626";
  const negativeBar = isDark ? "#F87171" : "#DC2626";
  const negativeSoftBg = isDark
    ? "rgba(248, 113, 113, 0.18)"
    : "rgba(220, 38, 38, 0.14)";
  const warningInk = isDark ? "#FCD34D" : "#B45309";
  const warningSoftBg = isDark
    ? "rgba(245, 184, 46, 0.18)"
    : "rgba(245, 158, 11, 0.14)";
  const countdownInk = isDark ? "#2DD4BF" : "#0D9488";
  const panelBg = isDark ? "rgba(255, 255, 255, 0.045)" : colors.card;
  const subtleCardBg = isDark ? "rgba(255, 255, 255, 0.055)" : colors.secondary;
  const primaryInk = colors.primaryForeground;

  const [filter, setFilter] = useState<"all" | ChatListEntryStatus>("all");
  const [savingsTab, setSavingsTab] = useState<
    "contributions" | "payment_info" | "members"
  >("contributions");
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>("");
  const [historyOpen, setHistoryOpen] = useState(false);

  // Add/Edit participant form (Attendance, Contribution, or manual Savings member)
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ChatListEntry | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [sharesInput, setSharesInput] = useState(1);
  const [statusInput, setStatusInput] = useState<ChatListEntryStatus>("paid");
  const [noteInput, setNoteInput] = useState("");

  // Quick 1-click group member add shares draft
  const [quickMemberShares, setQuickMemberShares] = useState(1);
  const [addingMemberId, setAddingMemberId] = useState<string | null>(null);

  // Quick Declare Payment inline bar
  const [declareTarget, setDeclareTarget] = useState<{
    periodId: string;
    periodLabel: string;
    entryId: string;
    userId?: string;
    memberName: string;
    remaining: number;
  } | null>(null);
  const [payAmountInput, setPayAmountInput] = useState("");
  const [payRefInput, setPayRefInput] = useState("");

  // Rejection reason draft (inside Payment History)
  const [rejectingPaymentId, setRejectingPaymentId] = useState<string | null>(
    null,
  );
  const [rejectReasonInput, setRejectReasonInput] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastText(msg);
    setTimeout(() => {
      setToastText((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  useEffect(() => {
    if (!visible || !list) return;
    setFilter("all");
    setToastText(null);
    setRejectingPaymentId(null);
    setRejectReasonInput("");
    setDeclareTarget(null);
    setHistoryOpen(false);
    setAddingMemberId(null);

    const activePeriodId = list.ikibinaDashboard?.currentPeriodId ?? "";
    setSelectedPeriodId(activePeriodId);
    setQuickMemberShares(1);

    if (list.mode === "ikibina") {
      setSavingsTab(
        initialMode === "add" ? "members" : "contributions",
      );
      if (initialMode === "add") {
        setEditingEntry(null);
        setNameInput(currentUserName || "");
        setSharesInput(1);
        setStatusInput("pending");
        setNoteInput("");
        setFormOpen(true);
        return;
      }
      if (initialMode === "pay" && activePeriodId) {
        const periodSummary = list.resolvedPeriods?.find(
          (p) => p.period.id === activePeriodId,
        );
        const myRec = periodSummary?.records.find(
          (r) =>
            (currentUserId && r.userId === currentUserId) ||
            (currentUserName &&
              r.memberName.toLowerCase() ===
                currentUserName.trim().toLowerCase()),
        );
        if (myRec && periodSummary && myRec.outstandingBalance > 0) {
          setDeclareTarget({
            periodId: periodSummary.period.id,
            periodLabel: periodSummary.period.label,
            entryId: myRec.entryId,
            userId: myRec.userId,
            memberName: myRec.memberName,
            remaining: myRec.outstandingBalance,
          });
          setPayAmountInput(String(myRec.outstandingBalance));
          setPayRefInput("");
        }
      }
      setFormOpen(false);
      return;
    }

    if (initialMode === "add") {
      setEditingEntry(null);
      setNameInput(currentUserName || "");
      setAmountInput(
        list.mode === "contribution" && list.suggestedAmount
          ? String(list.suggestedAmount)
          : "",
      );
      setStatusInput(list.mode === "contribution" ? "pending" : "paid");
      setNoteInput("");
      setFormOpen(true);
    } else if (initialMode === "edit" && initialEntry) {
      setEditingEntry(initialEntry);
      setNameInput(initialEntry.name);
      setAmountInput(
        initialEntry.amount && initialEntry.amount > 0
          ? String(initialEntry.amount)
          : "",
      );
      setStatusInput(initialEntry.status);
      setNoteInput(initialEntry.note || "");
      setFormOpen(true);
    } else {
      setEditingEntry(null);
      setFormOpen(false);
    }
  }, [
    visible,
    list?.id,
    initialMode,
    initialEntry?.id,
    currentUserName,
    currentUserId,
  ]);

  const perms = useMemo(
    () =>
      list
        ? getChatListPermissions(list, { userId: currentUserId, groupRole })
        : null,
    [list, currentUserId, groupRole],
  );

  const filteredEntries = useMemo(() => {
    if (!list) return [];
    const base =
      filter === "all"
        ? list.entries
        : list.entries.filter((item) => item.status === filter);
    if (list.mode !== "attendance") return base;
    // Pin the current user's own row to the top so they can immediately confirm Present / Absent
    const isSelf = (item: ChatListEntry) =>
      Boolean(
        (currentUserId && item.userId === currentUserId) ||
          (currentUserName &&
            item.name.trim().toLowerCase() ===
              currentUserName.trim().toLowerCase()),
      );
    return [...base].sort((a, b) => Number(isSelf(b)) - Number(isSelf(a)));
  }, [filter, list, currentUserId, currentUserName]);

  const selectedPeriodSummary = useMemo(() => {
    if (!list?.resolvedPeriods?.length) return null;
    return (
      list.resolvedPeriods.find((p) => p.period.id === selectedPeriodId) ??
      list.resolvedPeriods[list.resolvedPeriods.length - 1]
    );
  }, [list?.resolvedPeriods, selectedPeriodId]);

  const allPaymentsChrono = useMemo(() => {
    if (!list?.payments?.length) return [];
    return [...list.payments].sort((a, b) =>
      b.submittedAt.localeCompare(a.submittedAt),
    );
  }, [list?.payments]);

  // Existing group members not yet added to this list (for 1-click Add Member)
  const availableGroupMembers = useMemo(() => {
    if (!list || !groupMembers.length) return [];
    const existingIds = new Set(
      list.entries.map((e) => e.userId).filter(Boolean),
    );
    const existingNames = new Set(
      list.entries.map((e) => e.name.trim().toLowerCase()),
    );
    return groupMembers.filter(
      (m) =>
        m.status === "ACTIVE" &&
        !existingIds.has(m.userId) &&
        !existingNames.has(m.name.trim().toLowerCase()),
    );
  }, [groupMembers, list]);

  const presets = useMemo(() => {
    if (!list) return RWF_PRESETS;
    const base =
      list.currency === "USD" || list.currency === "EUR"
        ? SMALL_CURRENCY_PRESETS
        : RWF_PRESETS;
    if (list.suggestedAmount && !base.includes(list.suggestedAmount)) {
      return [list.suggestedAmount, ...base.slice(0, 3)];
    }
    return base;
  }, [list]);

  if (!list || !perms) return null;

  const isSavings = list.mode === "ikibina";
  const isAttendance = list.mode === "attendance";
  const isContribution = list.mode === "contribution";
  const dashboard = list.ikibinaDashboard;

  const myEntry = list.entries.find(
    (entry) =>
      (currentUserId && entry.userId === currentUserId) ||
      (currentUserName &&
        entry.name.trim().toLowerCase() ===
          currentUserName.trim().toLowerCase()),
  );

  const myPeriodRecord: IkibinaMemberPeriodRecord | undefined =
    selectedPeriodSummary?.records.find(
      (r) =>
        (currentUserId && r.userId === currentUserId) ||
        (myEntry && r.entryId === myEntry.id),
    );

  const shareValue = isSavings ? list.ikibina?.amountPerMember ?? 0 : 0;
  const usesShares = isSavings;

  const entrySharesOf = (entry: ChatListEntry): number => {
    if (entry.shares && entry.shares > 0) return Math.max(1, Math.round(entry.shares));
    if (shareValue > 0 && entry.amount && entry.amount > 0) {
      return Math.max(1, Math.round(entry.amount / shareValue));
    }
    return 1;
  };

  const openNewForm = (prefillMe = true) => {
    setDeclareTarget(null);
    setEditingEntry(null);
    setNameInput(prefillMe ? currentUserName || "" : "");
    setSharesInput(1);
    setAmountInput(
      isSavings && list.ikibina?.amountPerMember
        ? String(list.ikibina.amountPerMember)
        : isContribution && list.suggestedAmount
          ? String(list.suggestedAmount)
          : "",
    );
    setStatusInput(isAttendance ? "paid" : "pending");
    setNoteInput("");
    setFormOpen(true);
  };

  const openEditForm = (entry: ChatListEntry) => {
    setDeclareTarget(null);
    setEditingEntry(entry);
    setNameInput(entry.name);
    setSharesInput(entrySharesOf(entry));
    setAmountInput(
      entry.amount && entry.amount > 0
        ? String(entry.amount)
        : isSavings && list.ikibina?.amountPerMember
          ? String(list.ikibina.amountPerMember)
          : "",
    );
    setStatusInput(entry.status);
    setNoteInput(entry.note || "");
    setFormOpen(true);
  };

  const openDeclareFor = (rec: IkibinaMemberPeriodRecord) => {
    if (!selectedPeriodSummary) return;
    setFormOpen(false);
    const amount =
      rec.outstandingBalance > 0 ? rec.outstandingBalance : rec.expectedAmount;
    setDeclareTarget({
      periodId: selectedPeriodSummary.period.id,
      periodLabel: selectedPeriodSummary.period.label,
      entryId: rec.entryId,
      userId: rec.userId,
      memberName: rec.memberName,
      remaining: amount,
    });
    setPayAmountInput(String(amount));
    setPayRefInput("");
  };

  // 1-Click Add existing group member with shares (Group Savings)
  const handleQuickAddGroupMember = async (member: ChatGroupMember) => {
    if (!perms.canManageParticipants || addingMemberId || submitting) return;
    const shares = Math.max(1, Math.round(quickMemberShares));
    const computedAmount =
      isSavings && shareValue > 0 ? shares * shareValue : undefined;
    setAddingMemberId(member.userId);
    try {
      await onUpsertEntry({
        entryId: createListEntryId(),
        name: member.name,
        userId: member.userId,
        avatarUrl: member.avatarUrl || undefined,
        shares: isSavings ? shares : undefined,
        amount: computedAmount,
        status: "pending",
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      showToast(
        isSavings
          ? `Added ${member.name} (${shares} ${shares === 1 ? "share" : "shares"})`
          : `Added ${member.name}`,
      );
    } finally {
      setAddingMemberId(null);
    }
  };

  const handleSaveEntry = async () => {
    const cleanName = nameInput.trim();
    if (!cleanName || submitting) return;
    const isSelfEntry = Boolean(
      editingEntry
        ? currentUserId && editingEntry.userId === currentUserId
        : !perms.canManageParticipants ||
            (currentUserName &&
              cleanName.toLowerCase() === currentUserName.trim().toLowerCase()),
    );
    if (!isSelfEntry && !perms.canManageParticipants) {
      showToast("Only the Treasurer or Admin can manage other members.");
      return;
    }

    const digits = amountInput.replace(/[^\d.]/g, "");
    const parsedAmount = digits ? Math.round(Number(digits)) : undefined;
    const cleanShares = Math.max(1, Math.round(sharesInput));
    const finalAmount = usesShares
      ? shareValue > 0
        ? cleanShares * shareValue
        : parsedAmount
      : isContribution &&
          parsedAmount &&
          Number.isFinite(parsedAmount) &&
          parsedAmount > 0
        ? parsedAmount
        : undefined;
    setSubmitting(true);
    try {
      await onUpsertEntry({
        entryId: editingEntry?.id ?? createListEntryId(),
        name: cleanName,
        userId: editingEntry?.userId ?? (isSelfEntry ? currentUserId : undefined),
        avatarUrl: isSelfEntry
          ? currentUserAvatarUrl || editingEntry?.avatarUrl
          : editingEntry?.avatarUrl,
        shares: usesShares ? cleanShares : undefined,
        amount: finalAmount,
        status: statusInput,
        note: noteInput.trim(),
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      setFormOpen(false);
      setEditingEntry(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    if (!editingEntry || submitting || !perms.canRemoveEntry(editingEntry)) return;
    setSubmitting(true);
    try {
      await onRemoveEntry(editingEntry);
      setFormOpen(false);
      setEditingEntry(null);
    } finally {
      setSubmitting(false);
    }
  };

  // Member declares payment -> moves immediately to Pending Review
  const handleDeclarePayment = async () => {
    if (!declareTarget || !onSubmitPayment || submitting) return;
    const digits = payAmountInput.replace(/[^\d]/g, "");
    const amount = digits ? Math.round(Number(digits)) : 0;
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Enter a valid amount.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitPayment({
        periodId: declareTarget.periodId,
        entryId: declareTarget.entryId,
        userId: declareTarget.userId,
        memberName: declareTarget.memberName,
        amount,
        reference: payRefInput.trim() || undefined,
        actorName: currentUserName,
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      setDeclareTarget(null);
      showToast("Marked as Pending Review");
    } finally {
      setSubmitting(false);
    }
  };

  // 1-Click Treasurer Confirmation directly from the Contribution List row!
  const handleOneClickConfirm = async (rec: IkibinaMemberPeriodRecord) => {
    if (!onReviewPayment || !perms.canVerifyPayments || submitting) return;
    const pendingSubs = rec.submissions.filter(
      (s) => s.status === "submitted" || s.status === "verification",
    );
    if (pendingSubs.length === 0) return;
    setSubmitting(true);
    try {
      for (const sub of pendingSubs) {
        await onReviewPayment({
          paymentId: sub.id,
          decision: "paid",
          actorName: currentUserName,
        });
      }
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      showToast(`Confirmed ${rec.memberName} as Paid ✓`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewPayment = async (
    paymentId: string,
    decision: "paid" | "rejected",
    reason?: string,
  ) => {
    if (!onReviewPayment || !perms.canVerifyPayments || submitting) return;
    setSubmitting(true);
    try {
      await onReviewPayment({
        paymentId,
        decision,
        rejectionReason: reason?.trim() || undefined,
        actorName: currentUserName,
      });
      setRejectingPaymentId(null);
      setRejectReasonInput("");
      showToast(
        decision === "paid" ? "Payment confirmed ✓" : "Payment rejected",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    await Clipboard.setStringAsync(text).catch(() => {});
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    showToast(`${label} copied`);
  };

  const handleShareSummary = async () => {
    const summary = formatChatListSummaryText(list);
    await Share.share({ message: summary }).catch(() => {});
  };

  const paidLabel = statusLabelForMode(
    list.mode,
    "paid",
    list.attendanceLabels,
  );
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
  const periodLabelById = new Map(
    (list.periods ?? []).map((p) => [p.id, p.label]),
  );

  const pendingReviewCount =
    selectedPeriodSummary?.awaitingVerificationCount ??
    dashboard?.awaitingVerificationCount ??
    0;

  return (
    <BlurredSheetModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {Platform.OS === "ios" ? (
            <BlurView
              intensity={42}
              tint={isDark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : Platform.OS === "android" ? (
            <BlurView
              intensity={42}
              blurTarget={blurTarget ?? undefined}
              blurMethod="dimezisBlurViewSdk31Plus"
              blurReductionFactor={4.0}
              tint={isDark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: isDark
                  ? "rgba(6, 6, 10, 0.72)"
                  : "rgba(15, 23, 42, 0.36)",
              },
            ]}
          />
        </View>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close list"
        />
        <BlurredSheetSurface
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(insets.bottom, 16) + 10,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={[styles.title, { color: colors.foreground }]}
                numberOfLines={2}
              >
                {list.title}
              </Text>
              <Text
                style={[styles.subtitle, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {modeLabel(list.mode)}
                {isSavings
                  ? ` · Members: ${list.entries.length}${perms.canVerifyPayments ? " · Treasurer" : ""}`
                  : list.createdByName
                    ? ` · By ${list.createdByName}`
                    : ""}
              </Text>
            </View>
            <View style={styles.headerActions}>
              {perms.canManageSettings && onOpenSettings ? (
                <Pressable
                  onPress={() => onOpenSettings(list, "general")}
                  accessibilityRole="button"
                  accessibilityLabel="Edit settings"
                  style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                >
                  <Ionicons
                    name="settings-outline"
                    size={18}
                    color={colors.foreground}
                  />
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void handleShareSummary()}
                accessibilityRole="button"
                accessibilityLabel="Share summary"
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons
                  name="share-outline"
                  size={18}
                  color={colors.foreground}
                />
              </Pressable>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons name="close" size={20} color={colors.foreground} />
              </Pressable>
            </View>
          </View>

          {toastText ? (
            <View
              style={[
                styles.toastPill,
                { backgroundColor: positiveSoftBg },
              ]}
            >
              <Ionicons name="checkmark-circle" size={15} color={positiveInk} />
              <Text style={[styles.toastText, { color: positiveInk }]}>
                {toastText}
              </Text>
            </View>
          ) : null}

          {/* Group Savings Clean 3-Tab Switcher */}
          {isSavings ? (
            <View
              style={[
                styles.savingsTabTrack,
                {
                  backgroundColor: subtleCardBg,
                  borderColor: colors.border,
                },
              ]}
            >
              {(
                [
                  {
                    id: "contributions" as const,
                    label:
                      pendingReviewCount > 0
                        ? `Contributions (${pendingReviewCount})`
                        : "Contributions",
                  },
                  { id: "payment_info" as const, label: "Payment Info" },
                  {
                    id: "members" as const,
                    label: `Members (${list.entries.length})`,
                  },
                ]
              ).map((tab) => {
                const active = savingsTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setSavingsTab(tab.id)}
                    style={[
                      styles.savingsTabBtn,
                      active && {
                        backgroundColor: colors.card,
                        shadowColor: "#000",
                        shadowOpacity: 0.08,
                        shadowRadius: 4,
                        shadowOffset: { width: 0, height: 1 },
                        elevation: 2,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.savingsTabText,
                        {
                          color: active
                            ? colors.foreground
                            : colors.mutedForeground,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* ==================== GROUP SAVINGS MODE ==================== */}
            {isSavings && dashboard ? (
              <>
                {/* Always-visible Clean Progress Summary (Total Target | Collected | Progress) */}
                <View
                  style={[
                    styles.kpiCard,
                    {
                      backgroundColor: subtleCardBg,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCol}>
                      <Text
                        style={[
                          styles.kpiLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Total Target
                      </Text>
                      <Text
                        style={[styles.kpiValueSm, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {formatListAmountOrZero(
                          selectedPeriodSummary?.totalExpected ??
                            dashboard.totalExpected,
                          list.currency,
                        )}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.kpiDivider,
                        { backgroundColor: colors.border },
                      ]}
                    />
                    <View style={styles.kpiCol}>
                      <Text
                        style={[
                          styles.kpiLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Collected
                      </Text>
                      <Text
                        style={[styles.kpiValueSm, { color: positiveInk }]}
                        numberOfLines={1}
                      >
                        {formatListAmountOrZero(
                          selectedPeriodSummary?.totalConfirmedCollected ??
                            dashboard.totalConfirmedCollected,
                          list.currency,
                        )}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.kpiDivider,
                        { backgroundColor: colors.border },
                      ]}
                    />
                    <View style={styles.kpiCol}>
                      <Text
                        style={[
                          styles.kpiLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Progress
                      </Text>
                      <Text
                        style={[styles.kpiValueSm, { color: colors.primary }]}
                        numberOfLines={1}
                      >
                        {selectedPeriodSummary?.progressPercent ??
                          list.progressPercent}
                        %
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.progressTrack,
                      { backgroundColor: colors.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.max(
                            (selectedPeriodSummary?.totalConfirmedCollected ??
                              0) > 0
                              ? 4
                              : 0,
                            selectedPeriodSummary?.progressPercent ??
                              list.progressPercent,
                          )}%`,
                          backgroundColor:
                            (selectedPeriodSummary?.progressPercent ??
                              list.progressPercent) >= 100
                              ? positiveBar
                              : colors.primary,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.periodBadgeRow}>
                    <Text
                      style={[styles.kpiPct, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {selectedPeriodSummary?.period.label ??
                        dashboard.currentPeriodLabel}
                      {(() => {
                        const isLatestPeriod =
                          selectedPeriodSummary?.period.id ===
                          dashboard.currentPeriodId;
                        const cd = formatEventCountdown(
                          selectedPeriodSummary?.period.dueDate ??
                            dashboard.currentPeriodDueDate,
                        );
                        if (!isLatestPeriod || selectedPeriodSummary?.period.closed) {
                          return " · Closed";
                        }
                        if (!cd) return "";
                        if (cd.isPast) return " · Closed";
                        if (cd.isToday) return " · Closes today";
                        if (cd.daysRemaining === 1) return " · Closes tomorrow";
                        return ` · Closes in ${cd.daysRemaining}d`;
                      })()}
                      {selectedPeriodSummary?.period.payoutRecipientName
                        ? ` · Turn: ${selectedPeriodSummary.period.payoutRecipientName}`
                        : ""}
                    </Text>
                    <Text
                      style={[styles.kpiPct, { color: colors.mutedForeground }]}
                    >
                      {selectedPeriodSummary?.paidMembersCount ?? 0}/
                      {selectedPeriodSummary?.totalMembersCount ?? 0} paid
                    </Text>
                  </View>
                </View>

                {/* TAB 1: CONTRIBUTIONS LIST (1-Click Confirm for Treasurer & Quick Declare for Member) */}
                {savingsTab === "contributions" ? (
                  <>
                    {/* Period Selector (when >1 period or Admin/Treasurer can start next period) */}
                    {(list.resolvedPeriods?.length ?? 0) > 1 ||
                    (perms.canManageSettings && onOpenNextPeriod) ? (
                      <View style={styles.periodRowBar}>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.filterRow}
                        >
                          {[...(list.resolvedPeriods ?? [])]
                            .reverse()
                            .map((ps) => {
                              const active =
                                ps.period.id ===
                                selectedPeriodSummary?.period.id;
                              return (
                                <Pressable
                                  key={ps.period.id}
                                  onPress={() =>
                                    setSelectedPeriodId(ps.period.id)
                                  }
                                  style={[
                                    styles.filterChip,
                                    {
                                      backgroundColor: active
                                        ? colors.primary
                                        : colors.secondary,
                                      borderColor: active
                                        ? colors.primary
                                        : colors.border,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.filterChipText,
                                      {
                                        color: active
                                          ? primaryInk
                                          : colors.foreground,
                                      },
                                    ]}
                                  >
                                    {ps.period.label}
                                    {ps.period.id !== dashboard.currentPeriodId
                                      ? " (Closed)"
                                      : ""}
                                  </Text>
                                </Pressable>
                              );
                            })}
                        </ScrollView>
                        {perms.canManageSettings && onOpenNextPeriod ? (
                          <Pressable
                            disabled={busy || submitting}
                            onPress={() => {
                              setSubmitting(true);
                              void onOpenNextPeriod()
                                .then(() => showToast("New period opened"))
                                .finally(() => setSubmitting(false));
                            }}
                            style={[
                              styles.nextPeriodBtn,
                              { backgroundColor: `${colors.primary}18` },
                            ]}
                          >
                            <Ionicons
                              name="add"
                              size={14}
                              color={colors.primary}
                            />
                            <Text
                              style={[
                                styles.nextPeriodText,
                                { color: colors.primary },
                              ]}
                            >
                              New
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}

                    {/* Quick Inline Declare Payment Bar */}
                    {declareTarget ? (
                      <View
                        style={[
                          styles.formCard,
                          {
                            backgroundColor: panelBg,
                            borderColor: colors.primary,
                          },
                        ]}
                      >
                        <View style={styles.formHeader}>
                          <Text
                            style={[
                              styles.formTitle,
                              { color: colors.foreground },
                            ]}
                          >
                            Declare payment · {declareTarget.memberName}
                          </Text>
                          <Pressable
                            onPress={() => setDeclareTarget(null)}
                            hitSlop={8}
                          >
                            <Text
                              style={[
                                styles.cancelLink,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              Cancel
                            </Text>
                          </Pressable>
                        </View>
                        <View style={styles.twoCol}>
                          <TextInput
                            value={payAmountInput}
                            onChangeText={(t) =>
                              setPayAmountInput(t.replace(/[^\d]/g, ""))
                            }
                            placeholder={`Amount (${list.currency})`}
                            placeholderTextColor={colors.mutedForeground}
                            keyboardType="number-pad"
                            maxLength={12}
                            style={[
                              styles.input,
                              {
                                flex: 1,
                                color: colors.foreground,
                                backgroundColor: colors.card,
                                borderColor: colors.border,
                              },
                            ]}
                          />
                          <TextInput
                            value={payRefInput}
                            onChangeText={setPayRefInput}
                            placeholder="Ref / note (optional)"
                            placeholderTextColor={colors.mutedForeground}
                            maxLength={80}
                            style={[
                              styles.input,
                              {
                                flex: 1.2,
                                color: colors.foreground,
                                backgroundColor: colors.card,
                                borderColor: colors.border,
                              },
                            ]}
                          />
                        </View>
                        {list.paymentDetails ? (
                          <ChatListPayBox
                            details={list.paymentDetails}
                            currency={list.currency}
                            amount={
                              Number(payAmountInput.replace(/[^\d]/g, "")) ||
                              declareTarget.remaining
                            }
                            onToast={showToast}
                          />
                        ) : null}
                        <Pressable
                          disabled={!payAmountInput.trim() || submitting}
                          onPress={() => void handleDeclarePayment()}
                          style={({ pressed }) => [
                            styles.saveBtn,
                            {
                              backgroundColor: colors.primary,
                              opacity:
                                !payAmountInput.trim() || submitting
                                  ? 0.5
                                  : pressed
                                    ? 0.85
                                    : 1,
                            },
                          ]}
                        >
                          {submitting ? (
                            <ActivityIndicator size="small" color={primaryInk} />
                          ) : (
                            <Text
                              style={[styles.saveBtnText, { color: primaryInk }]}
                            >
                              Confirm I’ve Paid (Pending Review)
                            </Text>
                          )}
                        </Pressable>
                      </View>
                    ) : null}

                    {/* Helper hint for Treasurer / Members */}
                    {perms.canVerifyPayments && pendingReviewCount > 0 ? (
                      <View
                        style={[
                          styles.hintBanner,
                          { backgroundColor: warningSoftBg },
                        ]}
                      >
                        <Ionicons
                          name="flash-outline"
                          size={15}
                          color={warningInk}
                        />
                        <Text
                          style={[styles.hintBannerText, { color: warningInk }]}
                        >
                          Tap any Pending Review status below to confirm in 1
                          click.
                        </Text>
                      </View>
                    ) : null}

                    {/* Numbered Contribution List Table (# | Member | Amount | Status) */}
                    {(selectedPeriodSummary?.records.length ?? 0) === 0 ? (
                      <View style={styles.emptyWrap}>
                        <Ionicons
                          name="people-outline"
                          size={28}
                          color={colors.mutedForeground}
                        />
                        <Text
                          style={[
                            styles.emptyTitle,
                            { color: colors.foreground },
                          ]}
                        >
                          No members added yet
                        </Text>
                        {perms.canManageParticipants ? (
                          <Pressable
                            onPress={() => setSavingsTab("members")}
                            style={[
                              styles.inlineLinkBtn,
                              { backgroundColor: `${colors.primary}18` },
                            ]}
                          >
                            <Text
                              style={[
                                styles.inlineLinkText,
                                { color: colors.primary },
                              ]}
                            >
                              + Add members from group
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : (
                      <View
                        style={[styles.listBox, { borderColor: colors.border }]}
                      >
                        <View
                          style={[
                            styles.tableHeader,
                            {
                              backgroundColor: colors.secondary,
                              borderBottomColor: colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.tableHeadText,
                              { width: 22, color: colors.mutedForeground },
                            ]}
                          >
                            #
                          </Text>
                          <Text
                            style={[
                              styles.tableHeadText,
                              { flex: 1, color: colors.mutedForeground },
                            ]}
                          >
                            Member
                          </Text>
                          <Text
                            style={[
                              styles.tableHeadText,
                              {
                                width: 76,
                                textAlign: "right",
                                color: colors.mutedForeground,
                              },
                            ]}
                          >
                            Amount
                          </Text>
                          <Text
                            style={[
                              styles.tableHeadText,
                              {
                                width: 112,
                                textAlign: "right",
                                color: colors.mutedForeground,
                              },
                            ]}
                          >
                            Status
                          </Text>
                        </View>

                        {(selectedPeriodSummary?.records ?? []).map(
                          (rec, idx) => {
                            const isMe = Boolean(
                              (currentUserId && rec.userId === currentUserId) ||
                                (myEntry && rec.entryId === myEntry.id),
                            );
                            const isPendingReview =
                              rec.status === "submitted" ||
                              rec.status === "verification";
                            const canTreasurerConfirm =
                              perms.canVerifyPayments && isPendingReview;
                            const canDeclare =
                              rec.outstandingBalance > 0 &&
                              !isPendingReview &&
                              (isMe || perms.canManageParticipants);
                            const badge = statusBadgeColors(rec.status, isDark);

                            return (
                              <View
                                key={rec.entryId}
                                style={[
                                  styles.tableRow,
                                  idx > 0 && {
                                    borderTopWidth: StyleSheet.hairlineWidth,
                                    borderTopColor: colors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.rowNum,
                                    { color: colors.mutedForeground },
                                  ]}
                                >
                                  {idx + 1}
                                </Text>

                                <View style={{ flex: 1, minWidth: 0 }}>
                                  <Text
                                    style={[
                                      styles.memberName,
                                      { color: colors.foreground },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {rec.memberName}
                                    {isMe ? " (You)" : ""}
                                  </Text>
                                  <Text
                                    style={[
                                      styles.rowMiniSub,
                                      { color: colors.mutedForeground },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {rec.shares}{" "}
                                    {rec.shares === 1 ? "share" : "shares"}
                                    {rec.verifiedPaidAmount > 0 &&
                                    rec.outstandingBalance > 0
                                      ? ` · Paid ${formatListAmountOrZero(
                                          rec.verifiedPaidAmount,
                                          list.currency,
                                        )}`
                                      : ""}
                                  </Text>
                                </View>

                                <Text
                                  style={[
                                    styles.rowAmount,
                                    { color: colors.foreground },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {formatListAmountOrZero(
                                    rec.expectedAmount,
                                    list.currency,
                                  )}
                                </Text>

                                <View style={styles.rowStatusWrap}>
                                  <Pressable
                                    disabled={
                                      busy ||
                                      submitting ||
                                      (!canTreasurerConfirm && !canDeclare)
                                    }
                                    onPress={() => {
                                      if (canTreasurerConfirm) {
                                        void handleOneClickConfirm(rec);
                                      } else if (canDeclare) {
                                        openDeclareFor(rec);
                                      }
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel={
                                      canTreasurerConfirm
                                        ? `Confirm ${rec.memberName} paid`
                                        : canDeclare
                                          ? `Declare payment for ${rec.memberName}`
                                          : `${rec.memberName} ${ikibinaStatusLabel(rec.status)}`
                                    }
                                    style={({ pressed }) => [
                                      styles.statusPill,
                                      {
                                        backgroundColor: badge.bg,
                                        opacity:
                                          busy || submitting
                                            ? 0.5
                                            : pressed &&
                                                (canTreasurerConfirm ||
                                                  canDeclare)
                                              ? 0.72
                                              : 1,
                                      },
                                    ]}
                                  >
                                    <Ionicons
                                      name={badge.icon}
                                      size={12}
                                      color={badge.color}
                                    />
                                    <Text
                                      style={[
                                        styles.statusPillText,
                                        { color: badge.color },
                                      ]}
                                      numberOfLines={1}
                                    >
                                      {ikibinaStatusLabel(rec.status)}
                                    </Text>
                                  </Pressable>
                                </View>
                              </View>
                            );
                          },
                        )}
                      </View>
                    )}

                    {/* Collapsible Payment Log (for inspecting references or rejecting a submission) */}
                    {allPaymentsChrono.length > 0 ? (
                      <View
                        style={[
                          styles.historyAccordion,
                          {
                            backgroundColor: panelBg,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Pressable
                          onPress={() => setHistoryOpen((v) => !v)}
                          style={styles.historyHeader}
                        >
                          <Text
                            style={[
                              styles.sectionHeading,
                              { color: colors.foreground },
                            ]}
                          >
                            Payment history ({allPaymentsChrono.length})
                          </Text>
                          <Ionicons
                            name={historyOpen ? "chevron-up" : "chevron-down"}
                            size={16}
                            color={colors.mutedForeground}
                          />
                        </Pressable>

                        {historyOpen ? (
                          <View style={styles.historyBody}>
                            {allPaymentsChrono.map((pm) => {
                              const badge = statusBadgeColors(pm.status, isDark);
                              const canAct =
                                perms.canVerifyPayments &&
                                (pm.status === "submitted" ||
                                  pm.status === "verification");
                              const isRejecting = rejectingPaymentId === pm.id;
                              return (
                                <View
                                  key={pm.id}
                                  style={[
                                    styles.historyItem,
                                    { borderTopColor: colors.border },
                                  ]}
                                >
                                  <View style={styles.paymentCardTop}>
                                    <View style={{ flex: 1 }}>
                                      <Text
                                        style={[
                                          styles.memberName,
                                          { color: colors.foreground },
                                        ]}
                                      >
                                        {pm.memberName} ·{" "}
                                        {formatListAmountOrZero(
                                          pm.amount,
                                          list.currency,
                                        )}
                                      </Text>
                                      <Text
                                        style={[
                                          styles.memberSub,
                                          { color: colors.mutedForeground },
                                        ]}
                                      >
                                        {periodLabelById.get(pm.periodId) ??
                                          pm.periodId}
                                        {pm.reference
                                          ? ` · Ref: ${pm.reference}`
                                          : ""}
                                      </Text>
                                      {pm.rejectionReason ? (
                                        <Text
                                          style={[
                                            styles.rowMiniSub,
                                            { color: negativeInk },
                                          ]}
                                        >
                                          Rejected: {pm.rejectionReason}
                                        </Text>
                                      ) : null}
                                    </View>
                                    <View
                                      style={[
                                        styles.statusPill,
                                        { backgroundColor: badge.bg },
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.statusPillText,
                                          { color: badge.color },
                                        ]}
                                      >
                                        {ikibinaStatusLabel(pm.status)}
                                      </Text>
                                    </View>
                                  </View>

                                  {canAct ? (
                                    isRejecting ? (
                                      <View style={styles.rejectBox}>
                                        <TextInput
                                          value={rejectReasonInput}
                                          onChangeText={setRejectReasonInput}
                                          placeholder="Reason (optional)"
                                          placeholderTextColor={
                                            colors.mutedForeground
                                          }
                                          maxLength={140}
                                          style={[
                                            styles.input,
                                            {
                                              color: colors.foreground,
                                              backgroundColor: colors.card,
                                              borderColor: colors.border,
                                            },
                                          ]}
                                        />
                                        <View style={styles.reviewActionRow}>
                                          <Pressable
                                            onPress={() => {
                                              setRejectingPaymentId(null);
                                              setRejectReasonInput("");
                                            }}
                                            style={[
                                              styles.reviewBtn,
                                              {
                                                backgroundColor:
                                                  colors.secondary,
                                              },
                                            ]}
                                          >
                                            <Text
                                              style={[
                                                styles.reviewBtnText,
                                                { color: colors.foreground },
                                              ]}
                                            >
                                              Cancel
                                            </Text>
                                          </Pressable>
                                          <Pressable
                                            disabled={submitting}
                                            onPress={() =>
                                              void handleReviewPayment(
                                                pm.id,
                                                "rejected",
                                                rejectReasonInput,
                                              )
                                            }
                                            style={[
                                              styles.reviewBtn,
                                              { backgroundColor: "#DC2626" },
                                            ]}
                                          >
                                            <Text
                                              style={[
                                                styles.reviewBtnText,
                                                { color: "#FFFFFF" },
                                              ]}
                                            >
                                              Reject
                                            </Text>
                                          </Pressable>
                                        </View>
                                      </View>
                                    ) : (
                                      <View style={styles.reviewActionRow}>
                                        <Pressable
                                          disabled={submitting}
                                          onPress={() =>
                                            void handleReviewPayment(
                                              pm.id,
                                              "paid",
                                            )
                                          }
                                          style={[
                                            styles.reviewBtn,
                                            { backgroundColor: "#16A34A" },
                                          ]}
                                        >
                                          <Text
                                            style={[
                                              styles.reviewBtnText,
                                              { color: "#FFFFFF" },
                                            ]}
                                          >
                                            Confirm Paid
                                          </Text>
                                        </Pressable>
                                        <Pressable
                                          disabled={submitting}
                                          onPress={() => {
                                            setRejectingPaymentId(pm.id);
                                            setRejectReasonInput("");
                                          }}
                                          style={[
                                            styles.reviewBtn,
                                            {
                                              backgroundColor: negativeSoftBg,
                                            },
                                          ]}
                                        >
                                          <Text
                                            style={[
                                              styles.reviewBtnText,
                                              { color: negativeInk },
                                            ]}
                                          >
                                            Reject
                                          </Text>
                                        </Pressable>
                                      </View>
                                    )
                                  ) : null}
                                </View>
                              );
                            })}
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                ) : savingsTab === "payment_info" ? (
                  /* TAB 2: MTN MoMo / Airtel Money / eKash / Bank / Other Payment Box */
                  <>
                    {list.paymentDetails ? (
                      <ChatListPayBox
                        details={list.paymentDetails}
                        currency={list.currency}
                        amount={
                          myPeriodRecord && myPeriodRecord.outstandingBalance > 0
                            ? myPeriodRecord.outstandingBalance
                            : list.ikibina?.amountPerMember
                        }
                        canEdit={Boolean(perms.canManageSettings && onOpenSettings)}
                        onEdit={() => onOpenSettings?.(list, "payment")}
                        onToast={showToast}
                      />
                    ) : (
                      <View style={styles.emptyWrap}>
                        <Ionicons
                          name="card-outline"
                          size={28}
                          color={colors.mutedForeground}
                        />
                        <Text
                          style={[
                            styles.emptyTitle,
                            { color: colors.foreground },
                          ]}
                        >
                          No payment details set yet
                        </Text>
                        {perms.canManageSettings && onOpenSettings ? (
                          <Pressable
                            onPress={() => onOpenSettings(list, "payment")}
                            style={[
                              styles.inlineLinkBtn,
                              { backgroundColor: `${colors.primary}18` },
                            ]}
                          >
                            <Text
                              style={[
                                styles.inlineLinkText,
                                { color: colors.primary },
                              ]}
                            >
                              + Enter payment method (Mobile Money or Bank)
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    )}

                    {/* Schedule & Rules Summary */}
                    {list.ikibina ? (
                      <View
                        style={[
                          styles.rulesBox,
                          {
                            backgroundColor: panelBg,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.deadlineLine,
                            { color: colors.foreground },
                          ]}
                        >
                          Schedule: {ikibinaFrequencyLabel(list.ikibina.frequency)}{" "}
                          · 1 share ={" "}
                          {formatListAmountOrZero(
                            list.ikibina.amountPerMember,
                            list.currency,
                          )}
                          {list.ikibina.paymentDeadline
                            ? ` · ${list.ikibina.paymentDeadline}`
                            : ""}
                        </Text>
                        {list.ikibina.rules ? (
                          <Text
                            style={[
                              styles.rulesText,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            {list.ikibina.rules}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                ) : (
                  /* TAB 3: MEMBERS & 1-CLICK ADD FROM EXISTING GROUP */
                  <>
                    {perms.canManageParticipants ? (
                      <View
                        style={[
                          styles.quickAddCard,
                          {
                            backgroundColor: panelBg,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View style={styles.quickAddHeader}>
                          <Text
                            style={[
                              styles.formTitle,
                              { color: colors.foreground },
                            ]}
                          >
                            Add from group
                          </Text>
                          <Pressable onPress={() => openNewForm(false)}>
                            <Text
                              style={[
                                styles.copySmallText,
                                { color: colors.primary },
                              ]}
                            >
                              + Manual name
                            </Text>
                          </Pressable>
                        </View>

                        <View style={styles.quickAmtRow}>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.memberSub,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              Shares ({quickMemberShares}{" "}
                              {quickMemberShares === 1 ? "share" : "shares"})
                            </Text>
                            {shareValue > 0 ? (
                              <Text
                                style={[
                                  styles.rowMiniSub,
                                  { color: colors.primary },
                                ]}
                              >
                                ={" "}
                                {formatListAmountOrZero(
                                  quickMemberShares * shareValue,
                                  list.currency,
                                )}
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.shareStepper}>
                            <Pressable
                              onPress={() =>
                                setQuickMemberShares((n) => Math.max(1, n - 1))
                              }
                              hitSlop={6}
                              style={[
                                styles.shareStepBtn,
                                { backgroundColor: colors.secondary },
                              ]}
                            >
                              <Ionicons
                                name="remove"
                                size={15}
                                color={colors.foreground}
                              />
                            </Pressable>
                            <Text
                              style={[
                                styles.shareStepVal,
                                { color: colors.foreground },
                              ]}
                            >
                              {quickMemberShares}
                            </Text>
                            <Pressable
                              onPress={() =>
                                setQuickMemberShares((n) => Math.min(99, n + 1))
                              }
                              hitSlop={6}
                              style={[
                                styles.shareStepBtn,
                                { backgroundColor: colors.primary },
                              ]}
                            >
                              <Ionicons
                                name="add"
                                size={15}
                                color={primaryInk}
                              />
                            </Pressable>
                          </View>
                        </View>

                        {availableGroupMembers.length > 0 ? (
                          <View style={styles.quickMemberList}>
                            {availableGroupMembers.map((gm) => {
                              const isBusyRow = addingMemberId === gm.userId;
                              return (
                                <View
                                  key={gm.userId}
                                  style={[
                                    styles.quickMemberRow,
                                    { borderTopColor: colors.border },
                                  ]}
                                >
                                  <SheetAvatar
                                    uri={gm.avatarUrl}
                                    name={gm.name}
                                    size={30}
                                    fallbackBg={`${colors.primary}18`}
                                    initialColor={colors.primary}
                                  />
                                  <Text
                                    style={[
                                      styles.memberName,
                                      { flex: 1, color: colors.foreground },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {gm.name}
                                  </Text>
                                  <Pressable
                                    disabled={Boolean(addingMemberId) || busy}
                                    onPress={() =>
                                      void handleQuickAddGroupMember(gm)
                                    }
                                    style={({ pressed }) => [
                                      styles.oneClickAddBtn,
                                      {
                                        backgroundColor: colors.primary,
                                        opacity: isBusyRow
                                          ? 0.6
                                          : pressed
                                            ? 0.85
                                            : 1,
                                      },
                                    ]}
                                  >
                                    {isBusyRow ? (
                                      <ActivityIndicator
                                        size="small"
                                        color={primaryInk}
                                      />
                                    ) : (
                                      <>
                                        <Ionicons
                                          name="add"
                                          size={14}
                                          color={primaryInk}
                                        />
                                        <Text
                                          style={[
                                            styles.oneClickAddText,
                                            { color: primaryInk },
                                          ]}
                                        >
                                          Add
                                        </Text>
                                      </>
                                    )}
                                  </Pressable>
                                </View>
                              );
                            })}
                          </View>
                        ) : (
                          <Text
                            style={[
                              styles.memberSub,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            All group chat members are already in this savings
                            list.
                          </Text>
                        )}
                      </View>
                    ) : null}

                    {/* Manual Add / Edit Member Amount Form */}
                    {formOpen ? (
                      <View
                        style={[
                          styles.formCard,
                          {
                            backgroundColor: panelBg,
                            borderColor: colors.primary,
                          },
                        ]}
                      >
                        <View style={styles.formHeader}>
                          <Text
                            style={[
                              styles.formTitle,
                              { color: colors.foreground },
                            ]}
                          >
                            {editingEntry
                              ? `Edit ${editingEntry.name}`
                              : "Add member manually"}
                          </Text>
                          <Pressable
                            onPress={() => {
                              setFormOpen(false);
                              setEditingEntry(null);
                            }}
                            hitSlop={8}
                          >
                            <Text
                              style={[
                                styles.cancelLink,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              Cancel
                            </Text>
                          </Pressable>
                        </View>

                        <TextInput
                          value={nameInput}
                          onChangeText={setNameInput}
                          placeholder="Member name"
                          placeholderTextColor={colors.mutedForeground}
                          maxLength={60}
                          style={[
                            styles.input,
                            {
                              color: colors.foreground,
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                          ]}
                        />

                        <View style={styles.quickAmtRow}>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.memberSub,
                                { color: colors.foreground },
                              ]}
                            >
                              {sharesInput}{" "}
                              {sharesInput === 1 ? "share" : "shares"}
                            </Text>
                            {shareValue > 0 ? (
                              <Text
                                style={[
                                  styles.rowMiniSub,
                                  { color: colors.primary },
                                ]}
                              >
                                ={" "}
                                {formatListAmountOrZero(
                                  sharesInput * shareValue,
                                  list.currency,
                                )}
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.shareStepper}>
                            <Pressable
                              onPress={() =>
                                setSharesInput((n) => Math.max(1, n - 1))
                              }
                              hitSlop={6}
                              style={[
                                styles.shareStepBtn,
                                { backgroundColor: colors.secondary },
                              ]}
                            >
                              <Ionicons
                                name="remove"
                                size={15}
                                color={colors.foreground}
                              />
                            </Pressable>
                            <Text
                              style={[
                                styles.shareStepVal,
                                { color: colors.foreground },
                              ]}
                            >
                              {sharesInput}
                            </Text>
                            <Pressable
                              onPress={() =>
                                setSharesInput((n) => Math.min(99, n + 1))
                              }
                              hitSlop={6}
                              style={[
                                styles.shareStepBtn,
                                { backgroundColor: colors.primary },
                              ]}
                            >
                              <Ionicons
                                name="add"
                                size={15}
                                color={primaryInk}
                              />
                            </Pressable>
                          </View>
                        </View>

                        {editingEntry?.userId &&
                        perms.isAdminOrCreator &&
                        onSetTreasurer ? (
                          <Pressable
                            disabled={submitting}
                            onPress={() => {
                              const uid = editingEntry.userId!;
                              const currently = Boolean(
                                list.treasurerIds?.includes(uid),
                              );
                              setSubmitting(true);
                              void onSetTreasurer(uid, !currently)
                                .then(() =>
                                  showToast(
                                    currently
                                      ? "Removed Treasurer role"
                                      : `${editingEntry.name} assigned as Treasurer`,
                                  ),
                                )
                                .finally(() => setSubmitting(false));
                            }}
                            style={[
                              styles.treasurerToggleRow,
                              {
                                backgroundColor: colors.secondary,
                                borderColor: colors.border,
                              },
                            ]}
                          >
                            <Ionicons
                              name="shield-checkmark-outline"
                              size={16}
                              color={colors.primary}
                            />
                            <Text
                              style={[
                                styles.treasurerToggleText,
                                { color: colors.foreground },
                              ]}
                            >
                              {list.treasurerIds?.includes(editingEntry.userId)
                                ? "Revoke Treasurer role"
                                : "Assign as Treasurer"}
                            </Text>
                          </Pressable>
                        ) : null}

                        <View style={styles.formButtons}>
                          {editingEntry && perms.canRemoveEntry(editingEntry) ? (
                            <Pressable
                              disabled={submitting}
                              onPress={() => void handleRemove()}
                              style={[
                                styles.removeBtn,
                                { backgroundColor: "rgba(239, 68, 68, 0.12)" },
                              ]}
                            >
                              <Ionicons
                                name="trash-outline"
                                size={17}
                                color="#EF4444"
                              />
                            </Pressable>
                          ) : null}
                          <Pressable
                            disabled={!nameInput.trim() || submitting}
                            onPress={() => void handleSaveEntry()}
                            style={({ pressed }) => [
                              styles.saveBtn,
                              {
                                backgroundColor: colors.primary,
                                opacity:
                                  !nameInput.trim() || submitting
                                    ? 0.5
                                    : pressed
                                      ? 0.85
                                      : 1,
                              },
                            ]}
                          >
                            {submitting ? (
                              <ActivityIndicator
                                size="small"
                                color={primaryInk}
                              />
                            ) : (
                              <Text
                                style={[
                                  styles.saveBtnText,
                                  { color: primaryInk },
                                ]}
                              >
                                {editingEntry ? "Save changes" : "Add member"}
                              </Text>
                            )}
                          </Pressable>
                        </View>
                      </View>
                    ) : null}

                    {/* Current Savings Group Members Roster */}
                    <View
                      style={[styles.listBox, { borderColor: colors.border }]}
                    >
                      {list.entries.map((entry, idx) => {
                        const isMe = Boolean(
                          currentUserId && entry.userId === currentUserId,
                        );
                        const isTreas = Boolean(
                          entry.userId &&
                            list.treasurerIds?.includes(entry.userId),
                        );
                        const memberShares = entrySharesOf(entry);
                        const memberAmt =
                          shareValue > 0
                            ? memberShares * shareValue
                            : entry.amount && entry.amount > 0
                              ? entry.amount
                              : 0;
                        const avatarUri =
                          (isMe ? currentUserAvatarUrl : undefined) ||
                          resolveAvatar?.(entry.userId) ||
                          entry.avatarUrl;
                        return (
                          <View
                            key={entry.id}
                            style={[
                              styles.memberRow,
                              idx > 0 && {
                                borderTopWidth: StyleSheet.hairlineWidth,
                                borderTopColor: colors.border,
                              },
                            ]}
                          >
                            <SheetAvatar
                              uri={avatarUri}
                              name={entry.name}
                              size={34}
                              fallbackBg={`${colors.primary}18`}
                              initialColor={colors.primary}
                            />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <View style={styles.nameBadgeRow}>
                                <Text
                                  style={[
                                    styles.memberName,
                                    { color: colors.foreground },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {entry.name}
                                  {isMe ? " (You)" : ""}
                                </Text>
                                {isTreas ? (
                                  <View
                                    style={[
                                      styles.rolePill,
                                      { backgroundColor: `${colors.primary}18` },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.rolePillText,
                                        { color: colors.primary },
                                      ]}
                                    >
                                      Treasurer
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                              <Text
                                style={[
                                  styles.memberSub,
                                  { color: colors.mutedForeground },
                                ]}
                              >
                                {memberShares}{" "}
                                {memberShares === 1 ? "share" : "shares"} ·{" "}
                                {formatListAmountOrZero(
                                  memberAmt,
                                  list.currency,
                                )}
                              </Text>
                            </View>
                            {perms.canManageParticipants ? (
                              <Pressable
                                onPress={() => openEditForm(entry)}
                                style={[
                                  styles.miniIconBtn,
                                  { backgroundColor: colors.secondary },
                                ]}
                                accessibilityLabel={`Edit ${entry.name}`}
                              >
                                <Ionicons
                                  name="create-outline"
                                  size={15}
                                  color={colors.foreground}
                                />
                              </Pressable>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}
              </>
            ) : (
              /* ==================== ATTENDANCE & CONTRIBUTION MODE ==================== */
              <>
                <View
                  style={[
                    styles.kpiCard,
                    {
                      backgroundColor: subtleCardBg,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {isContribution ? (
                    <View style={styles.kpiRow}>
                      <View style={styles.kpiCol}>
                        <Text
                          style={[
                            styles.kpiLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Collected
                        </Text>
                        <Text
                          style={[styles.kpiValue, { color: positiveInk }]}
                          numberOfLines={1}
                        >
                          {formatListAmountOrZero(
                            list.totalCollected,
                            list.currency,
                          )}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.kpiDivider,
                          { backgroundColor: colors.border },
                        ]}
                      />
                      <View style={styles.kpiCol}>
                        <Text
                          style={[
                            styles.kpiLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Remaining
                        </Text>
                        <Text
                          style={[
                            styles.kpiValue,
                            {
                              color:
                                list.remainingBalance === 0 &&
                                list.totalCollected > 0
                                  ? positiveInk
                                  : colors.foreground,
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {list.remainingBalance === 0 &&
                          list.totalCollected > 0
                            ? "Settled ✓"
                            : formatListAmountOrZero(
                                list.remainingBalance,
                                list.currency,
                              )}
                        </Text>
                      </View>
                    </View>
                  ) : isAttendance ? (
                    <>
                      {eventCountdown ? (
                        <View style={styles.periodBadgeRow}>
                          <View style={styles.eventDateBadge}>
                            <Ionicons
                              name="calendar-outline"
                              size={13}
                              color={
                                eventCountdown.isPast
                                  ? negativeInk
                                  : countdownInk
                              }
                            />
                            <Text
                              style={[
                                styles.eventDateText,
                                {
                                  color: eventCountdown.isPast
                                    ? negativeInk
                                    : countdownInk,
                                },
                              ]}
                            >
                              {eventCountdown.dateLabel} ·{" "}
                              {eventCountdown.countdownLabel}
                            </Text>
                          </View>
                          {perms.canManageSettings && onOpenSettings ? (
                            <Pressable
                              onPress={() => onOpenSettings(list, "general")}
                              hitSlop={8}
                            >
                              <Text
                                style={[
                                  styles.copySmallText,
                                  { color: colors.primary },
                                ]}
                              >
                                Edit labels
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : perms.canManageSettings && onOpenSettings ? (
                        <View style={styles.periodBadgeRow}>
                          <Text
                            style={[
                              styles.kpiPct,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            {paidLabel} / {declinedLabel}
                          </Text>
                          <Pressable
                            onPress={() => onOpenSettings(list, "general")}
                            hitSlop={8}
                          >
                            <Text
                              style={[
                                styles.copySmallText,
                                { color: colors.primary },
                              ]}
                            >
                              Edit labels
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                      <View style={styles.kpiRow}>
                        <View style={styles.kpiCol}>
                          <Text
                            style={[
                              styles.kpiLabel,
                              { color: colors.mutedForeground },
                            ]}
                            numberOfLines={1}
                          >
                            {paidLabel}
                          </Text>
                          <Text style={[styles.kpiValue, { color: positiveInk }]}>
                            {list.paidCount}
                            {list.entries.length > 0 ? (
                              <Text
                                style={[
                                  styles.kpiPctInline,
                                  { color: colors.mutedForeground },
                                ]}
                              >
                                {" "}
                                (
                                {Math.round(
                                  (list.paidCount / list.entries.length) * 100,
                                )}
                                %)
                              </Text>
                            ) : null}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.kpiDivider,
                            { backgroundColor: colors.border },
                          ]}
                        />
                        <View style={styles.kpiCol}>
                          <Text
                            style={[
                              styles.kpiLabel,
                              { color: colors.mutedForeground },
                            ]}
                            numberOfLines={1}
                          >
                            {declinedLabel}
                          </Text>
                          <Text style={[styles.kpiValue, { color: negativeInk }]}>
                            {list.declinedCount}
                            {list.entries.length > 0 ? (
                              <Text
                                style={[
                                  styles.kpiPctInline,
                                  { color: colors.mutedForeground },
                                ]}
                              >
                                {" "}
                                (
                                {Math.round(
                                  (list.declinedCount / list.entries.length) *
                                    100,
                                )}
                                %)
                              </Text>
                            ) : null}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.progressTrack,
                          {
                            backgroundColor: colors.border,
                            flexDirection: "row",
                          },
                        ]}
                      >
                        {list.entries.length > 0 && list.paidCount > 0 ? (
                          <View
                            style={[
                              styles.progressFill,
                              {
                                width: `${Math.round(
                                  (list.paidCount / list.entries.length) * 100,
                                )}%`,
                                backgroundColor: positiveBar,
                                borderRadius: 0,
                              },
                            ]}
                          />
                        ) : null}
                        {list.entries.length > 0 && list.declinedCount > 0 ? (
                          <View
                            style={[
                              styles.progressFill,
                              {
                                width: `${Math.round(
                                  (list.declinedCount / list.entries.length) *
                                    100,
                                )}%`,
                                backgroundColor: negativeBar,
                                borderRadius: 0,
                              },
                            ]}
                          />
                        ) : null}
                      </View>
                      <View style={styles.periodBadgeRow}>
                        <Text
                          style={[
                            styles.kpiPct,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          {list.entries.length} member
                          {list.entries.length === 1 ? "" : "s"}
                        </Text>
                        <Text
                          style={[
                            styles.kpiPct,
                            { color: positiveInk },
                          ]}
                        >
                          {list.entries.length > 0
                            ? `${Math.round(
                                (list.paidCount / list.entries.length) * 100,
                              )}% ${paidLabel.toLowerCase()}`
                            : `0% ${paidLabel.toLowerCase()}`}
                        </Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.kpiRow}>
                      <View style={styles.kpiCol}>
                        <Text
                          style={[
                            styles.kpiLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          {paidLabel}
                        </Text>
                        <Text style={[styles.kpiValue, { color: positiveInk }]}>
                          {list.paidCount}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.kpiDivider,
                          { backgroundColor: colors.border },
                        ]}
                      />
                      <View style={styles.kpiCol}>
                        <Text
                          style={[
                            styles.kpiLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          {pendingLabel}
                        </Text>
                        <Text style={[styles.kpiValue, { color: warningInk }]}>
                          {list.pendingCount}
                        </Text>
                      </View>
                    </View>
                  )}

                  {!isAttendance ? (
                    <View
                      style={[
                        styles.progressTrack,
                        { backgroundColor: colors.border },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${Math.max(list.entries.length > 0 ? 4 : 0, list.progressPercent)}%`,
                            backgroundColor:
                              list.progressPercent >= 100
                                ? positiveBar
                                : colors.primary,
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                </View>

                {/* Attendance Venue / Description (Attendance has zero money/payment fields) */}
                {isAttendance && list.description ? (
                  <View
                    style={[
                      styles.rulesBox,
                      {
                        backgroundColor: panelBg,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.rulesText,
                        { color: colors.foreground },
                      ]}
                    >
                      {list.description}
                    </Text>
                  </View>
                ) : null}

                {/* MTN MoMo / Airtel Money / eKash / Bank / Other Payment Box for Contribution Lists */}
                {isContribution ? (
                  list.paymentDetails ? (
                    <ChatListPayBox
                      details={list.paymentDetails}
                      currency={list.currency}
                      amount={
                        Number(amountInput.replace(/[^\d]/g, "")) ||
                        myEntry?.amount ||
                        list.suggestedAmount
                      }
                      canEdit={Boolean(perms.canManageSettings && onOpenSettings)}
                      onEdit={() => onOpenSettings?.(list, "payment")}
                      onToast={showToast}
                    />
                  ) : perms.canManageSettings && onOpenSettings ? (
                    <Pressable
                      onPress={() => onOpenSettings(list, "payment")}
                      style={[
                        styles.inlineLinkBtn,
                        {
                          backgroundColor: colors.secondary,
                          borderWidth: 1,
                          borderColor: colors.border,
                          height: 40,
                          borderRadius: 12,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineLinkText,
                          { color: colors.primary },
                        ]}
                      >
                        + Enter payment method (Mobile Money or Bank)
                      </Text>
                    </Pressable>
                  ) : null
                ) : null}

                {/* Add / Edit Entry Form */}
                {formOpen ? (
                  <View
                    style={[
                      styles.formCard,
                      {
                        backgroundColor: panelBg,
                        borderColor: colors.primary,
                      },
                    ]}
                  >
                    <View style={styles.formHeader}>
                      <Text
                        style={[styles.formTitle, { color: colors.foreground }]}
                      >
                        {editingEntry
                          ? `Update ${editingEntry.name}`
                          : perms.canManageParticipants
                            ? "Add participant"
                            : "Update my entry"}
                      </Text>
                      <Pressable
                        onPress={() => {
                          setFormOpen(false);
                          setEditingEntry(null);
                        }}
                        hitSlop={8}
                      >
                        <Text
                          style={[
                            styles.cancelLink,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Cancel
                        </Text>
                      </Pressable>
                    </View>

                    <TextInput
                      value={nameInput}
                      editable={perms.canManageParticipants || !editingEntry}
                      onChangeText={setNameInput}
                      placeholder="Enter name…"
                      placeholderTextColor={colors.mutedForeground}
                      maxLength={60}
                      style={[
                        styles.input,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    />

                    {isContribution ? (
                      <View style={{ gap: 6 }}>
                        <TextInput
                          value={amountInput}
                          onChangeText={(t) =>
                            setAmountInput(t.replace(/[^\d]/g, ""))
                          }
                          placeholder={`Amount (${list.currency})`}
                          placeholderTextColor={colors.mutedForeground}
                          keyboardType="number-pad"
                          maxLength={12}
                          style={[
                            styles.input,
                            {
                              color: colors.foreground,
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                          ]}
                        />
                        <View style={styles.presetRow}>
                          {presets.map((val) => {
                            const selected = Number(amountInput) === val;
                            return (
                              <Pressable
                                key={val}
                                onPress={() => setAmountInput(String(val))}
                                style={[
                                  styles.presetChip,
                                  {
                                    backgroundColor: selected
                                      ? `${colors.primary}20`
                                      : colors.secondary,
                                    borderColor: selected
                                      ? colors.primary
                                      : colors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.presetText,
                                    {
                                      color: selected
                                        ? colors.primary
                                        : colors.foreground,
                                    },
                                  ]}
                                >
                                  {formatListAmount(val, list.currency)}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.statusChoices}>
                      {(
                        isAttendance
                          ? [
                              {
                                id: "paid" as const,
                                label: paidLabel,
                                icon: "checkmark-circle" as const,
                                color: positiveInk,
                                bg: positiveSoftBg,
                              },
                              {
                                id: "declined" as const,
                                label: declinedLabel,
                                icon: "close-circle" as const,
                                color: negativeInk,
                                bg: negativeSoftBg,
                              },
                            ]
                          : [
                              {
                                id: "paid" as const,
                                label: paidLabel,
                                icon: "checkmark-circle" as const,
                                color: positiveInk,
                                bg: positiveSoftBg,
                              },
                              {
                                id: "pending" as const,
                                label: pendingLabel,
                                icon: "time-outline" as const,
                                color: warningInk,
                                bg: warningSoftBg,
                              },
                            ]
                      ).map((opt) => {
                        const active = statusInput === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => setStatusInput(opt.id)}
                            style={[
                              styles.statusChoiceChip,
                              {
                                backgroundColor: active ? opt.bg : colors.card,
                                borderColor: active ? opt.color : colors.border,
                              },
                            ]}
                          >
                            <Ionicons
                              name={opt.icon}
                              size={15}
                              color={
                                active ? opt.color : colors.mutedForeground
                              }
                            />
                            <Text
                              style={[
                                styles.statusChoiceText,
                                {
                                  color: active ? opt.color : colors.foreground,
                                },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <TextInput
                      value={noteInput}
                      onChangeText={setNoteInput}
                      placeholder="Note (optional)"
                      placeholderTextColor={colors.mutedForeground}
                      maxLength={60}
                      style={[
                        styles.input,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    />

                    <View style={styles.formButtons}>
                      {editingEntry && perms.canRemoveEntry(editingEntry) ? (
                        <Pressable
                          disabled={submitting}
                          onPress={() => void handleRemove()}
                          style={[
                            styles.removeBtn,
                            { backgroundColor: "rgba(239, 68, 68, 0.12)" },
                          ]}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={17}
                            color="#EF4444"
                          />
                        </Pressable>
                      ) : null}
                      <Pressable
                        disabled={!nameInput.trim() || submitting}
                        onPress={() => void handleSaveEntry()}
                        style={({ pressed }) => [
                          styles.saveBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity:
                              !nameInput.trim() || submitting
                                ? 0.5
                                : pressed
                                  ? 0.85
                                  : 1,
                          },
                        ]}
                      >
                        {submitting ? (
                          <ActivityIndicator size="small" color={primaryInk} />
                        ) : (
                          <Text
                            style={[styles.saveBtnText, { color: primaryInk }]}
                          >
                            {editingEntry ? "Save changes" : "Add to list"}
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {/* Filter Chips (shown when > 4 entries) */}
                {list.entries.length > 4 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRow}
                  >
                    {(
                      [
                        {
                          id: "all" as const,
                          label: `All (${list.entries.length})`,
                        },
                        {
                          id: "paid" as const,
                          label: `${paidLabel} (${list.paidCount})`,
                        },
                        ...(isAttendance || list.declinedCount > 0
                          ? [
                              {
                                id: "declined" as const,
                                label: `${declinedLabel} (${list.declinedCount})`,
                              },
                            ]
                          : []),
                        ...(!isAttendance
                          ? [
                              {
                                id: "pending" as const,
                                label: `${pendingLabel} (${list.pendingCount})`,
                              },
                            ]
                          : []),
                      ]
                    ).map((tab) => {
                      const active = filter === tab.id;
                      return (
                        <Pressable
                          key={tab.id}
                          onPress={() => setFilter(tab.id)}
                          style={[
                            styles.filterChip,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.secondary,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.filterChipText,
                              {
                                color: active ? primaryInk : colors.foreground,
                              },
                            ]}
                          >
                            {tab.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {/* Entries List */}
                {filteredEntries.length === 0 ? (
                  <View style={styles.emptyWrap}>
                    <Ionicons
                      name="list-outline"
                      size={28}
                      color={colors.mutedForeground}
                    />
                    <Text
                      style={[styles.emptyTitle, { color: colors.foreground }]}
                    >
                      {list.entries.length === 0
                        ? "Nobody on this list yet"
                        : "No matching entries"}
                    </Text>
                  </View>
                ) : (
                  <View
                    style={[styles.listBox, { borderColor: colors.border }]}
                  >
                    {filteredEntries.map((entry, idx) => {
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
                      const pillColor = isPaid
                        ? positiveInk
                        : isDeclined
                          ? negativeInk
                          : warningInk;
                      const pillBg = isPaid
                        ? positiveSoftBg
                        : isDeclined
                          ? negativeSoftBg
                          : warningSoftBg;

                      return (
                        <View
                          key={entry.id}
                          style={[
                            styles.memberRow,
                            isAttendance &&
                              isMe && {
                                backgroundColor: `${colors.primary}0B`,
                              },
                            idx > 0 && {
                              borderTopWidth: StyleSheet.hairlineWidth,
                              borderTopColor: colors.border,
                            },
                          ]}
                        >
                          <Pressable
                            disabled={!canEditThis}
                            onPress={() => openEditForm(entry)}
                            style={styles.entryMainPress}
                          >
                            <SheetAvatar
                              uri={avatarUri}
                              name={entry.name}
                              size={34}
                              fallbackBg={`${colors.primary}18`}
                              initialColor={colors.primary}
                            />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text
                                style={[
                                  styles.memberName,
                                  { color: colors.foreground },
                                ]}
                                numberOfLines={1}
                              >
                                {entry.name}
                                {isMe ? " (You)" : ""}
                              </Text>
                              {isContribution && entry.amount ? (
                                <Text
                                  style={[
                                    styles.memberSub,
                                    { color: colors.mutedForeground },
                                  ]}
                                >
                                  {formatListAmount(
                                    entry.amount,
                                    list.currency,
                                  )}
                                </Text>
                              ) : null}
                              {entry.note ? (
                                <Text
                                  style={[
                                    styles.memberSub,
                                    { color: colors.mutedForeground },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {entry.note}
                                </Text>
                              ) : null}
                            </View>
                          </Pressable>

                          {isAttendance && isMe ? (
                            <Pressable
                              disabled={busy || submitting}
                              onPress={() => {
                                const nextSt = nextToggleStatus(
                                  entry.status,
                                  list.mode,
                                );
                                const nextLbl = statusLabelForMode(
                                  list.mode,
                                  nextSt,
                                  list.attendanceLabels,
                                );
                                setSubmitting(true);
                                void onUpsertEntry({
                                  entryId: entry.id,
                                  name: entry.name,
                                  userId: currentUserId || entry.userId,
                                  avatarUrl:
                                    currentUserAvatarUrl || entry.avatarUrl,
                                  status: nextSt,
                                  note: entry.note,
                                })
                                  .then(() => {
                                    if (Platform.OS !== "web") {
                                      void Haptics.notificationAsync(
                                        Haptics.NotificationFeedbackType
                                          .Success,
                                      ).catch(() => {});
                                    }
                                    showToast(`Switched to ${nextLbl}`);
                                  })
                                  .finally(() => setSubmitting(false));
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={`Tap to switch to ${statusLabelForMode(list.mode, nextToggleStatus(entry.status, list.mode), list.attendanceLabels)}`}
                              style={({ pressed }) => [
                                styles.statusPill,
                                {
                                  backgroundColor: isPaid
                                    ? "#16A34A"
                                    : isDeclined
                                      ? "#DC2626"
                                      : pillBg,
                                  opacity:
                                    busy || submitting
                                      ? 0.55
                                      : pressed
                                        ? 0.78
                                        : 1,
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
                                size={13}
                                color={
                                  isPaid || isDeclined ? "#FFFFFF" : pillColor
                                }
                              />
                              <Text
                                style={[
                                  styles.statusPillText,
                                  {
                                    color:
                                      isPaid || isDeclined
                                        ? "#FFFFFF"
                                        : pillColor,
                                  },
                                ]}
                              >
                                {statusLabelForMode(
                                  list.mode,
                                  entry.status,
                                  list.attendanceLabels,
                                )}
                              </Text>
                            </Pressable>
                          ) : (
                            <Pressable
                              disabled={busy || submitting || !canEditThis}
                              onPress={() =>
                                void onToggleStatus(
                                  entry,
                                  nextToggleStatus(entry.status, list.mode),
                                )
                              }
                              style={[
                                styles.statusPill,
                                {
                                  backgroundColor: pillBg,
                                  opacity: busy || submitting ? 0.55 : 1,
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
                              <Text
                                style={[
                                  styles.statusPillText,
                                  { color: pillColor },
                                ]}
                              >
                                {statusLabelForMode(
                                  list.mode,
                                  entry.status,
                                  list.attendanceLabels,
                                )}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </>
            )}
          </ScrollView>

          {/* Footer Action Bar (Attendance auto-includes everyone — no manual Add person footer needed) */}
          {!isAttendance ? (
            <View style={[styles.footer, { borderTopColor: colors.border }]}>
              {isSavings ? (
              <View style={styles.footerRow}>
                {myPeriodRecord &&
                myPeriodRecord.outstandingBalance > 0 &&
                myPeriodRecord.status !== "submitted" &&
                myPeriodRecord.status !== "verification" ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => {
                      setSavingsTab("contributions");
                      openDeclareFor(myPeriodRecord);
                    }}
                    style={[
                      styles.footerPrimaryBtn,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={17}
                      color={primaryInk}
                    />
                    <Text
                      style={[styles.footerPrimaryText, { color: primaryInk }]}
                    >
                      Pay now
                    </Text>
                  </Pressable>
                ) : !myEntry ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => {
                      setSavingsTab("members");
                      openNewForm(true);
                    }}
                    style={[
                      styles.footerPrimaryBtn,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Ionicons
                      name="person-add-outline"
                      size={17}
                      color={primaryInk}
                    />
                    <Text
                      style={[styles.footerPrimaryText, { color: primaryInk }]}
                    >
                      Join group
                    </Text>
                  </Pressable>
                ) : null}

                {perms.canManageParticipants ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => setSavingsTab("members")}
                    style={[
                      styles.footerSecondaryBtn,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Ionicons
                      name="person-add-outline"
                      size={16}
                      color={colors.foreground}
                    />
                    <Text
                      style={[
                        styles.footerSecondaryText,
                        { color: colors.foreground },
                      ]}
                    >
                      Add member
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : isAttendance ? (
              perms.canManageParticipants ? (
                <View style={styles.footerRow}>
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => openNewForm(false)}
                    style={[
                      styles.footerPrimaryBtn,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Ionicons
                      name="person-add-outline"
                      size={17}
                      color={primaryInk}
                    />
                    <Text
                      style={[styles.footerPrimaryText, { color: primaryInk }]}
                    >
                      Add person
                    </Text>
                  </Pressable>
                </View>
              ) : null
            ) : (
              <View style={styles.footerRow}>
                <Pressable
                  disabled={busy || submitting}
                  onPress={() =>
                    myEntry ? openEditForm(myEntry) : openNewForm(true)
                  }
                  style={[
                    styles.footerPrimaryBtn,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Ionicons
                    name={myEntry ? "create-outline" : "person-add-outline"}
                    size={17}
                    color={primaryInk}
                  />
                  <Text
                    style={[styles.footerPrimaryText, { color: primaryInk }]}
                  >
                    {myEntry ? "Update my entry" : "Add me to list"}
                  </Text>
                </Pressable>
                {perms.canManageParticipants ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => openNewForm(false)}
                    style={[
                      styles.footerSecondaryBtn,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Ionicons
                      name="person-add-outline"
                      size={16}
                      color={colors.foreground}
                    />
                    <Text
                      style={[
                        styles.footerSecondaryText,
                        { color: colors.foreground },
                      ]}
                    >
                      Add
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            </View>
          ) : null}
        </BlurredSheetSurface>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
    maxHeight: "92%",
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  subtitle: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  toastPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 8,
  },
  toastText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  savingsTabTrack: {
    flexDirection: "row",
    marginHorizontal: 18,
    marginBottom: 4,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3.5,
    gap: 3,
  },
  savingsTabBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  savingsTabText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 12,
  },
  kpiCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  kpiRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  kpiCol: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  kpiDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  kpiLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  kpiValue: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  kpiPctInline: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  eventDateBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  eventDateText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  kpiValueSm: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  periodBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  kpiPct: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  periodRowBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  nextPeriodBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 999,
  },
  nextPeriodText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  hintBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
  },
  hintBannerText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  listBox: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  tableHeadText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  rowNum: {
    width: 22,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  rowAmount: {
    width: 76,
    textAlign: "right",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  rowStatusWrap: {
    width: 112,
    alignItems: "flex-end",
  },
  rowMiniSub: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  historyAccordion: {
    borderRadius: 13,
    borderWidth: 1,
    overflow: "hidden",
  },
  historyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 13,
    height: 42,
  },
  historyBody: {
    paddingHorizontal: 13,
    paddingBottom: 10,
  },
  historyItem: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
    gap: 6,
  },
  infoTableCard: {
    borderRadius: 15,
    borderWidth: 1,
    overflow: "hidden",
  },
  infoTableHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  infoTableTitle: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  infoKey: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  infoVal: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "right",
  },
  copyInlineWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 1,
  },
  copyPillBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 999,
  },
  copyAllBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  quickAddCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  quickAddHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  quickAmtRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  shareStepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  shareStepBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  shareStepVal: {
    minWidth: 22,
    textAlign: "center",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  quickAmtInput: {
    width: 116,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "right",
  },
  quickMemberList: {
    gap: 0,
  },
  quickMemberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  avatarSm: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  avatarFallbackSm: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  oneClickAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 11,
    height: 30,
    borderRadius: 999,
  },
  oneClickAddText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  inlineLinkBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  inlineLinkText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  paymentDetailsCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  paymentMethodBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  paymentMethodTitle: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  copySmallText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  accountHolderText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  copyAccountBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 10,
  },
  copyAccountText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  rulesBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 4,
  },
  deadlineLine: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  rulesText: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  sectionHeading: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  formCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 13,
    gap: 10,
  },
  formHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  formTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  cancelLink: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  twoCol: {
    flexDirection: "row",
    gap: 8,
  },
  input: {
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  presetText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  statusChoices: {
    flexDirection: "row",
    gap: 8,
  },
  statusChoiceChip: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  statusChoiceText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  treasurerToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 40,
  },
  treasurerToggleText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  formButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  removeBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  saveBtnText: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  filterRow: {
    flexDirection: "row",
    gap: 7,
  },
  filterChip: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  entryMainPress: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  avatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  nameBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  memberName: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  rolePill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  rolePillText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  memberSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  miniIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  selfAttendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  selfAttendPill: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  selfAttendPillText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  paymentCardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  rejectBox: {
    gap: 8,
    marginTop: 4,
  },
  reviewActionRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  reviewBtn: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  reviewBtnText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 24,
    paddingHorizontal: 16,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  footerRow: {
    flexDirection: "row",
    gap: 8,
  },
  footerPrimaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  footerPrimaryText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  footerSecondaryBtn: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  footerSecondaryText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
});
