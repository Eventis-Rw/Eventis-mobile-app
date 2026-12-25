import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  requestFindLovePasscodeReset,
  USE_FINDLOVE_API,
  verifyFindLovePasscodeReset,
} from "@/services/findLoveService";
import { describeError } from "@/services/organiserService";

const ROSE = "#FF1F6B";

function maskEmail(email: string | undefined): string {
  if (!email) return "your Eventis email";
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 2)}${"•".repeat(Math.max(2, name.length - 2))}@${domain}`;
}

/**
 * Identity-verified self-service FindLove passcode reset:
 * 1) Sends a 6-digit verification code to the member's Eventis email.
 * 2) Verifies the 6-digit code before unlocking/clearing the old passcode.
 */
export function FindLovePasscodeResetModal({
  visible,
  mode = "reset",
  onVerified,
  onClose,
}: {
  visible: boolean;
  /** "reset" prompts to set a new passcode; "disable" confirms turning off the lock. */
  mode?: "reset" | "disable";
  onVerified: () => void | Promise<void>;
  onClose: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();
  const [step, setStep] = useState<"request" | "verify">("request");
  const [destination, setDestination] = useState<string>(() => maskEmail(user?.email));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!visible) return;
    setStep("request");
    setDestination(maskEmail(user?.email));
    setCode("");
    setError(null);
    setBusy(false);
    setCooldown(0);
  }, [visible, user?.email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const sendCode = async () => {
    if (busy || cooldown > 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await requestFindLovePasscodeReset(user?.email);
      setDestination(res.destination || maskEmail(user?.email));
      setCooldown(res.resendAfterSeconds || 60);
      setStep("verify");
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setTimeout(() => inputRef.current?.focus(), 140);
    } catch (err) {
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setError(describeError(err, "We couldn't send a verification code right now. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (busy) return;
    const clean = code.replace(/\D/g, "").slice(0, 6);
    if (clean.length !== 6) {
      setError("Enter all 6 digits from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyFindLovePasscodeReset(clean);
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      await onVerified();
    } catch (err) {
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
      setError(describeError(err, "That code isn't right. Check your email and try again."));
    } finally {
      setBusy(false);
    }
  };

  const actionTitle =
    mode === "disable" ? "Turn off passcode lock" : "Reset FindLove passcode";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!busy) onClose();
          }}
          accessibilityLabel="Close passcode reset"
        />

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="shield-checkmark-outline" size={20} color={ROSE} />
            </View>
            <View style={styles.headerCopy}>
              <Text style={styles.title}>{actionTitle}</Text>
              <Text style={styles.subtitle}>
                {step === "request"
                  ? "Verify your Eventis account first"
                  : `Code sent to ${destination}`}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                if (!busy) onClose();
              }}
              hitSlop={8}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </Pressable>
          </View>

          {step === "request" ? (
            <View style={styles.body}>
              <Text style={styles.copy}>
                To protect your privacy, we&apos;ll send a 6-digit verification code to{" "}
                <Text style={styles.emailHighlight}>{destination}</Text>. Once verified, you can{" "}
                {mode === "disable"
                  ? "turn off your FindLove passcode lock."
                  : "create a new 6-digit passcode right away."}
              </Text>

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <Pressable
                onPress={() => void sendCode()}
                disabled={busy}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { opacity: busy ? 0.7 : pressed ? 0.86 : 1 },
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.primaryBtnText}>Send verification code</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.body}>
              <Text style={styles.copy}>
                Enter the 6-digit code sent to{" "}
                <Text style={styles.emailHighlight}>{destination}</Text>.
                {!USE_FINDLOVE_API ? " (Demo mode: enter any 6 digits except 000000.)" : ""}
              </Text>

              <TextInput
                ref={inputRef}
                value={code}
                onChangeText={(text) => {
                  setError(null);
                  setCode(text.replace(/\D/g, "").slice(0, 6));
                }}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                placeholderTextColor="rgba(255,255,255,0.28)"
                editable={!busy}
                style={[
                  styles.codeInput,
                  error ? { borderColor: "#FF5D6C" } : null,
                ]}
                accessibilityLabel="6-digit verification code"
              />

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <Pressable
                onPress={() => void verifyCode()}
                disabled={busy || code.length < 6}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    opacity:
                      busy || code.length < 6 ? 0.55 : pressed ? 0.86 : 1,
                  },
                ]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {mode === "disable"
                      ? "Verify & turn off passcode"
                      : "Verify & reset passcode"}
                  </Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => void sendCode()}
                disabled={busy || cooldown > 0}
                hitSlop={8}
                accessibilityRole="button"
                style={styles.resendBtn}
              >
                <Text
                  style={[
                    styles.resendText,
                    cooldown > 0 && { color: "rgba(255,255,255,0.42)" },
                  ]}
                >
                  {cooldown > 0
                    ? `Resend code in ${cooldown}s`
                    : "Resend verification code"}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(7, 7, 11, 0.76)",
  },
  sheet: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "#12131B",
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 16,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.20)",
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 17.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    gap: 14,
  },
  copy: {
    color: "rgba(255, 255, 255, 0.74)",
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: "Inter_400Regular",
  },
  emailHighlight: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
  },
  codeInput: {
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    color: "#FFFFFF",
    fontSize: 24,
    letterSpacing: 10,
    textAlign: "center",
    fontFamily: "Inter_700Bold",
  },
  error: {
    color: "#FF5D6C",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_500Medium",
  },
  primaryBtn: {
    height: 50,
    borderRadius: 999,
    backgroundColor: ROSE,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  resendBtn: {
    alignItems: "center",
    paddingVertical: 4,
  },
  resendText: {
    color: "#FF6FA0",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
