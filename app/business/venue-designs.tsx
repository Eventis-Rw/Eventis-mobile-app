import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useOrganiserPalette } from "@/hooks/useOrganiserPalette";
import {
  createTemplateLayout,
  deleteSavedVenueTemplate,
  duplicateSavedVenueTemplate,
  instantiateEventLayoutFromTemplate,
  listSavedVenueTemplates,
  renameSavedVenueTemplate,
  saveDraftVenueLayout,
  saveReusableVenueTemplate,
  summarizeVenueLayout,
  VENUE_CATEGORY_META,
  VENUE_TEMPLATE_META,
  type SavedVenueTemplate,
  type VenueCategory,
  type VenueLayout,
  type VenueTemplateId,
} from "@/services/venueLayoutService";
import { hapticLight, hapticRefreshDone, hapticTick } from "@/utils/haptics";

export default function VenueDesignsScreen() {
  const { pickFor, eventId } = useLocalSearchParams<{
    pickFor?: string;
    eventId?: string;
  }>();
  const isPickerMode = pickFor === "create-event";
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const palette = useOrganiserPalette();
  const { user } = useAuth();

  const [savedDesigns, setSavedDesigns] = useState<SavedVenueTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<VenueCategory | "all">("all");
  const [previewLayout, setPreviewLayout] = useState<VenueLayout | null>(null);
  const [renamingTpl, setRenamingTpl] = useState<SavedVenueTemplate | null>(null);
  const [renameText, setRenameText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 2600);
  };

  const loadTemplates = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await listSavedVenueTemplates(user.id);
      setSavedDesigns(list);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      void loadTemplates();
    }, [loadTemplates]),
  );

  const filteredSaved = useMemo(() => {
    const q = search.trim().toLowerCase();
    return savedDesigns.filter((tpl) => {
      if (activeCategory !== "all" && (tpl.venueCategory ?? "custom") !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        (tpl.description ?? "").toLowerCase().includes(q) ||
        (tpl.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [savedDesigns, search, activeCategory]);

  const filteredStarters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return VENUE_TEMPLATE_META.filter((meta) => {
      if (activeCategory !== "all" && meta.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        meta.name.toLowerCase().includes(q) ||
        meta.subtitle.toLowerCase().includes(q)
      );
    });
  }, [search, activeCategory]);

  const handleUseSavedTemplate = async (tpl: SavedVenueTemplate) => {
    hapticRefreshDone();
    // Always instantiate a clean, decoupled copy so original template is untouched
    const copy = instantiateEventLayoutFromTemplate(tpl, eventId || "draft");
    await saveDraftVenueLayout(copy);
    if (isPickerMode) {
      router.back();
    } else {
      router.push({
        pathname: "/business/venue-builder",
        params: { ...(eventId ? { eventId } : {}), templateId: tpl.id },
      } as any);
    }
  };

  const handleUseStarterBlueprint = async (templateId: VenueTemplateId) => {
    hapticLight();
    const layout = createTemplateLayout(templateId, eventId || "draft");
    await saveDraftVenueLayout(layout);
    if (isPickerMode) {
      router.back();
    } else {
      router.push({
        pathname: "/business/venue-builder",
        params: eventId ? { eventId } : {},
      } as any);
    }
  };

  const handleSaveStarterToLibrary = async (templateId: VenueTemplateId) => {
    if (!user?.id) return;
    hapticRefreshDone();
    const layout = createTemplateLayout(templateId, "draft");
    const saved = await saveReusableVenueTemplate(user.id, layout.name, layout, {
      venueCategory: layout.venueCategory,
      isReusableTemplate: true,
    });
    setSavedDesigns((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
    flashNotice(`Saved "${saved.name}" to My Venue Designs`);
  };

  const handleDuplicate = async (tpl: SavedVenueTemplate) => {
    if (!user?.id) return;
    hapticLight();
    const copy = await duplicateSavedVenueTemplate(user.id, tpl.id);
    if (copy) {
      setSavedDesigns((prev) => [copy, ...prev]);
      flashNotice(`Duplicated "${tpl.name}"`);
    }
  };

  const handleConfirmRename = async () => {
    if (!user?.id || !renamingTpl || !renameText.trim()) return;
    hapticRefreshDone();
    const updated = await renameSavedVenueTemplate(user.id, renamingTpl.id, renameText);
    if (updated) {
      setSavedDesigns((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      flashNotice(`Renamed to "${updated.name}"`);
    }
    setRenamingTpl(null);
    setRenameText("");
  };

  const handleDelete = (tpl: SavedVenueTemplate) => {
    const runDelete = async () => {
      if (!user?.id) return;
      hapticTick();
      await deleteSavedVenueTemplate(user.id, tpl.id);
      setSavedDesigns((prev) => prev.filter((t) => t.id !== tpl.id));
      flashNotice(`Deleted "${tpl.name}"`);
    };

    if (Platform.OS === "web") {
      void runDelete();
      return;
    }
    Alert.alert(
      "Delete Venue Design?",
      `Remove "${tpl.name}" from My Venue Designs? Events that already imported it will keep their own copies.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => void runDelete() },
      ],
    );
  };

  const handleOpenNewBlank = async () => {
    hapticLight();
    const fresh = createTemplateLayout("blank", eventId || "draft");
    await saveDraftVenueLayout(fresh);
    router.push({
      pathname: "/business/venue-builder",
      params: eventId ? { eventId } : {},
    } as any);
  };

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      <EventisHeader
        title={isPickerMode ? "Choose Venue Template" : "My Venue Designs"}
        align="center"
        onBack={() => router.back()}
        right={
          <Pressable
            onPress={() => void handleOpenNewBlank()}
            style={({ pressed }) => [styles.newBtn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={16} color="#141108" />
            <Text style={styles.newBtnText}>New</Text>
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
        {notice ? (
          <View style={styles.noticeBanner}>
            <Ionicons name="checkmark-circle" size={16} color="#22C55E" />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {/* Info Banner */}
        <View style={[styles.infoCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <Ionicons name="layers-outline" size={18} color="#F5B82E" />
          <Text style={[styles.infoCopy, { color: palette.muted }]}>
            Saved venue designs stay separate from event prices, customer bookings, and payment records. Importing or editing a copy never changes the original template.
          </Text>
        </View>

        {/* Search */}
        <View style={[styles.searchBox, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <Ionicons name="search-outline" size={16} color={palette.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search saved designs or venue types..."
            placeholderTextColor={palette.muted}
            style={[styles.searchInput, { color: palette.text }]}
          />
          {search ? (
            <Pressable onPress={() => setSearch("")} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={palette.muted} />
            </Pressable>
          ) : null}
        </View>

        {/* Venue Category Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <Pressable
            onPress={() => {
              hapticTick();
              setActiveCategory("all");
            }}
            style={[
              styles.catChip,
              {
                borderColor: activeCategory === "all" ? "#F5B82E" : palette.line,
                backgroundColor:
                  activeCategory === "all" ? "rgba(245,184,46,0.14)" : palette.surface,
              },
            ]}
          >
            <Text
              style={[
                styles.catChipText,
                { color: activeCategory === "all" ? "#F5B82E" : palette.text },
              ]}
            >
              All Venues
            </Text>
          </Pressable>
          {VENUE_CATEGORY_META.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <Pressable
                key={cat.id}
                onPress={() => {
                  hapticTick();
                  setActiveCategory(cat.id);
                }}
                style={[
                  styles.catChip,
                  {
                    borderColor: active ? "#F5B82E" : palette.line,
                    backgroundColor: active ? "rgba(245,184,46,0.14)" : palette.surface,
                  },
                ]}
              >
                <Ionicons name={cat.icon} size={13} color={active ? "#F5B82E" : palette.muted} />
                <Text style={[styles.catChipText, { color: active ? "#F5B82E" : palette.text }]}>
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Section 1: My Saved Reusable Designs */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              Saved Reusable Designs ({filteredSaved.length})
            </Text>
          </View>

          {loading ? (
            <Text style={[styles.emptyText, { color: palette.muted }]}>
              Loading your saved venue designs...
            </Text>
          ) : filteredSaved.length === 0 ? (
            <View style={[styles.emptyBox, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Ionicons name="albums-outline" size={24} color={palette.muted} />
              <Text style={[styles.emptyTitle, { color: palette.text }]}>
                No saved venue designs yet
              </Text>
              <Text style={[styles.emptyText, { color: palette.muted }]}>
                Pick any starter blueprint below or design a custom venue and save it for reuse across future events.
              </Text>
            </View>
          ) : (
            <View style={styles.cardList}>
              {filteredSaved.map((tpl) => {
                const layoutForSummary = instantiateEventLayoutFromTemplate(tpl, "preview");
                const summary = summarizeVenueLayout(layoutForSummary);
                const catLabel =
                  VENUE_CATEGORY_META.find((c) => c.id === tpl.venueCategory)?.label ?? "Custom";

                return (
                  <View
                    key={tpl.id}
                    style={[
                      styles.designCard,
                      { backgroundColor: palette.surface, borderColor: palette.line },
                    ]}
                  >
                    <View style={styles.designTop}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <View style={styles.designTitleRow}>
                          <Text style={[styles.designName, { color: palette.text }]} numberOfLines={1}>
                            {tpl.name}
                          </Text>
                          <View style={styles.categoryBadge}>
                            <Text style={styles.categoryBadgeText}>{catLabel}</Text>
                          </View>
                        </View>
                        <Text style={[styles.designMeta, { color: palette.muted }]}>
                          {summary.totalBookable} bookable units · {summary.totalSeats} seats ·{" "}
                          {tpl.items.length} total objects
                        </Text>
                      </View>
                    </View>

                    <View style={styles.designActions}>
                      <Pressable
                        onPress={() => void handleUseSavedTemplate(tpl)}
                        style={({ pressed }) => [
                          styles.primaryActionBtn,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Ionicons
                          name={isPickerMode ? "checkmark-circle-outline" : "create-outline"}
                          size={14}
                          color="#141108"
                        />
                        <Text style={styles.primaryActionText}>
                          {isPickerMode ? "Import Copy" : "Open Copy"}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          hapticTick();
                          setPreviewLayout(layoutForSummary);
                        }}
                        style={[styles.iconActionBtn, { borderColor: palette.line }]}
                        accessibilityLabel={`Preview ${tpl.name}`}
                      >
                        <Ionicons name="eye-outline" size={15} color={palette.text} />
                      </Pressable>

                      <Pressable
                        onPress={() => void handleDuplicate(tpl)}
                        style={[styles.iconActionBtn, { borderColor: palette.line }]}
                        accessibilityLabel={`Duplicate ${tpl.name}`}
                      >
                        <Ionicons name="copy-outline" size={15} color={palette.text} />
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          hapticTick();
                          setRenamingTpl(tpl);
                          setRenameText(tpl.name);
                        }}
                        style={[styles.iconActionBtn, { borderColor: palette.line }]}
                        accessibilityLabel={`Rename ${tpl.name}`}
                      >
                        <Ionicons name="pencil-outline" size={15} color={palette.text} />
                      </Pressable>

                      <Pressable
                        onPress={() => handleDelete(tpl)}
                        style={[
                          styles.iconActionBtn,
                          { borderColor: "rgba(248, 113, 113, 0.35)" },
                        ]}
                        accessibilityLabel={`Delete ${tpl.name}`}
                      >
                        <Ionicons name="trash-outline" size={15} color="#FCA5A5" />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Section 2: Professional Starter Blueprints */}
        <View style={styles.sectionBlock}>
          <Text style={[styles.sectionTitle, { color: palette.text }]}>
            Starter Venue Blueprints ({filteredStarters.length})
          </Text>
          <View style={styles.starterGrid}>
            {filteredStarters.map((meta) => {
              const sample = createTemplateLayout(meta.id, "preview");
              const summary = summarizeVenueLayout(sample);
              return (
                <View
                  key={meta.id}
                  style={[
                    styles.starterCard,
                    { backgroundColor: palette.surface, borderColor: palette.line },
                  ]}
                >
                  <View style={styles.starterTop}>
                    <View style={styles.starterIconWrap}>
                      <Ionicons name={meta.icon} size={18} color="#F5B82E" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.starterName, { color: palette.text }]}>
                        {meta.name}
                      </Text>
                      <Text style={[styles.starterSub, { color: palette.muted }]} numberOfLines={2}>
                        {meta.subtitle}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.starterStats, { color: palette.muted }]}>
                    {summary.totalBookable} units · {summary.totalSeats} capacity
                  </Text>
                  <View style={styles.starterActions}>
                    <Pressable
                      onPress={() => void handleUseStarterBlueprint(meta.id)}
                      style={({ pressed }) => [
                        styles.starterUseBtn,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Text style={styles.starterUseText}>
                        {isPickerMode ? "Use Blueprint" : "Customize"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        hapticTick();
                        setPreviewLayout(sample);
                      }}
                      style={[styles.iconActionBtn, { borderColor: palette.line }]}
                      accessibilityLabel={`Preview ${meta.name}`}
                    >
                      <Ionicons name="eye-outline" size={14} color={palette.text} />
                    </Pressable>
                    {user ? (
                      <Pressable
                        onPress={() => void handleSaveStarterToLibrary(meta.id)}
                        style={[styles.iconActionBtn, { borderColor: palette.line }]}
                        accessibilityLabel={`Save ${meta.name} to library`}
                      >
                        <Ionicons name="bookmark-outline" size={14} color="#F5B82E" />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* Interactive 2D/3D Preview Modal */}
      <Modal
        visible={Boolean(previewLayout)}
        animationType="slide"
        transparent
        onRequestClose={() => setPreviewLayout(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.previewModal, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: palette.text }]} numberOfLines={1}>
                {previewLayout?.name ?? "Venue Preview"}
              </Text>
              <Pressable onPress={() => setPreviewLayout(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color={palette.text} />
              </Pressable>
            </View>
            {previewLayout ? (
              <VenueMapCanvas
                layout={previewLayout}
                mode="select"
                height={330}
                showLegend
              />
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Rename Template Modal */}
      <Modal
        visible={Boolean(renamingTpl)}
        animationType="fade"
        transparent
        onRequestClose={() => setRenamingTpl(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.renameModal, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <Text style={[styles.modalTitle, { color: palette.text }]}>Rename Venue Design</Text>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              placeholder="Enter venue design name"
              placeholderTextColor={palette.muted}
              autoFocus
              style={[styles.renameInput, { color: palette.text, borderColor: palette.line }]}
            />
            <View style={styles.renameActions}>
              <Pressable
                onPress={() => setRenamingTpl(null)}
                style={[styles.renameCancelBtn, { borderColor: palette.line }]}
              >
                <Text style={{ color: palette.text, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmRename()}
                style={styles.primaryActionBtn}
              >
                <Text style={styles.primaryActionText}>Save Name</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 16 },
  newBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  newBtnText: {
    color: "#141108",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "rgba(34, 197, 94, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(34, 197, 94, 0.35)",
  },
  noticeText: {
    color: "#BBF7D0",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
    flex: 1,
  },
  infoCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  infoCopy: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  catChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
  },
  catChipText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  sectionBlock: { gap: 10 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  emptyBox: {
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  emptyText: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  cardList: { gap: 10 },
  designCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  designTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  designTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  designName: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
  },
  categoryBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
  },
  categoryBadgeText: {
    color: "#F5B82E",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  designMeta: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  designActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  primaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
  },
  primaryActionText: {
    color: "#141108",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  iconActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  starterGrid: {
    gap: 10,
  },
  starterCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 8,
  },
  starterTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  starterIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  starterName: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  starterSub: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_400Regular",
  },
  starterStats: {
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  starterActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  starterUseBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  starterUseText: {
    color: "#F5B82E",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
  },
  previewModal: {
    width: "100%",
    maxWidth: 540,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  modalTitle: {
    fontSize: 15.5,
    fontFamily: "Inter_700Bold",
    flex: 1,
  },
  renameModal: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  renameInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  renameActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
  },
  renameCancelBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
