import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { useColors } from "@/hooks/useColors";
import type { LoveAccountType } from "@/utils/findLoveMembership";

const ROSE = "#FF1F6B";
const ROSE_SOFT = "rgba(255, 31, 107, 0.16)";
const GOLD = "#F5B82E";
const GOLD_BRIGHT = "#FFD262";
const GOLD_SOFT = "rgba(245, 184, 46, 0.16)";

const VERIFIED_ICON_SIZE = {
  sm: 15,
  md: 18,
  lg: 21,
} as const;

/**
 * Distinct FindLove verified seal by account tier:
 * - Private VIP: Luxury Gold verified seal (#F5B82E)
 * - Public: Vivid Rose verified seal (#FF1F6B)
 */
export function LoveVerifiedBadge({
  type,
  size = "md",
  showLabel = false,
}: {
  type: LoveAccountType;
  size?: "sm" | "md" | "lg";
  /** Renders a compact pill ("Private Verified" / "Public Verified") instead of bare icon. */
  showLabel?: boolean;
}) {
  const isPrivate = type === "private";
  const iconSize = VERIFIED_ICON_SIZE[size];
  const color = isPrivate ? GOLD : ROSE;
  const accessibilityLabel = isPrivate
    ? "Verified Private VIP member"
    : "Verified Public member";

  if (showLabel) {
    return (
      <View
        style={[
          styles.verifiedPill,
          size === "sm" && styles.verifiedPillSm,
          {
            backgroundColor: isPrivate ? GOLD_SOFT : ROSE_SOFT,
            borderColor: isPrivate
              ? "rgba(245, 184, 46, 0.42)"
              : "rgba(255, 31, 107, 0.36)",
          },
        ]}
        accessible
        accessibilityLabel={accessibilityLabel}
      >
        <MaterialIcons name="verified" size={size === "sm" ? 12 : 14} color={color} />
        <Text
          style={[
            styles.verifiedPillText,
            size === "sm" && styles.verifiedPillTextSm,
            { color: isPrivate ? GOLD_BRIGHT : "#FF6FA0" },
          ]}
        >
          {isPrivate ? "Private Verified" : "Public Verified"}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.verifiedWrap,
        isPrivate && styles.verifiedPrivateGlow,
      ]}
      accessible
      accessibilityLabel={accessibilityLabel}
    >
      <MaterialIcons name="verified" size={iconSize} color={color} />
    </View>
  );
}

/**
 * PUBLIC / PRIVATE badge. Pass the member's ACTUAL account type (active
 * membership), never the option they picked at sign-up.
 *
 * `iconOnly` is for showing OTHER members, with no text label: a luxury gold
 * diamond for Private VIP, a subtle frosted glass people badge for Public.
 */
export function MembershipBadge({
  type,
  size = "md",
  onImage,
  iconOnly,
}: {
  type: LoveAccountType;
  size?: "sm" | "md";
  /** Over a photo: solid, high-contrast colours. */
  onImage?: boolean;
  iconOnly?: boolean;
}) {
  const colors = useColors();
  const isPrivate = type === "private";
  const small = size === "sm";

  if (iconOnly) {
    const diameter = small ? 18 : 22;
    return (
      <View
        style={[
          styles.icon,
          {
            width: diameter,
            height: diameter,
            backgroundColor: isPrivate ? GOLD : "rgba(15, 16, 22, 0.62)",
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: isPrivate
              ? "rgba(255, 236, 179, 0.55)"
              : "rgba(255, 255, 255, 0.22)",
          },
        ]}
        accessible
        accessibilityLabel={isPrivate ? "Private VIP member" : "Public member"}
      >
        <Ionicons
          name={isPrivate ? "diamond" : "people"}
          size={small ? 10 : 12}
          color={isPrivate ? "#141108" : "#FFFFFF"}
        />
      </View>
    );
  }

  const background = isPrivate
    ? onImage
      ? GOLD
      : GOLD_SOFT
    : onImage
      ? "rgba(15, 16, 22, 0.62)"
      : "rgba(255, 255, 255, 0.08)";
  const foreground = isPrivate ? (onImage ? "#141108" : GOLD_BRIGHT) : "#E4E7EE";

  return (
    <View
      style={[
        styles.badge,
        small && styles.small,
        {
          backgroundColor: background,
          borderColor: isPrivate
            ? "rgba(245, 184, 46, 0.45)"
            : colors.border,
        },
      ]}
      accessible
      accessibilityLabel={isPrivate ? "Private VIP account" : "Public account"}
    >
      <Ionicons name={isPrivate ? "diamond" : "people"} size={small ? 9 : 12} color={foreground} />
      <Text style={[styles.text, small && styles.smallText, { color: foreground }]}>
        {isPrivate ? "PRIVATE" : "PUBLIC"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  verifiedWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  verifiedPrivateGlow: {
    shadowColor: GOLD,
    shadowOpacity: 0.45,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
  },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  verifiedPillSm: {
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  verifiedPillText: {
    fontSize: 11,
    letterSpacing: 0.3,
    fontFamily: "Inter_700Bold",
  },
  verifiedPillTextSm: {
    fontSize: 10,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  icon: { alignItems: "center", justifyContent: "center", borderRadius: 99 },
  small: { gap: 3, paddingHorizontal: 6, paddingVertical: 2 },
  text: { fontSize: 11, letterSpacing: 0.8, fontFamily: "Inter_700Bold" },
  smallText: { fontSize: 9, letterSpacing: 0.6 },
});
