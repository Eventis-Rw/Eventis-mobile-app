import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

/** Consistent floating liquid-glass header for organiser tasks pushed from the portal. */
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
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const topPad = insets.top;

  return (
    <View
      style={[
        styles.inner,
        {
          paddingTop: topPad + (compact ? 4 : 8),
          paddingBottom: compact ? 8 : 10,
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
            opacity: disabled ? 0.45 : pressed ? 0.74 : 1,
            transform: [{ scale: pressed ? 0.94 : 1 }],
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={icon === "close" ? "Close" : "Go back"}
      >
        {Platform.OS === "ios" ? (
          <BlurView intensity={72} tint="systemChromeMaterialDark" style={StyleSheet.absoluteFill} pointerEvents="none" />
        ) : null}
        <LinearGradient
          colors={["rgba(255, 255, 255, 0.14)", "rgba(255, 255, 255, 0.02)", "rgba(255, 255, 255, 0)"]}
          locations={[0, 0.45, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.sheen}
          pointerEvents="none"
        />
        <Ionicons name={icon} size={icon === "close" ? 19 : 20} color="#FFFFFF" style={icon === "chevron-back" ? { marginLeft: -1 } : undefined} />
      </Pressable>

      <View style={styles.pillHost}>
        <View style={styles.titlePill}>
          {Platform.OS === "ios" ? (
            <BlurView intensity={72} tint="systemChromeMaterialDark" style={StyleSheet.absoluteFill} pointerEvents="none" />
          ) : null}
          <LinearGradient
            colors={["rgba(255, 255, 255, 0.14)", "rgba(255, 255, 255, 0.03)", "rgba(255, 255, 255, 0)"]}
            locations={[0, 0.45, 1]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={styles.sheen}
            pointerEvents="none"
          />
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle && !compact ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : <View style={styles.placeholder} />}
    </View>
  );
}

const styles = StyleSheet.create({
  inner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    backgroundColor: Platform.OS === "ios" ? "rgba(28, 30, 42, 0.52)" : "rgba(24, 26, 36, 0.88)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.34,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  placeholder: {
    width: 38,
    height: 38,
  },
  pillHost: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  titlePill: {
    maxWidth: "100%",
    minHeight: 38,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    backgroundColor: Platform.OS === "ios" ? "rgba(28, 30, 42, 0.52)" : "rgba(24, 26, 36, 0.88)",
    paddingHorizontal: 18,
    paddingVertical: 5,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.34,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  sheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 22,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 14.5,
    lineHeight: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 10.5,
    lineHeight: 13,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  rightSlot: {
    flexShrink: 0,
  },
});
