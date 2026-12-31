import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { EventisHeader } from "@/components/EventisHeader";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { VenueMapCanvas } from "@/components/ticketing/VenueMapCanvas";
import { VenueObjectInspector } from "@/components/ticketing/VenueObjectInspector";
import { VenuePromoRulesModal } from "@/components/ticketing/VenuePromoRulesModal";
import { useAuth } from "@/context/AuthContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  getEventTicketingConfig,
  type TicketTier,
} from "@/services/ticketingService";
import {
  createTemplateLayout,
  getEventVenueLayout,
  instantiateEventLayoutFromTemplate,
  listSavedVenueTemplates,
  normalizeVenueLayout,
  readDraftVenueLayout,
  saveDraftVenueLayout,
  saveEventVenueLayout,
  saveReusableVenueTemplate,
  summarizeVenueLayout,
  VENUE_TEMPLATE_META,
  type SavedVenueTemplate,
  type VenueItem,
  type VenueItemKind,
  type VenueLayout,
  type VenueTemplateId,
} from "@/services/venueLayoutService";
import { hapticLight, hapticRefreshDone, hapticTick, hapticWarning } from "@/utils/haptics";
import {
  clearVenueAutosaveDraft,
  copyVenueItems,
  createDefaultVenueItem,
  createEditorHistory,
  duplicateVenueItems,
  groupVenueItems,
  pasteVenueItems,
  pushEditorHistory,
  readVenueAutosaveDraft,
  redoEditorHistory,
  reorderVenueItem,
  replaceEditorPresent,
  saveVenueAutosaveDraft,
  toggleLockVenueItems,
  undoEditorHistory,
  ungroupVenueItems,
  VENUE_OBJECT_PALETTE,
  type AutosavedVenueDraft,
  type LayerOrderAction,
  type PaletteGroup,
  type VenueEditorHistory,
} from "@/utils/venueEditorStore";
import {
  alignVenueItems,
  autoNumberVenueItems,
  DEFAULT_VENUE_DIMENSIONS,
  detectOverlappingItems,
  distributeVenueItems,
  generateSeatsForItem,
  type AlignmentMode,
} from "@/utils/venueGeometry";

const PALETTE_GROUPS: PaletteGroup[] = [
  "Tables",
  "Seating",
  "VIP & Zones",
  "Stage & Tech",
  "Facilities",
];

type WorkbenchTab = "edit" | "add" | "templates";

export default function VenueBuilderScreen() {
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const scopeKey = eventId || "draft";
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const { width: viewportWidth } = useWindowDimensions();
  const isWideScreen = viewportWidth >= 960;
  const { user } = useAuth();

  const [history, setHistory] = useState<VenueEditorHistory>(() =>
    createEditorHistory(createTemplateLayout("club_vip", scopeKey)),
  );
  const layout = history.present;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<VenueItem[]>([]);
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>("edit");
  const [showProTools, setShowProTools] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showMeasurements, setShowMeasurements] = useState(false);
  const [showLayersPanel, setShowLayersPanel] = useState(false);
  const [showPromoModal, setShowPromoModal] = useState(false);
  const [activePaletteGroup, setActivePaletteGroup] = useState<PaletteGroup>("Tables");
  const [savedTemplates, setSavedTemplates] = useState<SavedVenueTemplate[]>([]);
  const [eventTiers, setEventTiers] = useState<TicketTier[]>([]);
  const [templateSavedNotice, setTemplateSavedNotice] = useState(false);
  const [recoverableDraft, setRecoverableDraft] = useState<AutosavedVenueDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const preDragLayoutRef = useRef<VenueLayout | null>(null);

  const commitLayout = (updater: (prev: VenueLayout) => VenueLayout) => {
    setHistory((prev) => pushEditorHistory(prev, updater(prev.present)));
  };

  const updateLayoutTransient = (updater: (prev: VenueLayout) => VenueLayout) => {
    setHistory((prev) => {
      if (!preDragLayoutRef.current) {
        preDragLayoutRef.current = prev.present;
      }
      return replaceEditorPresent(prev, updater(prev.present));
    });
  };

  const commitDragHistory = () => {
    const before = preDragLayoutRef.current;
    preDragLayoutRef.current = null;
    if (!before) return;
    setHistory((prev) => ({
      past: [...prev.past, before].slice(-40),
      present: prev.present,
      future: [],
    }));
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const [draft, serverOrCached, autosaved] = await Promise.all([
        readDraftVenueLayout(),
        eventId ? getEventVenueLayout(eventId) : Promise.resolve(null),
        readVenueAutosaveDraft(scopeKey),
      ]);
      const base = draft ?? serverOrCached;
      if (active && base) {
        const normalized = normalizeVenueLayout(base);
        setHistory(createEditorHistory(normalized));
        setSnapToGrid(normalized.snapToGrid ?? true);
        const firstBookable = normalized.items.find((i) => i.bookable)?.id;
        setSelectedIds(firstBookable ? [firstBookable] : []);
        if (
          autosaved &&
          Date.parse(autosaved.savedAt) > Date.parse(normalized.updatedAt || "0") + 5000
        ) {
          setRecoverableDraft(autosaved);
        }
      } else if (active) {
        setSelectedIds(["vvip_1"]);
        if (autosaved) {
          setRecoverableDraft(autosaved);
        }
      }

      if (eventId && eventId !== "draft") {
        const cfg = await getEventTicketingConfig(eventId).catch(() => null);
        if (active && cfg?.tiers) {
          setEventTiers(cfg.tiers);
        }
      }

      if (user?.id) {
        const templates = await listSavedVenueTemplates(user.id);
        if (active) setSavedTemplates(templates);
      }

      if (active) setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, [eventId, scopeKey, user?.id]);

  // Debounced autosave (800ms)
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      void saveVenueAutosaveDraft(scopeKey, layout);
    }, 800);
    return () => clearTimeout(timer);
  }, [hydrated, scopeKey, layout]);

  const primarySelectedId = selectedIds[0] ?? null;
  const selectedItem = useMemo(
    () => (primarySelectedId ? layout.items.find((i) => i.id === primarySelectedId) ?? null : null),
    [layout.items, primarySelectedId],
  );

  const summary = useMemo(() => summarizeVenueLayout(layout), [layout]);
  const overlapReport = useMemo(() => detectOverlappingItems(layout.items), [layout.items]);

  const paletteItems = useMemo(
    () => VENUE_OBJECT_PALETTE.filter((p) => p.group === activePaletteGroup),
    [activePaletteGroup],
  );

  const applyTemplate = (templateId: VenueTemplateId) => {
    hapticTick();
    const next = createTemplateLayout(templateId, scopeKey);
    commitLayout(() => next);
    const first = next.items.find((i) => i.bookable)?.id;
    setSelectedIds(first ? [first] : []);
    setWorkbenchTab("edit");
  };

  const applySavedTemplate = (tpl: SavedVenueTemplate) => {
    hapticTick();
    const next = instantiateEventLayoutFromTemplate(tpl, scopeKey);
    commitLayout(() => next);
    const first = next.items.find((i) => i.bookable)?.id;
    setSelectedIds(first ? [first] : []);
    setWorkbenchTab("edit");
  };

  const handleMoveItem = (id: string, x: number, y: number) => {
    updateLayoutTransient((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, x, y } : item)),
    }));
  };

  const handleMoveItems = (updates: Array<{ id: string; x: number; y: number }>) => {
    const map = new Map(updates.map((u) => [u.id, u]));
    updateLayoutTransient((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        const u = map.get(item.id);
        return u ? { ...item, x: u.x, y: u.y } : item;
      }),
    }));
  };

  const handleResizeItem = (id: string, width: number, height: number) => {
    updateLayoutTransient((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== id) return item;
        const resized = { ...item, width, height };
        if (resized.bookable && resized.seats > 0 && resized.kind !== "standing_zone") {
          resized.seatMap = generateSeatsForItem(resized);
        }
        return resized;
      }),
    }));
  };

  const handleRotateItem = (id: string, rotation: number) => {
    updateLayoutTransient((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, rotation } : item)),
    }));
  };

  const handleUpdateSelected = (patch: Partial<VenueItem>) => {
    if (!primarySelectedId) return;
    commitLayout((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === primarySelectedId ? { ...item, ...patch } : item,
      ),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAddItem = (kind: VenueItemKind) => {
    hapticLight();
    const nextItem = createDefaultVenueItem(kind, layout.items, "RWF");
    commitLayout((prev) => ({
      ...prev,
      items: [...prev.items, nextItem],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedIds([nextItem.id]);
    setWorkbenchTab("edit");
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    hapticTick();
    const delSet = new Set(selectedIds);
    commitLayout((prev) => ({
      ...prev,
      items: prev.items.filter((item) => !delSet.has(item.id)),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedIds([]);
  };

  const handleCopy = () => {
    if (selectedIds.length === 0) return;
    hapticTick();
    setClipboard(copyVenueItems(layout.items, selectedIds));
  };

  const handlePaste = () => {
    if (clipboard.length === 0) return;
    hapticLight();
    const { layout: next, pastedIds } = pasteVenueItems(layout, clipboard, 4);
    commitLayout(() => next);
    setSelectedIds(pastedIds);
  };

  const handleDuplicate = () => {
    if (selectedIds.length === 0) return;
    hapticLight();
    const { layout: next, duplicatedIds } = duplicateVenueItems(layout, selectedIds, 4);
    commitLayout(() => next);
    setSelectedIds(duplicatedIds);
  };

  const handleGroup = () => {
    if (selectedIds.length < 2) return;
    hapticTick();
    commitLayout((prev) => groupVenueItems(prev, selectedIds));
  };

  const handleUngroup = () => {
    if (selectedIds.length === 0) return;
    hapticTick();
    commitLayout((prev) => ungroupVenueItems(prev, selectedIds));
  };

  const handleToggleLock = () => {
    if (selectedIds.length === 0) return;
    hapticTick();
    commitLayout((prev) => toggleLockVenueItems(prev, selectedIds));
  };

  const handleReorder = (action: LayerOrderAction) => {
    if (!primarySelectedId) return;
    hapticTick();
    commitLayout((prev) => reorderVenueItem(prev, primarySelectedId, action));
  };

  const handleAutoNumber = () => {
    hapticRefreshDone();
    commitLayout((prev) => ({
      ...prev,
      items: autoNumberVenueItems(prev.items),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAlign = (mode: AlignmentMode) => {
    if (selectedIds.length < 2) return;
    hapticTick();
    commitLayout((prev) => ({
      ...prev,
      items: alignVenueItems(prev.items, selectedIds, mode),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleDistribute = (axis: "horizontal" | "vertical") => {
    if (selectedIds.length < 3) return;
    hapticTick();
    commitLayout((prev) => ({
      ...prev,
      items: distributeVenueItems(prev.items, selectedIds, axis),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleToggleLayer = (layerId: string, field: "visible" | "locked") => {
    hapticTick();
    commitLayout((prev) => ({
      ...prev,
      layers: (prev.layers ?? []).map((layer) =>
        layer.id === layerId ? { ...layer, [field]: !layer[field] } : layer,
      ),
    }));
  };

  const handleSaveReusable = async () => {
    if (!user?.id) return;
    hapticRefreshDone();
    const saved = await saveReusableVenueTemplate(user.id, layout.name, layout, {
      venueCategory: layout.venueCategory,
      isReusableTemplate: true,
    });
    setSavedTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
    setTemplateSavedNotice(true);
    setTimeout(() => setTemplateSavedNotice(false), 2400);
  };

  // After a page refresh there is no screen to go back to
  const leave = () => {
    if (router.canGoBack()) router.back();
    else {
      router.replace({
        pathname: "/business/create-event",
        params: eventId && eventId !== "draft" ? { id: eventId } : {},
      } as any);
    }
  };

  const handleSaveRoom = async () => {
    const toSave: VenueLayout = { ...layout, snapToGrid };
    await saveDraftVenueLayout(toSave);
    if (eventId && eventId !== "draft") {
      try {
        await saveEventVenueLayout({ ...toSave, eventId });
      } catch (err) {
        hapticWarning();
        if (__DEV__) {
          console.warn("[venue-builder] saveEventVenueLayout failed:", err);
        }
        return;
      }
    }
    hapticRefreshDone();
    await clearVenueAutosaveDraft(scopeKey);
    leave();
  };

  const dims = layout.dimensions ?? DEFAULT_VENUE_DIMENSIONS;

  const canvasSection = (
    <View style={styles.mainColumn}>
      {recoverableDraft ? (
        <View style={styles.recoveryBanner}>
          <Text style={styles.recoveryText} numberOfLines={1}>
            Restore unsaved draft?
          </Text>
          <Pressable
            onPress={() => {
              hapticRefreshDone();
              setHistory(createEditorHistory(normalizeVenueLayout(recoverableDraft.layout)));
              setRecoverableDraft(null);
            }}
            style={styles.recoveryBtn}
          >
            <Text style={styles.recoveryBtnText}>Restore</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setRecoverableDraft(null);
              void clearVenueAutosaveDraft(scopeKey);
            }}
            hitSlop={8}
          >
            <Ionicons name="close" size={16} color="rgba(255, 255, 255, 0.56)" />
          </Pressable>
        </View>
      ) : null}

      {/* Compact Venue Title + Essential Quick Actions (Undo / Redo / Bookmark / Tools) */}
      <View style={styles.topRow}>
        <TextInput
          value={layout.name}
          onChangeText={(name) =>
            setHistory((prev) => replaceEditorPresent(prev, { ...prev.present, name }))
          }
          placeholder="Venue name"
          placeholderTextColor="rgba(255, 255, 255, 0.35)"
          style={styles.roomNameInput}
        />

        <Pressable
          onPress={() => {
            hapticTick();
            setHistory(undoEditorHistory);
          }}
          disabled={history.past.length === 0}
          style={[styles.quickBtn, history.past.length === 0 && styles.quickBtnDisabled]}
          accessibilityLabel="Undo"
        >
          <Ionicons
            name="arrow-undo-outline"
            size={16}
            color={history.past.length === 0 ? "rgba(255,255,255,0.24)" : "#FFFFFF"}
          />
        </Pressable>

        <Pressable
          onPress={() => {
            hapticTick();
            setHistory(redoEditorHistory);
          }}
          disabled={history.future.length === 0}
          style={[styles.quickBtn, history.future.length === 0 && styles.quickBtnDisabled]}
          accessibilityLabel="Redo"
        >
          <Ionicons
            name="arrow-redo-outline"
            size={16}
            color={history.future.length === 0 ? "rgba(255,255,255,0.24)" : "#FFFFFF"}
          />
        </Pressable>

        {user ? (
          <Pressable
            onPress={() => void handleSaveReusable()}
            style={[styles.quickBtn, templateSavedNotice && styles.quickBtnActive]}
            accessibilityLabel="Save as reusable template"
          >
            <Ionicons
              name={templateSavedNotice ? "checkmark" : "bookmark-outline"}
              size={16}
              color={templateSavedNotice ? "#FFFFFF" : "#0A84FF"}
            />
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => {
            hapticTick();
            setShowProTools((v) => !v);
          }}
          style={[styles.quickBtn, showProTools && styles.quickBtnActive]}
          accessibilityLabel="Toggle extra tools"
        >
          <Ionicons
            name="options-outline"
            size={16}
            color={showProTools ? "#FFFFFF" : "#FFFFFF"}
          />
        </Pressable>
      </View>

      {/* Quiet Live Summary Line */}
      <View style={styles.metaLine}>
        <Text style={styles.metaLineText} numberOfLines={1}>
          {summary.totalSeats.toLocaleString()} seats · {summary.totalBookable} bookable
          {summary.estimatedMaxRevenue > 0
            ? ` · RWF ${summary.estimatedMaxRevenue.toLocaleString()}`
            : ""}
        </Text>
        {overlapReport.pairs.length > 0 ? (
          <Pressable
            onPress={() => {
              hapticWarning();
              setSelectedIds([overlapReport.pairs[0].aId]);
              setWorkbenchTab("edit");
            }}
            style={styles.overlapChip}
          >
            <Text style={styles.overlapText}>
              {overlapReport.pairs.length} overlap{overlapReport.pairs.length > 1 ? "s" : ""}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Optional Pro CAD Tools Strip (only shown when user taps Tools) */}
      {showProTools ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolBarRow}
        >
          <ToolButton
            icon="grid-outline"
            label="Grid"
            active={showGrid}
            onPress={() => {
              hapticTick();
              setShowGrid((v) => !v);
            }}
          />
          <ToolButton
            icon="magnet-outline"
            label="Snap"
            active={snapToGrid}
            onPress={() => {
              hapticTick();
              setSnapToGrid((v) => !v);
            }}
          />
          <ToolButton
            icon="checkbox-outline"
            label={multiSelectMode ? `Multi (${selectedIds.length})` : "Multi"}
            active={multiSelectMode}
            onPress={() => {
              hapticTick();
              setMultiSelectMode((v) => !v);
            }}
          />
          <ToolButton
            icon="documents-outline"
            label={clipboard.length > 0 ? `Paste (${clipboard.length})` : "Paste"}
            disabled={clipboard.length === 0}
            onPress={handlePaste}
          />
          <ToolButton
            icon="resize-outline"
            label="Measure"
            active={showMeasurements}
            onPress={() => {
              hapticTick();
              setShowMeasurements((v) => !v);
            }}
          />
          <ToolButton icon="list-outline" label="Auto #" onPress={handleAutoNumber} />
          <ToolButton
            icon="layers-outline"
            label="Layers"
            active={showLayersPanel}
            onPress={() => {
              hapticTick();
              setShowLayersPanel((v) => !v);
            }}
          />
          <ToolButton
            icon="pricetag-outline"
            label={
              (layout.promoPricingRules?.length ?? 0) > 0
                ? `Promos (${layout.promoPricingRules!.length})`
                : "Promos"
            }
            active={(layout.promoPricingRules?.length ?? 0) > 0}
            onPress={() => {
              hapticTick();
              setShowPromoModal(true);
            }}
          />
        </ScrollView>
      ) : null}

      {selectedIds.length >= 2 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.toolBarRow}
        >
          {(
            [
              { mode: "left", label: "Align Left" },
              { mode: "center_h", label: "Center H" },
              { mode: "right", label: "Right" },
              { mode: "top", label: "Top" },
              { mode: "center_v", label: "Middle" },
            ] as const
          ).map((a) => (
            <Pressable
              key={a.mode}
              onPress={() => handleAlign(a.mode)}
              style={styles.toolBtn}
            >
              <Text style={styles.toolBtnText}>{a.label}</Text>
            </Pressable>
          ))}
          {selectedIds.length >= 3 ? (
            <>
              <Pressable onPress={() => handleDistribute("horizontal")} style={styles.toolBtn}>
                <Text style={styles.toolBtnText}>Space H</Text>
              </Pressable>
              <Pressable onPress={() => handleDistribute("vertical")} style={styles.toolBtn}>
                <Text style={styles.toolBtnText}>Space V</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable onPress={handleGroup} style={styles.toolBtn}>
            <Text style={[styles.toolBtnText, { color: "#0A84FF" }]}>Group</Text>
          </Pressable>
        </ScrollView>
      ) : null}

      {showLayersPanel ? (
        <View style={styles.layersCard}>
          <View style={styles.layersTopRow}>
            <Text style={styles.layersTitle}>Room size & layers</Text>
            <View style={styles.roomDimInputs}>
              <TextInput
                value={String(dims.widthMeters)}
                onChangeText={(v) => {
                  const n = Math.max(
                    4,
                    Math.min(300, Number(v.replace(/[^0-9]/g, "")) || dims.widthMeters),
                  );
                  commitLayout((prev) => ({
                    ...prev,
                    dimensions: { ...dims, widthMeters: n },
                  }));
                }}
                keyboardType="number-pad"
                style={styles.dimInput}
              />
              <Text style={styles.dimSep}>×</Text>
              <TextInput
                value={String(dims.heightMeters)}
                onChangeText={(v) => {
                  const n = Math.max(
                    4,
                    Math.min(300, Number(v.replace(/[^0-9]/g, "")) || dims.heightMeters),
                  );
                  commitLayout((prev) => ({
                    ...prev,
                    dimensions: { ...dims, heightMeters: n },
                  }));
                }}
                keyboardType="number-pad"
                style={styles.dimInput}
              />
              <Pressable
                onPress={() => {
                  hapticTick();
                  commitLayout((prev) => ({
                    ...prev,
                    dimensions: { ...dims, unit: dims.unit === "m" ? "ft" : "m" },
                  }));
                }}
                style={styles.unitPill}
              >
                <Text style={styles.unitPillText}>{dims.unit}</Text>
              </Pressable>
            </View>
          </View>
          {(layout.layers ?? []).map((layer) => (
            <View key={layer.id} style={styles.layerRow}>
              <Text style={styles.layerName}>{layer.name}</Text>
              <View style={styles.layerBtns}>
                <Pressable
                  onPress={() => handleToggleLayer(layer.id, "visible")}
                  style={styles.layerIconBtn}
                >
                  <Ionicons
                    name={layer.visible ? "eye-outline" : "eye-off-outline"}
                    size={15}
                    color={layer.visible ? "#FFFFFF" : "rgba(255,255,255,0.3)"}
                  />
                </Pressable>
                <Pressable
                  onPress={() => handleToggleLayer(layer.id, "locked")}
                  style={styles.layerIconBtn}
                >
                  <Ionicons
                    name={layer.locked ? "lock-closed" : "lock-open-outline"}
                    size={15}
                    color={layer.locked ? "#0A84FF" : "rgba(255,255,255,0.4)"}
                  />
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* Interactive 2D / 3D Canvas */}
      <VenueMapCanvas
        layout={layout}
        mode="edit"
        selectedId={primarySelectedId}
        selectedIds={selectedIds}
        multiSelectMode={multiSelectMode}
        onSelectItem={(item) => {
          if (!multiSelectMode) setSelectedIds([item.id]);
          setWorkbenchTab("edit");
        }}
        onSelectionChange={setSelectedIds}
        onMoveItem={handleMoveItem}
        onMoveItems={handleMoveItems}
        onResizeItem={handleResizeItem}
        onRotateItem={handleRotateItem}
        onDragEnd={commitDragHistory}
        showGrid={showGrid}
        snapToGrid={snapToGrid}
        showMeasurements={showMeasurements}
        overlappingIds={overlapReport.overlappingIds}
        height={isWideScreen ? 460 : 320}
        showLegend={false}
      />
    </View>
  );

  const workbenchSection = (
    <View style={isWideScreen ? styles.sideColumn : styles.mobileWorkbench}>
      {/* Clean 3-Tab Workbench: Edit | + Add | Templates */}
      <View style={styles.workbenchTabs} accessibilityRole="tablist">
        {(
          [
            { key: "edit", label: selectedItem ? "Edit" : "Select", icon: "sliders-outline" as const },
            { key: "add", label: "Add item", icon: "add-circle-outline" as const },
            { key: "templates", label: "Templates", icon: "grid-outline" as const },
          ] as const
        ).map((tab) => {
          const active = workbenchTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => {
                hapticTick();
                setWorkbenchTab(tab.key);
              }}
              style={[styles.workbenchTab, active && styles.workbenchTabActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.workbenchTabText, active && styles.workbenchTabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {workbenchTab === "edit" ? (
        selectedItem ? (
          <VenueObjectInspector
            item={selectedItem}
            selectedCount={selectedIds.length}
            dimensions={dims}
            eventTiers={eventTiers}
            onUpdate={(patch) => handleUpdateSelected(patch)}
            onDuplicate={handleDuplicate}
            onCopy={handleCopy}
            onToggleLock={handleToggleLock}
            onReorder={handleReorder}
            onDelete={handleDeleteSelected}
            onGroup={handleGroup}
            onUngroup={handleUngroup}
          />
        ) : (
          <View style={styles.emptyInspector}>
            <Text style={styles.emptyInspectorTitle}>Tap any item on the map</Text>
            <Text style={styles.emptyInspectorText}>
              Drag to move, or tap "+ Add item" to place tables, chairs, VIP booths, or a stage.
            </Text>
            <Pressable
              onPress={() => {
                hapticTick();
                setWorkbenchTab("add");
              }}
              style={styles.emptyAddBtn}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.emptyAddBtnText}>Add item</Text>
            </Pressable>
          </View>
        )
      ) : workbenchTab === "add" ? (
        <View style={styles.panelCard}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.paletteTabRow}
          >
            {PALETTE_GROUPS.map((grp) => {
              const active = activePaletteGroup === grp;
              return (
                <Pressable
                  key={grp}
                  onPress={() => {
                    hapticTick();
                    setActivePaletteGroup(grp);
                  }}
                  style={[styles.paletteTab, active && styles.paletteTabActive]}
                >
                  <Text
                    style={[styles.paletteTabText, active && styles.paletteTabTextActive]}
                  >
                    {grp}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.addGrid}>
            {paletteItems.map((entry) => (
              <Pressable
                key={entry.kind}
                onPress={() => handleAddItem(entry.kind)}
                style={({ pressed }) => [styles.addTile, pressed && styles.addTilePressed]}
                accessibilityRole="button"
              >
                <Ionicons name={entry.icon as any} size={17} color="#0A84FF" />
                <Text style={styles.addTileText} numberOfLines={1}>
                  {entry.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : (
        <View style={styles.panelCard}>
          <View style={styles.templatesTop}>
            <Text style={styles.templatesHint}>Switch starting layout</Text>
            <Pressable
              onPress={() => router.push("/business/venue-designs" as any)}
              hitSlop={8}
            >
              <Text style={styles.manageLink}>Open library</Text>
            </Pressable>
          </View>

          <View style={styles.tplGrid}>
            {savedTemplates.map((tpl) => (
              <Pressable
                key={tpl.id}
                onPress={() => applySavedTemplate(tpl)}
                style={styles.tplBtn}
              >
                <Ionicons name="bookmark" size={13} color="#0A84FF" />
                <Text style={styles.tplBtnText} numberOfLines={1}>
                  {tpl.name}
                </Text>
              </Pressable>
            ))}
            {VENUE_TEMPLATE_META.map((meta) => {
              const active = layout.templateId === meta.id;
              return (
                <Pressable
                  key={meta.id}
                  onPress={() => applyTemplate(meta.id)}
                  style={[styles.tplBtn, active && styles.tplBtnActive]}
                >
                  <Text
                    style={[styles.tplBtnText, active && styles.tplBtnTextActive]}
                    numberOfLines={1}
                  >
                    {meta.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <EventisHeader
        title="Venue Designer"
        align="center"
        onBack={leave}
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
          { paddingBottom: Math.max(insets.bottom, 20) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={isWideScreen ? styles.wideGrid : styles.narrowStack}>
          {canvasSection}
          {workbenchSection}
        </View>
      </ScrollView>

      <VenuePromoRulesModal
        visible={showPromoModal}
        layout={layout}
        selectedIds={selectedIds}
        onClose={() => setShowPromoModal(false)}
        onChangeRules={(nextRules) => {
          commitLayout((prev) => ({
            ...prev,
            promoPricingRules: nextRules,
            updatedAt: new Date().toISOString(),
          }));
        }}
      />
    </KeyboardAvoidingView>
  );
}

function ToolButton({
  icon,
  label,
  active = false,
  disabled = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.toolBtn,
        active && styles.toolBtnActive,
        disabled && styles.toolBtnDisabled,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons
        name={icon}
        size={14}
        color={active ? "#0A0A0D" : disabled ? "rgba(255,255,255,0.26)" : "#E2E8F0"}
      />
      <Text
        style={[
          styles.toolBtnText,
          active && styles.toolBtnTextActive,
          disabled && styles.toolBtnTextDisabled,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#0A0A0D",
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  wideGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 16,
  },
  narrowStack: {
    gap: 12,
  },
  mainColumn: {
    flex: 1.5,
    gap: 9,
  },
  sideColumn: {
    flex: 1,
    maxWidth: 420,
    gap: 10,
  },
  mobileWorkbench: {
    width: "100%",
    gap: 10,
  },
  saveBtn: {
    paddingHorizontal: 14,
    height: 32,
    borderRadius: 10,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  recoveryBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  recoveryText: {
    flex: 1,
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  recoveryBtn: {
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 8,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  recoveryBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  roomNameInput: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    paddingHorizontal: 11,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  quickBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  quickBtnActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  quickBtnDisabled: {
    opacity: 0.45,
  },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    gap: 8,
  },
  metaLineText: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    flex: 1,
  },
  overlapChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
  },
  overlapText: {
    color: "#FCA5A5",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  toolBarRow: {
    gap: 6,
    paddingVertical: 1,
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 9,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  toolBtnActive: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
  },
  toolBtnDisabled: {
    opacity: 0.4,
  },
  toolBtnText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  toolBtnTextActive: {
    color: "#0A0A0D",
    fontFamily: "Inter_600SemiBold",
  },
  toolBtnTextDisabled: {
    color: "rgba(255, 255, 255, 0.3)",
  },
  layersCard: {
    borderRadius: 14,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 12,
    gap: 8,
  },
  layersTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  layersTitle: {
    color: "rgba(255, 255, 255, 0.6)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  roomDimInputs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dimInput: {
    width: 44,
    height: 28,
    borderRadius: 7,
    backgroundColor: "#0E0E12",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  dimSep: {
    color: "rgba(255, 255, 255, 0.45)",
    fontSize: 12,
  },
  unitPill: {
    paddingHorizontal: 8,
    height: 28,
    borderRadius: 7,
    backgroundColor: "#1F1F27",
    alignItems: "center",
    justifyContent: "center",
  },
  unitPillText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  layerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 2,
  },
  layerName: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  layerBtns: {
    flexDirection: "row",
    gap: 6,
  },
  layerIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: "#1D1D24",
    alignItems: "center",
    justifyContent: "center",
  },
  workbenchTabs: {
    flexDirection: "row",
    backgroundColor: "#141418",
    borderRadius: 12,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  workbenchTab: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  workbenchTabActive: {
    backgroundColor: "#23232B",
  },
  workbenchTabText: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  workbenchTabTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
  },
  emptyInspector: {
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    paddingVertical: 22,
    paddingHorizontal: 18,
    alignItems: "center",
    gap: 7,
  },
  emptyInspectorTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  emptyInspectorText: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  emptyAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 6,
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#0A84FF",
  },
  emptyAddBtnText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  panelCard: {
    borderRadius: 16,
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 13,
    gap: 12,
  },
  paletteTabRow: {
    gap: 6,
  },
  paletteTab: {
    paddingHorizontal: 11,
    height: 30,
    borderRadius: 8,
    justifyContent: "center",
    backgroundColor: "#1C1C23",
  },
  paletteTabActive: {
    backgroundColor: "#FFFFFF",
  },
  paletteTabText: {
    color: "rgba(255, 255, 255, 0.65)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  paletteTabTextActive: {
    color: "#0A0A0D",
    fontFamily: "Inter_600SemiBold",
  },
  addGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  addTile: {
    width: "48%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    height: 42,
    borderRadius: 10,
    backgroundColor: "#1B1B22",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.07)",
  },
  addTilePressed: {
    backgroundColor: "#24242E",
  },
  addTileText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  templatesTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  templatesHint: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  manageLink: {
    color: "#0A84FF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  tplGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tplBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 9,
    backgroundColor: "#1B1B22",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  tplBtnActive: {
    backgroundColor: "#FFFFFF",
    borderColor: "#FFFFFF",
  },
  tplBtnText: {
    color: "rgba(255, 255, 255, 0.8)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
    maxWidth: 150,
  },
  tplBtnTextActive: {
    color: "#0A0A0D",
    fontFamily: "Inter_600SemiBold",
  },
});
