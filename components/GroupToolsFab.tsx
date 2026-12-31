import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo } from "react";
import { Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { hapticLight, hapticTick } from "@/utils/haptics";

const FAB_SIZE = 52;
const EDGE_MARGIN = 14;
const HIDE_ZONE_HEIGHT = 44;
const HIDE_ZONE_RADIUS = 64;
const SPRING_CONFIG = {
  damping: 19,
  stiffness: 230,
  mass: 0.72,
};

function clamp(value: number, min: number, max: number) {
  "worklet";
  return Math.min(Math.max(value, min), max);
}

export interface GroupToolsFabProps {
  visible: boolean;
  topOffset: number;
  bottomOffset: number;
  activeCount?: number;
  accentColor?: string;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  label?: string;
  hint?: string;
  onPress: () => void;
  onHide?: () => void;
}

/**
 * Draggable, edge-snapping Eventis Gold floating button for Group Tools (Polls & Lists).
 * - Clamped cleanly between the chat header and bottom composer dock.
 * - Snaps magnetically to the nearest left or right edge on release.
 * - Dragging reveals a bottom-center "Hide" drop target so users can dismiss it anytime.
 */
export function GroupToolsFab({
  visible,
  topOffset,
  bottomOffset,
  activeCount = 0,
  accentColor = "#0A84FF",
  icon = "grid",
  label = "Group tools: Polls and Lists",
  hint = "Tap to open Polls and Lists, or drag to reposition or hide",
  onPress,
  onHide,
}: GroupToolsFabProps) {
  const { width, height } = useWindowDimensions();

  const minY = Math.max(72, topOffset);
  const maxY = Math.max(minY + 12, height - bottomOffset - FAB_SIZE);
  const leftEdge = EDGE_MARGIN;
  const rightEdge = Math.max(EDGE_MARGIN, width - FAB_SIZE - EDGE_MARGIN);

  // Center coordinates of the bottom "Hide" drop target
  const hideCenterX = width / 2;
  const hideCenterY = Math.max(
    minY + 40,
    height - bottomOffset - HIDE_ZONE_HEIGHT / 2 - 4,
  );

  const initialY = clamp(maxY - 58, minY, maxY);

  const translateX = useSharedValue(rightEdge);
  const translateY = useSharedValue(initialY);
  const startX = useSharedValue(rightEdge);
  const startY = useSharedValue(initialY);
  const dragging = useSharedValue(0);
  const hoveringHide = useSharedValue(0);
  const wasHoveringHide = useSharedValue(false);
  const visibility = useSharedValue(visible ? 1 : 0);
  const anchoredSide = useSharedValue<"left" | "right">("right");
  const initialized = useSharedValue(false);

  // Keep position aligned cleanly when screen dimensions or dock/header bounds change.
  useEffect(() => {
    if (!initialized.value) {
      initialized.value = true;
      translateX.value = rightEdge;
      translateY.value = clamp(maxY - 58, minY, maxY);
      return;
    }
    translateX.value = withSpring(
      anchoredSide.value === "left" ? leftEdge : rightEdge,
      SPRING_CONFIG,
    );
    translateY.value = withSpring(
      clamp(translateY.value, minY, maxY),
      SPRING_CONFIG,
    );
  }, [
    anchoredSide,
    initialized,
    leftEdge,
    maxY,
    minY,
    rightEdge,
    translateX,
    translateY,
  ]);

  useEffect(() => {
    visibility.value = withTiming(visible ? 1 : 0, {
      duration: visible ? 190 : 130,
    });
  }, [visible, visibility]);

  const triggerSnapHaptic = () => {
    hapticLight();
  };

  const triggerZoneHaptic = () => {
    hapticTick();
  };

  const triggerHide = () => {
    hapticLight();
    onHide?.();
  };

  const canHide = Boolean(onHide);

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(6)
      .onStart(() => {
        startX.value = translateX.value;
        startY.value = translateY.value;
        wasHoveringHide.value = false;
        hoveringHide.value = 0;
        dragging.value = withTiming(1, { duration: 130 });
      })
      .onUpdate((event) => {
        const nextX = clamp(
          startX.value + event.translationX,
          leftEdge - 4,
          rightEdge + 4,
        );
        const nextY = clamp(
          startY.value + event.translationY,
          minY,
          canHide ? Math.max(maxY, hideCenterY - FAB_SIZE / 2 + 12) : maxY,
        );
        translateX.value = nextX;
        translateY.value = nextY;

        if (canHide) {
          const cx = nextX + FAB_SIZE / 2;
          const cy = nextY + FAB_SIZE / 2;
          const dx = cx - hideCenterX;
          const dy = cy - hideCenterY;
          const inside = dx * dx + dy * dy <= HIDE_ZONE_RADIUS * HIDE_ZONE_RADIUS;
          if (inside !== wasHoveringHide.value) {
            wasHoveringHide.value = inside;
            hoveringHide.value = withTiming(inside ? 1 : 0, { duration: 120 });
            if (inside) {
              runOnJS(triggerZoneHaptic)();
            }
          }
        }
      })
      .onEnd((event) => {
        const shouldHide = canHide && wasHoveringHide.value;
        dragging.value = withTiming(0, { duration: 140 });
        hoveringHide.value = withTiming(0, { duration: 120 });
        wasHoveringHide.value = false;

        if (shouldHide) {
          // Reset back to default right-edge spot so re-enabling later starts cleanly.
          anchoredSide.value = "right";
          translateX.value = rightEdge;
          translateY.value = clamp(maxY - 58, minY, maxY);
          runOnJS(triggerHide)();
          return;
        }

        const projectedCenterX =
          translateX.value + FAB_SIZE / 2 + event.velocityX * 0.1;
        const snapLeft = projectedCenterX < width / 2;
        anchoredSide.value = snapLeft ? "left" : "right";
        translateX.value = withSpring(
          snapLeft ? leftEdge : rightEdge,
          SPRING_CONFIG,
        );
        const projectedY = translateY.value + event.velocityY * 0.06;
        translateY.value = withSpring(
          clamp(projectedY, minY, maxY),
          SPRING_CONFIG,
        );
        runOnJS(triggerSnapHaptic)();
      })
      .onFinalize(() => {
        dragging.value = withTiming(0, { duration: 140 });
        hoveringHide.value = withTiming(0, { duration: 120 });
        wasHoveringHide.value = false;
      });

    const tap = Gesture.Tap()
      .maxDuration(260)
      .runOnJS(true)
      .onEnd((_event, success) => {
        if (!success) return;
        hapticLight();
        onPress();
      });

    return Gesture.Exclusive(pan, tap);
  }, [
    anchoredSide,
    canHide,
    dragging,
    hideCenterX,
    hideCenterY,
    hoveringHide,
    leftEdge,
    maxY,
    minY,
    onHide,
    onPress,
    rightEdge,
    startX,
    startY,
    translateX,
    translateY,
    wasHoveringHide,
    width,
  ]);

  const animatedStyle = useAnimatedStyle(() => {
    const baseScale = 0.78 + visibility.value * 0.22;
    const dragBoost = 1 + dragging.value * 0.07 - hoveringHide.value * 0.16;
    return {
      opacity: visibility.value * (1 - hoveringHide.value * 0.18),
      transform: [
        { translateX: translateX.value },
        { translateY: translateY.value },
        { scale: baseScale * dragBoost },
      ],
    };
  });

  const hideTargetStyle = useAnimatedStyle(() => ({
    opacity: dragging.value * visibility.value,
    transform: [
      { translateY: (1 - dragging.value) * 18 },
      { scale: 0.92 + dragging.value * 0.08 + hoveringHide.value * 0.12 },
    ],
    backgroundColor:
      hoveringHide.value > 0.5
        ? "rgba(239, 68, 68, 0.26)"
        : "rgba(20, 20, 24, 0.90)",
    borderColor:
      hoveringHide.value > 0.5
        ? "rgba(239, 68, 68, 0.72)"
        : "rgba(255, 255, 255, 0.16)",
  }));

  return (
    <View
      pointerEvents={visible ? "box-none" : "none"}
      style={styles.overlay}
    >
      {canHide ? (
        <View
          pointerEvents="none"
          style={[
            styles.hideTargetWrap,
            { bottom: Math.max(12, bottomOffset + 4) },
          ]}
        >
          <Animated.View style={[styles.hideTargetPill, hideTargetStyle]}>
            <Ionicons name="close" size={16} color="#FFFFFF" />
            <Text style={styles.hideTargetText}>Hide</Text>
          </Animated.View>
        </View>
      ) : null}

      <GestureDetector gesture={gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={activeCount > 0 ? `${label}, ${activeCount} active` : label}
          accessibilityHint={hint}
          // Screen readers activate the view directly instead of through the gesture.
          accessibilityActions={[{ name: "activate" }]}
          onAccessibilityAction={onPress}
          style={[
            styles.fab,
            { backgroundColor: accentColor },
            animatedStyle,
          ]}
        >
          <View style={styles.innerRing}>
            <Ionicons name={icon} size={21} color="#FFFFFF" />
          </View>
          {activeCount > 0 ? (
            <View style={[styles.badge, { borderColor: accentColor }]}>
              <Text style={[styles.badgeText, { color: accentColor }]}>
                {activeCount > 9 ? "9+" : activeCount}
              </Text>
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 28,
    elevation: 28,
  },
  hideTargetWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  hideTargetPill: {
    height: HIDE_ZONE_HEIGHT,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  hideTargetText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  fab: {
    position: "absolute",
    top: 0,
    left: 0,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#000000",
        shadowOpacity: 0.42,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
      },
      android: {
        elevation: 28,
      },
      default: {
        boxShadow: "0px 6px 18px rgba(0, 0, 0, 0.4)",
      } as any,
    }),
  },
  innerRing: {
    width: FAB_SIZE - 4,
    height: FAB_SIZE - 4,
    borderRadius: (FAB_SIZE - 4) / 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.34)",
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: "#141418",
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    lineHeight: 13,
  },
});
