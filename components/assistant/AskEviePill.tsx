import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useColors } from "@/hooks/useColors";
import { hapticTick } from "@/utils/haptics";

/**
 * Leading "Ask Evie" entry in the Home category row.
 * Uses a bare 25px Ionicon matching CategoryPill's exact icon height & label baseline.
 */
export function AskEviePill() {
  const router = useRouter();
  const colors = useColors();

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask Evie, the Eventis assistant"
        onPress={() => {
          hapticTick();
          router.push("/assistant?platform=EVENTIS" as any);
        }}
        style={({ pressed }) => [
          styles.item,
          {
            opacity: pressed ? 0.78 : 1,
            transform: [{ scale: pressed ? 0.92 : 1 }],
          },
        ]}
      >
        <Ionicons
          name="chatbubble-ellipses-outline"
          size={25}
          color={colors.primary}
        />
        <Text
          numberOfLines={1}
          style={[styles.label, { color: colors.primary }]}
        >
          Ask Evie
        </Text>
        <View style={styles.barSpacer} />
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
  item: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 58,
    paddingHorizontal: 6,
    paddingTop: 2,
    gap: 5,
  },
  label: {
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: -0.1,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  barSpacer: {
    width: 20,
    height: 2.5,
    borderRadius: 999,
    marginTop: 1,
    backgroundColor: "transparent",
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 30,
    marginLeft: 8,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
});
