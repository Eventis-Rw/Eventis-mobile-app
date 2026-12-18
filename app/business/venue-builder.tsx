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
  const [autosaveTime, setAutosaveTime] = useState<string | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<AutosavedVenueDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Snapshot before drag starts so onDragEnd pushes 1 clean undo step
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

  // Hydrate draft / existing event layout + event ticket tiers + org templates + autosave recovery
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
      void saveVenueAutosaveDraft(scopeKey, layout).then((iso) => {
        const d = new Date(iso);
        setAutosaveTime(
          `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
        );
      });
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
  };

  const applySavedTemplate = (tpl: SavedVenueTemplate) => {
    hapticTick();
    const next = instantiateEventLayoutFromTemplate(tpl, scopeKey);
    commitLayout(() => next);
    const first = next.items.find((i) => i.bookable)?.id;
    setSelectedIds(first ? [first] : []);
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

  const handleSaveRoom = async () => {
    hapticRefreshDone();
    const toSave: VenueLayout = { ...layout, snapToGrid };
    await saveDraftVenueLayout(toSave);
    if (eventId && eventId !== "draft") {
      await saveEventVenueLayout({ ...toSave, eventId });
    }
    await clearVenueAutosaveDraft(scopeKey);
    router.back();
  };

  const dims = layout.dimensions ?? DEFAULT_VENUE_DIMENSIONS;

  const editorCanvasColumn = (
    <View style={styles.mainColumn}>
      {/* Draft Recovery Banner */}
      {recoverableDraft ? (
        <View style={styles.recoveryBanner}>
          <Ionicons name="refresh-circle-outline" size={18} color="#38BDF8" />
          <Text style={styles.recoveryText}>
            Unsaved autosave draft found. Restore previous edits?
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
            <Ionicons name="close" size={16} color="#94A3B8" />
          </Pressable>
        </View>
      ) : null}

      {/* Venue Name + Save Reusable Template + My Designs */}
      <View style={styles.nameRow}>
        <TextInput
          value={layout.name}
          onChangeText={(name) =>
            setHistory((prev) => replaceEditorPresent(prev, { ...prev.present, name }))
          }
          placeholder="Venue design name (e.g. Kigali Arena VIP)"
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
              {templateSavedNotice ? "Saved" : "Save Template"}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Live Capacity, Revenue, Overlap & Autosave Strip */}
      <View style={styles.statsStrip}>
        <View style={styles.statChip}>
          <Ionicons name="people-outline" size={13} color="#F5B82E" />
          <Text style={styles.statText}>{summary.totalSeats.toLocaleString()} seats</Text>
        </View>
        <View style={styles.statChip}>
          <Ionicons name="grid-outline" size={13} color="#38BDF8" />
          <Text style={styles.statText}>{summary.totalBookable} bookable</Text>
        </View>
        {summary.estimatedMaxRevenue > 0 ? (
          <View style={styles.statChip}>
            <Ionicons name="cash-outline" size={13} color="#22C55E" />
            <Text style={styles.statText}>
              RWF {summary.estimatedMaxRevenue.toLocaleString()}
            </Text>
          </View>
        ) : null}
        {overlapReport.pairs.length > 0 ? (
          <Pressable
            onPress={() => {
              hapticWarning();
              setSelectedIds([overlapReport.pairs[0].aId]);
            }}
            style={styles.overlapChip}
          >
            <Ionicons name="warning-outline" size={13} color="#FCA5A5" />
            <Text style={styles.overlapText}>
              {overlapReport.pairs.length} overlap{overlapReport.pairs.length > 1 ? "s" : ""}
            </Text>
          </Pressable>
        ) : null}
        {autosaveTime ? (
          <Text style={styles.autosaveLabel}>Autosaved {autosaveTime}</Text>
        ) : null}
      </View>

      {/* Primary Pro CAD Toolbar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.toolBarRow}
      >
        <ToolButton
          icon="arrow-undo-outline"
          label="Undo"
          disabled={history.past.length === 0}
          onPress={() => {
            hapticTick();
            setHistory(undoEditorHistory);
          }}
        />
        <ToolButton
          icon="arrow-redo-outline"
          label="Redo"
          disabled={history.future.length === 0}
          onPress={() => {
            hapticTick();
            setHistory(redoEditorHistory);
          }}
        />
        <ToolButton
          icon="clipboard-outline"
          label="Copy"
          disabled={selectedIds.length === 0}
          onPress={handleCopy}
        />
        <ToolButton
          icon="documents-outline"
          label={clipboard.length > 0 ? `Paste (${clipboard.length})` : "Paste"}
          disabled={clipboard.length === 0}
          onPress={handlePaste}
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
          icon="resize-outline"
          label="Measure"
          active={showMeasurements}
          onPress={() => {
            hapticTick();
            setShowMeasurements((v) => !v);
          }}
        />
        <ToolButton
          icon="list-outline"
          label="Auto #"
          onPress={handleAutoNumber}
        />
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

      {/* Multi-Select Alignment & Distribution Bar */}
      {selectedIds.length >= 2 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.alignBar}
        >
          <Text style={styles.alignHeading}>Align ({selectedIds.length}):</Text>
          {(
            [
              { mode: "left", label: "Left" },
              { mode: "center_h", label: "Center H" },
              { mode: "right", label: "Right" },
              { mode: "top", label: "Top" },
              { mode: "center_v", label: "Middle V" },
              { mode: "bottom", label: "Bottom" },
            ] as const
          ).map((a) => (
            <Pressable
              key={a.mode}
              onPress={() => handleAlign(a.mode)}
              style={styles.alignChip}
            >
              <Text style={styles.alignChipText}>{a.label}</Text>
            </Pressable>
          ))}
          {selectedIds.length >= 3 ? (
            <>
              <Pressable onPress={() => handleDistribute("horizontal")} style={styles.alignChip}>
                <Text style={[styles.alignChipText, { color: "#38BDF8" }]}>Distribute H</Text>
              </Pressable>
              <Pressable onPress={() => handleDistribute("vertical")} style={styles.alignChip}>
                <Text style={[styles.alignChipText, { color: "#38BDF8" }]}>Distribute V</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable onPress={handleGroup} style={styles.alignChip}>
            <Text style={[styles.alignChipText, { color: "#F5B82E" }]}>Group</Text>
          </Pressable>
        </ScrollView>
      ) : null}

      {/* Collapsible Layers & Room Dimensions Panel */}
      {showLayersPanel ? (
        <View style={styles.layersCard}>
          <View style={styles.layersTopRow}>
            <Text style={styles.sectionLabel}>LAYERS & ROOM DIMENSIONS</Text>
            <View style={styles.roomDimInputs}>
              <TextInput
                value={String(dims.widthMeters)}
                onChangeText={(v) => {
                  const n = Math.max(4, Math.min(300, Number(v.replace(/[^0-9]/g, "")) || dims.widthMeters));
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
                  const n = Math.max(4, Math.min(300, Number(v.replace(/[^0-9]/g, "")) || dims.heightMeters));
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
                  style={[styles.layerIconBtn, !layer.visible && styles.layerIconBtnDim]}
                >
                  <Ionicons
                    name={layer.visible ? "eye-outline" : "eye-off-outline"}
                    size={15}
                    color={layer.visible ? "#FFFFFF" : "#64748B"}
                  />
                </Pressable>
                <Pressable
                  onPress={() => handleToggleLayer(layer.id, "locked")}
                  style={[styles.layerIconBtn, layer.locked && styles.layerIconBtnWarn]}
                >
                  <Ionicons
                    name={layer.locked ? "lock-closed" : "lock-open-outline"}
                    size={15}
                    color={layer.locked ? "#F5B82E" : "#94A3B8"}
                  />
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* Interactive 2D/3D Venue Canvas */}
      <VenueMapCanvas
        layout={layout}
        mode="edit"
        selectedId={primarySelectedId}
        selectedIds={selectedIds}
        multiSelectMode={multiSelectMode}
        onSelectItem={(item) => {
          if (!multiSelectMode) setSelectedIds([item.id]);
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
        height={isWideScreen ? 460 : 350}
        showLegend
      />

      {/* Categorized 26-Object Add Palette */}
      <View style={styles.paletteSection}>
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
                <Text style={[styles.paletteTabText, active && styles.paletteTabTextActive]}>
                  {grp}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.paletteRow}
        >
          {paletteItems.map((entry) => (
            <Pressable
              key={entry.kind}
              onPress={() => handleAddItem(entry.kind)}
              style={({ pressed }) => [styles.addChip, pressed && { opacity: 0.78 }]}
              accessibilityRole="button"
            >
              <Ionicons name={entry.icon as any} size={14} color="#F5B82E" />
              <Text style={styles.addChipText}>+ {entry.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {/* Templates & Saved Venue Designs Switcher */}
      <View style={styles.templatesBlock}>
        <View style={styles.templatesHeader}>
          <Text style={styles.sectionLabel}>TEMPLATES & MY VENUE DESIGNS</Text>
          <Pressable
            onPress={() => router.push("/business/venue-designs" as any)}
            hitSlop={8}
          >
            <Text style={styles.manageLink}>Manage all →</Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.templateRow}
        >
          {savedTemplates.map((tpl) => (
            <Pressable
              key={tpl.id}
              onPress={() => applySavedTemplate(tpl)}
              style={styles.savedTplChip}
            >
              <Ionicons name="bookmark" size={12} color="#F5B82E" />
              <Text style={styles.savedTplText} numberOfLines={1}>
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
                style={[styles.tplChip, active && styles.tplChipActive]}
              >
                <Ionicons
                  name={meta.icon}
                  size={13}
                  color={active ? "#141108" : "rgba(255,255,255,0.72)"}
                />
                <Text style={[styles.tplText, active && styles.tplTextActive]}>
                  {meta.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );

  const inspectorColumn = (
    <View style={isWideScreen ? styles.sideColumn : styles.mobileInspectorWrap}>
      {selectedItem ? (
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
          <Ionicons name="hand-left-outline" size={20} color="#F5B82E" />
          <Text style={styles.emptyInspectorTitle}>Select any venue object</Text>
          <Text style={styles.emptyInspectorText}>
            Tap an object on the canvas to drag, resize with the blue handle, rotate with the gold knob, or configure ticket categories, chairs, pricing & availability.
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <EventisHeader
        title="2D & 3D Venue Designer"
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
          { paddingBottom: Math.max(insets.bottom, 20) + 36 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={isWideScreen ? styles.wideGrid : styles.narrowStack}>
          {editorCanvasColumn}
          {inspectorColumn}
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
        color={active ? "#141108" : disabled ? "rgba(255,255,255,0.28)" : "#E2E8F0"}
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
    backgroundColor: "#09090C",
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
    gap: 14,
  },
  mainColumn: {
    flex: 1.55,
    gap: 11,
  },
  sideColumn: {
    flex: 1,
    maxWidth: 420,
  },
  mobileInspectorWrap: {
    width: "100%",
  },
  saveBtn: {
    paddingHorizontal: 15,
    height: 32,
    borderRadius: 999,
    backgroundColor: "#F5B82E",
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: {
    color: "#141108",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  recoveryBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.35)",
  },
  recoveryText: {
    flex: 1,
    color: "#E0F2FE",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  recoveryBtn: {
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 999,
    backgroundColor: "#38BDF8",
    alignItems: "center",
    justifyContent: "center",
  },
  recoveryBtnText: {
    color: "#082F49",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  roomNameInput: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  reuseBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.35)",
  },
  reuseBtnText: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  statsStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 7,
  },
  statChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  statText: {
    color: "#E2E8F0",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  overlapChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(239, 68, 68, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.45)",
  },
  overlapText: {
    color: "#FCA5A5",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  autosaveLabel: {
    marginLeft: "auto",
    color: "rgba(255,255,255,0.42)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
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
    borderRadius: 10,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  toolBtnActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  toolBtnDisabled: {
    opacity: 0.45,
  },
  toolBtnText: {
    color: "#E2E8F0",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  toolBtnTextActive: {
    color: "#141108",
  },
  toolBtnTextDisabled: {
    color: "rgba(255,255,255,0.35)",
  },
  alignBar: {
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  alignHeading: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  alignChip: {
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 8,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  alignChipText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  layersCard: {
    borderRadius: 14,
    padding: 12,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    gap: 8,
  },
  layersTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  roomDimInputs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dimInput: {
    width: 44,
    height: 28,
    borderRadius: 8,
    backgroundColor: "#0D0D11",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    color: "#FFFFFF",
    textAlign: "center",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  dimSep: {
    color: "rgba(255,255,255,0.45)",
    fontSize: 12,
  },
  unitPill: {
    paddingHorizontal: 8,
    height: 28,
    borderRadius: 8,
    backgroundColor: "rgba(56, 189, 248, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  unitPillText: {
    color: "#38BDF8",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  layerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  layerName: {
    color: "#E2E8F0",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  layerBtns: {
    flexDirection: "row",
    gap: 6,
  },
  layerIconBtn: {
    width: 30,
    height: 28,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.07)",
    alignItems: "center",
    justifyContent: "center",
  },
  layerIconBtnDim: {
    opacity: 0.5,
  },
  layerIconBtnWarn: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
  },
  paletteSection: {
    gap: 8,
  },
  paletteTabRow: {
    gap: 6,
  },
  paletteTab: {
    paddingHorizontal: 11,
    height: 28,
    borderRadius: 999,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  paletteTabActive: {
    backgroundColor: "rgba(245, 184, 46, 0.16)",
    borderColor: "#F5B82E",
  },
  paletteTabText: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  paletteTabTextActive: {
    color: "#F5B82E",
  },
  paletteRow: {
    gap: 7,
  },
  addChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    height: 34,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
  },
  addChipText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  templatesBlock: {
    gap: 8,
  },
  templatesHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionLabel: {
    color: "rgba(255,255,255,0.48)",
    fontSize: 10.5,
    letterSpacing: 0.9,
    fontFamily: "Inter_700Bold",
  },
  manageLink: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  templateRow: {
    gap: 7,
  },
  savedTplChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.45)",
    maxWidth: 180,
  },
  savedTplText: {
    color: "#F5B82E",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  tplChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    height: 32,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
  },
  tplChipActive: {
    backgroundColor: "#F5B82E",
    borderColor: "#F5B82E",
  },
  tplText: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  tplTextActive: {
    color: "#141108",
  },
  emptyInspector: {
    borderRadius: 18,
    padding: 18,
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
    alignItems: "center",
    gap: 6,
  },
  emptyInspectorTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  emptyInspectorText: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
});
