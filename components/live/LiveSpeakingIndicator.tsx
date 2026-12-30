import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View } from "react-native";

/** Calm, luminous speaking ring — animates only while speech is detected. */
function useSpeakingPulse(speaking: boolean) {
  const pulse = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduceMotion(value);
      })
      .catch(() => {});
    const listener = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    pulse.setValue(0);
    if (!speaking || reduceMotion) return;
    const animation = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    );
    animation.start();
    return () => {
      animation.stop();
      pulse.setValue(0);
    };
  }, [speaking, reduceMotion, pulse]);

  return { pulse, reduceMotion };
}

export function LiveSpeakingAvatar({
  speaking,
  size = "large",
  minimal = false,
  children,
}: {
  speaking: boolean;
  size?: "small" | "large";
  minimal?: boolean;
  children: React.ReactNode;
}) {
  const { pulse, reduceMotion } = useSpeakingPulse(speaking);
  const small = size === "small";

  return (
    <View style={[styles.wrap, { padding: small ? 3 : 6 }]}>
      {speaking && !reduceMotion ? (
        <Animated.View
          testID="live-speaking-halo"
          pointerEvents="none"
          style={[
            styles.halo,
            {
              opacity: pulse.interpolate({
                inputRange: [0, 0.7, 1],
                outputRange: [0.46, 0.14, 0],
              }),
              transform: [
                {
                  scale: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.96, small ? 1.2 : 1.18],
                  }),
                },
              ],
            },
          ]}
        />
      ) : null}
      <View
        style={[
          styles.ring,
          { padding: small ? 2.5 : 3.5 },
          minimal && !speaking && styles.ringIdle,
          speaking && styles.ringActive,
        ]}
      >
        {children}
      </View>
    </View>
  );
}

export function LiveSpeakingBars({ speaking }: { speaking: boolean }) {
  const { pulse } = useSpeakingPulse(speaking);
  if (!speaking) return null;
  return (
    <View
      testID="live-speaking-indicator"
      pointerEvents="none"
      style={styles.bars}
    >
      {[0, 1, 2].map((index) => (
        <Animated.View
          key={index}
          style={[
            styles.bar,
            {
              transform: [
                {
                  scaleY: pulse.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange:
                      index === 1 ? [1, 0.38, 1] : [0.38, 1, 0.38],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  halo: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "rgba(10, 132, 255, 0.75)",
    backgroundColor: "rgba(10, 132, 255, 0.08)",
  },
  ring: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "transparent",
  },
  ringIdle: {
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  ringActive: {
    borderWidth: 2,
    borderColor: "#0A84FF",
  },
  bars: {
    width: 12,
    height: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  bar: {
    width: 2,
    height: 10,
    borderRadius: 1,
    backgroundColor: "#0A84FF",
  },
});
