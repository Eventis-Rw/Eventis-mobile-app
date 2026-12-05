import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  BackHandler,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { useExitFindLove } from "@/components/love/LoveHeader";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { loveOnboardingRoute } from "@/utils/findLoveOnboarding";
import { describeError } from "@/services/organiserService";
import { InlineError } from "@/components/profile/ProfileSection";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";

export const FINDLOVE_ONBOARDING_KEY = "@findlove_onboarding_seen_v1";

// Transparent white line-art PNG (tinted dynamically on native) + light fallback for web
const heroArtTransparent = require("@/assets/images/findlove-onboarding-dark.png");
const heroArtLightWeb = require("@/assets/images/findlove-onboarding.jpg");

export default function FindLoveOnboardingScreen({ onDone }: { onDone?: () => void } = {}) {
  const router = useRouter();
  const exit = useExitFindLove();
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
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
  const actionLabel = returning ? "Log in to FindLove" : sessionStatus === "error" ? "Try again" : myProfile ? "Continue to FindLove" : "Get started";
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
  const useLightWebArt = !isDark && Platform.OS === "web";

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Subtle ambient tint matched to the active light/dark phone theme */}
      <LinearGradient
        colors={
          isDark
            ? [
                "rgba(0, 163, 255, 0.08)",
                "rgba(255, 45, 85, 0.12)",
                "rgba(0, 0, 0, 0.6)",
                colors.background,
              ]
            : [
                "rgba(219, 39, 119, 0.09)",
                "rgba(2, 132, 199, 0.04)",
                colors.background,
                colors.background,
              ]
        }
        locations={[0, 0.35, 0.7, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Hero Line Art Illustration */}
      <View style={[styles.illustrationWrapper, { paddingTop: Math.max(insets.top, 16) + 40 }]}>
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.duration(600) : undefined}
          style={styles.artFrame}
        >
          <Image
            source={useLightWebArt ? heroArtLightWeb : heroArtTransparent}
            style={[
              styles.artImage,
              !isDark && Platform.OS !== "web" && { tintColor: colors.foreground },
              useLightWebArt && ({ mixBlendMode: "multiply" } as any),
            ]}
            resizeMode="contain"
            accessibilityLabel="Two lovers line art illustration"
          />
        </Animated.View>
      </View>

      {/* Top Header: Left Back to Eventis Button */}
      <View style={[styles.topRow, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
        <Pressable
          onPress={handleExitToEventis}
          hitSlop={12}
          style={[
            styles.backEventisBtn,
            {
              backgroundColor: isDark
                ? "rgba(0, 0, 0, 0.55)"
                : colors.surface,
              borderColor: isDark
                ? "rgba(255, 255, 255, 0.2)"
                : "rgba(10, 16, 34, 0.12)",
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to Eventis"
        >
          <Ionicons name="chevron-back" size={17} color={colors.foreground} />
          <Text style={[styles.backEventisText, { color: colors.foreground }]}>Eventis</Text>
        </Pressable>
      </View>

      {/* Main Bottom Content: Heading, Summarized Subheading & Action Buttons */}
      <View
        style={[
          styles.contentWrapper,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
      >
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(100).duration(450) : undefined}
          style={styles.textBlock}
        >
          <Text style={[styles.title, { color: colors.foreground }]}>
            {returning ? "Welcome back to FindLove." : "Find love where moments happen."}
          </Text>
          <Text
            style={[
              styles.subtitle,
              {
                color: isDark
                  ? "rgba(255, 255, 255, 0.82)"
                  : colors.mutedForeground,
              },
            ]}
          >
            {returning ? "Log in with your Eventis account to return to your FindLove profile." : "Connect with people who share your vibe at concerts, festivals, and nights out."}
          </Text>
        </Animated.View>

        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(200).duration(450) : undefined}
          style={styles.actionSection}
        >
          {openError || sessionError ? <InlineError message={openError ?? sessionError!} /> : null}
          {/* The same welcome illustration is used for first-time setup and login. */}
          <Pressable
            onPress={() => void handleFinish()}
            disabled={opening || (!!user && sessionStatus !== "signed_out" && sessionStatus !== "error" && status !== "ready")}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: colors.primary,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            accessibilityState={{ busy: opening }}
          >
            <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
              {opening ? "Logging in…" : actionLabel}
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
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  backEventisText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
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
    gap: 26,
    zIndex: 5,
  },
  textBlock: {
    gap: 12,
  },
  title: {
    fontSize: 34,
    lineHeight: 40,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.8,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: "Inter_400Regular",
  },
  actionSection: {
    gap: 14,
  },
  primaryBtn: {
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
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
