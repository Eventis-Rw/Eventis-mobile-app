import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";

import { useColors } from "@/hooks/useColors";
import { formatAgeRange, isAnyAgeRange } from "@/utils/findLoveAgeRange";
import type { DiscoveryFilters as Filters, GenderFilter } from "@/utils/findLoveDiscovery";

const GENDERS: { value: GenderFilter; label: string }[] = [
  { value: "All", label: "All" },
  { value: "Woman", label: "Women" },
  { value: "Man", label: "Men" },
];

/** Gender filters and the age-range button for the Home grid. */
export function DiscoveryFilters({
  filters,
  onChange,
  onOpenAgeRange,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  /** Opens the age-range sheet. */
  onOpenAgeRange: () => void;
}) {
  const ageSet = !isAnyAgeRange(filters.ageRange);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {GENDERS.map(({ value, label }) => (
        <Chip key={value} label={label} selected={filters.gender === value} onPress={() => onChange({ ...filters, gender: value })} />
      ))}
      <Chip
        label={ageSet ? `Age ${formatAgeRange(filters.ageRange)}` : "Any age"}
        selected={ageSet}
        onPress={onOpenAgeRange}
        trailingIcon="chevron-down"
      />
    </ScrollView>
  );
}

function Chip({
  label,
  selected,
  onPress,
  icon,
  trailingIcon,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  trailingIcon?: React.ComponentProps<typeof Ionicons>["name"];
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border },
      ]}
    >
      {icon ? <Ionicons name={icon} size={9} color={selected ? "#FFFFFF" : colors.success} /> : null}
      <Text style={[styles.chipText, { color: selected ? "#FFFFFF" : colors.foreground }]}>{label}</Text>
      {trailingIcon ? <Ionicons name={trailingIcon} size={14} color={selected ? "#FFFFFF" : colors.mutedForeground} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 8, alignItems: "center" },
  chip: { height: 34, paddingHorizontal: 13, borderRadius: 99, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 5 },
  chipText: { fontSize: 12.5, fontFamily: "Inter_600SemiBold" },
});
