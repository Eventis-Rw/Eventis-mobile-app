import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  availableSeatsForItem,
  isVenueItemSoldOut,
  summarizeVenueLayout,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import type { VenueSeat } from "@/types/venue";
import { hapticLight, hapticTick } from "@/utils/haptics";
import { generateSeatsForItem, resolveEffectiveItemPrice } from "@/utils/venueGeometry";

interface Venue3DExplorerModalProps {
  visible: boolean;
  layout: VenueLayout;
  eventTitle: string;
  currency: string;
  selectedTableId: string | null;
  selectedSeatIds: string[];
  onSelectItem: (item: VenueItem) => void;
  onToggleSeat: (item: VenueItem, seat: VenueSeat) => void;
  onClearSelection: () => void;
  onClose: () => void;
  onContinueToCheckout: () => void;
}

export function Venue3DExplorerModal({
  visible,
  layout,
  eventTitle,
  currency,
  selectedTableId,
  selectedSeatIds,
  onSelectItem,
  onToggleSeat,
  onClearSelection,
  onClose,
  onContinueToCheckout,
}: Venue3DExplorerModalProps) {
  const insets = useAppSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

  const summary = useMemo(() => summarizeVenueLayout(layout), [layout]);

  const categories = useMemo(() => {
    const map = new Map<string, { name: string; minPrice: number; openUnits: number }>();
    for (const item of layout.items) {
      if (!item.bookable || item.visible === false) continue;
      const cat = (item.ticketCategoryName || item.sectionName || "").trim();
      if (!cat) continue;
      const { price } = resolveEffectiveItemPrice(item, layout);
      const open = !isVenueItemSoldOut(item) ? 1 : 0;
      const prev = map.get(cat);
      if (!prev) {
        map.set(cat, { name: cat, minPrice: price, openUnits: open });
      } else {
        map.set(cat, {
          name: cat,
          minPrice: Math.min(prev.minPrice, price),
          openUnits: prev.openUnits + open,
        });
      }
    }
    return Array.from(map.values());
  }, [layout]);

  const filteredLayout = useMemo<VenueLayout>(() => {
    if (!categoryFilter) return layout;
    return {
      ...layout,
      items: layout.items.map((item) => {
        if (!item.bookable) return item;
        const cat = (item.ticketCategoryName || item.sectionName || "").trim();
        return cat === categoryFilter ? item : { ...item, visible: false };
      }),
    };
  }, [layout, categoryFilter]);

  const selectedItem = useMemo(
    () => (selectedTableId ? layout.items.find((i) => i.id === selectedTableId) ?? null : null),
    [layout.items, selectedTableId],
  );

  const selectedSeats = useMemo(() => {
    if (!selectedItem || selectedSeatIds.length === 0) return [];
    const pool =
      selectedItem.seatMap && selectedItem.seatMap.length > 0
        ? selectedItem.seatMap
        : generateSeatsForItem(selectedItem);
    const idSet = new Set(selectedSeatIds);
    return pool.filter((s) => idSet.has(s.id));
  }, [selectedItem, selectedSeatIds]);

  const selectionSummary = useMemo(() => {
    if (!selectedItem) return null;
    const { price } = resolveEffectiveItemPrice(selectedItem, layout);
    const itemCurrency = selectedItem.currency || currency || "RWF";
    if (selectedItem.bookMode === "seat") {
      if (selectedSeatIds.length === 0) return null;
      const total = price * selectedSeatIds.length;
      return {
        label: `${selectedItem.label} · ${selectedSeatIds.length} ${selectedSeatIds.length === 1 ? "seat" : "seats"}`,
        total,
        currency: itemCurrency,
        count: selectedSeatIds.length,
      };
    }
    if (selectedItem.bookMode === "table") {
      return {
        label: `${selectedItem.label} · Whole table (${selectedItem.seats} seats)`,
        total: price,
        currency: itemCurrency,
        count: 1,
      };
    }
    const minGuests = Math.max(1, selectedItem.minOccupancy ?? 1);
    const avail = availableSeatsForItem(selectedItem);
    return {
      label: `${selectedItem.label} · ${Math.min(minGuests, avail)}+ guests`,
      total: price * Math.min(minGuests, Math.max(1, avail)),
      currency: itemCurrency,
      count: Math.min(minGuests, Math.max(1, avail)),
    };
  }, [selectedItem, selectedSeatIds, layout, currency]);

  // Give the 3D scene maximum breathing room without clipping header or bottom bar
  const chromeHeight =
    insets.top +
    insets.bottom +
    64 + // header
    (categories.length > 1 ? 46 : 0) +
    (selectionSummary ? 132 : 84);
  const canvasHeight = Math.max(320, Math.round(windowHeight - chromeHeight));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.root, { paddingTop: Math.max(insets.top, 12) }]}>
        {/* Top Bar */}
        <View style={styles.header}>
          <Pressable
            onPress={() => {
              hapticTick();
              onClose();
            }}
            style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.78 }]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close full-screen 3D seat picker"
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </Pressable>

          <View style={styles.headerCenter}>
            <View style={styles.eyebrowRow}>
              <Ionicons name="cube-outline" size={12} color="#64B5FF" />
              <Text style={styles.eyebrow}>3D SEAT PICKER</Text>
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {layout.name || eventTitle}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {summary.availableSeats.toLocaleString()} seats available · {summary.availableTables} open
            </Text>
          </View>

          {selectionSummary ? (
            <Pressable
              onPress={() => {
                hapticTick();
                onClearSelection();
              }}
              style={({ pressed }) => [styles.clearBtn, pressed && { opacity: 0.78 }]}
              accessibilityRole="button"
              accessibilityLabel="Clear selected seats"
            >
              <Text style={styles.clearBtnText}>Clear</Text>
            </Pressable>
          ) : (
            <View style={styles.headerSpacer} />
          )}
        </View>

        {/* Category / Zone Quick-Filter Chips */}
        {categories.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.catRow}
            style={styles.catScroll}
          >
            <Pressable
              onPress={() => {
                hapticTick();
                setCategoryFilter(null);
              }}
              style={[styles.catChip, categoryFilter === null && styles.catChipActive]}
            >
              <Text style={[styles.catChipText, categoryFilter === null && styles.catChipTextActive]}>
                All zones
              </Text>
            </Pressable>
            {categories.map((cat) => {
              const active = categoryFilter === cat.name;
              return (
                <Pressable
                  key={cat.name}
                  onPress={() => {
                    hapticTick();
                    setCategoryFilter(active ? null : cat.name);
                  }}
                  style={[styles.catChip, active && styles.catChipActive]}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                    {cat.name}
                    {cat.minPrice > 0 ? ` · ${currency} ${cat.minPrice.toLocaleString()}` : ""}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Full-Height Conflict-Free 3D Venue Canvas */}
        <View style={styles.stageWrap}>
          {visible ? (
            <VenueMapCanvas
              layout={filteredLayout}
              mode="select"
              selectedId={selectedTableId}
              pickedSeatIds={selectedSeatIds}
              onSelectItem={onSelectItem}
              onSelectSeat={onToggleSeat}
              confirmSelection
              showGestureHint
              legendVariant="compact"
              showLegend={false}
              height={canvasHeight}
            />
          ) : null}
        </View>

        {/* Bottom Selection & Checkout Bar */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          {selectionSummary ? (
            <>
              {selectedSeats.length > 0 && selectedItem ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.pickedSeatsRow}
                >
                  {selectedSeats.map((seat) => (
                    <Pressable
                      key={seat.id}
                      onPress={() => {
                        hapticTick();
                        onToggleSeat(selectedItem, seat);
                      }}
                      style={styles.pickedSeatChip}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove seat ${seat.label}`}
                    >
                      <Text style={styles.pickedSeatChipText}>
                        {selectedItem.label} · {seat.label}
                      </Text>
                      <Ionicons name="close-circle" size={14} color="#64B5FF" />
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}

              <View style={styles.checkoutRow}>
                <View style={styles.totalCol}>
                  <Text style={styles.selectedLabel} numberOfLines={1}>
                    {selectionSummary.label}
                  </Text>
                  <Text style={styles.totalPrice}>
                    {selectionSummary.total > 0
                      ? `${selectionSummary.currency} ${selectionSummary.total.toLocaleString()}`
                      : "Free"}
                  </Text>
                </View>

                <Pressable
                  onPress={() => {
                    hapticLight();
                    onContinueToCheckout();
                  }}
                  style={({ pressed }) => [styles.continueBtn, pressed && { opacity: 0.88 }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="ticket" size={16} color="#FFFFFF" />
                  <Text style={styles.continueBtnText}>Continue</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.emptyTray}>
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#32D74B" }]} />
                  <Text style={styles.legendText}>Available</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#0A84FF" }]} />
                  <Text style={styles.legendText}>Selected</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: "#64748B" }]} />
                  <Text style={styles.legendText}>Unavailable</Text>
                </View>
              </View>
              <Text style={styles.emptyHint}>
                Tap a section or seat in 3D to check the view &amp; select your spot
              </Text>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000000",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 12,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1C1C1E",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  headerCenter: {
    flex: 1,
    alignItems: "center",
    gap: 1,
  },
  eyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  eyebrow: {
    color: "#64B5FF",
    fontSize: 10,
    letterSpacing: 1.0,
    fontFamily: "Inter_700Bold",
  },
  title: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
  },
  subtitle: {
    color: "#9E9E9E",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  clearBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  clearBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  headerSpacer: {
    width: 36,
  },
  catScroll: {
    flexGrow: 0,
    marginBottom: 8,
  },
  catRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  catChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: "#1C1C1E",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  catChipActive: {
    backgroundColor: "rgba(10, 132, 255, 0.18)",
    borderColor: "#0A84FF",
  },
  catChipText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  catChipTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  stageWrap: {
    flex: 1,
    paddingHorizontal: 12,
  },
  bottomBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: "#0C0C10",
    borderTopWidth: 1,
    borderTopColor: "rgba(255, 255, 255, 0.09)",
    gap: 10,
  },
  pickedSeatsRow: {
    gap: 6,
  },
  pickedSeatChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.42)",
  },
  pickedSeatChipText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  checkoutRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  totalCol: {
    flex: 1,
    gap: 2,
  },
  selectedLabel: {
    color: "#9E9E9E",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  totalPrice: {
    color: "#FFFFFF",
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  continueBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
  },
  continueBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  emptyTray: {
    alignItems: "center",
    gap: 6,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  emptyHint: {
    color: "#9E9E9E",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
  },
});
