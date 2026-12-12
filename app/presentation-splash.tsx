import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useRef } from "react";
import { Image, StyleSheet, Text } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

export default function PresentationSplashScreen() {
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const hasNavigated = useRef(false);

  const logoScale = useSharedValue(0.94);
  const logoOpacity = useSharedValue(0);
  const mottoOpacity = useSharedValue(0);
  const mottoTranslateY = useSharedValue(10);
  const containerOpacity = useSharedValue(1);

  const navigateNext = useCallback(() => {
    if (hasNavigated.current) return;
    hasNavigated.current = true;
    router.replace("/onboarding" as any);
  }, [router]);

  useEffect(() => {
    let mounted = true;

    const onComplete = () => {
      if (mounted) {
        navigateNext();
      }
    };

    // 1. Calm entrance (~360ms)
    // 2. Unhurried living hold (~1800ms) with subtle breathing pulse
    // 3. Signature anticipation inhale + smooth punch-through zoom
    logoScale.value = withSequence(
      withTiming(1.0, { duration: 360, easing: Easing.out(Easing.cubic) }),
      withTiming(1.035, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      withTiming(1.0, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      withTiming(0.90, { duration: 190, easing: Easing.bezier(0.25, 0.1, 0.25, 1) }),
      withTiming(28, { duration: 440, easing: Easing.bezier(0.65, 0, 0.35, 1) })
    );

    // Smooth fade-in then fade-out as logo zooms through
    logoOpacity.value = withSequence(
      withTiming(1, { duration: 320, easing: Easing.out(Easing.ease) }),
      withDelay(
        2040,
        withTiming(0, { duration: 300, easing: Easing.out(Easing.ease) })
      )
    );

    // Choreographed motto entrance & clean fade-out before zoom
    mottoOpacity.value = withSequence(
      withDelay(
        220,
        withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) })
      ),
      withDelay(
        1520,
        withTiming(0, { duration: 240, easing: Easing.out(Easing.ease) })
      )
    );
    mottoTranslateY.value = withDelay(
      220,
      withTiming(0, { duration: 480, easing: Easing.out(Easing.cubic) })
    );

    // Fade container smoothly to reveal next screen
    containerOpacity.value = withSequence(
      withDelay(
        2500,
        withTiming(0, { duration: 280, easing: Easing.linear }, (finished) => {
          if (finished) {
            runOnJS(onComplete)();
          }
        })
      )
    );

    // Fallback timer
    const fallbackTimer = setTimeout(() => {
      if (mounted) {
        navigateNext();
      }
    }, 3150);

    return () => {
      mounted = false;
      clearTimeout(fallbackTimer);
    };
  }, [containerOpacity, logoOpacity, logoScale, mottoOpacity, mottoTranslateY, navigateNext]);

  const animatedLogoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logoScale.value }],
    opacity: logoOpacity.value,
  }));

  const animatedMottoStyle = useAnimatedStyle(() => ({
    opacity: mottoOpacity.value,
    transform: [{ translateY: mottoTranslateY.value }],
  }));

  const animatedContainerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  return (
    <Animated.View style={[styles.root, animatedContainerStyle]}>
      <StatusBar style="light" />
      <Animated.View style={[styles.center, animatedLogoStyle]}>
        <Image
          source={require("../assets/images/splash-icon-gold.png")}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="Eventis"
        />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.mottoWrap,
          { bottom: Math.max(insets.bottom, 24) + 22 },
          animatedMottoStyle,
        ]}
      >
        <Text style={styles.mottoText}>
          Connecting people with{" "}
          <Text style={styles.mottoAccent}>possibilities</Text>
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#08080A",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  logo: {
    width: 164,
    height: 164,
  },
  mottoWrap: {
    position: "absolute",
    left: 24,
    right: 24,
    alignItems: "center",
  },
  mottoText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.3,
    textAlign: "center",
  },
  mottoAccent: {
    color: "#F5B82E",
    fontFamily: "Inter_600SemiBold",
  },
});
