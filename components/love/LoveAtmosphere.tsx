import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { StyleSheet, View } from "react-native";

/**
 * Signature FindLove atmospheric backdrop inspired by midnight obsidian + subtle
 * slate-indigo top sheen with a whisper of rose warmth near the crown.
 * Place as the first child inside a full-screen `position: relative` container.
 */
export const LoveAtmosphere = React.memo(function LoveAtmosphere({
  variant = "default",
}: {
  variant?: "default" | "hero" | "chat";
}) {
  const topColors: readonly [string, string, string] =
    variant === "hero"
      ? ["rgba(255, 31, 107, 0.28)", "rgba(28, 22, 38, 0.65)", "rgba(7, 7, 11, 0)"]
      : variant === "chat"
        ? ["rgba(38, 42, 62, 0.52)", "rgba(18, 20, 30, 0.28)", "rgba(7, 7, 11, 0)"]
        : ["rgba(38, 42, 62, 0.62)", "rgba(20, 22, 34, 0.30)", "rgba(7, 7, 11, 0)"];

  return (
    <View
      pointerEvents="none"
      renderToHardwareTextureAndroid
      shouldRasterizeIOS
      style={StyleSheet.absoluteFill}
    >
      <LinearGradient
        colors={topColors}
        locations={[0, 0.42, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={[
          styles.topWash,
          variant === "hero" && styles.topWashHero,
        ]}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  topWash: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 300,
  },
  topWashHero: {
    height: 360,
  },
});
