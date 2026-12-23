import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { isAdult, MIN_LOVE_AGE } from "@/utils/findLoveProfile";

const VIVID_ROSE = "#FF1F6B";
const ITEM_HEIGHT = 44;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS;
const WHEEL_PAD = ITEM_HEIGHT * 2;

const MONTHS = [
  { label: "Jan", full: "January", value: 1 },
  { label: "Feb", full: "February", value: 2 },
  { label: "Mar", full: "March", value: 3 },
  { label: "Apr", full: "April", value: 4 },
  { label: "May", full: "May", value: 5 },
  { label: "Jun", full: "June", value: 6 },
  { label: "Jul", full: "July", value: 7 },
  { label: "Aug", full: "August", value: 8 },
  { label: "Sep", full: "September", value: 9 },
  { label: "Oct", full: "October", value: 10 },
  { label: "Nov", full: "November", value: 11 },
  { label: "Dec", full: "December", value: 12 },
];

const pad = (n: number) => String(n).padStart(2, "0");

const currentYear = new Date().getFullYear();
const MAX_ADULT_YEAR = currentYear - MIN_LOVE_AGE;
const MIN_YEAR = 1940;

const YEARS = Array.from(
  { length: MAX_ADULT_YEAR - MIN_YEAR + 1 },
  (_, i) => MAX_ADULT_YEAR - i
);

const DECADES = [
  { label: "2000s", year: Math.min(2002, MAX_ADULT_YEAR) },
  { label: "1990s", year: 1995 },
  { label: "1980s", year: 1985 },
  { label: "1970s", year: 1975 },
  { label: "Earlier", year: 1965 },
];

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function calculateAge(year: number, month: number, day: number): number {
  const today = new Date();
  let age = today.getFullYear() - year;
  const m = today.getMonth() + 1 - month;
  if (m < 0 || (m === 0 && today.getDate() < day)) {
    age--;
  }
  return age;
}

function tickHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync().catch(() => {});
  }
}

/**
 * Tactile 3-column snapping wheel Date of Birth picker in a frosted Midnight Obsidian
 * bottom sheet — feels native across iOS, Android & Web without extra native modules.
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
  const [modalVisible, setModalVisible] = useState(false);

  const parsed = useMemo(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split("-").map(Number);
      return { year: y, month: m, day: d };
    }
    return { year: Math.min(2000, MAX_ADULT_YEAR), month: 1, day: 15 };
  }, [value]);

  const [draftYear, setDraftYear] = useState(parsed.year);
  const [draftMonth, setDraftMonth] = useState(parsed.month);
  const [draftDay, setDraftDay] = useState(parsed.day);

  const daysCount = getDaysInMonth(draftYear, draftMonth);
  const clampedDay = Math.min(draftDay, daysCount);
  const days = useMemo(() => Array.from({ length: daysCount }, (_, i) => i + 1), [daysCount]);

  const draftDateStr = `${draftYear}-${pad(draftMonth)}-${pad(clampedDay)}`;
  const draftAge = calculateAge(draftYear, draftMonth, clampedDay);
  const isDraftAdult = isAdult(draftDateStr);

  const monthWheelRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const dayWheelRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const yearWheelRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const scrollWheelToIndex = useCallback(
    (ref: React.RefObject<ComponentRef<typeof ScrollView> | null>, index: number, animated: boolean) => {
      ref.current?.scrollTo({ y: Math.max(0, index) * ITEM_HEIGHT, animated });
    },
    []
  );

  const openPicker = () => {
    tickHaptic();
    setDraftYear(parsed.year);
    setDraftMonth(parsed.month);
    setDraftDay(parsed.day);
    setModalVisible(true);
  };

  // Position all 3 wheels smoothly to the current draft date when sheet opens
  useEffect(() => {
    if (!modalVisible) return;
    const timer = setTimeout(() => {
      const monthIdx = Math.max(0, draftMonth - 1);
      const dayIdx = Math.max(0, Math.min(draftDay, getDaysInMonth(draftYear, draftMonth)) - 1);
      const yearIdx = Math.max(0, YEARS.indexOf(draftYear));
      scrollWheelToIndex(monthWheelRef, monthIdx, false);
      scrollWheelToIndex(dayWheelRef, dayIdx, false);
      scrollWheelToIndex(yearWheelRef, yearIdx, false);
    }, 45);
    return () => clearTimeout(timer);
    // Only snap all wheels on open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalVisible]);

  // Keep day wheel aligned when switching to a shorter month (e.g., Mar 31 -> Feb 28)
  useEffect(() => {
    if (!modalVisible) return;
    if (draftDay > daysCount) {
      setDraftDay(daysCount);
      scrollWheelToIndex(dayWheelRef, daysCount - 1, true);
    }
  }, [daysCount, draftDay, modalVisible, scrollWheelToIndex]);

  const handleSelectDecade = (year: number) => {
    tickHaptic();
    setDraftYear(year);
    const yearIdx = YEARS.indexOf(year);
    if (yearIdx >= 0) {
      scrollWheelToIndex(yearWheelRef, yearIdx, true);
    }
  };

  const confirmDate = () => {
    if (!isDraftAdult) return;
    if (Platform.OS !== "web") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    onChange(draftDateStr);
    setModalVisible(false);
  };

  const displayLabel = useMemo(() => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [y, m, d] = value.split("-").map(Number);
    const monthObj = MONTHS[m - 1];
    return `${d} ${monthObj?.full ?? m} ${y}`;
  }, [value]);

  const currentAge = useMemo(() => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [y, m, d] = value.split("-").map(Number);
    return calculateAge(y, m, d);
  }, [value]);

  return (
    <View style={styles.container}>
      {/* Sleek Glass Trigger Button */}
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
            name="calendar-clear-outline"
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

      {/* Sleek Snapping Wheel Bottom Sheet */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setModalVisible(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setModalVisible(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.sheetHandle} />

            {/* Sheet Header */}
            <View style={styles.sheetHeader}>
              <View style={styles.sheetTitleBlock}>
                <Text style={styles.sheetTitle}>Date of birth</Text>
                <Text style={styles.sheetSubtitle}>
                  Must be {MIN_LOVE_AGE} or older
                </Text>
              </View>
              <Pressable
                onPress={() => setModalVisible(false)}
                style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.72 : 1 }]}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close picker"
              >
                <Ionicons name="close" size={18} color="#FFFFFF" />
              </Pressable>
            </View>

            {/* Live Selected Date + 18+ Status Pill */}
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
                {clampedDay} {MONTHS[draftMonth - 1]?.full} {draftYear} · {draftAge} years
              </Text>
            </View>

            {/* Fast Decade Jump Chips */}
            <View style={styles.decadesRow}>
              {DECADES.map((d) => {
                const isActive =
                  (d.label === "2000s" && draftYear >= 2000) ||
                  (d.label === "1990s" && draftYear >= 1990 && draftYear < 2000) ||
                  (d.label === "1980s" && draftYear >= 1980 && draftYear < 1990) ||
                  (d.label === "1970s" && draftYear >= 1970 && draftYear < 1980) ||
                  (d.label === "Earlier" && draftYear < 1970);
                return (
                  <Pressable
                    key={d.label}
                    onPress={() => handleSelectDecade(d.year)}
                    style={({ pressed }) => [
                      styles.decadeChip,
                      isActive && {
                        backgroundColor: "rgba(255, 31, 107, 0.16)",
                        borderColor: "rgba(255, 31, 107, 0.48)",
                      },
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.decadeText,
                        isActive && { color: "#FFFFFF", fontFamily: "Inter_700Bold" },
                      ]}
                    >
                      {d.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Column Headers */}
            <View style={styles.wheelLabelsRow}>
              <Text style={[styles.wheelLabel, { flex: 1.25 }]}>MONTH</Text>
              <Text style={[styles.wheelLabel, { flex: 0.85 }]}>DAY</Text>
              <Text style={[styles.wheelLabel, { flex: 1.05 }]}>YEAR</Text>
            </View>

            {/* 3-Column Snapping Wheel Drum with Center Highlight Band & Edge Depth Fade */}
            <View style={styles.wheelStage}>
              {/* Center Frosted Rose Selection Band */}
              <View pointerEvents="none" style={styles.centerHighlightBand} />

              <View style={styles.wheelsRow}>
                {/* Month Wheel */}
                <WheelColumn
                  scrollRef={monthWheelRef}
                  flex={1.25}
                  items={MONTHS.map((m) => ({ key: String(m.value), label: m.full, value: m.value }))}
                  selectedValue={draftMonth}
                  onSelect={(val) => {
                    if (val !== draftMonth) {
                      tickHaptic();
                      setDraftMonth(val);
                    }
                  }}
                />

                {/* Day Wheel */}
                <WheelColumn
                  scrollRef={dayWheelRef}
                  flex={0.85}
                  items={days.map((d) => ({ key: String(d), label: String(d), value: d }))}
                  selectedValue={clampedDay}
                  onSelect={(val) => {
                    if (val !== draftDay) {
                      tickHaptic();
                      setDraftDay(val);
                    }
                  }}
                />

                {/* Year Wheel */}
                <WheelColumn
                  scrollRef={yearWheelRef}
                  flex={1.05}
                  items={YEARS.map((y) => ({ key: String(y), label: String(y), value: y }))}
                  selectedValue={draftYear}
                  onSelect={(val) => {
                    if (val !== draftYear) {
                      tickHaptic();
                      setDraftYear(val);
                    }
                  }}
                />
              </View>

              {/* Top & Bottom Depth Fade Masks */}
              <LinearGradient
                pointerEvents="none"
                colors={["#12131B", "rgba(18, 19, 27, 0.84)", "rgba(18, 19, 27, 0)"]}
                locations={[0, 0.45, 1]}
                style={styles.wheelFadeTop}
              />
              <LinearGradient
                pointerEvents="none"
                colors={["rgba(18, 19, 27, 0)", "rgba(18, 19, 27, 0.84)", "#12131B"]}
                locations={[0, 0.55, 1]}
                style={styles.wheelFadeBottom}
              />
            </View>

            {/* Vivid Rose Confirm CTA */}
            <Pressable
              onPress={confirmDate}
              disabled={!isDraftAdult}
              style={({ pressed }) => [
                styles.confirmBtn,
                isDraftAdult
                  ? {
                      backgroundColor: rose,
                      shadowColor: rose,
                      shadowOpacity: 0.4,
                      shadowRadius: 14,
                      shadowOffset: { width: 0, height: 5 },
                      elevation: 6,
                    }
                  : styles.confirmBtnDisabled,
                {
                  opacity: pressed ? 0.86 : 1,
                  transform: [{ scale: pressed && isDraftAdult ? 0.985 : 1 }],
                },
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
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function WheelColumn({
  scrollRef,
  flex,
  items,
  selectedValue,
  onSelect,
}: {
  scrollRef: React.RefObject<ComponentRef<typeof ScrollView> | null>;
  flex: number;
  items: { key: string; label: string; value: number }[];
  selectedValue: number;
  onSelect: (value: number) => void;
}) {
  const handleSnap = (offsetY: number) => {
    const idx = Math.round(offsetY / ITEM_HEIGHT);
    const bounded = Math.max(0, Math.min(items.length - 1, idx));
    const item = items[bounded];
    if (item) onSelect(item.value);
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex }}
      showsVerticalScrollIndicator={false}
      snapToInterval={ITEM_HEIGHT}
      decelerationRate="fast"
      bounces={false}
      nestedScrollEnabled
      contentContainerStyle={{ paddingVertical: WHEEL_PAD }}
      onMomentumScrollEnd={(e) => handleSnap(e.nativeEvent.contentOffset.y)}
      onScrollEndDrag={(e) => {
        // Handle slow drags without momentum cleanly on iOS/Android
        if (Math.abs(e.nativeEvent.velocity?.y ?? 0) < 0.05) {
          handleSnap(e.nativeEvent.contentOffset.y);
        }
      }}
    >
      {items.map((item, idx) => {
        const selected = item.value === selectedValue;
        return (
          <Pressable
            key={item.key}
            onPress={() => {
              onSelect(item.value);
              scrollRef.current?.scrollTo({ y: idx * ITEM_HEIGHT, animated: true });
            }}
            style={styles.wheelItem}
          >
            <Text
              style={[
                styles.wheelItemText,
                selected && styles.wheelItemTextSelected,
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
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
  decadesRow: {
    flexDirection: "row",
    gap: 6,
  },
  decadeChip: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
  decadeText: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  wheelLabelsRow: {
    flexDirection: "row",
    paddingHorizontal: 4,
    marginBottom: -8,
  },
  wheelLabel: {
    color: "rgba(255, 255, 255, 0.36)",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.1,
    textAlign: "center",
  },
  wheelStage: {
    height: WHEEL_HEIGHT,
    position: "relative",
    overflow: "hidden",
    justifyContent: "center",
  },
  centerHighlightBand: {
    position: "absolute",
    top: WHEEL_PAD,
    left: 0,
    right: 0,
    height: ITEM_HEIGHT,
    borderRadius: 14,
    backgroundColor: "rgba(255, 31, 107, 0.13)",
    borderWidth: 1,
    borderColor: "rgba(255, 31, 107, 0.34)",
  },
  wheelsRow: {
    flex: 1,
    flexDirection: "row",
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  wheelItemText: {
    color: "rgba(255, 255, 255, 0.44)",
    fontSize: 15.5,
    fontFamily: "Inter_500Medium",
  },
  wheelItemTextSelected: {
    color: "#FFFFFF",
    fontSize: 17.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.2,
  },
  wheelFadeTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: ITEM_HEIGHT * 1.85,
  },
  wheelFadeBottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: ITEM_HEIGHT * 1.85,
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
