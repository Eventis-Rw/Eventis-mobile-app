import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import React, { useMemo } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

const MAX_SWIPE_X = 64;
const TRIGGER_X = 46;

type SwipeToReplyRowProps = {
  enabled: boolean;
  accentColor: string;
  onReply: () => void;
  /** Enables right-to-left swipe to open Message Info (WhatsApp style, typically for own messages). */
  infoEnabled?: boolean;
  onInfo?: () => void;
  children: React.ReactNode;
};

/**
 * Ultra-lightweight bi-directional swipe wrapper designed for high-velocity chat FlatLists:
 * - Slide Left → Right: Reply (`onReply`)
 * - Slide Right → Left: Message Info (`onInfo`, when `infoEnabled`)
 *
 * Uses a single shared value and a single `Gesture.Pan()` configured with
 * `failOffsetY([-10, 10])` so vertical scrolling and fast flings ALWAYS win immediately.
 */
export const SwipeToReplyRow = React.memo(function SwipeToReplyRow({
  enabled,
  accentColor,
  onReply,
  infoEnabled = false,
  onInfo,
  children,
}: SwipeToReplyRowProps) {
  const canInfo = Boolean(infoEnabled && onInfo);
  if ((!enabled && !canInfo) || Platform.OS === "web") {
    return <View>{children}</View>;
  }

  return (
    <SwipeToReplyInteractive
      replyEnabled={enabled}
      infoEnabled={canInfo}
      accentColor={accentColor}
      onReply={onReply}
      onInfo={onInfo}
    >
      {children}
    </SwipeToReplyInteractive>
  );
});

const SwipeToReplyInteractive = React.memo(function SwipeToReplyInteractive({
  replyEnabled,
  infoEnabled,
  accentColor,
  onReply,
  onInfo,
  children,
}: {
  replyEnabled: boolean;
  infoEnabled: boolean;
  accentColor: string;
  onReply: () => void;
  onInfo?: () => void;
  children: React.ReactNode;
}) {
  const translateX = useSharedValue(0);

  const pan = useMemo(() => {
    let gesture = Gesture.Pan().failOffsetY([-10, 10]);

    if (replyEnabled && infoEnabled) {
      gesture = gesture.activeOffsetX([-18, 18]);
    } else if (replyEnabled) {
      gesture = gesture.activeOffsetX(18).failOffsetX(-10);
    } else {
      gesture = gesture.activeOffsetX(-18).failOffsetX(10);
    }

    return gesture
      .onUpdate((event) => {
        const dx = event.translationX;
        if (dx > 0) {
          if (!replyEnabled) {
            translateX.value = 0;
            return;
          }
          const damped =
            dx <= TRIGGER_X ? dx : TRIGGER_X + (dx - TRIGGER_X) * 0.35;
          translateX.value = Math.min(MAX_SWIPE_X, damped);
        } else if (dx < 0) {
          if (!infoEnabled) {
            translateX.value = 0;
            return;
          }
          const abs = -dx;
          const damped =
            abs <= TRIGGER_X ? abs : TRIGGER_X + (abs - TRIGGER_X) * 0.35;
          translateX.value = -Math.min(MAX_SWIPE_X, damped);
        } else {
          translateX.value = 0;
        }
      })
      .onEnd(() => {
        const current = translateX.value;
        const shouldReply = replyEnabled && current >= TRIGGER_X;
        const shouldInfo = infoEnabled && current <= -TRIGGER_X;
        translateX.value = withSpring(0, {
          damping: 22,
          stiffness: 290,
          mass: 0.7,
        });
        if (shouldReply) {
          runOnJS(onReply)();
        } else if (shouldInfo && onInfo) {
          runOnJS(onInfo)();
        }
      })
      .onFinalize(() => {
        if (translateX.value !== 0) {
          translateX.value = withSpring(0, {
            damping: 22,
            stiffness: 290,
            mass: 0.7,
          });
        }
      });
  }, [infoEnabled, onInfo, onReply, replyEnabled, translateX]);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const replyIconStyle = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.max(0, translateX.value / TRIGGER_X));
    return {
      opacity: progress < 0.12 ? 0 : progress,
      transform: [
        { translateX: Math.min(16, translateX.value * 0.25) },
        { scale: 0.65 + 0.35 * progress },
      ],
    };
  });

  const infoIconStyle = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.max(0, -translateX.value / TRIGGER_X));
    return {
      opacity: progress < 0.12 ? 0 : progress,
      transform: [
        { translateX: Math.max(-16, translateX.value * 0.25) },
        { scale: 0.65 + 0.35 * progress },
      ],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.container}>
        {replyEnabled ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.replyIndicator, replyIconStyle]}
          >
            <View style={styles.actionBadge}>
              <MaterialCommunityIcons name="reply" size={17} color={accentColor} />
            </View>
          </Animated.View>
        ) : null}

        {infoEnabled ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.infoIndicator, infoIconStyle]}
          >
            <View style={styles.actionBadge}>
              <Ionicons
                name="information-circle-outline"
                size={18}
                color={accentColor}
              />
            </View>
          </Animated.View>
        ) : null}

        <Animated.View style={contentStyle}>{children}</Animated.View>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  container: {
    position: "relative",
    justifyContent: "center",
  },
  replyIndicator: {
    position: "absolute",
    left: 6,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 0,
  },
  infoIndicator: {
    position: "absolute",
    right: 6,
    top: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 0,
  },
  actionBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
});
