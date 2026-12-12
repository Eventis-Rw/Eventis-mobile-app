import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  createTemplateLayout,
  createVenueItemId,
  getEventVenueLayout,
  isBookableKind,
  listSavedVenueTemplates,
  readDraftVenueLayout,
  saveDraftVenueLayout,
  saveEventVenueLayout,
  saveReusableVenueTemplate,
  summarizeVenueLayout,
  VENUE_TEMPLATE_META,
  type SavedVenueTemplate,
  type TableBookMode,
  type VenueItem,
  type VenueItemKind,
  type VenueLayout,
  type VenueTemplateId,
} from "@/services/venueLayoutService";
import { hapticLight, hapticRefreshDone, hapticTick } from "@/utils/haptics";

const ADD_PALETTE: ReadonlyArray<{
  kind: VenueItemKind;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
}> = [
  { kind: "round_table", label: "Table", icon: "ellipse-outline" },
  { kind: "vip_booth", label: "VIP Booth", icon: "diamond-outline" },
  { kind: "standing_zone", label: "Zone", icon: "expand-outline" },
  { kind: "stage", label: "Stage", icon: "mic-outline" },
  { kind: "bar", label: "Bar", icon: "wine-outline" },
  { kind: "entrance", label: "Entry", icon: "enter-outline" },
];

export default function VenueBuilderScreen() {
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { user } = useAuth();

  const [layout, setLayout] = useState<VenueLayout>(() =>
    createTemplateLayout("club_vip", eventId || "draft"),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedVenueTemplate[]>([]);
  const [templateSavedNotice, setTemplateSavedNotice] = useState(false);

  // Hydrate draft or existing event layout + org saved reusable templates
  useEffect(() => {
    let active = true;
    (async () => {
      const existing =
        (await readDraftVenueLayout()) ??
        (eventId ? await getEventVenueLayout(eventId) : null);
      if (active && existing) {
        setLayout(existing);
        setSelectedId(existing.items.find((i) => i.bookable)?.id ?? null);
      } else if (active) {
        setSelectedId("vvip_1");
      }
      if (user?.id) {
        const templates = await listSavedVenueTemplates(user.id);
        if (active) setSavedTemplates(templates);
      }
    })();
    return () => {
      active = false;
    };
  }, [eventId, user?.id]);

  const selectedItem = useMemo(
    () => layout.items.find((i) => i.id === selectedId) ?? null,
    [layout.items, selectedId],
  );

  const summary = useMemo(() => summarizeVenueLayout(layout), [layout]);

  const applyTemplate = (templateId: VenueTemplateId) => {
    hapticTick();
    const next = createTemplateLayout(templateId, eventId || "draft");
    setLayout(next);
    setSelectedId(next.items.find((i) => i.bookable)?.id ?? null);
  };

  const applySavedTemplate = (tpl: SavedVenueTemplate) => {
    hapticTick();
    const next: VenueLayout = {
      eventId: eventId || "draft",
      name: tpl.name,
      templateId: tpl.templateId,
      aspectRatio: tpl.aspectRatio,
      items: tpl.items.map((item) => ({ ...item, soldSeats: 0 })),
      updatedAt: new Date().toISOString(),
    };
    setLayout(next);
    setSelectedId(next.items.find((i) => i.bookable)?.id ?? null);
  };

  const moveItem = (id: string, x: number, y: number) => {
    setLayout((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, x, y } : item)),
    }));
  };

  const updateSelected = (patch: Partial<VenueItem>) => {
    if (!selectedId) return;
    setLayout((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === selectedId ? { ...item, ...patch } : item,
      ),
    }));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    hapticTick();
    setLayout((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== selectedId),
    }));
    setSelectedId(null);
  };

  const addItem = (kind: VenueItemKind) => {
    hapticLight();
    const countOfKind = layout.items.filter((i) => i.kind === kind).length + 1;
    const bookable = isBookableKind(kind);
    const defaults: Record<
      VenueItemKind,
      Pick<VenueItem, "label" | "width" | "height" | "seats" | "price" | "bookMode" | "elevation">
    > = {
      round_table: {
        label: `T-${countOfKind}`,
        width: 14,
        height: 14,
        seats: 6,
        price: 120000,
        bookMode: "table",
        elevation: 1,
      },
      vip_booth: {
        label: `VIP-${countOfKind}`,
        width: 20,
        height: 12,
        seats: 6,
        price: 250000,
        bookMode: "table",
        elevation: 1,
      },
      standing_zone: {
        label: `ZONE ${countOfKind}`,
        width: 34,
        height: 14,
        seats: 50,
        price: 15000,
        bookMode: "seat",
        elevation: 0,
      },
      stage: {
        label: "STAGE",
        width: 48,
        height: 12,
        seats: 0,
        price: 0,
        bookMode: "seat",
        elevation: 2,
      },
      dj_booth: {
        label: "DJ BOOTH",
        width: 34,
        height: 11,
        seats: 0,
        price: 0,
        bookMode: "seat",
        elevation: 2,
      },
      bar: {
        label: "BAR",
        width: 20,
        height: 10,
        seats: 0,
        price: 0,
        bookMode: "seat",
        elevation: 1,
      },
      dance_floor: {
        label: "DANCE FLOOR",
        width: 34,
        height: 20,
        seats: 0,
        price: 0,
        bookMode: "seat",
        elevation: 0,
      },
      entrance: {
        label: "ENTRY",
        width: 20,
        height: 9,
        seats: 0,
        price: 0,
        bookMode: "seat",
        elevation: 0,
      },
    };
    const spec = defaults[kind];
    const nextItem: VenueItem = {
      id: createVenueItemId(kind),
      kind,
      label: spec.label,
      x: 50,
      y: 50,
      width: spec.width,
      height: spec.height,
      bookable,
      seats: spec.seats,
      soldSeats: 0,
      price: spec.price,
      currency: "RWF",
      bookMode: spec.bookMode,
      elevation: spec.elevation,
    };
    setLayout((prev) => ({ ...prev, items: [...prev.items, nextItem] }));
    setSelectedId(nextItem.id);
  };

  const handleSaveReusable = async () => {
    if (!user?.id) return;
    hapticRefreshDone();
    const saved = await saveReusableVenueTemplate(user.id, layout.name, layout);
    setSavedTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
    setTemplateSavedNotice(true);
    setTimeout(() => setTemplateSavedNotice(false), 2400);
  };

  const handleSaveRoom = async () => {
    hapticRefreshDone();
    await saveDraftVenueLayout(layout);
    if (eventId && eventId !== "draft") {
      await saveEventVenueLayout({ ...layout, eventId });
    }
    router.back();
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <EventisHeader
        title="Room & Tables"
        align="center"
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={() => void handleSaveRoom()}
            style={({ pressed }) => [styles.saveBtn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Text style={styles.saveBtnText}>Save</Text>
          </Pressable>
        }
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 20) + 32 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Room Name + Save Reusable Venue */}
        <View style={styles.nameRow}>
          <TextInput
            value={layout.name}
            onChangeText={(name) => setLayout((prev) => ({ ...prev, name }))}
            placeholder="Venue room name (e.g. Kigali Lounge VIP)"
            placeholderTextColor="rgba(255,255,255,0.4)"
            style={styles.roomNameInput}
          />
          {user ? (
            <Pressable
              onPress={() => void handleSaveReusable()}
              style={({ pressed }) => [styles.reuseBtn, pressed && { opacity: 0.78 }]}
              accessibilityRole="button"
            >
              <Ionicons
                name={templateSavedNotice ? "checkmark" : "bookmark-outline"}
                size={14}
                color="#F5B82E"
              />
              <Text style={styles.reuseBtnText}>
                {templateSavedNotice ? "Saved" : "Reuse"}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Template Picker Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.templateStrip}
        >
          {savedTemplates.map((tpl) => (
            <Pressable
              key={tpl.id}
              onPress={() => applySavedTemplate(tpl)}
              style={styles.savedTplPill}
            >
              <Ionicons name="folder-outline" size={13} color="#F5B82E" />
              <Text style={styles.savedTplText}>{tpl.name}</Text>
            </Pressable>
          ))}
          {VENUE_TEMPLATE_META.map((tpl) => {
            const active = layout.templateId === tpl.id;
            return (
              <Pressable
                key={tpl.id}
                onPress={() => applyTemplate(tpl.id)}
                style={[styles.tplPill, active && styles.tplPillActive]}
              >
                <Text style={[styles.tplPillText, active && styles.tplPillTextActive]}>
                  {tpl.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Interactive 2D / 3D Architectural Canvas */}
        <VenueMapCanvas
          layout={layout}
          mode="edit"
          selectedId={selectedId}
          onSelectItem={(item) => setSelectedId(item.id)}
          onMoveItem={moveItem}
          height={320}
        />

        {/* Room Summary Bar */}
        <View style={styles.summaryStrip}>
          <Text style={styles.summaryText}>
            {summary.totalBookable} bookable{" "}
            {summary.totalBookable === 1 ? "table/zone" : "tables & zones"} ·{" "}
            {summary.totalSeats} total seats
            {summary.lowestPrice
              ? ` · From RWF ${summary.lowestPrice.toLocaleString()}`
              : ""}
          </Text>
        </View>

        {/* Quick-Add Objects Row */}
        <View style={styles.sectionBlock}>
          <Text style={styles.eyebrow}>ADD TO ROOM</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.addRow}
          >
            {ADD_PALETTE.map((entry) => (
              <Pressable
                key={entry.kind}
                onPress={() => addItem(entry.kind)}
                style={({ pressed }) => [styles.addChip, pressed && { opacity: 0.78 }]}
                accessibilityRole="button"
              >
                <Ionicons
                  name={entry.icon}
                  size={14}
                  color="#F5B82E"
                />
                <Text style={styles.addChipText}>+ {entry.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* Selected Object Inspector */}
        {selectedItem ? (
          <View style={styles.inspector}>
            <View style={styles.inspectorTop}>
              <Text style={styles.eyebrow}>
                SELECTED · {selectedItem.kind.replace("_", " ").toUpperCase()}
              </Text>
              <Pressable
                onPress={deleteSelected}
                hitSlop={8}
                style={styles.deleteBtn}
                accessibilityRole="button"
              >
                <Ionicons name="trash-outline" size={14} color="#FCA5A5" />
                <Text style={styles.deleteBtnText}>Remove</Text>
              </Pressable>
            </View>

            <View style={styles.inspectorRow}>
              <View style={[styles.fieldCol, { flex: 1.2 }]}>
                <Text style={styles.fieldLabel}>Label</Text>
                <TextInput
                  value={selectedItem.label}
                  onChangeText={(label) => updateSelected({ label })}
                  placeholder="e.g. VIP-1"
                  placeholderTextColor="rgba(255,255,255,0.35)"
                  style={styles.fieldInput}
                />
              </View>

              {selectedItem.bookable ? (
                <View style={[styles.fieldCol, { flex: 0.8 }]}>
                  <Text style={styles.fieldLabel}>Seats</Text>
                  <TextInput
                    value={String(selectedItem.seats || "")}
                    onChangeText={(v) =>
                      updateSelected({ seats: Math.max(1, Number(v.replace(/\D/g, "")) || 1) })
                    }
                    keyboardType="number-pad"
                    style={styles.fieldInput}
                  />
                </View>
              ) : null}
            </View>

            {selectedItem.bookable ? (
              <>
                <View style={styles.inspectorRow}>
                  <View style={[styles.fieldCol, { flex: 1 }]}>
                    <Text style={styles.fieldLabel}>
                      Price (RWF · {selectedItem.bookMode === "table" ? "Whole table" : "Per seat"})
                    </Text>
                    <TextInput
                      value={selectedItem.price > 0 ? String(selectedItem.price) : ""}
                      onChangeText={(v) =>
                        updateSelected({ price: Number(v.replace(/\D/g, "")) || 0 })
                      }
                      placeholder="150000"
                      placeholderTextColor="rgba(255,255,255,0.35)"
                      keyboardType="number-pad"
                      style={styles.fieldInput}
                    />
                  </View>
                </View>

                <View style={styles.bookModeRow}>
                  {(
                    [
                      { mode: "table" as TableBookMode, label: "Sell whole table" },
                      { mode: "seat" as TableBookMode, label: "Sell per seat" },
                    ] as const
                  ).map((opt) => {
                    const active = selectedItem.bookMode === opt.mode;
                    return (
                      <Pressable
                        key={opt.mode}
                        onPress={() => {
                          hapticTick();
                          updateSelected({ bookMode: opt.mode });
                        }}
                        style={[styles.bookModePill, active && styles.bookModePillActive]}
                      >
                        <Text
                          style={[
                            styles.bookModeText,
                            active && styles.bookModeTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.fieldCol}>
                  <Text style={styles.fieldLabel}>Perk / Location note (optional)</Text>
                  <TextInput
                    value={selectedItem.perk ?? ""}
                    onChangeText={(perk) => updateSelected({ perk })}
                    placeholder="e.g. Front stage view · 1 bottle included"
                    placeholderTextColor="rgba(255,255,255,0.35)"
                    style={styles.fieldInput}
                  />
                </View>
              </>
            ) : null}
          </View>
        ) : (
          <Text style={styles.tapHint}>
            Tap any table, booth, zone, or stage on the map to edit or drag it.
          </Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#08080A" },
  saveBtn: {
    paddingHorizontal: 15,
    height: 34,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: {
    color: "#141108",
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
  },
  content: {
    padding: 16,
    gap: 14,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  roomNameInput: {
    flex: 1,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  reuseBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 44,
    paddingHorizontal: 13,
    borderRadius: 14,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.32)",
  },
  reuseBtnText: {
    color: "#F5B82E",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  templateStrip: {
    flexDirection: "row",
    gap: 8,
  },
  savedTplPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
  },
  savedTplText: {
    color: "#F5B82E",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  tplPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
  },
  tplPillActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  tplPillText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  tplPillTextActive: {
    color: "#141108",
    fontFamily: "Inter_700Bold",
  },
  summaryStrip: {
    alignItems: "center",
  },
  summaryText: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  sectionBlock: {
    gap: 8,
  },
  eyebrow: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 11,
    letterSpacing: 1,
    fontFamily: "Inter_700Bold",
  },
  addRow: {
    flexDirection: "row",
    gap: 8,
  },
  addChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  addChipText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  inspector: {
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.12)",
    gap: 12,
  },
  inspectorTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  deleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(239, 68, 68, 0.14)",
  },
  deleteBtnText: {
    color: "#FCA5A5",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  inspectorRow: {
    flexDirection: "row",
    gap: 10,
  },
  fieldCol: {
    gap: 5,
  },
  fieldLabel: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  fieldInput: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  bookModeRow: {
    flexDirection: "row",
    gap: 8,
  },
  bookModePill: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  bookModePillActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  bookModeText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  bookModeTextActive: {
    color: "#F5B82E",
    fontFamily: "Inter_700Bold",
  },
  tapHint: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 14,
    fontFamily: "Inter_400Regular",
  },
});
