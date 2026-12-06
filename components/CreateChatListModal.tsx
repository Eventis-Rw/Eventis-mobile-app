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
  Text,
  TextInput,
  View,
} from "react-native";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";
import {
  type ChatListEntryStatus,
  type CreateChatListInput,
} from "@/utils/chatLists";

const CURRENCIES = ["RWF", "USD", "UGX", "KES", "EUR"] as const;

export interface CreateChatListModalProps {
  visible: boolean;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatarUrl?: string;
  onClose: () => void;
  onCreate: (input: CreateChatListInput) => Promise<void>;
}

/**
 * Compact in-chat bottom sheet to create a shared contribution list directly
 * inside the conversation without navigating away to another screen.
 */
export function CreateChatListModal({
  visible,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  onClose,
  onCreate,
}: CreateChatListModalProps) {
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();

  const [title, setTitle] = useState("");
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>("RWF");
  const [targetAmount, setTargetAmount] = useState("");
  const [includeSelf, setIncludeSelf] = useState(true);
  const [myAmount, setMyAmount] = useState("");
  const [myStatus, setMyStatus] = useState<ChatListEntryStatus>("pending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    setTitle("");
    setCurrency("RWF");
    setTargetAmount("");
    setIncludeSelf(Boolean(currentUserName));
    setMyAmount("");
    setMyStatus("pending");
    setError("");
  }, [visible, currentUserName]);

  const canSubmit = title.trim().length >= 2 && !busy;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      const parsedGoal = targetAmount.trim()
        ? Math.round(Number(targetAmount.replace(/[^\d]/g, "")))
        : undefined;
      const parsedMine = myAmount.trim()
        ? Math.round(Number(myAmount.replace(/[^\d]/g, "")))
        : undefined;

      await onCreate({
        title: title.trim(),
        currency,
        targetAmount:
          parsedGoal && Number.isFinite(parsedGoal) && parsedGoal > 0
            ? parsedGoal
            : undefined,
        includeSelf: Boolean(includeSelf && currentUserName?.trim()),
        selfName: currentUserName?.trim() || undefined,
        selfUserId: currentUserId,
        selfAvatarUrl: currentUserAvatarUrl || undefined,
        selfAmount:
          parsedMine && Number.isFinite(parsedMine) && parsedMine > 0
            ? parsedMine
            : undefined,
        selfStatus: myStatus,
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not create this list. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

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
          accessibilityLabel="Close create list"
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16) + 12,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.foreground }]}>
                New contribution list
              </Text>
              <Text style={[styles.sub, { color: colors.mutedForeground }]}>
                Members tap to join, add their amount, and mark Paid or Pending
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={[styles.closeBtn, { backgroundColor: colors.secondary }]}
            >
              <Ionicons name="close" size={19} color={colors.foreground} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>
                List title
              </Text>
              <TextInput
                autoFocus
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Weekend Trip to Gisenyi"
                placeholderTextColor={colors.mutedForeground}
                maxLength={100}
                style={[
                  styles.input,
                  {
                    color: colors.foreground,
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                  },
                ]}
              />
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={[styles.label, { color: colors.mutedForeground }]}>
                  Target goal (optional)
                </Text>
                <TextInput
                  value={targetAmount}
                  onChangeText={(v) => setTargetAmount(v.replace(/[^\d]/g, ""))}
                  placeholder="Flexible"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  maxLength={12}
                  style={[
                    styles.input,
                    {
                      color: colors.foreground,
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                    },
                  ]}
                />
              </View>

              <View style={{ gap: 6 }}>
                <Text style={[styles.label, { color: colors.mutedForeground }]}>
                  Currency
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.currencyRow}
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
                            { color: active ? "#FFFFFF" : colors.foreground },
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

            {/* Quick self-join toggle */}
            {currentUserName ? (
              <View
                style={[
                  styles.selfBox,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Pressable
                  onPress={() => setIncludeSelf((v) => !v)}
                  style={styles.selfToggleRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: includeSelf }}
                >
                  <Ionicons
                    name={includeSelf ? "checkbox" : "square-outline"}
                    size={20}
                    color={includeSelf ? colors.primary : colors.mutedForeground}
                  />
                  <Text style={[styles.selfToggleText, { color: colors.foreground }]}>
                    Add me ({currentUserName}) to the list
                  </Text>
                </Pressable>

                {includeSelf ? (
                  <View style={styles.selfInputsRow}>
                    <TextInput
                      value={myAmount}
                      onChangeText={(v) => setMyAmount(v.replace(/[^\d]/g, ""))}
                      placeholder={`My amount (${currency})`}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="number-pad"
                      maxLength={12}
                      style={[
                        styles.selfAmountInput,
                        {
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={() =>
                        setMyStatus((s) => (s === "paid" ? "pending" : "paid"))
                      }
                      style={[
                        styles.selfStatusBtn,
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
                        color={myStatus === "paid" ? "#15803D" : "#B45309"}
                      />
                      <Text
                        style={[
                          styles.selfStatusText,
                          {
                            color: myStatus === "paid" ? "#15803D" : "#B45309",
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

            {error ? (
              <Text style={[styles.error, { color: colors.destructive }]}>
                {error}
              </Text>
            ) : null}

            <Pressable
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              accessibilityRole="button"
              accessibilityLabel="Create shared list"
              style={({ pressed }) => [
                styles.submitBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: !canSubmit ? 0.45 : pressed ? 0.85 : 1,
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.submitText}>Post list to chat</Text>
                </>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: 10,
    maxHeight: "86%",
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 12,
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
    fontSize: 17.5,
    fontFamily: "Inter_700Bold",
  },
  sub: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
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
    paddingBottom: 10,
    gap: 14,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  twoCol: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
  },
  currencyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 44,
  },
  currencyPill: {
    paddingHorizontal: 11,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  currencyText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  selfBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  selfToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  selfToggleText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  selfInputsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  selfAmountInput: {
    flex: 1,
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 11,
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  selfStatusBtn: {
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  selfStatusText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  error: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  submitBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 2,
  },
  submitText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});
