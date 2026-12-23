import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { useChatColors } from "@/hooks/useChatColors";
import {
  addDaysIsoDate,
  formatEventCountdown,
  parseIsoDate,
  todayIsoDate,
} from "@/utils/chatLists";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const GRID_WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function formatReadableDate(iso: string): string {
  const dt = parseIsoDate(iso);
  if (!dt) return "Select date";
  const dow = SHORT_WEEKDAYS[dt.getUTCDay()];
  const mon = SHORT_MONTHS[dt.getUTCMonth()];
  const day = dt.getUTCDate();
  const year = dt.getUTCFullYear();
  return `${dow}, ${mon} ${day}, ${year}`;
}

export interface ChatDatePickerProps {
  value: string;
  onChange: (isoDate: string) => void;
  showCountdown?: boolean;
  showQuickChips?: boolean;
  compact?: boolean;
}

/**
 * Pure React Native inline calendar date picker (zero nested <Modal> issues on iOS,
 * works identically across Android, iOS & Web, no manual YYYY-MM-DD typing required).
 */
export function ChatDatePicker({
  value,
  onChange,
  showCountdown = false,
  showQuickChips = false,
  compact = false,
}: ChatDatePickerProps) {
  const colors = useChatColors();
  const [open, setOpen] = useState(false);

  const todayIso = todayIsoDate();
  const parsedValue = parseIsoDate(value) ?? parseIsoDate(todayIso) ?? new Date();

  const [viewYear, setViewYear] = useState(parsedValue.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(parsedValue.getUTCMonth());

  useEffect(() => {
    const dt = parseIsoDate(value);
    if (!dt) return;
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  }, [value]);

  const countdown = useMemo(
    () => (showCountdown ? formatEventCountdown(value) : null),
    [showCountdown, value],
  );

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0),
    ).getUTCDate();

    const cells: Array<{ key: string; day: number | null; iso?: string }> = [];
    for (let i = 0; i < firstDow; i += 1) {
      cells.push({ key: `pad-start-${i}`, day: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = toIsoDate(viewYear, viewMonth, day);
      cells.push({ key: iso, day, iso });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ key: `pad-end-${cells.length}`, day: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  };

  const selectDate = (iso: string) => {
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
    onChange(iso);
    setOpen(false);
  };

  const selectedIso = value.trim().slice(0, 10);

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => {
          if (Platform.OS !== "web") {
            void Haptics.selectionAsync().catch(() => {});
          }
          setOpen((v) => !v);
        }}
        accessibilityRole="button"
        accessibilityLabel={`Select date: ${formatReadableDate(value)}`}
        style={({ pressed }) => [
          compact ? styles.compactTrigger : styles.trigger,
          {
            backgroundColor: compact ? colors.card : colors.background,
            borderColor: open ? colors.primary : colors.border,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <View
          style={[
            styles.calIconBadge,
            { backgroundColor: `${colors.primary}16` },
          ]}
        >
          <Ionicons name="calendar-outline" size={16} color={colors.primary} />
        </View>
        <Text
          style={[
            compact ? styles.compactDateText : styles.dateText,
            { color: colors.foreground },
          ]}
          numberOfLines={1}
        >
          {formatReadableDate(value)}
        </Text>
        {countdown ? (
          <View
            style={[
              styles.countdownPill,
              {
                backgroundColor: countdown.isPast
                  ? colors.isDark
                    ? "rgba(248, 113, 113, 0.18)"
                    : "rgba(220, 38, 38, 0.12)"
                  : colors.isDark
                    ? "rgba(45, 212, 191, 0.16)"
                    : "rgba(13, 148, 136, 0.14)",
              },
            ]}
          >
            <Text
              style={[
                styles.countdownPillText,
                {
                  color: countdown.isPast
                    ? colors.isDark
                      ? "#FCA5A5"
                      : "#DC2626"
                    : colors.isDark
                      ? "#2DD4BF"
                      : "#0D9488",
                },
              ]}
            >
              {countdown.countdownLabel}
            </Text>
          </View>
        ) : null}
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.mutedForeground}
        />
      </Pressable>

      {open ? (
        <View
          style={[
            styles.calendarCard,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
            },
          ]}
        >
          {/* Quick Date Chips */}
          {showQuickChips ? (
            <View style={styles.quickRow}>
              {(
                [
                  { label: "Today", days: 0 },
                  { label: "Tomorrow", days: 1 },
                  { label: "+3 days", days: 3 },
                  { label: "+7 days", days: 7 },
                ] as const
              ).map((chip) => {
                const iso = addDaysIsoDate(chip.days);
                const active = selectedIso === iso;
                return (
                  <Pressable
                    key={chip.label}
                    onPress={() => selectDate(iso)}
                    style={[
                      styles.quickChip,
                      {
                        backgroundColor: active
                          ? `${colors.primary}18`
                          : colors.secondary,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.quickChipText,
                        { color: active ? colors.primary : colors.foreground },
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* Month Navigation Header */}
          <View style={styles.monthHeader}>
            <Pressable
              onPress={() => shiftMonth(-1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={[styles.navBtn, { backgroundColor: colors.secondary }]}
            >
              <Ionicons
                name="chevron-back"
                size={16}
                color={colors.foreground}
              />
            </Pressable>
            <Text style={[styles.monthTitle, { color: colors.foreground }]}>
              {MONTH_NAMES[viewMonth]} {viewYear}
            </Text>
            <Pressable
              onPress={() => shiftMonth(1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              style={[styles.navBtn, { backgroundColor: colors.secondary }]}
            >
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.foreground}
              />
            </Pressable>
          </View>

          {/* Weekday Row */}
          <View style={styles.weekRow}>
            {GRID_WEEKDAYS.map((wd) => (
              <Text
                key={wd}
                style={[styles.weekLabel, { color: colors.mutedForeground }]}
              >
                {wd}
              </Text>
            ))}
          </View>

          {/* Day Grid */}
          <View style={styles.daysGrid}>
            {calendarCells.map((cell) => {
              if (!cell.day || !cell.iso) {
                return <View key={cell.key} style={styles.dayCell} />;
              }
              const isSelected = cell.iso === selectedIso;
              const isToday = cell.iso === todayIso;
              return (
                <Pressable
                  key={cell.key}
                  onPress={() => selectDate(cell.iso!)}
                  accessibilityRole="button"
                  accessibilityLabel={formatReadableDate(cell.iso)}
                  accessibilityState={{ selected: isSelected }}
                  style={styles.dayCell}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      isSelected && { backgroundColor: colors.primary },
                      !isSelected &&
                        isToday && {
                          borderWidth: 1.5,
                          borderColor: colors.primary,
                        },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        {
                          color: isSelected
                            ? colors.primaryForeground
                            : isToday
                              ? colors.primary
                              : colors.foreground,
                          fontFamily:
                            isSelected || isToday
                              ? "Inter_700Bold"
                              : "Inter_500Medium",
                        },
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  trigger: {
    height: 46,
    borderRadius: 13,
    borderWidth: 1.25,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  compactTrigger: {
    height: 41,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  calIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  dateText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  compactDateText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  countdownPill: {
    paddingHorizontal: 8,
    height: 23,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  countdownPillText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  calendarCard: {
    borderRadius: 15,
    borderWidth: 1,
    padding: 11,
    gap: 8,
  },
  quickRow: {
    flexDirection: "row",
    gap: 6,
  },
  quickChip: {
    flex: 1,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  quickChipText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 2,
  },
  navBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  weekRow: {
    flexDirection: "row",
  },
  weekLabel: {
    flex: 1,
    textAlign: "center",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  daysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCell: {
    width: "14.2857%",
    height: 35,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCircle: {
    width: 31,
    height: 31,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  dayText: {
    fontSize: 12.5,
  },
});
