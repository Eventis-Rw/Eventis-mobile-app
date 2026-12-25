import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";

const STEPS = ["Application", "Choose plan", "Create profile"];

export function OrganiserFlowHeader({
  title,
  step,
  showSteps = false,
  canGoBack = true,
  onBack,
}: {
  title: string;
  step?: number;
  showSteps?: boolean;
  canGoBack?: boolean;
  onBack?: () => void;
}) {
  const palette = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const shouldShowSteps = showSteps && typeof step === "number";

  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <View style={styles.row}>
        {canGoBack ? (
          <Pressable
            onPress={() => {
              if (onBack) {
                onBack();
              } else if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/(tabs)" as any);
              }
            }}
            style={({ pressed }) => [
              styles.back,
              { opacity: pressed ? 0.74 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            {Platform.OS === "ios" ? (
              <BlurView tint="systemChromeMaterialDark" intensity={72} style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <LinearGradient
              colors={["rgba(255, 255, 255, 0.14)", "rgba(255, 255, 255, 0.02)", "rgba(255, 255, 255, 0)"]}
              locations={[0, 0.45, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.sheen}
              pointerEvents="none"
            />
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" style={{ marginLeft: -1 }} />
          </Pressable>
        ) : (
          <View style={styles.placeholder} />
        )}

        <View style={styles.pillHost}>
          <View style={styles.titlePill}>
            {Platform.OS === "ios" ? (
              <BlurView tint="systemChromeMaterialDark" intensity={72} style={StyleSheet.absoluteFill} pointerEvents="none" />
            ) : null}
            <LinearGradient
              colors={["rgba(255, 255, 255, 0.14)", "rgba(255, 255, 255, 0.03)", "rgba(255, 255, 255, 0)"]}
              locations={[0, 0.45, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.sheen}
              pointerEvents="none"
            />
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            {shouldShowSteps ? (
              <Text style={styles.meta} numberOfLines={1}>
                {STEPS[step - 1]} · {step} of {STEPS.length}
              </Text>
            ) : null}
          </View>
        </View>

        {shouldShowSteps ? (
          <View style={[styles.step, { backgroundColor: palette.blueSoft }]}>
            <Text style={[styles.stepText, { color: palette.accent }]}>{step}</Text>
          </View>
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>

      {shouldShowSteps ? (
        <View style={styles.progress}>
          {STEPS.map((label, index) => (
            <View key={label} style={[styles.segment, { backgroundColor: index < step ? palette.blue : palette.line }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingBottom: 10, gap: 11 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  back: {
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
  placeholder: { width: 38, height: 38 },
  pillHost: { flex: 1, minWidth: 0, alignItems: "center" },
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
  title: { color: "#FFFFFF", fontSize: 14.5, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  meta: { color: "rgba(255, 255, 255, 0.58)", fontSize: 10.5, fontFamily: "Inter_500Medium", marginTop: 1 },
  step: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  stepText: { fontSize: 13, fontFamily: "Inter_700Bold" },
  progress: { flexDirection: "row", gap: 6 },
  segment: { height: 3, flex: 1, borderRadius: 2 },
});
