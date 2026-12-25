import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import * as Haptics from "@/utils/haptics";
import React, { useMemo, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { ageOn, formatDateOfBirth, isAdult, MIN_LOVE_AGE } from "@/utils/findLoveProfile";

const VIVID_ROSE = "#FF1F6B";
const MIN_YEAR = 1920;

const pad = (n: number) => String(n).padStart(2, "0");

function isoToLocalDate(iso: string, fallback: Date): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return fallback;
  const [, y, m, d] = match.map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function dateToIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getBounds() {
  const today = new Date();
  const minDate = new Date(MIN_YEAR, 0, 1, 0, 0, 0, 0);
  const maxDate = new Date(
    today.getFullYear() - MIN_LOVE_AGE,
    today.getMonth(),
    today.getDate(),
    23,
    59,
    59,
    999,
  );
  const defaultDate = new Date(today.getFullYear() - 25, 0, 15, 12, 0, 0, 0);
  return { minDate, maxDate, defaultDate };
}

function tickHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync().catch(() => {});
  }
}

/**
 * Native Date of Birth picker matching Eventis (`EventScheduleFields`):
 * - Android: native DateTimePickerAndroid dialog
 * - iOS: native inline DateTimePicker inside a bottom sheet
 * - Web: native HTML date input inside a bottom sheet
 */
export function DateOfBirthPicker({
  value,
  onChange,
  error,
}: {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  error?: string;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const rose = colors.primary ?? VIVID_ROSE;
  const [sheetOpen, setSheetOpen] = useState(false);

  const { minDate, maxDate, defaultDate } = useMemo(() => getBounds(), []);
  const [iosDraft, setIosDraft] = useState<Date>(() =>
    isoToLocalDate(value, defaultDate),
  );
  const [webDraft, setWebDraft] = useState<string>(() =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dateToIso(defaultDate),
  );

  const openPicker = () => {
    tickHaptic();
    const initial = isoToLocalDate(value, defaultDate);

    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: initial,
        mode: "date",
        minimumDate: minDate,
        maximumDate: maxDate,
        onChange: (event: DateTimePickerEvent, selected?: Date) => {
          if (event.type === "set" && selected) {
            tickHaptic();
            onChange(dateToIso(selected));
          }
        },
      });
      return;
    }

    if (Platform.OS === "web") {
      setWebDraft(dateToIso(initial));
    } else {
      setIosDraft(initial);
    }
    setSheetOpen(true);
  };

  const draftIso = Platform.OS === "web" ? webDraft : dateToIso(iosDraft);
  const draftAge = ageOn(draftIso);
  const isDraftAdult = isAdult(draftIso);

  const displayLabel = useMemo(() => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    return formatDateOfBirth(value);
  }, [value]);

  const currentAge = useMemo(() => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    return ageOn(value);
  }, [value]);

  const confirmSheet = () => {
    if (!isDraftAdult) return;
    if (Platform.OS !== "web") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    onChange(draftIso);
    setSheetOpen(false);
  };

  return (
    <View style={styles.container}>
      <Pressable
        onPress={openPicker}
        style={({ pressed }) => [
          styles.triggerBtn,
          {
            backgroundColor: "rgba(255, 255, 255, 0.045)",
            borderColor: error
              ? "#FF5D6C"
              : value
                ? "rgba(255, 31, 107, 0.45)"
                : "rgba(255, 255, 255, 0.11)",
            opacity: pressed ? 0.86 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Date of birth: ${displayLabel || "Select date of birth"}`}
      >
        <View style={styles.iconCircle}>
          <Ionicons
            name="calendar-outline"
            size={18}
            color={value ? rose : "rgba(255, 255, 255, 0.65)"}
          />
        </View>

        <View style={styles.triggerCopy}>
          <Text style={[styles.triggerLabel, { color: colors.mutedForeground }]}>
            DATE OF BIRTH
          </Text>
          <Text
            style={[
              styles.triggerValue,
              { color: displayLabel ? "#FFFFFF" : "rgba(255, 255, 255, 0.46)" },
            ]}
          >
            {displayLabel || "Choose date"}
          </Text>
        </View>

        {currentAge !== null && isAdult(value) ? (
          <View style={styles.agePill}>
            <Ionicons name="shield-checkmark" size={12} color="#22C55E" />
            <Text style={styles.agePillText}>{currentAge} years</Text>
          </View>
        ) : (
          <Ionicons name="chevron-down" size={17} color="rgba(255, 255, 255, 0.48)" />
        )}
      </Pressable>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {/* iOS native calendar picker & Web native date input (Android uses DateTimePickerAndroid directly) */}
      {Platform.OS !== "android" && sheetOpen ? (
        <Modal
          visible
          transparent
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setSheetOpen(false)}
        >
          <View style={styles.backdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setSheetOpen(false)}
              accessibilityLabel="Close picker"
            />

            <View
              style={[
                styles.sheet,
                { paddingBottom: Math.max(insets.bottom, 16) + 8 },
              ]}
            >
              <View style={styles.sheetHandle} />

              <View style={styles.sheetHeader}>
                <View style={styles.sheetTitleBlock}>
                  <Text style={styles.sheetTitle}>Date of birth</Text>
                  <Text style={styles.sheetSubtitle}>
                    Must be {MIN_LOVE_AGE} or older
                  </Text>
                </View>
                <Pressable
                  onPress={() => setSheetOpen(false)}
                  style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.72 : 1 }]}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close picker"
                >
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </Pressable>
              </View>

              {draftAge !== null ? (
                <View
                  style={[
                    styles.previewBadge,
                    {
                      backgroundColor: isDraftAdult
                        ? "rgba(34, 197, 94, 0.11)"
                        : "rgba(255, 93, 108, 0.12)",
                      borderColor: isDraftAdult
                        ? "rgba(34, 197, 94, 0.28)"
                        : "rgba(255, 93, 108, 0.30)",
                    },
                  ]}
                >
                  <Ionicons
                    name={isDraftAdult ? "shield-checkmark" : "alert-circle"}
                    size={16}
                    color={isDraftAdult ? "#22C55E" : "#FF5D6C"}
                  />
                  <Text
                    style={[
                      styles.previewText,
                      { color: isDraftAdult ? "#D9FBE6" : "#FF9BA5" },
                    ]}
                    numberOfLines={1}
                  >
                    {formatDateOfBirth(draftIso)} · {draftAge} years
                  </Text>
                </View>
              ) : null}

              {Platform.OS === "ios" ? (
                <View style={styles.iosPickerWrap}>
                  <DateTimePicker
                    value={iosDraft}
                    mode="date"
                    display="inline"
                    minimumDate={minDate}
                    maximumDate={maxDate}
                    accentColor={rose}
                    themeVariant="dark"
                    onChange={(_event, selected) => {
                      if (selected) {
                        tickHaptic();
                        setIosDraft(selected);
                      }
                    }}
                  />
                </View>
              ) : (
                <View style={styles.webInputWrap}>
                  {React.createElement("input", {
                    type: "date",
                    value: webDraft,
                    min: dateToIso(minDate),
                    max: dateToIso(maxDate),
                    onChange: (e: { target: { value: string } }) =>
                      setWebDraft(e.target.value),
                    style: {
                      width: "100%",
                      height: 48,
                      borderRadius: 14,
                      border: "1px solid rgba(255, 255, 255, 0.14)",
                      backgroundColor: "rgba(255, 255, 255, 0.06)",
                      color: "#FFFFFF",
                      padding: "0 14px",
                      fontSize: 16,
                      boxSizing: "border-box",
                    },
                  })}
                </View>
              )}

              <Pressable
                onPress={confirmSheet}
                disabled={!isDraftAdult}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  isDraftAdult
                    ? { backgroundColor: rose }
                    : styles.confirmBtnDisabled,
                  { opacity: pressed ? 0.86 : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Confirm date of birth"
              >
                <Text
                  style={[
                    styles.confirmBtnText,
                    !isDraftAdult && { color: "rgba(255, 255, 255, 0.4)" },
                  ]}
                >
                  {isDraftAdult ? "Done" : `Must be ${MIN_LOVE_AGE} or older`}
                </Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 5,
  },
  triggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 60,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 31, 107, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  triggerCopy: {
    flex: 1,
    gap: 2,
  },
  triggerLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
  },
  triggerValue: {
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  agePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(34, 197, 94, 0.14)",
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  agePillText: {
    color: "#22C55E",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  errorText: {
    color: "#FF5D6C",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 2,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(7, 7, 11, 0.72)",
    justifyContent: "flex-end",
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
    gap: 14,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.20)",
    alignSelf: "center",
    marginBottom: 2,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitleBlock: {
    gap: 2,
  },
  sheetTitle: {
    color: "#FFFFFF",
    fontSize: 19,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
  },
  sheetSubtitle: {
    color: "rgba(255, 255, 255, 0.50)",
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
  previewBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  previewText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  iosPickerWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  webInputWrap: {
    paddingVertical: 6,
  },
  confirmBtn: {
    height: 52,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  confirmBtnDisabled: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  confirmBtnText: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
});
