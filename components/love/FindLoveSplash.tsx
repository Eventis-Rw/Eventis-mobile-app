import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useRef } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  FadeOut,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import eventisColors from "@/constants/colors";
import { useColors } from "@/hooks/useColors";

/** Duration of the FindLove splash animation (2 seconds). */
export const FINDLOVE_SPLASH_MS = 2000;

function fireImpact(style: Haptics.ImpactFeedbackStyle) {
  if (Platform.OS === "web") return;
  void Haptics.impactAsync(style).catch(() => {});
}

function fireSuccess() {
  if (Platform.OS === "web") return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/**
 * Tactile Heartbeat Preloader for FindLove:
 * 1. Appears in Eventis's Amber-Gold with a soft first "lub-DUB" heartbeat + expanding halo ring.
 * 2. Anticipation squeeze morphs the heart into FindLove Vivid Rose with a deeper second "lub-DUB"
 *    heartbeat + radiant Rose ripple ring.
 * 3. Luminous bloom reveals FindLove cleanly in 2.0s. Tapping anywhere skips immediately.
 */
export function FindLoveSplash({ onDone }: { onDone: () => void }) {
  const colors = useColors();
  const eventisPrimary = eventisColors.dark.primary;
  const heartScale = useSharedValue(0.92);
  const heartOpacity = useSharedValue(1);
  const colorMorph = useSharedValue(0); // 0 = Eventis Amber-Gold, 1 = FindLove Vivid Rose
  const goldRing = useSharedValue(0);
  const roseRing = useSharedValue(0);
  const roseGlow = useSharedValue(0);
  const containerOpacity = useSharedValue(1);
  const doneCalled = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [];
  };

  const finish = () => {
    if (doneCalled.current) return;
    doneCalled.current = true;
    clearTimers();
    onDone();
  };

  useEffect(() => {
    // Synchronized two-beat "lub-DUB" heartbeat haptics matching the visual pulses
    const schedule = (ms: number, fn: () => void) => {
      timersRef.current.push(setTimeout(() => {
        if (!doneCalled.current) fn();
      }, ms));
    };

    // Beat 1 (Eventis Amber-Gold): lub -> DUB
    schedule(110, () => fireImpact(Haptics.ImpactFeedbackStyle.Light));
    schedule(280, () => fireImpact(Haptics.ImpactFeedbackStyle.Medium));
    // Beat 2 (FindLove Vivid Rose ignition): lub -> strong DUB
    schedule(680, () => fireImpact(Haptics.ImpactFeedbackStyle.Light));
    schedule(860, () => fireImpact(Haptics.ImpactFeedbackStyle.Heavy));
    // Final reveal bloom confirmation
    schedule(1180, () => fireSuccess());

    // 1. Scale animation synced to the two lub-DUB beats + final luminous bloom
    heartScale.value = withSequence(
      // Beat 1: lub-DUB
      withTiming(1.12, { duration: 180, easing: Easing.out(Easing.cubic) }),
      withTiming(0.98, { duration: 120, easing: Easing.inOut(Easing.quad) }),
      withTiming(1.06, { duration: 150, easing: Easing.out(Easing.quad) }),
      withTiming(0.96, { duration: 190, easing: Easing.inOut(Easing.quad) }),
      // Anticipation squeeze + Beat 2: deeper Rose lub-DUB
      withTiming(0.84, { duration: 180, easing: Easing.bezier(0.25, 0.1, 0.25, 1) }),
      withTiming(1.18, { duration: 190, easing: Easing.out(Easing.cubic) }),
      withTiming(1.02, { duration: 140, easing: Easing.inOut(Easing.quad) }),
      // Clean luminous bloom reveal
      withTiming(1.72, { duration: 390, easing: Easing.out(Easing.cubic) }),
    );

    // 2. Color morph from Eventis Amber-Gold to FindLove Vivid Rose during the second beat
    colorMorph.value = withDelay(
      560,
      withTiming(1, { duration: 460, easing: Easing.inOut(Easing.cubic) }),
    );

    // 3. Expanding heartbeat ripple rings (Beat 1 Gold, Beat 2 Vivid Rose)
    goldRing.value = withDelay(
      140,
      withTiming(1, { duration: 560, easing: Easing.out(Easing.cubic) }),
    );
    roseRing.value = withDelay(
      820,
      withTiming(1, { duration: 680, easing: Easing.out(Easing.cubic) }),
    );
    roseGlow.value = withSequence(
      withDelay(640, withTiming(1, { duration: 360, easing: Easing.out(Easing.quad) })),
      withDelay(180, withTiming(0, { duration: 380, easing: Easing.out(Easing.cubic) })),
    );

    // 4. Clean heart fade-out during final bloom (1180ms -> 1540ms)
    heartOpacity.value = withDelay(
      1180,
      withTiming(0, { duration: 360, easing: Easing.out(Easing.cubic) }),
    );

    // 5. Complete smoothly without exposing raw background flash
    containerOpacity.value = withSequence(
      withDelay(
        1540,
        withTiming(1, { duration: 120, easing: Easing.linear }, (finished) => {
          if (finished) {
            runOnJS(finish)();
          }
        }),
      ),
    );

    // 6. Fallback timer at exactly 2000ms
    schedule(FINDLOVE_SPLASH_MS, finish);

    return () => clearTimers();
  }, [onDone]);

  const heartContainerStyle = useAnimatedStyle(() => ({
    opacity: heartOpacity.value,
    transform: [{ scale: heartScale.value }],
  }));

  const eventisLayerStyle = useAnimatedStyle(() => ({
    opacity: 1 - colorMorph.value,
  }));

  const roseLayerStyle = useAnimatedStyle(() => ({
    opacity: colorMorph.value,
  }));

  const goldRingStyle = useAnimatedStyle(() => ({
    opacity: goldRing.value === 0 ? 0 : (1 - goldRing.value) * 0.45,
    transform: [{ scale: 0.9 + goldRing.value * 1.5 }],
  }));

  const roseRingStyle = useAnimatedStyle(() => ({
    opacity: roseRing.value === 0 ? 0 : (1 - roseRing.value) * 0.58,
    transform: [{ scale: 0.9 + roseRing.value * 2.1 }],
  }));

  const roseGlowStyle = useAnimatedStyle(() => ({
    opacity: roseGlow.value * 0.28,
    transform: [{ scale: 0.85 + roseGlow.value * 0.45 }],
  }));

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  return (
    <Animated.View
      exiting={FadeOut.duration(200)}
      style={[styles.root, { backgroundColor: colors.background }, containerStyle]}
    >
      <Pressable
        onPress={finish}
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel="Skip intro and open FindLove"
      >
        <View style={styles.center}>
          {/* Soft radiant ambient Rose aura blooming on the second heartbeat */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ambientGlow,
              { backgroundColor: colors.primary },
              roseGlowStyle,
            ]}
          />

          {/* Heartbeat ripple ring 1 (Eventis Amber-Gold) */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.rippleRing,
              { borderColor: eventisPrimary },
              goldRingStyle,
            ]}
          />

          {/* Heartbeat ripple ring 2 (FindLove Vivid Rose) */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.rippleRing,
              { borderColor: colors.primary },
              roseRingStyle,
            ]}
          />

          <Animated.View style={[styles.heartBox, heartContainerStyle]}>
            {/* Eventis Primary Heart Layer */}
            <Animated.View style={[StyleSheet.absoluteFill, styles.iconCenter, eventisLayerStyle]}>
              <Ionicons name="heart" size={92} color={eventisPrimary} />
            </Animated.View>

            {/* FindLove Vivid Rose Heart Layer */}
            <Animated.View style={[StyleSheet.absoluteFill, styles.iconCenter, roseLayerStyle]}>
              <Ionicons name="heart" size={92} color={colors.primary} />
            </Animated.View>
          </Animated.View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 999,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  ambientGlow: {
    position: "absolute",
    width: 170,
    height: 170,
    borderRadius: 85,
  },
  rippleRing: {
    position: "absolute",
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: 2,
  },
  heartBox: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
  },
  iconCenter: {
    alignItems: "center",
    justifyContent: "center",
  },
});
