import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useRef, useState } from "react";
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
import {
  LAST_ACTIVE_AT_KEY,
  ONBOARDING_COMPLETE_KEY,
  PRELOADER_IDLE_THRESHOLD_MS,
} from "@/constants/onboarding";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { getToken } from "@/utils/apiClient";
import { readPendingOtpSession } from "@/utils/otpSession";

export default function AppEntryScreen() {
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const hasNavigated = useRef(false);
  const [preloaderTarget, setPreloaderTarget] = useState<"/onboarding" | "/(tabs)" | null>(null);

  const logoScale = useSharedValue(1);
  const logoOpacity = useSharedValue(1);
  const mottoOpacity = useSharedValue(0);
  const mottoTranslateY = useSharedValue(10);

  const finishPreloader = useCallback(() => {
    if (hasNavigated.current || !preloaderTarget) return;
    hasNavigated.current = true;
    router.replace(preloaderTarget as any);
  }, [preloaderTarget, router]);

  useEffect(() => {
    let mounted = true;

    void (async () => {
      try {
        const [token, pendingOtp, onboardingDone, lastActiveRaw] = await Promise.all([
          getToken().catch(() => null),
          readPendingOtpSession(),
          AsyncStorage.getItem(ONBOARDING_COMPLETE_KEY).catch(() => null),
          AsyncStorage.getItem(LAST_ACTIVE_AT_KEY).catch(() => null),
        ]);
        if (!mounted || hasNavigated.current) return;

        const now = Date.now();
        void AsyncStorage.setItem(LAST_ACTIVE_AT_KEY, String(now)).catch(() => {});

        if (!token && pendingOtp) {
          hasNavigated.current = true;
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

        // First-time users see the animated preloader followed by onboarding.
        if (onboardingDone !== "true") {
          setPreloaderTarget("/onboarding");
          return;
        }

        // Returning users see the animated preloader only if away for 30+ minutes;
        // otherwise they jump straight into Home with zero delay.
        const lastActiveAt = lastActiveRaw ? Number(lastActiveRaw) : NaN;
        const awayLongEnough =
          !Number.isFinite(lastActiveAt) || now - lastActiveAt >= PRELOADER_IDLE_THRESHOLD_MS;

        if (awayLongEnough) {
          setPreloaderTarget("/(tabs)");
          return;
        }

        hasNavigated.current = true;
        router.replace("/(tabs)");
      } catch {
        if (!mounted || hasNavigated.current) return;
        hasNavigated.current = true;
        router.replace("/(tabs)");
      }
    })();

    return () => {
      mounted = false;
    };
  }, [router]);

  useEffect(() => {
    if (!preloaderTarget) return;
    let mounted = true;

    const onComplete = () => {
      if (mounted) finishPreloader();
    };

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
      if (mounted) finishPreloader();
    }, 1850);

    return () => {
      mounted = false;
      clearTimeout(fallbackTimer);
    };
  }, [preloaderTarget, logoOpacity, logoScale, mottoOpacity, mottoTranslateY, finishPreloader]);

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
      {preloaderTarget ? (
        <>
          <Animated.View style={[styles.center, animatedLogoStyle]}>
            <Image
              source={require("../assets/images/logo-white.png")}
              style={[styles.logo, { tintColor: "#0A84FF" }]}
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
              Connecting people with possibilities
            </Text>
          </Animated.View>
        </>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#000000",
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
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.3,
    textAlign: "center",
  },
});
