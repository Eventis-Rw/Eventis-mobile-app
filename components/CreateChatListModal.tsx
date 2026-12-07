import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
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

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import {
  parseIsoDate,
  todayIsoDate,
  type ChatListEntryStatus,
  type CreateChatListInput,
  type IkibinaFrequency,
  type ListPaymentDetails,
  type ListPaymentMethod,
  type ResolvedChatList,
  type UpdateChatListSettingsInput,
} from "@/utils/chatLists";

type ModalCategory = "contribution" | "ikibina" | "attendance";

const CURRENCIES = ["RWF", "USD", "UGX", "KES", "EUR"] as const;
const FREQUENCIES: Array<{ id: IkibinaFrequency; label: string }> = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
];
const MOBILE_PROVIDERS = ["MTN MoMo", "Airtel Money"];
const BANK_PROVIDERS = ["Bank of Kigali", "Equity Bank", "I&M Bank", "BPR Bank"];

const CATEGORIES: Array<{
  id: ModalCategory;
  label: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    id: "contribution",
    label: "Contribution",
    subtitle: "Collect flexible amounts with an optional goal",
    icon: "cash-outline",
  },
  {
    id: "ikibina",
    label: "Group Savings",
    subtitle: "Scheduled contributions with Treasurer verification",
    icon: "repeat-outline",
  },
  {
    id: "attendance",
    label: "Attendance",
    subtitle: "Track who is Present, Absent, or Excused",
    icon: "people-outline",
  },
];

export interface CreateChatListModalProps {
  visible: boolean;
  editingList?: ResolvedChatList | null;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  onClose: () => void;
  onCreate: (input: CreateChatListInput) => Promise<void>;
  onSaveSettings?: (
    list: ResolvedChatList,
    patch: UpdateChatListSettingsInput,
  ) => Promise<void>;
}

/**
 * Polished bottom sheet for creating or editing Contribution, Group Savings,
 * and Attendance collaborative lists right inside the chat.
 */
export function CreateChatListModal({
  visible,
  editingList = null,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  onClose,
  onCreate,
  onSaveSettings,
}: CreateChatListModalProps) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const isEditing = Boolean(editingList);

  const [category, setCategory] = useState<ModalCategory>("contribution");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState<string>("RWF");
  const [focusedField, setFocusedField] = useState<string | null>(null);

  // Contribution-specific
  const [targetAmount, setTargetAmount] = useState("");
  const [includeSelf, setIncludeSelf] = useState(true);
  const [myAmount, setMyAmount] = useState("");
  const [myStatus, setMyStatus] = useState<ChatListEntryStatus>("pending");

  // Group Savings core settings
  const [frequency, setFrequency] = useState<IkibinaFrequency>("monthly");
  const [amountPerMember, setAmountPerMember] = useState("");

  // Optional collapsible: Schedule, rules & payout rotation (Group Savings)
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [paymentDeadline, setPaymentDeadline] = useState("");
  const [rules, setRules] = useState("");
  const [payoutRotationEnabled, setPayoutRotationEnabled] = useState(false);

  // Optional collapsible: Bank / Mobile Money details (Contribution & Group Savings)
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] =
    useState<ListPaymentMethod>("mobile_money");
  const [provider, setProvider] = useState("MTN MoMo");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [branch, setBranch] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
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
      setCurrency(editingList.currency || "RWF");
      setTargetAmount(
        editingList.targetAmount ? String(editingList.targetAmount) : "",
      );
      setFrequency(editingList.ikibina?.frequency ?? "monthly");
      setAmountPerMember(
        editingList.ikibina?.amountPerMember
          ? String(editingList.ikibina.amountPerMember)
          : editingList.suggestedAmount
            ? String(editingList.suggestedAmount)
            : "",
      );
      setStartDate(editingList.ikibina?.startDate || todayIsoDate());
      setPaymentDeadline(editingList.ikibina?.paymentDeadline || "");
      setRules(editingList.ikibina?.rules || "");
      setPayoutRotationEnabled(
        Boolean(editingList.ikibina?.payoutRotationEnabled),
      );
      setScheduleOpen(
        Boolean(
          editingList.ikibina?.paymentDeadline ||
            editingList.ikibina?.rules ||
            editingList.ikibina?.payoutRotationEnabled,
        ),
      );
      const pd = editingList.paymentDetails;
      setPaymentOpen(Boolean(pd));
      setPaymentMethod(pd?.method ?? "mobile_money");
      setProvider(pd?.provider || "MTN MoMo");
      setAccountNumber(pd?.accountNumber || "");
      setAccountHolderName(pd?.accountHolderName || "");
      setBranch(pd?.branch || "");
      return;
    }

    setCategory("contribution");
    setTitle("");
    setDescription("");
    setCurrency("RWF");
    setTargetAmount("");
    setIncludeSelf(Boolean(currentUserName));
    setMyAmount("");
    setMyStatus("pending");
    setFrequency("monthly");
    setAmountPerMember("");
    setScheduleOpen(false);
    setStartDate(todayIsoDate());
    setPaymentDeadline("");
    setRules("");
    setPayoutRotationEnabled(false);
    setPaymentOpen(false);
    setPaymentMethod("mobile_money");
    setProvider("MTN MoMo");
    setAccountNumber("");
    setAccountHolderName(currentUserName || "");
    setBranch("");
  }, [visible, editingList, currentUserName]);

  const isContribution = category === "contribution";
  const isSavings = category === "ikibina";
  const isAttendance = category === "attendance";
  const activeMeta =
    CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  const parsedSavingsAmount = amountPerMember.trim()
    ? Math.round(Number(amountPerMember.replace(/[^\d]/g, "")))
    : 0;

  const canSubmit =
    title.trim().length >= 2 &&
    (!isSavings ||
      (Number.isFinite(parsedSavingsAmount) && parsedSavingsAmount > 0)) &&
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
    const cleanNumber = accountNumber.trim();
    const cleanHolder = accountHolderName.trim();
    const cleanProvider = provider.trim();
    if (!paymentOpen || (!cleanNumber && !cleanHolder)) {
      return isEditing && !paymentOpen ? null : undefined;
    }
    if (!cleanProvider || !cleanNumber || !cleanHolder) {
      throw new Error("Add provider, account/phone number, and holder name.");
    }
    return {
      method: paymentMethod,
      provider: cleanProvider,
      accountNumber: cleanNumber,
      accountHolderName: cleanHolder,
      ...(paymentMethod === "bank_account" && branch.trim()
        ? { branch: branch.trim() }
        : {}),
      currency,
    };
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setError("");
    if (isSavings && !parseIsoDate(startDate)) {
      setError("Enter a valid start date (YYYY-MM-DD).");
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
      const parsedGoal = targetAmount.trim()
        ? Math.round(Number(targetAmount.replace(/[^\d]/g, "")))
        : undefined;
      const parsedMine = myAmount.trim()
        ? Math.round(Number(myAmount.replace(/[^\d]/g, "")))
        : undefined;

      const savingsConfig = isSavings
        ? {
            frequency,
            amountPerMember: parsedSavingsAmount,
            startDate: startDate.trim().slice(0, 10),
            paymentDeadline: paymentDeadline.trim() || undefined,
            rules: rules.trim() || undefined,
            payoutRotationEnabled,
            ...(editingList?.ikibina?.payoutOrder?.length
              ? { payoutOrder: editingList.ikibina.payoutOrder }
              : {}),
          }
        : undefined;

      if (isEditing && editingList && onSaveSettings) {
        await onSaveSettings(editingList, {
          title: title.trim(),
          description: description.trim(),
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
          currency,
          targetAmount:
            isContribution &&
            parsedGoal &&
            Number.isFinite(parsedGoal) &&
            parsedGoal > 0
              ? parsedGoal
              : undefined,
          suggestedAmount: isSavings ? parsedSavingsAmount : undefined,
          ikibina: savingsConfig,
          paymentDetails: builtPaymentDetails || undefined,
          includeSelf: Boolean(
            (isSavings ? true : includeSelf) && currentUserName?.trim(),
          ),
          selfName: currentUserName?.trim() || undefined,
          selfUserId: currentUserId,
          selfAvatarUrl: currentUserAvatarUrl || undefined,
          selfAmount:
            isContribution &&
            parsedMine &&
            Number.isFinite(parsedMine) &&
            parsedMine > 0
              ? parsedMine
              : undefined,
          selfStatus: isSavings
            ? "pending"
            : isAttendance
              ? myStatus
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

  const providerPresets =
    paymentMethod === "bank_account" ? BANK_PROVIDERS : MOBILE_PROVIDERS;

  const submitLabel = isEditing
    ? "Save changes"
    : isContribution
      ? "Post Contribution list"
      : isSavings
        ? "Create Group Savings"
        : "Create Attendance list";

  return (
    <Modal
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
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          {/* Polished Header */}
          <View style={styles.header}>
            <View
              style={[
                styles.headerIconBadge,
                { backgroundColor: `${colors.primary}16` },
              ]}
            >
              <Ionicons
                name={activeMeta.icon}
                size={20}
                color={colors.primary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.foreground }]}>
                {isEditing ? `${activeMeta.label} settings` : "New group list"}
              </Text>
              <Text
                style={[styles.subtitle, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {activeMeta.subtitle}
              </Text>
            </View>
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
            {/* Tactile 3-Category Selector */}
            {!isEditing ? (
              <View style={styles.categoryGrid}>
                {CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => {
                        if (Platform.OS !== "web") {
                          void Haptics.selectionAsync().catch(() => {});
                        }
                        setCategory(cat.id);
                        if (cat.id === "attendance") setMyStatus("paid");
                        if (cat.id === "contribution") setMyStatus("pending");
                      }}
                      style={({ pressed }) => [
                        styles.catTile,
                        {
                          backgroundColor: active
                            ? `${colors.primary}14`
                            : colors.background,
                          borderColor: active ? colors.primary : colors.border,
                          opacity: pressed ? 0.85 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.catIconCircle,
                          {
                            backgroundColor: active
                              ? colors.primary
                              : colors.secondary,
                          },
                        ]}
                      >
                        <Ionicons
                          name={cat.icon}
                          size={16}
                          color={active ? "#FFFFFF" : colors.mutedForeground}
                        />
                      </View>
                      <Text
                        style={[
                          styles.catLabel,
                          {
                            color: active ? colors.primary : colors.foreground,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {cat.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {/* Title Field */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>
                {isSavings ? "Group name" : "List title"}
              </Text>
              <TextInput
                autoFocus={!isEditing}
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
                placeholderTextColor={colors.mutedForeground}
                maxLength={100}
                style={inputStyle("title")}
              />
            </View>

            {/* ========== CONTRIBUTION FIELDS ========== */}
            {isContribution ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Target goal (optional)
                  </Text>
                  <View style={styles.amountCurrencyRow}>
                    <TextInput
                      value={targetAmount}
                      onChangeText={(v) =>
                        setTargetAmount(v.replace(/[^\d]/g, ""))
                      }
                      onFocus={() => setFocusedField("goal")}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Flexible amount"
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="number-pad"
                      maxLength={12}
                      style={[inputStyle("goal"), { flex: 1 }]}
                    />
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.currencyRow}
                      style={{ flexGrow: 0, maxWidth: 152 }}
                    >
                      {CURRENCIES.map((code) => {
                        const active = currency === code;
                        return (
                          <Pressable
                            key={code}
                            onPress={() => setCurrency(code)}
                            style={[
                              styles.currencyPill,
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : colors.secondary,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.currencyText,
                                {
                                  color: active ? "#FFFFFF" : colors.foreground,
                                },
                              ]}
                            >
                              {code}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                </View>

                {/* Quick Self-Join Card */}
                {!isEditing && currentUserName ? (
                  <View
                    style={[
                      styles.softCard,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Pressable
                      onPress={() => setIncludeSelf((v) => !v)}
                      style={styles.checkRow}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: includeSelf }}
                    >
                      <Ionicons
                        name={includeSelf ? "checkbox" : "square-outline"}
                        size={20}
                        color={
                          includeSelf ? colors.primary : colors.mutedForeground
                        }
                      />
                      <Text
                        style={[
                          styles.checkLabel,
                          { color: colors.foreground },
                        ]}
                      >
                        Add me ({currentUserName})
                      </Text>
                    </Pressable>

                    {includeSelf ? (
                      <View style={styles.selfRow}>
                        <TextInput
                          value={myAmount}
                          onChangeText={(v) =>
                            setMyAmount(v.replace(/[^\d]/g, ""))
                          }
                          onFocus={() => setFocusedField("myAmount")}
                          onBlur={() => setFocusedField(null)}
                          placeholder={`My amount (${currency})`}
                          placeholderTextColor={colors.mutedForeground}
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
                                  ? "rgba(22, 163, 74, 0.16)"
                                  : "rgba(245, 158, 11, 0.16)",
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
                              myStatus === "paid" ? "#15803D" : "#B45309"
                            }
                          />
                          <Text
                            style={[
                              styles.statusToggleText,
                              {
                                color:
                                  myStatus === "paid" ? "#15803D" : "#B45309",
                              },
                            ]}
                          >
                            {myStatus === "paid" ? "Paid" : "Pending"}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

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
                          onPress={() => setFrequency(opt.id)}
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
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Amount per member
                  </Text>
                  <View style={styles.amountCurrencyRow}>
                    <TextInput
                      value={amountPerMember}
                      onChangeText={(v) =>
                        setAmountPerMember(v.replace(/[^\d]/g, ""))
                      }
                      onFocus={() => setFocusedField("savingsAmount")}
                      onBlur={() => setFocusedField(null)}
                      placeholder="e.g. 20,000"
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="number-pad"
                      maxLength={12}
                      style={[inputStyle("savingsAmount"), { flex: 1 }]}
                    />
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.currencyRow}
                      style={{ flexGrow: 0, maxWidth: 152 }}
                    >
                      {CURRENCIES.map((code) => {
                        const active = currency === code;
                        return (
                          <Pressable
                            key={code}
                            onPress={() => setCurrency(code)}
                            style={[
                              styles.currencyPill,
                              {
                                backgroundColor: active
                                  ? colors.primary
                                  : colors.secondary,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.currencyText,
                                {
                                  color: active ? "#FFFFFF" : colors.foreground,
                                },
                              ]}
                            >
                              {code}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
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
                          : "Start date, deadline & agreement"}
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
                      <View style={styles.twoCol}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text
                            style={[
                              styles.miniLabel,
                              { color: colors.mutedForeground },
                            ]}
                          >
                            Start date
                          </Text>
                          <TextInput
                            value={startDate}
                            onChangeText={setStartDate}
                            placeholder="YYYY-MM-DD"
                            placeholderTextColor={colors.mutedForeground}
                            maxLength={10}
                            style={[
                              styles.compactInput,
                              {
                                color: colors.foreground,
                                backgroundColor: colors.card,
                                borderColor: colors.border,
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
                            Deadline
                          </Text>
                          <TextInput
                            value={paymentDeadline}
                            onChangeText={setPaymentDeadline}
                            placeholder="e.g. 5th of month"
                            placeholderTextColor={colors.mutedForeground}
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
                        </View>
                      </View>
                      <TextInput
                        value={rules}
                        onChangeText={setRules}
                        placeholder="Group agreement or rules (optional)"
                        placeholderTextColor={colors.mutedForeground}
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

            {/* ========== ATTENDANCE FIELDS ========== */}
            {isAttendance ? (
              <>
                <View style={styles.fieldGroup}>
                  <Text style={[styles.label, { color: colors.mutedForeground }]}>
                    Note or venue (optional)
                  </Text>
                  <TextInput
                    value={description}
                    onChangeText={setDescription}
                    onFocus={() => setFocusedField("desc")}
                    onBlur={() => setFocusedField(null)}
                    placeholder="e.g. Kigali Heights · 10:00 AM"
                    placeholderTextColor={colors.mutedForeground}
                    maxLength={140}
                    style={inputStyle("desc")}
                  />
                </View>

                {!isEditing && currentUserName ? (
                  <View style={styles.fieldGroup}>
                    <Text
                      style={[styles.label, { color: colors.mutedForeground }]}
                    >
                      Your attendance
                    </Text>
                    <View style={styles.attendanceRow}>
                      {(
                        [
                          {
                            id: "paid" as const,
                            label: "Present",
                            icon: "checkmark-circle" as const,
                            color: "#15803D",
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
                            color: "#B45309",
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
                                  ? `${opt.color}18`
                                  : colors.background,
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
                                styles.attendancePillText,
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
                ) : null}
              </>
            ) : null}

            {/* ========== OPTIONAL BANK / MOMO DETAILS (Contribution & Group Savings) ========== */}
            {!isAttendance ? (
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
                    <Text
                      style={[
                        styles.accordionTitle,
                        { color: colors.foreground },
                      ]}
                    >
                      Bank / Mobile Money details
                    </Text>
                    <Text
                      style={[
                        styles.accordionMeta,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {accountNumber.trim()
                        ? `${provider} · ${accountNumber.trim()}`
                        : "Optional — let members copy account info"}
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
                      {(
                        [
                          { id: "mobile_money" as const, label: "Mobile Money" },
                          { id: "bank_account" as const, label: "Bank Account" },
                        ]
                      ).map((opt) => {
                        const active = paymentMethod === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              setPaymentMethod(opt.id);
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
                                    ? "#FFFFFF"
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

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.presetRow}
                    >
                      {providerPresets.map((preset) => {
                        const active = provider === preset;
                        return (
                          <Pressable
                            key={preset}
                            onPress={() => setProvider(preset)}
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
                              {preset}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    <TextInput
                      value={accountNumber}
                      onChangeText={setAccountNumber}
                      placeholder={
                        paymentMethod === "bank_account"
                          ? "Account number"
                          : "MoMo phone or merchant code"
                      }
                      placeholderTextColor={colors.mutedForeground}
                      maxLength={60}
                      style={[
                        styles.compactInput,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    />
                    <TextInput
                      value={accountHolderName}
                      onChangeText={setAccountHolderName}
                      placeholder="Account holder name"
                      placeholderTextColor={colors.mutedForeground}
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
                        placeholderTextColor={colors.mutedForeground}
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

            {error ? (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: "rgba(239, 68, 68, 0.1)" },
                ]}
              >
                <Ionicons name="alert-circle" size={16} color="#DC2626" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Pinned Bottom Action Bar */}
          <View
            style={[
              styles.footer,
              {
                borderTopColor: colors.border,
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
                {
                  backgroundColor: colors.primary,
                  opacity: !canSubmit ? 0.42 : pressed ? 0.88 : 1,
                  transform: [{ scale: pressed && canSubmit ? 0.99 : 1 }],
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={19}
                    color="#FFFFFF"
                  />
                  <Text style={styles.submitText}>{submitLabel}</Text>
                </>
              )}
            </Pressable>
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
    backgroundColor: "rgba(0, 0, 0, 0.54)",
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
    maxHeight: "90%",
    overflow: "hidden",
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
    gap: 11,
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  headerIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 17.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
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
    paddingBottom: 16,
    gap: 14,
  },
  categoryGrid: {
    flexDirection: "row",
    gap: 8,
  },
  catTile: {
    flex: 1,
    borderRadius: 15,
    borderWidth: 1.5,
    paddingVertical: 11,
    paddingHorizontal: 8,
    alignItems: "center",
    gap: 6,
  },
  catIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  catLabel: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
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
    fontFamily: "Inter_600SemiBold",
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
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  submitBtn: {
    height: 50,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});
