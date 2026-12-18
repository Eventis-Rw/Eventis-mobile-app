import { Ionicons } from "@expo/vector-icons";
import React from "react";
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
  { value: "circle", label: "Circle" },
  { value: "square", label: "Square" },
  { value: "rectangle", label: "Rect" },
  { value: "pill", label: "Booth" },
  { value: "arc", label: "Row" },
];

const BOOK_MODES: ReadonlyArray<{ value: TableBookMode; label: string }> = [
  { value: "table", label: "Whole Table" },
  { value: "seat", label: "Per Seat" },
  { value: "variable", label: "Variable" },
];

function parseNum(raw: string, fallback: number): number {
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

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
  const isBlocked = item.availabilityStatus === "blocked";

  const applySeatPatch = (patch: Partial<VenueItem>) => {
    const merged: VenueItem = { ...item, ...patch };
    const nextSeatMap =
      merged.bookable && merged.seats > 0 && merged.kind !== "standing_zone"
        ? generateSeatsForItem(merged)
        : undefined;
    onUpdate({ ...patch, seatMap: nextSeatMap }, true);
  };

  const handlePickCategoryPreset = (preset: TicketCategoryPreset, name: string, defaultPrice: number, color: string) => {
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
      {/* Header + Quick Action Strip */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {selectedCount > 1 ? `${selectedCount} objects selected` : item.label}
          </Text>
          <Text style={styles.subtitle}>
            {item.kind.replace(/_/g, " ")} · {formatItemDimensions(item, dimensions)}
            {item.locked ? " · Locked" : ""}
            {item.groupId ? " · Grouped" : ""}
          </Text>
        </View>

        <View style={styles.quickIcons}>
          <Pressable
            onPress={onToggleLock}
            style={[styles.iconBtn, item.locked && styles.iconBtnActive]}
            accessibilityLabel={item.locked ? "Unlock object" : "Lock object"}
          >
            <Ionicons
              name={item.locked ? "lock-closed" : "lock-open-outline"}
              size={15}
              color={item.locked ? "#141108" : "#F5B82E"}
            />
          </Pressable>
          <Pressable onPress={onCopy} style={styles.iconBtn} accessibilityLabel="Copy object">
            <Ionicons name="clipboard-outline" size={15} color="#FFFFFF" />
          </Pressable>
          <Pressable onPress={onDuplicate} style={styles.iconBtn} accessibilityLabel="Duplicate object">
            <Ionicons name="copy-outline" size={15} color="#FFFFFF" />
          </Pressable>
          <Pressable onPress={onDelete} style={styles.deleteBtn} accessibilityLabel="Delete object">
            <Ionicons name="trash-outline" size={15} color="#FCA5A5" />
          </Pressable>
        </View>
      </View>

      {/* Layer Order + Grouping Strip */}
      <View style={styles.orderRow}>
        <Pressable onPress={() => onReorder("front")} style={styles.smallChip}>
          <Ionicons name="arrow-up-circle-outline" size={13} color="#CBD5E1" />
          <Text style={styles.smallChipText}>Front</Text>
        </Pressable>
        <Pressable onPress={() => onReorder("back")} style={styles.smallChip}>
          <Ionicons name="arrow-down-circle-outline" size={13} color="#CBD5E1" />
          <Text style={styles.smallChipText}>Back</Text>
        </Pressable>
        {selectedCount >= 2 && onGroup ? (
          <Pressable onPress={onGroup} style={styles.smallChip}>
            <Ionicons name="git-merge-outline" size={13} color="#F5B82E" />
            <Text style={[styles.smallChipText, { color: "#F5B82E" }]}>Group</Text>
          </Pressable>
        ) : null}
        {item.groupId && onUngroup ? (
          <Pressable onPress={onUngroup} style={styles.smallChip}>
            <Ionicons name="git-branch-outline" size={13} color="#38BDF8" />
            <Text style={[styles.smallChipText, { color: "#38BDF8" }]}>Ungroup</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Name & ID Code */}
      <View style={styles.fieldRow}>
        <View style={styles.field}>
          <Text style={styles.label}>Object Name</Text>
          <TextInput
            value={item.label}
            onChangeText={(label) => onUpdate({ label })}
            placeholder="e.g. VVIP-1"
            placeholderTextColor="rgba(255,255,255,0.35)"
            style={styles.input}
          />
        </View>
        <View style={[styles.field, { maxWidth: 112 }]}>
          <Text style={styles.label}>ID Number</Text>
          <TextInput
            value={item.code ?? ""}
            onChangeText={(code) => onUpdate({ code })}
            placeholder="T-01"
            placeholderTextColor="rgba(255,255,255,0.35)"
            style={styles.input}
          />
        </View>
      </View>

      {/* Position (X / Y) & Dimensions (W / H) */}
      <View style={styles.fieldRow}>
        <View style={styles.field}>
          <Text style={styles.label}>X (%)</Text>
          <TextInput
            value={String(Math.round(item.x))}
            onChangeText={(v) =>
              onUpdate({ x: Math.max(2, Math.min(98, parseNum(v, item.x))) })
            }
            keyboardType="number-pad"
            style={styles.input}
          />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Y (%)</Text>
          <TextInput
            value={String(Math.round(item.y))}
            onChangeText={(v) =>
              onUpdate({ y: Math.max(2, Math.min(98, parseNum(v, item.y))) })
            }
            keyboardType="number-pad"
            style={styles.input}
          />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Width</Text>
          <TextInput
            value={String(Math.round(item.width))}
            onChangeText={(v) =>
              applySeatPatch({ width: Math.max(4, Math.min(88, parseNum(v, item.width))) })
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
              applySeatPatch({ height: Math.max(3, Math.min(72, parseNum(v, item.height))) })
            }
            keyboardType="number-pad"
            style={styles.input}
          />
        </View>
      </View>

      {/* Rotation & Elevation */}
      <View style={styles.fieldRow}>
        <View style={{ flex: 1.4, gap: 5 }}>
          <Text style={styles.label}>Rotation ({Math.round(item.rotation ?? 0)}°)</Text>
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

        <View style={{ flex: 1, gap: 5 }}>
          <Text style={styles.label}>3D Level</Text>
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
                  <Text style={[styles.smallChipText, active && styles.smallChipTextActive]}>
                    L{lvl}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* Shape Selector */}
      <View style={{ gap: 5 }}>
        <Text style={styles.label}>Shape</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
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

      {/* Bookable Object Settings: Chairs, Capacity, Booking Method, Ticket Category, Price & Availability */}
      {item.bookable ? (
        <>
          <View style={styles.divider} />

          {/* Booking Method */}
          <View style={{ gap: 5 }}>
            <Text style={styles.label}>Booking Method</Text>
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
                        minOccupancy: m.value === "variable" ? Math.max(1, item.minOccupancy ?? 2) : undefined,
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
          </View>

          {/* Chairs / Capacity / Min Occupancy + Price */}
          <View style={styles.fieldRow}>
            <View style={styles.field}>
              <Text style={styles.label}>
                {item.kind === "standing_zone" ? "Max Capacity" : "Chairs / Seats"}
              </Text>
              <TextInput
                value={String(item.seats)}
                onChangeText={(v) => {
                  const seats = Math.max(1, Math.min(2000, Math.round(parseNum(v, 1))));
                  applySeatPatch({ seats });
                }}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>

            {item.bookMode === "variable" ? (
              <View style={styles.field}>
                <Text style={styles.label}>Min Guests</Text>
                <TextInput
                  value={String(item.minOccupancy ?? 1)}
                  onChangeText={(v) => {
                    const minOcc = Math.max(1, Math.min(item.seats, Math.round(parseNum(v, 1))));
                    onUpdate({ minOccupancy: minOcc });
                  }}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
            ) : null}

            <View style={[styles.field, { flex: 1.4 }]}>
              <Text style={styles.label}>
                Price ({item.currency}) / {item.bookMode === "table" ? "Table" : "Seat"}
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

          {/* Ticket Category Picker (Linked Event Tiers + Standard Presets) */}
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Ticket Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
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

          {/* Section Name & Availability Toggle */}
          <View style={styles.fieldRow}>
            <View style={[styles.field, { flex: 1.3 }]}>
              <Text style={styles.label}>Venue Section</Text>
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
                placeholder="e.g. VVIP Wing, Balcony"
                placeholderTextColor="rgba(255,255,255,0.35)"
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
                trackColor={{ false: "rgba(239,68,68,0.4)", true: "#22C55E" }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>
        </>
      ) : null}

      {/* Description / Perks */}
      <View style={styles.field}>
        <Text style={styles.label}>Description / Perks</Text>
        <TextInput
          value={item.description ?? item.perk ?? ""}
          onChangeText={(text) => onUpdate({ description: text, perk: text })}
          placeholder="e.g. Stage-front booth · includes 1 complimentary bottle"
          placeholderTextColor="rgba(255,255,255,0.35)"
          style={styles.input}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    padding: 14,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    gap: 11,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  subtitle: {
    color: "rgba(255,255,255,0.52)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    textTransform: "capitalize",
  },
  quickIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.07)",
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnActive: {
    backgroundColor: "#F5B82E",
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  orderRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  smallChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    height: 28,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  smallChipActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  smallChipText: {
    color: "#E2E8F0",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  smallChipTextActive: {
    color: "#141108",
  },
  fieldRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-end",
  },
  field: {
    flex: 1,
    gap: 5,
  },
  label: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 38,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: "#0E0E12",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  rotRow: {
    flexDirection: "row",
    gap: 5,
    flexWrap: "wrap",
  },
  chipRow: {
    gap: 6,
    paddingVertical: 1,
  },
  pillChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: 999,
    backgroundColor: "#0E0E12",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  pillChipActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  pillChipText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  pillChipTextActive: {
    color: "#F5B82E",
  },
  catDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.10)",
    marginVertical: 2,
  },
  modeSegment: {
    flexDirection: "row",
    borderRadius: 10,
    padding: 3,
    backgroundColor: "#0E0E12",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    backgroundColor: "#F5B82E",
  },
  segmentText: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  segmentTextActive: {
    color: "#141108",
  },
  availBox: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    gap: 4,
  },
});
