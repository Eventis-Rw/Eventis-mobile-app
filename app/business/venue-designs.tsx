import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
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
  type VenueItem,
  type VenueLayout,
  type VenueTemplateId,
} from "@/services/venueLayoutService";
import { hapticLight, hapticRefreshDone, hapticTick } from "@/utils/haptics";

type LibraryTab = "saved" | "templates";

function blueprintItemColor(item: VenueItem): { fill: string; border: string } {
  if (item.kind === "stage" || item.kind === "dj_booth") {
    return { fill: "rgba(10, 132, 255, 0.34)", border: "rgba(10, 132, 255, 0.72)" };
  }
  if (item.kind === "vip_booth" || item.kind === "vvip_section") {
    return { fill: "rgba(10, 132, 255, 0.22)", border: "rgba(10, 132, 255, 0.56)" };
  }
  if (item.kind === "dance_floor" || item.kind === "standing_zone") {
    return { fill: "rgba(148, 163, 184, 0.14)", border: "rgba(148, 163, 184, 0.36)" };
  }
  if (!item.bookable) {
    return { fill: "rgba(255, 255, 255, 0.08)", border: "rgba(255, 255, 255, 0.2)" };
  }
  return { fill: "rgba(255, 255, 255, 0.2)", border: "rgba(255, 255, 255, 0.45)" };
}

/** Crisp architectural floor-plan thumbnail rendered from normalized 0..100 coordinates. */
function VenueMiniBlueprint({
  items,
  capacity,
  height = 108,
  onPress,
}: {
  items: VenueItem[];
  capacity: number;
  height?: number;
  onPress?: () => void;
}) {
  const rendered = items.slice(0, 48);

  const canvas = (
    <View style={[styles.blueprintWrap, { height }]}>
      <View pointerEvents="none" style={styles.blueprintGridV1} />
      <View pointerEvents="none" style={styles.blueprintGridV2} />
      <View pointerEvents="none" style={styles.blueprintGridH1} />
      <View pointerEvents="none" style={styles.blueprintGridH2} />

      <View style={styles.blueprintStageArea}>
        {rendered.map((item) => {
          const { fill, border } = blueprintItemColor(item);
          const isRound =
            item.shape === "circle" ||
            item.kind === "round_table" ||
            item.kind === "chair";
          const left = Math.max(0, Math.min(96, item.x));
          const top = Math.max(0, Math.min(96, item.y));
          const w = Math.max(3.5, Math.min(100 - left, item.width));
          const h = Math.max(4, Math.min(100 - top, item.height));
          return (
            <View
              key={item.id}
              style={{
                position: "absolute",
                left: `${left}%`,
                top: `${top}%`,
                width: `${w}%`,
                height: `${h}%`,
                backgroundColor: fill,
                borderColor: border,
                borderWidth: StyleSheet.hairlineWidth,
                borderRadius: isRound ? 999 : 2.5,
                transform: item.rotation ? [{ rotate: `${item.rotation}deg` }] : undefined,
              }}
            />
          );
        })}
      </View>

      <View pointerEvents="none" style={styles.blueprintBadge}>
        <Text style={styles.blueprintBadgeText} numberOfLines={1}>
          {capacity > 0 ? `${capacity.toLocaleString()} seats` : `${items.length} items`}
        </Text>
      </View>
    </View>
  );

  if (!onPress) return canvas;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [pressed && { opacity: 0.88 }]}
      accessibilityRole="button"
      accessibilityLabel="Preview venue floor plan"
    >
      {canvas}
    </Pressable>
  );
}

type PreviewTarget = {
  layout: VenueLayout;
  actionLabel: string;
  onUse: () => Promise<void>;
};

export default function VenueDesignsScreen() {
  const { pickFor, eventId } = useLocalSearchParams<{
    pickFor?: string;
    eventId?: string;
  }>();
  const isPickerMode = pickFor === "create-event";
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const { user } = useAuth();

  const [savedDesigns, setSavedDesigns] = useState<SavedVenueTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LibraryTab>("templates");
  const initialTabResolved = useRef(false);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<VenueCategory | "all">("all");
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [menuTarget, setMenuTarget] = useState<SavedVenueTemplate | null>(null);
  const [renamingTpl, setRenamingTpl] = useState<SavedVenueTemplate | null>(null);
  const [renameText, setRenameText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const columns = viewportWidth >= 820 ? 3 : viewportWidth >= 340 ? 2 : 1;
  const cardWidth =
    columns === 1
      ? undefined
      : Math.floor((viewportWidth - 32 - (columns - 1) * 12) / columns);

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
      if (!initialTabResolved.current) {
        initialTabResolved.current = true;
        setActiveTab(list.length > 0 ? "saved" : "templates");
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      void loadTemplates();
    }, [loadTemplates]),
  );

  useEffect(() => {
    if (!user?.id) {
      setActiveTab("templates");
    }
  }, [user?.id]);

  const starterCards = useMemo(() => {
    return VENUE_TEMPLATE_META.map((meta) => {
      const sample = createTemplateLayout(meta.id, "preview");
      const summary = summarizeVenueLayout(sample);
      const categoryLabel =
        VENUE_CATEGORY_META.find((c) => c.id === meta.category)?.label ?? "Venue";
      return { meta, sample, summary, categoryLabel };
    });
  }, []);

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
    return starterCards.filter(({ meta, categoryLabel }) => {
      if (activeCategory !== "all" && meta.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        meta.name.toLowerCase().includes(q) ||
        meta.subtitle.toLowerCase().includes(q) ||
        categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [starterCards, search, activeCategory]);

  const handleUseSavedTemplate = async (tpl: SavedVenueTemplate) => {
    hapticRefreshDone();
    const copy = instantiateEventLayoutFromTemplate(tpl, eventId || "draft");
    await saveDraftVenueLayout(copy);
    if (isPickerMode) {
      leave();
    } else {
      router.push({
        pathname: "/business/venue-builder",
        params: { ...(eventId ? { eventId } : {}), templateId: tpl.id },
      } as any);
    }
  };

  // After a page refresh there is no screen to go back to
  const leave = () => {
    if (router.canGoBack()) router.back();
    else if (isPickerMode) {
      router.replace({
        pathname: "/business/create-event",
        params: eventId ? { id: eventId } : {},
      } as any);
    } else router.replace("/business/dashboard" as any);
  };

  const handleUseStarterBlueprint = async (templateId: VenueTemplateId) => {
    hapticLight();
    const layout = createTemplateLayout(templateId, eventId || "draft");
    await saveDraftVenueLayout(layout);
    if (isPickerMode) {
      leave();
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
    flashNotice(`Saved "${saved.name}" to My Designs`);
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
      flashNotice(`Removed "${tpl.name}"`);
    };

    if (Platform.OS === "web") {
      void runDelete();
      return;
    }
    Alert.alert(
      "Delete venue design?",
      `"${tpl.name}" will be removed from your library. Existing events keep their own layout.`,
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
    <View style={styles.root}>
      <EventisHeader
        title={isPickerMode ? "Choose Venue" : "Venue Designs"}
        align="center"
        onBack={leave}
        right={
          <Pressable
            onPress={() => void handleOpenNewBlank()}
            style={({ pressed }) => [styles.newBtn, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel="Create blank venue design"
          >
            <Ionicons name="add" size={16} color="#FFFFFF" />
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
            <Ionicons name="checkmark-circle" size={15} color="#22C55E" />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {/* Clean Studio Segmented Switcher */}
        <View style={styles.segmentTrack} accessibilityRole="tablist">
          <Pressable
            onPress={() => {
              hapticTick();
              setActiveTab("saved");
            }}
            style={[styles.segmentBtn, activeTab === "saved" && styles.segmentBtnActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "saved" }}
          >
            <Text
              style={[
                styles.segmentText,
                activeTab === "saved" && styles.segmentTextActive,
              ]}
            >
              My Designs{savedDesigns.length > 0 ? ` (${savedDesigns.length})` : ""}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              hapticTick();
              setActiveTab("templates");
            }}
            style={[styles.segmentBtn, activeTab === "templates" && styles.segmentBtnActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "templates" }}
          >
            <Text
              style={[
                styles.segmentText,
                activeTab === "templates" && styles.segmentTextActive,
              ]}
            >
              Templates ({VENUE_TEMPLATE_META.length})
            </Text>
          </Pressable>
        </View>

        {/* Search */}
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={16} color="rgba(255, 255, 255, 0.42)" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={
              activeTab === "saved" ? "Search your designs…" : "Search venue templates…"
            }
            placeholderTextColor="rgba(255, 255, 255, 0.36)"
            style={styles.searchInput}
          />
          {search ? (
            <Pressable onPress={() => setSearch("")} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color="rgba(255, 255, 255, 0.42)" />
            </Pressable>
          ) : null}
        </View>

        {/* Minimal Monochrome Category Filter Bar */}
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
            style={[styles.catChip, activeCategory === "all" && styles.catChipActive]}
          >
            <Text
              style={[
                styles.catChipText,
                activeCategory === "all" && styles.catChipTextActive,
              ]}
            >
              All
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
                style={[styles.catChip, active && styles.catChipActive]}
              >
                <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Tab 1: My Saved Designs */}
        {activeTab === "saved" ? (
          loading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator color="#0A84FF" />
              <Text style={styles.emptyText}>Loading your designs…</Text>
            </View>
          ) : filteredSaved.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="layers-outline" size={26} color="rgba(255, 255, 255, 0.4)" />
              <Text style={styles.emptyTitle}>
                {savedDesigns.length === 0 ? "No saved designs yet" : "No matching designs"}
              </Text>
              <Text style={styles.emptyText}>
                {savedDesigns.length === 0
                  ? "Start from a blank floor plan or customize a template to build your reusable library."
                  : "Try clearing your search or choosing another category."}
              </Text>
              {savedDesigns.length === 0 ? (
                <View style={styles.emptyActions}>
                  <Pressable
                    onPress={() => setActiveTab("templates")}
                    style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.8 }]}
                  >
                    <Text style={styles.secondaryBtnText}>Browse templates</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleOpenNewBlank()}
                    style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Text style={styles.primaryBtnText}>Start blank</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.savedList}>
              {filteredSaved.map((tpl) => {
                const layoutForPreview = instantiateEventLayoutFromTemplate(tpl, "preview");
                const summary = summarizeVenueLayout(layoutForPreview);
                const catLabel =
                  VENUE_CATEGORY_META.find((c) => c.id === tpl.venueCategory)?.label ?? "Custom";

                return (
                  <View key={tpl.id} style={styles.savedCard}>
                    <VenueMiniBlueprint
                      items={tpl.items}
                      capacity={summary.totalSeats}
                      height={122}
                      onPress={() => {
                        hapticTick();
                        setPreviewTarget({
                          layout: layoutForPreview,
                          actionLabel: isPickerMode ? "Use this design" : "Open in designer",
                          onUse: () => handleUseSavedTemplate(tpl),
                        });
                      }}
                    />

                    <View style={styles.savedBody}>
                      <View style={styles.savedHeaderRow}>
                        <View style={styles.savedCopy}>
                          <Text style={styles.savedName} numberOfLines={1}>
                            {tpl.name}
                          </Text>
                          <Text style={styles.savedMeta} numberOfLines={1}>
                            {catLabel} · {summary.totalBookable} bookable · {tpl.items.length} objects
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => {
                            hapticTick();
                            setMenuTarget(tpl);
                          }}
                          hitSlop={8}
                          style={({ pressed }) => [styles.moreBtn, pressed && styles.moreBtnPressed]}
                          accessibilityRole="button"
                          accessibilityLabel={`More options for ${tpl.name}`}
                        >
                          <Ionicons name="ellipsis-horizontal" size={18} color="rgba(255, 255, 255, 0.72)" />
                        </Pressable>
                      </View>

                      <View style={styles.savedFooter}>
                        <Pressable
                          onPress={() => {
                            hapticTick();
                            setPreviewTarget({
                              layout: layoutForPreview,
                              actionLabel: isPickerMode ? "Use this design" : "Open in designer",
                              onUse: () => handleUseSavedTemplate(tpl),
                            });
                          }}
                          style={({ pressed }) => [styles.ghostActionBtn, pressed && { opacity: 0.78 }]}
                        >
                          <Text style={styles.ghostActionText}>Preview</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => void handleUseSavedTemplate(tpl)}
                          style={({ pressed }) => [styles.primaryActionBtn, pressed && { opacity: 0.86 }]}
                        >
                          <Text style={styles.primaryActionText}>
                            {isPickerMode ? "Use design" : "Open"}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )
        ) : (
          /* Tab 2: Architectural Templates Grid */
          filteredStarters.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="search-outline" size={24} color="rgba(255, 255, 255, 0.4)" />
              <Text style={styles.emptyTitle}>No matching templates</Text>
              <Text style={styles.emptyText}>Try a different venue category or search term.</Text>
            </View>
          ) : (
            <View style={styles.templateGrid}>
              {filteredStarters.map(({ meta, sample, summary, categoryLabel }) => (
                <View
                  key={meta.id}
                  style={[
                    styles.templateCard,
                    cardWidth ? { width: cardWidth } : { width: "100%" },
                  ]}
                >
                  <VenueMiniBlueprint
                    items={sample.items}
                    capacity={summary.totalSeats}
                    height={102}
                    onPress={() => {
                      hapticTick();
                      setPreviewTarget({
                        layout: sample,
                        actionLabel: isPickerMode ? "Use template" : "Customize",
                        onUse: () => handleUseStarterBlueprint(meta.id),
                      });
                    }}
                  />

                  <View style={styles.templateBody}>
                    <Text style={styles.templateName} numberOfLines={1}>
                      {meta.name}
                    </Text>
                    <Text style={styles.templateMeta} numberOfLines={1}>
                      {categoryLabel} · {summary.totalBookable} units
                    </Text>

                    <View style={styles.templateActions}>
                      <Pressable
                        onPress={() => void handleUseStarterBlueprint(meta.id)}
                        style={({ pressed }) => [
                          styles.templateUseBtn,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Text style={styles.templateUseText}>
                          {isPickerMode ? "Use" : "Customize"}
                        </Text>
                      </Pressable>
                      {user ? (
                        <Pressable
                          onPress={() => void handleSaveStarterToLibrary(meta.id)}
                          style={({ pressed }) => [
                            styles.templateSaveBtn,
                            pressed && { opacity: 0.72 },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Save ${meta.name} to My Designs`}
                        >
                          <Ionicons name="bookmark-outline" size={15} color="rgba(255, 255, 255, 0.72)" />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              ))}
            </View>
          )
        )}
      </ScrollView>

      {/* Interactive 2D/3D Floor Plan Preview Modal */}
      <Modal
        visible={Boolean(previewTarget)}
        animationType="slide"
        transparent
        onRequestClose={() => setPreviewTarget(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.previewModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {previewTarget?.layout.name ?? "Venue Preview"}
              </Text>
              <Pressable onPress={() => setPreviewTarget(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color="rgba(255, 255, 255, 0.78)" />
              </Pressable>
            </View>
            {previewTarget ? (
              <>
                <VenueMapCanvas
                  layout={previewTarget.layout}
                  mode="select"
                  height={330}
                  showLegend
                />
                <Pressable
                  onPress={() => {
                    const target = previewTarget;
                    setPreviewTarget(null);
                    void target.onUse();
                  }}
                  style={({ pressed }) => [styles.modalPrimaryBtn, pressed && { opacity: 0.86 }]}
                >
                  <Text style={styles.modalPrimaryText}>{previewTarget.actionLabel}</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Clean Overflow Menu Sheet for Saved Design */}
      <Modal
        visible={Boolean(menuTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setMenuTarget(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setMenuTarget(null)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle} numberOfLines={1}>
              {menuTarget?.name}
            </Text>

            <Pressable
              onPress={() => {
                if (!menuTarget) return;
                const tpl = menuTarget;
                setMenuTarget(null);
                const layoutForPreview = instantiateEventLayoutFromTemplate(tpl, "preview");
                setPreviewTarget({
                  layout: layoutForPreview,
                  actionLabel: isPickerMode ? "Use this design" : "Open in designer",
                  onUse: () => handleUseSavedTemplate(tpl),
                });
              }}
              style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed]}
            >
              <Ionicons name="eye-outline" size={19} color="rgba(255, 255, 255, 0.8)" />
              <Text style={styles.sheetRowText}>Preview in 3D</Text>
            </Pressable>

            <View style={styles.sheetDivider} />

            <Pressable
              onPress={() => {
                if (!menuTarget) return;
                const tpl = menuTarget;
                setMenuTarget(null);
                void handleDuplicate(tpl);
              }}
              style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed]}
            >
              <Ionicons name="copy-outline" size={19} color="rgba(255, 255, 255, 0.8)" />
              <Text style={styles.sheetRowText}>Duplicate</Text>
            </Pressable>

            <View style={styles.sheetDivider} />

            <Pressable
              onPress={() => {
                if (!menuTarget) return;
                const tpl = menuTarget;
                setMenuTarget(null);
                setRenamingTpl(tpl);
                setRenameText(tpl.name);
              }}
              style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed]}
            >
              <Ionicons name="pencil-outline" size={19} color="rgba(255, 255, 255, 0.8)" />
              <Text style={styles.sheetRowText}>Rename</Text>
            </Pressable>

            <View style={styles.sheetDivider} />

            <Pressable
              onPress={() => {
                if (!menuTarget) return;
                const tpl = menuTarget;
                setMenuTarget(null);
                handleDelete(tpl);
              }}
              style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed]}
            >
              <Ionicons name="trash-outline" size={19} color="#F87171" />
              <Text style={[styles.sheetRowText, { color: "#F87171" }]}>Delete</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Rename Modal */}
      <Modal
        visible={Boolean(renamingTpl)}
        animationType="fade"
        transparent
        onRequestClose={() => setRenamingTpl(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.renameModal}>
            <Text style={styles.modalTitle}>Rename design</Text>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              placeholder="Venue design name"
              placeholderTextColor="rgba(255, 255, 255, 0.36)"
              autoFocus
              style={styles.renameInput}
            />
            <View style={styles.renameActions}>
              <Pressable
                onPress={() => setRenamingTpl(null)}
                style={styles.renameCancelBtn}
              >
                <Text style={styles.renameCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmRename()}
                style={styles.primaryActionBtn}
              >
                <Text style={styles.primaryActionText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0A0A0D" },
  content: { paddingHorizontal: 16, paddingTop: 10, gap: 14 },
  newBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 10,
    backgroundColor: "#0A84FF",
  },
  newBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "rgba(34, 197, 94, 0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(34, 197, 94, 0.32)",
  },
  noticeText: {
    color: "#BBF7D0",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  segmentTrack: {
    flexDirection: "row",
    backgroundColor: "#141418",
    borderRadius: 12,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  segmentBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  segmentBtnActive: {
    backgroundColor: "#23232B",
  },
  segmentText: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  segmentTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  chipRow: {
    gap: 8,
    paddingVertical: 1,
  },
  catChip: {
    paddingHorizontal: 13,
    height: 32,
    borderRadius: 9,
    justifyContent: "center",
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  catChipActive: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
  },
  catChipText: {
    color: "rgba(255, 255, 255, 0.66)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  catChipTextActive: {
    color: "#0A0A0D",
    fontFamily: "Inter_600SemiBold",
  },
  blueprintWrap: {
    width: "100%",
    backgroundColor: "#0E0F14",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.06)",
    position: "relative",
    overflow: "hidden",
    padding: 10,
  },
  blueprintStageArea: {
    flex: 1,
    position: "relative",
  },
  blueprintGridV1: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: "33.3%",
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
  blueprintGridV2: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: "66.6%",
    width: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
  blueprintGridH1: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "33.3%",
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
  blueprintGridH2: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "66.6%",
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
  blueprintBadge: {
    position: "absolute",
    right: 8,
    bottom: 7,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
    backgroundColor: "rgba(10, 10, 13, 0.82)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  blueprintBadgeText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 10.5,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
  },
  emptyBox: {
    paddingVertical: 32,
    paddingHorizontal: 22,
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  emptyActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  secondaryBtn: {
    paddingHorizontal: 16,
    height: 38,
    borderRadius: 10,
    justifyContent: "center",
    backgroundColor: "#1E1E26",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  secondaryBtnText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  primaryBtn: {
    paddingHorizontal: 16,
    height: 38,
    borderRadius: 10,
    justifyContent: "center",
    backgroundColor: "#0A84FF",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  savedList: { gap: 12 },
  savedCard: {
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  },
  savedBody: {
    padding: 13,
    gap: 11,
  },
  savedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  savedCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  savedName: {
    color: "#FFFFFF",
    fontSize: 15.5,
    fontFamily: "Inter_600SemiBold",
  },
  savedMeta: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  moreBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  moreBtnPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  savedFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ghostActionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1D1D24",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.09)",
  },
  ghostActionText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  primaryActionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    backgroundColor: "#0A84FF",
  },
  primaryActionText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  templateGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  templateCard: {
    borderRadius: 14,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  },
  templateBody: {
    padding: 11,
    gap: 4,
  },
  templateName: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  templateMeta: {
    color: "rgba(255, 255, 255, 0.46)",
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    marginBottom: 6,
  },
  templateActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  templateUseBtn: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1F1F27",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  templateUseText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  templateSaveBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1A1A21",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
    justifyContent: "center",
    padding: 16,
  },
  previewModal: {
    borderRadius: 18,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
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
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    flex: 1,
  },
  modalPrimaryBtn: {
    height: 44,
    borderRadius: 12,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  modalPrimaryText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "flex-end",
    padding: 16,
  },
  sheetCard: {
    borderRadius: 18,
    backgroundColor: "#16161C",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    overflow: "hidden",
    paddingTop: 14,
    paddingBottom: 6,
  },
  sheetTitle: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 48,
  },
  sheetRowPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.05)",
  },
  sheetRowText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  sheetDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    marginLeft: 47,
  },
  renameModal: {
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    padding: 16,
    gap: 12,
  },
  renameInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    backgroundColor: "#0E0E12",
    color: "#FFFFFF",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14.5,
    fontFamily: "Inter_500Medium",
  },
  renameActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 2,
  },
  renameCancelBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  renameCancelText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
});
