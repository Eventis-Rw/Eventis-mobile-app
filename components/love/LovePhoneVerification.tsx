import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { COUNTRIES, PhoneInput } from "@/components/PhoneInput";
import { InlineError } from "@/components/profile/ProfileSection";
import { useColors } from "@/hooks/useColors";
import { normalizeFindLovePhone, type FindLovePhoneConfirmation } from "@/services/findLovePhoneVerification";
import { describeError } from "@/services/organiserService";

interface Props {
  confirmation: FindLovePhoneConfirmation | null;
  onReset: () => void;
  onConfirm: (phone: string, code: string) => Promise<void>;
  error?: string;
  disabled?: boolean;
}

export function LovePhoneVerification({ confirmation, onReset, onConfirm, error, disabled }: Props) {
  const colors = useColors();
  const rose = colors.primary ?? "#FF1F6B";
  const initial = confirmation?.phoneNumber ?? "";
  const initialCountry = [...COUNTRIES]
    .sort((a, b) => b.code.length - a.code.length)
    .find((country) => initial.startsWith(country.code));
  const [country, setCountry] = useState(initialCountry ?? COUNTRIES[0]);
  const [number, setNumber] = useState(initialCountry ? initial.slice(initialCountry.code.length) : "");
  const [stage, setStage] = useState<"number" | "code">("number");
  const [requestedPhone, setRequestedPhone] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const changeNumber = () => {
    onReset();
    setStage("number");
    setCode("");
    setProblem(null);
  };

  const requestCode = () => {
    try {
      if (!number.trim()) throw new Error("Enter a phone number.");
      setRequestedPhone(normalizeFindLovePhone(`${country.code}${number.replace(/^0+/, "")}`));
      setCode("");
      setProblem(null);
      setStage("code");
    } catch (err) {
      setProblem(describeError(err, "Enter a valid phone number."));
    }
  };

  const confirm = async () => {
    if (confirming || disabled) return;
    setConfirming(true);
    setProblem(null);
    try {
      await onConfirm(requestedPhone, code);
    } catch (err) {
      setProblem(describeError(err, "We couldn't confirm your phone number. Please try again."));
    } finally {
      setConfirming(false);
    }
  };

  const hasDigits = number.replace(/\D/g, "").length >= 6;
  const codeReady = code.length === 6;

  return (
    <View style={styles.root}>
      <Text style={styles.hint}>Private — never shown on your profile.</Text>

      {confirmation ? (
        <View style={styles.confirmed}>
          <View style={styles.confirmedIcon}>
            <Ionicons name="checkmark-circle" size={20} color="#22C55E" />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.label, { color: colors.foreground }]}>
              {confirmation.phoneNumber}
            </Text>
            <Text style={styles.confirmedSub}>Verified (preview)</Text>
          </View>
          <Pressable
            onPress={changeNumber}
            disabled={disabled}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={[styles.changeLink, { color: rose }]}>Change</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* Inline Phone Input + Right "Verify" Action Button */}
          <View style={styles.inlineRow}>
            <View
              style={styles.inlineField}
              pointerEvents={disabled || stage === "code" ? "none" : "auto"}
            >
              <PhoneInput
                value={number}
                onChangeText={(text) => {
                  setNumber(text);
                  setProblem(null);
                  onReset();
                }}
                selectedCountry={country}
                onSelectCountry={(selected) => {
                  setCountry(selected);
                  setProblem(null);
                  onReset();
                }}
                hideLimitText
              />
            </View>

            {stage === "number" ? (
              <Pressable
                onPress={requestCode}
                disabled={disabled}
                style={[
                  styles.inlineActionBtn,
                  hasDigits ? { backgroundColor: rose } : styles.inlineActionMuted,
                ]}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.inlineActionText,
                    !hasDigits && { color: "rgba(255, 255, 255, 0.56)" },
                  ]}
                >
                  Verify
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={changeNumber}
                disabled={disabled || confirming}
                style={[styles.inlineActionBtn, styles.inlineActionMuted]}
                accessibilityRole="button"
              >
                <Text style={[styles.inlineActionText, { color: rose }]}>Change</Text>
              </Pressable>
            )}
          </View>

          {/* Revealed Code Entry Row after tapping Verify */}
          {stage === "code" ? (
            <View style={styles.codeBlock}>
              <Text style={styles.hint}>
                {`Preview — SMS isn't enabled yet. Enter any 6-digit code for ${requestedPhone}.`}
              </Text>

              <View style={styles.inlineRow}>
                <TextInput
                  value={code}
                  onChangeText={(text) => {
                    setCode(text.replace(/\D/g, "").slice(0, 6));
                    setProblem(null);
                  }}
                  editable={!disabled && !confirming}
                  maxLength={6}
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  placeholder="• • • • • •"
                  placeholderTextColor="rgba(255, 255, 255, 0.28)"
                  accessibilityLabel="FindLove phone confirmation code"
                  style={[
                    styles.codeInput,
                    { borderColor: codeReady ? rose : "rgba(255, 255, 255, 0.14)" },
                  ]}
                />

                <Pressable
                  onPress={() => void confirm()}
                  disabled={disabled || confirming || !codeReady}
                  accessibilityRole="button"
                  accessibilityState={{
                    busy: confirming,
                    disabled: disabled || confirming || !codeReady,
                  }}
                  style={[
                    styles.inlineActionBtn,
                    styles.codeConfirmBtn,
                    codeReady ? { backgroundColor: rose } : styles.inlineActionMuted,
                  ]}
                >
                  {confirming ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text
                      style={[
                        styles.inlineActionText,
                        !codeReady && { color: "rgba(255, 255, 255, 0.40)" },
                      ]}
                    >
                      Confirm
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          {problem ? <InlineError message={problem} /> : null}
        </>
      )}

      {error && !confirmation ? <InlineError message={error} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  label: { fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  hint: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  inlineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },
  inlineField: {
    flex: 1,
    minWidth: 0,
  },
  inlineActionBtn: {
    height: 56,
    minWidth: 86,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineActionMuted: {
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.11)",
  },
  inlineActionText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  codeBlock: {
    gap: 9,
    marginTop: 2,
  },
  codeInput: {
    flex: 1,
    minWidth: 0,
    color: "#FFFFFF",
    backgroundColor: "rgba(255, 255, 255, 0.045)",
    borderWidth: 1.25,
    borderRadius: 14,
    height: 54,
    paddingHorizontal: 14,
    fontSize: 20,
    letterSpacing: 6,
    textAlign: "center",
    fontFamily: "Inter_700Bold",
  },
  codeConfirmBtn: {
    height: 54,
    minWidth: 94,
  },
  confirmed: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 18,
    backgroundColor: "rgba(34, 197, 94, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.28)",
  },
  confirmedIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(34, 197, 94, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmedSub: {
    color: "rgba(217, 251, 230, 0.78)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  copy: { flex: 1, gap: 2 },
  changeLink: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
});
