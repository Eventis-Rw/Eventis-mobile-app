import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import {
  createListEntryId,
  formatChatListSummaryText,
  formatListAmount,
  formatListAmountOrZero,
  formatPaymentDetailsCopyText,
  formatShortIsoDate,
  getChatListPermissions,
  ikibinaFrequencyLabel,
  ikibinaStatusLabel,
  modeLabel,
  nextToggleStatus,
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

function statusBadgeColors(status: IkibinaPaymentStatus) {
  switch (status) {
    case "paid":
      return { bg: "rgba(22, 163, 74, 0.14)", color: "#15803D", icon: "checkmark-circle" as const };
    case "submitted":
      return { bg: "rgba(37, 99, 235, 0.14)", color: "#1D4ED8", icon: "paper-plane-outline" as const };
    case "verification":
      return { bg: "rgba(124, 58, 237, 0.14)", color: "#6D28D9", icon: "hourglass-outline" as const };
    case "overdue":
      return { bg: "rgba(220, 38, 38, 0.14)", color: "#DC2626", icon: "alert-circle-outline" as const };
    case "rejected":
      return { bg: "rgba(220, 38, 38, 0.14)", color: "#B91C1C", icon: "close-circle-outline" as const };
    default:
      return { bg: "rgba(245, 158, 11, 0.14)", color: "#B45309", icon: "time-outline" as const };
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

export interface ChatListSheetModalProps {
  visible: boolean;
  list: ResolvedChatList | null;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  groupRole?: GroupRoleHint;
  resolveAvatar?: (userId?: string) => string | undefined;
  initialMode?: "view" | "add" | "edit" | "pay" | "verify";
  initialEntry?: ChatListEntry | null;
  busy?: boolean;
  onClose: () => void;
  onOpenSettings?: (list: ResolvedChatList) => void;
  onUpsertEntry: (payload: {
    entryId: string;
    name: string;
    avatarUrl?: string;
    amount?: number;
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

  const [filter, setFilter] = useState<"all" | ChatListEntryStatus>("all");
  const [ikibinaTab, setIkibinaTab] = useState<"overview" | "payments">("overview");
  const [ikibinaFilter, setIkibinaFilter] = useState<"all" | IkibinaPaymentStatus>("all");
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>("");
  const [paymentsViewFilter, setPaymentsViewFilter] = useState<"pending" | "all">("pending");
  const [infoExpanded, setInfoExpanded] = useState(false);

  // Participant add/edit form
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ChatListEntry | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [statusInput, setStatusInput] = useState<ChatListEntryStatus>("paid");
  const [noteInput, setNoteInput] = useState("");

  // Ikibina payment submission form
  const [payFormTarget, setPayFormTarget] = useState<{
    periodId: string;
    periodLabel: string;
    entryId: string;
    userId?: string;
    memberName: string;
    remaining: number;
  } | null>(null);
  const [payAmountInput, setPayAmountInput] = useState("");
  const [payRefInput, setPayRefInput] = useState("");
  const [payProofInput, setPayProofInput] = useState("");

  // Rejection reason draft for Treasurer
  const [rejectingPaymentId, setRejectingPaymentId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastText(msg);
    setTimeout(() => {
      setToastText((curr) => (curr === msg ? null : curr));
    }, 2200);
  };

  useEffect(() => {
    if (!visible || !list) return;
    setFilter("all");
    setIkibinaFilter("all");
    setToastText(null);
    setRejectingPaymentId(null);
    setRejectReasonInput("");
    setPayFormTarget(null);
    setInfoExpanded(false);

    const activePeriodId = list.ikibinaDashboard?.currentPeriodId ?? "";
    setSelectedPeriodId(activePeriodId);
    setIkibinaTab(initialMode === "verify" ? "payments" : "overview");

    if (list.mode === "ikibina" && initialMode === "pay" && activePeriodId) {
      const periodSummary = list.resolvedPeriods?.find(
        (p) => p.period.id === activePeriodId,
      );
      const myRec = periodSummary?.records.find(
        (r) =>
          (currentUserId && r.userId === currentUserId) ||
          (currentUserName &&
            r.memberName.toLowerCase() === currentUserName.trim().toLowerCase()),
      );
      if (myRec && periodSummary) {
        setPayFormTarget({
          periodId: periodSummary.period.id,
          periodLabel: periodSummary.period.label,
          entryId: myRec.entryId,
          userId: myRec.userId,
          memberName: myRec.memberName,
          remaining: myRec.outstandingBalance || myRec.expectedAmount,
        });
        setPayAmountInput(
          String(myRec.outstandingBalance > 0 ? myRec.outstandingBalance : myRec.expectedAmount),
        );
        setPayRefInput("");
        setPayProofInput("");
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
  }, [visible, list?.id, initialMode, initialEntry?.id, currentUserName, currentUserId]);

  const perms = useMemo(
    () =>
      list
        ? getChatListPermissions(list, { userId: currentUserId, groupRole })
        : null,
    [list, currentUserId, groupRole],
  );

  const filteredEntries = useMemo(() => {
    if (!list) return [];
    if (filter === "all") return list.entries;
    return list.entries.filter((item) => item.status === filter);
  }, [filter, list]);

  // Hooks must run unconditionally on every render, so this is computed
  // before the `!list` early return below rather than after it — otherwise
  // the hook count differs between a render with no list and one with a
  // list, which React reports as "Rendered more hooks than during the
  // previous render."
  const selectedPeriodSummary = useMemo(() => {
    if (!list?.resolvedPeriods?.length) return null;
    return (
      list.resolvedPeriods.find((p) => p.period.id === selectedPeriodId) ??
      list.resolvedPeriods[list.resolvedPeriods.length - 1]
    );
  }, [list?.resolvedPeriods, selectedPeriodId]);

  const filteredIkibinaRecords = useMemo(() => {
    if (!selectedPeriodSummary) return [];
    if (ikibinaFilter === "all") return selectedPeriodSummary.records;
    return selectedPeriodSummary.records.filter((r) => r.status === ikibinaFilter);
  }, [selectedPeriodSummary, ikibinaFilter]);

  const allPaymentsChrono = useMemo(() => {
    if (!list?.payments?.length) return [];
    return [...list.payments].sort((a, b) =>
      b.submittedAt.localeCompare(a.submittedAt),
    );
  }, [list?.payments]);

  const displayedPayments = useMemo(() => {
    if (paymentsViewFilter === "pending") {
      return allPaymentsChrono.filter(
        (p) => p.status === "submitted" || p.status === "verification",
      );
    }
    return allPaymentsChrono;
  }, [allPaymentsChrono, paymentsViewFilter]);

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

  if (!list) return null;

  const isContribution = list.mode === "contribution";
  if (!list || !perms) return null;

  const isIkibina = list.mode === "ikibina";
  const isAttendance = list.mode === "attendance";
  const isContribution = list.mode === "contribution";
  const dashboard = list.ikibinaDashboard;

  const myEntry = list.entries.find(
    (entry) =>
      (currentUserId && entry.userId === currentUserId) ||
      (currentUserName &&
        entry.name.trim().toLowerCase() === currentUserName.trim().toLowerCase()),
  );

  const myPeriodRecord: IkibinaMemberPeriodRecord | undefined =
    selectedPeriodSummary?.records.find(
      (r) =>
        (currentUserId && r.userId === currentUserId) ||
        (myEntry && r.entryId === myEntry.id),
    );

  const openNewForm = (prefillMe = true) => {
    setPayFormTarget(null);
    setEditingEntry(null);
    setNameInput(prefillMe ? currentUserName || "" : "");
    setAmountInput(
      isContribution && list.suggestedAmount ? String(list.suggestedAmount) : "",
    );
    setStatusInput(isAttendance ? "paid" : "pending");
    setNoteInput("");
    setFormOpen(true);
  };

  const openEditForm = (entry: ChatListEntry) => {
    setPayFormTarget(null);
    setEditingEntry(entry);
    setNameInput(entry.name);
    setAmountInput(entry.amount && entry.amount > 0 ? String(entry.amount) : "");
    setStatusInput(entry.status);
    setNoteInput(entry.note || "");
    setFormOpen(true);
  };

  const openPayFormFor = (rec: IkibinaMemberPeriodRecord) => {
    if (!selectedPeriodSummary) return;
    setFormOpen(false);
    setPayFormTarget({
      periodId: selectedPeriodSummary.period.id,
      periodLabel: selectedPeriodSummary.period.label,
      entryId: rec.entryId,
      userId: rec.userId,
      memberName: rec.memberName,
      remaining: rec.outstandingBalance,
    });
    setPayAmountInput(
      String(rec.outstandingBalance > 0 ? rec.outstandingBalance : rec.expectedAmount),
    );
    setPayRefInput("");
    setPayProofInput("");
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
      showToast("Only the list creator or group admin can manage other participants.");
      return;
    }

    const digits = amountInput.replace(/[^\d.]/g, "");
    const parsedAmount = digits ? Math.round(Number(digits)) : undefined;
    setSubmitting(true);
    try {
      await onUpsertEntry({
        entryId: editingEntry?.id ?? createListEntryId(),
        name: cleanName,
        userId: editingEntry?.userId ?? (isSelfEntry ? currentUserId : undefined),
        avatarUrl: isSelfEntry
          ? currentUserAvatarUrl || editingEntry?.avatarUrl
          : editingEntry?.avatarUrl,
        amount:
          isContribution && parsedAmount && Number.isFinite(parsedAmount) && parsedAmount > 0
            ? parsedAmount
            : undefined,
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

  const handleSubmitPayment = async () => {
    if (!payFormTarget || !onSubmitPayment || submitting) return;
    const digits = payAmountInput.replace(/[^\d]/g, "");
    const amount = digits ? Math.round(Number(digits)) : 0;
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Enter a valid payment amount.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitPayment({
        periodId: payFormTarget.periodId,
        entryId: payFormTarget.entryId,
        userId: payFormTarget.userId,
        memberName: payFormTarget.memberName,
        amount,
        reference: payRefInput.trim() || undefined,
        proofNote: payProofInput.trim() || undefined,
        actorName: currentUserName,
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      setPayFormTarget(null);
      showToast("Payment submitted for verification");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (
    paymentId: string,
    decision: "paid" | "verification" | "rejected",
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
        decision === "paid"
          ? "Payment verified and added to totals"
          : decision === "rejected"
            ? "Payment rejected"
            : "Marked under verification",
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

  const paidLabel = statusLabelForMode(list.mode, "paid");
  const pendingLabel = statusLabelForMode(list.mode, "pending");
  const declinedLabel = statusLabelForMode(list.mode, "declined");

  const periodLabelById = new Map(
    (list.periods ?? []).map((p) => [p.id, p.label]),
  );

  const pendingReviewCount = allPaymentsChrono.filter(
    (p) => p.status === "submitted" || p.status === "verification",
  ).length;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close list"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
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
                {isIkibina && list.ikibina
                  ? ` · ${ikibinaFrequencyLabel(list.ikibina.frequency)} · ${formatListAmountOrZero(list.ikibina.amountPerMember, list.currency)}`
                  : ""}
                {list.createdByName ? ` · By ${list.createdByName}` : ""}
              </Text>
            </View>
            <View style={styles.headerActions}>
              {perms.canManageSettings && onOpenSettings ? (
                <Pressable
                  onPress={() => onOpenSettings(list)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit list settings"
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
                onPress={() =>
                  void handleCopyText(formatChatListSummaryText(list), "Summary")
                }
                accessibilityRole="button"
                accessibilityLabel="Copy list summary"
                style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons
                  name="copy-outline"
                  size={18}
                  color={colors.foreground}
                />
              </Pressable>
              <Pressable
                onPress={() => void handleShareSummary()}
                accessibilityRole="button"
                accessibilityLabel="Share list summary"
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
                { backgroundColor: "rgba(22, 163, 74, 0.14)" },
              ]}
            >
              <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
              <Text style={[styles.toastText, { color: "#16A34A" }]}>
                {toastText}
              </Text>
            </View>
          ) : null}

          {/* Ikibina Top Tabs: Overview vs Payments & Verification */}
          {isIkibina ? (
            <View style={[styles.tabRow, { borderBottomColor: colors.border }]}>
              {(
                [
                  { id: "overview" as const, label: "Overview & Members" },
                  {
                    id: "payments" as const,
                    label:
                      pendingReviewCount > 0
                        ? `Payments (${pendingReviewCount})`
                        : "Payment History",
                  },
                ]
              ).map((tab) => {
                const active = ikibinaTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setIkibinaTab(tab.id)}
                    style={[
                      styles.tabBtn,
                      active && {
                        borderBottomWidth: 2,
                        borderBottomColor: colors.primary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        {
                          color: active
                            ? colors.primary
                            : colors.mutedForeground,
                        },
                      ]}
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
            {/* ==================== IKIBINA MODE ==================== */}
            {isIkibina && dashboard ? (
              ikibinaTab === "overview" ? (
                <>
                  {/* Compact 3-Column Summary Card */}
                  <View
                    style={[
                      styles.kpiCard,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.periodBadgeRow}>
                      <Text
                        style={[
                          styles.periodBadgeText,
                          { color: colors.foreground },
                        ]}
                      >
                        {selectedPeriodSummary?.period.label ??
                          dashboard.currentPeriodLabel}
                      </Text>
                      <Text
                        style={[
                          styles.dueText,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Due{" "}
                        {formatShortIsoDate(
                          selectedPeriodSummary?.period.dueDate ??
                            dashboard.currentPeriodDueDate,
                        )}
                      </Text>
                    </View>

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
                          style={[styles.kpiValueSm, { color: "#15803D" }]}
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
                          Expected
                        </Text>
                        <Text
                          style={[
                            styles.kpiValueSm,
                            { color: colors.foreground },
                          ]}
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
                          Balance
                        </Text>
                        <Text
                          style={[styles.kpiValueSm, { color: "#B45309" }]}
                          numberOfLines={1}
                        >
                          {formatListAmountOrZero(
                            selectedPeriodSummary?.totalOutstanding ??
                              dashboard.totalOutstanding,
                            list.currency,
                          )}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.kpiBarWrap}>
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
                                (selectedPeriodSummary?.progressPercent ?? 0) >=
                                100
                                  ? "#16A34A"
                                  : colors.primary,
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.kpiPct,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {selectedPeriodSummary?.paidMembersCount ??
                          dashboard.paidMembersCount}
                        /
                        {selectedPeriodSummary?.totalMembersCount ??
                          dashboard.totalMembersCount}{" "}
                        paid
                        {(selectedPeriodSummary?.awaitingVerificationCount ??
                          dashboard.awaitingVerificationCount) > 0
                          ? ` · ${selectedPeriodSummary?.awaitingVerificationCount ?? dashboard.awaitingVerificationCount} awaiting verification`
                          : ""}
                        {selectedPeriodSummary?.period.payoutRecipientName
                          ? ` · Turn: ${selectedPeriodSummary.period.payoutRecipientName}`
                          : ""}
                      </Text>
                    </View>
                  </View>

                  {/* Compact Payment Info & Rules Strip */}
                  {list.paymentDetails ||
                  list.ikibina?.rules ||
                  list.ikibina?.paymentDeadline ? (
                    <View
                      style={[
                        styles.paymentDetailsCard,
                        {
                          backgroundColor: colors.background,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.accountRow}>
                        <Pressable
                          onPress={() => setInfoExpanded((v) => !v)}
                          style={{ flex: 1, gap: 1 }}
                        >
                          <Text
                            style={[
                              styles.paymentMethodTitle,
                              { color: colors.foreground },
                            ]}
                            numberOfLines={1}
                          >
                            {list.paymentDetails
                              ? `${list.paymentDetails.provider} · ${list.paymentDetails.accountNumber}`
                              : "Rules & deadline"}
                          </Text>
                          <Text
                            style={[
                              styles.accountHolderText,
                              { color: colors.mutedForeground },
                            ]}
                            numberOfLines={1}
                          >
                            {list.paymentDetails
                              ? list.paymentDetails.accountHolderName
                              : list.ikibina?.paymentDeadline ||
                                list.ikibina?.rules}
                            {list.ikibina?.rules || list.paymentDetails?.branch
                              ? infoExpanded
                                ? " · Hide details"
                                : " · More"
                              : ""}
                          </Text>
                        </Pressable>
                        {list.paymentDetails ? (
                          <Pressable
                            onPress={() =>
                              void handleCopyText(
                                list.paymentDetails!.accountNumber,
                                "Account number",
                              )
                            }
                            style={[
                              styles.copyAccountBtn,
                              { backgroundColor: colors.primary },
                            ]}
                          >
                            <Ionicons name="copy" size={12} color="#FFFFFF" />
                            <Text style={styles.copyAccountText}>Copy</Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {infoExpanded ? (
                        <View
                          style={{
                            paddingTop: 6,
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.border,
                            gap: 4,
                          }}
                        >
                          {list.paymentDetails?.branch ? (
                            <Text
                              style={[
                                styles.rulesText,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              Branch: {list.paymentDetails.branch}
                            </Text>
                          ) : null}
                          {list.ikibina?.paymentDeadline ? (
                            <Text
                              style={[
                                styles.rulesText,
                                { color: colors.foreground },
                              ]}
                            >
                              Deadline: {list.ikibina.paymentDeadline}
                            </Text>
                          ) : null}
                          {list.ikibina?.rules ? (
                            <Text
                              style={[
                                styles.rulesText,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              {list.ikibina.rules}
                            </Text>
                          ) : null}
                          {list.paymentDetails ? (
                            <Pressable
                              onPress={() =>
                                void handleCopyText(
                                  formatPaymentDetailsCopyText(
                                    list.paymentDetails!,
                                    list.currency,
                                  ),
                                  "Payment details",
                                )
                              }
                            >
                              <Text
                                style={[
                                  styles.copySmallText,
                                  { color: colors.primary, marginTop: 2 },
                                ]}
                              >
                                Copy full payment details
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {/* Contribution Periods Selector (only shown if >1 period or Admin can open next) */}
                  {(list.resolvedPeriods?.length ?? 0) > 1 ||
                  (perms.canManageSettings && onOpenNextPeriod) ? (
                    <View style={styles.periodSection}>
                      <View style={styles.periodSectionHeader}>
                        <Text
                          style={[
                            styles.sectionHeading,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Periods ({list.resolvedPeriods?.length ?? 1})
                        </Text>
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
                              New period
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.filterRow}
                      >
                        {[...(list.resolvedPeriods ?? [])].reverse().map((ps) => {
                          const active =
                            ps.period.id === selectedPeriodSummary?.period.id;
                          return (
                            <Pressable
                              key={ps.period.id}
                              onPress={() => setSelectedPeriodId(ps.period.id)}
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
                                      ? "#FFFFFF"
                                      : colors.foreground,
                                  },
                                ]}
                              >
                                {ps.period.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>
                  ) : null}

                  {/* Inline Payment Submission Form (supports partial & late payments) */}
                  {payFormTarget ? (
                    <View
                      style={[
                        styles.formCard,
                        {
                          backgroundColor: colors.background,
                          borderColor: colors.primary,
                        },
                      ]}
                    >
                      <View style={styles.formHeader}>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[styles.formTitle, { color: colors.foreground }]}
                          >
                            Submit payment · {payFormTarget.memberName}
                          </Text>
                          <Text
                            style={[
                              styles.formSub,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            {payFormTarget.periodLabel} · Partial & late payments supported
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => setPayFormTarget(null)}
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

                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.fieldLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Amount paid ({list.currency})
                        </Text>
                        <TextInput
                          value={payAmountInput}
                          onChangeText={(t) =>
                            setPayAmountInput(t.replace(/[^\d]/g, ""))
                          }
                          placeholder={`e.g. ${payFormTarget.remaining || list.ikibina?.amountPerMember || 10000}`}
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
                      </View>

                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.fieldLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Payment reference (MoMo TXN ID / Bank ref)
                        </Text>
                        <TextInput
                          value={payRefInput}
                          onChangeText={setPayRefInput}
                          placeholder="e.g. MP261206.1422.A12345"
                          placeholderTextColor={colors.mutedForeground}
                          maxLength={80}
                          style={[
                            styles.input,
                            {
                              color: colors.foreground,
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                          ]}
                        />
                      </View>

                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.fieldLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Proof note or receipt link (optional)
                        </Text>
                        <TextInput
                          value={payProofInput}
                          onChangeText={setPayProofInput}
                          placeholder="e.g. Paid from 0788... / receipt link"
                          placeholderTextColor={colors.mutedForeground}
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
                      </View>

                      <Pressable
                        disabled={!payAmountInput.trim() || submitting}
                        onPress={() => void handleSubmitPayment()}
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
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Ionicons
                              name="paper-plane-outline"
                              size={16}
                              color="#FFFFFF"
                            />
                            <Text style={styles.saveBtnText}>
                              Submit for Treasurer verification
                            </Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  ) : null}

                  {/* Add / Edit Participant Form (Creator / Admin only, or self-join) */}
                  {formOpen ? (
                    <View
                      style={[
                        styles.formCard,
                        {
                          backgroundColor: colors.background,
                          borderColor: colors.primary,
                        },
                      ]}
                    >
                      <View style={styles.formHeader}>
                        <Text
                          style={[styles.formTitle, { color: colors.foreground }]}
                        >
                          {editingEntry
                            ? `Manage ${editingEntry.name}`
                            : "Add participant"}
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

                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.fieldLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Participant name
                        </Text>
                        <TextInput
                          value={nameInput}
                          onChangeText={setNameInput}
                          placeholder="Full name"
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
                      </View>

                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.fieldLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Note (optional)
                        </Text>
                        <TextInput
                          value={noteInput}
                          onChangeText={setNoteInput}
                          placeholder="Phone or member note"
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
                      </View>

                      {/* Treasurer Role Assignment (Admin / Creator only) */}
                      {editingEntry?.userId &&
                      perms.canManageSettings &&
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
                            size={17}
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
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <>
                              <Ionicons
                                name="checkmark"
                                size={17}
                                color="#FFFFFF"
                              />
                              <Text style={styles.saveBtnText}>
                                {editingEntry
                                  ? "Save participant"
                                  : "Add participant"}
                              </Text>
                            </>
                          )}
                        </Pressable>
                      </View>
                    </View>
                  ) : null}

                  {/* Status Filter Chips (shown only when > 4 members to keep UI clean) */}
                  {(selectedPeriodSummary?.records.length ?? 0) > 4 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.filterRow}
                    >
                      {(
                        [
                          "all",
                          "paid",
                          "submitted",
                          "verification",
                          "pending",
                          "overdue",
                          "rejected",
                        ] as const
                      ).map((st) => {
                        const active = ikibinaFilter === st;
                        const label =
                          st === "all"
                            ? `All (${selectedPeriodSummary?.records.length ?? 0})`
                            : ikibinaStatusLabel(st);
                        return (
                          <Pressable
                            key={st}
                            onPress={() => setIkibinaFilter(st)}
                            style={[
                              styles.filterChip,
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : colors.secondary,
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.filterChipText,
                                { color: active ? "#FFFFFF" : colors.foreground },
                              ]}
                            >
                              {label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  {/* Ikibina Member Records */}
                  {filteredIkibinaRecords.length === 0 ? (
                    <View style={styles.emptyWrap}>
                      <Ionicons
                        name="people-outline"
                        size={28}
                        color={colors.mutedForeground}
                      />
                      <Text
                        style={[styles.emptyTitle, { color: colors.foreground }]}
                      >
                        No matching participants
                      </Text>
                    </View>
                  ) : (
                    <View
                      style={[styles.listBox, { borderColor: colors.border }]}
                    >
                      {filteredIkibinaRecords.map((rec, idx) => {
                        const entry = list.entries.find(
                          (e) => e.id === rec.entryId,
                        );
                        const isMe = Boolean(
                          (currentUserId && rec.userId === currentUserId) ||
                            (myEntry && rec.entryId === myEntry.id),
                        );
                        const isTreas = Boolean(
                          rec.userId && list.treasurerIds?.includes(rec.userId),
                        );
                        const avatarUri =
                          (isMe ? currentUserAvatarUrl : undefined) ||
                          resolveAvatar?.(rec.userId) ||
                          rec.avatarUrl;
                        const badge = statusBadgeColors(rec.status);
                        const canPay =
                          rec.outstandingBalance > 0 &&
                          (isMe || perms.canManageParticipants);

                        return (
                          <View
                            key={rec.entryId}
                            style={[
                              styles.memberRow,
                              idx > 0 && {
                                borderTopWidth: StyleSheet.hairlineWidth,
                                borderTopColor: colors.border,
                              },
                            ]}
                          >
                            {avatarUri ? (
                              <Image
                                source={{ uri: avatarUri }}
                                style={styles.avatar}
                              />
                            ) : (
                              <View
                                style={[
                                  styles.avatarFallback,
                                  { backgroundColor: `${colors.primary}18` },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.avatarInitial,
                                    { color: colors.primary },
                                  ]}
                                >
                                  {initialsOf(rec.memberName)}
                                </Text>
                              </View>
                            )}

                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <View style={styles.nameBadgeRow}>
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
                                Paid{" "}
                                {formatListAmountOrZero(
                                  rec.verifiedPaidAmount,
                                  list.currency,
                                )}{" "}
                                /{" "}
                                {formatListAmountOrZero(
                                  rec.expectedAmount,
                                  list.currency,
                                )}
                                {rec.outstandingBalance > 0
                                  ? ` · Bal ${formatListAmountOrZero(rec.outstandingBalance, list.currency)}`
                                  : ""}
                              </Text>
                              {rec.pendingSubmittedAmount > 0 ? (
                                <Text
                                  style={[
                                    styles.memberPendingNote,
                                    { color: "#1D4ED8" },
                                  ]}
                                >
                                  {formatListAmountOrZero(
                                    rec.pendingSubmittedAmount,
                                    list.currency,
                                  )}{" "}
                                  awaiting verification
                                </Text>
                              ) : null}
                            </View>

                            <View style={styles.memberRightCol}>
                              <View
                                style={[
                                  styles.statusPill,
                                  { backgroundColor: badge.bg },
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
                                >
                                  {ikibinaStatusLabel(rec.status)}
                                </Text>
                              </View>
                              <View style={styles.memberMiniActions}>
                                {canPay ? (
                                  <Pressable
                                    onPress={() => openPayFormFor(rec)}
                                    style={[
                                      styles.miniActionBtn,
                                      { backgroundColor: `${colors.primary}18` },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.miniActionText,
                                        { color: colors.primary },
                                      ]}
                                    >
                                      Pay
                                    </Text>
                                  </Pressable>
                                ) : null}
                                {entry && perms.canManageParticipants ? (
                                  <Pressable
                                    onPress={() => openEditForm(entry)}
                                    hitSlop={6}
                                    style={[
                                      styles.miniIconBtn,
                                      { backgroundColor: colors.secondary },
                                    ]}
                                    accessibilityLabel={`Edit ${entry.name}`}
                                  >
                                    <Ionicons
                                      name="create-outline"
                                      size={14}
                                      color={colors.foreground}
                                    />
                                  </Pressable>
                                ) : null}
                              </View>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </>
              ) : (
                /* ==================== IKIBINA PAYMENTS & VERIFICATION TAB ==================== */
                <>
                  <View style={styles.segmentRow}>
                    {(
                      [
                        {
                          id: "pending" as const,
                          label: `Awaiting Verification (${pendingReviewCount})`,
                        },
                        {
                          id: "all" as const,
                          label: `All History (${allPaymentsChrono.length})`,
                        },
                      ]
                    ).map((opt) => {
                      const active = paymentsViewFilter === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => setPaymentsViewFilter(opt.id)}
                          style={[
                            styles.segmentBtn,
                            {
                              backgroundColor: active
                                ? colors.primary
                                : colors.secondary,
                              borderColor: active ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              { color: active ? "#FFFFFF" : colors.foreground },
                            ]}
                            numberOfLines={1}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {displayedPayments.length === 0 ? (
                    <View style={styles.emptyWrap}>
                      <Ionicons
                        name="receipt-outline"
                        size={28}
                        color={colors.mutedForeground}
                      />
                      <Text
                        style={[styles.emptyTitle, { color: colors.foreground }]}
                      >
                        {paymentsViewFilter === "pending"
                          ? "No payments awaiting verification"
                          : "No payment submissions yet"}
                      </Text>
                      <Text
                        style={[
                          styles.emptyHint,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {perms.canVerifyPayments
                          ? "Member payment confirmations will appear here for Treasurer approval."
                          : "Submit a payment from the Overview tab to see your receipt history here."}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.paymentsStack}>
                      {displayedPayments.map((pm) => {
                        const badge = statusBadgeColors(pm.status);
                        const canAct =
                          perms.canVerifyPayments &&
                          (pm.status === "submitted" ||
                            pm.status === "verification");
                        const isRejecting = rejectingPaymentId === pm.id;
                        return (
                          <View
                            key={pm.id}
                            style={[
                              styles.paymentCard,
                              {
                                backgroundColor: colors.background,
                                borderColor: colors.border,
                              },
                            ]}
                          >
                            <View style={styles.paymentCardTop}>
                              <View style={{ flex: 1, gap: 2 }}>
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
                                  {periodLabelById.get(pm.periodId) ?? pm.periodId}
                                </Text>
                              </View>
                              <View
                                style={[
                                  styles.statusPill,
                                  { backgroundColor: badge.bg },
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
                                >
                                  {ikibinaStatusLabel(pm.status)}
                                </Text>
                              </View>
                            </View>

                            {pm.reference ? (
                              <Text
                                style={[
                                  styles.paymentMeta,
                                  { color: colors.foreground },
                                ]}
                              >
                                Ref: {pm.reference}
                              </Text>
                            ) : null}
                            {pm.proofNote ? (
                              <Text
                                style={[
                                  styles.paymentMeta,
                                  { color: colors.mutedForeground },
                                ]}
                              >
                                Proof: {pm.proofNote}
                              </Text>
                            ) : null}
                            {pm.rejectionReason ? (
                              <Text
                                style={[
                                  styles.paymentMeta,
                                  { color: "#DC2626" },
                                ]}
                              >
                                Rejected: {pm.rejectionReason}
                              </Text>
                            ) : null}
                            {pm.reviewedByName ? (
                              <Text
                                style={[
                                  styles.paymentReviewer,
                                  { color: colors.mutedForeground },
                                ]}
                              >
                                {pm.status === "paid"
                                  ? `Verified by ${pm.reviewedByName}`
                                  : pm.status === "rejected"
                                    ? `Rejected by ${pm.reviewedByName}`
                                    : `Reviewed by ${pm.reviewedByName}`}
                              </Text>
                            ) : null}

                            {canAct ? (
                              isRejecting ? (
                                <View style={styles.rejectBox}>
                                  <TextInput
                                    value={rejectReasonInput}
                                    onChangeText={setRejectReasonInput}
                                    placeholder="Reason for rejection (optional)"
                                    placeholderTextColor={colors.mutedForeground}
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
                                        { backgroundColor: colors.secondary },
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
                                        void handleReview(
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
                                        Confirm reject
                                      </Text>
                                    </Pressable>
                                  </View>
                                </View>
                              ) : (
                                <View style={styles.reviewActionRow}>
                                  <Pressable
                                    disabled={submitting}
                                    onPress={() => void handleReview(pm.id, "paid")}
                                    style={[
                                      styles.reviewBtn,
                                      { backgroundColor: "#16A34A" },
                                    ]}
                                  >
                                    <Ionicons
                                      name="checkmark"
                                      size={15}
                                      color="#FFFFFF"
                                    />
                                    <Text
                                      style={[
                                        styles.reviewBtnText,
                                        { color: "#FFFFFF" },
                                      ]}
                                    >
                                      Verify
                                    </Text>
                                  </Pressable>
                                  {pm.status === "submitted" ? (
                                    <Pressable
                                      disabled={submitting}
                                      onPress={() =>
                                        void handleReview(pm.id, "verification")
                                      }
                                      style={[
                                        styles.reviewBtn,
                                        {
                                          backgroundColor:
                                            "rgba(124, 58, 237, 0.14)",
                                        },
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.reviewBtnText,
                                          { color: "#6D28D9" },
                                        ]}
                                      >
                                        Reviewing
                                      </Text>
                                    </Pressable>
                                  ) : null}
                                  <Pressable
                                    disabled={submitting}
                                    onPress={() => {
                                      setRejectingPaymentId(pm.id);
                                      setRejectReasonInput("");
                                    }}
                                    style={[
                                      styles.reviewBtn,
                                      {
                                        backgroundColor:
                                          "rgba(220, 38, 38, 0.14)",
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.reviewBtnText,
                                        { color: "#DC2626" },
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
                  )}
                </>
              )
            ) : (
              /* ==================== ATTENDANCE & LEGACY CONTRIBUTION MODE ==================== */
              <>
                <View
                  style={[
                    styles.kpiCard,
                    {
                      backgroundColor: colors.secondary,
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
                          style={[styles.kpiValue, { color: "#16A34A" }]}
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
                          style={[styles.kpiValue, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {list.remainingBalance === 0 && list.totalCollected > 0
                            ? "Settled ✓"
                            : formatListAmountOrZero(
                                list.remainingBalance,
                                list.currency,
                              )}
                        </Text>
                      </View>
                    </View>
                  ) : isAttendance ? (
                    <View style={styles.kpiRow}>
                      <View style={styles.kpiCol}>
                        <Text
                          style={[
                            styles.kpiLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Present
                        </Text>
                        <Text style={[styles.kpiValue, { color: "#16A34A" }]}>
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
                          Absent
                        </Text>
                        <Text style={[styles.kpiValue, { color: "#DC2626" }]}>
                          {list.declinedCount}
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
                          Excused
                        </Text>
                        <Text style={[styles.kpiValue, { color: "#D97706" }]}>
                          {list.pendingCount}
                        </Text>
                      </View>
                    </View>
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
                        <Text style={[styles.kpiValue, { color: "#16A34A" }]}>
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
                        <Text style={[styles.kpiValue, { color: "#D97706" }]}>
                          {list.pendingCount}
                        </Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.kpiBarWrap}>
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
                                ? "#16A34A"
                                : colors.primary,
                          },
                        ]}
                      />
                    </View>
                    <Text
                      style={[styles.kpiPct, { color: colors.mutedForeground }]}
                    >
                      {list.progressPercent}% · {list.entries.length} participants
                    </Text>
                  </View>
                </View>

                {/* Optional Bank / Mobile Money Details Strip for Contribution Lists */}
                {isContribution && list.paymentDetails ? (
                  <View
                    style={[
                      styles.paymentDetailsCard,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.accountRow}>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text
                          style={[
                            styles.paymentMethodTitle,
                            { color: colors.foreground },
                          ]}
                          numberOfLines={1}
                        >
                          {list.paymentDetails.provider} ·{" "}
                          {list.paymentDetails.accountNumber}
                        </Text>
                        <Text
                          style={[
                            styles.accountHolderText,
                            { color: colors.mutedForeground },
                          ]}
                          numberOfLines={1}
                        >
                          {list.paymentDetails.accountHolderName}
                          {list.paymentDetails.branch
                            ? ` · ${list.paymentDetails.branch}`
                            : ""}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() =>
                          void handleCopyText(
                            list.paymentDetails!.accountNumber,
                            "Account number",
                          )
                        }
                        style={[
                          styles.copyAccountBtn,
                          { backgroundColor: colors.primary },
                        ]}
                      >
                        <Ionicons name="copy" size={12} color="#FFFFFF" />
                        <Text style={styles.copyAccountText}>Copy</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {/* Add / Edit Entry Form */}
                {formOpen ? (
                  <View
                    style={[
                      styles.formCard,
                      {
                        backgroundColor: colors.background,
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

                    <View style={styles.fieldGroup}>
                      <Text
                        style={[
                          styles.fieldLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Name
                      </Text>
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
                    </View>

                    {isContribution ? (
                      <View style={styles.fieldGroup}>
                        <Text
                          style={[
                            styles.fieldLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Amount ({list.currency})
                        </Text>
                        <TextInput
                          value={amountInput}
                          onChangeText={(t) =>
                            setAmountInput(t.replace(/[^\d]/g, ""))
                          }
                          placeholder={`e.g. ${list.suggestedAmount || 10000}`}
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

                    <View style={styles.fieldGroup}>
                      <Text
                        style={[
                          styles.fieldLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Status
                      </Text>
                      <View style={styles.statusChoices}>
                        {(
                          isAttendance
                            ? [
                                {
                                  id: "paid" as const,
                                  label: "Present",
                                  icon: "checkmark-circle" as const,
                                  color: "#16A34A",
                                },
                                {
                                  id: "declined" as const,
                                  label: "Absent",
                                  icon: "close-circle" as const,
                                  color: "#DC2626",
                                },
                                {
                                  id: "pending" as const,
                                  label: "Excused",
                                  icon: "time-outline" as const,
                                  color: "#D97706",
                                },
                              ]
                            : [
                                {
                                  id: "paid" as const,
                                  label: paidLabel,
                                  icon: "checkmark-circle" as const,
                                  color: "#16A34A",
                                },
                                {
                                  id: "pending" as const,
                                  label: pendingLabel,
                                  icon: "time-outline" as const,
                                  color: "#D97706",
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
                                  backgroundColor: active
                                    ? `${opt.color}20`
                                    : colors.card,
                                  borderColor: active ? opt.color : colors.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name={opt.icon}
                                size={15}
                                color={active ? opt.color : colors.mutedForeground}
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
                    </View>

                    <View style={styles.fieldGroup}>
                      <Text
                        style={[
                          styles.fieldLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Note (optional)
                      </Text>
                      <TextInput
                        value={noteInput}
                        onChangeText={setNoteInput}
                        placeholder={
                          isAttendance
                            ? "e.g. Arriving 10m late, Travelling…"
                            : "Optional short note…"
                        }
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
                    </View>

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
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Ionicons
                              name="checkmark"
                              size={17}
                              color="#FFFFFF"
                            />
                            <Text style={styles.saveBtnText}>
                              {editingEntry ? "Save changes" : "Add to list"}
                            </Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {/* Filter Chips */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterRow}
                >
                  {(
                    [
                      { id: "all" as const, label: `All (${list.entries.length})` },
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
                      {
                        id: "pending" as const,
                        label: `${pendingLabel} (${list.pendingCount})`,
                      },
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
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            { color: active ? "#FFFFFF" : colors.foreground },
                          ]}
                        >
                          {tab.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Entries List */}
                {filteredEntries.length === 0 ? (
                  <View style={styles.emptyWrap}>
                    <Ionicons
                      name="list-outline"
                      size={30}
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
                        currentUserId && entry.userId === currentUserId,
                      );
                      const canEditThis = perms.canEditEntry(entry) || isMe;
                      const avatarUri =
                        (isMe ? currentUserAvatarUrl : undefined) ||
                        resolveAvatar?.(entry.userId) ||
                        entry.avatarUrl;
                      const pillColor = isPaid
                        ? "#15803D"
                        : isDeclined
                          ? "#DC2626"
                          : "#B45309";
                      const pillBg = isPaid
                        ? "rgba(22, 163, 74, 0.14)"
                        : isDeclined
                          ? "rgba(220, 38, 38, 0.14)"
                          : "rgba(245, 158, 11, 0.14)";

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
                          <Pressable
                            disabled={!canEditThis}
                            onPress={() => openEditForm(entry)}
                            style={styles.entryMainPress}
                          >
                            {avatarUri ? (
                              <Image
                                source={{ uri: avatarUri }}
                                style={styles.avatar}
                              />
                            ) : (
                              <View
                                style={[
                                  styles.avatarFallback,
                                  { backgroundColor: `${colors.primary}18` },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.avatarInitial,
                                    { color: colors.primary },
                                  ]}
                                >
                                  {initialsOf(entry.name)}
                                </Text>
                              </View>
                            )}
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
                                  {formatListAmount(entry.amount, list.currency)}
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
                              {statusLabelForMode(list.mode, entry.status)}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                )}
              </>
            )}
          </ScrollView>

          {/* Footer Action Bar (Respects Permissions) */}
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            {isIkibina ? (
              <View style={styles.footerRow}>
                {myPeriodRecord && myPeriodRecord.outstandingBalance > 0 ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => {
                      setIkibinaTab("overview");
                      openPayFormFor(myPeriodRecord);
                    }}
                    style={[
                      styles.footerPrimaryBtn,
                      { backgroundColor: colors.primary },
                    ]}
                  >
                    <Ionicons
                      name="wallet-outline"
                      size={17}
                      color="#FFFFFF"
                    />
                    <Text style={styles.footerPrimaryText}>Submit payment</Text>
                  </Pressable>
                ) : !myEntry ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => {
                      setIkibinaTab("overview");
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
                      color="#FFFFFF"
                    />
                    <Text style={styles.footerPrimaryText}>Join group</Text>
                  </Pressable>
                ) : null}

                {perms.canManageParticipants ? (
                  <Pressable
                    disabled={busy || submitting}
                    onPress={() => {
                      setIkibinaTab("overview");
                      openNewForm(false);
                    }}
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
                    color="#FFFFFF"
                  />
                  <Text style={styles.footerPrimaryText}>
                    {myEntry
                      ? isAttendance
                        ? "Update my attendance"
                        : "Update my entry"
                      : isAttendance
                        ? "Mark my attendance"
                        : "Add me to list"}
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
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.52)",
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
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
  tabRow: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    gap: 16,
  },
  tabBtn: {
    paddingVertical: 10,
  },
  tabText: {
    fontSize: 13.5,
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
  periodBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  periodBadgeText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  dueText: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  kpiTile: {
    width: "48%",
    flexGrow: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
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
    height: 30,
  },
  kpiLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  kpiValue: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  kpiValueSm: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  kpiBarWrap: {
    gap: 5,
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
  kpiPct: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  personalCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  personalTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  personalSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  payNowBtn: {
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  payNowText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  paymentDetailsCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  paymentDetailsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  paymentMethodBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  paymentMethodTitle: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
  },
  copySmallBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 28,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copySmallText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  accountRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  accountNumText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  accountHolderText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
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
  addPaymentDetailsPrompt: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    paddingVertical: 10,
  },
  addPaymentDetailsText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  rulesBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 11,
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
  periodSection: {
    gap: 7,
  },
  periodSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionHeading: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  nextPeriodBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 9,
    height: 26,
    borderRadius: 999,
  },
  nextPeriodText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  formCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 14,
    gap: 11,
  },
  formHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  formTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  formSub: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  cancelLink: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  fieldGroup: {
    gap: 5,
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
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
    marginTop: 4,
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
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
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
  segmentRow: {
    flexDirection: "row",
    gap: 8,
  },
  segmentBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  segmentText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  listBox: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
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
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  nameBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  memberName: {
    fontSize: 14,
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
  memberPendingNote: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  memberRightCol: {
    alignItems: "flex-end",
    gap: 5,
  },
  memberMiniActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  miniActionBtn: {
    paddingHorizontal: 9,
    height: 24,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  miniActionText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  miniIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  paymentsStack: {
    gap: 10,
  },
  paymentCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  paymentCardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  paymentMeta: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  paymentReviewer: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
  rejectBox: {
    gap: 8,
    marginTop: 4,
  },
  reviewActionRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  reviewBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  reviewBtnText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 26,
    paddingHorizontal: 16,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  emptyHint: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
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
    height: 44,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  footerPrimaryText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  footerSecondaryBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 13,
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
