import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

export type InboxSwipeAction = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  backgroundColor: string;
  textColor?: string;
  onPress: () => void;
};

const ACTION_WIDTH = 74;
const SPRING_CONFIG = {
  damping: 22,
  stiffness: 260,
  mass: 0.75,
};

/**
 * High-performance WhatsApp-style swipeable inbox row:
 * - Slide right → reveals `leftActions` shortcuts (e.g. Mark Read / Mute / Profile)
 * - Slide left → reveals `rightActions` shortcuts (e.g. More / Mute / Delete)
 * - Uses a single `Gesture.Pan()` with `failOffsetY([-10, 10])` so fast vertical
 *   FlatList scrolling ALWAYS wins immediately with zero stutter.
 * - Automatically closes when `activeOpenId` changes to another row or `null`.
 */
export const SwipeableInboxRow = React.memo(function SwipeableInboxRow({
  rowId,
  activeOpenId,
  onSwipeOpen,
  leftActions = [],
  rightActions = [],
  rowBackgroundColor,
  children,
}: {
  rowId: string;
  activeOpenId: string | null;
  onSwipeOpen: (rowId: string | null) => void;
  leftActions?: InboxSwipeAction[];
  rightActions?: InboxSwipeAction[];
  rowBackgroundColor: string;
  children: React.ReactNode;
}) {
  if (Platform.OS === "web" || (leftActions.length === 0 && rightActions.length === 0)) {
    return <View>{children}</View>;
  }

  return (
    <SwipeableInboxRowNative
      rowId={rowId}
      activeOpenId={activeOpenId}
      onSwipeOpen={onSwipeOpen}
      leftActions={leftActions}
      rightActions={rightActions}
      rowBackgroundColor={rowBackgroundColor}
    >
      {children}
    </SwipeableInboxRowNative>
  );
});

const SwipeableInboxRowNative = React.memo(function SwipeableInboxRowNative({
  rowId,
  activeOpenId,
  onSwipeOpen,
  leftActions,
  rightActions,
  rowBackgroundColor,
  children,
}: {
  rowId: string;
  activeOpenId: string | null;
  onSwipeOpen: (rowId: string | null) => void;
  leftActions: InboxSwipeAction[];
  rightActions: InboxSwipeAction[];
  rowBackgroundColor: string;
  children: React.ReactNode;
}) {
  const maxLeft = leftActions.length * ACTION_WIDTH;
  const maxRight = rightActions.length * ACTION_WIDTH;

  const translateX = useSharedValue(0);
  const startX = useSharedValue(0);
  const [openSide, setOpenSide] = useState<"left" | "right" | null>(null);

  const notifyOpen = useCallback(
    (side: "left" | "right" | null) => {
      setOpenSide(side);
      if (side) {
        void Haptics.selectionAsync();
        onSwipeOpen(rowId);
      } else if (activeOpenId === rowId) {
        onSwipeOpen(null);
      }
    },
    [activeOpenId, onSwipeOpen, rowId],
  );

  // Close this row smoothly whenever another row opens or the list starts scrolling.
  useEffect(() => {
    if (activeOpenId !== rowId) {
      setOpenSide(null);
      if (translateX.value !== 0) {
        translateX.value = withSpring(0, SPRING_CONFIG);
      }
    }
  }, [activeOpenId, rowId, translateX]);

  const closeRow = useCallback(() => {
    setOpenSide(null);
    translateX.value = withSpring(0, SPRING_CONFIG);
    if (activeOpenId === rowId) onSwipeOpen(null);
  }, [activeOpenId, onSwipeOpen, rowId, translateX]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-14, 14])
        .failOffsetY([-10, 10])
        .onBegin(() => {
          startX.value = translateX.value;
        })
        .onUpdate((event) => {
          const raw = startX.value + event.translationX;
          if (raw > 0) {
            if (maxLeft === 0) {
              translateX.value = 0;
              return;
            }
            const overflow = raw > maxLeft ? maxLeft + (raw - maxLeft) * 0.25 : raw;
            translateX.value = Math.min(maxLeft + 24, overflow);
          } else {
            if (maxRight === 0) {
              translateX.value = 0;
              return;
            }
            const abs = -raw;
            const overflow = abs > maxRight ? maxRight + (abs - maxRight) * 0.25 : abs;
            translateX.value = -Math.min(maxRight + 24, overflow);
          }
        })
        .onEnd((event) => {
          const current = translateX.value;
          const vx = event.velocityX;
          let target = 0;

          if (current > 0 && maxLeft > 0) {
            if (current > maxLeft * 0.42 || vx > 420) {
              target = maxLeft;
            }
          } else if (current < 0 && maxRight > 0) {
            if (-current > maxRight * 0.42 || vx < -420) {
              target = -maxRight;
            }
          }

          translateX.value = withSpring(target, SPRING_CONFIG);
          const nextSide: "left" | "right" | null =
            target > 0 ? "left" : target < 0 ? "right" : null;
          runOnJS(notifyOpen)(nextSide);
        }),
    [maxLeft, maxRight, notifyOpen, startX, translateX],
  );

  const rowAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const leftTrayStyle = useAnimatedStyle(() => ({
    opacity: translateX.value > 2 ? 1 : 0,
  }));

  const rightTrayStyle = useAnimatedStyle(() => ({
    opacity: translateX.value < -2 ? 1 : 0,
  }));

  return (
    <View style={styles.container}>
      {/* Left tray (revealed by sliding right) */}
      {leftActions.length > 0 ? (
        <Animated.View
          pointerEvents={openSide === "left" ? "auto" : "none"}
          style={[
            styles.leftTray,
            {
              width: maxLeft,
              zIndex: openSide === "left" ? 2 : 0,
              elevation: openSide === "left" ? 2 : 0,
            },
            leftTrayStyle,
          ]}
        >
          {leftActions.map((action) => (
            <Pressable
              key={action.key}
              onPress={() => {
                closeRow();
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                action.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [
                styles.actionTile,
                {
                  backgroundColor: action.backgroundColor,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Ionicons
                name={action.icon}
                size={20}
                color={action.textColor ?? "#FFFFFF"}
              />
              <Text
                style={[
                  styles.actionText,
                  { color: action.textColor ?? "#FFFFFF" },
                ]}
                numberOfLines={1}
              >
                {action.label}
              </Text>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}

      {/* Right tray (revealed by sliding left) */}
      {rightActions.length > 0 ? (
        <Animated.View
          pointerEvents={openSide === "right" ? "auto" : "none"}
          style={[
            styles.rightTray,
            {
              width: maxRight,
              zIndex: openSide === "right" ? 2 : 0,
              elevation: openSide === "right" ? 2 : 0,
            },
            rightTrayStyle,
          ]}
        >
          {rightActions.map((action) => (
            <Pressable
              key={action.key}
              onPress={() => {
                closeRow();
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                action.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [
                styles.actionTile,
                {
                  backgroundColor: action.backgroundColor,
                  opacity: pressed ? 0.82 : 1,
                },
              ]}
            >
              <Ionicons
                name={action.icon}
                size={20}
                color={action.textColor ?? "#FFFFFF"}
              />
              <Text
                style={[
                  styles.actionText,
                  { color: action.textColor ?? "#FFFFFF" },
                ]}
                numberOfLines={1}
              >
                {action.label}
              </Text>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}

      {/* Foreground swipeable chat row */}
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.foreground,
            { backgroundColor: rowBackgroundColor },
            rowAnimatedStyle,
          ]}
        >
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: "relative",
    overflow: "hidden",
  },
  leftTray: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    flexDirection: "row",
  },
  rightTray: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: "row",
  },
  actionTile: {
    width: ACTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
  },
  actionText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: -0.1,
  },
  foreground: {
    zIndex: 1,
  },
});
