import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useState, type ComponentRef, type RefObject } from "react";
import {
  Image,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  Path,
  Pattern,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

import {
  EVENTIS_CHAT_THEME,
  getWallpaperDimOpacity,
  type ChatTheme,
  type WallpaperDimLevel,
} from "@/utils/chatThemes";

export type ChatBlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

/**
 * Cross-platform blur target container for the chat canvas.
 * Note: Android `<BlurTargetView>` forces an offscreen snapshot + multi-pass Gaussian
 * blur of the entire scrolling FlatList on every single scroll frame across all floating
 * chrome pills, crushing fast-scroll FPS on Android. Using a plain `<View>` on Android
 * paired with translucent liquid-glass pills in `ChatBlurBackdrop` keeps scrolling at a
 * locked 60fps while iOS keeps native hardware-composited `BlurView`.
 */
export function ChatBlurTarget({
  targetRef,
  style,
  children,
}: {
  targetRef: ChatBlurTargetRef;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  return (
    <View ref={targetRef} style={style}>
      {children}
    </View>
  );
}

/**
 * Reusable live frosted-glass blur backdrop for the chat header, bottom composer,
 * floating date pill, and jump-to-latest control.
 */
export const ChatBlurBackdrop = React.memo(function ChatBlurBackdrop({
  targetRef: _targetRef,
  intensity = 68,
  tintColor = EVENTIS_CHAT_THEME.barTint,
  isLight = false,
  borderRadiusStyle,
  showTopSheen = false,
}: {
  targetRef?: ChatBlurTargetRef;
  intensity?: number;
  tintColor?: string;
  isLight?: boolean;
  borderRadiusStyle?: StyleProp<ViewStyle>;
  showTopSheen?: boolean;
}) {
  const androidSurfaceColor = isLight
    ? "rgba(255, 255, 255, 0.92)"
    : "rgba(20, 24, 34, 0.90)";

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.clip, borderRadiusStyle]}
    >
      {Platform.OS === "ios" ? (
        <BlurView
          intensity={intensity}
          tint={isLight ? "systemThinMaterialLight" : "systemUltraThinMaterialDark"}
          style={StyleSheet.absoluteFill}
        />
      ) : Platform.OS === "web" ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backdropFilter: "blur(28px) saturate(1.55)",
              WebkitBackdropFilter: "blur(28px) saturate(1.55)",
            } as any,
          ]}
        />
      ) : null}

      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor:
              Platform.OS === "android" ? androidSurfaceColor : tintColor,
          },
        ]}
      />

      {showTopSheen ? (
        <LinearGradient
          colors={["rgba(255, 255, 255, 0.09)", "rgba(255, 255, 255, 0.02)", "transparent"]}
          locations={[0, 0.4, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.sheen}
        />
      ) : null}
    </View>
  );
});

/**
 * Single unified blurred Eventis chat backdrop applied to every conversation:
 * deep obsidian gradient + soft atmospheric bokeh glows + ultra-subtle blurred doodle motif
 * + frosted diffusion veil so every message stays crisp and legible.
 */
export const ChatWallpaper = React.memo(function ChatWallpaper({
  theme = EVENTIS_CHAT_THEME,
  showPattern = true,
  customWallpaperUri = null,
  wallpaperDim = "medium",
  wallpaperOpacity = 0.08,
}: {
  theme?: ChatTheme;
  showPattern?: boolean;
  customWallpaperUri?: string | null;
  wallpaperDim?: WallpaperDimLevel;
  wallpaperOpacity?: number;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const clampedOpacity = Math.max(0, Math.min(1, wallpaperOpacity));

  useEffect(() => {
    setPhotoFailed(false);
  }, [customWallpaperUri]);

  if (customWallpaperUri && !photoFailed) {
    const baseOpacity = Math.max(0.08, clampedOpacity);
    const scrimAlpha =
      clampedOpacity >= 0.85
        ? 0.22
        : clampedOpacity >= 0.6
          ? 0.14
          : Math.min(0.12, getWallpaperDimOpacity(wallpaperDim) * 0.25);
    return (
      <View
        pointerEvents="none"
        style={[styles.root, { backgroundColor: theme.wallpaperBase }]}
      >
        <Image
          source={{ uri: customWallpaperUri }}
          style={[styles.fill, { opacity: baseOpacity }]}
          resizeMode="cover"
          onError={() => setPhotoFailed(true)}
        />
        <View
          style={[
            styles.fill,
            { backgroundColor: `rgba(8, 10, 14, ${scrimAlpha})` },
          ]}
        />
      </View>
    );
  }

  return (
    <View
      pointerEvents="none"
      renderToHardwareTextureAndroid
      shouldRasterizeIOS
      style={[styles.root, { backgroundColor: theme.wallpaperBase }]}
    >
      <View style={[styles.fill, { opacity: clampedOpacity }]}>
      <LinearGradient
        colors={theme.wallpaperGradient}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={styles.fill}
      />

      {/* Soft diffused radial bokeh orbs for blurred atmospheric depth */}
      <Svg width="100%" height="100%" style={styles.fill}>
        <Defs>
          <RadialGradient id="chatOrbTop" cx="18%" cy="14%" rx="62%" ry="42%">
            <Stop offset="0%" stopColor={theme.orbTopLeft} stopOpacity="1" />
            <Stop offset="55%" stopColor={theme.orbTopLeft} stopOpacity="0.28" />
            <Stop offset="100%" stopColor={theme.wallpaperBase} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="chatOrbMid" cx="88%" cy="48%" rx="58%" ry="40%">
            <Stop offset="0%" stopColor={theme.orbMiddleRight} stopOpacity="1" />
            <Stop offset="55%" stopColor={theme.orbMiddleRight} stopOpacity="0.24" />
            <Stop offset="100%" stopColor={theme.wallpaperBase} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="chatOrbBot" cx="24%" cy="86%" rx="64%" ry="42%">
            <Stop offset="0%" stopColor={theme.orbBottomLeft} stopOpacity="1" />
            <Stop offset="58%" stopColor={theme.orbBottomLeft} stopOpacity="0.24" />
            <Stop offset="100%" stopColor={theme.wallpaperBase} stopOpacity="0" />
          </RadialGradient>

          {/* Subtle tone-on-tone doodle line-art tile inspired by dark messaging wallpapers */}
          <Pattern
            id="eventisChatMotif"
            width="132"
            height="132"
            patternUnits="userSpaceOnUse"
          >
            {/* Mini speech bubble */}
            <Path
              d="M16 18 C16 13 20 10 26 10 L38 10 C44 10 48 13 48 18 L48 25 C48 30 44 33 38 33 L26 33 L18 38 L20 32 C17 30 16 28 16 25 Z"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Minimal heart */}
            <Path
              d="M92 22 C92 17 98 15 101 19 C104 15 110 17 110 22 C110 28 101 34 101 34 C101 34 92 28 92 22 Z"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Four-point sparkle */}
            <Path
              d="M68 48 L70.5 55.5 L78 58 L70.5 60.5 L68 68 L65.5 60.5 L58 58 L65.5 55.5 Z"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity * 1.1}
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            {/* Music note */}
            <Path
              d="M26 78 L26 62 L40 59 L40 74"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Circle
              cx="23"
              cy="79"
              r="3.2"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.2"
            />
            <Circle
              cx="37"
              cy="75"
              r="3.2"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.2"
            />
            {/* Crescent moon */}
            <Path
              d="M108 72 A10 10 0 1 0 119 85 A8 8 0 1 1 108 72 Z"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
            {/* Small camera outline */}
            <Path
              d="M52 103 L56 103 L58 99 L68 99 L70 103 L74 103 C76 103 77 104 77 106 L77 117 C77 119 76 120 74 120 L52 120 C50 120 49 119 49 117 L49 106 C49 104 50 103 52 103 Z"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
            <Circle
              cx="63"
              cy="111.5"
              r="4"
              fill="none"
              stroke={theme.motifColor}
              strokeOpacity={theme.motifOpacity}
              strokeWidth="1.15"
            />
            {/* Floating ambient dots */}
            <Circle
              cx="116"
              cy="114"
              r="2"
              fill={theme.motifColor}
              fillOpacity={theme.motifOpacity * 0.9}
            />
            <Circle
              cx="16"
              cy="112"
              r="1.8"
              fill={theme.motifColor}
              fillOpacity={theme.motifOpacity * 0.9}
            />
          </Pattern>
        </Defs>

        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatOrbTop)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatOrbMid)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#chatOrbBot)" />
        {showPattern ? (
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#eventisChatMotif)" />
        ) : null}
      </Svg>
      </View>

      {/* Frosted glass blur diffusion layer over the atmospheric canvas */}
      {Platform.OS === "ios" ? (
        <BlurView
          intensity={theme.isLight ? 16 : 26}
          tint={theme.isLight ? "light" : "dark"}
          style={styles.fill}
          pointerEvents="none"
        />
      ) : Platform.OS === "web" ? (
        <View
          style={[
            styles.fill,
            {
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
            } as any,
          ]}
        />
      ) : null}

      {/* Soft translucent veil to keep bubbles and timestamps razor-sharp */}
      <View
        style={[
          styles.fill,
          { backgroundColor: theme.frostVeil },
        ]}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: "hidden",
  },
  fill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  clip: {
    overflow: "hidden",
  },
  sheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 44,
  },
});
