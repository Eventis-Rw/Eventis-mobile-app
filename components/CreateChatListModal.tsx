import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  BlurredSheetModal,
  BlurredSheetSurface,
  useAppBlurTarget,
} from "@/components/BlurredSheet";
import { ChatDatePicker } from "@/components/ChatDatePicker";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import type { ChatGroupMember } from "@/services/chatService";
import {
  addDaysIsoDate,
  attendanceLabelsOf,
  formatListAmount,
  parseIsoDate,
  RWANDA_BANK_DIGIT_HINTS,
  todayIsoDate,
  validateRwandaPaymentDetails,
  type ChatListEntryStatus,
  type CreateChatListInput,
  type IkibinaFrequency,
  type ListPaymentDetails,
  type ListPaymentMethod,
  type ResolvedChatList,
  type RwandaMobileAccountKind,
  type UpdateChatListSettingsInput,
} from "@/utils/chatLists";

type ModalCategory = "contribution" | "ikibina" | "attendance";

const ATTENDANCE_LABEL_PRESETS: Array<{
  positive: string;
  negative: string;
}> = [
  { positive: "Present", negative: "Absent" },
  { positive: "Available", negative: "Not available" },
  { positive: "True", negative: "False" },
];

const FREQUENCIES: Array<{ id: IkibinaFrequency; label: string }> = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
];
const WEEKDAY_OPTIONS: Array<{ dow: number; short: string; full: string }> = [
  { dow: 1, short: "Mon", full: "Monday" },
  { dow: 2, short: "Tue", full: "Tuesday" },
  { dow: 3, short: "Wed", full: "Wednesday" },
  { dow: 4, short: "Thu", full: "Thursday" },
  { dow: 5, short: "Fri", full: "Friday" },
  { dow: 6, short: "Sat", full: "Saturday" },
  { dow: 0, short: "Sun", full: "Sunday" },
];
const MONTH_WEEK_OPTIONS = ["1st", "2nd", "3rd", "4th", "Last"] as const;

function alignWeeklyStartDate(targetDow: number, now: Date = new Date()): string {
  const today = parseIsoDate(todayIsoDate(now)) ?? now;
  const currentDow = today.getUTCDay();
  const daysUntilDue = (targetDow - currentDow + 7) % 7;
  // Week 1 starts 6 days before the upcoming target weekday so it closes on that exact day
  const dueOffset = daysUntilDue === 0 ? 0 : daysUntilDue;
  return addDaysIsoDate(dueOffset - 6, now);
}
const MTN_LOGO = require("@/assets/images/mtn-logo.png");
const AIRTEL_LOGO = require("@/assets/images/airtel-logo.png");

const PAYMENT_METHODS: Array<{ id: ListPaymentMethod; label: string }> = [
  { id: "mobile_money", label: "Mobile Money" },
  { id: "bank_account", label: "Bank" },
];
const RWANDA_BANKS = [
  "Bank of Kigali",
  "Equity Bank",
  "I&M Bank",
  "BPR Bank",
  "Access Bank",
  "NCBA Bank",
];

const CATEGORIES: Array<{
  id: ModalCategory;
  label: string;
  hint: string;
  accent: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    id: "contribution",
    label: "Contribution",
    hint: "Collect one-time funds from members",
    accent: "#16A34A",
    icon: "cash-outline",
  },
  {
    id: "ikibina",
    label: "Group Savings",
    hint: "Recurring group savings pool (Ikibina)",
    accent: "#2563EB",
    icon: "repeat-outline",
  },
  {
    id: "attendance",
    label: "Attendance",
    hint: "Track who is attending your event",
    accent: "#0D9488",
    icon: "people-outline",
  },
];

export interface CreateChatListModalProps {
  visible: boolean;
  editingList?: ResolvedChatList | null;
  focusSection?: "payment" | "general";
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  groupMembers?: ChatGroupMember[];
  onClose: () => void;
  onCreate: (input: CreateChatListInput) => Promise<void>;
  onSaveSettings?: (
    list: ResolvedChatList,
    patch: UpdateChatListSettingsInput,
  ) => Promise<void>;
}

function MemberChipAvatar({
  uri,
  initials,
  active,
  primaryColor,
  primaryInk,
  secondaryColor,
  foregroundColor,
}: {
  uri?: string;
  initials: string;
  active: boolean;
  primaryColor: string;
  primaryInk: string;
  secondaryColor: string;
  foregroundColor: string;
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
        style={styles.memberAvatar}
      />
    );
  }

  return (
    <View
      style={[
        styles.memberAvatarFallback,
        { backgroundColor: active ? primaryColor : secondaryColor },
      ]}
    >
      <Text
        style={[
          styles.memberInitials,
          { color: active ? primaryInk : foregroundColor },
        ]}
      >
        {initials}
      </Text>
    </View>
  );
}

/**
 * Polished bottom sheet for creating or editing Contribution, Group Savings,
 * and Attendance collaborative lists right inside the chat.
 */
export function CreateChatListModal({
  visible,
  editingList = null,
  focusSection = "general",
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  groupMembers = [],
  onClose,
  onCreate,
  onSaveSettings,
}: CreateChatListModalProps) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const blurTarget = useAppBlurTarget();
  const isEditing = Boolean(editingList);
  const isDark = colors.isDark;
  const primaryInk = colors.primaryForeground;
  const positiveInk = isDark ? "#4ADE80" : "#15803D";
  const positiveSoftBg = isDark
    ? "rgba(34, 197, 94, 0.18)"
    : "rgba(22, 163, 74, 0.14)";
  const negativeInk = isDark ? "#FCA5A5" : "#DC2626";
  const negativeSoftBg = isDark
    ? "rgba(248, 113, 113, 0.18)"
    : "rgba(220, 38, 38, 0.12)";
  const warningInk = isDark ? "#FCD34D" : "#B45309";
  const warningSoftBg = isDark
    ? "rgba(245, 184, 46, 0.18)"
    : "rgba(245, 158, 11, 0.16)";
  const placeholderColor = isDark
    ? "rgba(161, 161, 170, 0.46)"
    : "rgba(100, 116, 139, 0.44)";

  const [category, setCategory] = useState<ModalCategory | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState<string>("RWF");
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [membersManuallyEdited, setMembersManuallyEdited] = useState(false);
  const [manualNameInput, setManualNameInput] = useState("");
  const [manualNames, setManualNames] = useState<string[]>([]);
  const [memberAmounts, setMemberAmounts] = useState<Record<string, string>>(
    {},
  );
  const [myShares, setMyShares] = useState(1);
  const [memberShares, setMemberShares] = useState<Record<string, number>>({});

  const setPersonAmount = (key: string, value: string) => {
    const clean = value.replace(/[^\d]/g, "");
    setMemberAmounts((prev) => ({ ...prev, [key]: clean }));
  };

  const adjustPersonShares = (key: string, delta: number) => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setMemberShares((prev) => {
      const current = prev[key] ?? 1;
      const next = Math.max(1, Math.min(99, current + delta));
      return { ...prev, [key]: next };
    });
  };

  const selectableMembers = useMemo(() => {
    const seen = new Set<string>();
    return (groupMembers ?? []).filter((m) => {
      if (!m?.userId || !m.name?.trim()) return false;
      if (currentUserId && m.userId === currentUserId) return false;
      if (seen.has(m.userId)) return false;
      seen.add(m.userId);
      return true;
    });
  }, [groupMembers, currentUserId]);

  const toggleGroupMember = (userId: string) => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setMembersManuallyEdited(true);
    setSelectedMemberIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  };

  const allMembersSelected =
    selectableMembers.length > 0 &&
    selectableMembers.every((m) => selectedMemberIds.includes(m.userId));

  const toggleSelectAllMembers = () => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setMembersManuallyEdited(true);
    if (allMembersSelected) {
      setSelectedMemberIds([]);
    } else {
      setSelectedMemberIds(selectableMembers.map((m) => m.userId));
    }
  };

  const filteredGroupMembers = useMemo(() => {
    const q = manualNameInput.trim().toLowerCase();
    if (!q) return selectableMembers;
    return selectableMembers.filter((m) =>
      m.name.toLowerCase().includes(q),
    );
  }, [selectableMembers, manualNameInput]);

  const addManualName = () => {
    const clean = manualNameInput.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    // If the typed name exactly matches a group member, link & select them instead of duplicating
    const exactGroupMatch = selectableMembers.find(
      (m) => m.name.trim().toLowerCase() === key,
    );
    if (exactGroupMatch) {
      if (!selectedMemberIds.includes(exactGroupMatch.userId)) {
        toggleGroupMember(exactGroupMatch.userId);
      }
      setManualNameInput("");
      return;
    }
    const alreadyAdded = manualNames.some((n) => n.toLowerCase() === key);
    if (!alreadyAdded) {
      if (Platform.OS !== "web") {
        void Haptics.selectionAsync().catch(() => {});
      }
      setManualNames((prev) => [...prev, clean]);
    }
    setManualNameInput("");
  };

  const removeManualName = (nameToRemove: string) => {
    setManualNames((prev) => prev.filter((n) => n !== nameToRemove));
  };

  // Contribution-specific
  const [includeSelf, setIncludeSelf] = useState(true);
  const [myAmount, setMyAmount] = useState("");
  const [myStatus, setMyStatus] = useState<ChatListEntryStatus>("pending");

  // Attendance-specific (planned event date + customizable status names)
  const [eventDate, setEventDate] = useState(addDaysIsoDate(1));
  const [positiveLabel, setPositiveLabel] = useState("Present");
  const [negativeLabel, setNegativeLabel] = useState("Absent");

  // Group Savings core settings
  const [frequency, setFrequency] = useState<IkibinaFrequency>("monthly");
  const [weeklyDay, setWeeklyDay] = useState<number>(5); // Default Friday
  const [monthlyWeek, setMonthlyWeek] =
    useState<(typeof MONTH_WEEK_OPTIONS)[number]>("1st");
  const [monthlyDay, setMonthlyDay] = useState<number>(6); // Default Saturday
  const [amountPerMember, setAmountPerMember] = useState("");

  // Optional collapsible: Schedule, rules & payout rotation (Group Savings)
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [rules, setRules] = useState("");
  const [payoutRotationEnabled, setPayoutRotationEnabled] = useState(false);

  // Mandatory Bank / Mobile Money details (Contribution & Group Savings)
  const [paymentOpen, setPaymentOpen] = useState(true);
  const [paymentMethod, setPaymentMethod] =
    useState<ListPaymentMethod>("mobile_money");
  const [mobileAccountKind, setMobileAccountKind] =
    useState<RwandaMobileAccountKind>("phone");
  const [provider, setProvider] = useState("MTN MoMo");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [branch, setBranch] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    Keyboard.dismiss();
    setError("");
    setFocusedField(null);
    if (editingList) {
      const cat: ModalCategory =
        editingList.mode === "attendance"
          ? "attendance"
          : editingList.mode === "ikibina"
            ? "ikibina"
            : "contribution";
      setCategory(cat);
      setTitle(editingList.title);
      setDescription(editingList.description || "");
      setEventDate(editingList.eventDate || addDaysIsoDate(1));
      const editLabels = attendanceLabelsOf(editingList.attendanceLabels);
      setPositiveLabel(editLabels.positive);
      setNegativeLabel(editLabels.negative);
      setCurrency(editingList.currency || "RWF");
      setFrequency(editingList.ikibina?.frequency ?? "monthly");
      setAmountPerMember(
        editingList.ikibina?.amountPerMember
          ? String(editingList.ikibina.amountPerMember)
          : editingList.suggestedAmount
            ? String(editingList.suggestedAmount)
            : "",
      );
      setStartDate(editingList.ikibina?.startDate || todayIsoDate());
      const existingDue = editingList.ikibina?.paymentDeadline || "";
      const matchedDay = WEEKDAY_OPTIONS.find((d) =>
        existingDue.toLowerCase().includes(d.full.toLowerCase()),
      );
      if (matchedDay) {
        setWeeklyDay(matchedDay.dow);
        setMonthlyDay(matchedDay.dow);
      }
      const matchedWeek = MONTH_WEEK_OPTIONS.find((w) =>
        existingDue.toLowerCase().includes(w.toLowerCase()),
      );
      if (matchedWeek) setMonthlyWeek(matchedWeek);
      setRules(editingList.ikibina?.rules || "");
      setPayoutRotationEnabled(
        Boolean(editingList.ikibina?.payoutRotationEnabled),
      );
      setScheduleOpen(
        Boolean(
          editingList.ikibina?.rules ||
            editingList.ikibina?.payoutRotationEnabled,
        ),
      );
      const pd = editingList.paymentDetails;
      setPaymentOpen(true);
      setPaymentMethod(
        pd?.method === "bank_account" ? "bank_account" : "mobile_money",
      );
      const existingAcc = pd?.accountNumber || "";
      setMobileAccountKind(
        existingAcc &&
          (/[A-Za-z]/.test(existingAcc) || existingAcc.replace(/[^\d]/g, "").length !== 10)
          ? "code"
          : "phone",
      );
      setProvider(
        pd?.provider ||
          (pd?.method === "bank_account" ? "Bank of Kigali" : "MTN MoMo"),
      );
      setAccountNumber(existingAcc);
      setAccountHolderName(pd?.accountHolderName || "");
      setBranch(pd?.branch || "");
      return;
    }

    setCategory(null);
    setTitle("");
    setDescription("");
    setEventDate(addDaysIsoDate(1));
    setPositiveLabel("Present");
    setNegativeLabel("Absent");
    setCurrency("RWF");
    setSelectedMemberIds([]);
    setMembersManuallyEdited(false);
    setManualNameInput("");
    setManualNames([]);
    setMemberAmounts({});
    setMyShares(1);
    setMemberShares({});
    setIncludeSelf(Boolean(currentUserName));
    setMyAmount("");
    setMyStatus("pending");
    setFrequency("monthly");
    setWeeklyDay(5);
    setMonthlyWeek("1st");
    setMonthlyDay(6);
    setAmountPerMember("");
    setScheduleOpen(false);
    setStartDate(todayIsoDate());
    setRules("");
    setPayoutRotationEnabled(false);
    setPaymentOpen(true);
    setPaymentMethod("mobile_money");
    setMobileAccountKind("phone");
    setProvider("MTN MoMo");
    setAccountNumber("");
    setAccountHolderName(currentUserName || "");
    setBranch("");
  }, [visible, editingList, focusSection, currentUserName]);

  const isContribution = category === "contribution";
  const isSavings = category === "ikibina";
  const isAttendance = category === "attendance";
  const activeMeta = category
    ? CATEGORIES.find((c) => c.id === category) ?? null
    : null;

  const parsedSavingsAmount = amountPerMember.trim()
    ? Math.round(Number(amountPerMember.replace(/[^\d]/g, "")))
    : 0;
  const activeShareAmount = isSavings ? parsedSavingsAmount : 0;
  const usesShares = isSavings;

  const paymentValidation = useMemo(() => {
    if (isAttendance) return { valid: true as const, normalizedAccount: "" };
    return validateRwandaPaymentDetails({
      method: paymentMethod,
      provider,
      mobileAccountKind,
      accountNumber,
      accountHolderName,
    });
  }, [
    isAttendance,
    paymentMethod,
    provider,
    mobileAccountKind,
    accountNumber,
    accountHolderName,
  ]);

  const canSubmit =
    Boolean(category) &&
    title.trim().length >= 2 &&
    (!isSavings ||
      (Number.isFinite(parsedSavingsAmount) && parsedSavingsAmount > 0)) &&
    (isAttendance || paymentValidation.valid) &&
    !busy;

  const inputStyle = (fieldKey: string) => [
    styles.input,
    {
      color: colors.foreground,
      backgroundColor: colors.background,
      borderColor:
        focusedField === fieldKey ? colors.primary : colors.border,
    },
  ];

  const buildPaymentDetails = (): ListPaymentDetails | null | undefined => {
    if (isAttendance) return undefined;
    const cleanHolder = accountHolderName.trim();
    const cleanProvider = provider.trim();
    const check = validateRwandaPaymentDetails({
      method: paymentMethod,
      provider: cleanProvider,
      mobileAccountKind,
      accountNumber,
      accountHolderName: cleanHolder,
    });
    if (!check.valid) {
      setPaymentOpen(true);
      throw new Error(check.error);
    }
    return {
      method: paymentMethod,
      provider: cleanProvider,
      accountNumber: check.normalizedAccount,
      accountHolderName: cleanHolder,
      ...(paymentMethod === "bank_account" && branch.trim()
        ? { branch: branch.trim() }
        : {}),
      currency,
    };
  };

  const handleSubmit = async () => {
    if (!canSubmit || !category) return;
    setError("");
    if (isSavings && !parseIsoDate(startDate)) {
      setError("Enter a valid start date (YYYY-MM-DD).");
      return;
    }
    if (isAttendance && eventDate.trim() && !parseIsoDate(eventDate)) {
      setError("Enter a valid event date (YYYY-MM-DD).");
      return;
    }

    let builtPaymentDetails: ListPaymentDetails | null | undefined;
    try {
      builtPaymentDetails = buildPaymentDetails();
    } catch (validationErr) {
      setError(
        validationErr instanceof Error
          ? validationErr.message
          : "Check your payment details.",
      );
      return;
    }

    setBusy(true);
    try {
      const parsedMine = myAmount.trim()
        ? Math.round(Number(myAmount.replace(/[^\d]/g, "")))
        : undefined;

      const scheduleSummary =
        frequency === "daily"
          ? "Every 24 hours"
          : frequency === "weekly"
            ? `Every ${WEEKDAY_OPTIONS.find((d) => d.dow === weeklyDay)?.full ?? "Friday"}`
            : `${monthlyWeek} ${WEEKDAY_OPTIONS.find((d) => d.dow === monthlyDay)?.full ?? "Saturday"} of month`;
      const effectiveStartDate =
        isSavings && frequency === "weekly" && !isEditing && !scheduleOpen
          ? alignWeeklyStartDate(weeklyDay)
          : startDate.trim().slice(0, 10);

      const savingsConfig = isSavings
        ? {
            frequency,
            amountPerMember: parsedSavingsAmount,
            startDate: effectiveStartDate,
            paymentDeadline: scheduleSummary,
            rules: rules.trim() || undefined,
            payoutRotationEnabled,
            ...(editingList?.ikibina?.payoutOrder?.length
              ? { payoutOrder: editingList.ikibina.payoutOrder }
              : {}),
          }
        : undefined;

      const attendanceLabels = isAttendance
        ? {
            positive: positiveLabel.trim() || "Present",
            negative: negativeLabel.trim() || "Absent",
          }
        : undefined;
      const cleanEventDate =
        isAttendance && eventDate.trim() && parseIsoDate(eventDate)
          ? eventDate.trim().slice(0, 10)
          : undefined;

      if (isEditing && editingList && onSaveSettings) {
        await onSaveSettings(editingList, {
          title: title.trim(),
          description: description.trim(),
          ...(isAttendance
            ? {
                eventDate: cleanEventDate ?? "",
                attendanceLabels,
              }
            : {}),
          currency,
          ...(isSavings ? { ikibina: savingsConfig } : {}),
          ...(builtPaymentDetails !== undefined
            ? { paymentDetails: builtPaymentDetails }
            : {}),
          actorName: currentUserName,
        });
      } else {
        await onCreate({
          title: title.trim(),
          mode: category,
          description: description.trim() || undefined,
          eventDate: cleanEventDate,
          attendanceLabels,
          currency,
          suggestedAmount: isSavings ? parsedSavingsAmount : undefined,
          ikibina: savingsConfig,
          paymentDetails: builtPaymentDetails || undefined,
          includeSelf: Boolean(
            (isAttendance ? true : includeSelf) && currentUserName?.trim(),
          ),
          selfName: currentUserName?.trim() || undefined,
          selfUserId: currentUserId,
          selfAvatarUrl: currentUserAvatarUrl || undefined,
          initialMembers: isAttendance
            ? selectableMembers.map((m) => ({
                userId: m.userId,
                name: m.name.trim(),
                avatarUrl: m.avatarUrl || undefined,
              }))
            : (() => {
                const parseAmt = (key: string): number | undefined => {
                  const raw = memberAmounts[key]?.trim();
                  if (!raw) return undefined;
                  const n = Math.round(Number(raw.replace(/[^\d]/g, "")));
                  return Number.isFinite(n) && n > 0 ? n : undefined;
                };
                const getShares = (key: string): number | undefined => {
                  if (!usesShares) return undefined;
                  return Math.max(1, Math.round(memberShares[key] ?? 1));
                };
                const combined: Array<{
                  userId?: string;
                  name: string;
                  avatarUrl?: string;
                  amount?: number;
                  shares?: number;
                }> = selectableMembers
                  .filter((m) => selectedMemberIds.includes(m.userId))
                  .map((m) => {
                    const key = `group:${m.userId}`;
                    const sh = getShares(key);
                    return {
                      userId: m.userId,
                      name: m.name.trim(),
                      avatarUrl: m.avatarUrl || undefined,
                      shares: sh,
                      amount: usesShares
                        ? sh && activeShareAmount > 0
                          ? sh * activeShareAmount
                          : undefined
                        : parseAmt(key),
                    };
                  });
                const seenNames = new Set(
                  combined.map((m) => m.name.toLowerCase()),
                );
                const allManual = manualNameInput.trim()
                  ? [...manualNames, manualNameInput.trim()]
                  : manualNames;
                for (const rawName of allManual) {
                  const clean = rawName.trim();
                  if (!clean) continue;
                  const lower = clean.toLowerCase();
                  if (seenNames.has(lower)) continue;
                  seenNames.add(lower);
                  const key = `manual:${lower}`;
                  const sh = getShares(key);
                  combined.push({
                    name: clean,
                    shares: sh,
                    amount: usesShares
                      ? sh && activeShareAmount > 0
                        ? sh * activeShareAmount
                        : undefined
                      : parseAmt(key),
                  });
                }
                return combined.length ? combined : undefined;
              })(),
          selfShares: usesShares ? Math.max(1, myShares) : undefined,
          selfAmount: usesShares
            ? activeShareAmount > 0
              ? Math.max(1, myShares) * activeShareAmount
              : undefined
            : !isAttendance &&
                parsedMine &&
                Number.isFinite(parsedMine) &&
                parsedMine > 0
              ? parsedMine
              : undefined,
          selfStatus: isSavings
            ? "pending"
            : isAttendance
              ? "paid"
              : myStatus,
        });
      }
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      }
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : isEditing
            ? "Could not save settings."
            : "Could not create list.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submitLabel = isEditing ? "Save Changes" : "Publish List";

  return (
    <BlurredSheetModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        {/* Frosted dark backdrop so underlying chat composer blurs cleanly away */}
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={28}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : Platform.OS === "android" && blurTarget ? (
          <BlurView
            intensity={26}
            blurTarget={blurTarget}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurReductionFactor={4}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdropScrim]}
          onPress={onClose}
          accessibilityLabel="Close"
        />
        <BlurredSheetSurface style={styles.sheet}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {/* Clean Header (No icon, no subheading) */}
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              {isEditing
                ? `${activeMeta?.label ?? "List"} settings`
                : "New list"}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [
                styles.closeBtn,
                {
                  backgroundColor: colors.secondary,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Ionicons name="close" size={18} color={colors.foreground} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            {/* 1-Tap Segmented Option Bar for List Type (unselected by default) */}
            {!isEditing ? (
              <View style={styles.fieldGroup}>
                <View style={styles.typeLabelRow}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    List type
                  </Text>
                  {!category ? (
                    <View
                      style={[
                        styles.selectRequiredPill,
                        { backgroundColor: `${colors.primary}20` },
                      ]}
                    >
                      <Text
                        style={[
                          styles.selectRequiredText,
                          { color: colors.primary },
                        ]}
                      >
                        Select one
                      </Text>
                    </View>
                  ) : null}
                </View>
                <View
                  accessibilityRole="radiogroup"
                  accessibilityLabel="List type"
                  style={[
                    styles.typeSegmentTrack,
                    {
                      backgroundColor: colors.background,
                      borderColor: !category
                        ? "rgba(245, 184, 46, 0.42)"
                        : colors.border,
                    },
                  ]}
                >
                  {CATEGORIES.map((cat) => {
                    const active = category === cat.id;
                    return (
                      <Pressable
                        key={cat.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${cat.label}, ${cat.hint}`}
                        onPress={() => {
                          if (Platform.OS !== "web") {
                            void Haptics.selectionAsync().catch(() => {});
                          }
                          setCategory(cat.id);
                          if (cat.id === "attendance") {
                            setMyStatus("paid");
                          } else if (cat.id === "contribution") {
                            setMyStatus("pending");
                          }
                        }}
                        style={({ pressed }) => [
                          styles.typeSegmentPill,
                          active && {
                            backgroundColor: colors.primary,
                          },
                          pressed && !active && { opacity: 0.72 },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.85}
                          style={[
                            styles.typeSegmentText,
                            {
                              color: active
                                ? colors.primaryForeground
                                : !category
                                  ? colors.foreground
                                  : colors.mutedForeground,
                              fontFamily: active
                                ? "Inter_700Bold"
                                : "Inter_600SemiBold",
                            },
                          ]}
                        >
                          {cat.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {activeMeta ? (
                  <View style={styles.typeHintRow}>
                    <Ionicons
                      name={activeMeta.icon}
                      size={13}
                      color={colors.primary}
                    />
                    <Text
                      style={[
                        styles.typeHintText,
                        { color: colors.mutedForeground },
                      ]}
                      numberOfLines={1}
                    >
                      {activeMeta.hint}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            {!category ? (
              <View
                style={[
                  styles.chooseTypeCard,
                  {
                    backgroundColor: "rgba(245, 184, 46, 0.06)",
                    borderColor: "rgba(245, 184, 46, 0.22)",
                  },
                ]}
              >
                <View
                  style={[
                    styles.chooseTypeIconWrap,
                    { backgroundColor: "rgba(245, 184, 46, 0.14)" },
                  ]}
                >
                  <Ionicons
                    name="options-outline"
                    size={20}
                    color={colors.primary}
                  />
                </View>
                <Text
                  style={[styles.chooseTypeTitle, { color: colors.foreground }]}
                >
                  Choose a list type above
                </Text>
                <Text
                  style={[
                    styles.chooseTypeBody,
                    { color: colors.mutedForeground },
                  ]}
                >
                  Select Contribution, Group Savings, or Attendance to set up your list.
                </Text>
              </View>
            ) : (
              <>
            {/* Title Field */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>
                List name
              </Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                onFocus={() => setFocusedField("title")}
                onBlur={() => setFocusedField(null)}
                placeholder={
                  isContribution
                    ? "e.g. Weekend Trip to Gisenyi"
                    : isSavings
                      ? "e.g. Kigali Monthly Savings"
                      : "e.g. Saturday Choir Practice"
                }
                placeholderTextColor={placeholderColor}
                maxLength={100}
                style={inputStyle("title")}
              />
            </View>

            {/* ========== GROUP SAVINGS FIELDS ========== */}
            {isSavings ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Contribution frequency
                  </Text>
                  <View
                    style={[
                      styles.segmentTrack,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    {FREQUENCIES.map((opt) => {
                      const active = frequency === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            setFrequency(opt.id);
                            if (opt.id === "weekly" && !isEditing) {
                              setStartDate(alignWeeklyStartDate(weeklyDay));
                            } else if (opt.id === "daily" && !isEditing) {
                              setStartDate(todayIsoDate());
                            }
                          }}
                          style={[
                            styles.segmentPill,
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
                              styles.segmentPillText,
                              {
                                color: active
                                  ? colors.foreground
                                  : colors.mutedForeground,
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {frequency === "daily" ? (
                    <Text
                      style={[
                        styles.accordionMeta,
                        { color: colors.mutedForeground, marginTop: 2 },
                      ]}
                    >
                      Automatically opens a fresh list every 24 hours.
                    </Text>
                  ) : frequency === "weekly" ? (
                    <View style={{ gap: 6, marginTop: 4 }}>
                      <Text
                        style={[
                          styles.miniLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Contribution day (Every{" "}
                        {WEEKDAY_OPTIONS.find((d) => d.dow === weeklyDay)?.full ??
                          "Friday"}
                        )
                      </Text>
                      <View style={styles.weekdayGrid}>
                        {WEEKDAY_OPTIONS.map((d) => {
                          const active = weeklyDay === d.dow;
                          return (
                            <Pressable
                              key={d.short}
                              onPress={() => {
                                setWeeklyDay(d.dow);
                                if (!isEditing) {
                                  setStartDate(alignWeeklyStartDate(d.dow));
                                }
                              }}
                              style={[
                                styles.weekdayChip,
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
                                  styles.weekdayChipText,
                                  {
                                    color: active
                                      ? primaryInk
                                      : colors.foreground,
                                  },
                                ]}
                              >
                                {d.short}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : (
                    <View style={{ gap: 6, marginTop: 4 }}>
                      <Text
                        style={[
                          styles.miniLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Contribution day ({monthlyWeek}{" "}
                        {WEEKDAY_OPTIONS.find((d) => d.dow === monthlyDay)?.full ??
                          "Saturday"}{" "}
                        of month)
                      </Text>
                      <View style={styles.weekdayGrid}>
                        {MONTH_WEEK_OPTIONS.map((wk) => {
                          const active = monthlyWeek === wk;
                          return (
                            <Pressable
                              key={wk}
                              onPress={() => setMonthlyWeek(wk)}
                              style={[
                                styles.weekdayChip,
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
                                  styles.weekdayChipText,
                                  {
                                    color: active
                                      ? primaryInk
                                      : colors.foreground,
                                  },
                                ]}
                              >
                                {wk}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      <View style={styles.weekdayGrid}>
                        {WEEKDAY_OPTIONS.map((d) => {
                          const active = monthlyDay === d.dow;
                          return (
                            <Pressable
                              key={d.short}
                              onPress={() => setMonthlyDay(d.dow)}
                              style={[
                                styles.weekdayChip,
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
                                  styles.weekdayChipText,
                                  {
                                    color: active
                                      ? primaryInk
                                      : colors.foreground,
                                  },
                                ]}
                              >
                                {d.short}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Amount per share ({currency})
                  </Text>
                  <TextInput
                    value={amountPerMember}
                    onChangeText={(v) =>
                      setAmountPerMember(v.replace(/[^\d]/g, ""))
                    }
                    onFocus={() => setFocusedField("savingsAmount")}
                    onBlur={() => setFocusedField(null)}
                    placeholder="e.g. 10,000"
                    placeholderTextColor={placeholderColor}
                    keyboardType="number-pad"
                    maxLength={12}
                    style={inputStyle("savingsAmount")}
                  />
                </View>

                {/* Collapsible Schedule, Rules & Payout Rotation */}
                <View
                  style={[
                    styles.accordion,
                    {
                      backgroundColor: colors.secondary,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => setScheduleOpen((v) => !v)}
                    style={styles.accordionHeader}
                  >
                    <View
                      style={[
                        styles.accordionIcon,
                        { backgroundColor: `${colors.primary}18` },
                      ]}
                    >
                      <Ionicons
                        name="calendar-outline"
                        size={15}
                        color={colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.accordionTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        Schedule, rules & rotation
                      </Text>
                      <Text
                        style={[
                          styles.accordionMeta,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {payoutRotationEnabled
                          ? "Payout rotation enabled"
                          : "Start date, rules & rotation"}
                      </Text>
                    </View>
                    <Ionicons
                      name={scheduleOpen ? "chevron-up" : "chevron-down"}
                      size={17}
                      color={colors.mutedForeground}
                    />
                  </Pressable>

                  {scheduleOpen ? (
                    <View style={styles.accordionBody}>
                      <View style={{ gap: 4 }}>
                        <Text
                          style={[
                            styles.miniLabel,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          Start date
                        </Text>
                        <ChatDatePicker
                          value={startDate}
                          onChange={setStartDate}
                          compact
                        />
                      </View>
                      <TextInput
                        value={rules}
                        onChangeText={setRules}
                        placeholder="Group agreement or rules (optional)"
                        placeholderTextColor={placeholderColor}
                        multiline
                        maxLength={400}
                        style={[
                          styles.multilineInput,
                          {
                            color: colors.foreground,
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                          },
                        ]}
                      />
                      <View style={styles.switchRow}>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.switchTitle,
                              { color: colors.foreground },
                            ]}
                          >
                            Payout rotation
                          </Text>
                          <Text
                            style={[
                              styles.accordionMeta,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            Members take turns receiving the pool
                          </Text>
                        </View>
                        <Switch
                          value={payoutRotationEnabled}
                          onValueChange={setPayoutRotationEnabled}
                          trackColor={{
                            false: colors.border,
                            true: colors.primary,
                          }}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              </>
            ) : null}

            {/* ========== ATTENDANCE FIELDS (Name, Description, Planned Event Date + Countdown, Custom Status Labels) ========== */}
            {isAttendance ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Description (optional)
                  </Text>
                  <TextInput
                    value={description}
                    onChangeText={setDescription}
                    onFocus={() => setFocusedField("desc")}
                    onBlur={() => setFocusedField(null)}
                    placeholder="e.g. Kigali Heights · 10:00 AM"
                    placeholderTextColor={placeholderColor}
                    maxLength={140}
                    style={inputStyle("desc")}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Event date
                  </Text>
                  <ChatDatePicker
                    value={eventDate}
                    onChange={setEventDate}
                    showCountdown
                    showQuickChips
                  />
                </View>

                <View
                  style={[
                    styles.softCard,
                    {
                      backgroundColor: colors.secondary,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[styles.checkLabel, { color: colors.foreground }]}
                  >
                    Status names
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.presetRow}
                  >
                    {ATTENDANCE_LABEL_PRESETS.map((preset) => {
                      const active =
                        positiveLabel.trim().toLowerCase() ===
                          preset.positive.toLowerCase() &&
                        negativeLabel.trim().toLowerCase() ===
                          preset.negative.toLowerCase();
                      return (
                        <Pressable
                          key={preset.positive}
                          onPress={() => {
                            setPositiveLabel(preset.positive);
                            setNegativeLabel(preset.negative);
                          }}
                          style={[
                            styles.presetChip,
                            {
                              backgroundColor: active
                                ? `${colors.primary}18`
                                : colors.card,
                              borderColor: active
                                ? colors.primary
                                : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              {
                                color: active
                                  ? colors.primary
                                  : colors.foreground,
                              },
                            ]}
                          >
                            {preset.positive} / {preset.negative}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text
                        style={[
                          styles.miniLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        Default status
                      </Text>
                      <TextInput
                        value={positiveLabel}
                        onChangeText={setPositiveLabel}
                        onFocus={() => setFocusedField("posLabel")}
                        onBlur={() => setFocusedField(null)}
                        placeholder="Present"
                        placeholderTextColor={placeholderColor}
                        maxLength={24}
                        style={[
                          styles.compactInput,
                          {
                            color: colors.foreground,
                            backgroundColor: colors.card,
                            borderColor:
                              focusedField === "posLabel"
                                ? colors.primary
                                : colors.border,
                          },
                        ]}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text
                        style={[
                          styles.miniLabel,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        When tapped
                      </Text>
                      <TextInput
                        value={negativeLabel}
                        onChangeText={setNegativeLabel}
                        onFocus={() => setFocusedField("negLabel")}
                        onBlur={() => setFocusedField(null)}
                        placeholder="Absent"
                        placeholderTextColor={placeholderColor}
                        maxLength={24}
                        style={[
                          styles.compactInput,
                          {
                            color: colors.foreground,
                            backgroundColor: colors.card,
                            borderColor:
                              focusedField === "negLabel"
                                ? colors.primary
                                : colors.border,
                          },
                        ]}
                      />
                    </View>
                  </View>
                </View>
              </>
            ) : null}

            {/* ========== UNIFIED PEOPLE CARD (Contribution & Group Savings only; Attendance auto-adds all group members) ========== */}
            {!isEditing && !isAttendance ? (
              <View
                style={[
                  styles.softCard,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.groupPickerHeader}>
                  <Text
                    style={[
                      styles.checkLabel,
                      { color: colors.foreground },
                    ]}
                  >
                    People
                    {(includeSelf && currentUserName ? 1 : 0) +
                      selectedMemberIds.length +
                      manualNames.length >
                    0
                      ? ` (${
                          (includeSelf && currentUserName ? 1 : 0) +
                          selectedMemberIds.length +
                          manualNames.length
                        })`
                      : ""}
                  </Text>
                  {selectableMembers.length > 0 ? (
                    <Pressable
                      onPress={toggleSelectAllMembers}
                      hitSlop={8}
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          styles.selectAllText,
                          { color: colors.primary },
                        ]}
                      >
                        {allMembersSelected ? "Clear group" : "Select all"}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {/* 1. Add Me */}
                {currentUserName ? (
                  <View style={{ gap: 8 }}>
                    <Pressable
                      onPress={() => setIncludeSelf((v) => !v)}
                      style={styles.checkRow}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: includeSelf }}
                    >
                      <Ionicons
                        name={includeSelf ? "checkbox" : "square-outline"}
                        size={19}
                        color={
                          includeSelf ? colors.primary : colors.mutedForeground
                        }
                      />
                      <Text
                        style={[
                          styles.selfNameLabel,
                          { color: colors.foreground },
                        ]}
                        numberOfLines={1}
                      >
                        Add me ({currentUserName})
                      </Text>
                    </Pressable>

                    {usesShares && includeSelf ? (
                      <View
                        style={[
                          styles.selfShareRow,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.shareRowLabel,
                              { color: colors.foreground },
                            ]}
                          >
                            {myShares} {myShares === 1 ? "share" : "shares"}
                          </Text>
                          {activeShareAmount > 0 ? (
                            <Text
                              style={[
                                styles.shareRowTotal,
                                { color: colors.primary },
                              ]}
                            >
                              {formatListAmount(
                                myShares * activeShareAmount,
                                currency,
                              )}
                            </Text>
                          ) : null}
                        </View>
                        <View style={styles.stepper}>
                          <Pressable
                            onPress={() =>
                              setMyShares((n) => Math.max(1, n - 1))
                            }
                            hitSlop={6}
                            style={[
                              styles.stepBtn,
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
                              styles.stepVal,
                              { color: colors.foreground },
                            ]}
                          >
                            {myShares}
                          </Text>
                          <Pressable
                            onPress={() =>
                              setMyShares((n) => Math.min(99, n + 1))
                            }
                            hitSlop={6}
                            style={[
                              styles.stepBtn,
                              { backgroundColor: colors.primary },
                            ]}
                          >
                            <Ionicons name="add" size={15} color={primaryInk} />
                          </Pressable>
                        </View>
                      </View>
                    ) : null}

                    {isContribution && !usesShares && includeSelf ? (
                      <View style={styles.selfRow}>
                        <TextInput
                          value={myAmount}
                          onChangeText={(v) =>
                            setMyAmount(v.replace(/[^\d]/g, ""))
                          }
                          onFocus={() => setFocusedField("myAmount")}
                          onBlur={() => setFocusedField(null)}
                          placeholder={`My amount (${currency})`}
                          placeholderTextColor={placeholderColor}
                          keyboardType="number-pad"
                          maxLength={12}
                          style={[
                            styles.compactInput,
                            {
                              flex: 1,
                              color: colors.foreground,
                              backgroundColor: colors.card,
                              borderColor:
                                focusedField === "myAmount"
                                  ? colors.primary
                                  : colors.border,
                            },
                          ]}
                        />
                        <Pressable
                          onPress={() =>
                            setMyStatus((s) =>
                              s === "paid" ? "pending" : "paid",
                            )
                          }
                          style={[
                            styles.statusToggleChip,
                            {
                              backgroundColor:
                                myStatus === "paid"
                                  ? positiveSoftBg
                                  : warningSoftBg,
                            },
                          ]}
                        >
                          <Ionicons
                            name={
                              myStatus === "paid"
                                ? "checkmark-circle"
                                : "time-outline"
                            }
                            size={15}
                            color={
                              myStatus === "paid" ? positiveInk : warningInk
                            }
                          />
                          <Text
                            style={[
                              styles.statusToggleText,
                              {
                                color:
                                  myStatus === "paid"
                                    ? positiveInk
                                    : warningInk,
                              },
                            ]}
                          >
                            {myStatus === "paid" ? "Paid" : "Pending"}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    {isAttendance && includeSelf ? (
                      <View style={styles.attendanceRow}>
                        {(
                          [
                            {
                              id: "paid" as const,
                              label: "Present",
                              icon: "checkmark-circle" as const,
                              color: positiveInk,
                              bg: positiveSoftBg,
                            },
                            {
                              id: "declined" as const,
                              label: "Absent",
                              icon: "close-circle" as const,
                              color: negativeInk,
                              bg: negativeSoftBg,
                            },
                          ]
                        ).map((opt) => {
                          const active = myStatus === opt.id;
                          return (
                            <Pressable
                              key={opt.id}
                              onPress={() => setMyStatus(opt.id)}
                              style={[
                                styles.attendancePill,
                                {
                                  backgroundColor: active
                                    ? opt.bg
                                    : colors.card,
                                  borderColor: active
                                    ? opt.color
                                    : colors.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name={opt.icon}
                                size={14}
                                color={
                                  active ? opt.color : colors.mutedForeground
                                }
                              />
                              <Text
                                style={[
                                  styles.attendancePillText,
                                  {
                                    color: active
                                      ? opt.color
                                      : colors.foreground,
                                  },
                                ]}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* 2. Enter Name or Select from Group */}
                <View
                  style={[
                    styles.peopleDividerSection,
                    { borderTopColor: colors.border },
                  ]}
                >
                  <View style={styles.manualAddRow}>
                    <TextInput
                      value={manualNameInput}
                      onChangeText={setManualNameInput}
                      onFocus={() => setFocusedField("manualName")}
                      onBlur={() => setFocusedField(null)}
                      onSubmitEditing={addManualName}
                      returnKeyType="done"
                      placeholder={
                        selectableMembers.length > 0
                          ? "Enter name or select from group"
                          : "Enter name"
                      }
                      placeholderTextColor={placeholderColor}
                      maxLength={60}
                      style={[
                        styles.compactInput,
                        {
                          flex: 1,
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor:
                            focusedField === "manualName"
                              ? colors.primary
                              : colors.border,
                        },
                      ]}
                    />
                    <Pressable
                      disabled={!manualNameInput.trim()}
                      onPress={addManualName}
                      accessibilityRole="button"
                      accessibilityLabel="Add person"
                      style={({ pressed }) => [
                        styles.manualAddBtn,
                        {
                          backgroundColor: colors.primary,
                          opacity: !manualNameInput.trim()
                            ? 0.4
                            : pressed
                              ? 0.85
                              : 1,
                        },
                      ]}
                    >
                      <Ionicons name="add" size={16} color={primaryInk} />
                      <Text
                        style={[styles.manualAddBtnText, { color: primaryInk }]}
                      >
                        Add
                      </Text>
                    </Pressable>
                  </View>

                  {filteredGroupMembers.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.memberChipRow}
                    >
                      {filteredGroupMembers.map((member) => {
                        const active = selectedMemberIds.includes(member.userId);
                        const initials =
                          member.name
                            .trim()
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((p) => p.charAt(0).toUpperCase())
                            .join("") || "?";
                        return (
                          <Pressable
                            key={member.userId}
                            onPress={() => {
                              toggleGroupMember(member.userId);
                              if (manualNameInput.trim()) {
                                setManualNameInput("");
                              }
                            }}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: active }}
                            style={({ pressed }) => [
                              styles.memberChip,
                              {
                                backgroundColor: active
                                  ? `${colors.primary}18`
                                  : colors.card,
                                borderColor: active
                                  ? colors.primary
                                  : colors.border,
                                opacity: pressed ? 0.8 : 1,
                              },
                            ]}
                          >
                            <MemberChipAvatar
                              uri={member.avatarUrl}
                              initials={initials}
                              active={active}
                              primaryColor={colors.primary}
                              primaryInk={primaryInk}
                              secondaryColor={colors.secondary}
                              foregroundColor={colors.foreground}
                            />
                            <Text
                              style={[
                                styles.memberChipName,
                                {
                                  color: active
                                    ? colors.primary
                                    : colors.foreground,
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {member.name}
                            </Text>
                            {active ? (
                              <Ionicons
                                name="checkmark-circle"
                                size={15}
                                color={colors.primary}
                              />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  {/* Selected / Added people with per-person Amount (Contribution & Group Savings) */}
                  {!isAttendance &&
                  (selectedMemberIds.length > 0 || manualNames.length > 0) ? (
                    <View
                      style={[
                        styles.selectedAmountList,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      {selectableMembers
                        .filter((m) => selectedMemberIds.includes(m.userId))
                        .map((member, idx) => {
                          const amtKey = `group:${member.userId}`;
                          const sh = memberShares[amtKey] ?? 1;
                          return (
                            <View
                              key={amtKey}
                              style={[
                                styles.selectedAmountRow,
                                idx > 0 && {
                                  borderTopWidth: StyleSheet.hairlineWidth,
                                  borderTopColor: colors.border,
                                },
                              ]}
                            >
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text
                                  style={[
                                    styles.selectedPersonName,
                                    { color: colors.foreground },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {member.name}
                                </Text>
                                {usesShares && activeShareAmount > 0 ? (
                                  <Text
                                    style={[
                                      styles.shareRowTotal,
                                      { color: colors.primary },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {sh} {sh === 1 ? "share" : "shares"} ·{" "}
                                    {formatListAmount(
                                      sh * activeShareAmount,
                                      currency,
                                    )}
                                  </Text>
                                ) : null}
                              </View>
                              {usesShares ? (
                                <View style={styles.stepper}>
                                  <Pressable
                                    onPress={() =>
                                      adjustPersonShares(amtKey, -1)
                                    }
                                    hitSlop={6}
                                    style={[
                                      styles.stepBtn,
                                      { backgroundColor: colors.secondary },
                                    ]}
                                  >
                                    <Ionicons
                                      name="remove"
                                      size={14}
                                      color={colors.foreground}
                                    />
                                  </Pressable>
                                  <Text
                                    style={[
                                      styles.stepVal,
                                      { color: colors.foreground },
                                    ]}
                                  >
                                    {sh}
                                  </Text>
                                  <Pressable
                                    onPress={() =>
                                      adjustPersonShares(amtKey, 1)
                                    }
                                    hitSlop={6}
                                    style={[
                                      styles.stepBtn,
                                      { backgroundColor: colors.primary },
                                    ]}
                                  >
                                    <Ionicons
                                      name="add"
                                      size={14}
                                      color={primaryInk}
                                    />
                                  </Pressable>
                                </View>
                              ) : (
                                <TextInput
                                  value={memberAmounts[amtKey] ?? ""}
                                  onChangeText={(v) =>
                                    setPersonAmount(amtKey, v)
                                  }
                                  onFocus={() => setFocusedField(amtKey)}
                                  onBlur={() => setFocusedField(null)}
                                  placeholder={`Amount (${currency})`}
                                  placeholderTextColor={placeholderColor}
                                  keyboardType="number-pad"
                                  maxLength={12}
                                  style={[
                                    styles.personAmountInput,
                                    {
                                      color: colors.foreground,
                                      backgroundColor: colors.background,
                                      borderColor:
                                        focusedField === amtKey
                                          ? colors.primary
                                          : colors.border,
                                    },
                                  ]}
                                />
                              )}
                              <Pressable
                                onPress={() => toggleGroupMember(member.userId)}
                                hitSlop={6}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${member.name}`}
                              >
                                <Ionicons
                                  name="close-circle"
                                  size={17}
                                  color={colors.mutedForeground}
                                />
                              </Pressable>
                            </View>
                          );
                        })}

                      {manualNames.map((name, idx) => {
                        const amtKey = `manual:${name.toLowerCase()}`;
                        const sh = memberShares[amtKey] ?? 1;
                        const hasPrev =
                          selectedMemberIds.length > 0 || idx > 0;
                        return (
                          <View
                            key={amtKey}
                            style={[
                              styles.selectedAmountRow,
                              hasPrev && {
                                borderTopWidth: StyleSheet.hairlineWidth,
                                borderTopColor: colors.border,
                              },
                            ]}
                          >
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text
                                style={[
                                  styles.selectedPersonName,
                                  { color: colors.foreground },
                                ]}
                                numberOfLines={1}
                              >
                                {name}
                              </Text>
                              {usesShares && activeShareAmount > 0 ? (
                                <Text
                                  style={[
                                    styles.shareRowTotal,
                                    { color: colors.primary },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {sh} {sh === 1 ? "share" : "shares"} ·{" "}
                                  {formatListAmount(
                                    sh * activeShareAmount,
                                    currency,
                                  )}
                                </Text>
                              ) : null}
                            </View>
                            {usesShares ? (
                              <View style={styles.stepper}>
                                <Pressable
                                  onPress={() => adjustPersonShares(amtKey, -1)}
                                  hitSlop={6}
                                  style={[
                                    styles.stepBtn,
                                    { backgroundColor: colors.secondary },
                                  ]}
                                >
                                  <Ionicons
                                    name="remove"
                                    size={14}
                                    color={colors.foreground}
                                  />
                                </Pressable>
                                <Text
                                  style={[
                                    styles.stepVal,
                                    { color: colors.foreground },
                                  ]}
                                >
                                  {sh}
                                </Text>
                                <Pressable
                                  onPress={() => adjustPersonShares(amtKey, 1)}
                                  hitSlop={6}
                                  style={[
                                    styles.stepBtn,
                                    { backgroundColor: colors.primary },
                                  ]}
                                >
                                  <Ionicons
                                    name="add"
                                    size={14}
                                    color={primaryInk}
                                  />
                                </Pressable>
                              </View>
                            ) : (
                              <TextInput
                                value={memberAmounts[amtKey] ?? ""}
                                onChangeText={(v) => setPersonAmount(amtKey, v)}
                                onFocus={() => setFocusedField(amtKey)}
                                onBlur={() => setFocusedField(null)}
                                placeholder={`Amount (${currency})`}
                                placeholderTextColor={placeholderColor}
                                keyboardType="number-pad"
                                maxLength={12}
                                style={[
                                  styles.personAmountInput,
                                  {
                                    color: colors.foreground,
                                    backgroundColor: colors.background,
                                    borderColor:
                                      focusedField === amtKey
                                        ? colors.primary
                                        : colors.border,
                                  },
                                ]}
                              />
                            )}
                            <Pressable
                              onPress={() => removeManualName(name)}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`Remove ${name}`}
                            >
                              <Ionicons
                                name="close-circle"
                                size={17}
                                color={colors.mutedForeground}
                              />
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}

                  {/* Attendance: zero money fields — clean removable manual chips only */}
                  {isAttendance && manualNames.length > 0 ? (
                    <View style={styles.manualChipWrap}>
                      {manualNames.map((name) => (
                        <View
                          key={name}
                          style={[
                            styles.manualTag,
                            {
                              backgroundColor: `${colors.primary}16`,
                              borderColor: `${colors.primary}44`,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.manualTagText,
                              { color: colors.foreground },
                            ]}
                            numberOfLines={1}
                          >
                            {name}
                          </Text>
                          <Pressable
                            onPress={() => removeManualName(name)}
                            hitSlop={6}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${name}`}
                          >
                            <Ionicons
                              name="close-circle"
                              size={15}
                              color={colors.mutedForeground}
                            />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* ========== MANDATORY BANK / MOMO DETAILS (Contribution & Group Savings) ========== */}
            {!isAttendance ? (
              <View
                style={[
                  styles.accordion,
                  {
                    backgroundColor: colors.secondary,
                    borderColor:
                      !paymentValidation.valid && accountNumber.trim().length > 0
                        ? negativeInk
                        : colors.border,
                  },
                ]}
              >
                <Pressable
                  onPress={() => setPaymentOpen((v) => !v)}
                  style={styles.accordionHeader}
                >
                  <View
                    style={[
                      styles.accordionIcon,
                      { backgroundColor: `${colors.primary}18` },
                    ]}
                  >
                    <Ionicons
                      name="card-outline"
                      size={15}
                      color={colors.primary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.paymentTitleRow}>
                      <Text
                        style={[
                          styles.accordionTitle,
                          { color: colors.foreground },
                        ]}
                      >
                        Enter payment method
                      </Text>
                      <View
                        style={[
                          styles.requiredBadge,
                          {
                            backgroundColor: paymentValidation.valid
                              ? positiveSoftBg
                              : negativeSoftBg,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.requiredBadgeText,
                            {
                              color: paymentValidation.valid
                                ? positiveInk
                                : negativeInk,
                            },
                          ]}
                        >
                          {paymentValidation.valid ? "Ready" : "Required"}
                        </Text>
                      </View>
                    </View>
                    <Text
                      style={[
                        styles.accordionMeta,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {accountNumber.trim()
                        ? `${provider.trim() || "MTN MoMo"} · ${accountNumber.trim()}`
                        : "Choose Mobile Money or Bank"}
                    </Text>
                  </View>
                  <Ionicons
                    name={paymentOpen ? "chevron-up" : "chevron-down"}
                    size={17}
                    color={colors.mutedForeground}
                  />
                </Pressable>

                {paymentOpen ? (
                  <View style={styles.accordionBody}>
                    <View
                      style={[
                        styles.segmentTrack,
                        { backgroundColor: colors.background },
                      ]}
                    >
                      {PAYMENT_METHODS.map((opt) => {
                        const active = paymentMethod === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              setPaymentMethod(opt.id);
                              setAccountNumber("");
                              setProvider(
                                opt.id === "bank_account"
                                  ? "Bank of Kigali"
                                  : "MTN MoMo",
                              );
                            }}
                            style={[
                              styles.segmentPill,
                              active && { backgroundColor: colors.primary },
                            ]}
                          >
                            <Text
                              style={[
                                styles.segmentPillText,
                                {
                                  color: active
                                    ? primaryInk
                                    : colors.mutedForeground,
                                },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {paymentMethod === "mobile_money" ? (
                      <>
                        <View style={styles.twoCol}>
                          {(
                            [
                              {
                                id: "MTN MoMo",
                                logo: MTN_LOGO,
                                logoBg: "#FFCC00",
                                hint:
                                  mobileAccountKind === "code"
                                    ? "*182*8*1#"
                                    : "078 / 079",
                              },
                              {
                                id: "Airtel Money",
                                logo: AIRTEL_LOGO,
                                logoBg: "#FFFFFF",
                                hint:
                                  mobileAccountKind === "code"
                                    ? "*185*9#"
                                    : "073 / 072",
                              },
                            ] as const
                          ).map((net) => {
                            const active =
                              provider.toLowerCase().includes(
                                net.id === "MTN MoMo" ? "mtn" : "airtel",
                              );
                            return (
                              <Pressable
                                key={net.id}
                                onPress={() => setProvider(net.id)}
                                style={[
                                  styles.momoProviderBtn,
                                  {
                                    backgroundColor: active
                                      ? `${colors.primary}14`
                                      : colors.card,
                                    borderColor: active
                                      ? colors.primary
                                      : colors.border,
                                    borderWidth: active ? 1.5 : 1,
                                  },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.momoLogoWrap,
                                    { backgroundColor: net.logoBg },
                                  ]}
                                >
                                  <Image
                                    source={net.logo}
                                    style={styles.momoLogo}
                                    resizeMode="contain"
                                  />
                                </View>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                  <Text
                                    style={[
                                      styles.momoLabel,
                                      { color: colors.foreground },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {net.id}
                                  </Text>
                                  <Text
                                    style={[
                                      styles.momoHint,
                                      { color: colors.mutedForeground },
                                    ]}
                                  >
                                    {net.hint}
                                  </Text>
                                </View>
                              </Pressable>
                            );
                          })}
                        </View>

                        {/* Phone (10 digits only) vs Telecom Merchant / Pay Code (alphanumeric) */}
                        <View style={styles.twoCol}>
                          {(
                            [
                              { id: "phone" as const, label: "Phone (10 digits)" },
                              {
                                id: "code" as const,
                                label: /airtel/i.test(provider)
                                  ? "Airtel Pay Code"
                                  : "MTN MoMoPay Code",
                              },
                            ] as const
                          ).map((kind) => {
                            const active = mobileAccountKind === kind.id;
                            return (
                              <Pressable
                                key={kind.id}
                                onPress={() => {
                                  if (mobileAccountKind !== kind.id) {
                                    setMobileAccountKind(kind.id);
                                    setAccountNumber("");
                                  }
                                }}
                                style={[
                                  styles.kindChip,
                                  {
                                    backgroundColor: active
                                      ? `${colors.primary}18`
                                      : colors.card,
                                    borderColor: active
                                      ? colors.primary
                                      : colors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.presetChipText,
                                    {
                                      color: active
                                        ? colors.primary
                                        : colors.foreground,
                                    },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {kind.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </>
                    ) : (
                      <>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.presetRow}
                        >
                          {RWANDA_BANKS.map((bank) => {
                            const active = provider === bank;
                            return (
                              <Pressable
                                key={bank}
                                onPress={() => setProvider(bank)}
                                style={[
                                  styles.presetChip,
                                  {
                                    backgroundColor: active
                                      ? `${colors.primary}18`
                                      : colors.card,
                                    borderColor: active
                                      ? colors.primary
                                      : colors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.presetChipText,
                                    {
                                      color: active
                                        ? colors.primary
                                        : colors.foreground,
                                    },
                                  ]}
                                >
                                  {bank}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                        <TextInput
                          value={provider}
                          onChangeText={setProvider}
                          placeholder="Bank name (e.g. Bank of Kigali)"
                          placeholderTextColor={placeholderColor}
                          maxLength={80}
                          style={[
                            styles.compactInput,
                            {
                              color: colors.foreground,
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                          ]}
                        />
                      </>
                    )}

                    <TextInput
                      value={accountNumber}
                      onChangeText={(v) => {
                        if (paymentMethod === "bank_account") {
                          setAccountNumber(v.replace(/[^\d]/g, "").slice(0, 16));
                        } else if (mobileAccountKind === "phone") {
                          setAccountNumber(v.replace(/[^\d]/g, "").slice(0, 10));
                        } else {
                          setAccountNumber(
                            v.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 16),
                          );
                        }
                      }}
                      keyboardType={
                        paymentMethod === "bank_account" ||
                        mobileAccountKind === "phone"
                          ? "number-pad"
                          : "default"
                      }
                      autoCapitalize={
                        paymentMethod === "mobile_money" &&
                        mobileAccountKind === "code"
                          ? "characters"
                          : "none"
                      }
                      placeholder={
                        paymentMethod === "bank_account"
                          ? `Account number — ${RWANDA_BANK_DIGIT_HINTS[provider] ?? "10–16 digits"}`
                          : mobileAccountKind === "phone"
                            ? /airtel/i.test(provider)
                              ? "073XXXXXXX or 072XXXXXXX (10 digits)"
                              : "078XXXXXXX or 079XXXXXXX (10 digits)"
                            : /airtel/i.test(provider)
                              ? "Airtel code (e.g. 33918481 or AR12B)"
                              : "MTN MoMoPay code (e.g. 182450 or MT12A)"
                      }
                      placeholderTextColor={placeholderColor}
                      maxLength={
                        paymentMethod === "bank_account"
                          ? 16
                          : mobileAccountKind === "phone"
                            ? 10
                            : 16
                      }
                      style={[
                        styles.compactInput,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor:
                            accountNumber.trim().length > 0 &&
                            !paymentValidation.valid
                              ? negativeInk
                              : colors.border,
                        },
                      ]}
                    />
                    {accountNumber.trim().length > 0 &&
                    !paymentValidation.valid ? (
                      <Text
                        style={[styles.fieldErrorHint, { color: negativeInk }]}
                      >
                        {paymentValidation.error}
                      </Text>
                    ) : null}
                    <TextInput
                      value={accountHolderName}
                      onChangeText={setAccountHolderName}
                      placeholder="Receiver name (e.g. Group Treasurer)"
                      placeholderTextColor={placeholderColor}
                      maxLength={80}
                      style={[
                        styles.compactInput,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    />
                    {paymentMethod === "bank_account" ? (
                      <TextInput
                        value={branch}
                        onChangeText={setBranch}
                        placeholder="Branch (optional)"
                        placeholderTextColor={placeholderColor}
                        maxLength={80}
                        style={[
                          styles.compactInput,
                          {
                            color: colors.foreground,
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                          },
                        ]}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
              </>
            )}

            {error ? (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: negativeSoftBg },
                ]}
              >
                <Ionicons name="alert-circle" size={16} color={negativeInk} />
                <Text style={[styles.errorText, { color: negativeInk }]}>
                  {error}
                </Text>
              </View>
            ) : null}
          </ScrollView>
          {/* Soft bottom edge fade inside the rounded glass card */}
          <LinearGradient
            pointerEvents="none"
            colors={
              isDark
                ? ["rgba(16, 16, 20, 0)", "rgba(16, 16, 20, 0.85)"]
                : ["rgba(248, 250, 252, 0)", "rgba(248, 250, 252, 0.88)"]
            }
            style={styles.sheetBottomFade}
          />
        </BlurredSheetSurface>

        {/* Separate Floating Centered Publish Pill (100% opaque — never bleeds through) */}
        <View
          style={[
            styles.floatingFooter,
            {
              paddingBottom: Math.max(insets.bottom, 14) + 6,
            },
          ]}
        >
          <Pressable
            disabled={!canSubmit}
            onPress={() => void handleSubmit()}
            accessibilityRole="button"
            accessibilityLabel={submitLabel}
            style={({ pressed }) => [
              styles.submitBtn,
              canSubmit
                ? {
                    backgroundColor: colors.primary,
                    borderColor: "rgba(255, 232, 170, 0.35)",
                  }
                : {
                    backgroundColor: isDark ? "#26231C" : "#E5E7EB",
                    borderColor: isDark
                      ? "rgba(245, 184, 46, 0.22)"
                      : "rgba(15, 23, 42, 0.10)",
                  },
              {
                opacity: pressed && canSubmit ? 0.9 : 1,
                transform: [{ scale: pressed && canSubmit ? 0.98 : 1 }],
              },
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color={primaryInk} />
            ) : (
              <Text
                style={[
                  styles.submitText,
                  {
                    color: canSubmit
                      ? primaryInk
                      : isDark
                        ? "#9C9278"
                        : "#64748B",
                  },
                ]}
              >
                {submitLabel}
              </Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdropScrim: {
    backgroundColor: "rgba(6, 6, 10, 0.72)",
  },
  sheet: {
    borderRadius: 26,
    marginHorizontal: 12,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    paddingTop: 10,
    paddingBottom: 14,
    maxHeight: "76%",
    overflow: "hidden",
  },
  sheetBottomFade: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 22,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    paddingHorizontal: 18,
    paddingBottom: 24,
    gap: 14,
  },
  typeLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  selectRequiredPill: {
    paddingHorizontal: 8,
    height: 20,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  selectRequiredText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  typeSegmentTrack: {
    flexDirection: "row",
    alignItems: "center",
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    padding: 3.5,
    gap: 3,
  },
  typeSegmentPill: {
    flex: 1,
    height: "100%",
    borderRadius: 10.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  typeSegmentText: {
    fontSize: 12.5,
    textAlign: "center",
  },
  typeHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 2,
    paddingTop: 1,
  },
  typeHintText: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    flexShrink: 1,
  },
  chooseTypeCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 22,
    paddingHorizontal: 18,
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  chooseTypeIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  chooseTypeTitle: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  chooseTypeBody: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 18,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.1,
  },
  miniLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 46,
    borderRadius: 13,
    borderWidth: 1.25,
    paddingHorizontal: 14,
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  compactInput: {
    height: 41,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  multilineInput: {
    minHeight: 62,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "top",
  },
  amountCurrencyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  currencyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  currencyPill: {
    paddingHorizontal: 10,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  currencyText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  segmentTrack: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  segmentPill: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentPillText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  weekdayGrid: {
    flexDirection: "row",
    gap: 5,
  },
  weekdayChip: {
    flex: 1,
    height: 33,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  weekdayChipText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  softCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  checkLabel: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  selfNameLabel: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  peopleDividerSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 8,
  },
  manualAddRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  manualAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    height: 41,
    paddingHorizontal: 13,
    borderRadius: 11,
  },
  manualAddBtnText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  manualChipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  manualTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingLeft: 10,
    paddingRight: 7,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 180,
  },
  manualTagText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  selectedAmountList: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
  },
  selectedAmountRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  selectedPersonName: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  personAmountInput: {
    width: 116,
    height: 35,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 9,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    textAlign: "right",
  },
  selfShareRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  shareRowLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  shareRowTotal: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
    marginTop: 1,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stepBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  stepVal: {
    minWidth: 20,
    textAlign: "center",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  groupPickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  selectAllText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  countdownTagText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  memberChipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  memberChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingLeft: 5,
    paddingRight: 10,
    borderRadius: 999,
    borderWidth: 1.25,
    maxWidth: 168,
  },
  memberAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  memberAvatarFallback: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  memberInitials: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  memberChipName: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  selfRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusToggleChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 41,
    paddingHorizontal: 13,
    borderRadius: 11,
  },
  statusToggleText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  attendanceRow: {
    flexDirection: "row",
    gap: 8,
  },
  attendancePill: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1.25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  attendancePillText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  accordion: {
    borderRadius: 15,
    borderWidth: 1,
    overflow: "hidden",
  },
  accordionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  accordionIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  accordionTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  accordionMeta: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  accordionBody: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 9,
  },
  twoCol: {
    flexDirection: "row",
    gap: 8,
  },
  momoProviderBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    padding: 8,
  },
  momoLogoWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    padding: 3,
    overflow: "hidden",
  },
  momoLogo: {
    width: 24,
    height: 24,
  },
  momoLabel: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  momoHint: {
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
  },
  presetRow: {
    flexDirection: "row",
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 10,
    height: 29,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  presetChipText: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  paymentTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  requiredBadge: {
    paddingHorizontal: 7,
    height: 19,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  requiredBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  kindChip: {
    flex: 1,
    height: 31,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  fieldErrorHint: {
    fontSize: 11.5,
    color: "#DC2626",
    fontFamily: "Inter_500Medium",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 2,
  },
  switchTitle: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  errorText: {
    flex: 1,
    color: "#DC2626",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  floatingFooter: {
    paddingHorizontal: 18,
    paddingTop: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtn: {
    minWidth: 220,
    height: 50,
    paddingHorizontal: 34,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: "#000000",
    shadowOpacity: 0.42,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  submitText: {
    color: "#141108",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
});
