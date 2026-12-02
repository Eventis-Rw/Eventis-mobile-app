import { Ionicons } from "@expo/vector-icons";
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
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import { formatAgeRange, isAnyAgeRange } from "@/utils/findLoveAgeRange";
import type { DiscoveryFilters as Filters, GenderFilter } from "@/utils/findLoveDiscovery";
import { countryFlag, countryName } from "@/utils/findLoveProfile";

const GENDERS: { value: GenderFilter; label: string }[] = [
  { value: "All", label: "All" },
  { value: "Woman", label: "Women" },
  { value: "Man", label: "Men" },
];

export interface FilterOption {
  value: string;
  label: string;
  subtitle?: string;
}

/** Gender, age, presence, area, and country filters for the FindLove Home grid. */
export function DiscoveryFilters({
  filters,
  onChange,
  onOpenAgeRange,
  onOpenArea,
  onOpenCountry,
  hasActiveFilters,
  onClear,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  /** Opens the age-range sheet. */
  onOpenAgeRange: () => void;
  /** Opens the area / neighbourhood picker sheet. */
  onOpenArea?: () => void;
  /** Opens the country picker sheet. */
  onOpenCountry?: () => void;
  hasActiveFilters?: boolean;
  onClear?: () => void;
}) {
  const ageSet = !isAnyAgeRange(filters.ageRange);
  const onlineOnly = filters.presence === "online";
  const recentOnly = filters.presence === "recent";
  const selectedCountryLabel = filters.country
    ? `${countryFlag(filters.country)} ${countryName(filters.country) ?? filters.country}`.trim()
    : "Country";

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {GENDERS.map(({ value, label }) => (
        <Chip
          key={value}
          label={label}
          selected={filters.gender === value}
          onPress={() => onChange({ ...filters, gender: value })}
        />
      ))}

      <Chip
        label={ageSet ? `Age ${formatAgeRange(filters.ageRange)}` : "Any age"}
        selected={ageSet}
        onPress={onOpenAgeRange}
        trailingIcon="chevron-down"
      />

      <Chip
        label="Online"
        icon="ellipse"
        iconSize={8}
        selected={onlineOnly}
        onPress={() => onChange({ ...filters, presence: onlineOnly ? "any" : "online" })}
      />

      <Chip
        label="Active today"
        icon="time-outline"
        iconSize={13}
        selected={recentOnly}
        onPress={() => onChange({ ...filters, presence: recentOnly ? "any" : "recent" })}
      />

      {onOpenArea ? (
        <Chip
          label={filters.neighborhood ? filters.neighborhood : "Any area"}
          icon="location-outline"
          iconSize={13}
          selected={Boolean(filters.neighborhood)}
          onPress={onOpenArea}
          trailingIcon="chevron-down"
        />
      ) : null}

      {onOpenCountry ? (
        <Chip
          label={selectedCountryLabel}
          icon={filters.country ? undefined : "globe-outline"}
          iconSize={13}
          selected={Boolean(filters.country)}
          onPress={onOpenCountry}
          trailingIcon="chevron-down"
        />
      ) : null}

      {hasActiveFilters && onClear ? (
        <Chip
          label="Reset"
          icon="close-circle-outline"
          iconSize={14}
          selected={false}
          subtle
          onPress={onClear}
        />
      ) : null}
    </ScrollView>
  );
}

function Chip({
  label,
  selected,
  subtle,
  onPress,
  icon,
  iconSize = 9,
  trailingIcon,
}: {
  label: string;
  selected: boolean;
  subtle?: boolean;
  onPress: () => void;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  iconSize?: number;
  trailingIcon?: React.ComponentProps<typeof Ionicons>["name"];
}) {
  const colors = useColors();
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
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.primary : subtle ? colors.secondary : colors.card,
          borderColor: selected ? colors.primary : subtle ? colors.secondary : colors.border,
        },
      ]}
    >
      {icon ? <Ionicons name={icon} size={iconSize} color={iconColor} /> : null}
      <Text style={[styles.chipText, { color: selected ? "#FFFFFF" : subtle ? colors.primary : colors.foreground }]}>
        {label}
      </Text>
      {trailingIcon ? (
        <Ionicons name={trailingIcon} size={14} color={selected ? "#FFFFFF" : colors.mutedForeground} />
      ) : null}
    </Pressable>
  );
}

/** Searchable bottom sheet picker for Area / Country filters on FindLove Home. */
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
    setSearch("");
    onSelect(value);
    onClose();
  };

  return (
    <Modal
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
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
              paddingBottom: insets.bottom + 14,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{title}</Text>
            <Pressable
              onPress={() => {
                setSearch("");
                onClose();
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Close ${title}`}
            >
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>

          <View style={[styles.searchBox, { backgroundColor: colors.input, borderColor: colors.border }]}>
            <Ionicons name="search-outline" size={18} color={colors.mutedForeground} />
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

          <FlatList
            data={[{ value: "", label: anyLabel }, ...filtered]}
            keyExtractor={(item) => item.value || "__any__"}
            keyboardShouldPersistTaps="handled"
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
                  <View style={styles.optionCopy}>
                    <Text
                      style={[
                        styles.optionLabel,
                        { color: isSelected ? colors.primary : colors.foreground },
                      ]}
                    >
                      {item.label}
                    </Text>
                    {item.subtitle ? (
                      <Text style={[styles.optionSub, { color: colors.mutedForeground }]}>
                        {item.subtitle}
                      </Text>
                    ) : null}
                  </View>
                  {isSelected ? <Ionicons name="checkmark-circle" size={20} color={colors.primary} /> : null}
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <Text style={[styles.emptyOptions, { color: colors.mutedForeground }]}>No matches found</Text>
            }
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 8, alignItems: "center" },
  chip: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 99,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  chipText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: {
    maxHeight: "72%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 10,
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginBottom: 2 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sheetTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  searchBox: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", paddingVertical: 0 },
  optionList: { maxHeight: 360 },
  optionRow: {
    minHeight: 46,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  optionCopy: { flex: 1 },
  optionLabel: { fontSize: 14.5, fontFamily: "Inter_600SemiBold" },
  optionSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  emptyOptions: { textAlign: "center", paddingVertical: 24, fontSize: 13.5, fontFamily: "Inter_400Regular" },
});
