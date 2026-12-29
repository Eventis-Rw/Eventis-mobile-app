import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

export interface ReactionBurstItem {
  id: string;
  emoji: string;
  risePx: number;
  swayPx: number;
  driftX: number;
  tiltDeg: number;
  durationMs: number;
  size: number;
}

const HEART_EMOJIS = ["❤️", "💛", "❤️", "🔥", "💛", "👏"] as const;

let burstSeq = 0;

export function createReactionBurst(customEmoji?: string): ReactionBurstItem {
  burstSeq += 1;
  const emoji =
    customEmoji ?? HEART_EMOJIS[burstSeq % HEART_EMOJIS.length];
  const sign = burstSeq % 2 === 0 ? 1 : -1;
  return {
    id: `rx_${Date.now()}_${burstSeq}`,
    emoji,
    risePx: 210 + (burstSeq % 5) * 22,
    swayPx: sign * (12 + (burstSeq % 4) * 6),
    driftX: ((burstSeq % 7) - 3) * 7,
    tiltDeg: sign * (8 + (burstSeq % 3) * 5),
    durationMs: 1450 + (burstSeq % 4) * 180,
    size: 24 + (burstSeq % 3) * 4,
  };
}

function FloatingReactionParticle({
  item,
  onDone,
}: {
  item: ReactionBurstItem;
  onDone: (id: string) => void;
}) {
  const progress = useSharedValue(0);
  const pop = useSharedValue(0.35);

  useEffect(() => {
    pop.value = withSequence(
      withTiming(1.18, { duration: 170, easing: Easing.out(Easing.back(1.8)) }),
      withTiming(0.95, { duration: 200, easing: Easing.out(Easing.quad) }),
    );
    progress.value = withTiming(
      1,
      { duration: item.durationMs, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(onDone)(item.id);
      },
    );
    return () => {
      cancelAnimation(progress);
      cancelAnimation(pop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const translateY = -p * item.risePx;
    const sway = Math.sin(p * Math.PI * 2.2) * item.swayPx;
    const translateX = item.driftX * p + sway;
    const opacity = p < 0.14 ? p / 0.14 : p > 0.68 ? Math.max(0, (1 - p) / 0.32) : 1;
    const scale = pop.value * (1 - p * 0.22);
    const rotate = `${Math.sin(p * Math.PI * 2) * item.tiltDeg}deg`;
    return {
      opacity,
      transform: [{ translateX }, { translateY }, { scale }, { rotate }],
    };
  });

  return (
    <Animated.Text
      style={[styles.emoji, { fontSize: item.size }, animStyle]}
    >
      {item.emoji}
    </Animated.Text>
  );
}

/**
 * TikTok Live–style multi-particle floating reaction stream rising along the
 * right edge. Supports rapid-fire tap bursts and synced remote viewer hearts.
 */
export function LiveReactionStream({
  bursts,
  bottom,
  onDone,
}: {
  bursts: ReactionBurstItem[];
  bottom: number;
  onDone: (id: string) => void;
}) {
  if (bursts.length === 0) return null;
  return (
    <View
      pointerEvents="none"
      style={[styles.stage, { bottom }]}
    >
      {bursts.map((item) => (
        <FloatingReactionParticle key={item.id} item={item} onDone={onDone} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: "absolute",
    right: 16,
    width: 72,
    height: 280,
    alignItems: "center",
    justifyContent: "flex-end",
    zIndex: 14,
  },
  emoji: {
    position: "absolute",
    bottom: 0,
    textShadowColor: "rgba(0, 0, 0, 0.45)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
});
