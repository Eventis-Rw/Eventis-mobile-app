import { Ionicons } from "@expo/vector-icons";
import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import {
  availableSeatsForItem,
  isVenueItemSoldOut,
  resolveItemAvailabilityStatus,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import { SEAT_STATUS_SPECS } from "@/types/venue";
import { hapticTick } from "@/utils/haptics";
import { resolveEffectiveItemPrice } from "@/utils/venueGeometry";

interface VenueSeatListSelectorProps {
  layout: VenueLayout;
  selectedTableId: string | null;
  categoryFilter?: string | null;
  onSelectItem: (item: VenueItem) => void;
}

/**
 * Accessible list-based alternative to the interactive 2D/3D venue map.
 * Groups bookable tables, booths, rows, and zones by section with live capacity,
 * Early Bird/promotional pricing badges, and non-color-only status indicators.
 */
export function VenueSeatListSelector({
  layout,
  selectedTableId,
  categoryFilter = null,
  onSelectItem,
}: VenueSeatListSelectorProps) {
  const groupedSections = useMemo(() => {
    const bookable = layout.items.filter((item) => {
      if (!item.bookable || item.visible === false) return false;
      if (categoryFilter) {
        const cat = (item.ticketCategoryName || item.ticketCategoryPreset || "Regular").toLowerCase();
        if (cat !== categoryFilter.toLowerCase()) return false;
      }
      return true;
    });

    const groups = new Map<string, VenueItem[]>();
    for (const item of bookable) {
      const sec = item.sectionName?.trim() || "Main Venue";
      const list = groups.get(sec) ?? [];
      list.push(item);
      groups.set(sec, list);
    }
    return Array.from(groups.entries());
  }, [layout.items, categoryFilter]);

  if (groupedSections.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Ionicons name="search-outline" size={18} color="rgba(255,255,255,0.45)" />
        <Text style={styles.emptyText}>
          No seats or tables match this category filter.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {groupedSections.map(([sectionName, items]) => (
        <View key={sectionName} style={styles.sectionGroup}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{sectionName}</Text>
            <Text style={styles.sectionCount}>
              {items.reduce((sum, it) => sum + availableSeatsForItem(it), 0)} spots open
            </Text>
          </View>

          {items.map((item) => {
            const isSelected = item.id === selectedTableId;
            const soldOut = isVenueItemSoldOut(item);
            const avail = availableSeatsForItem(item);
            const status = resolveItemAvailabilityStatus(item, isSelected);
            const spec = SEAT_STATUS_SPECS[status];
            const pricing = resolveEffectiveItemPrice(item, layout);

            return (
              <Pressable
                key={item.id}
                onPress={() => {
                  if (soldOut) return;
                  hapticTick();
                  onSelectItem(item);
                }}
                disabled={soldOut}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected, disabled: soldOut }}
                style={[
                  styles.row,
                  isSelected && styles.rowSelected,
                  soldOut && styles.rowDisabled,
                ]}
              >
                <View style={styles.rowMain}>
                  <View style={styles.titleRow}>
                    <Text style={styles.itemLabel} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {item.ticketCategoryName ? (
                      <View style={styles.catChip}>
                        <Text style={styles.catChipText}>{item.ticketCategoryName}</Text>
                      </View>
                    ) : null}
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: spec.color, borderColor: spec.stroke },
                      ]}
                    >
                      <Text style={[styles.statusPillText, { color: spec.stroke }]}>
                        {spec.symbol} {spec.shortLabel}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.itemSub} numberOfLines={2}>
                    {item.bookMode === "table"
                      ? `Whole table · ${item.seats} guests`
                      : item.bookMode === "variable"
                        ? `${item.minOccupancy ?? 1}–${item.seats} guests · ${avail} open`
                        : `${avail} of ${item.seats} seats remaining`}
                    {item.perk ? ` · ${item.perk}` : ""}
                  </Text>
                </View>

                <View style={styles.priceCol}>
                  {pricing.promoRuleName ? (
                    <View style={styles.promoTag}>
                      <Text style={styles.promoTagText}>{pricing.promoRuleName}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.priceText}>
                    {item.currency} {pricing.price.toLocaleString()}
                  </Text>
                  {pricing.promoRuleName && pricing.basePrice > pricing.price ? (
                    <Text style={styles.strikePrice}>
                      {item.currency} {pricing.basePrice.toLocaleString()}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  emptyBox: {
    padding: 18,
    borderRadius: 14,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    gap: 6,
  },
  emptyText: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  sectionGroup: {
    gap: 7,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  sectionTitle: {
    color: "rgba(255,255,255,0.84)",
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    fontFamily: "Inter_700Bold",
  },
  sectionCount: {
    color: "#22C55E",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
  },
  rowSelected: {
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderColor: "#F5B82E",
  },
  rowDisabled: {
    opacity: 0.48,
  },
  rowMain: {
    flex: 1,
    gap: 4,
  },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  itemLabel: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  catChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  catChipText: {
    color: "#E2E8F0",
    fontSize: 10,
    fontFamily: "Inter_600SemiBold",
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  itemSub: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: "Inter_400Regular",
  },
  priceCol: {
    alignItems: "flex-end",
    gap: 2,
  },
  promoTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "rgba(56, 189, 248, 0.18)",
  },
  promoTagText: {
    color: "#38BDF8",
    fontSize: 9.5,
    fontFamily: "Inter_700Bold",
  },
  priceText: {
    color: "#F5B82E",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  strikePrice: {
    color: "rgba(255,255,255,0.42)",
    fontSize: 11,
    textDecorationLine: "line-through",
    fontFamily: "Inter_500Medium",
  },
});
