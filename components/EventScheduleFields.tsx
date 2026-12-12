import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import { localToday } from "@/utils/dates";

const pad = (n: number) => String(n).padStart(2, "0");

type PickerMode = "date" | "time" | "endDate" | "endTime" | null;

function formatDisplayDate(value: string) {
  if (!value) return "";
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value.split("-").reverse().join("/");
  return parsed.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function formatShortDate(value: string) {
  if (!value) return "";
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, { day: "numeric", month: "short" });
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
  const [mode, setMode] = useState<PickerMode>(null);
  const [month, setMonth] = useState(() => new Date());
  const [draftDate, setDraftDate] = useState("");
  const [hour, setHour] = useState(19);
  const [minute, setMinute] = useState(0);
  const today = localToday();
  const minDate = mode === "endDate" && date && date > today ? date : today;
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const days = new Date(year, monthIndex + 1, 0).getDate();

  const isDateMode = mode === "date" || mode === "endDate";
  const showEndRow = Boolean(onEndTime || onEndDate);
  const isOvernight = Boolean(time && endTime && !endDate && endTime < time);
  const isMultiDay = Boolean(date && endDate && endDate > date);

  const open = (next: Exclude<PickerMode, null>) => {
    if (next === "date" || next === "endDate") {
      const seed =
        next === "endDate"
          ? endDate || date || today
          : date || today;
      setDraftDate(seed);
      const [y, m, d] = seed.split("-").map(Number);
      if (y && m && d) setMonth(new Date(y, m - 1, d));
    } else if (next === "time") {
      const [h, min] = (time || "19:00").split(":").map(Number);
      setHour(Number.isFinite(h) ? h : 19);
      setMinute(Number.isFinite(min) ? min : 0);
    } else {
      if (endTime) {
        const [h, min] = endTime.split(":").map(Number);
        setHour(Number.isFinite(h) ? h : 22);
        setMinute(Number.isFinite(min) ? min : 0);
      } else if (time) {
        const [h, min] = time.split(":").map(Number);
        setHour(Number.isFinite(h) ? (h + 3) % 24 : 22);
        setMinute(Number.isFinite(min) ? min : 0);
      } else {
        setHour(22);
        setMinute(0);
      }
    }
    setMode(next);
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
          accessibilityRole="button"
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
            color={displayValue || required ? p.blue : p.muted}
          />
          <Text
            numberOfLines={1}
            style={[styles.value, { color: displayValue ? p.text : p.muted }]}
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
            <Ionicons name="chevron-down" size={14} color={p.muted} />
          )}
        </Pressable>
      </View>
    );
  };

  const modalTitle =
    mode === "date"
      ? "Choose start date"
      : mode === "endDate"
        ? "Choose end date"
        : mode === "time"
          ? "Choose start time"
          : "Choose end time";

  const confirmLabel =
    mode === "date"
      ? "Confirm date"
      : mode === "endDate"
        ? "Confirm end date"
        : mode === "time"
          ? "Confirm start time"
          : "Confirm end time";

  const scheduleSummary = isMultiDay
    ? endTime
      ? `Multi-day · ends ${formatShortDate(endDate)} at ${endTime}`
      : `Multi-day · runs through ${formatShortDate(endDate)}`
    : isOvernight
      ? `Overnight · ends at ${endTime} the next day`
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

      <Modal
        visible={mode !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMode(null)}
      >
        <Pressable style={styles.backdrop} onPress={() => setMode(null)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[styles.sheet, { backgroundColor: p.surface, borderColor: p.line }]}
          >
            <View style={styles.heading}>
              <Text style={[styles.title, { color: p.text }]}>{modalTitle}</Text>
              <Pressable
                onPress={() => setMode(null)}
                accessibilityRole="button"
                accessibilityLabel="Close picker"
                style={[styles.circleBtn, { backgroundColor: p.surfaceRaised }]}
              >
                <Ionicons name="close" size={18} color={p.text} />
              </Pressable>
            </View>

            {isDateMode ? (
              <>
                <View style={styles.heading}>
                  <Pressable
                    onPress={() => setMonth(new Date(year, monthIndex - 1, 1))}
                    accessibilityRole="button"
                    accessibilityLabel="Previous month"
                    style={[styles.circleBtn, { backgroundColor: p.surfaceRaised }]}
                  >
                    <Ionicons name="chevron-back" size={18} color={p.text} />
                  </Pressable>
                  <Text style={[styles.monthLabel, { color: p.text }]}>
                    {month.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
                  </Text>
                  <Pressable
                    onPress={() => setMonth(new Date(year, monthIndex + 1, 1))}
                    accessibilityRole="button"
                    accessibilityLabel="Next month"
                    style={[styles.circleBtn, { backgroundColor: p.surfaceRaised }]}
                  >
                    <Ionicons name="chevron-forward" size={18} color={p.text} />
                  </Pressable>
                </View>

                <View style={styles.calendar}>
                  {["M", "T", "W", "T", "F", "S", "S"].map((day, i) => (
                    <View key={`weekday-${i}`} style={styles.day}>
                      <Text style={[styles.weekdayText, { color: p.muted }]}>{day}</Text>
                    </View>
                  ))}
                  {Array.from({ length: offset + days }, (_, i) => {
                    const day = i - offset + 1;
                    if (day < 1) return <View key={i} style={styles.day} />;
                    const value = `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
                    const disabled = value < minDate;
                    const selected = draftDate === value;
                    return (
                      <Pressable
                        key={i}
                        disabled={disabled}
                        onPress={() => setDraftDate(value)}
                        accessibilityRole="button"
                        accessibilityLabel={value}
                        accessibilityState={{ disabled, selected }}
                        style={[
                          styles.day,
                          {
                            borderRadius: 999,
                            backgroundColor: selected ? p.blue : "transparent",
                            opacity: disabled ? 0.25 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.dayText,
                            {
                              color: selected ? p.onBlue : p.text,
                              fontFamily: selected ? "Inter_700Bold" : "Inter_500Medium",
                            },
                          ]}
                        >
                          {day}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.timePreview, { color: p.blue }]}>
                  {pad(hour)}:{pad(minute)}
                </Text>
                <View style={styles.timeColumns}>
                  {[
                    { label: "Hour", count: 24, value: hour, set: setHour },
                    { label: "Minute", count: 60, value: minute, set: setMinute },
                  ].map((column) => (
                    <View key={column.label} style={styles.timeColumn}>
                      <Text style={[styles.colLabel, { color: p.muted }]}>{column.label}</Text>
                      <ScrollView
                        style={styles.timeScroll}
                        showsVerticalScrollIndicator={false}
                        contentOffset={{ x: 0, y: Math.max(0, column.value * 44 - 88) }}
                      >
                        {Array.from({ length: column.count }, (_, value) => {
                          const selected = value === column.value;
                          return (
                            <Pressable
                              key={value}
                              onPress={() => column.set(value)}
                              accessibilityRole="button"
                              accessibilityLabel={`${column.label} ${pad(value)}`}
                              accessibilityState={{ selected }}
                              style={[
                                styles.timeOption,
                                { backgroundColor: selected ? p.blueSoft : "transparent" },
                              ]}
                            >
                              <Text
                                style={{
                                  color: selected ? p.accent : p.text,
                                  fontSize: 18,
                                  fontFamily: selected ? "Inter_700Bold" : "Inter_400Regular",
                                }}
                              >
                                {pad(value)}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>
                  ))}
                </View>
              </>
            )}

            <Pressable
              onPress={() => {
                if (mode === "date") onDate(draftDate);
                else if (mode === "endDate") onEndDate?.(draftDate === date ? "" : draftDate);
                else if (mode === "time") onTime(`${pad(hour)}:${pad(minute)}`);
                else if (mode === "endTime") onEndTime?.(`${pad(hour)}:${pad(minute)}`);
                setMode(null);
              }}
              disabled={isDateMode && draftDate < minDate}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.done,
                {
                  backgroundColor: p.blue,
                  opacity: isDateMode && draftDate < minDate ? 0.4 : pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.doneText, { color: p.onBlue }]}>{confirmLabel}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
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
    padding: 20,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.68)",
  },
  sheet: {
    width: "100%",
    maxWidth: 400,
    padding: 18,
    borderRadius: 24,
    borderWidth: 1,
    gap: 14,
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  monthLabel: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  calendar: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  weekdayText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  day: {
    width: "14.2857%",
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  dayText: {
    fontSize: 14,
  },
  timePreview: {
    fontSize: 34,
    textAlign: "center",
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  timeColumns: {
    flexDirection: "row",
    gap: 14,
  },
  timeColumn: {
    flex: 1,
    gap: 6,
  },
  colLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  timeScroll: {
    height: 200,
  },
  timeOption: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
  },
  done: {
    height: 46,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  doneText: {
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
});
