import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { LOVE_PASSCODE_LENGTH } from "@/utils/findLovePasscode";

const KEYPAD_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
] as const;

export interface FindLovePasscodePadProps {
  /** Header icon inside the branded circular emblem. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Kept for optional backward compatibility; omitted from minimal layout. */
  eyebrow?: string;
  title: string;
  /** Optional short 1-line helper (kept minimal). */
  subtitle?: string;
  /** Left header button label & handler (e.g. "Eventis" or "Back"). */
  backLabel?: string;
  onBack?: () => void;
  /** Optional right header action (e.g. "Skip"). */
  skipLabel?: string;
  onSkip?: () => void;
  /** Optional bottom-left keypad action (e.g. "Forgot?"). */
  auxiliaryLabel?: string;
  onAuxiliaryPress?: () => void;
  /**
   * Called when 6 digits are entered.
   * Return `true` on success, or an error message string to shake and reset.
   */
  onComplete: (pin: string) => Promise<true | string> | true | string;
  /** Optional external key to reset the entered digits when switching steps. */
  stepKey?: string;
}

/**
 * Minimal, clean 6-digit privacy passcode screen with circular dot indicators
 * and a circular numeric keypad styled in FindLove's brand palette.
 */
export function FindLovePasscodeScreen({
  icon = "lock-closed",
  title,
  backLabel,
  onBack,
  skipLabel,
  onSkip,
  auxiliaryLabel,
  onAuxiliaryPress,
  onComplete,
  stepKey = "default",
}: FindLovePasscodePadProps) {
  const colors = useColors();
  const { scheme } = useTheme();
  const isDark = scheme === "dark";
  const insets = useAppSafeAreaInsets();
  const { height } = useWindowDimensions();
  const compact = height < 720;

  const [digits, setDigits] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const shakeX = useRef(new Animated.Value(0)).current;
  const submittingRef = useRef(false);

  useEffect(() => {
    setDigits("");
    setError(null);
    setSubmitting(false);
    submittingRef.current = false;
  }, [stepKey]);

  const triggerShake = useCallback(() => {
    if (Platform.OS !== "web") {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error,
      ).catch(() => {});
    }
    shakeX.setValue(0);
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -10, duration: 50, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(shakeX, { toValue: 10, duration: 55, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(shakeX, { toValue: -7, duration: 50, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(shakeX, { toValue: 7, duration: 50, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(shakeX, { toValue: 0, duration: 45, useNativeDriver: Platform.OS !== "web" }),
    ]).start();
  }, [shakeX]);

  const submitPin = useCallback(
    async (pin: string) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      try {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const result = await onComplete(pin);
        if (result === true) {
          if (Platform.OS !== "web") {
            void Haptics.notificationAsync(
              Haptics.NotificationFeedbackType.Success,
            ).catch(() => {});
          }
          setError(null);
        } else {
          setError(result);
          setDigits("");
          triggerShake();
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong. Please try again.",
        );
        setDigits("");
        triggerShake();
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [onComplete, triggerShake],
  );

  const handleDigit = useCallback(
    (d: string) => {
      if (submittingRef.current) return;
      setError(null);
      if (Platform.OS !== "web") {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => {},
        );
      }
      setDigits((prev) => {
        if (prev.length >= LOVE_PASSCODE_LENGTH) return prev;
        const next = prev + d;
        if (next.length === LOVE_PASSCODE_LENGTH) {
          void submitPin(next);
        }
        return next;
      });
    },
    [submitPin],
  );

  const handleBackspace = useCallback(() => {
    if (submittingRef.current) return;
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    setError(null);
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key >= "0" && event.key <= "9") {
        event.preventDefault();
        handleDigit(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleDigit, handleBackspace]);

  const keySize = compact ? 66 : 74;
  const keyRadius = keySize / 2;
  const keyBg = isDark ? "rgba(255, 255, 255, 0.08)" : colors.surface;
  const keyBorder = isDark
    ? "rgba(255, 255, 255, 0.12)"
    : "rgba(219, 39, 119, 0.14)";
  const emptyCircleBorder = isDark
    ? "rgba(255, 255, 255, 0.28)"
    : `${colors.primary}55`;

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.background,
          paddingTop: Math.max(insets.top, 12) + 8,
          paddingBottom: Math.max(insets.bottom, 16) + 18,
        },
      ]}
    >
      {/* Minimal Top Bar */}
      <View style={styles.topBar}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={backLabel || "Back"}
            style={({ pressed }) => [
              styles.topPill,
              {
                backgroundColor: isDark ? "rgba(255,255,255,0.08)" : colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={16} color={colors.foreground} />
            <Text style={[styles.topPillText, { color: colors.foreground }]}>
              {backLabel || "Back"}
            </Text>
          </Pressable>
        ) : (
          <View />
        )}

        {onSkip && skipLabel ? (
          <Pressable
            onPress={onSkip}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={skipLabel}
            style={({ pressed }) => [
              styles.skipBtn,
              { opacity: pressed ? 0.65 : 1 },
            ]}
          >
            <Text style={[styles.skipText, { color: colors.primary }]}>
              {skipLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Clean Icon, Short Title & 6 Circular Passcode Inputs */}
      <View style={styles.centerBlock}>
        <Ionicons name={icon} size={44} color={colors.primary} />

        <Text style={[styles.title, { color: colors.foreground }]}>
          {title}
        </Text>

        <Animated.View
          style={[styles.circlesRow, { transform: [{ translateX: shakeX }] }]}
          accessibilityLabel={`${digits.length} of ${LOVE_PASSCODE_LENGTH} digits entered`}
        >
          {Array.from({ length: LOVE_PASSCODE_LENGTH }).map((_, index) => {
            const filled = index < digits.length;
            return (
              <View
                key={index}
                style={[
                  styles.pinCircle,
                  {
                    backgroundColor: filled ? colors.primary : "transparent",
                    borderColor: error
                      ? colors.destructive
                      : filled
                        ? colors.primary
                        : emptyCircleBorder,
                    transform: [{ scale: filled ? 1.08 : 1 }],
                  },
                ]}
              />
            );
          })}
        </Animated.View>

        <View style={styles.errorSlot}>
          {error ? (
            <Text style={[styles.errorText, { color: colors.destructive }]}>
              {error}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Clean 3x4 Circular Numeric Keypad */}
      <View style={[styles.keypad, compact && styles.keypadCompact]}>
        {KEYPAD_ROWS.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.keypadRow}>
            {row.map((digit) => (
              <Pressable
                key={digit}
                disabled={submitting}
                onPress={() => handleDigit(digit)}
                accessibilityRole="button"
                accessibilityLabel={digit}
                style={({ pressed }) => [
                  styles.keyBtn,
                  {
                    width: keySize,
                    height: keySize,
                    borderRadius: keyRadius,
                    backgroundColor: pressed ? `${colors.primary}22` : keyBg,
                    borderColor: pressed ? colors.primary : keyBorder,
                    transform: [{ scale: pressed ? 0.93 : 1 }],
                  },
                ]}
              >
                <Text style={[styles.keyDigit, { color: colors.foreground }]}>
                  {digit}
                </Text>
              </Pressable>
            ))}
          </View>
        ))}

        <View style={styles.keypadRow}>
          <View style={[styles.sideSlot, { width: keySize, height: keySize }]}>
            {onAuxiliaryPress && auxiliaryLabel ? (
              <Pressable
                onPress={onAuxiliaryPress}
                disabled={submitting}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={auxiliaryLabel}
                style={({ pressed }) => [
                  styles.auxBtn,
                  { opacity: pressed ? 0.65 : 1 },
                ]}
              >
                <Text style={[styles.auxText, { color: colors.primary }]}>
                  {auxiliaryLabel}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <Pressable
            disabled={submitting}
            onPress={() => handleDigit("0")}
            accessibilityRole="button"
            accessibilityLabel="0"
            style={({ pressed }) => [
              styles.keyBtn,
              {
                width: keySize,
                height: keySize,
                borderRadius: keyRadius,
                backgroundColor: pressed ? `${colors.primary}22` : keyBg,
                borderColor: pressed ? colors.primary : keyBorder,
                transform: [{ scale: pressed ? 0.93 : 1 }],
              },
            ]}
          >
            <Text style={[styles.keyDigit, { color: colors.foreground }]}>
              0
            </Text>
          </Pressable>

          <Pressable
            disabled={submitting || digits.length === 0}
            onPress={handleBackspace}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Delete digit"
            style={({ pressed }) => [
              styles.sideSlot,
              {
                width: keySize,
                height: keySize,
                opacity: digits.length === 0 ? 0.32 : pressed ? 0.6 : 1,
                transform: [{ scale: pressed ? 0.92 : 1 }],
              },
            ]}
          >
            <Ionicons
              name="backspace-outline"
              size={24}
              color={colors.foreground}
            />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: "space-between",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 38,
  },
  topPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
  },
  topPillText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  skipBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  skipText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  centerBlock: {
    alignItems: "center",
    gap: 14,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  circlesRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    marginTop: 6,
  },
  pinCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.75,
  },
  errorSlot: {
    minHeight: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  errorText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  keypad: {
    width: "100%",
    maxWidth: 286,
    alignSelf: "center",
    gap: 16,
    marginBottom: 8,
  },
  keypadCompact: {
    gap: 12,
  },
  keypadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  keyBtn: {
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyDigit: {
    fontSize: 26,
    lineHeight: 30,
    fontFamily: "Inter_600SemiBold",
  },
  sideSlot: {
    alignItems: "center",
    justifyContent: "center",
  },
  auxBtn: {
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  auxText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
});
