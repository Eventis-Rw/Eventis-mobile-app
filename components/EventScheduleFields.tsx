import { Ionicons } from "@expo/vector-icons";
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import * as Haptics from "@/utils/haptics";
import React, { useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { localToday } from "@/utils/dates";

const pad = (n: number) => String(n).padStart(2, "0");

type PickerMode = "date" | "time" | "endDate" | "endTime" | null;

function isoToLocalDate(iso: string, fallback = new Date()): Date {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return fallback;
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

function dateToIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeToDate(hhmm: string, defaultHour: number): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const dt = new Date();
  dt.setHours(
    Number.isFinite(h) ? h : defaultHour,
    Number.isFinite(m) ? m : 0,
    0,
    0,
  );
  return dt;
}

function dateToTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDisplayDate(value: string) {
  if (!value) return "";
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value.split("-").reverse().join("/");
  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatShortDate(value: string) {
  if (!value) return "";
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function tickHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync();
  }
}

export function EventScheduleFields({
  date,
  time,
  endDate = "",
  endTime = "",
  onDate,
  onTime,
  onEndDate,
  onEndTime,
}: {
  date: string;
  time: string;
  endDate?: string;
  endTime?: string;
  onDate: (value: string) => void;
  onTime: (value: string) => void;
  onEndDate?: (value: string) => void;
  onEndTime?: (value: string) => void;
}) {
  const p = useOrganiserPalette();
  const insets = useAppSafeAreaInsets();
  const [mode, setMode] = useState<PickerMode>(null);
  const [iosDraft, setIosDraft] = useState<Date>(() => new Date());
  const [webDraft, setWebDraft] = useState<string>("");

  const today = localToday();
  const showEndRow = Boolean(onEndTime || onEndDate);
  const isOvernight = Boolean(time && endTime && !endDate && endTime < time);
  const isMultiDay = Boolean(date && endDate && endDate > date);

  const buildInitialDate = (target: Exclude<PickerMode, null>): Date => {
    if (target === "date") {
      return isoToLocalDate(date || today);
    }
    if (target === "endDate") {
      return isoToLocalDate(endDate || date || today);
    }
    if (target === "time") {
      return timeToDate(time, 19);
    }
    if (endTime) return timeToDate(endTime, 22);
    if (time) {
      const [h, m] = time.split(":").map(Number);
      const nextH = Number.isFinite(h) ? (h + 3) % 24 : 22;
      return timeToDate(`${pad(nextH)}:${pad(Number.isFinite(m) ? m : 0)}`, 22);
    }
    return timeToDate("", 22);
  };

  const getMinDateFor = (target: Exclude<PickerMode, null>): Date => {
    const minIso = target === "endDate" && date && date > today ? date : today;
    const dt = isoToLocalDate(minIso);
    dt.setHours(0, 0, 0, 0);
    return dt;
  };

  const commitValue = (target: Exclude<PickerMode, null>, picked: Date) => {
    if (target === "date") {
      onDate(dateToIso(picked));
    } else if (target === "endDate") {
      const iso = dateToIso(picked);
      onEndDate?.(iso === date ? "" : iso);
    } else if (target === "time") {
      onTime(dateToTime(picked));
    } else {
      onEndTime?.(dateToTime(picked));
    }
  };

  const open = (target: Exclude<PickerMode, null>) => {
    tickHaptic();
    const initial = buildInitialDate(target);

    if (Platform.OS === "android") {
      const isDate = target === "date" || target === "endDate";
      DateTimePickerAndroid.open({
        value: initial,
        mode: isDate ? "date" : "time",
        is24Hour: true,
        ...(isDate ? { minimumDate: getMinDateFor(target) } : {}),
        onChange: (event: DateTimePickerEvent, selected?: Date) => {
          if (event.type === "set" && selected) {
            tickHaptic();
            commitValue(target, selected);
          }
        },
      });
      return;
    }

    if (Platform.OS === "web") {
      setWebDraft(
        target === "date" || target === "endDate"
          ? dateToIso(initial)
          : dateToTime(initial),
      );
    } else {
      setIosDraft(initial);
    }
    setMode(target);
  };

  const renderField = ({
    type,
    label,
    displayValue,
    placeholder,
    required,
    onClear,
  }: {
    type: Exclude<PickerMode, null>;
    label: string;
    displayValue: string;
    placeholder: string;
    required?: boolean;
    onClear?: () => void;
  }) => {
    const isDate = type === "date" || type === "endDate";
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: p.text }]}>
          {label}
          {required ? <Text style={{ color: p.blue }}> *</Text> : null}
        </Text>
        <Pressable
          onPress={() => open(type)}
          accessibilityRole={Platform.OS === "web" ? undefined : "button"}
          accessibilityLabel={`${label}: ${displayValue || placeholder}`}
          style={({ pressed }) => [
            styles.input,
            {
              backgroundColor: p.surfaceRaised,
              borderColor: p.line,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Ionicons
            name={isDate ? "calendar-outline" : "time-outline"}
            size={17}
            color={displayValue ? p.blue : p.placeholder}
          />
          <Text
            numberOfLines={1}
            style={[styles.value, { color: displayValue ? p.text : p.placeholder }]}
          >
            {displayValue || placeholder}
          </Text>
          {displayValue && onClear ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onClear();
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Clear ${label.toLowerCase()}`}
              style={styles.clearBtn}
            >
              <Ionicons name="close-circle" size={16} color={p.muted} />
            </Pressable>
          ) : (
            <Ionicons name="chevron-down" size={14} color={p.placeholder} />
          )}
        </Pressable>
      </View>
    );
  };

  const isDateMode = mode === "date" || mode === "endDate";
  const modalTitle =
    mode === "date"
      ? "Date"
      : mode === "endDate"
        ? "End date"
        : mode === "time"
          ? "Start time"
          : "End time";

  const scheduleSummary = isMultiDay
    ? endTime
      ? `Ends ${formatShortDate(endDate)} at ${endTime}`
      : `Ends ${formatShortDate(endDate)}`
    : isOvernight
      ? `Ends ${endTime} next day`
      : null;

  return (
    <View style={styles.stack}>
      <View style={styles.row}>
        {renderField({
          type: "date",
          label: "Date",
          displayValue: formatDisplayDate(date),
          placeholder: "Pick date",
          required: true,
        })}
        {renderField({
          type: "time",
          label: "Start time",
          displayValue: time,
          placeholder: "Pick time",
          required: true,
        })}
      </View>

      {showEndRow ? (
        <View style={styles.row}>
          {onEndTime
            ? renderField({
                type: "endTime",
                label: "End time",
                displayValue: endTime,
                placeholder: "Optional",
                onClear: () => onEndTime(""),
              })
            : null}
          {onEndDate
            ? renderField({
                type: "endDate",
                label: "End date",
                displayValue: endDate && endDate !== date ? formatDisplayDate(endDate) : "",
                placeholder: isOvernight ? "Next day" : "Same day",
                onClear: () => onEndDate(""),
              })
            : null}
        </View>
      ) : null}

      {scheduleSummary ? (
        <View style={styles.summaryRow}>
          <Ionicons name="time-outline" size={13} color={p.blue} />
          <Text style={[styles.summaryText, { color: p.muted }]}>{scheduleSummary}</Text>
        </View>
      ) : null}

      {/* iOS native picker sheet & Web native input sheet (Android uses DateTimePickerAndroid directly) */}
      {Platform.OS !== "android" && mode !== null ? (
        <Modal
          visible
          transparent
          animationType="slide"
          onRequestClose={() => setMode(null)}
        >
          <View style={styles.backdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setMode(null)}
              accessibilityLabel="Close picker"
            />

            <View
              style={[
                styles.sheet,
                {
                  backgroundColor: p.surface,
                  borderColor: p.line,
                  paddingBottom: Math.max(insets.bottom, 16) + 8,
                },
              ]}
            >
              <View
                style={[
                  styles.grabber,
                  {
                    backgroundColor: p.dark
                      ? "rgba(255,255,255,0.22)"
                      : "rgba(15,23,42,0.16)",
                  },
                ]}
              />

              <View style={styles.headerRow}>
                <Text style={[styles.title, { color: p.text }]}>{modalTitle}</Text>
                <Pressable
                  onPress={() => setMode(null)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={[styles.circleBtn, { backgroundColor: p.surfaceRaised }]}
                >
                  <Ionicons name="close" size={18} color={p.text} />
                </Pressable>
              </View>

              {Platform.OS === "ios" ? (
                <View style={styles.iosPickerWrap}>
                  <DateTimePicker
                    value={iosDraft}
                    mode={isDateMode ? "date" : "time"}
                    display={isDateMode ? "inline" : "spinner"}
                    minimumDate={isDateMode ? getMinDateFor(mode) : undefined}
                    accentColor={p.blue}
                    themeVariant={p.dark ? "dark" : "light"}
                    onChange={(_event, selected) => {
                      if (selected) setIosDraft(selected);
                    }}
                  />
                </View>
              ) : (
                <View style={styles.webInputWrap}>
                  {React.createElement("input", {
                    type: isDateMode ? "date" : "time",
                    value: webDraft,
                    min: isDateMode
                      ? mode === "endDate" && date && date > today
                        ? date
                        : today
                      : undefined,
                    onChange: (e: { target: { value: string } }) =>
                      setWebDraft(e.target.value),
                    style: {
                      width: "100%",
                      height: 48,
                      borderRadius: 14,
                      border: `1px solid ${p.line}`,
                      backgroundColor: p.surfaceRaised,
                      color: p.text,
                      padding: "0 14px",
                      fontSize: 16,
                      boxSizing: "border-box",
                    },
                  })}
                </View>
              )}

              <Pressable
                onPress={() => {
                  tickHaptic();
                  if (Platform.OS === "web") {
                    if (mode === "date" && webDraft) onDate(webDraft);
                    else if (mode === "endDate") onEndDate?.(webDraft === date ? "" : webDraft);
                    else if (mode === "time" && webDraft) onTime(webDraft);
                    else if (mode === "endTime" && webDraft) onEndTime?.(webDraft);
                  } else {
                    commitValue(mode, iosDraft);
                  }
                  setMode(null);
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.done,
                  {
                    backgroundColor: p.blue,
                    opacity: pressed ? 0.86 : 1,
                  },
                ]}
              >
                <Text style={[styles.doneText, { color: p.onBlue }]}>Done</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  row: {
    flexDirection: "row",
    gap: 10,
  },
  field: {
    flex: 1,
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    height: 46,
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
  },
  value: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  clearBtn: {
    alignItems: "center",
    justifyContent: "center",
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: -4,
    paddingHorizontal: 2,
  },
  summaryText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.58)",
  },
  sheet: {
    width: "100%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 14,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: 2,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  iosPickerWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  webInputWrap: {
    paddingVertical: 6,
  },
  done: {
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  doneText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
});
