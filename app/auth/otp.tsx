import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { DEMO_AUTH, OTP_LENGTH } from "@/constants/auth";
import { OTPInput } from "@/components/OTPInput";
import { useAuth } from "@/context/AuthContext";
import { recordEventisTermsAcceptance } from "@/services/legalAcceptanceService";
import { useTheme } from "@/context/ThemeContext";
import { useColors } from "@/hooks/useColors";
import {
  clearPendingOtpSession,
  extractOtpCodeFromText,
  readPendingOtpSession,
  savePendingOtpSession,
} from "@/utils/otpSession";

export default function OTPScreen() {
  const colors = useColors();
  const { scheme } = useTheme();
  const insets = useAppSafeAreaInsets();
  const router = useRouter();

  const {
    purpose,
    phone,
    email,
    username,
    fullName,
    challengeId: initialChallengeId,
  } = useLocalSearchParams<{
    purpose?: "login" | "register" | "payment" | "chat";
    phone?: string;
    email?: string;
    username?: string;
    fullName?: string;
    challengeId?: string;
  }>();

  const {
    verifyEmailCode,
    sendEmailCode,
    verifyOTP,
    clearOTPContext,
    signInWithPhoneSession,
    user,
  } = useAuth();

  const [resolvedEmail, setResolvedEmail] = useState(email || "");
  const [resolvedPurpose, setResolvedPurpose] = useState<
    "login" | "register" | "payment" | "chat"
  >(purpose || "login");
  const [resolvedUsername, setResolvedUsername] = useState(username || "");
  const [resolvedFullName, setResolvedFullName] = useState(fullName || "");
  const [resolvedPhone, setResolvedPhone] = useState(phone || "");
  const [challengeId, setChallengeId] = useState(initialChallengeId || "");
  const [resendAt, setResendAt] = useState(() => Date.now() + 60_000);
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const [resending, setResending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [detectedCode, setDetectedCode] = useState<string | null>(null);
  const [autoFilledCode, setAutoFilledCode] = useState<string | undefined>(undefined);
  const isCompleting = useRef(false);
  const initialClipboardRef = useRef<string | null>(null);
  const lastAutoSubmittedRef = useRef<string | null>(null);

  // Persist active OTP session and restore it if the OS reloaded the app while switching to the email app.
  useEffect(() => {
    let cancelled = false;
    if (initialChallengeId && email) {
      const nextResendAt = Date.now() + 60_000;
      setResendAt(nextResendAt);
      void savePendingOtpSession({
        route: "otp",
        challengeId: initialChallengeId,
        email,
        purpose: purpose || "login",
        username,
        fullName,
        phone,
        resendAt: nextResendAt,
      });
      return;
    }
    void readPendingOtpSession().then((saved) => {
      if (cancelled || !saved) return;
      setChallengeId((curr) => curr || saved.challengeId);
      setResolvedEmail((curr) => curr || saved.email);
      setResolvedPurpose(saved.purpose);
      if (saved.username) setResolvedUsername((curr) => curr || saved.username || "");
      if (saved.fullName) setResolvedFullName((curr) => curr || saved.fullName || "");
      if (saved.phone) setResolvedPhone((curr) => curr || saved.phone || "");
      if (saved.resendAt > 0) setResendAt(saved.resendAt);
    });
    return () => {
      cancelled = true;
    };
  }, [email, fullName, initialChallengeId, phone, purpose, username]);

  // Wall-clock countdown so backgrounding to the email app keeps timer accurate.
  useEffect(() => {
    const syncTimer = () => {
      const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setCountdown(remaining);
      setCanResend(remaining <= 0);
    };
    syncTimer();
    const timer = setInterval(syncTimer, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);

  // Snapshot clipboard on mount so we only auto-detect codes copied while in the email app.
  useEffect(() => {
    if (Platform.OS === "web") return;
    void Clipboard.getStringAsync()
      .then((text) => {
        initialClipboardRef.current = text;
      })
      .catch(() => {});
  }, []);

  const handleResend = useCallback(async () => {
    if (!canResend || resending) return;
    setError(false);
    setErrorMessage("");
    setResending(true);
    try {
      if (resolvedEmail) {
        const registering = resolvedPurpose === "register";
        const resp = await sendEmailCode({
          email: resolvedEmail,
          purpose: registering ? "register" : "login",
          // Only sign-up has a name; the server rejects an empty one
          ...(registering ? { username: resolvedUsername || resolvedFullName } : {}),
        });
        const nextResendAt = Date.now() + (resp.retryAfterSeconds || 60) * 1000;
        setChallengeId(resp.challengeId);
        setResendAt(nextResendAt);
        setCanResend(false);
        void savePendingOtpSession({
          route: "otp",
          challengeId: resp.challengeId,
          email: resolvedEmail,
          purpose: resolvedPurpose,
          username: resolvedUsername || undefined,
          fullName: resolvedFullName || undefined,
          phone: resolvedPhone || undefined,
          resendAt: nextResendAt,
        });
      } else {
        setResendAt(Date.now() + 60_000);
        setCanResend(false);
      }
    } catch (err) {
      setError(true);
      setErrorMessage(err instanceof Error ? err.message : "Could not resend code. Please try again.");
    } finally {
      setResending(false);
    }
  }, [canResend, resending, resolvedEmail, resolvedFullName, resolvedPhone, resolvedPurpose, resolvedUsername, sendEmailCode]);

  const handleComplete = useCallback(
    async (code: string) => {
      if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code) || isCompleting.current) return;
      isCompleting.current = true;
      setVerifying(true);
      setError(false);
      setErrorMessage("");

      try {
        if (resolvedEmail) {
          const activeChallengeId = challengeId || initialChallengeId;
          if (!activeChallengeId && !DEMO_AUTH) {
            throw new Error("Your verification session expired. Tap Resend code for a new one.");
          }
          await verifyEmailCode({
            email: resolvedEmail,
            challengeId: activeChallengeId || "demo_email_challenge",
            code,
          });
          // The register screen only reaches this point after its terms checkbox is ticked.
          if (resolvedPurpose === "register") await recordEventisTermsAcceptance();
        } else if (DEMO_AUTH) {
          await signInWithPhoneSession(
            resolvedPhone || user?.phone || "+250 7XX XXX XXX",
            resolvedFullName || resolvedUsername,
          );
        } else if (!(await verifyOTP(code, resolvedPhone, resolvedFullName || resolvedUsername))) {
          throw new Error("Invalid verification code");
        }

        await clearPendingOtpSession();
        clearOTPContext();
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        router.replace("/(tabs)");
      } catch (err) {
        isCompleting.current = false;
        setError(true);
        setErrorMessage(err instanceof Error ? err.message : "Invalid code. Please try again.");
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        }
        setTimeout(() => setError(false), 1500);
      } finally {
        setVerifying(false);
      }
    },
    [
      challengeId,
      clearOTPContext,
      initialChallengeId,
      resolvedEmail,
      resolvedFullName,
      resolvedPhone,
      resolvedPurpose,
      resolvedUsername,
      router,
      signInWithPhoneSession,
      user?.phone,
      verifyEmailCode,
      verifyOTP,
    ]
  );

  // Detect copied OTP automatically when returning from the email app.
  useEffect(() => {
    if (Platform.OS === "web") return;
    let lastState = AppState.currentState;
    const sub = AppState.addEventListener("change", (nextState) => {
      const becameActive = lastState !== "active" && nextState === "active";
      lastState = nextState;
      if (!becameActive) return;

      const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setCountdown(remaining);
      setCanResend(remaining <= 0);

      void Clipboard.getStringAsync()
        .then((clip) => {
          if (!clip || clip === initialClipboardRef.current) return;
          const code = extractOtpCodeFromText(clip, OTP_LENGTH);
          if (!code || code === lastAutoSubmittedRef.current) return;
          setDetectedCode(code);
          // Auto-fill and submit immediately if the user copied a fresh 6-digit code while in their email app.
          if (!isCompleting.current) {
            lastAutoSubmittedRef.current = code;
            setAutoFilledCode(code);
            void handleComplete(code);
          }
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, [handleComplete, resendAt]);

  const isDark = scheme === "dark";
  const displayContact = resolvedEmail || resolvedPhone || user?.email || user?.phone || "your account email";

  return (
    <View style={[styles.root, { backgroundColor: isDark ? "#000000" : colors.background }]}>
      {/* Background Gradient */}
      <LinearGradient
        pointerEvents="none"
        colors={
          isDark
            ? ["#121212", "#000000", "#000000"]
            : ["#E0EDFF", "#F4F7FC", colors.background]
        }
        style={StyleSheet.absoluteFill}
      />

      {/* Top Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={() => {
            void clearPendingOtpSession();
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace("/auth/login");
            }
          }}
          hitSlop={12}
          style={({ pressed }) => [
            styles.backBtn,
            {
              backgroundColor: isDark ? "#121212" : colors.card,
              borderColor: isDark ? "#27272A" : colors.border,
              opacity: pressed ? 0.75 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={colors.foreground} />
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={[styles.container, { paddingBottom: Math.max(insets.bottom, 16) + 20 }]}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        {/* Verification Icon Badge */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(60).duration(500).springify() : undefined}
          style={styles.iconContainer}
        >
          <View style={[styles.iconCircle, { borderColor: isDark ? "rgba(245, 184, 46, 0.3)" : "rgba(245, 184, 46, 0.2)" }]}>
            <Ionicons name="mail-unread-outline" size={36} color="#F5B82E" />
          </View>
        </Animated.View>

        {/* Title & Description */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(120).duration(500).springify() : undefined}
          style={styles.titleSection}
        >
          <Text style={[styles.title, { color: colors.foreground }]}>Check your email</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            We sent a 6-digit verification code to
          </Text>
          <View style={[styles.contactPill, { backgroundColor: isDark ? "#121212" : colors.input, borderColor: isDark ? "#27272A" : colors.border }]}>
            <Ionicons name="mail-outline" size={14} color="#F5B82E" />
            <Text style={[styles.contactText, { color: colors.foreground }]}>{displayContact}</Text>
          </View>
        </Animated.View>

        {/* OTP Input Fields */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(180).duration(500).springify() : undefined}
          style={styles.otpSection}
        >
          <OTPInput
            length={OTP_LENGTH}
            value={autoFilledCode}
            onComplete={handleComplete}
            error={error}
          />

          {detectedCode && !verifying ? (
            <Pressable
              onPress={() => {
                setAutoFilledCode(detectedCode);
                void handleComplete(detectedCode);
              }}
              style={[
                styles.contactPill,
                {
                  marginTop: 12,
                  backgroundColor: isDark ? "rgba(245, 184, 46, 0.14)" : "rgba(2, 132, 199, 0.1)",
                  borderColor: "#F5B82E",
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Paste detected code ${detectedCode}`}
            >
              <Ionicons name="clipboard-outline" size={14} color="#F5B82E" />
              <Text style={[styles.contactText, { color: "#F5B82E" }]}>
                Use copied code {detectedCode}
              </Text>
            </Pressable>
          ) : null}

          {verifying ? (
            <View style={styles.verifyingRow}>
              <ActivityIndicator size="small" color="#F5B82E" />
              <Text style={[styles.verifyingText, { color: "#F5B82E" }]}>Verifying code…</Text>
            </View>
          ) : null}

          {errorMessage ? (
            <Text style={[styles.errorText, { color: colors.destructive }]} accessibilityRole="alert">
              {errorMessage}
            </Text>
          ) : (
            <Text style={[styles.hintText, { color: colors.mutedForeground }]}>
              {DEMO_AUTH
                ? "Demo Mode: enter any 6 digits to proceed"
                : "Enter the code sent to your email inbox"}
            </Text>
          )}
        </Animated.View>

        {/* Resend Section */}
        <Animated.View
          entering={Platform.OS !== "web" ? FadeInDown.delay(240).duration(500).springify() : undefined}
          style={styles.resendSection}
        >
          {resending ? (
            <ActivityIndicator size="small" color="#F5B82E" />
          ) : canResend ? (
            <Pressable onPress={handleResend} hitSlop={8} style={styles.resendBtn}>
              <Ionicons name="refresh-outline" size={16} color="#F5B82E" />
              <Text style={styles.resendLink}>Resend code</Text>
            </Pressable>
          ) : (
            <Text style={[styles.resendTimer, { color: colors.mutedForeground }]}>
              Resend code in{" "}
              <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                {countdown}s
              </Text>
            </Text>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: "center",
    alignItems: "center",
    gap: 28,
  },
  iconContainer: {
    alignItems: "center",
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "rgba(245, 184, 46, 0.1)",
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#F5B82E",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 4,
  },
  titleSection: {
    alignItems: "center",
    gap: 8,
  },
  title: {
    fontSize: 26,
    fontFamily: "Inter_900Black",
    textAlign: "center",
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  contactPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 4,
  },
  contactText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  otpSection: {
    alignItems: "center",
    gap: 16,
    width: "100%",
  },
  verifyingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  verifyingText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  hintText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  errorText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
  resendSection: {
    alignItems: "center",
    minHeight: 28,
    justifyContent: "center",
  },
  resendBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  resendLink: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    color: "#F5B82E",
  },
  resendTimer: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
});
