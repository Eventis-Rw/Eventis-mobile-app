import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

export function floatingHeaderTopOffset(topInset: number): number {
  return (Platform.OS === "web" ? 56 : topInset) + 6;
}

export function floatingHeaderClearance(topInset: number, extra = 12): number {
  return floatingHeaderTopOffset(topInset) + 46 + extra;
}

/**
 * Reusable floating liquid-glass header with a seamless feathered top veil so
 * scrolled lists and cards glide cleanly underneath the glass controls instead
 * of getting hard-clipped at a flat horizontal edge.
 */
export function FloatingGlassHeader({
  title,
  subtitle,
  topInset,
  onBack,
  backIcon = "chevron-back",
  backDisabled = false,
  onTitlePress,
  right,
  maxWidth = 720,
  veilBaseRgb = "7, 7, 11",
}: {
  title: string;
  subtitle?: string;
  topInset: number;
  onBack?: () => void;
  backIcon?: "chevron-back" | "close";
  backDisabled?: boolean;
  onTitlePress?: () => void;
  right?: React.ReactNode;
  maxWidth?: number;
  veilBaseRgb?: string;
}) {
  const topOffset = floatingHeaderTopOffset(topInset);

  const pillInner = (
    <>
      {Platform.OS === "ios" ? (
        <BlurView
          tint="systemChromeMaterialDark"
          intensity={72}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      <LinearGradient
        colors={[
          "rgba(255, 255, 255, 0.14)",
          "rgba(255, 255, 255, 0.03)",
          "rgba(255, 255, 255, 0)",
        ]}
        locations={[0, 0.45, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.specularSheen}
        pointerEvents="none"
      />
      <View style={styles.pillCopy}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </>
  );

  return (
    <>
      {/* Seamless feathered top gradient veil so content melts smoothly underneath */}
      <View pointerEvents="none" style={[styles.topVeil, { height: topOffset + 72 }]}>
        <LinearGradient
          colors={[
            `rgba(${veilBaseRgb}, 0.96)`,
            `rgba(${veilBaseRgb}, 0.80)`,
            `rgba(${veilBaseRgb}, 0.34)`,
            `rgba(${veilBaseRgb}, 0)`,
          ]}
          locations={[0, 0.48, 0.78, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* Floating glass row */}
      <View
        pointerEvents="box-none"
        style={[styles.bar, { top: topOffset, maxWidth }]}
      >
        {onBack ? (
          <Pressable
            onPress={onBack}
            disabled={backDisabled}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={backIcon === "close" ? "Close" : "Go back"}
            style={({ pressed }) => [
              styles.iconCircle,
              {
                opacity: backDisabled ? 0.45 : pressed ? 0.78 : 1,
                transform: [{ scale: pressed ? 0.94 : 1 }],
              },
            ]}
          >
            {Platform.OS === "ios" ? (
              <BlurView
                tint="systemChromeMaterialDark"
                intensity={72}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}
            <LinearGradient
              colors={[
                "rgba(255, 255, 255, 0.14)",
                "rgba(255, 255, 255, 0.02)",
                "rgba(255, 255, 255, 0)",
              ]}
              locations={[0, 0.45, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.specularSheen}
              pointerEvents="none"
            />
            <Ionicons
              name={backIcon}
              size={backIcon === "close" ? 19 : 20}
              color="#FFFFFF"
              style={backIcon === "chevron-back" ? { marginLeft: -1 } : undefined}
            />
          </Pressable>
        ) : (
          <View style={styles.spacer} />
        )}

        <View style={styles.pillHost}>
          {onTitlePress ? (
            <Pressable
              onPress={onTitlePress}
              accessibilityRole="header"
              style={({ pressed }) => [
                styles.titlePill,
                subtitle ? styles.titlePillTall : null,
                pressed && { opacity: 0.84, transform: [{ scale: 0.985 }] },
              ]}
            >
              {pillInner}
            </Pressable>
          ) : (
            <View
              accessibilityRole="header"
              style={[styles.titlePill, subtitle ? styles.titlePillTall : null]}
            >
              {pillInner}
            </View>
          )}
        </View>

        <View style={styles.rightSlot}>{right ?? <View style={styles.spacer} />}</View>
      </View>
    </>
  );
}

const glassSurface = {
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: "rgba(255, 255, 255, 0.18)",
  backgroundColor:
    Platform.OS === "ios"
      ? "rgba(28, 30, 42, 0.52)"
      : "rgba(24, 26, 36, 0.88)",
  shadowColor: "#000000",
  shadowOpacity: 0.34,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 5,
} as const;

const styles = StyleSheet.create({
  topVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
  },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    width: "100%",
    alignSelf: "center",
    zIndex: 22,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 10,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    ...glassSurface,
  },
  spacer: {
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
    paddingHorizontal: 18,
    paddingVertical: 6,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    ...glassSurface,
  },
  titlePillTall: {
    minHeight: 42,
    paddingVertical: 5,
  },
  specularSheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 22,
  },
  pillCopy: {
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: "#FFFFFF",
    fontSize: 14.5,
    lineHeight: 18,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.25,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 10.5,
    lineHeight: 13,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  rightSlot: {
    minWidth: 38,
    alignItems: "flex-end",
    justifyContent: "center",
  },
});
