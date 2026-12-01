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
  const initial = confirmation?.phoneNumber ?? "";
  const initialCountry = [...COUNTRIES].sort((a, b) => b.code.length - a.code.length).find((country) => initial.startsWith(country.code));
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
    } catch (err) { setProblem(describeError(err, "Enter a valid phone number.")); }
  };
  const confirm = async () => {
    if (confirming || disabled) return;
    setConfirming(true);
    setProblem(null);
    try { await onConfirm(requestedPhone, code); }
    catch (err) { setProblem(describeError(err, "We couldn't confirm your phone number. Please try again.")); }
    finally { setConfirming(false); }
  };

  return <View style={styles.root}>
    <Text style={[styles.label, { color: colors.foreground }]}>Phone number · Required</Text>
    <Text style={[styles.hint, { color: colors.mutedForeground }]}>For your FindLove setup. Your number is never shown on public profiles.</Text>
    {confirmation ? <>
      <View style={[styles.confirmed, { backgroundColor: colors.secondary }]}>
        <Ionicons name="checkmark-circle-outline" size={22} color={colors.primary} />
        <View style={styles.copy}>
          <Text style={[styles.label, { color: colors.foreground }]}>{confirmation.phoneNumber}</Text>
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>Phone setup complete (preview)</Text>
        </View>
      </View>
      <Pressable onPress={changeNumber} disabled={disabled} accessibilityRole="button"><Text style={{ color: colors.primary }}>Change number</Text></Pressable>
    </> : stage === "number" ? <>
      <View pointerEvents={disabled ? "none" : "auto"}>
        <PhoneInput value={number} onChangeText={(text) => { setNumber(text); setProblem(null); onReset(); }} selectedCountry={country}
          onSelectCountry={(selected) => { setCountry(selected); setProblem(null); onReset(); }} error={problem ?? undefined} />
      </View>
      <Pressable onPress={requestCode} disabled={disabled} style={[styles.button, { backgroundColor: colors.primary }]} accessibilityRole="button">
        <Text style={styles.buttonText}>Continue to code</Text>
      </Pressable>
    </> : <>
      <Text style={[styles.label, { color: colors.foreground }]}>Confirm {requestedPhone}</Text>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>SMS isn't enabled for this preview. Enter any six-digit code to continue.</Text>
      <TextInput value={code} onChangeText={(text) => { setCode(text.replace(/\D/g, "").slice(0, 6)); setProblem(null); }}
        editable={!disabled && !confirming} maxLength={6} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
        placeholder="000000" placeholderTextColor={colors.mutedForeground} accessibilityLabel="FindLove phone confirmation code"
        style={[styles.code, { color: colors.foreground, backgroundColor: colors.input, borderColor: colors.border }]} />
      {problem ? <InlineError message={problem} /> : null}
      <Pressable onPress={() => void confirm()} disabled={disabled || confirming || code.length !== 6} accessibilityRole="button" accessibilityState={{ busy: confirming, disabled: disabled || confirming || code.length !== 6 }}
        style={[styles.button, { backgroundColor: colors.primary, opacity: code.length === 6 ? 1 : 0.5 }]}>
        {confirming ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Confirm phone number</Text>}
      </Pressable>
      <Pressable onPress={changeNumber} disabled={disabled || confirming} accessibilityRole="button"><Text style={{ color: colors.primary }}>Change number</Text></Pressable>
    </>}
    {error && !confirmation ? <InlineError message={error} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  root: { gap: 10, marginTop: 16 },
  label: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  hint: { fontSize: 12, lineHeight: 18, fontFamily: "Inter_400Regular" },
  confirmed: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 14 },
  copy: { flex: 1, gap: 3 },
  code: { borderWidth: 1, borderRadius: 12, minHeight: 52, paddingHorizontal: 14, fontSize: 22, letterSpacing: 6 },
  button: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 12, paddingHorizontal: 14 },
  buttonText: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
