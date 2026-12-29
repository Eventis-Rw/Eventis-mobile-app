import React from "react";
import { Platform, ScrollView, StyleSheet, Text, View } from "react-native";

import { Logo } from "@/components/Logo";
import { ProfileSubHeader } from "@/components/profile/ProfileSubHeader";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { APP_VERSION } from "@/components/settings/SupportSettings";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { openEventisWebPage } from "@/utils/openEventisWeb";

export default function AboutScreen() {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ProfileSubHeader title="About" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Logo variant="primary" style={styles.logo} />
          <Text style={styles.name}>Eventis</Text>
          <Text style={styles.tagline}>
            Discover events, book tickets, and go live in your city.
          </Text>
          <Text style={styles.version}>
            Version {APP_VERSION} · {Platform.OS === "ios" ? "iOS" : Platform.OS === "android" ? "Android" : "Web"}
          </Text>
        </View>

        <SettingsGroup title="Legal">
          <SettingsRow
            icon="document-text-outline"
            label="Terms & Conditions"
            external
            onPress={() => void openEventisWebPage("terms")}
          />
          <SettingsRow
            icon="lock-closed-outline"
            label="Privacy Policy"
            external
            onPress={() => void openEventisWebPage("privacy")}
          />
          <SettingsRow
            icon="people-outline"
            label="Community Guidelines"
            external
            onPress={() => void openEventisWebPage("guidelines")}
          />
        </SettingsGroup>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 18, gap: 26 },
  hero: { alignItems: "center", gap: 8, paddingVertical: 14 },
  logo: { width: 76, height: 76 },
  name: { color: "#FFFFFF", fontSize: 22, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  tagline: {
    color: "rgba(255, 255, 255, 0.64)",
    fontSize: 14,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    paddingHorizontal: 20,
  },
  version: {
    color: "rgba(255, 255, 255, 0.38)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
});
