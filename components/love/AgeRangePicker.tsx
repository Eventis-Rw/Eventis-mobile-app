import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { BlurredSheetModal, BlurredSheetSurface } from "@/components/BlurredSheet";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import {
  ANY_LOVE_AGE_RANGE,
  formatAgeBound,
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

const SCALE_TICKS = [18, 30, 45, 60, 70] as const;
const THUMB_SIZE = 26;
const TOTAL_SPAN = LOVE_AGE_RANGE_MAX - LOVE_AGE_RANGE_MIN;

type ParsedInput =
  | { ok: true; range: LoveAgeRange | undefined }
  | { ok: false; error: string; suggested?: LoveAgeRange };

function clampAge(n: number, low: number, high: number): number {
  return Math.min(Math.max(n, low), high);
}

function tickHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync().catch(() => {});
  }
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
 * Interactive dual-thumb visual range bar for picking 18–70+ with a minimum 5-year span.
 */
function DualAgeSlider({
  min,
  max,
  disabled,
  onChange,
}: {
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (next: LoveAgeRange) => void;
}) {
  const colors = useColors();
  const [trackWidth, setTrackWidth] = useState(0);
  const [dragging, setDragging] = useState<"min" | "max" | null>(null);

  const rangeRef = useRef({ min, max });
  rangeRef.current = { min, max };
  const trackWidthRef = useRef(trackWidth);
  trackWidthRef.current = trackWidth;
  const startValRef = useRef(min);
  const lastEmittedRef = useRef({ min, max });

  const emitIfChanged = useCallback(
    (nextMin: number, nextMax: number) => {
      if (
        nextMin === lastEmittedRef.current.min &&
        nextMax === lastEmittedRef.current.max
      ) {
        return;
      }
      lastEmittedRef.current = { min: nextMin, max: nextMax };
      tickHaptic();
      onChange({ min: nextMin, max: nextMax });
    },
    [onChange],
  );

  const minPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: () => !disabled,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          Keyboard.dismiss();
          startValRef.current = rangeRef.current.min;
          lastEmittedRef.current = { ...rangeRef.current };
          setDragging("min");
        },
        onPanResponderMove: (_, gesture) => {
          const usable = Math.max(1, trackWidthRef.current - THUMB_SIZE);
          const deltaYears = Math.round((gesture.dx / usable) * TOTAL_SPAN);
          const nextMin = clampAge(
            startValRef.current + deltaYears,
            LOVE_AGE_RANGE_MIN,
            rangeRef.current.max - LOVE_AGE_RANGE_MIN_SPAN,
          );
          emitIfChanged(nextMin, rangeRef.current.max);
        },
        onPanResponderRelease: () => setDragging(null),
        onPanResponderTerminate: () => setDragging(null),
      }),
    [disabled, emitIfChanged],
  );

  const maxPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: () => !disabled,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          Keyboard.dismiss();
          startValRef.current = rangeRef.current.max;
          lastEmittedRef.current = { ...rangeRef.current };
          setDragging("max");
        },
        onPanResponderMove: (_, gesture) => {
          const usable = Math.max(1, trackWidthRef.current - THUMB_SIZE);
          const deltaYears = Math.round((gesture.dx / usable) * TOTAL_SPAN);
          const nextMax = clampAge(
            startValRef.current + deltaYears,
            rangeRef.current.min + LOVE_AGE_RANGE_MIN_SPAN,
            LOVE_AGE_RANGE_MAX,
          );
          emitIfChanged(rangeRef.current.min, nextMax);
        },
        onPanResponderRelease: () => setDragging(null),
        onPanResponderTerminate: () => setDragging(null),
      }),
    [disabled, emitIfChanged],
  );

  const usableWidth = Math.max(0, trackWidth - THUMB_SIZE);
  const minFraction = (min - LOVE_AGE_RANGE_MIN) / TOTAL_SPAN;
  const maxFraction = (max - LOVE_AGE_RANGE_MIN) / TOTAL_SPAN;
  const minLeft = minFraction * usableWidth;
  const maxLeft = maxFraction * usableWidth;

  return (
    <View style={styles.sliderWrap}>
      <View
        style={styles.sliderTrackHost}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (w > 0 && Math.abs(w - trackWidth) > 1) setTrackWidth(w);
        }}
      >
        <View style={[styles.sliderTrackBg, { backgroundColor: colors.secondary }]} />
        {trackWidth > 0 ? (
          <>
            <View
              style={[
                styles.sliderTrackFill,
                {
                  left: minLeft + THUMB_SIZE / 2,
                  width: Math.max(0, maxLeft - minLeft),
                  backgroundColor: colors.primary,
                },
              ]}
            />
            <View
              {...minPan.panHandlers}
              accessibilityRole="adjustable"
              accessibilityLabel={`Minimum age ${min}`}
              style={[
                styles.sliderThumb,
                {
                  left: minLeft,
                  backgroundColor: "#FFFFFF",
                  borderColor: colors.primary,
                  transform: [{ scale: dragging === "min" ? 1.16 : 1 }],
                },
              ]}
            >
              <View style={[styles.sliderThumbCore, { backgroundColor: colors.primary }]} />
            </View>
            <View
              {...maxPan.panHandlers}
              accessibilityRole="adjustable"
              accessibilityLabel={`Maximum age ${formatAgeBound(max)}`}
              style={[
                styles.sliderThumb,
                {
                  left: maxLeft,
                  backgroundColor: "#FFFFFF",
                  borderColor: colors.primary,
                  transform: [{ scale: dragging === "max" ? 1.16 : 1 }],
                },
              ]}
            >
              <View style={[styles.sliderThumbCore, { backgroundColor: colors.primary }]} />
            </View>
          </>
        ) : null}
      </View>

      <View style={styles.scaleRow}>
        {SCALE_TICKS.map((tick) => (
          <Text key={tick} style={[styles.scaleTick, { color: colors.mutedForeground }]}>
            {tick >= LOVE_AGE_RANGE_MAX ? `${tick}+` : String(tick)}
          </Text>
        ))}
      </View>
    </View>
  );
}

/**
 * Tactile dual-thumb slider + quick presets + compact Min / Max stepper cards.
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

  // Sync text inputs when external value changes (e.g. slider, stepper, preset, reset),
  // without clobbering the field currently being typed into.
  useEffect(() => {
    if (!minFocused) setMinText(String(range.min));
    if (!maxFocused) setMaxText(String(range.max));
  }, [range.min, range.max, minFocused, maxFocused]);

  const parsed = useMemo(() => parseAgeInputs(minText, maxText), [minText, maxText]);

  useEffect(() => {
    onDraftStateChange?.(parsed);
  }, [parsed, onDraftStateChange]);

  const applyRange = useCallback(
    (next: LoveAgeRange | undefined) => {
      const normalized = isAnyAgeRange(next) ? undefined : next;
      const effective = normalized ?? ANY_LOVE_AGE_RANGE;
      setMinText(String(effective.min));
      setMaxText(String(effective.max));
      setTouched(false);
      onChange(normalized);
    },
    [onChange],
  );

  const updateStep = (end: "min" | "max", step: number) => {
    const base = parsed.ok ? (parsed.range ?? ANY_LOVE_AGE_RANGE) : range;
    const next = stepAgeRange(base, end, step);
    tickHaptic();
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

  const showInlineError = !parsed.ok && (touched || (minText.length === 2 && maxText.length === 2));
  const isCustom = !isAnyAgeRange(value) || minText !== String(LOVE_AGE_RANGE_MIN) || maxText !== String(LOVE_AGE_RANGE_MAX);
  const displayRange = parsed.ok ? parsed.range : value;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, opacity: disabled ? 0.6 : 1 }]}>
      {/* Hero age range readout */}
      <View style={styles.heroRow}>
        <View style={styles.heroLeft}>
          <View style={[styles.heroIconWrap, { backgroundColor: `${colors.primary}1A` }]}>
            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
          </View>
          <View>
            <Text style={[styles.heroValue, { color: colors.foreground }]}>
              {parsed.ok
                ? isAnyAgeRange(displayRange)
                  ? "Any age"
                  : `${formatAgeRange(displayRange)} yrs`
                : "Adjust range"}
            </Text>
            <Text style={[styles.heroSub, { color: colors.mutedForeground }]}>
              {isAnyAgeRange(displayRange)
                ? `Everyone ${LOVE_AGE_RANGE_MIN} to ${LOVE_AGE_RANGE_MAX}+`
                : `Min ${LOVE_AGE_RANGE_MIN_SPAN}-year span`}
            </Text>
          </View>
        </View>
        {isCustom ? (
          <Pressable
            onPress={() => {
              tickHaptic();
              applyRange(undefined);
            }}
            disabled={disabled}
            hitSlop={8}
            accessibilityRole="button"
            style={[styles.resetPill, { backgroundColor: `${colors.primary}16` }]}
          >
            <Text style={[styles.reset, { color: colors.primary }]}>Any age</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Interactive Dual-Thumb Slider */}
      <DualAgeSlider
        min={range.min}
        max={range.max}
        disabled={disabled}
        onChange={(next) => applyRange(next)}
      />

      {/* Quick 1-tap age presets */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetsRow}>
        {AGE_PRESETS.map((preset) => {
          const active = parsed.ok && sameAgeRange(parsed.range, preset.range);
          return (
            <Pressable
              key={preset.label}
              onPress={() => {
                Keyboard.dismiss();
                tickHaptic();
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

      {/* Side-by-side Min / Max precision stepper cards */}
      <View style={styles.stepperGrid}>
        <AgeInputCard
          label="Min age"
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

        <AgeInputCard
          label="Max age"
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
      </View>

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
      ) : null}
    </View>
  );
}

function AgeInputCard({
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
        {
          borderColor: colors.border,
          backgroundColor: colors.card,
          opacity: !enabled ? 0.32 : pressed ? 0.7 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${step < 0 ? "Lower" : "Raise"} ${label.toLowerCase()}`}
    >
      <Ionicons name={step < 0 ? "remove" : "add"} size={16} color={colors.foreground} />
    </Pressable>
  );

  return (
    <View
      style={[
        styles.inputCard,
        {
          backgroundColor: colors.secondary,
          borderColor: focused ? colors.primary : colors.border,
        },
      ]}
    >
      <Text style={[styles.stepLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <View style={styles.stepControls}>
        {button(-1, canDown)}
        <View style={styles.inputValWrap}>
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
            accessibilityLabel={label}
            style={[styles.ageInput, { color: colors.foreground }]}
          />
          {suffix ? <Text style={[styles.inputSuffix, { color: colors.mutedForeground }]}>{suffix}</Text> : null}
        </View>
        {button(1, canUp)}
      </View>
    </View>
  );
}

/**
 * Home's age filter: a sleek bottom sheet over the grid. Changes apply on "Show
 * people", so the grid isn't searched again on every drag/tap.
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
    <BlurredSheetModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <BlurredSheetSurface style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={styles.sheetHeader}>
            <View>
              <Text style={[styles.sheetTitle, { color: colors.foreground }]}>Age range</Text>
              <Text style={[styles.sheetSubtitle, { color: colors.mutedForeground }]}>
                Drag the slider, pick a preset, or type exact ages
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close age filter"
              style={[styles.closeBtn, { backgroundColor: colors.secondary }]}
            >
              <Ionicons name="close" size={18} color={colors.foreground} />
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
                tickHaptic();
                setDraft(saved);
                setSubmitError(null);
              }}
              hitSlop={6}
              accessibilityRole="button"
              style={styles.savedLink}
            >
              <Ionicons name="options-outline" size={14} color={colors.primary} />
              <Text style={[styles.reset, { color: colors.primary }]}>Use my saved preference ({formatAgeRange(saved)})</Text>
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
              {draftState.ok ? `Show people · ${formatAgeRange(draftState.range)}` : "Enter a valid age range"}
            </Text>
          </Pressable>
        </BlurredSheetSurface>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 14 },
  heroRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  heroLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  heroIconWrap: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  heroValue: { fontSize: 20, fontFamily: "Inter_700Bold", letterSpacing: -0.4 },
  heroSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  resetPill: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99 },
  reset: { fontSize: 12.5, fontFamily: "Inter_700Bold" },
  sliderWrap: { gap: 4, paddingTop: 4 },
  sliderTrackHost: {
    height: 36,
    justifyContent: "center",
    position: "relative",
  },
  sliderTrackBg: {
    height: 6,
    borderRadius: 3,
    width: "100%",
  },
  sliderTrackFill: {
    position: "absolute",
    height: 6,
    borderRadius: 3,
  },
  sliderThumb: {
    position: "absolute",
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
    elevation: 4,
  },
  sliderThumbCore: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  scaleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  scaleTick: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  presetsRow: { gap: 7, paddingVertical: 2 },
  presetChip: {
    height: 32,
    paddingHorizontal: 13,
    borderRadius: 99,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  presetText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  stepperGrid: { flexDirection: "row", gap: 10 },
  inputCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    alignItems: "center",
  },
  stepLabel: { fontSize: 11.5, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.5 },
  stepControls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 6 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  inputValWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  ageInput: {
    minWidth: 28,
    textAlign: "center",
    fontSize: 18,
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
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 10, gap: 14 },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 2 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sheetTitle: { fontSize: 20, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  sheetSubtitle: { fontSize: 12.5, fontFamily: "Inter_400Regular", marginTop: 2 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  savedLink: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  apply: { minHeight: 52, borderRadius: 999, alignItems: "center", justifyContent: "center", marginTop: 2 },
  applyText: { color: "#FFFFFF", fontSize: 15.5, fontFamily: "Inter_700Bold" },
});
