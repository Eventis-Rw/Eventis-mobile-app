import React, { useEffect } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function clamp(value: number, min: number, max: number) {
  "worklet";
  return Math.min(Math.max(value, min), max);
}

export interface ScreenShareViewerProps {
  children: React.ReactNode;
  resetKey?: string | number;
  onToggleChrome?: () => void;
  onZoomChange?: (zoom: number) => void;
  resetSignal?: number;
  /** Top clearance (header + banner) when call chrome is visible; 0 in cinema fullscreen. */
  insetTop?: number;
  /** Bottom clearance (control dock) when call chrome is visible; 0 in cinema fullscreen. */
  insetBottom?: number;
}

/**
 * Interactive responsive stage for viewing shared screens:
 * - Respects call header & dock safe insets when chrome is visible, and expands edge-to-edge in cinema mode
 * - Pinch to zoom (1x - 3x) with orientation-aware bounds
 * - Pan smoothly while zoomed in
 * - Double-tap to toggle 1x <-> 2x zoom
 * - Single-tap to toggle distraction-free cinema HUD
 */
export function ScreenShareViewer({
  children,
  resetKey,
  onToggleChrome,
  onZoomChange,
  resetSignal = 0,
  insetTop = 0,
  insetBottom = 0,
}: ScreenShareViewerProps) {
  const { width, height } = useWindowDimensions();
  const stageHeight = Math.max(180, height - insetTop - insetBottom);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);

  useEffect(() => {
    scale.value = withTiming(1, { duration: 180 });
    savedScale.value = 1;
    translateX.value = withTiming(0, { duration: 180 });
    translateY.value = withTiming(0, { duration: 180 });
    savedTranslateX.value = 0;
    savedTranslateY.value = 0;
    onZoomChange?.(1);
  }, [
    resetKey,
    resetSignal,
    width,
    height,
    scale,
    savedScale,
    translateX,
    translateY,
    savedTranslateX,
    savedTranslateY,
    onZoomChange,
  ]);

  const notifyZoom = (z: number) => {
    onZoomChange?.(Math.round(z * 10) / 10);
  };

  const notifyToggleChrome = () => {
    onToggleChrome?.();
  };

  const pinch = Gesture.Pinch()
    .onStart(() => {
      savedScale.value = scale.value;
    })
    .onUpdate((e) => {
      const next = clamp(savedScale.value * e.scale, MIN_ZOOM, MAX_ZOOM);
      scale.value = next;
      const maxX = Math.max(0, (width * (next - 1)) / 2);
      const maxY = Math.max(0, (stageHeight * (next - 1)) / 2);
      translateX.value = clamp(translateX.value, -maxX, maxX);
      translateY.value = clamp(translateY.value, -maxY, maxY);
    })
    .onEnd(() => {
      const settled = scale.value < 1.06 ? 1 : scale.value;
      if (settled === 1) {
        scale.value = withSpring(1, { damping: 18, stiffness: 200 });
        translateX.value = withSpring(0, { damping: 18, stiffness: 200 });
        translateY.value = withSpring(0, { damping: 18, stiffness: 200 });
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
      }
      savedScale.value = settled;
      runOnJS(notifyZoom)(settled);
    });

  const pan = Gesture.Pan()
    .minPointers(1)
    .maxPointers(2)
    .onStart(() => {
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    })
    .onUpdate((e) => {
      if (scale.value <= 1.02) return;
      const maxX = Math.max(0, (width * (scale.value - 1)) / 2);
      const maxY = Math.max(0, (stageHeight * (scale.value - 1)) / 2);
      translateX.value = clamp(savedTranslateX.value + e.translationX, -maxX, maxX);
      translateY.value = clamp(savedTranslateY.value + e.translationY, -maxY, maxY);
    })
    .onEnd(() => {
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDuration(250)
    .onEnd(() => {
      if (scale.value > 1.1) {
        scale.value = withSpring(1, { damping: 18, stiffness: 210 });
        translateX.value = withSpring(0, { damping: 18, stiffness: 210 });
        translateY.value = withSpring(0, { damping: 18, stiffness: 210 });
        savedScale.value = 1;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(notifyZoom)(1);
      } else {
        scale.value = withSpring(2, { damping: 18, stiffness: 210 });
        savedScale.value = 2;
        runOnJS(notifyZoom)(2);
      }
    });

  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .maxDuration(240)
    .requireExternalGestureToFail(doubleTap)
    .onEnd((_e, success) => {
      if (success) {
        runOnJS(notifyToggleChrome)();
      }
    });

  const composed = Gesture.Simultaneous(
    pinch,
    pan,
    Gesture.Exclusive(doubleTap, singleTap),
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureHandlerRootView
      style={[
        styles.root,
        {
          paddingTop: insetTop,
          paddingBottom: insetBottom,
        },
      ]}
    >
      <GestureDetector gesture={composed}>
        <Animated.View style={[styles.stage, animatedStyle]}>
          {children}
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#09090B",
    overflow: "hidden",
  },
  stage: {
    flex: 1,
    width: "100%",
    height: "100%",
  },
});
