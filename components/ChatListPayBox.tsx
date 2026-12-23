import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import React, { useMemo, useState } from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import {
  buildListPayOptions,
  formatListAmount,
  formatPaymentDetailsCopyText,
  type ListPayOption,
  type ListPaymentDetails,
} from "@/utils/chatLists";

const MTN_LOGO = require("@/assets/images/mtn-logo.png");
const AIRTEL_LOGO = require("@/assets/images/airtel-logo.png");

export interface ChatListPayBoxProps {
  details: ListPaymentDetails;
  currency?: string;
  amount?: number;
  canEdit?: boolean;
  onEdit?: () => void;
  onToast?: (message: string) => void;
}

/**
 * Clean, familiar payment selector modeled on Eventis Organiser Checkout:
 * shows MTN MoMo & Airtel Money (including cross-network eKash), Bank, or Other
 * with 1-tap Copy and 1-tap Dial to Pay.
 */
export function ChatListPayBox({
  details,
  currency = "RWF",
  amount,
  canEdit = false,
  onEdit,
  onToast,
}: ChatListPayBoxProps) {
  const colors = useChatColors();
  const options = useMemo(
    () => buildListPayOptions(details, amount, currency),
    [details, amount, currency],
  );
  const [selectedId, setSelectedId] = useState<string>(options[0]?.id ?? "");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selected =
    options.find((opt) => opt.id === selectedId) ?? options[0] ?? null;

  const copyValue = async (opt: ListPayOption) => {
    await Clipboard.setStringAsync(opt.copyValue).catch(() => {});
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setCopiedId(opt.id);
    setTimeout(() => setCopiedId((curr) => (curr === opt.id ? null : curr)), 2200);
    onToast?.(`Copied ${opt.copyLabel}`);
  };

  const dialToPay = async (opt: ListPayOption) => {
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    // Always copy the account number (for eKash) or USSD code so the user can paste if needed.
    await Clipboard.setStringAsync(opt.copyValue).catch(() => {});
    setCopiedId(opt.id);
    setTimeout(() => setCopiedId((curr) => (curr === opt.id ? null : curr)), 2600);

    if (!opt.ussdCode) {
      onToast?.(`Copied ${opt.copyLabel}`);
      return;
    }

    onToast?.(
      opt.viaEkash
        ? `Copied ${details.accountNumber} · Opening ${opt.title} eKash…`
        : `Dialing ${opt.ussdCode}…`,
    );
    const dialUrl = `tel:${encodeURIComponent(opt.ussdCode)}`;
    try {
      await Linking.openURL(dialUrl);
    } catch {
      onToast?.(`Copied ${opt.ussdCode} — paste in your phone dialer`);
    }
  };

  const formattedAmt =
    amount && amount > 0 ? formatListAmount(amount, currency) : "";
  const positiveInk = colors.isDark ? "#4ADE80" : "#15803D";
  const positiveBg = colors.isDark
    ? "rgba(34, 197, 94, 0.18)"
    : "rgba(22, 163, 74, 0.14)";
  const surfaceBg = colors.isDark
    ? "rgba(255, 255, 255, 0.04)"
    : colors.card;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: surfaceBg, borderColor: colors.border },
      ]}
    >
      {/* Compact Receiver Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.headerLabel, { color: colors.mutedForeground }]}>
            Pay to {details.accountHolderName}
          </Text>
          <Text
            style={[styles.headerAccount, { color: colors.foreground }]}
            numberOfLines={1}
            selectable
          >
            {details.provider} · {details.accountNumber}
          </Text>
        </View>
        <View style={styles.headerRight}>
          <Pressable
            onPress={() => {
              void Clipboard.setStringAsync(
                formatPaymentDetailsCopyText(details, currency),
              ).catch(() => {});
              onToast?.("Payment details copied");
            }}
            hitSlop={6}
            style={[
              styles.smallHeaderBtn,
              { backgroundColor: colors.secondary },
            ]}
            accessibilityLabel="Copy all payment details"
          >
            <Ionicons name="copy-outline" size={14} color={colors.foreground} />
          </Pressable>
          {canEdit && onEdit ? (
            <Pressable
              onPress={onEdit}
              hitSlop={6}
              style={[
                styles.smallHeaderBtn,
                { backgroundColor: colors.secondary },
              ]}
              accessibilityLabel="Edit payment information"
            >
              <Ionicons name="pencil-outline" size={14} color={colors.primary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Network / Method Cards (MTN MoMo, Airtel Money, eKash, Bank, Other) */}
      <View style={styles.list}>
        {options.map((opt) => {
          const isSelected = selected?.id === opt.id;
          const isCopied = copiedId === opt.id;
          const isMtn = opt.brand === "mtn";
          const isAirtel = opt.brand === "airtel";

          return (
            <Pressable
              key={opt.id}
              onPress={() => setSelectedId(opt.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              style={[
                styles.optionRow,
                {
                  backgroundColor: isSelected
                    ? `${colors.primary}10`
                    : colors.card,
                  borderColor: isSelected ? colors.primary : colors.border,
                  borderWidth: isSelected ? 1.5 : 1,
                },
              ]}
            >
              {isMtn || isAirtel ? (
                <View
                  style={[
                    styles.logoBox,
                    { backgroundColor: isMtn ? "#FFCC00" : "#FFFFFF" },
                  ]}
                >
                  <Image
                    source={isMtn ? MTN_LOGO : AIRTEL_LOGO}
                    style={styles.logoImg}
                    resizeMode="contain"
                  />
                </View>
              ) : (
                <View
                  style={[
                    styles.logoBox,
                    { backgroundColor: `${colors.primary}16` },
                  ]}
                >
                  <Ionicons
                    name={
                      opt.brand === "bank" ? "business-outline" : "card-outline"
                    }
                    size={18}
                    color={colors.primary}
                  />
                </View>
              )}

              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.titleLine}>
                  <Text
                    style={[styles.optionTitle, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {opt.title}
                  </Text>
                  {opt.badge ? (
                    <View
                      style={[
                        styles.ekashBadge,
                        { backgroundColor: `${colors.primary}18` },
                      ]}
                    >
                      <Text
                        style={[
                          styles.ekashBadgeText,
                          { color: colors.primary },
                        ]}
                      >
                        {opt.badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.optionSub,
                    {
                      color: opt.ussdCode
                        ? colors.primary
                        : colors.mutedForeground,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {opt.ussdCode ? `${opt.ussdCode} · ${opt.subtitle}` : opt.subtitle}
                </Text>
              </View>

              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  void copyValue(opt);
                }}
                hitSlop={6}
                style={[
                  styles.copyChip,
                  {
                    backgroundColor: isCopied ? positiveBg : colors.secondary,
                  },
                ]}
              >
                <Ionicons
                  name={isCopied ? "checkmark" : "copy-outline"}
                  size={12}
                  color={isCopied ? positiveInk : colors.foreground}
                />
                <Text
                  style={[
                    styles.copyChipText,
                    { color: isCopied ? positiveInk : colors.foreground },
                  ]}
                >
                  {isCopied ? "Copied" : "Copy"}
                </Text>
              </Pressable>
            </Pressable>
          );
        })}
      </View>

      {/* Primary Action Button (Dial to Pay for MTN / Airtel / eKash, or Copy Account for Bank/Other) */}
      {selected ? (
        <Pressable
          onPress={() => void dialToPay(selected)}
          accessibilityRole="button"
          accessibilityLabel={
            selected.ussdCode
              ? `Dial ${selected.title} to pay`
              : `Copy ${selected.copyLabel}`
          }
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.primary,
              opacity: pressed ? 0.86 : 1,
            },
          ]}
        >
          <Ionicons
            name={selected.ussdCode ? "call-outline" : "copy-outline"}
            size={16}
            color={colors.primaryForeground}
          />
          <Text
            style={[
              styles.primaryBtnText,
              { color: colors.primaryForeground },
            ]}
          >
            {selected.ussdCode
              ? selected.viaEkash
                ? `Pay via ${selected.title} eKash${formattedAmt ? ` (${formattedAmt})` : ""}`
                : `Dial ${selected.title}${formattedAmt ? ` · ${formattedAmt}` : ""}`
              : `Copy ${selected.copyLabel}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 15,
    borderWidth: 1,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  headerAccount: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    marginTop: 1,
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  smallHeaderBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  list: {
    padding: 11,
    gap: 8,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    padding: 9,
  },
  logoBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    padding: 4,
  },
  logoImg: {
    width: 30,
    height: 30,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  optionTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  ekashBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  ekashBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  optionSub: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  copyChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    height: 26,
    borderRadius: 999,
  },
  copyChipText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  primaryBtn: {
    marginHorizontal: 11,
    marginBottom: 11,
    height: 44,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  primaryBtnText: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
});
