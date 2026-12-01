import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import {
  ANY_LOVE_AGE_RANGE,
  formatAgeRange,
  isAnyAgeRange,
  LOVE_AGE_RANGE_MAX,
  LOVE_AGE_RANGE_MIN,
  LOVE_AGE_RANGE_MIN_SPAN,
  sameAgeRange,
  stepAgeRange,
  validateLoveAgeRange,
  type LoveAgeRange,
} from "@/utils/findLoveAgeRange";

const AGE_PRESETS: { label: string; range: LoveAgeRange | undefined }[] = [
  { label: "Any", range: undefined },
  { label: "18–25", range: { min: 18, max: 25 } },
  { label: "25–32", range: { min: 25, max: 32 } },
  { label: "30–40", range: { min: 30, max: 40 } },
  { label: "40–55", range: { min: 40, max: 55 } },
  { label: "50+", range: { min: 50, max: LOVE_AGE_RANGE_MAX } },
];

type ParsedInput =
  | { ok: true; range: LoveAgeRange | undefined }
  | { ok: false; error: string; suggested?: LoveAgeRange };

function clampAge(n: number, low: number, high: number): number {
  return Math.min(Math.max(n, low), high);
}

/**
 * Validates the raw text inputs for From / To ages.
 * Empty From defaults to 18; empty To defaults to 70 (meaning 70+).
 */
function parseAgeInputs(minText: string, maxText: string): ParsedInput {
  const cleanMin = minText.trim();
  const cleanMax = maxText.trim();

  if (!cleanMin && !cleanMax) return { ok: true, range: undefined };

  const min = cleanMin ? Number(cleanMin) : LOVE_AGE_RANGE_MIN;
  const max = cleanMax ? Number(cleanMax) : LOVE_AGE_RANGE_MAX;

  if ((cleanMin && !/^\d+$/.test(cleanMin)) || (cleanMax && !/^\d+$/.test(cleanMax))) {
    return { ok: false, error: "Enter whole numbers only (e.g. 22 and 30)." };
  }
  if (!Number.isInteger(min) || !Number.isInteger(max)) {
    return { ok: false, error: "Enter whole ages." };
  }
  if (min < LOVE_AGE_RANGE_MIN) {
    const fixedMin = LOVE_AGE_RANGE_MIN;
    const fixedMax = Math.max(clampAge(max, fixedMin + LOVE_AGE_RANGE_MIN_SPAN, LOVE_AGE_RANGE_MAX), fixedMin + LOVE_AGE_RANGE_MIN_SPAN);
    return {
      ok: false,
      error: `Minimum age is ${LOVE_AGE_RANGE_MIN}.`,
      suggested: { min: fixedMin, max: fixedMax },
    };
  }
  if (min > LOVE_AGE_RANGE_MAX - LOVE_AGE_RANGE_MIN_SPAN) {
    return {
      ok: false,
      error: `Minimum age can be at most ${LOVE_AGE_RANGE_MAX - LOVE_AGE_RANGE_MIN_SPAN}.`,
      suggested: { min: LOVE_AGE_RANGE_MAX - LOVE_AGE_RANGE_MIN_SPAN, max: LOVE_AGE_RANGE_MAX },
    };
  }
  if (max > LOVE_AGE_RANGE_MAX) {
    return {
      ok: false,
      error: `Maximum age can be up to ${LOVE_AGE_RANGE_MAX} (70+).`,
      suggested: { min, max: LOVE_AGE_RANGE_MAX },
    };
  }
  if (max < LOVE_AGE_RANGE_MIN + LOVE_AGE_RANGE_MIN_SPAN) {
    return {
      ok: false,
      error: `Maximum age must be at least ${LOVE_AGE_RANGE_MIN + LOVE_AGE_RANGE_MIN_SPAN}.`,
      suggested: { min: LOVE_AGE_RANGE_MIN, max: LOVE_AGE_RANGE_MIN + LOVE_AGE_RANGE_MIN_SPAN },
    };
  }
  if (max < min) {
    const fixedMin = clampAge(min, LOVE_AGE_RANGE_MIN, LOVE_AGE_RANGE_MAX - LOVE_AGE_RANGE_MIN_SPAN);
    const fixedMax = Math.min(LOVE_AGE_RANGE_MAX, fixedMin + LOVE_AGE_RANGE_MIN_SPAN);
    return {
      ok: false,
      error: `"To" age must be higher than "From" age.`,
      suggested: { min: fixedMin, max: fixedMax },
    };
  }
  if (max - min < LOVE_AGE_RANGE_MIN_SPAN) {
    const suggestedMax = Math.min(LOVE_AGE_RANGE_MAX, min + LOVE_AGE_RANGE_MIN_SPAN);
    const suggestedMin = Math.max(LOVE_AGE_RANGE_MIN, suggestedMax - LOVE_AGE_RANGE_MIN_SPAN);
    return {
      ok: false,
      error: `Range must cover at least ${LOVE_AGE_RANGE_MIN_SPAN} years (e.g. ${suggestedMin}–${suggestedMax}).`,
      suggested: { min: suggestedMin, max: suggestedMax },
    };
  }

  const candidate: LoveAgeRange = { min, max };
  const err = validateLoveAgeRange(candidate);
  if (err) return { ok: false, error: err };
  return { ok: true, range: isAnyAgeRange(candidate) ? undefined : candidate };
}

/**
 * Editable From / To age inputs + steppers + quick presets.
 * `value` undefined means any age. The two ends always stay at least
 * LOVE_AGE_RANGE_MIN_SPAN (5) years apart.
 */
export function AgeRangePicker({
  value,
  onChange,
  disabled,
  onDraftStateChange,
}: {
  value: LoveAgeRange | undefined;
  onChange: (next: LoveAgeRange | undefined) => void;
  disabled?: boolean;
  /** Reports live parse validity when typing, so AgeRangeSheet can validate before applying. */
  onDraftStateChange?: (state: ParsedInput) => void;
}) {
  const colors = useColors();
  const range = value ?? ANY_LOVE_AGE_RANGE;

  const [minText, setMinText] = useState(String(range.min));
  const [maxText, setMaxText] = useState(String(range.max));
  const [minFocused, setMinFocused] = useState(false);
  const [maxFocused, setMaxFocused] = useState(false);
  const [touched, setTouched] = useState(false);

  // Sync text inputs when external value changes (e.g. stepper, preset, reset, saved shortcut),
  // without clobbering the field currently being typed into.
  useEffect(() => {
    if (!minFocused) setMinText(String(range.min));
    if (!maxFocused) setMaxText(String(range.max));
  }, [range.min, range.max, minFocused, maxFocused]);

  const parsed = useMemo(() => parseAgeInputs(minText, maxText), [minText, maxText]);

  useEffect(() => {
    onDraftStateChange?.(parsed);
  }, [parsed, onDraftStateChange]);

  const applyRange = (next: LoveAgeRange | undefined) => {
    const normalized = isAnyAgeRange(next) ? undefined : next;
    const effective = normalized ?? ANY_LOVE_AGE_RANGE;
    setMinText(String(effective.min));
    setMaxText(String(effective.max));
    setTouched(false);
    onChange(normalized);
  };

  const updateStep = (end: "min" | "max", step: number) => {
    const base = parsed.ok ? (parsed.range ?? ANY_LOVE_AGE_RANGE) : range;
    const next = stepAgeRange(base, end, step);
    applyRange(next);
  };

  const handleTextChange = (end: "min" | "max", raw: string) => {
    const digits = raw.replace(/[^0-9]/g, "").slice(0, 2);
    const nextMinText = end === "min" ? digits : minText;
    const nextMaxText = end === "max" ? digits : maxText;
    if (end === "min") setMinText(digits);
    else setMaxText(digits);

    const check = parseAgeInputs(nextMinText, nextMaxText);
    if (check.ok) {
      setTouched(false);
      onChange(check.range);
    }
  };

  const handleBlur = (end: "min" | "max") => {
    if (end === "min") setMinFocused(false);
    else setMaxFocused(false);
    setTouched(true);

    const check = parseAgeInputs(minText, maxText);
    if (check.ok) {
      const effective = check.range ?? ANY_LOVE_AGE_RANGE;
      setMinText(String(effective.min));
      setMaxText(String(effective.max));
      onChange(check.range);
    }
  };

  // Show validation feedback once user blurs an invalid entry, or once they have entered a 2-digit invalid value.
  const showInlineError = !parsed.ok && (touched || (minText.length === 2 && maxText.length === 2));

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, opacity: disabled ? 0.6 : 1 }]}>
      <View style={styles.summaryRow}>
        <Text style={[styles.summary, { color: colors.foreground }]}>
          {parsed.ok ? formatAgeRange(parsed.range) : "Enter valid ages"}
        </Text>
        {!isAnyAgeRange(value) || minText !== String(LOVE_AGE_RANGE_MIN) || maxText !== String(LOVE_AGE_RANGE_MAX) ? (
          <Pressable onPress={() => applyRange(undefined)} disabled={disabled} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.reset, { color: colors.primary }]}>Any age</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Quick 1-tap age presets */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetsRow}>
        {AGE_PRESETS.map((preset) => {
          const active = parsed.ok && sameAgeRange(parsed.range, preset.range);
          return (
            <Pressable
              key={preset.label}
              onPress={() => {
                Keyboard.dismiss();
                applyRange(preset.range);
              }}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.presetChip,
                {
                  backgroundColor: active ? colors.primary : colors.secondary,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text style={[styles.presetText, { color: active ? "#FFFFFF" : colors.foreground }]}>{preset.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <AgeInputStepper
        label="From"
        text={minText}
        suffix=""
        placeholder={String(LOVE_AGE_RANGE_MIN)}
        focused={minFocused}
        disabled={disabled}
        canDown={!disabled && range.min > LOVE_AGE_RANGE_MIN}
        canUp={!disabled && range.min < LOVE_AGE_RANGE_MAX - LOVE_AGE_RANGE_MIN_SPAN}
        onChangeText={(t) => handleTextChange("min", t)}
        onFocus={() => setMinFocused(true)}
        onBlur={() => handleBlur("min")}
        onStep={(step) => updateStep("min", step)}
      />

      <AgeInputStepper
        label="To"
        text={maxText}
        suffix={!maxFocused && Number(maxText) >= LOVE_AGE_RANGE_MAX ? "+" : ""}
        placeholder={`${LOVE_AGE_RANGE_MAX}+`}
        focused={maxFocused}
        disabled={disabled}
        canDown={!disabled && range.max > LOVE_AGE_RANGE_MIN + LOVE_AGE_RANGE_MIN_SPAN}
        canUp={!disabled && range.max < LOVE_AGE_RANGE_MAX}
        onChangeText={(t) => handleTextChange("max", t)}
        onFocus={() => setMaxFocused(true)}
        onBlur={() => handleBlur("max")}
        onStep={(step) => updateStep("max", step)}
      />

      {showInlineError ? (
        <View style={[styles.errorBox, { backgroundColor: `${colors.destructive}14`, borderColor: `${colors.destructive}40` }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.destructive} style={styles.errorIcon} />
          <View style={styles.errorCopy}>
            <Text style={[styles.errorText, { color: colors.destructive }]}>{parsed.error}</Text>
            {parsed.suggested ? (
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  applyRange(parsed.suggested);
                }}
                hitSlop={6}
                accessibilityRole="button"
                style={styles.suggestBtn}
              >
                <Text style={[styles.suggestText, { color: colors.primary }]}>
                  Use {formatAgeRange(parsed.suggested)}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : (
        <Text style={[styles.note, { color: colors.mutedForeground }]}>
          Type ages ({LOVE_AGE_RANGE_MIN}–{LOVE_AGE_RANGE_MAX}+) or tap + / −. Minimum {LOVE_AGE_RANGE_MIN_SPAN}-year span.
        </Text>
      )}
    </View>
  );
}

function AgeInputStepper({
  label,
  text,
  suffix,
  placeholder,
  focused,
  disabled,
  canDown,
  canUp,
  onChangeText,
  onFocus,
  onBlur,
  onStep,
}: {
  label: string;
  text: string;
  suffix: string;
  placeholder: string;
  focused: boolean;
  disabled?: boolean;
  canDown: boolean;
  canUp: boolean;
  onChangeText: (text: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onStep: (step: number) => void;
}) {
  const colors = useColors();
  const button = (step: number, enabled: boolean) => (
    <Pressable
      onPress={() => {
        Keyboard.dismiss();
        onStep(step);
      }}
      disabled={!enabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.stepBtn,
        { borderColor: colors.border, backgroundColor: colors.secondary, opacity: !enabled ? 0.35 : pressed ? 0.7 : 1 },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${step < 0 ? "Lower" : "Raise"} ${label.toLowerCase()} age`}
    >
      <Ionicons name={step < 0 ? "remove" : "add"} size={18} color={colors.foreground} />
    </Pressable>
  );

  return (
    <View style={styles.stepRow}>
      <Text style={[styles.stepLabel, { color: colors.mutedForeground }]}>{label}</Text>
      {button(-1, canDown)}
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: colors.input,
            borderColor: focused ? colors.primary : colors.border,
          },
        ]}
      >
        <TextInput
          value={text}
          onChangeText={onChangeText}
          onFocus={onFocus}
          onBlur={onBlur}
          editable={!disabled}
          keyboardType="number-pad"
          returnKeyType="done"
          maxLength={2}
          selectTextOnFocus
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          accessibilityLabel={`${label} age`}
          style={[styles.ageInput, { color: colors.foreground }]}
        />
        {suffix ? <Text style={[styles.inputSuffix, { color: colors.mutedForeground }]}>{suffix}</Text> : null}
      </View>
      {button(1, canUp)}
    </View>
  );
}

/**
 * Home's age filter: a bottom sheet over the grid. Changes apply on "Show
 * people", so the grid isn't searched again on every tap.
 */
export function AgeRangeSheet({
  visible,
  value,
  saved,
  onApply,
  onClose,
}: {
  visible: boolean;
  value: LoveAgeRange | undefined;
  /** The range saved on the member's profile, offered as a shortcut. */
  saved: LoveAgeRange | undefined;
  onApply: (next: LoveAgeRange | undefined) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const [draft, setDraft] = useState(value);
  const [draftState, setDraftState] = useState<ParsedInput>({ ok: true, range: value });
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setDraft(value);
      setDraftState({ ok: true, range: value });
      setSubmitError(null);
    }
  }, [visible, value]);

  const showSavedShortcut = !isAnyAgeRange(saved) && !sameAgeRange(draft, saved);

  const handleApply = () => {
    Keyboard.dismiss();
    if (!draftState.ok) {
      setSubmitError(draftState.error);
      return;
    }
    setSubmitError(null);
    onApply(draftState.range);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: colors.background, borderColor: colors.border, paddingBottom: insets.bottom + 16 }]}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>Age range</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close age filter">
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>
          <AgeRangePicker
            value={draft}
            onChange={(next) => {
              setDraft(next);
              setSubmitError(null);
            }}
            onDraftStateChange={(state) => {
              setDraftState(state);
              if (state.ok) setSubmitError(null);
            }}
          />
          {submitError && !draftState.ok ? (
            <Text style={[styles.submitError, { color: colors.destructive }]}>{submitError}</Text>
          ) : null}
          {showSavedShortcut ? (
            <Pressable
              onPress={() => {
                setDraft(saved);
                setSubmitError(null);
              }}
              hitSlop={6}
              accessibilityRole="button"
              style={styles.savedLink}
            >
              <Text style={[styles.reset, { color: colors.primary }]}>Use my preference ({formatAgeRange(saved)})</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={handleApply}
            style={({ pressed }) => [
              styles.apply,
              {
                backgroundColor: colors.primary,
                opacity: !draftState.ok ? 0.55 : pressed ? 0.85 : 1,
              },
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.applyText}>
              {draftState.ok ? `Show people (${formatAgeRange(draftState.range)})` : "Enter a valid age range"}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  card: { borderRadius: 16, borderWidth: 1, padding: 14, gap: 12 },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summary: { fontSize: 17, fontFamily: "Inter_700Bold" },
  reset: { fontSize: 13, fontFamily: "Inter_700Bold" },
  presetsRow: { gap: 7, paddingVertical: 2 },
  presetChip: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 99,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  presetText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepLabel: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  stepBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  inputWrap: {
    width: 72,
    height: 42,
    borderRadius: 12,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  ageInput: {
    minWidth: 32,
    textAlign: "center",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    paddingVertical: 0,
  },
  inputSuffix: { fontSize: 15, fontFamily: "Inter_700Bold", marginLeft: 1 },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorIcon: { marginTop: 1 },
  errorCopy: { flex: 1, gap: 4 },
  errorText: { fontSize: 12, lineHeight: 16, fontFamily: "Inter_500Medium" },
  suggestBtn: { alignSelf: "flex-start" },
  suggestText: { fontSize: 12.5, fontFamily: "Inter_700Bold" },
  submitError: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  note: { fontSize: 12, lineHeight: 17, fontFamily: "Inter_400Regular" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 10, gap: 12 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 2 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sheetTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  savedLink: { alignSelf: "flex-start" },
  apply: { minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 4 },
  applyText: { color: "#FFFFFF", fontSize: 15.5, fontFamily: "Inter_600SemiBold" },
});
