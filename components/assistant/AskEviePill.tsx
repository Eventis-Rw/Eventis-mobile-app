import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useColors } from "@/hooks/useColors";

/** Opens Evie from the start of the Home category row. */
export function AskEviePill() {
  const router = useRouter();
  const colors = useColors();

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask Evie, the support assistant"
        onPress={() => router.push("/assistant?platform=EVENTIS" as any)}
        style={({ pressed }) => [styles.item, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}
      >
        <View style={[styles.circle, { backgroundColor: colors.primary, shadowColor: colors.primary }]}>
          <Ionicons name="sparkles" size={19} color={colors.primaryForeground} />
        </View>
        <Text numberOfLines={1} style={styles.label}>
          Ask Evie
        </Text>
      </Pressable>
      <View style={styles.divider} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    marginRight: 10,
  },
  // Matches CategoryPill's height so the labels line up.
  item: {
    alignItems: "center",
    minWidth: 64,
    paddingHorizontal: 6,
    paddingTop: 2,
    paddingBottom: 9,
    gap: 5,
  },
  circle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginTop: -7,
    marginBottom: -6,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 9,
    elevation: 8,
  },
  label: {
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: -0.1,
    fontFamily: "Inter_700Bold",
    color: "#FFFFFF",
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 34,
    marginLeft: 10,
    backgroundColor: "rgba(255, 255, 255, 0.18)",
  },
});
