import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

import {
  SEAT_STATUS_SPECS,
  type SeatAvailabilityStatus,
} from "@/types/venue";

const ALL_STATUSES: SeatAvailabilityStatus[] = [
  "available",
  "selected",
  "temporarily_reserved",
  "payment_pending",
  "sold_paid",
  "cancelled",
  "refunded",
  "blocked",
];

const CUSTOMER_STATUSES: SeatAvailabilityStatus[] = [
  "available",
  "selected",
  "temporarily_reserved",
  "payment_pending",
  "sold_paid",
  "blocked",
];

/**
 * Accessible 8-state visual legend combining icons, symbols, border patterns,
 * and text labels (never relying on color alone).
 */
export function VenueStatusLegend({
  variant = "customer",
}: {
  variant?: "customer" | "organiser";
}) {
  const statuses = variant === "organiser" ? ALL_STATUSES : CUSTOMER_STATUSES;
  return (
    <View style={styles.grid} accessibilityRole="summary">
      {statuses.map((st) => {
        const spec = SEAT_STATUS_SPECS[st];
        return (
          <View
            key={st}
            style={[
              styles.chip,
              {
                backgroundColor: spec.color,
                borderColor: spec.stroke,
                borderStyle:
                  spec.pattern === "dashed" || spec.pattern === "striped"
                    ? "dashed"
                    : "solid",
              },
            ]}
          >
            <Ionicons name={spec.icon} size={12} color={spec.stroke} />
            <Text style={[styles.symbol, { color: spec.stroke }]}>{spec.symbol}</Text>
            <Text style={styles.label}>{spec.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  symbol: {
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  label: {
    color: "#E2E8F0",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
});
