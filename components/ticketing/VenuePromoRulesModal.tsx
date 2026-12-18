import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import type {
  TicketCategoryPreset,
  VenueItem,
  VenueLayout,
  VenuePromoPricingRule,
} from "@/types/venue";
import { hapticLight, hapticTick } from "@/utils/haptics";

interface VenuePromoRulesModalProps {
  visible: boolean;
  layout: VenueLayout;
  selectedIds: string[];
  onClose: () => void;
  onChangeRules: (nextRules: VenuePromoPricingRule[]) => void;
}

const PROMO_PRESETS: ReadonlyArray<{ preset: TicketCategoryPreset; label: string }> = [
  { preset: "early_bird", label: "Early Bird" },
  { preset: "student", label: "Student" },
  { preset: "group", label: "Group" },
  { preset: "corporate", label: "Corporate" },
  { preset: "custom", label: "Promo" },
];

/**
 * Organizer UI for assigning Early Bird & promotional pricing rules directly to
 * selected physical tables, seats, or venue sections without duplicating the layout.
 */
export function VenuePromoRulesModal({
  visible,
  layout,
  selectedIds,
  onClose,
  onChangeRules,
}: VenuePromoRulesModalProps) {
  const rules = layout.promoPricingRules ?? [];
  const selectedBookable: VenueItem[] = layout.items.filter(
    (i) => i.bookable && selectedIds.includes(i.id),
  );
  const availableSections = Array.from(
    new Map(
      layout.items
        .filter((i) => i.bookable && i.sectionId && i.sectionName)
        .map((i) => [i.sectionId!, i.sectionName!]),
    ).entries(),
  );

  const [name, setName] = useState("Early Bird");
  const [preset, setPreset] = useState<TicketCategoryPreset>("early_bird");
  const [price, setPrice] = useState("6000");
  const [maxQuantity, setMaxQuantity] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [targetScope, setTargetScope] = useState<"selected" | "section">(
    selectedBookable.length > 0 ? "selected" : "section",
  );
  const [pickedSectionId, setPickedSectionId] = useState<string>(
    availableSections[0]?.[0] ?? "",
  );
  const [error, setError] = useState<string | null>(null);

  const currency = layout.items.find((i) => i.currency)?.currency || "RWF";

  const handleAddRule = () => {
    const numPrice = Math.max(0, Math.round(Number(price.replace(/[\s,]/g, "")) || 0));
    if (!name.trim()) {
      setError("Enter a promotional pricing name (e.g. Early Bird VIP).");
      return;
    }
    if (numPrice <= 0) {
      setError("Enter a valid promotional price greater than 0.");
      return;
    }

    const targetItemIds =
      targetScope === "selected" ? selectedBookable.map((i) => i.id) : undefined;
    const targetSectionIds =
      targetScope === "section" && pickedSectionId ? [pickedSectionId] : undefined;

    if ((!targetItemIds || targetItemIds.length === 0) && (!targetSectionIds || targetSectionIds.length === 0)) {
      setError(
        targetScope === "selected"
          ? "Select at least one bookable table/row on the canvas first, or switch to a Section target."
          : "Assign a section name to at least one table/zone first, or target selected objects.",
      );
      return;
    }

    hapticLight();
    setError(null);
    const capNum = Number(maxQuantity.replace(/[\s,]/g, "")) || 0;
    const nextRule: VenuePromoPricingRule = {
      id: `promo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: name.trim(),
      categoryPreset: preset,
      price: numPrice,
      currency,
      startsAt: startsAt.trim() || undefined,
      endsAt: endsAt.trim() || undefined,
      maxQuantity: capNum > 0 ? Math.round(capNum) : undefined,
      soldQuantity: 0,
      targetItemIds,
      targetSectionIds,
      active: true,
    };
    onChangeRules([nextRule, ...rules]);
    setName("Early Bird");
    setMaxQuantity("");
  };

  const handleToggleRule = (id: string) => {
    hapticTick();
    onChangeRules(rules.map((r) => (r.id === id ? { ...r, active: !r.active } : r)));
  };

  const handleDeleteRule = (id: string) => {
    hapticTick();
    onChangeRules(rules.filter((r) => r.id !== id));
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>PROMOTIONAL PRICING OVERLAYS</Text>
              <Text style={styles.title}>Early Bird & Section Promos</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close promo rules">
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Text style={styles.helper}>
              Assign Early Bird or promotional pricing directly to selected physical tables, rows, or venue sections — no duplicate floor plan required.
            </Text>

            {/* New Rule Form */}
            <View style={styles.formCard}>
              <Text style={styles.sectionTitle}>Create Promotional Rule</Text>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {PROMO_PRESETS.map((p) => {
                  const active = preset === p.preset;
                  return (
                    <Pressable
                      key={p.preset}
                      onPress={() => {
                        hapticTick();
                        setPreset(p.preset);
                        setName(p.label);
                      }}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.row}>
                <View style={{ flex: 1.3, gap: 4 }}>
                  <Text style={styles.label}>Promo Name</Text>
                  <TextInput
                    value={name}
                    onChangeText={setName}
                    placeholder="e.g. Early Bird Front Row"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.label}>Promo Price ({currency})</Text>
                  <TextInput
                    value={price}
                    onChangeText={setPrice}
                    keyboardType="number-pad"
                    placeholder="6000"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.input}
                  />
                </View>
              </View>

              {/* Target Scope */}
              <View style={styles.scopeRow}>
                <Pressable
                  onPress={() => {
                    hapticTick();
                    setTargetScope("selected");
                  }}
                  style={[styles.scopeBtn, targetScope === "selected" && styles.scopeBtnActive]}
                >
                  <Text
                    style={[
                      styles.scopeText,
                      targetScope === "selected" && styles.scopeTextActive,
                    ]}
                  >
                    Selected Objects ({selectedBookable.length})
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    hapticTick();
                    setTargetScope("section");
                  }}
                  style={[styles.scopeBtn, targetScope === "section" && styles.scopeBtnActive]}
                >
                  <Text
                    style={[
                      styles.scopeText,
                      targetScope === "section" && styles.scopeTextActive,
                    ]}
                  >
                    Venue Section ({availableSections.length})
                  </Text>
                </Pressable>
              </View>

              {targetScope === "section" && availableSections.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {availableSections.map(([secId, secName]) => {
                    const active = pickedSectionId === secId;
                    return (
                      <Pressable
                        key={secId}
                        onPress={() => {
                          hapticTick();
                          setPickedSectionId(secId);
                        }}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {secName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              <View style={styles.row}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.label}>Max Promo Qty</Text>
                  <TextInput
                    value={maxQuantity}
                    onChangeText={setMaxQuantity}
                    keyboardType="number-pad"
                    placeholder="Unlimited"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.label}>Start (Optional)</Text>
                  <TextInput
                    value={startsAt}
                    onChangeText={setStartsAt}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.label}>End (Optional)</Text>
                  <TextInput
                    value={endsAt}
                    onChangeText={setEndsAt}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.input}
                  />
                </View>
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Pressable onPress={handleAddRule} style={styles.addBtn}>
                <Ionicons name="pricetag-outline" size={14} color="#141108" />
                <Text style={styles.addBtnText}>Add Promotional Rule</Text>
              </Pressable>
            </View>

            {/* Active / Saved Promo Rules List */}
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionTitle}>
                Active & Saved Rules ({rules.length})
              </Text>
              {rules.length === 0 ? (
                <Text style={styles.emptyText}>
                  No promotional rules configured yet. Standard table/seat prices apply.
                </Text>
              ) : (
                rules.map((rule) => {
                  const targetSummary = rule.targetItemIds?.length
                    ? `${rule.targetItemIds.length} selected object(s)`
                    : rule.targetSectionIds?.length
                      ? `Section: ${rule.targetSectionIds
                          .map((sid) => availableSections.find(([id]) => id === sid)?.[1] ?? sid)
                          .join(", ")}`
                      : "Custom target";
                  return (
                    <View key={rule.id} style={styles.ruleCard}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.ruleName}>
                          {rule.name} · {rule.currency} {rule.price.toLocaleString()}
                        </Text>
                        <Text style={styles.ruleMeta}>
                          {targetSummary}
                          {rule.maxQuantity ? ` · Limit ${rule.maxQuantity}` : ""}
                          {rule.endsAt ? ` · Ends ${rule.endsAt}` : ""}
                        </Text>
                      </View>
                      <Switch
                        value={rule.active}
                        onValueChange={() => handleToggleRule(rule.id)}
                        trackColor={{ false: "rgba(255,255,255,0.14)", true: "#22C55E" }}
                        thumbColor="#FFFFFF"
                      />
                      <Pressable
                        onPress={() => handleDeleteRule(rule.id)}
                        hitSlop={8}
                        accessibilityLabel={`Delete ${rule.name}`}
                      >
                        <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.74)",
    justifyContent: "flex-end",
  },
  sheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: "#111116",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  eyebrow: {
    color: "#38BDF8",
    fontSize: 10,
    letterSpacing: 0.9,
    fontFamily: "Inter_700Bold",
  },
  title: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  body: {
    gap: 14,
    paddingBottom: 24,
  },
  helper: {
    color: "rgba(255,255,255,0.62)",
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  formCard: {
    borderRadius: 16,
    padding: 13,
    backgroundColor: "#17171D",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    gap: 10,
  },
  sectionTitle: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  chipRow: {
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    height: 29,
    borderRadius: 999,
    backgroundColor: "#0E0E13",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  chipActive: {
    backgroundColor: "rgba(56, 189, 248, 0.16)",
    borderColor: "#38BDF8",
  },
  chipText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  chipTextActive: {
    color: "#38BDF8",
  },
  row: {
    flexDirection: "row",
    gap: 8,
  },
  label: {
    color: "rgba(255,255,255,0.56)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  input: {
    height: 38,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: "#0E0E13",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  scopeRow: {
    flexDirection: "row",
    gap: 8,
  },
  scopeBtn: {
    flex: 1,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#0E0E13",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  scopeBtnActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  scopeText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  scopeTextActive: {
    color: "#F5B82E",
  },
  errorText: {
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 40,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  addBtnText: {
    color: "#141108",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  emptyText: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  ruleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: 13,
    backgroundColor: "#17171D",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
  },
  ruleName: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  ruleMeta: {
    color: "rgba(255,255,255,0.56)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
});
