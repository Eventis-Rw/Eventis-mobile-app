import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";

import { hapticTick } from "@/utils/haptics";

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const HORIZONTAL_PADDING = 6;

export interface SlidingTabItem {
  key: string;
  label: string;
  testID?: string;
  focused: boolean;
  renderIcon: (state: { focused: boolean; hovered: boolean }) => React.ReactNode;
  onPress: () => void;
  onLongPress?: () => void;
}

interface SlidingTabPillRowProps {
  items: SlidingTabItem[];
  accentColor: string;
  isDark: boolean;
  isCompact?: boolean;
  height?: number;
}

/**
 * Interactive floating pill tab row with a hold-and-move gliding glass lens.
 *
 * Quick taps activate immediately. Holding or dragging horizontally lifts a
 * translucent capsule lens that glides under the finger across tabs with
 * haptic detents and commits the hovered tab on release.
 */
export function SlidingTabPillRow({
  items,
  accentColor,
  isDark,
  isCompact = false,
  height = 50,
}: SlidingTabPillRowProps) {
  const [rowWidth, setRowWidth] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const focusedIndex = Math.max(
    0,
    items.findIndex((item) => item.focused),
  );
  const count = items.length;
  const innerWidth = Math.max(0, rowWidth - HORIZONTAL_PADDING * 2);
  const slotWidth = count > 0 ? innerWidth / count : 0;

  const lensX = useRef(new Animated.Value(0)).current;
  const lensLift = useRef(new Animated.Value(0)).current;
  const hasInitialized = useRef(false);

  // Refs for synchronous PanResponder callbacks without stale closures.
  const slotWidthRef = useRef(slotWidth);
  const countRef = useRef(count);
  const itemsRef = useRef(items);
  const focusedIndexRef = useRef(focusedIndex);
  const dragActiveRef = useRef(false);
  const panGrantedRef = useRef(false);
  const hoveredIndexRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  slotWidthRef.current = slotWidth;
  countRef.current = count;
  itemsRef.current = items;
  focusedIndexRef.current = focusedIndex;

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearHoldTimer(), [clearHoldTimer]);

  // Keep the resting capsule aligned with the focused tab whenever not dragging.
  useEffect(() => {
    if (isCompact || slotWidth <= 0 || isDragging) return;
    const targetX = focusedIndex * slotWidth;
    if (!hasInitialized.current) {
      hasInitialized.current = true;
      lensX.setValue(targetX);
      return;
    }
    Animated.spring(lensX, {
      toValue: targetX,
      stiffness: 380,
      damping: 30,
      mass: 0.75,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [focusedIndex, slotWidth, isCompact, isDragging, lensX]);

  const indexForLocalX = useCallback((localX: number) => {
    const sw = slotWidthRef.current;
    const c = countRef.current;
    if (sw <= 0 || c <= 0) return 0;
    const raw = Math.floor((localX - HORIZONTAL_PADDING) / sw);
    return Math.max(0, Math.min(c - 1, raw));
  }, []);

  const positionLensAtLocalX = useCallback(
    (localX: number) => {
      const sw = slotWidthRef.current;
      const c = countRef.current;
      if (sw <= 0 || c <= 0) return;
      const maxOffset = Math.max(0, (c - 1) * sw);
      const rawOffset = localX - HORIZONTAL_PADDING - sw / 2;
      // Subtle rubber-band stretch past the first/last tab edges.
      let clamped = rawOffset;
      if (rawOffset < 0) clamped = rawOffset * 0.22;
      else if (rawOffset > maxOffset) clamped = maxOffset + (rawOffset - maxOffset) * 0.22;
      lensX.setValue(clamped);
    },
    [lensX],
  );

  const beginDragAt = useCallback(
    (localX: number) => {
      if (dragActiveRef.current) return;
      dragActiveRef.current = true;
      setIsDragging(true);
      const idx = indexForLocalX(localX);
      hoveredIndexRef.current = idx;
      setHoveredIndex(idx);
      hapticTick();
      positionLensAtLocalX(localX);
      Animated.spring(lensLift, {
        toValue: 1,
        stiffness: 420,
        damping: 26,
        mass: 0.65,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    },
    [indexForLocalX, lensLift, positionLensAtLocalX],
  );

  const finishDrag = useCallback(
    (commit: boolean) => {
      clearHoldTimer();
      const wasDragging = dragActiveRef.current;
      const targetIdx = hoveredIndexRef.current;
      dragActiveRef.current = false;
      panGrantedRef.current = false;
      hoveredIndexRef.current = null;
      setIsDragging(false);
      setHoveredIndex(null);

      Animated.spring(lensLift, {
        toValue: 0,
        stiffness: 380,
        damping: 28,
        mass: 0.75,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();

      if (wasDragging && commit && targetIdx !== null) {
        const targetItem = itemsRef.current[targetIdx];
        if (targetItem) {
          targetItem.onPress();
        }
      }

      // Snap capsule smoothly to the active tab (if action tab didn't change focus, springs back).
      const sw = slotWidthRef.current;
      if (sw > 0) {
        Animated.spring(lensX, {
          toValue: focusedIndexRef.current * sw,
          stiffness: 380,
          damping: 30,
          mass: 0.75,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }
    },
    [clearHoldTimer, lensLift, lensX],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (isCompact || countRef.current <= 1) return false;
          return (
            Math.abs(gestureState.dx) > 7 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.15
          );
        },
        onMoveShouldSetPanResponderCapture: (_, gestureState) => {
          if (isCompact || countRef.current <= 1) return false;
          return (
            Math.abs(gestureState.dx) > 9 &&
            Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.2
          );
        },
        onPanResponderGrant: (evt) => {
          clearHoldTimer();
          panGrantedRef.current = true;
          const localX = evt.nativeEvent.locationX;
          startXRef.current = localX;
          beginDragAt(localX);
        },
        onPanResponderMove: (evt, gestureState) => {
          const localX = startXRef.current + gestureState.dx;
          positionLensAtLocalX(localX);
          const idx = indexForLocalX(localX);
          if (idx !== hoveredIndexRef.current) {
            hoveredIndexRef.current = idx;
            setHoveredIndex(idx);
            hapticTick();
          }
        },
        onPanResponderRelease: () => finishDrag(true),
        onPanResponderTerminate: () => finishDrag(false),
        onPanResponderTerminationRequest: () => false,
      }),
    [beginDragAt, clearHoldTimer, finishDrag, indexForLocalX, isCompact, positionLensAtLocalX],
  );

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (Math.abs(nextWidth - rowWidth) > 0.5) {
      setRowWidth(nextWidth);
    }
  };

  const lensScaleX = lensLift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.07],
  });
  const lensScaleY = lensLift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.1],
  });

  return (
    <View
      role="tablist"
      onLayout={handleLayout}
      style={[styles.row, isCompact && styles.rowCompact]}
      {...panResponder.panHandlers}
    >
      {/* Gliding capsule lens behind the tab items */}
      {!isCompact && slotWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.lensCapsule,
            {
              width: Math.max(0, slotWidth - 4),
              height,
              left: HORIZONTAL_PADDING + 2,
              backgroundColor: isDragging
                ? isDark
                  ? "rgba(255, 255, 255, 0.16)"
                  : "rgba(15, 23, 42, 0.10)"
                : isDark
                  ? `${accentColor}24`
                  : `${accentColor}14`,
              borderColor: isDragging
                ? isDark
                  ? "rgba(255, 255, 255, 0.34)"
                  : "rgba(255, 255, 255, 0.72)"
                : isDark
                  ? "rgba(255, 255, 255, 0.10)"
                  : "rgba(15, 23, 42, 0.06)",
              transform: [
                { translateX: lensX },
                { scaleX: lensScaleX },
                { scaleY: lensScaleY },
              ],
            },
          ]}
        />
      ) : null}

      {items.map((item, idx) => {
        const hovered = isDragging && hoveredIndex === idx;
        return (
          <Pressable
            key={item.key}
            onPress={() => {
              if (dragActiveRef.current) return;
              item.onPress();
            }}
            onLongPress={() => {
              if (!isCompact && slotWidth > 0) {
                const centerX = HORIZONTAL_PADDING + idx * slotWidth + slotWidth / 2;
                startXRef.current = centerX;
                beginDragAt(centerX);
                return;
              }
              item.onLongPress?.();
            }}
            onPressOut={() => {
              if (dragActiveRef.current && !panGrantedRef.current) {
                finishDrag(true);
              }
            }}
            delayLongPress={170}
            hitSlop={6}
            accessibilityRole="tab"
            accessibilityState={{ selected: item.focused }}
            accessibilityLabel={item.label}
            testID={item.testID}
            style={({ pressed }) => [
              styles.tabButton,
              { height },
              isCompact && styles.tabButtonCompact,
              !isDragging &&
                pressed && {
                  backgroundColor: isDark
                    ? "rgba(255, 255, 255, 0.08)"
                    : "rgba(15, 23, 42, 0.05)",
                  transform: [{ scale: 0.94 }],
                },
              hovered && {
                transform: [{ scale: 1.06 }],
              },
            ]}
          >
            {item.renderIcon({
              focused: item.focused,
              hovered,
            })}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: HORIZONTAL_PADDING,
    position: "relative",
  },
  rowCompact: {
    paddingHorizontal: 0,
  },
  lensCapsule: {
    position: "absolute",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabButton: {
    flex: 1,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  tabButtonCompact: {
    width: 60,
    height: 60,
    borderRadius: 30,
    paddingHorizontal: 0,
  },
});
