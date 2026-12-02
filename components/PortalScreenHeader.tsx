import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useRouter } from "expo-router";
import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

/** Consistent frosted navigation bar for organiser tasks pushed from the portal. */
export function PortalScreenHeader({
  title,
  subtitle,
  icon = "chevron-back",
  disabled,
  compact = false,
  rightSlot,
}: {
  title: string;
  subtitle?: string;
  icon?: "chevron-back" | "close";
  disabled?: boolean;
  compact?: boolean;
  rightSlot?: React.ReactNode;
}) {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const topPad = insets.top;

  const surfaceTint = palette.dark ? "rgba(10, 12, 16, 0.80)" : "rgba(255, 255, 255, 0.88)";
  const pillBg = palette.dark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.06)";
  const pillBorder = palette.dark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.09)";

  return (
    <View
      style={[
        styles.wrapper,
        {
          borderBottomColor: palette.line,
          backgroundColor: Platform.OS === "ios" ? "transparent" : palette.canvas,
        },
      ]}
    >
      {Platform.OS === "ios" ? (
        <BlurView
          intensity={palette.dark ? 55 : 70}
          tint={palette.dark ? "dark" : "light"}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      <View
        style={[
          styles.inner,
          {
            paddingTop: topPad + (compact ? 4 : 8),
            paddingBottom: compact ? 8 : 11,
            backgroundColor: Platform.OS === "ios" ? surfaceTint : "transparent",
          },
        ]}
      >
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace("/business/dashboard" as any)
          }
          disabled={disabled}
          style={({ pressed }) => [
            styles.backBtn,
            {
              backgroundColor: pillBg,
              borderColor: pillBorder,
              opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={icon === "close" ? "Close" : "Go back"}
        >
          <Ionicons name={icon} size={20} color={palette.text} />
        </Pressable>

        <View style={styles.copy}>
          <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle && !compact ? (
            <Text style={[styles.subtitle, { color: palette.muted }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  inner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontSize: 19,
    lineHeight: 23,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.35,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_500Medium",
  },
  rightSlot: {
    flexShrink: 0,
  },
});
