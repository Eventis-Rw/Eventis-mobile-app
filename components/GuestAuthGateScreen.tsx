import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { mainTabBarHeight } from "@/constants/tabLayout";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

export interface GuestAuthGateScreenProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  caption: string;
  accentColor?: string;
}

/**
 * Clean full-page Login / Sign up gate shown inside signed-in-only tabs
 * (Chat, Create, FindLove, Live) while keeping the full bottom tab bar visible.
 * Uses solid Eventis branding colors with no gradients.
 */
export function GuestAuthGateScreen({
  icon,
  title,
  caption,
  accentColor,
}: GuestAuthGateScreenProps) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const brand = accentColor ?? colors.primary;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.content,
          {
            paddingTop: insets.top + 32,
            paddingBottom: mainTabBarHeight(insets.bottom) + 28,
          },
        ]}
      >
        <View style={[styles.iconBadge, { backgroundColor: brand }]}>
          <Ionicons name={icon} size={34} color={colors.primaryForeground} />
        </View>

        <Text style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[styles.caption, { color: colors.mutedForeground }]}>
          {caption}
        </Text>

        <View style={styles.actions}>
          <Pressable
            onPress={() => router.push("/auth/register" as any)}
            accessibilityRole="button"
            accessibilityLabel="Sign up for Eventis"
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: brand,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
              Sign up
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push("/auth/login" as any)}
            accessibilityRole="button"
            accessibilityLabel="Log in to Eventis"
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                backgroundColor: colors.surface,
                borderColor: brand,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.secondaryBtnText, { color: brand }]}>
              Log in
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  iconBadge: {
    width: 74,
    height: 74,
    borderRadius: 37,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  caption: {
    marginTop: 8,
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    maxWidth: 300,
  },
  actions: {
    width: "100%",
    maxWidth: 300,
    marginTop: 28,
    gap: 11,
  },
  primaryBtn: {
    height: 50,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  secondaryBtn: {
    height: 50,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontSize: 15.5,
    fontFamily: "Inter_600SemiBold",
  },
});
