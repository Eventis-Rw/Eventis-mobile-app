import { BlurView } from "expo-blur";
import {
  GlassContainer,
  GlassView,
  isLiquidGlassAvailable,
  type GlassColorScheme,
  type GlassStyle,
} from "expo-glass-effect";
import React from "react";
import {
  Platform,
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";

let cachedLiquidGlassSupport: boolean | null = null;

/**
 * Runtime check for Apple's native iOS 26+ Liquid Glass rendering pipeline.
 * Safely returns false on older iOS versions, Android, Web, and test runtimes.
 */
export function canUseLiquidGlass(): boolean {
  if (cachedLiquidGlassSupport !== null) return cachedLiquidGlassSupport;
  if (Platform.OS !== "ios") {
    cachedLiquidGlassSupport = false;
    return false;
  }
  try {
    cachedLiquidGlassSupport = Boolean(isLiquidGlassAvailable());
  } catch {
    cachedLiquidGlassSupport = false;
  }
  return cachedLiquidGlassSupport;
}

export interface LiquidGlassBackdropProps {
  /** Native iOS 26+ glass style (`regular` for navbars/buttons, `clear` for media overlays). */
  glassStyle?: GlassStyle;
  /** Enables Apple's interactive press shimmer & fluid bounce on iOS 26+. */
  interactive?: boolean;
  /** Optional tint applied to the native Liquid Glass material (e.g. `#0A84FF` for primary CTAs). */
  tintColor?: ColorValue;
  /** Color scheme override for the glass material (defaults to `"dark"` for Eventis OLED dark UI). */
  colorScheme?: GlassColorScheme;
  /** Border radius clipped on the glass layer (e.g. `999` for pills & circles). */
  borderRadius?: number;
  /** Fallback BlurView intensity on older iOS (< 26). */
  fallbackIntensity?: number;
  /** Fallback translucent background fill on older iOS (< 26), Android, and Web. */
  fallbackTintColor?: string;
  /** Web CSS backdrop blur radius in px (default 22). */
  webBlurPx?: number;
  /** Whether to render the translucent fallback layer on Android too (default false). */
  androidFallback?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Native Apple Liquid Glass backdrop (`expo-glass-effect` `GlassView`) on iOS 26+,
 * with graceful fallback to `expo-blur` on older iOS and translucent glass on Web/Android.
 */
export function LiquidGlassBackdrop({
  glassStyle = "regular",
  interactive = false,
  tintColor,
  colorScheme = "dark",
  borderRadius,
  fallbackIntensity = 80,
  fallbackTintColor = "rgba(18, 18, 22, 0.46)",
  webBlurPx = 22,
  androidFallback = false,
  style,
}: LiquidGlassBackdropProps) {
  const radiusStyle = borderRadius !== undefined ? { borderRadius } : undefined;

  if (canUseLiquidGlass()) {
    return (
      <GlassView
        pointerEvents="none"
        glassEffectStyle={glassStyle}
        isInteractive={interactive}
        tintColor={tintColor}
        colorScheme={colorScheme}
        style={[StyleSheet.absoluteFill, radiusStyle, style]}
      />
    );
  }

  if (Platform.OS === "ios") {
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.clip, radiusStyle, style]}
      >
        <BlurView
          intensity={fallbackIntensity}
          tint={colorScheme === "light" ? "light" : "dark"}
          style={StyleSheet.absoluteFill}
        />
        {fallbackTintColor ? (
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: fallbackTintColor },
            ]}
          />
        ) : null}
      </View>
    );
  }

  if (Platform.OS === "web") {
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.clip,
          radiusStyle,
          {
            backgroundColor: fallbackTintColor,
            backdropFilter: `blur(${webBlurPx}px) saturate(1.45)`,
            WebkitBackdropFilter: `blur(${webBlurPx}px) saturate(1.45)`,
          } as any,
          style,
        ]}
      />
    );
  }

  if (androidFallback) {
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.clip,
          radiusStyle,
          { backgroundColor: fallbackTintColor },
          style,
        ]}
      />
    );
  }

  return null;
}

export interface LiquidGlassGroupProps {
  /** Spacing in pt at which adjacent Liquid Glass elements fluidly blend edges on iOS 26+. */
  spacing?: number;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: "box-none" | "none" | "box-only" | "auto";
  children: React.ReactNode;
}

/**
 * Wraps sibling Liquid Glass buttons/pills in Apple's native `GlassContainer` on iOS 26+
 * so nearby glass surfaces morph and share refractions seamlessly.
 */
export function LiquidGlassGroup({
  spacing = 10,
  style,
  pointerEvents,
  children,
}: LiquidGlassGroupProps) {
  if (canUseLiquidGlass()) {
    return (
      <GlassContainer
        spacing={spacing}
        pointerEvents={pointerEvents}
        style={style}
      >
        {children}
      </GlassContainer>
    );
  }
  return (
    <View pointerEvents={pointerEvents} style={style}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: "hidden",
  },
});
