import { useRouter } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { ProfileSubHeader } from "@/components/profile/ProfileSubHeader";
import { SectionState } from "@/components/profile/ProfileSection";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

const PUBLIC_ITEMS = [
  "Your name and profile photo in chats and event comments",
  "Your name and pass code with the organiser when you book a ticket",
];

const PRIVATE_ITEMS = [
  "Your sign-in email and phone number",
  "Your saved events and ticket history",
  "Your direct messages",
];

export default function PrivacyVisibilityScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();

  if (!user) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ProfileSubHeader title="Privacy" />
        <View style={styles.content}>
          <SectionState
            kind="empty"
            icon="person-outline"
            title="Sign in to view privacy details"
            message="Privacy details belong to your account."
            actionLabel="Sign in"
            onAction={() => router.replace("/auth/login" as any)}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ProfileSubHeader title="Privacy" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>VISIBLE TO OTHERS</Text>
          <View style={styles.list}>
            {PUBLIC_ITEMS.map((item, i) => (
              <Text key={item} style={[styles.item, i > 0 && styles.divider]}>
                {item}
              </Text>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>PRIVATE TO YOU</Text>
          <View style={styles.list}>
            {PRIVATE_ITEMS.map((item, i) => (
              <Text key={item} style={[styles.item, i > 0 && styles.divider]}>
                {item}
              </Text>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 14, gap: 24 },
  section: { gap: 8 },
  sectionTitle: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 12,
    letterSpacing: 0.7,
    fontFamily: "Inter_600SemiBold",
  },
  list: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  item: {
    color: "rgba(255, 255, 255, 0.82)",
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    paddingVertical: 14,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
});
