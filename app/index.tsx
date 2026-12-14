import AsyncStorage from "@react-native-async-storage/async-storage";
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
import { ONBOARDING_COMPLETE_KEY } from "@/constants/onboarding";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { getToken } from "@/utils/apiClient";
import { readPendingOtpSession } from "@/utils/otpSession";

export default function AppEntryScreen() {
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const hasNavigated = useRef(false);

  // Start at 1/1 to match expo-splash-screen seamlessly with zero blink when JS mounts.
  const logoScale = useSharedValue(1);
  const logoOpacity = useSharedValue(1);
  const mottoOpacity = useSharedValue(0);
  const mottoTranslateY = useSharedValue(10);

  const navigateNext = useCallback(async () => {
    if (hasNavigated.current) return;
    hasNavigated.current = true;

    try {
      const [token, pendingOtp, onboardingDone] = await Promise.all([
        getToken().catch(() => null),
        readPendingOtpSession(),
        AsyncStorage.getItem(ONBOARDING_COMPLETE_KEY).catch(() => null),
      ]);
      if (!token && pendingOtp) {
        if (pendingOtp.route === "email") {
          router.replace({
            pathname: "/auth/email",
            params: { mode: pendingOtp.purpose === "register" ? "register" : "login" },
          } as any);
          return;
        }
        router.replace({
          pathname: "/auth/otp",
          params: {
            email: pendingOtp.email,
            challengeId: pendingOtp.challengeId,
            purpose: pendingOtp.purpose,
            ...(pendingOtp.username ? { username: pendingOtp.username } : {}),
            ...(pendingOtp.fullName ? { fullName: pendingOtp.fullName } : {}),
            ...(pendingOtp.phone ? { phone: pendingOtp.phone } : {}),
          },
        } as any);
        return;
      }
      if (onboardingDone !== "true") {
        router.replace("/onboarding" as any);
        return;
      }
    } catch {
      // Fall through to home tabs.
    }

    router.replace("/(tabs)");
  }, [router]);

  useEffect(() => {
    let mounted = true;

    const onComplete = () => {
      if (mounted) {
        void navigateNext();
      }
    };

    // Refined breathing pulse followed by a clean soft scale-fade exit (no pixelated blowup).
    logoScale.value = withSequence(
      withTiming(1.04, { duration: 600, easing: Easing.inOut(Easing.quad) }),
      withTiming(1.0, { duration: 600, easing: Easing.inOut(Easing.quad) }),
      withTiming(1.12, { duration: 280, easing: Easing.out(Easing.cubic) })
    );

    logoOpacity.value = withDelay(
      1200,
      withTiming(0, { duration: 280, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) {
          runOnJS(onComplete)();
        }
      })
    );

    mottoOpacity.value = withSequence(
      withDelay(
        140,
        withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) })
      ),
      withDelay(
        620,
        withTiming(0, { duration: 240, easing: Easing.out(Easing.ease) })
      )
    );
    mottoTranslateY.value = withDelay(
      140,
      withTiming(0, { duration: 420, easing: Easing.out(Easing.cubic) })
    );

    const fallbackTimer = setTimeout(() => {
      if (mounted) {
        void navigateNext();
      }
    }, 1850);

    return () => {
      mounted = false;
      clearTimeout(fallbackTimer);
    };
  }, [logoOpacity, logoScale, mottoOpacity, mottoTranslateY, navigateNext]);

  const animatedLogoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logoScale.value }],
    opacity: logoOpacity.value,
  }));

  const animatedMottoStyle = useAnimatedStyle(() => ({
    opacity: mottoOpacity.value,
    transform: [{ translateY: mottoTranslateY.value }],
  }));

  return (
    <Animated.View style={styles.root}>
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
