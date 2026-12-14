import { Ionicons } from "@expo/vector-icons";
import React from "react";
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import type { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  createTierId,
  type TicketingMode,
  type TicketTier,
} from "@/services/ticketingService";
import { hapticLight, hapticTick } from "@/utils/haptics";

export interface EditableTier {
  id: string;
  name: string;
  price: string;
  capacity: string;
  description: string;
}

export function tiersToEditable(tiers: TicketTier[]): EditableTier[] {
  return tiers.map((t) => ({
    id: t.id,
    name: t.name,
    price: t.price > 0 ? String(t.price) : "",
    capacity: t.capacity && t.capacity > 0 ? String(t.capacity) : "",
    description: t.description ?? "",
  }));
}

export function editableToTiers(
  rows: EditableTier[],
  requiresApproval: boolean,
  currency = "RWF",
): TicketTier[] {
  return rows
    .map((r) => {
      const priceNum = Number(r.price.replace(/[\s,]/g, "")) || 0;
      const capNum = Number(r.capacity.replace(/[\s,]/g, "")) || 0;
      return {
        id: r.id,
        name: r.name.trim() || "General Admission",
        description: r.description.trim() || undefined,
        price: Math.max(0, Math.round(priceNum)),
        currency,
        capacity: capNum > 0 ? Math.round(capNum) : undefined,
        soldCount: 0,
        requiresApproval,
        perOrderMax: 10,
      };
    })
    .filter((t) => t.name.length > 0);
}

const TIER_PRESETS: ReadonlyArray<{
  name: string;
  price: string;
  description: string;
}> = [
  { name: "Early Bird", price: "5000", description: "Limited discounted early access" },
  { name: "General Admission", price: "10000", description: "Standard event access & QR pass" },
  { name: "VIP Pass", price: "25000", description: "Priority entry & reserved lounge" },
  { name: "VIP Table (4)", price: "120000", description: "Reserved table for 4 guests" },
];

export function TicketTierBuilder({
  isPaid,
  ticketingMode,
  onChangeMode,
  rsvpEnabled,
  onChangeRsvpEnabled,
  requiresApproval,
  onChangeRequiresApproval,
  tiers,
  onChangeTiers,
  websiteUrl,
  onChangeWebsiteUrl,
  legacyPrice,
  onChangeLegacyPrice,
  palette,
}: {
  isPaid: boolean;
  ticketingMode: TicketingMode;
  onChangeMode: (mode: TicketingMode) => void;
  rsvpEnabled: boolean;
  onChangeRsvpEnabled: (v: boolean) => void;
  requiresApproval: boolean;
  onChangeRequiresApproval: (v: boolean) => void;
  tiers: EditableTier[];
  onChangeTiers: (next: EditableTier[]) => void;
  websiteUrl: string;
  onChangeWebsiteUrl: (v: string) => void;
  legacyPrice: string;
  onChangeLegacyPrice: (v: string) => void;
  palette: ReturnType<typeof useOrganiserPalette>;
}) {
  const updateTier = (id: string, patch: Partial<EditableTier>) => {
    onChangeTiers(tiers.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const removeTier = (id: string) => {
    if (tiers.length <= 1) return;
    hapticTick();
    onChangeTiers(tiers.filter((t) => t.id !== id));
  };

  const addPresetTier = (preset?: (typeof TIER_PRESETS)[number]) => {
    hapticLight();
    onChangeTiers([
      ...tiers,
      {
        id: createTierId(),
        name: preset?.name ?? "",
        price: preset?.price ?? "",
        capacity: "",
        description: preset?.description ?? "",
      },
    ]);
  };

  const existingNames = new Set(tiers.map((t) => t.name.trim().toLowerCase()));
  const availablePresets = TIER_PRESETS.filter(
    (p) => !existingNames.has(p.name.toLowerCase()),
  );

  // Free event RSVP controls (instant QR pass — zero manual approval overhead)
  if (!isPaid) {
    return (
      <View style={styles.stack}>
        <View style={[styles.toggleRow, { borderColor: palette.line }]}>
          <View style={styles.toggleCopy}>
            <Text style={[styles.toggleTitle, { color: palette.text }]}>
              RSVP & QR pass
            </Text>
            <Text style={[styles.toggleSub, { color: palette.muted }]}>
              Guests reserve a free spot in 1 tap and get an instant scannable door pass.
            </Text>
          </View>
          <Switch
            value={rsvpEnabled}
            onValueChange={(v) => {
              hapticTick();
              onChangeRsvpEnabled(v);
            }}
            trackColor={{ false: "rgba(255,255,255,0.14)", true: "#F5B82E" }}
            thumbColor={rsvpEnabled ? "#141108" : "#F4F4F5"}
          />
        </View>
      </View>
    );
  }

  const parsedPrices = tiers
    .map((t) => Number(t.price.replace(/[\s,]/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);
  const startingPrice = parsedPrices.length ? Math.min(...parsedPrices) : null;

  return (
    <View style={styles.stack}>
      {/* Mode selector: Sell on Eventis vs External link */}
      <View style={styles.modeRow}>
        {(
          [
            {
              mode: "in_app" as const,
              label: "Sell on Eventis",
              sub: "MoMo, Airtel & Card · QR pass",
              icon: "qr-code-outline" as const,
            },
            {
              mode: "external" as const,
              label: "External link",
              sub: "Send guests to your website",
              icon: "open-outline" as const,
            },
          ]
        ).map((item) => {
          const active = ticketingMode === item.mode;
          return (
            <Pressable
              key={item.mode}
              onPress={() => {
                hapticTick();
                onChangeMode(item.mode);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              style={[
                styles.modeCard,
                {
                  backgroundColor: active
                    ? "rgba(245, 184, 46, 0.12)"
                    : palette.surfaceRaised,
                  borderColor: active ? "#F5B82E" : palette.line,
                },
              ]}
            >
              <Ionicons
                name={item.icon}
                size={17}
                color={active ? "#F5B82E" : palette.muted}
              />
              <Text
                style={[
                  styles.modeTitle,
                  { color: active ? "#FFFFFF" : palette.text },
                ]}
              >
                {item.label}
              </Text>
              <Text style={[styles.modeSub, { color: palette.muted }]} numberOfLines={2}>
                {item.sub}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {ticketingMode === "in_app" ? (
        <>
          <View style={styles.tiersHeader}>
            <Text style={[styles.tiersTitle, { color: palette.text }]}>
              Ticket tiers
            </Text>
            {startingPrice ? (
              <Text style={styles.startingBadge}>
                From RWF {startingPrice.toLocaleString()}
              </Text>
            ) : null}
          </View>

          {tiers.map((tier, idx) => (
            <View
              key={tier.id}
              style={[
                styles.tierCard,
                { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
              ]}
            >
              <View style={styles.tierTopRow}>
                <Text style={styles.tierIndex}>TIER {idx + 1}</Text>
                {tiers.length > 1 ? (
                  <Pressable
                    onPress={() => removeTier(tier.id)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${tier.name || `tier ${idx + 1}`}`}
                  >
                    <Ionicons name="trash-outline" size={16} color="#F87171" />
                  </Pressable>
                ) : null}
              </View>

              <TextInput
                value={tier.name}
                onChangeText={(v) => updateTier(tier.id, { name: v })}
                placeholder="Tier name (e.g. Early Bird, Regular, VIP)"
                placeholderTextColor={palette.muted}
                style={[styles.tierNameInput, { color: palette.text, borderColor: palette.line }]}
              />

              <View style={styles.tierNumberRow}>
                <View style={[styles.tierInputBox, { borderColor: palette.line }]}>
                  <Text style={[styles.tierPrefix, { color: palette.muted }]}>RWF</Text>
                  <TextInput
                    value={tier.price}
                    onChangeText={(v) => updateTier(tier.id, { price: v })}
                    placeholder="10000"
                    placeholderTextColor={palette.muted}
                    keyboardType="number-pad"
                    style={[styles.tierNumInput, { color: palette.text }]}
                  />
                </View>

                <View style={[styles.tierInputBox, { borderColor: palette.line }]}>
                  <Ionicons name="people-outline" size={14} color={palette.muted} />
                  <TextInput
                    value={tier.capacity}
                    onChangeText={(v) => updateTier(tier.id, { capacity: v })}
                    placeholder="Unlimited"
                    placeholderTextColor={palette.muted}
                    keyboardType="number-pad"
                    style={[styles.tierNumInput, { color: palette.text }]}
                  />
                </View>
              </View>

              <TextInput
                value={tier.description}
                onChangeText={(v) => updateTier(tier.id, { description: v })}
                placeholder="Perks or note (optional, e.g. Includes welcome drink)"
                placeholderTextColor={palette.muted}
                style={[styles.tierDescInput, { color: palette.text, borderColor: palette.line }]}
              />
            </View>
          ))}

          {/* Quick-add preset pills + Custom Tier button */}
          <View style={styles.presetRow}>
            {availablePresets.slice(0, 3).map((preset) => (
              <Pressable
                key={preset.name}
                onPress={() => addPresetTier(preset)}
                style={({ pressed }) => [
                  styles.presetChip,
                  {
                    borderColor: palette.line,
                    backgroundColor: palette.surfaceRaised,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={14} color="#F5B82E" />
                <Text style={[styles.presetText, { color: palette.text }]}>
                  {preset.name}
                </Text>
              </Pressable>
            ))}

            <Pressable
              onPress={() => addPresetTier()}
              style={({ pressed }) => [
                styles.presetChip,
                {
                  borderColor: "rgba(245, 184, 46, 0.42)",
                  backgroundColor: "rgba(245, 184, 46, 0.10)",
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
              accessibilityRole="button"
            >
              <Ionicons name="add-circle-outline" size={14} color="#F5B82E" />
              <Text style={[styles.presetText, { color: "#F5B82E" }]}>
                Custom tier
              </Text>
            </Pressable>
          </View>
        </>
      ) : (
        <View style={styles.stack}>
          <View style={styles.extField}>
            <Text style={[styles.extLabel, { color: palette.text }]}>
              Ticket price (RWF) <Text style={{ color: palette.muted, fontFamily: "Inter_400Regular" }}>(Optional)</Text>
            </Text>
            <View
              style={[
                styles.extInputWrap,
                { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
              ]}
            >
              <Text style={[styles.tierPrefix, { color: palette.muted }]}>RWF</Text>
              <TextInput
                style={[styles.extInput, { color: palette.text }]}
                placeholder="e.g. 5000"
                placeholderTextColor={palette.muted}
                value={legacyPrice}
                onChangeText={onChangeLegacyPrice}
                keyboardType="number-pad"
              />
            </View>
          </View>

          <View style={styles.extField}>
            <Text style={[styles.extLabel, { color: palette.text }]}>
              Ticket purchase link <Text style={{ color: "#F5B82E" }}>*</Text>
            </Text>
            <View
              style={[
                styles.extInputWrap,
                { backgroundColor: palette.surfaceRaised, borderColor: palette.line },
              ]}
            >
              <Ionicons name="globe-outline" size={17} color={palette.muted} />
              <TextInput
                style={[styles.extInput, { color: palette.text }]}
                placeholder="https://tickets.example.com/your-event"
                placeholderTextColor={palette.muted}
                value={websiteUrl}
                onChangeText={onChangeWebsiteUrl}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Ticket purchase link"
              />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  modeRow: { flexDirection: "row", gap: 10 },
  modeCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  modeTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    marginTop: 2,
  },
  modeSub: {
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: "Inter_400Regular",
  },
  tiersHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  tiersTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  startingBadge: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    color: "#F5B82E",
  },
  tierCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 9,
  },
  tierTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tierIndex: {
    fontSize: 10.5,
    letterSpacing: 0.9,
    fontFamily: "Inter_700Bold",
    color: "#F5B82E",
  },
  tierNameInput: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tierNumberRow: {
    flexDirection: "row",
    gap: 8,
  },
  tierInputBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    height: 42,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tierPrefix: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  tierNumInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    paddingVertical: 0,
  },
  tierDescInput: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  presetText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleCopy: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  toggleSub: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_400Regular",
  },
  extField: { gap: 6 },
  extLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  extInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  extInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
});
