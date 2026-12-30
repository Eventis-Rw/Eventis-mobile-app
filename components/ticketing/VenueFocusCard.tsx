import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { availableSeatsForItem, isVenueItemSoldOut } from "@/services/venueLayoutService";
import {
  SEAT_STATUS_SPECS,
  type VenueItem,
  type VenueLayout,
  type VenueSeat,
} from "@/types/venue";
import { resolveEffectiveItemPrice } from "@/utils/venueGeometry";

interface VenueFocusCardProps {
  item: VenueItem;
  seat: VenueSeat | null;
  layout: VenueLayout;
  /** True when this section is booked seat by seat, so a seat must be tapped first. */
  needsSeat: boolean;
  seatPicked: boolean;
  /** Opens the eye-level view; omitted while already there or when unsupported. */
  onSeeView?: () => void;
  /** Omitted on previews where nothing can be booked. */
  onChoose?: () => void;
  onClose: () => void;
}

/** Details of the tapped section or seat, and the only route from the venue map to booking. */
export function VenueFocusCard({
  item,
  seat,
  layout,
  needsSeat,
  seatPicked,
  onSeeView,
  onChoose,
  onClose,
}: VenueFocusCardProps) {
  const { price, basePrice } = resolveEffectiveItemPrice(item, layout);
  const soldOut = isVenueItemSoldOut(item);
  const left = availableSeatsForItem(item);
  const seatOpen = !seat || seat.status === "available" || seat.status === "selected";
  const wholeTable = item.bookMode === "table";

  const availability = soldOut
    ? "Sold out"
    : seat && !seatOpen
      ? `${SEAT_STATUS_SPECS[seat.status].label} · pick another seat`
      : wholeTable
        ? `Whole table · ${item.seats} seats`
        : `${left.toLocaleString()} ${left === 1 ? "seat" : "seats"} left`;

  const canChoose = Boolean(onChoose) && !soldOut && (needsSeat ? Boolean(seat) && seatOpen : true);
  const chooseLabel = needsSeat
    ? seatPicked
      ? "Remove this seat"
      : "Choose this seat"
    : wholeTable || item.bookMode === "variable"
      ? "Choose this table"
      : "Choose this area";

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <View style={styles.info}>
          <Text style={styles.title} numberOfLines={1}>
            {item.label}
            {seat ? ` · Seat ${seat.label}` : ""}
          </Text>
          <Text style={[styles.meta, (soldOut || !seatOpen) && styles.metaOff]} numberOfLines={1}>
            {availability}
          </Text>
        </View>
        <View style={styles.priceBox}>
          <Text style={styles.price}>
            {price > 0 ? `${item.currency} ${price.toLocaleString()}` : "Free"}
          </Text>
          {basePrice > price ? (
            <Text style={styles.oldPrice}>
              {item.currency} {basePrice.toLocaleString()}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close details"
        >
          <Ionicons name="close" size={18} color="rgba(255,255,255,0.7)" />
        </Pressable>
      </View>

      {onSeeView || canChoose || (needsSeat && !seat && !soldOut) ? (
        <View style={styles.row}>
          {onSeeView ? (
            <Pressable
              onPress={onSeeView}
              style={({ pressed }) => [styles.viewBtn, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Ionicons name="eye-outline" size={14} color="#0A84FF" />
              <Text style={styles.viewText}>See the view</Text>
            </Pressable>
          ) : null}
          {canChoose ? (
            <Pressable
              onPress={onChoose}
              style={({ pressed }) => [styles.chooseBtn, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={styles.chooseText}>{chooseLabel}</Text>
            </Pressable>
          ) : needsSeat && !seat && !soldOut ? (
            <Text style={styles.hint}>Tap a seat to try it</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: "rgba(18, 18, 22, 0.94)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.35)",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  info: { flex: 1, gap: 2 },
  title: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_700Bold" },
  meta: { color: "#32D74B", fontSize: 12, fontFamily: "Inter_500Medium" },
  metaOff: { color: "#CBD5E1" },
  priceBox: { alignItems: "flex-end" },
  price: { color: "#64B5FF", fontSize: 14, fontFamily: "Inter_700Bold" },
  oldPrice: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    textDecorationLine: "line-through",
  },
  viewBtn: {
    flex: 1,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.45)",
  },
  viewText: { color: "#0A84FF", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  chooseBtn: {
    flex: 1,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: "#0A84FF",
  },
  chooseText: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_700Bold" },
  hint: {
    flex: 1,
    textAlign: "center",
    color: "rgba(255,255,255,0.75)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  pressed: { opacity: 0.8 },
});
