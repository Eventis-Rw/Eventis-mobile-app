import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import type { TicketTier } from "@/services/ticketingService";
import type {
  TableBookMode,
  TicketCategoryPreset,
  VenueDimensions,
  VenueItem,
  VenueObjectShape,
} from "@/types/venue";
import { hapticTick } from "@/utils/haptics";
import type { LayerOrderAction } from "@/utils/venueEditorStore";
import {
  DEFAULT_VENUE_DIMENSIONS,
  formatItemDimensions,
  generateSeatsForItem,
  TICKET_CATEGORY_PRESETS,
} from "@/utils/venueGeometry";

interface VenueObjectInspectorProps {
  item: VenueItem;
  selectedCount: number;
  dimensions?: VenueDimensions;
  eventTiers?: TicketTier[];
  onUpdate: (patch: Partial<VenueItem>, regenerateSeats?: boolean) => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onToggleLock: () => void;
  onReorder: (action: LayerOrderAction) => void;
  onDelete: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
}

const SHAPES: ReadonlyArray<{ value: VenueObjectShape; label: string }> = [
  { value: "circle", label: "Round" },
  { value: "square", label: "Square" },
  { value: "rectangle", label: "Rect" },
  { value: "pill", label: "Booth" },
  { value: "arc", label: "Row" },
];

const BOOK_MODES: ReadonlyArray<{ value: TableBookMode; label: string }> = [
  { value: "table", label: "Whole Table" },
  { value: "seat", label: "Per Seat" },
  { value: "variable", label: "Flexible" },
];

function parseNum(raw: string, fallback: number): number {
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Streamlined object editor:
 * - Essentials always visible (Name, Category, Seats stepper, Price, Booking mode, Duplicate/Delete).
 * - Pro CAD properties (size, position, rotation, 3D level, shape, layers, section & notes)
 *   tucked cleanly inside a collapsible "More options" drawer.
 */
export function VenueObjectInspector({
  item,
  selectedCount,
  dimensions = DEFAULT_VENUE_DIMENSIONS,
  eventTiers = [],
  onUpdate,
  onDuplicate,
  onCopy,
  onToggleLock,
  onReorder,
  onDelete,
  onGroup,
  onUngroup,
}: VenueObjectInspectorProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const isBlocked = item.availabilityStatus === "blocked";

  const applySeatPatch = (patch: Partial<VenueItem>) => {
    const merged: VenueItem = { ...item, ...patch };
    const nextSeatMap =
      merged.bookable && merged.seats > 0 && merged.kind !== "standing_zone"
        ? generateSeatsForItem(merged)
        : undefined;
    onUpdate({ ...patch, seatMap: nextSeatMap }, true);
  };

  const adjustSeats = (delta: number) => {
    hapticTick();
    const next = Math.max(1, Math.min(2000, item.seats + delta));
    applySeatPatch({ seats: next });
  };

  const handlePickCategoryPreset = (
    preset: TicketCategoryPreset,
    name: string,
    defaultPrice: number,
    color: string,
  ) => {
    hapticTick();
    onUpdate({
      ticketCategoryPreset: preset,
      ticketCategoryName: name,
      color,
      ...(item.price <= 0 ? { price: defaultPrice } : {}),
    });
  };

  const handlePickEventTier = (tier: TicketTier) => {
    hapticTick();
    onUpdate({
      ticketCategoryId: tier.id,
      ticketCategoryName: tier.name,
      ticketCategoryPreset: tier.categoryPreset ?? "custom",
      price: tier.price > 0 ? tier.price : item.price,
      color: tier.color ?? item.color,
    });
  };

  return (
    <View style={styles.card}>
      {/* Compact Header + Essential Actions */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>
            {selectedCount > 1 ? `${selectedCount} items selected` : item.label}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {item.kind.replace(/_/g, " ")}
            {item.locked ? " · Locked" : ""}
            {item.groupId ? " · Grouped" : ""}
          </Text>
        </View>

        <View style={styles.quickIcons}>
          <Pressable
            onPress={onDuplicate}
            style={styles.iconBtn}
            accessibilityLabel="Duplicate object"
          >
            <Ionicons name="copy-outline" size={16} color="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={onToggleLock}
            style={[styles.iconBtn, item.locked && styles.iconBtnActive]}
            accessibilityLabel={item.locked ? "Unlock object" : "Lock object"}
          >
            <Ionicons
              name={item.locked ? "lock-closed" : "lock-open-outline"}
              size={15}
              color={item.locked ? "#141108" : "rgba(255, 255, 255, 0.78)"}
            />
          </Pressable>
          <Pressable
            onPress={onDelete}
            style={styles.deleteBtn}
            accessibilityLabel="Delete object"
          >
            <Ionicons name="trash-outline" size={16} color="#F87171" />
          </Pressable>
        </View>
      </View>

      {/* Essential 1: Name */}
      <View style={styles.field}>
        <Text style={styles.label}>Name</Text>
        <TextInput
          value={item.label}
          onChangeText={(label) => onUpdate({ label })}
          placeholder="e.g. VIP Table 1"
          placeholderTextColor="rgba(255, 255, 255, 0.32)"
          style={styles.input}
        />
      </View>

      {/* Essentials 2–4 (only for bookable items): Category, Seats Stepper + Price, Booking Mode */}
      {item.bookable ? (
        <>
          <View style={styles.field}>
            <Text style={styles.label}>Ticket tier</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {eventTiers.map((tier) => {
                const active = item.ticketCategoryId === tier.id;
                return (
                  <Pressable
                    key={tier.id}
                    onPress={() => handlePickEventTier(tier)}
                    style={[styles.pillChip, active && styles.pillChipActive]}
                  >
                    <View
                      style={[
                        styles.catDot,
                        { backgroundColor: tier.color || "#F5B82E" },
                      ]}
                    />
                    <Text style={[styles.pillChipText, active && styles.pillChipTextActive]}>
                      {tier.name}
                    </Text>
                  </Pressable>
                );
              })}
              {TICKET_CATEGORY_PRESETS.map((p) => {
                const active =
                  !item.ticketCategoryId && item.ticketCategoryPreset === p.preset;
                return (
                  <Pressable
                    key={p.preset}
                    onPress={() =>
                      handlePickCategoryPreset(p.preset, p.name, p.defaultPrice, p.color)
                    }
                    style={[styles.pillChip, active && styles.pillChipActive]}
                  >
                    <View style={[styles.catDot, { backgroundColor: p.color }]} />
                    <Text style={[styles.pillChipText, active && styles.pillChipTextActive]}>
                      {p.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.fieldRow}>
            <View style={[styles.field, { flex: 1 }]}>
              <Text style={styles.label}>
                {item.kind === "standing_zone" ? "Capacity" : "Seats"}
              </Text>
              <View style={styles.stepperBox}>
                <Pressable
                  onPress={() => adjustSeats(-1)}
                  style={styles.stepperBtn}
                  accessibilityLabel="Decrease seats"
                >
                  <Ionicons name="remove" size={16} color="#FFFFFF" />
                </Pressable>
                <TextInput
                  value={String(item.seats)}
                  onChangeText={(v) => {
                    const seats = Math.max(1, Math.min(2000, Math.round(parseNum(v, 1))));
                    applySeatPatch({ seats });
                  }}
                  keyboardType="number-pad"
                  style={styles.stepperInput}
                />
                <Pressable
                  onPress={() => adjustSeats(1)}
                  style={styles.stepperBtn}
                  accessibilityLabel="Increase seats"
                >
                  <Ionicons name="add" size={16} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>

            <View style={[styles.field, { flex: 1.2 }]}>
              <Text style={styles.label}>
                Price ({item.currency})
              </Text>
              <TextInput
                value={String(item.price)}
                onChangeText={(v) =>
                  onUpdate({ price: Math.max(0, Math.round(parseNum(v, 0))) })
                }
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
          </View>

          <View style={styles.modeSegment}>
            {BOOK_MODES.map((m) => {
              const active = item.bookMode === m.value;
              return (
                <Pressable
                  key={m.value}
                  onPress={() => {
                    hapticTick();
                    onUpdate({
                      bookMode: m.value,
                      minOccupancy:
                        m.value === "variable"
                          ? Math.max(1, item.minOccupancy ?? 2)
                          : undefined,
                    });
                  }}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {item.bookMode === "variable" ? (
            <View style={styles.field}>
              <Text style={styles.label}>Minimum guests</Text>
              <TextInput
                value={String(item.minOccupancy ?? 1)}
                onChangeText={(v) => {
                  const minOcc = Math.max(
                    1,
                    Math.min(item.seats, Math.round(parseNum(v, 1))),
                  );
                  onUpdate({ minOccupancy: minOcc });
                }}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
          ) : null}
        </>
      ) : null}

      {/* Collapsible Advanced Drawer (keeps editor short & approachable) */}
      <Pressable
        onPress={() => {
          hapticTick();
          setShowAdvanced((v) => !v);
        }}
        style={styles.advancedToggle}
        accessibilityRole="button"
      >
        <Text style={styles.advancedToggleText}>
          {showAdvanced ? "Hide extra options" : "More options (shape, rotate, notes)"}
        </Text>
        <Ionicons
          name={showAdvanced ? "chevron-up" : "chevron-down"}
          size={16}
          color="rgba(255, 255, 255, 0.54)"
        />
      </Pressable>

      {showAdvanced ? (
        <View style={styles.advancedBody}>
          {/* Shape & Rotation */}
          <View style={styles.field}>
            <Text style={styles.label}>Shape</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              {SHAPES.map((s) => {
                const active = item.shape === s.value;
                return (
                  <Pressable
                    key={s.value}
                    onPress={() => {
                      hapticTick();
                      applySeatPatch({ shape: s.value });
                    }}
                    style={[styles.pillChip, active && styles.pillChipActive]}
                  >
                    <Text style={[styles.pillChipText, active && styles.pillChipTextActive]}>
                      {s.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.fieldRow}>
            <View style={[styles.field, { flex: 1.4 }]}>
              <Text style={styles.label}>Rotate ({Math.round(item.rotation ?? 0)}°)</Text>
              <View style={styles.rotRow}>
                {[-15, 15, 45].map((delta) => (
                  <Pressable
                    key={delta}
                    onPress={() => {
                      hapticTick();
                      const next = (((item.rotation ?? 0) + delta) % 360 + 360) % 360;
                      onUpdate({ rotation: next });
                    }}
                    style={styles.smallChip}
                  >
                    <Text style={styles.smallChipText}>
                      {delta > 0 ? `+${delta}°` : `${delta}°`}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  onPress={() => {
                    hapticTick();
                    onUpdate({ rotation: 0 });
                  }}
                  style={styles.smallChip}
                >
                  <Text style={styles.smallChipText}>0°</Text>
                </Pressable>
              </View>
            </View>

            <View style={[styles.field, { flex: 1 }]}>
              <Text style={styles.label}>3D level</Text>
              <View style={styles.rotRow}>
                {([0, 1, 2, 3] as const).map((lvl) => {
                  const active = (item.elevation ?? 0) === lvl;
                  return (
                    <Pressable
                      key={lvl}
                      onPress={() => {
                        hapticTick();
                        onUpdate({ elevation: lvl });
                      }}
                      style={[styles.smallChip, active && styles.smallChipActive]}
                    >
                      <Text
                        style={[
                          styles.smallChipText,
                          active && styles.smallChipTextActive,
                        ]}
                      >
                        L{lvl}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Size & Code */}
          <View style={styles.fieldRow}>
            <View style={styles.field}>
              <Text style={styles.label}>ID code</Text>
              <TextInput
                value={item.code ?? ""}
                onChangeText={(code) => onUpdate({ code })}
                placeholder="T-01"
                placeholderTextColor="rgba(255, 255, 255, 0.32)"
                style={styles.input}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Width</Text>
              <TextInput
                value={String(Math.round(item.width))}
                onChangeText={(v) =>
                  applySeatPatch({
                    width: Math.max(4, Math.min(88, parseNum(v, item.width))),
                  })
                }
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Height</Text>
              <TextInput
                value={String(Math.round(item.height))}
                onChangeText={(v) =>
                  applySeatPatch({
                    height: Math.max(3, Math.min(72, parseNum(v, item.height))),
                  })
                }
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
          </View>

          {item.bookable ? (
            <View style={styles.fieldRow}>
              <View style={[styles.field, { flex: 1.3 }]}>
                <Text style={styles.label}>Section</Text>
                <TextInput
                  value={item.sectionName ?? ""}
                  onChangeText={(sectionName) =>
                    onUpdate({
                      sectionName,
                      sectionId: sectionName.trim()
                        ? `sec_${sectionName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")}`
                        : undefined,
                    })
                  }
                  placeholder="e.g. Balcony, VVIP"
                  placeholderTextColor="rgba(255, 255, 255, 0.32)"
                  style={styles.input}
                />
              </View>

              <View style={styles.availBox}>
                <Text style={styles.label}>{isBlocked ? "Blocked" : "Available"}</Text>
                <Switch
                  value={!isBlocked}
                  onValueChange={(avail) => {
                    hapticTick();
                    applySeatPatch({
                      availabilityStatus: avail ? "available" : "blocked",
                      blockedSeats: avail ? 0 : item.seats,
                    });
                  }}
                  trackColor={{ false: "#2A2A32", true: "#22C55E" }}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>
          ) : null}

          <View style={styles.field}>
            <Text style={styles.label}>Note / perks</Text>
            <TextInput
              value={item.description ?? item.perk ?? ""}
              onChangeText={(text) => onUpdate({ description: text, perk: text })}
              placeholder="Optional note for guests"
              placeholderTextColor="rgba(255, 255, 255, 0.32)"
              style={styles.input}
            />
          </View>

          {/* Layer order & grouping */}
          <View style={styles.orderRow}>
            <Pressable onPress={() => onReorder("front")} style={styles.smallChip}>
              <Text style={styles.smallChipText}>Bring front</Text>
            </Pressable>
            <Pressable onPress={() => onReorder("back")} style={styles.smallChip}>
              <Text style={styles.smallChipText}>Send back</Text>
            </Pressable>
            <Pressable onPress={onCopy} style={styles.smallChip}>
              <Text style={styles.smallChipText}>Copy</Text>
            </Pressable>
            {selectedCount >= 2 && onGroup ? (
              <Pressable onPress={onGroup} style={styles.smallChip}>
                <Text style={[styles.smallChipText, { color: "#F5B82E" }]}>Group</Text>
              </Pressable>
            ) : null}
            {item.groupId && onUngroup ? (
              <Pressable onPress={onUngroup} style={styles.smallChip}>
                <Text style={[styles.smallChipText, { color: "#38BDF8" }]}>Ungroup</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.dimHint}>
            Size: {formatItemDimensions(item, dimensions)} · Pos ({Math.round(item.x)}, {Math.round(item.y)})
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 13,
    gap: 11,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textTransform: "capitalize",
    marginTop: 1,
  },
  quickIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#1D1D24",
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnActive: {
    backgroundColor: "#F5B82E",
  },
  deleteBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(239, 68, 68, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  fieldRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-end",
  },
  field: {
    flex: 1,
    gap: 5,
  },
  label: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  input: {
    height: 40,
    borderRadius: 10,
    paddingHorizontal: 11,
    backgroundColor: "#0E0E12",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  stepperBox: {
    flexDirection: "row",
    alignItems: "center",
    height: 40,
    borderRadius: 10,
    backgroundColor: "#0E0E12",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    overflow: "hidden",
  },
  stepperBtn: {
    width: 36,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1A1A21",
  },
  stepperInput: {
    flex: 1,
    textAlign: "center",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    paddingHorizontal: 4,
  },
  chipRow: {
    gap: 7,
  },
  pillChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 9,
    backgroundColor: "#1B1B22",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  pillChipActive: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
  },
  pillChipText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  pillChipTextActive: {
    color: "#0A0A0D",
    fontFamily: "Inter_600SemiBold",
  },
  catDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modeSegment: {
    flexDirection: "row",
    backgroundColor: "#0E0E12",
    borderRadius: 10,
    padding: 3,
    gap: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  segmentBtn: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    backgroundColor: "#23232C",
  },
  segmentText: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  segmentTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
  },
  advancedToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.07)",
  },
  advancedToggleText: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  advancedBody: {
    gap: 10,
    paddingTop: 4,
  },
  rotRow: {
    flexDirection: "row",
    gap: 5,
    flexWrap: "wrap",
  },
  orderRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  smallChip: {
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 8,
    backgroundColor: "#1D1D24",
    alignItems: "center",
    justifyContent: "center",
  },
  smallChipActive: {
    backgroundColor: "#FFFFFF",
  },
  smallChipText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  smallChipTextActive: {
    color: "#0A0A0D",
    fontFamily: "Inter_600SemiBold",
  },
  availBox: {
    alignItems: "center",
    gap: 4,
    paddingBottom: 2,
  },
  dimHint: {
    color: "rgba(255, 255, 255, 0.36)",
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
});
