import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  FlatList,
  Modal,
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

import { useTheme } from "@/context/ThemeContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { formatAgeRange, isAnyAgeRange } from "@/utils/findLoveAgeRange";
import { activeFilterCount, type DiscoveryFilters as Filters } from "@/utils/findLoveDiscovery";
import { countryName } from "@/utils/findLoveProfile";

export interface FilterOption {
  value: string;
  label: string;
  subtitle?: string;
}

function selectionHaptic() {
  if (Platform.OS !== "web") {
    void Haptics.selectionAsync().catch(() => {});
  }
}

const SHORT_GOAL_CHIP: Record<string, string> = {
  "Long-term relationship": "Long-term",
  Marriage: "Marriage",
  "Something casual": "Casual",
  "New friends": "Friends",
  "Still figuring it out": "Open",
};

interface ChipDef {
  key: string;
  label: string;
  selected: boolean;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  iconSize?: number;
  trailingIcon?: React.ComponentProps<typeof Ionicons>["name"];
  onPress: () => void;
  onClearOne?: () => void;
}

/**
 * Polished, ordered discovery filters for the FindLove Home grid:
 * - Active filters float to the front with a 1-tap × clear icon.
 * - Clean leading "Clear (N)" pill whenever filters are active so users never have to scroll to reset.
 * - Ordered browsing order: All -> Online -> Recent -> Age -> Goal -> Country -> Area -> Interests -> Verified.
 */
export function DiscoveryFilters({
  filters,
  onChange,
  onOpenAgeRange,
  onOpenGoal,
  onOpenCountry,
  onOpenArea,
  onOpenInterest,
  privateUnlocked = true,
  hasActiveFilters,
  onClear,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  /** Opens the age-range sheet. */
  onOpenAgeRange: () => void;
  /** Opens the relationship-goal sheet. */
  onOpenGoal?: () => void;
  /** Opens the country sheet. */
  onOpenCountry?: () => void;
  /** Opens the area/city sheet. */
  onOpenArea?: () => void;
  /** Opens the interest sheet. */
  onOpenInterest?: () => void;
  /** Private members unlock Age, Goal, Area, and Interests filters; Public members see a lock badge. */
  privateUnlocked?: boolean;
  hasActiveFilters?: boolean;
  onClear?: () => void;
}) {
  const router = useRouter();
  const ageSet = !isAnyAgeRange(filters.ageRange);
  const countryLabel = filters.country
    ? countryName(filters.country) ?? filters.country
    : "Country";
  const goalLabel = filters.relationshipGoal
    ? SHORT_GOAL_CHIP[filters.relationshipGoal] ?? filters.relationshipGoal
    : "Goal";
  const activeCount = activeFilterCount(filters);

  const items: ChipDef[] = [
    {
      key: "online",
      label: "Online",
      icon: "ellipse",
      iconSize: 8,
      selected: filters.presence === "online",
      onPress: () =>
        onChange({
          ...filters,
          presence: filters.presence === "online" ? "any" : "online",
        }),
    },
    {
      key: "recent",
      label: "Recent",
      icon: "time-outline",
      iconSize: 13,
      selected: filters.presence === "recent",
      onPress: () =>
        onChange({
          ...filters,
          presence: filters.presence === "recent" ? "any" : "recent",
        }),
    },
    {
      key: "age",
      label: ageSet ? formatAgeRange(filters.ageRange) : "Age",
      icon: "calendar-outline",
      iconSize: 13,
      selected: ageSet,
      trailingIcon: !privateUnlocked ? "lock-closed" : ageSet ? undefined : "chevron-down",
      onPress: onOpenAgeRange,
      onClearOne: ageSet ? () => onChange({ ...filters, ageRange: undefined }) : undefined,
    },
    ...(onOpenGoal
      ? [
          {
            key: "goal",
            label: goalLabel,
            icon: "heart-outline" as const,
            iconSize: 13,
            selected: Boolean(filters.relationshipGoal),
            trailingIcon: !privateUnlocked
              ? ("lock-closed" as const)
              : filters.relationshipGoal
                ? undefined
                : ("chevron-down" as const),
            onPress: onOpenGoal,
            onClearOne: filters.relationshipGoal
              ? () => onChange({ ...filters, relationshipGoal: undefined })
              : undefined,
          },
        ]
      : []),
    ...(onOpenCountry
      ? [
          {
            key: "country",
            label: countryLabel,
            icon: "globe-outline" as const,
            iconSize: 13,
            selected: Boolean(filters.country),
            trailingIcon: filters.country ? undefined : ("chevron-down" as const),
            onPress: onOpenCountry,
            onClearOne: filters.country
              ? () => onChange({ ...filters, country: undefined, neighborhood: undefined })
              : undefined,
          },
        ]
      : []),
    ...(onOpenArea
      ? [
          {
            key: "area",
            label: filters.neighborhood || "Area",
            icon: "location-outline" as const,
            iconSize: 13,
            selected: Boolean(filters.neighborhood),
            trailingIcon: !privateUnlocked
              ? ("lock-closed" as const)
              : filters.neighborhood
                ? undefined
                : ("chevron-down" as const),
            onPress: onOpenArea,
            onClearOne: filters.neighborhood
              ? () => onChange({ ...filters, neighborhood: undefined })
              : undefined,
          },
        ]
      : []),
    ...(onOpenInterest
      ? [
          {
            key: "interest",
            label: filters.interest || "Interests",
            icon: "pricetag-outline" as const,
            iconSize: 13,
            selected: Boolean(filters.interest),
            trailingIcon: !privateUnlocked
              ? ("lock-closed" as const)
              : filters.interest
                ? undefined
                : ("chevron-down" as const),
            onPress: onOpenInterest,
            onClearOne: filters.interest
              ? () => onChange({ ...filters, interest: undefined })
              : undefined,
          },
        ]
      : []),
    {
      key: "verified",
      label: "Verified",
      icon: "checkmark-circle-outline",
      iconSize: 14,
      selected: Boolean(filters.verifiedOnly),
      onPress: () =>
        onChange({
          ...filters,
          verifiedOnly: !filters.verifiedOnly,
        }),
    },
  ];

  // Float selected filters to the front (keeping their relative order) so active filters stay visible without scrolling.
  const orderedItems = [
    ...items.filter((item) => item.selected),
    ...items.filter((item) => !item.selected),
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {/* 1. Leading Ask Evie pill (replaces "All", since all profiles show by default) */}
      <Pressable
        onPress={() => {
          selectionHaptic();
          router.push("/assistant?platform=FINDLOVE" as any);
        }}
        accessibilityRole="button"
        accessibilityLabel="Ask Evie, the FindLove assistant"
        style={({ pressed }) => [
          styles.evieChipWrap,
          {
            opacity: pressed ? 0.85 : 1,
            transform: [{ scale: pressed ? 0.94 : 1 }],
          },
        ]}
      >
        <LinearGradient
          colors={["#FF5C97", "#FF1F6B", "#D40F55"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.evieChip}
        >
          <Ionicons name="chatbubble-ellipses" size={13} color="#FFFFFF" />
          <Text style={styles.evieChipText}>Ask Evie</Text>
        </LinearGradient>
      </Pressable>

      {/* Clear pill only when filters are active */}
      {hasActiveFilters && onClear ? (
        <Chip
          label={activeCount > 1 ? `Clear (${activeCount})` : "Clear"}
          icon="close-circle"
          iconSize={14}
          selected={false}
          subtle
          onPress={() => {
            selectionHaptic();
            onClear();
          }}
        />
      ) : null}

      {/* 2. Ordered filter chips (active filters first) */}
      {orderedItems.map((item) => (
        <Chip
          key={item.key}
          label={item.label}
          icon={item.icon}
          iconSize={item.iconSize}
          trailingIcon={item.trailingIcon}
          selected={item.selected}
          onPress={() => {
            selectionHaptic();
            item.onPress();
          }}
          onClearOne={
            item.onClearOne
              ? () => {
                  selectionHaptic();
                  item.onClearOne?.();
                }
              : undefined
          }
        />
      ))}
    </ScrollView>
  );
}

function Chip({
  label,
  selected,
  subtle,
  onPress,
  onClearOne,
  icon,
  iconSize = 9,
  trailingIcon,
}: {
  label: string;
  selected: boolean;
  subtle?: boolean;
  onPress: () => void;
  onClearOne?: () => void;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  iconSize?: number;
  trailingIcon?: React.ComponentProps<typeof Ionicons>["name"];
}) {
  const colors = useColors();
  const floatingChipBg = "rgba(18, 19, 26, 0.84)";
  const iconColor = selected
    ? "#FFFFFF"
    : icon === "ellipse"
      ? colors.success
      : subtle
        ? colors.primary
        : colors.mutedForeground;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={Platform.OS === "web" ? undefined : "button"}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected
            ? colors.primary
            : subtle
              ? "rgba(255, 31, 107, 0.16)"
              : floatingChipBg,
          borderColor: selected
            ? colors.primary
            : subtle
              ? "rgba(255, 31, 107, 0.36)"
              : "rgba(255, 255, 255, 0.11)",
          transform: [{ scale: pressed ? 0.95 : 1 }],
        },
      ]}
    >
      {icon ? <Ionicons name={icon} size={iconSize} color={iconColor} /> : null}
      <Text
        numberOfLines={1}
        style={[
          styles.chipText,
          { color: selected ? "#FFFFFF" : subtle ? colors.primary : colors.foreground },
        ]}
      >
        {label}
      </Text>
      {onClearOne ? (
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onClearOne();
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Clear ${label} filter`}
          style={styles.chipClearHit}
        >
          <Ionicons name="close" size={13} color="#FFFFFF" />
        </Pressable>
      ) : trailingIcon ? (
        <Ionicons
          name={trailingIcon}
          size={13}
          color={selected ? "#FFFFFF" : colors.mutedForeground}
        />
      ) : null}
    </Pressable>
  );
}

/** Searchable bottom sheet picker for Goal / Country / Area / Interest filters on FindLove Home. */
export function FilterChoiceSheet({
  visible,
  title,
  anyLabel,
  placeholder,
  options,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  anyLabel: string;
  placeholder: string;
  options: FilterOption[];
  selected: string | undefined;
  onSelect: (value: string | undefined) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle ? opt.subtitle.toLowerCase().includes(q) : false),
    );
  }, [options, search]);

  const pick = (value: string | undefined) => {
    selectionHaptic();
    setSearch("");
    onSelect(value);
    onClose();
  };

  return (
    <BlurredSheetModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        setSearch("");
        onClose();
      }}
    >
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            setSearch("");
            onClose();
          }}
          accessibilityLabel="Close"
        />
        <BlurredSheetSurface
          style={[
            styles.sheet,
            { paddingBottom: insets.bottom + 16 },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{title}</Text>
            <View style={styles.sheetHeaderRight}>
              {selected ? (
                <Pressable
                  onPress={() => pick(undefined)}
                  hitSlop={8}
                  accessibilityRole="button"
                  style={[styles.sheetClearPill, { backgroundColor: `${colors.primary}16` }]}
                >
                  <Text style={[styles.sheetClearText, { color: colors.primary }]}>Clear</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  setSearch("");
                  onClose();
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Close ${title}`}
                style={[styles.sheetCloseBtn, { backgroundColor: colors.secondary }]}
              >
                <Ionicons name="close" size={18} color={colors.foreground} />
              </Pressable>
            </View>
          </View>

          {options.length > 6 ? (
            <View style={[styles.searchBox, { backgroundColor: colors.input, borderColor: colors.border }]}>
              <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={placeholder}
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                autoCorrect={false}
                returnKeyType="search"
              />
              {search ? (
                <Pressable onPress={() => setSearch("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <FlatList
            data={[{ value: "", label: anyLabel }, ...filtered]}
            keyExtractor={(item) => item.value || "__any__"}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.optionList}
            renderItem={({ item }) => {
              const isAny = item.value === "";
              const isSelected = isAny ? !selected : selected === item.value;
              return (
                <Pressable
                  onPress={() => pick(isAny ? undefined : item.value)}
                  style={({ pressed }) => [
                    styles.optionRow,
                    {
                      backgroundColor: isSelected
                        ? `${colors.primary}16`
                        : pressed
                          ? colors.secondary
                          : "transparent",
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.optionLabel,
                      { color: isSelected ? colors.primary : colors.foreground },
                    ]}
                  >
                    {item.label}
                  </Text>
                  <View style={styles.optionTrailing}>
                    {item.subtitle ? (
                      <View
                        style={[
                          styles.optionCountPill,
                          {
                            backgroundColor: isSelected
                              ? `${colors.primary}22`
                              : colors.secondary,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.optionCountText,
                            { color: isSelected ? colors.primary : colors.mutedForeground },
                          ]}
                        >
                          {item.subtitle}
                        </Text>
                      </View>
                    ) : null}
                    {isSelected ? (
                      <Ionicons name="checkmark-circle" size={19} color={colors.primary} />
                    ) : null}
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <Text style={[styles.emptyOptions, { color: colors.mutedForeground }]}>No matches found</Text>
            }
          />
        </BlurredSheetSurface>
      </KeyboardAvoidingView>
    </BlurredSheetModal>
  );
}

const styles = StyleSheet.create({
  row: { gap: 7, paddingVertical: 8, alignItems: "center" },
  evieChipWrap: {
    borderRadius: 999,
    shadowColor: "#FF1F6B",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 8,
    elevation: 5,
  },
  evieChip: {
    height: 35,
    paddingHorizontal: 13,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.34)",
  },
  evieChipText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.1,
  },
  chip: {
    height: 35,
    maxWidth: 160,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  chipText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
  chipClearHit: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 1,
  },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: {
    maxHeight: "72%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 2 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  sheetHeaderRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  sheetTitle: { fontSize: 19, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  sheetClearPill: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  sheetClearText: { fontSize: 12.5, fontFamily: "Inter_700Bold" },
  sheetCloseBtn: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  searchBox: {
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", paddingVertical: 0 },
  optionList: { maxHeight: 360 },
  optionRow: {
    minHeight: 46,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  optionLabel: { flex: 1, fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  optionTrailing: { flexDirection: "row", alignItems: "center", gap: 8 },
  optionCountPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  optionCountText: { fontSize: 11.5, fontFamily: "Inter_600SemiBold" },
  emptyOptions: { textAlign: "center", paddingVertical: 24, fontSize: 13.5, fontFamily: "Inter_400Regular" },
});
