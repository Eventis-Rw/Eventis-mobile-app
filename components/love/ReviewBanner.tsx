import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
import { useColors } from "@/hooks/useColors";
import { loveReviewNotice } from "@/utils/findLoveOnboarding";

/** Pending approval leaves discovery and profile views available. */
export function ReviewBanner() {
  const colors = useColors();
  const { onboardingStep, verification, requiresPayment, reload } = useMyLoveProfile();
  const title = onboardingStep === "complete" ? loveReviewNotice(verification, requiresPayment) : null;
  if (!title) return null;
  return (
    <View style={[styles.banner, { backgroundColor: colors.secondary, borderColor: colors.border }]} accessibilityRole="text">
      <Ionicons name="time-outline" size={21} color={colors.primary} />
      <View style={styles.copy}>
        <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>You can explore profiles. Connecting and messaging unlock after approval.</Text>
        <Pressable onPress={() => void reload()} accessibilityRole="button" accessibilityLabel="Check verification status" hitSlop={8}>
          <Text style={[styles.title, { color: colors.primary }]}>Check status</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: "row", gap: 10, marginHorizontal: 16, marginBottom: 12, padding: 14, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  copy: { flex: 1, gap: 4 },
  title: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  body: { fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
});
