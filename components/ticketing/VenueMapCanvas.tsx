import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient as SvgGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";

import { VENUE_OVERVIEW_FOCUS, Venue3DViewport } from "@/components/ticketing/Venue3DViewport";
import { VenueFocusCard } from "@/components/ticketing/VenueFocusCard";
import {
  availableSeatsForItem,
  isVenueItemSoldOut,
  resolveItemAvailabilityStatus,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import {
  SEAT_STATUS_SPECS,
  type SeatAvailabilityStatus,
  type VenueSeat,
} from "@/types/venue";
import { hapticTick, hapticWarning } from "@/utils/haptics";
import {
  DEFAULT_VENUE_DIMENSIONS,
  formatItemDimensions,
  generateSeatsForItem,
  measureDistanceBetweenItems,
  snapToGridCoord,
} from "@/utils/venueGeometry";

import { showsIndividualSeats, venue3DKey, type Venue3DFocus } from "@/utils/venue3dProtocol";

type VenueViewMode = "arrange" | "3d";

interface VenueMapCanvasProps {
  layout: VenueLayout;
  /** `"select"` = buyer picks an available table/zone; `"edit"` = organiser drags, resizes & rotates items. */
  mode: "select" | "edit";
  selectedId?: string | null;
  selectedIds?: string[];
  multiSelectMode?: boolean;
  onSelectItem?: (item: VenueItem) => void;
  onSelectionChange?: (ids: string[]) => void;
  onSelectSeat?: (item: VenueItem, seat: VenueSeat) => void;
  /** Seats already in the buyer's selection, shown as picked in 3D. */
  pickedSeatIds?: string[];
  /** On the flat plan, show the details card first instead of selecting on tap. 3D always does this for buyers. */
  confirmSelection?: boolean;
  /** Called during single-item drag in `"edit"` mode with normalized `x, y` (0..100). Enables the flat Arrange plan; without it the venue is 3D only. */
  onMoveItem?: (id: string, x: number, y: number) => void;
  /** Called during multi-item / grouped drag in `"edit"` mode. */
  onMoveItems?: (updates: Array<{ id: string; x: number; y: number }>) => void;
  onResizeItem?: (id: string, width: number, height: number) => void;
  onRotateItem?: (id: string, rotation: number) => void;
  onDragEnd?: () => void;
  /** Optional slot for a custom 3D renderer; defaults to interactive Three.js Venue3DViewport. */
  render3DView?: () => React.ReactNode;
  /** Disable WebGL 3D view and fall back to tilted SVG perspective if explicitly needed. */
  disableWebGL3D?: boolean;
  showGrid?: boolean;
  snapToGrid?: boolean;
  gridSize?: number;
  showMeasurements?: boolean;
  overlappingIds?: Set<string>;
  /** Optional fullscreen expand button shown inside the 3D viewport. */
  onExpand3D?: () => void;
  /** Show subtle first-time orbit/tap hint in the 3D viewport. */
  showGestureHint?: boolean;
  /** Compact 3-state customer legend vs full 6-state legend. */
  legendVariant?: "compact" | "full";
  height?: number;
  showLegend?: boolean;
}

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const CANVAS_UNITS = 100;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(deg: number): number {
  const m = ((deg % 360) + 360) % 360;
  return Math.round(m / 5) * 5;
}

/**
 * Interactive 3D venue, plus the flat Arrange plan where organisers drag, resize & rotate items.
 * Supports all 26 Eventis venue object types, true rotation, resize & rotate handles,
 * snap-to-grid, alignment guides, measurements, overlap warnings, multi-select,
 * layer visibility/locking, LOD large-venue rendering, and non-color-only 8-state indicators.
 */
export function VenueMapCanvas({
  layout,
  mode,
  selectedId,
  selectedIds,
  multiSelectMode = false,
  onSelectItem,
  onSelectionChange,
  onSelectSeat,
  pickedSeatIds,
  confirmSelection = false,
  onMoveItem,
  onMoveItems,
  onResizeItem,
  onRotateItem,
  onDragEnd,
  render3DView,
  disableWebGL3D = false,
  showGrid = true,
  snapToGrid,
  gridSize,
  showMeasurements = false,
  overlappingIds,
  onExpand3D,
  showGestureHint = false,
  legendVariant,
  height = 330,
  showLegend = true,
}: VenueMapCanvasProps) {
  // Items can only be dragged on the flat plan, so the builder keeps it; everywhere else is 3D only
  const canArrange = mode === "edit" && Boolean(onMoveItem);
  const [builderView, setBuilderView] = useState<VenueViewMode>("arrange");
  const viewMode: VenueViewMode = canArrange ? builderView : "3d";
  const [focus, setFocus] = useState<Venue3DFocus>(VENUE_OVERVIEW_FOCUS);
  const [seatViewSupported, setSeatViewSupported] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [stageSize, setStageSize] = useState({ width: 320, height });
  const [activeGuides, setActiveGuides] = useState<{ x?: number; y?: number }>({});

  const effectiveSnap = snapToGrid ?? layout.snapToGrid ?? true;
  const effectiveGrid = Math.max(1, gridSize ?? layout.gridSize ?? 2);
  const dimensions = layout.dimensions ?? DEFAULT_VENUE_DIMENSIONS;

  const resolvedSelectedIds = useMemo(() => {
    if (selectedIds && selectedIds.length > 0) return selectedIds;
    return selectedId ? [selectedId] : [];
  }, [selectedIds, selectedId]);
  const confirmFocusId = confirmSelection && mode === "select" ? focus.itemId : null;
  const selectedIdSet = useMemo(
    () => new Set(confirmFocusId ? [confirmFocusId] : resolvedSelectedIds),
    [confirmFocusId, resolvedSelectedIds],
  );
  const primarySelectedId = resolvedSelectedIds[0] ?? null;

  // Animated 0 -> 1 progress for smooth flat <-> 3D tilt transition (fallback when render3DView not provided)
  const tiltAnim = useRef(new Animated.Value(viewMode === "3d" ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(tiltAnim, {
      toValue: viewMode === "3d" ? 1 : 0,
      tension: 120,
      friction: 16,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [viewMode, tiltAnim]);

  const is3D = viewMode === "3d";

  const hiddenLayerIds = useMemo(() => {
    const set = new Set<string>();
    for (const layer of layout.layers ?? []) {
      if (!layer.visible) set.add(layer.id);
    }
    return set;
  }, [layout.layers]);

  const lockedLayerIds = useMemo(() => {
    const set = new Set<string>();
    for (const layer of layout.layers ?? []) {
      if (layer.locked) set.add(layer.id);
    }
    return set;
  }, [layout.layers]);

  const visibleItems = useMemo(() => {
    return layout.items.filter(
      (item) =>
        item.visible !== false &&
        (!item.layerId || !hiddenLayerIds.has(item.layerId)),
    );
  }, [layout.items, hiddenLayerIds]);

  // Drop the focused section when another venue is loaded or the section is removed
  const venueKey = venue3DKey(layout);
  const [focusVenueKey, setFocusVenueKey] = useState(venueKey);
  if (focusVenueKey !== venueKey) {
    setFocusVenueKey(venueKey);
    setFocus(VENUE_OVERVIEW_FOCUS);
  } else if (focus.itemId && !visibleItems.some((i) => i.id === focus.itemId)) {
    setFocus(VENUE_OVERVIEW_FOCUS);
  }

  // Refs for smooth PanResponder without re-creating mid-gesture
  const visibleItemsRef = useRef(visibleItems);
  visibleItemsRef.current = visibleItems;
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const snapRef = useRef(effectiveSnap);
  snapRef.current = effectiveSnap;
  const gridRef = useRef(effectiveGrid);
  gridRef.current = effectiveGrid;
  const multiSelectRef = useRef(multiSelectMode);
  multiSelectRef.current = multiSelectMode;
  const selectedIdsRef = useRef(resolvedSelectedIds);
  selectedIdsRef.current = resolvedSelectedIds;
  const lockedLayerRef = useRef(lockedLayerIds);
  lockedLayerRef.current = lockedLayerIds;
  const onSelectRef = useRef(onSelectItem);
  onSelectRef.current = onSelectItem;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const onSelectSeatRef = useRef(onSelectSeat);
  onSelectSeatRef.current = onSelectSeat;
  const confirmRef = useRef(confirmSelection);
  confirmRef.current = confirmSelection;
  const onMoveRef = useRef(onMoveItem);
  onMoveRef.current = onMoveItem;
  const onMoveItemsRef = useRef(onMoveItems);
  onMoveItemsRef.current = onMoveItems;
  const onResizeRef = useRef(onResizeItem);
  onResizeRef.current = onResizeItem;
  const onRotateRef = useRef(onRotateItem);
  onRotateRef.current = onRotateItem;
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;

  type DragAction =
    | {
        kind: "move";
        targets: Array<{ id: string; startX: number; startY: number }>;
        moved: boolean;
      }
    | {
        kind: "resize";
        itemId: string;
        startW: number;
        startH: number;
        moved: boolean;
      }
    | {
        kind: "rotate";
        itemId: string;
        centerX: number;
        centerY: number;
        moved: boolean;
      }
    | {
        kind: "pan";
        startPanX: number;
        startPanY: number;
      };

  const dragStateRef = useRef<DragAction | null>(null);

  const screenToNorm = (locX: number, locY: number): { nx: number; ny: number } => {
    const { width: w, height: h } = stageSizeRef.current;
    if (!w || !h) return { nx: 50, ny: 50 };
    const z = zoomRef.current;
    const p = panRef.current;
    const cx = w / 2;
    const cy = h / 2;
    const unscaledX = (locX - cx - p.x) / z + cx;
    const unscaledY = (locY - cy - p.y) / z + cy;
    return {
      nx: (unscaledX / w) * CANVAS_UNITS,
      ny: (unscaledY / h) * CANVAS_UNITS,
    };
  };

  const isItemLocked = (item: VenueItem) =>
    Boolean(item.locked || (item.layerId && lockedLayerRef.current.has(item.layerId)));

  const hitTestHandles = (
    nx: number,
    ny: number,
  ): { kind: "resize" | "rotate"; item: VenueItem } | null => {
    if (modeRef.current !== "edit") return null;
    const selId = selectedIdsRef.current[0];
    if (!selId || selectedIdsRef.current.length > 1) return null;
    const item = visibleItemsRef.current.find((i) => i.id === selId);
    if (!item || isItemLocked(item)) return null;

    const rad = ((item.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // Resize handle at bottom-right corner
    const rxLocal = item.width / 2 + 1.2;
    const ryLocal = item.height / 2 + 1.2;
    const resizeX = item.x + rxLocal * cos - ryLocal * sin;
    const resizeY = item.y + rxLocal * sin + ryLocal * cos;
    if (Math.hypot(nx - resizeX, ny - resizeY) <= 4.2) {
      return { kind: "resize", item };
    }

    // Rotate knob at top-center
    const rotLocalY = -(item.height / 2 + 4.8);
    const rotX = item.x - rotLocalY * sin;
    const rotY = item.y + rotLocalY * cos;
    if (Math.hypot(nx - rotX, ny - rotY) <= 4.2) {
      return { kind: "rotate", item };
    }
    return null;
  };

  const hitTestItem = (normX: number, normY: number): VenueItem | undefined => {
    const ordered = [...visibleItemsRef.current]
      .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
      .reverse();
    return ordered.find((item) => {
      if (modeRef.current === "select" && !item.bookable) return false;
      // Rotate tap point into item's local unrotated space for accurate rotated hit-testing
      const rad = -(((item.rotation ?? 0) * Math.PI) / 180);
      const dx = normX - item.x;
      const dy = normY - item.y;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      const halfW = Math.max(item.width / 2, 5.5);
      const halfH = Math.max(item.height / 2, 5.5);
      return Math.abs(lx) <= halfW && Math.abs(ly) <= halfH;
    });
  };

  const hitTestSeat = (
    item: VenueItem,
    normX: number,
    normY: number,
  ): VenueSeat | undefined => {
    if (!item.seatMap || item.seatMap.length === 0) return undefined;
    const rad = -(((item.rotation ?? 0) * Math.PI) / 180);
    const dx = normX - item.x;
    const dy = normY - item.y;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    return item.seatMap.find((s) => Math.hypot(lx - s.offsetX, ly - s.offsetY) <= 2.4);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3,
        onPanResponderGrant: (evt) => {
          const { nx, ny } = screenToNorm(
            evt.nativeEvent.locationX,
            evt.nativeEvent.locationY,
          );

          // 1. Check direct manipulation handles (resize / rotate) first
          const handleHit = hitTestHandles(nx, ny);
          if (handleHit) {
            hapticTick();
            if (handleHit.kind === "resize") {
              dragStateRef.current = {
                kind: "resize",
                itemId: handleHit.item.id,
                startW: handleHit.item.width,
                startH: handleHit.item.height,
                moved: false,
              };
            } else {
              dragStateRef.current = {
                kind: "rotate",
                itemId: handleHit.item.id,
                centerX: handleHit.item.x,
                centerY: handleHit.item.y,
                moved: false,
              };
            }
            return;
          }

          // 2. Check object hit
          const hit = hitTestItem(nx, ny);
          if (!hit) {
            if (zoomRef.current > 1.01) {
              dragStateRef.current = {
                kind: "pan",
                startPanX: panRef.current.x,
                startPanY: panRef.current.y,
              };
            } else {
              dragStateRef.current = null;
            }
            return;
          }

          if (modeRef.current === "select") {
            if (confirmRef.current) {
              const seat = hit.bookMode === "seat" ? hitTestSeat(hit, nx, ny) : undefined;
              hapticTick();
              setFocus({ itemId: hit.id, seatId: seat?.id ?? null, view: "section" });
              dragStateRef.current = null;
              return;
            }
            if (onSelectSeatRef.current && hit.bookMode === "seat") {
              const seatHit = hitTestSeat(hit, nx, ny);
              if (seatHit && seatHit.status === "available") {
                hapticTick();
                onSelectSeatRef.current(hit, seatHit);
                dragStateRef.current = null;
                return;
              }
            }
            if (isVenueItemSoldOut(hit)) {
              hapticWarning();
            } else {
              hapticTick();
              onSelectRef.current?.(hit);
            }
            dragStateRef.current = null;
            return;
          }

          // Edit mode selection + arm drag
          hapticTick();
          let nextSelection: string[];
          if (multiSelectRef.current) {
            const cur = new Set(selectedIdsRef.current);
            if (cur.has(hit.id)) cur.delete(hit.id);
            else cur.add(hit.id);
            nextSelection = Array.from(cur);
          } else if (hit.groupId) {
            nextSelection = visibleItemsRef.current
              .filter((i) => i.groupId === hit.groupId)
              .map((i) => i.id);
          } else if (selectedIdsRef.current.includes(hit.id) && selectedIdsRef.current.length > 1) {
            nextSelection = selectedIdsRef.current;
          } else {
            nextSelection = [hit.id];
          }

          onSelectionChangeRef.current?.(nextSelection);
          onSelectRef.current?.(hit);

          if (isItemLocked(hit)) {
            hapticWarning();
            dragStateRef.current = null;
            return;
          }

          const moveTargets = visibleItemsRef.current
            .filter((i) => nextSelection.includes(i.id) && !isItemLocked(i))
            .map((i) => ({ id: i.id, startX: i.x, startY: i.y }));

          dragStateRef.current = {
            kind: "move",
            targets: moveTargets,
            moved: false,
          };
        },
        onPanResponderMove: (evt, g) => {
          const drag = dragStateRef.current;
          if (!drag) return;
          const { width: w, height: h } = stageSizeRef.current;
          if (!w || !h) return;

          if (drag.kind === "pan") {
            const maxOffset = ((zoomRef.current - 1) * Math.max(w, h)) / 2 + 40;
            setPan({
              x: clamp(drag.startPanX + g.dx, -maxOffset, maxOffset),
              y: clamp(drag.startPanY + g.dy, -maxOffset, maxOffset),
            });
            return;
          }

          if (modeRef.current !== "edit") return;
          const dxNorm = (g.dx / (w * zoomRef.current)) * CANVAS_UNITS;
          const dyNorm = (g.dy / (h * zoomRef.current)) * CANVAS_UNITS;

          if (drag.kind === "move") {
            const snap = (v: number) =>
              snapRef.current ? snapToGridCoord(v, gridRef.current) : Number(v.toFixed(1));
            const first = drag.targets[0];
            if (!first) return;

            let nextFirstX = clamp(snap(first.startX + dxNorm), 4, 96);
            let nextFirstY = clamp(snap(first.startY + dyNorm), 4, 96);

            // Smart magnetic alignment guides against other items (within 1.2 units)
            const targetIdSet = new Set(drag.targets.map((t) => t.id));
            let guideX: number | undefined;
            let guideY: number | undefined;
            for (const other of visibleItemsRef.current) {
              if (targetIdSet.has(other.id)) continue;
              if (guideX === undefined && Math.abs(other.x - nextFirstX) < 1.2) {
                nextFirstX = other.x;
                guideX = other.x;
              }
              if (guideY === undefined && Math.abs(other.y - nextFirstY) < 1.2) {
                nextFirstY = other.y;
                guideY = other.y;
              }
            }
            setActiveGuides({ x: guideX, y: guideY });

            const appliedDx = nextFirstX - first.startX;
            const appliedDy = nextFirstY - first.startY;
            drag.moved = true;

            if (drag.targets.length > 1 && onMoveItemsRef.current) {
              onMoveItemsRef.current(
                drag.targets.map((t) => ({
                  id: t.id,
                  x: clamp(Number((t.startX + appliedDx).toFixed(1)), 4, 96),
                  y: clamp(Number((t.startY + appliedDy).toFixed(1)), 4, 96),
                })),
              );
            } else {
              onMoveRef.current?.(first.id, nextFirstX, nextFirstY);
            }
            return;
          }

          if (drag.kind === "resize") {
            const snap = (v: number) =>
              snapRef.current ? snapToGridCoord(v, 1) : Number(v.toFixed(1));
            const nextW = clamp(snap(drag.startW + dxNorm * 2), 4, 88);
            const nextH = clamp(snap(drag.startH + dyNorm * 2), 3, 72);
            drag.moved = true;
            onResizeRef.current?.(drag.itemId, nextW, nextH);
            return;
          }

          if (drag.kind === "rotate") {
            const { nx, ny } = screenToNorm(
              evt.nativeEvent.locationX,
              evt.nativeEvent.locationY,
            );
            const angleRad = Math.atan2(ny - drag.centerY, nx - drag.centerX);
            const angleDeg = normalizeAngle((angleRad * 180) / Math.PI + 90);
            drag.moved = true;
            onRotateRef.current?.(drag.itemId, angleDeg);
          }
        },
        onPanResponderRelease: () => {
          const drag = dragStateRef.current;
          setActiveGuides({});
          dragStateRef.current = null;
          if (drag && "moved" in drag && drag.moved) {
            onDragEndRef.current?.();
          }
        },
        onPanResponderTerminate: () => {
          setActiveGuides({});
          dragStateRef.current = null;
        },
      }),
    [],
  );

  // Order items by zIndex, then elevation, then Y
  const sortedItems = useMemo(() => {
    return [...visibleItems].sort((a, b) => {
      const zDiff = (a.zIndex ?? 0) - (b.zIndex ?? 0);
      if (zDiff !== 0) return zDiff;
      const eDiff = (a.elevation ?? 0) - (b.elevation ?? 0);
      if (eDiff !== 0) return eDiff;
      return a.y - b.y;
    });
  }, [visibleItems]);

  const stageFocal = useMemo(
    () => visibleItems.find((i) => i.kind === "stage" || i.kind === "dj_booth"),
    [visibleItems],
  );

  const rotateX = tiltAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "36deg"],
  });
  const rotateZ = tiltAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "-4deg"],
  });
  const perspectiveScale = tiltAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.92],
  });

  const toggleViewMode = (next: VenueViewMode) => {
    if (next === viewMode) return;
    hapticTick();
    setBuilderView(next);
  };

  const adjustZoom = (delta: number) => {
    hapticTick();
    setZoom((z) => {
      const next = clamp(Number((z + delta).toFixed(2)), 0.75, 3.0);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const resetViewport = () => {
    hapticTick();
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Measurement line between 2 selected items when showMeasurements is enabled
  const pairMeasure = useMemo(() => {
    if (!showMeasurements || resolvedSelectedIds.length !== 2) return null;
    const a = visibleItems.find((i) => i.id === resolvedSelectedIds[0]);
    const b = visibleItems.find((i) => i.id === resolvedSelectedIds[1]);
    if (!a || !b) return null;
    return {
      a,
      b,
      ...measureDistanceBetweenItems(a, b, dimensions),
    };
  }, [showMeasurements, resolvedSelectedIds, visibleItems, dimensions]);

  const gridLines = useMemo(() => {
    if (!showGrid) return [];
    const step = zoom >= 1.75 ? 5 : 10;
    const lines: number[] = [];
    for (let p = step; p < 100; p += step) lines.push(p);
    return lines;
  }, [showGrid, zoom]);

  const primarySelectedItem = useMemo(
    () => (primarySelectedId ? visibleItems.find((i) => i.id === primarySelectedId) ?? null : null),
    [visibleItems, primarySelectedId],
  );

  // Buyer's focused section / seat, resolved from the live layout so availability stays current
  const focusItem = useMemo(
    () => (focus.itemId ? visibleItems.find((i) => i.id === focus.itemId) ?? null : null),
    [visibleItems, focus.itemId],
  );
  const focusSeat = focus.seatId
    ? focusItem?.seatMap?.find((s) => s.id === focus.seatId) ?? null
    : null;
  const focusNeedsSeat = Boolean(
    focusItem?.bookMode === "seat" &&
      focusItem.kind !== "standing_zone" &&
      focusItem.seatMap?.length &&
      showsIndividualSeats(visibleItems),
  );
  const showFocusCard = mode === "select" && Boolean(focusItem) && (is3D ? !render3DView && !disableWebGL3D : confirmSelection);
  const canBookFocus = Boolean(onSelectItem || onSelectSeat);

  const chooseFocus = () => {
    if (!focusItem) return;
    if (isVenueItemSoldOut(focusItem)) {
      hapticWarning();
      return;
    }
    hapticTick();
    if (focusNeedsSeat && focusSeat && onSelectSeat) onSelectSeat(focusItem, focusSeat);
    else onSelectItem?.(focusItem);
    setFocus({ itemId: focusItem.id, seatId: null, view: "section" });
  };

  const seeFocusView = () => {
    if (!focusItem) return;
    hapticTick();
    setFocus({ itemId: focusItem.id, seatId: focus.seatId, view: "seat" });
    if (!is3D) toggleViewMode("3d");
  };

  // Level-of-detail threshold for large stadiums/arenas (> 400 total seats zoomed out)
  const useLodSeats = useMemo(() => {
    const totalSeats = visibleItems.reduce((sum, it) => sum + (it.bookable ? it.seats : 0), 0);
    return totalSeats > 400 && zoom < 1.35;
  }, [visibleItems, zoom]);

  return (
    <View style={styles.wrapper}>
      {/* Builder controls: Arrange / 3D switcher + Zoom + Fit */}
      {canArrange ? (
      <View style={styles.toolbar}>
        <View style={styles.modeToggle}>
          {(["arrange", "3d"] as const).map((m) => {
            const active = viewMode === m;
            return (
              <Pressable
                key={m}
                onPress={() => toggleViewMode(m)}
                style={[styles.modePill, active && styles.modePillActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={m === "3d" ? "cube-outline" : "move-outline"}
                  size={13}
                  color={active ? "#FFFFFF" : "rgba(255,255,255,0.72)"}
                />
                <Text style={[styles.modePillText, active && styles.modePillTextActive]}>
                  {m === "3d" ? "3D" : "Arrange"}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.zoomRow}>
          {showMeasurements ? (
            <View style={styles.dimBadge}>
              <Text style={styles.dimBadgeText}>
                {dimensions.widthMeters}×{dimensions.heightMeters}
                {dimensions.unit}
              </Text>
            </View>
          ) : null}

          {is3D && !render3DView && !disableWebGL3D ? null : (
          <View style={styles.zoomBtns}>
            <Pressable
              onPress={() => adjustZoom(-0.25)}
              disabled={zoom <= 0.75}
              style={[styles.zoomBtn, zoom <= 0.75 && { opacity: 0.35 }]}
              accessibilityRole="button"
              accessibilityLabel="Zoom out"
            >
              <Ionicons name="remove" size={14} color="#FFFFFF" />
            </Pressable>
            <Pressable onPress={resetViewport} accessibilityRole="button" accessibilityLabel="Reset zoom">
              <Text style={styles.zoomLabel}>{Math.round(zoom * 100)}%</Text>
            </Pressable>
            <Pressable
              onPress={() => adjustZoom(0.25)}
              disabled={zoom >= 3.0}
              style={[styles.zoomBtn, zoom >= 3.0 && { opacity: 0.35 }]}
              accessibilityRole="button"
              accessibilityLabel="Zoom in"
            >
              <Ionicons name="add" size={14} color="#FFFFFF" />
            </Pressable>
          </View>
          )}
        </View>
      </View>
      ) : null}

      {/* Three.js venue in 3D, flat SVG plan while arranging */}
      <View style={[styles.viewport, { height }]}>
        {is3D && (render3DView || !disableWebGL3D) ? (
          render3DView ? (
            render3DView()
          ) : (
            <Venue3DViewport
              layout={layout}
              selectedIds={resolvedSelectedIds}
              height={height}
              pickedSeatIds={pickedSeatIds}
              focus={mode === "select" ? focus : undefined}
              onFocusChange={mode === "select" ? setFocus : undefined}
              onSeatViewSupport={setSeatViewSupported}
              onExpand={onExpand3D}
              showGestureHint={showGestureHint}
              onSelectItem={(item) => {
                onSelectionChange?.([item.id]);
                onSelectItem?.(item);
              }}
            />
          )
        ) : (
          <Animated.View
            {...panResponder.panHandlers}
            onLayout={(e) => {
              const { width, height: h } = e.nativeEvent.layout;
              if (width > 0 && h > 0) setStageSize({ width, height: h });
            }}
            style={[
              styles.canvasPlane,
              {
                transform: [
                  { perspective: 920 },
                  { translateX: pan.x },
                  { translateY: pan.y },
                  { scale: Animated.multiply(perspectiveScale, zoom) },
                  { rotateX },
                  { rotateZ },
                ],
              },
            ]}
          >
            <Svg
              width="100%"
              height="100%"
              viewBox={`0 0 ${CANVAS_UNITS} ${CANVAS_UNITS}`}
              preserveAspectRatio="none"
            >
              <Defs>
                <RadialGradient
                  id="stageGlow"
                  cx={`${stageFocal?.x ?? 50}%`}
                  cy={`${stageFocal?.y ?? 12}%`}
                  r="55%"
                >
                  <Stop offset="0%" stopColor="#0A84FF" stopOpacity="0.22" />
                  <Stop offset="55%" stopColor="#0A84FF" stopOpacity="0.05" />
                  <Stop offset="100%" stopColor="#0A0A0E" stopOpacity="0" />
                </RadialGradient>
                <SvgGradient id="stageTop" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#0A84FF" stopOpacity="0.34" />
                  <Stop offset="100%" stopColor="#0A84FF" stopOpacity="0.14" />
                </SvgGradient>
                <SvgGradient id="goldSelected" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0%" stopColor="#5EAFFF" />
                  <Stop offset="100%" stopColor="#0A84FF" />
                </SvgGradient>
              </Defs>

              {/* 3D Room Floor Slab Shadow when tilted */}
              {is3D ? (
                <Rect
                  x={2.5}
                  y={4.5}
                  width={95}
                  height={95}
                  rx={7}
                  fill="rgba(0, 0, 0, 0.55)"
                />
              ) : null}

              {/* Room Floor Surface */}
              <Rect
                x={2}
                y={2}
                width={96}
                height={96}
                rx={5}
                fill="#0E0E13"
                stroke={is3D ? "rgba(10, 132, 255, 0.28)" : "rgba(255, 255, 255, 0.14)"}
                strokeWidth={0.6}
              />

              {/* Stage Ambient Spotlight */}
              <Rect x={2} y={2} width={96} height={96} rx={5} fill="url(#stageGlow)" />

              {/* Blueprint Grid */}
              {gridLines.map((pos) => (
                <React.Fragment key={pos}>
                  <Line
                    x1={pos}
                    y1={2}
                    x2={pos}
                    y2={98}
                    stroke={pos % 20 === 0 ? "rgba(255,255,255,0.065)" : "rgba(255,255,255,0.028)"}
                    strokeWidth={pos % 20 === 0 ? 0.3 : 0.2}
                  />
                  <Line
                    x1={2}
                    y1={pos}
                    x2={98}
                    y2={pos}
                    stroke={pos % 20 === 0 ? "rgba(255,255,255,0.065)" : "rgba(255,255,255,0.028)"}
                    strokeWidth={pos % 20 === 0 ? 0.3 : 0.2}
                  />
                </React.Fragment>
              ))}

              {/* Smart Magnetic Alignment Guides */}
              {activeGuides.x !== undefined ? (
                <Line
                  x1={activeGuides.x}
                  y1={2}
                  x2={activeGuides.x}
                  y2={98}
                  stroke="#38BDF8"
                  strokeWidth={0.45}
                  strokeDasharray="1.5 1"
                />
              ) : null}
              {activeGuides.y !== undefined ? (
                <Line
                  x1={2}
                  y1={activeGuides.y}
                  x2={98}
                  y2={activeGuides.y}
                  stroke="#38BDF8"
                  strokeWidth={0.45}
                  strokeDasharray="1.5 1"
                />
              ) : null}

              {/* Venue Objects */}
              {sortedItems.map((item) => {
                const isSelected = selectedIdSet.has(item.id);
                const status = resolveItemAvailabilityStatus(item, isSelected);
                const soldOut = isVenueItemSoldOut(item);
                const avail = availableSeatsForItem(item);
                const isOverlapping = Boolean(overlappingIds?.has(item.id));
                const depth = is3D
                  ? item.elevation === 3
                    ? 4.2
                    : item.elevation === 2
                      ? 3.2
                      : item.elevation === 1
                        ? 2.0
                        : 0.9
                  : 0;

                return (
                  <VenueItemSvg
                    key={item.id}
                    item={item}
                    isSelected={isSelected}
                    status={status}
                    soldOut={soldOut}
                    availableSeats={avail}
                    isOverlapping={isOverlapping}
                    isLocked={isItemLocked(item)}
                    showMeasurements={showMeasurements}
                    dimensions={dimensions}
                    useLodSeats={useLodSeats}
                    depth={depth}
                    is3D={is3D}
                  />
                );
              })}

              {/* Direct Manipulation Handles (Resize + Rotate) for single selected unlocked item in Edit Mode */}
              {mode === "edit" &&
              primarySelectedItem &&
              resolvedSelectedIds.length === 1 &&
              !isItemLocked(primarySelectedItem) ? (
                <G
                  transform={`rotate(${primarySelectedItem.rotation ?? 0} ${primarySelectedItem.x} ${primarySelectedItem.y})`}
                >
                  {/* Selection bounding dashed frame */}
                  <Rect
                    x={primarySelectedItem.x - primarySelectedItem.width / 2 - 1}
                    y={primarySelectedItem.y - primarySelectedItem.height / 2 - 1}
                    width={primarySelectedItem.width + 2}
                    height={primarySelectedItem.height + 2}
                    rx={1.5}
                    fill="none"
                    stroke="#0A84FF"
                    strokeWidth={0.45}
                    strokeDasharray="1.6 1"
                  />
                  {/* Rotate stalk & knob (top center) */}
                  <Line
                    x1={primarySelectedItem.x}
                    y1={primarySelectedItem.y - primarySelectedItem.height / 2 - 1}
                    x2={primarySelectedItem.x}
                    y2={primarySelectedItem.y - primarySelectedItem.height / 2 - 4.5}
                    stroke="#0A84FF"
                    strokeWidth={0.45}
                  />
                  <Circle
                    cx={primarySelectedItem.x}
                    cy={primarySelectedItem.y - primarySelectedItem.height / 2 - 4.8}
                    r={1.7}
                    fill="#0A84FF"
                    stroke="#FFFFFF"
                    strokeWidth={0.45}
                  />
                  {/* Resize handle (bottom-right corner) */}
                  <Rect
                    x={primarySelectedItem.x + primarySelectedItem.width / 2 - 0.3}
                    y={primarySelectedItem.y + primarySelectedItem.height / 2 - 0.3}
                    width={3}
                    height={3}
                    rx={0.7}
                    fill="#38BDF8"
                    stroke="#0A0A0E"
                    strokeWidth={0.45}
                  />
                </G>
              ) : null}

              {/* Distance Ruler between 2 selected objects */}
              {pairMeasure ? (
                <G>
                  <Line
                    x1={pairMeasure.a.x}
                    y1={pairMeasure.a.y}
                    x2={pairMeasure.b.x}
                    y2={pairMeasure.b.y}
                    stroke="#38BDF8"
                    strokeWidth={0.55}
                    strokeDasharray="1.5 1"
                  />
                  <Rect
                    x={(pairMeasure.a.x + pairMeasure.b.x) / 2 - 6}
                    y={(pairMeasure.a.y + pairMeasure.b.y) / 2 - 2.4}
                    width={12}
                    height={4.6}
                    rx={1.5}
                    fill="#0F172A"
                    stroke="#38BDF8"
                    strokeWidth={0.4}
                  />
                  <SvgText
                    x={(pairMeasure.a.x + pairMeasure.b.x) / 2}
                    y={(pairMeasure.a.y + pairMeasure.b.y) / 2 + 0.8}
                    fill="#38BDF8"
                    fontSize={2.1}
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {pairMeasure.formatted}
                  </SvgText>
                </G>
              ) : null}
            </Svg>
          </Animated.View>
        )}

        {showFocusCard && focusItem ? (
          <VenueFocusCard
            item={focusItem}
            seat={focusSeat}
            layout={layout}
            needsSeat={focusNeedsSeat}
            seatPicked={Boolean(focusSeat && pickedSeatIds?.includes(focusSeat.id))}
            onSeeView={focus.view !== "seat" && seatViewSupported ? seeFocusView : undefined}
            onChoose={canBookFocus ? chooseFocus : undefined}
            onClose={() => setFocus(VENUE_OVERVIEW_FOCUS)}
          />
        ) : null}
      </View>

      {/* Non-Color-Only Status Legend (Symbol + Color + Label) */}
      {showLegend ? (
        <View style={styles.legend}>
          {(
            (legendVariant ?? (mode === "select" ? "compact" : "full")) === "compact"
              ? (["available", "selected", "sold_paid"] as SeatAvailabilityStatus[])
              : (["available", "selected", "temporarily_reserved", "payment_pending", "sold_paid", "blocked"] as SeatAvailabilityStatus[])
          ).map(
            (st) => {
              const spec = SEAT_STATUS_SPECS[st];
              const displayLabel =
                (legendVariant ?? (mode === "select" ? "compact" : "full")) === "compact" && st === "sold_paid"
                  ? "Unavailable"
                  : spec.shortLabel;
              return (
                <View key={st} style={styles.legendItem}>
                  <View
                    style={[
                      styles.legendBadge,
                      { backgroundColor: spec.color, borderColor: spec.stroke },
                    ]}
                  >
                    <Text style={[styles.legendSymbol, { color: spec.stroke }]}>
                      {spec.symbol}
                    </Text>
                  </View>
                  <Text style={styles.legendLabel}>{displayLabel}</Text>
                </View>
              );
            },
          )}
        </View>
      ) : null}
    </View>
  );
}

function VenueItemSvg({
  item,
  isSelected,
  status,
  soldOut,
  availableSeats,
  isOverlapping,
  isLocked,
  showMeasurements,
  dimensions,
  useLodSeats,
  depth,
  is3D,
}: {
  item: VenueItem;
  isSelected: boolean;
  status: SeatAvailabilityStatus;
  soldOut: boolean;
  availableSeats: number;
  isOverlapping: boolean;
  isLocked: boolean;
  showMeasurements: boolean;
  dimensions: typeof DEFAULT_VENUE_DIMENSIONS;
  useLodSeats: boolean;
  depth: number;
  is3D: boolean;
}) {
  const left = item.x - item.width / 2;
  const top = item.y - item.height / 2;
  const rot = item.rotation ?? 0;
  const statusSpec = SEAT_STATUS_SPECS[status];
  const strokeOverride = isOverlapping
    ? "#EF4444"
    : isSelected
      ? "#FFFFFF"
      : statusSpec.stroke;

  const renderGroupWrap = (children: React.ReactNode) => (
    <G transform={rot !== 0 ? `rotate(${rot} ${item.x} ${item.y})` : undefined}>
      {children}
      {isOverlapping ? (
        <Circle cx={left + item.width - 1} cy={top + 1} r={1.6} fill="#EF4444" />
      ) : null}
      {isLocked ? (
        <SvgText
          x={left + 2}
          y={top + 2.8}
          fill="#0A84FF"
          fontSize={2.1}
          fontWeight="700"
        >
          🔒
        </SvgText>
      ) : null}
      {showMeasurements && isSelected ? (
        <SvgText
          x={item.x}
          y={top + item.height + 3.2}
          fill="#38BDF8"
          fontSize={2.0}
          fontWeight="700"
          textAnchor="middle"
        >
          {formatItemDimensions(item, dimensions)}
        </SvgText>
      ) : null}
    </G>
  );

  // 1. Non-bookable architectural, production & facility objects
  if (!item.bookable) {
    const isFocal = item.kind === "stage" || item.kind === "dj_booth" || item.kind === "platform";
    const isFloor = item.kind === "dance_floor";
    const isExit = item.kind === "emergency_exit";
    const isEntry = item.kind === "entrance" || item.kind === "registration";
    const isTech =
      item.kind === "sound_booth" ||
      item.kind === "lighting_rig" ||
      item.kind === "camera_position";
    const isWall = item.kind === "wall";

    const fill = isFocal
      ? "url(#stageTop)"
      : isFloor
        ? "rgba(255, 255, 255, 0.03)"
        : isExit
          ? "rgba(239, 68, 68, 0.16)"
          : isEntry
            ? "rgba(34, 197, 94, 0.14)"
            : isTech
              ? "rgba(168, 85, 247, 0.18)"
              : isWall
                ? "rgba(148, 163, 184, 0.55)"
                : "rgba(255, 255, 255, 0.07)";

    const stroke = isOverlapping
      ? "#EF4444"
      : isSelected
        ? "#0A84FF"
        : isFocal
          ? "rgba(10, 132, 255, 0.7)"
          : isExit
            ? "#EF4444"
            : isEntry
              ? "#22C55E"
              : isTech
                ? "#C084FC"
                : "rgba(255, 255, 255, 0.22)";

    return renderGroupWrap(
      <>
        {is3D && depth > 0 && !isFloor ? (
          <Rect
            x={left}
            y={top + depth}
            width={item.width}
            height={item.height}
            rx={isWall ? 0.6 : 2.6}
            fill={isFocal ? "rgba(180, 83, 9, 0.45)" : "rgba(0,0,0,0.65)"}
          />
        ) : null}
        <Rect
          x={left}
          y={top}
          width={item.width}
          height={item.height}
          rx={isWall ? 0.6 : isFloor ? 4.5 : 2.6}
          fill={fill}
          stroke={stroke}
          strokeWidth={isSelected || isOverlapping ? 0.85 : 0.45}
          strokeDasharray={isFloor || isOverlapping ? "2 1.4" : undefined}
        />
        {!isWall ? (
          <SvgText
            x={item.x}
            y={item.y + 0.9}
            fill={isFocal ? "#0A84FF" : isExit ? "#FCA5A5" : "rgba(255, 255, 255, 0.72)"}
            fontSize={Math.min(2.6, Math.max(1.7, item.height * 0.28))}
            fontWeight="700"
            textAnchor="middle"
          >
            {item.label}
          </SvgText>
        ) : null}
      </>,
    );
  }

  // 2. Individual Chair
  if (item.kind === "chair") {
    const r = Math.min(item.width, item.height) / 2;
    return renderGroupWrap(
      <>
        <Circle
          cx={item.x}
          cy={item.y}
          r={r}
          fill={isSelected ? "url(#goldSelected)" : statusSpec.color}
          stroke={strokeOverride}
          strokeWidth={isSelected ? 0.75 : 0.5}
        />
        <SvgText
          x={item.x}
          y={item.y + 0.8}
          fill={isSelected ? "#FFFFFF" : statusSpec.textColor}
          fontSize={1.9}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
      </>,
    );
  }

  // 3. Seating Row (Straight or Curved with individual seats or LOD bar)
  if (item.kind === "seating_row") {
    const seats = item.seatMap && item.seatMap.length > 0 ? item.seatMap : generateSeatsForItem(item);
    return renderGroupWrap(
      <>
        <Rect
          x={left}
          y={top}
          width={item.width}
          height={item.height}
          rx={2}
          fill={isSelected ? "rgba(10, 132, 255,0.2)" : "rgba(255,255,255,0.04)"}
          stroke={strokeOverride}
          strokeWidth={isSelected || isOverlapping ? 0.75 : 0.35}
          strokeDasharray={isOverlapping ? "1.6 1" : undefined}
        />
        {!useLodSeats && seats.length > 0 && seats.length <= 36 ? (
          seats.map((seat) => {
            const sSpec = SEAT_STATUS_SPECS[isSelected ? "selected" : seat.status];
            return (
              <Circle
                key={seat.id}
                cx={item.x + seat.offsetX}
                cy={item.y + seat.offsetY}
                r={Math.min(1.25, Math.max(0.65, item.width / (seats.length * 2.8)))}
                fill={sSpec.color}
                stroke={sSpec.stroke}
                strokeWidth={0.35}
              />
            );
          })
        ) : null}
        <SvgText
          x={item.x}
          y={top - 0.8}
          fill={isSelected ? "#0A84FF" : "rgba(255,255,255,0.72)"}
          fontSize={1.85}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label} ({availableSeats}/{item.seats})
        </SvgText>
      </>,
    );
  }

  // 4. Round Table with auto-arranged chair dots
  if (item.kind === "round_table" || item.shape === "circle") {
    const r = Math.min(item.width, item.height) / 2;
    const seats =
      !useLodSeats && item.seats > 0
        ? item.seatMap && item.seatMap.length > 0
          ? item.seatMap
          : generateSeatsForItem(item)
        : [];

    return renderGroupWrap(
      <>
        {is3D && depth > 0 ? (
          <Ellipse
            cx={item.x}
            cy={item.y + depth}
            rx={r}
            ry={r * 0.95}
            fill={isSelected ? "rgba(10, 132, 255, 0.45)" : "rgba(0, 0, 0, 0.72)"}
          />
        ) : null}

        {seats.map((seat) => {
          const sSpec = SEAT_STATUS_SPECS[isSelected ? "selected" : seat.status];
          return (
            <Circle
              key={seat.id}
              cx={item.x + seat.offsetX}
              cy={item.y + seat.offsetY}
              r={1.0}
              fill={sSpec.stroke}
              fillOpacity={seat.status === "sold_paid" ? 0.35 : 0.85}
            />
          );
        })}

        <Circle
          cx={item.x}
          cy={item.y}
          r={r}
          fill={isSelected ? "url(#goldSelected)" : statusSpec.color}
          stroke={strokeOverride}
          strokeWidth={isSelected || isOverlapping ? 0.8 : 0.55}
          strokeDasharray={
            status === "temporarily_reserved" || isOverlapping ? "1.6 1" : undefined
          }
        />
        <SvgText
          x={item.x}
          y={item.y + 0.2}
          fill={isSelected ? "#FFFFFF" : "#FFFFFF"}
          fontSize={2.4}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
        <SvgText
          x={item.x}
          y={item.y + 2.9}
          fill={isSelected ? "rgba(255,255,255,0.88)" : statusSpec.stroke}
          fontSize={1.75}
          fontWeight="700"
          textAnchor="middle"
        >
          {statusSpec.symbol} {soldOut ? statusSpec.shortLabel : `${availableSeats}p`}
        </SvgText>
      </>,
    );
  }

  // 5. Square / Rect / Conference Tables with perimeter chairs
  if (
    item.kind === "square_table" ||
    item.kind === "rect_table" ||
    item.kind === "conference_table"
  ) {
    const seats =
      !useLodSeats && item.seats > 0
        ? item.seatMap && item.seatMap.length > 0
          ? item.seatMap
          : generateSeatsForItem(item)
        : [];
    return renderGroupWrap(
      <>
        {is3D && depth > 0 ? (
          <Rect
            x={left}
            y={top + depth}
            width={item.width}
            height={item.height}
            rx={1.8}
            fill="rgba(0,0,0,0.68)"
          />
        ) : null}
        {seats.map((seat) => {
          const sSpec = SEAT_STATUS_SPECS[isSelected ? "selected" : seat.status];
          return (
            <Circle
              key={seat.id}
              cx={item.x + seat.offsetX}
              cy={item.y + seat.offsetY}
              r={0.95}
              fill={sSpec.stroke}
              fillOpacity={seat.status === "sold_paid" ? 0.35 : 0.85}
            />
          );
        })}
        <Rect
          x={left}
          y={top}
          width={item.width}
          height={item.height}
          rx={1.8}
          fill={isSelected ? "url(#goldSelected)" : statusSpec.color}
          stroke={strokeOverride}
          strokeWidth={isSelected || isOverlapping ? 0.8 : 0.55}
          strokeDasharray={
            status === "temporarily_reserved" || isOverlapping ? "1.6 1" : undefined
          }
        />
        <SvgText
          x={item.x}
          y={item.y + 0.2}
          fill={isSelected ? "#FFFFFF" : "#FFFFFF"}
          fontSize={2.3}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
        <SvgText
          x={item.x}
          y={item.y + 2.8}
          fill={isSelected ? "rgba(255,255,255,0.88)" : statusSpec.stroke}
          fontSize={1.7}
          fontWeight="700"
          textAnchor="middle"
        >
          {statusSpec.symbol} {soldOut ? statusSpec.shortLabel : `${availableSeats}p`}
        </SvgText>
      </>,
    );
  }

  // 6. VIP Booth, VVIP Section, Standing Zone, Exhibition Booth, Custom Bookable
  const isVipBooth = item.kind === "vip_booth" || item.kind === "vvip_section";
  return renderGroupWrap(
    <>
      {is3D && depth > 0 ? (
        <Rect
          x={left}
          y={top + depth}
          width={item.width}
          height={item.height}
          rx={3.2}
          fill={isSelected ? "rgba(10, 132, 255, 0.45)" : "rgba(0, 0, 0, 0.62)"}
        />
      ) : null}
      <Rect
        x={left}
        y={top}
        width={item.width}
        height={item.height}
        rx={3.2}
        fill={isSelected ? "url(#goldSelected)" : statusSpec.color}
        stroke={strokeOverride}
        strokeWidth={isSelected || isOverlapping ? 0.85 : 0.55}
        strokeDasharray={
          status === "temporarily_reserved" || isOverlapping ? "1.8 1.1" : undefined
        }
      />
      {isVipBooth ? (
        <Path
          d={`M ${left + 2.0} ${top + item.height - 2.0} L ${left + 2.0} ${top + 2.0} L ${left + item.width - 2.0} ${top + 2.0} L ${left + item.width - 2.0} ${top + item.height - 2.0}`}
          fill="none"
          stroke={isSelected ? "rgba(255,255,255,0.42)" : "rgba(10, 132, 255,0.35)"}
          strokeWidth={0.5}
        />
      ) : null}
      <SvgText
        x={item.x}
        y={item.y + 0.2}
        fill={isSelected ? "#FFFFFF" : "#FFFFFF"}
        fontSize={2.4}
        fontWeight="700"
        textAnchor="middle"
      >
        {item.label}
      </SvgText>
      <SvgText
        x={item.x}
        y={item.y + 3.0}
        fill={isSelected ? "rgba(20,17,8,0.8)" : statusSpec.stroke}
        fontSize={1.75}
        fontWeight="700"
        textAnchor="middle"
      >
        {statusSpec.symbol} {soldOut ? statusSpec.shortLabel : `${availableSeats} open`}
      </SvgText>
    </>,
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 10,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  modeToggle: {
    flexDirection: "row",
    alignItems: "center",
    padding: 3,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    gap: 2,
  },
  modePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  modePillActive: {
    backgroundColor: "#0A84FF",
  },
  modePillText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  modePillTextActive: {
    color: "#FFFFFF",
  },
  zoomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dimBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(56, 189, 248, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(56, 189, 248, 0.3)",
  },
  dimBadgeText: {
    color: "#38BDF8",
    fontSize: 10.5,
    fontFamily: "Inter_700Bold",
  },
  zoomBtns: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  zoomBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  zoomLabel: {
    color: "rgba(255, 255, 255, 0.82)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    minWidth: 36,
    textAlign: "center",
  },
  viewport: {
    width: "100%",
    borderRadius: 20,
    backgroundColor: "#08080A",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.09)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  canvasPlane: {
    width: "100%",
    height: "100%",
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  legendBadge: {
    width: 16,
    height: 16,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  legendSymbol: {
    fontSize: 9.5,
    fontWeight: "700",
  },
  legendLabel: {
    color: "rgba(255, 255, 255, 0.66)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
});
