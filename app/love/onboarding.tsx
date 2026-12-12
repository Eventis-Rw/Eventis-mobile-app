import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  BackHandler,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { useExitFindLove } from "@/components/love/LoveHeader";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";
import { describeError } from "@/services/organiserService";
import { InlineError } from "@/components/profile/ProfileSection";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";

export const FINDLOVE_ONBOARDING_KEY = "@findlove_onboarding_seen_v1";

// Transparent white line-art PNG
const heroArtTransparent = require("@/assets/images/findlove-onboarding-dark.png");

export default function FindLoveOnboardingScreen({ onDone }: { onDone?: () => void } = {}) {
  const router = useRouter();
  const exit = useExitFindLove();
  const colors = useColors();
  const artFloat = useSharedValue(0);

  useEffect(() => {
    artFloat.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 3600, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 3600, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [artFloat]);

  const artMotionStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -8 * artFloat.value },
      { scale: 1 + 0.032 * artFloat.value },
    ],
  }));
  useFocusEffect(useCallback(() => {
    if (Platform.OS === "web") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { exit(); return true; });
    return () => subscription.remove();
  }, [exit]));
  const insets = useAppSafeAreaInsets();
  const { onboardingStep, status, myProfile, sessionStatus, sessionError, retrySession, signIn } = useMyLoveProfile();
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const { user } = useAuth();
  const returning = !!user && sessionStatus === "signed_out";
  const actionLabel = returning ? "Continue" : sessionStatus === "error" ? "Try again" : myProfile ? "Continue" : "Get started";
  const handleFinish = async () => {
    if (opening) return;
    if (!user) { router.push("/auth/login" as any); return; }
    if (sessionStatus === "error") { await retrySession(); return; }
    if (returning) {
      setOpening(true);
      setOpenError(null);
      try {
        await signIn();
        router.replace("/love");
      } catch (err) {
        setOpenError(describeError(err, "We couldn't log you into FindLove. Please try again."));
      } finally { setOpening(false); }
      return;
    }
    if (status !== "ready") return;
    try {
      await AsyncStorage.setItem(FINDLOVE_ONBOARDING_KEY, "true");
    } catch {
      // Storage failure is non-blocking
    }

    if (onDone) {
      onDone();
    }

    if (!onDone) router.replace(loveOnboardingRoute(onboardingStep) as any);
  };

  const handleExitToEventis = exit;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Balanced Vivid Rose to Midnight Obsidian Top-to-Bottom Fade */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          "#B8144E",
          "#6E0E32",
          "#260916",
          "#0D080E",
          "#07070B",
        ]}
        locations={[0, 0.16, 0.36, 0.54, 0.68]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Subtle Upper Crown Rose Highlight (balanced, not wide) */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          "rgba(255, 45, 118, 0.22)",
          "rgba(255, 31, 107, 0.06)",
          "rgba(7, 7, 11, 0)",
        ]}
        locations={[0, 0.45, 1]}
        start={{ x: 0.25, y: 0 }}
        end={{ x: 0.75, y: 0.42 }}
        style={StyleSheet.absoluteFill}
      />

      {/* Hero Line Art Illustration with Gentle Breathing Float */}
      <View style={[styles.illustrationWrapper, { paddingTop: Math.max(insets.top, 16) + 36 }]}>
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.duration(650) : undefined}
          style={styles.artFrame}
        >
          <Animated.View style={[styles.artImage, artMotionStyle]}>
            <Image
              source={heroArtTransparent}
              style={styles.artImage}
              resizeMode="contain"
              accessibilityLabel="Two lovers line art illustration"
            />
          </Animated.View>
        </Animated.View>
      </View>

      {/* Top Header: Clean Large Back Chevron */}
      <View style={[styles.topRow, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
        <Pressable
          onPress={handleExitToEventis}
          hitSlop={12}
          style={({ pressed }) => [
            styles.backEventisBtn,
            { opacity: pressed ? 0.6 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to Eventis"
        >
          <Ionicons name="chevron-back" size={30} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* Main Bottom Content: Editorial Behance Headline & Vivid Rose Pill CTA */}
      <View
        style={[
          styles.contentWrapper,
          { paddingBottom: Math.max(insets.bottom, 16) + 22 },
        ]}
      >
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(100).duration(450) : undefined}
          style={styles.textBlock}
        >
          <Text style={styles.title}>
            {returning ? "Welcome back\nto FindLove" : "Find someone\nworth meeting"}
          </Text>
        </Animated.View>

        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(200).duration(450) : undefined}
          style={styles.actionSection}
        >
          {openError || sessionError ? <InlineError message={openError ?? sessionError!} /> : null}
          <Pressable
            onPress={() => void handleFinish()}
            disabled={opening || (!!user && sessionStatus !== "signed_out" && sessionStatus !== "error" && status !== "ready")}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: colors.primary,
                opacity: pressed ? 0.88 : 1,
                transform: [{ scale: pressed ? 0.985 : 1 }],
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ busy: opening }}
          >
            <Text style={styles.primaryBtnText}>
              {opening ? "Opening…" : actionLabel}
            </Text>
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topRow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    zIndex: 10,
    paddingBottom: 8,
  },
  backEventisBtn: {
    width: 44,
    height: 44,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  illustrationWrapper: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
  },
  artFrame: {
    width: "100%",
    maxWidth: 340,
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  artImage: {
    width: "100%",
    height: "100%",
  },
  contentWrapper: {
    paddingHorizontal: 24,
    gap: 24,
    zIndex: 5,
  },
  textBlock: {
    gap: 10,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 33,
    lineHeight: 39,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.9,
  },
  subtitle: {
    color: "#9CA3B2",
    fontSize: 14.5,
    lineHeight: 21,
    fontFamily: "Inter_400Regular",
  },
  actionSection: {
    gap: 14,
  },
  primaryBtn: {
    height: 56,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#FF1F6B",
    shadowOpacity: 0.42,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  secondaryBtn: {
    alignItems: "center",
    paddingVertical: 6,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
});
