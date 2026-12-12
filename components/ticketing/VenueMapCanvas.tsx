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
  Line,
  LinearGradient as SvgGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";

import {
  availableSeatsForItem,
  isVenueItemSoldOut,
  type VenueItem,
  type VenueLayout,
} from "@/services/venueLayoutService";
import { hapticTick, hapticWarning } from "@/utils/haptics";

export type VenueViewMode = "2d" | "3d";

interface VenueMapCanvasProps {
  layout: VenueLayout;
  /** `"select"` = buyer picks an available table/zone; `"edit"` = organiser drags & configures items. */
  mode: "select" | "edit";
  selectedId?: string | null;
  onSelectItem?: (item: VenueItem) => void;
  /** Called during drag in `"edit"` mode with normalized `x, y` (0..100). */
  onMoveItem?: (id: string, x: number, y: number) => void;
  initialViewMode?: VenueViewMode;
  height?: number;
  showLegend?: boolean;
}

const USE_NATIVE_DRIVER = Platform.OS !== "web";
const CANVAS_UNITS = 100;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function snapCoord(v: number): number {
  return Math.round(v / 2) * 2;
}

/**
 * Interactive 2D Blueprint & 3D Architectural Perspective Venue Map.
 * Renders stages, DJ booths, bars, round tables with chair dots, VIP booths,
 * and standing zones from a single lightweight layout schema at 60fps.
 */
export function VenueMapCanvas({
  layout,
  mode,
  selectedId,
  onSelectItem,
  onMoveItem,
  initialViewMode = "2d",
  height = 310,
  showLegend = true,
}: VenueMapCanvasProps) {
  const [viewMode, setViewMode] = useState<VenueViewMode>(initialViewMode);
  const [zoom, setZoom] = useState(1);
  const [stageSize, setStageSize] = useState({ width: 320, height });

  // Animated 0 -> 1 progress for smooth 2D <-> 3D tilt transition
  const tiltAnim = useRef(new Animated.Value(initialViewMode === "3d" ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(tiltAnim, {
      toValue: viewMode === "3d" ? 1 : 0,
      tension: 120,
      friction: 16,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [viewMode, tiltAnim]);

  const is3D = viewMode === "3d";

  // Keep latest props in refs so PanResponder stays silky without recreating mid-drag
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;
  const onSelectRef = useRef(onSelectItem);
  onSelectRef.current = onSelectItem;
  const onMoveRef = useRef(onMoveItem);
  onMoveRef.current = onMoveItem;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const dragStateRef = useRef<{
    itemId: string;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  const hitTestItem = (normX: number, normY: number): VenueItem | undefined => {
    // Check top-rendered (bookable & elevated) items first
    const ordered = [...layoutRef.current.items].reverse();
    return ordered.find((item) => {
      if (modeRef.current === "select" && !item.bookable) return false;
      const halfW = Math.max(item.width / 2, 7.5);
      const halfH = Math.max(item.height / 2, 7.5);
      return (
        normX >= item.x - halfW &&
        normX <= item.x + halfW &&
        normY >= item.y - halfH &&
        normY <= item.y + halfH
      );
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) =>
          modeRef.current === "edit" && (Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3),
        onPanResponderGrant: (evt) => {
          const { width: w, height: h } = stageSizeRef.current;
          if (!w || !h) return;
          const normX = (evt.nativeEvent.locationX / w) * CANVAS_UNITS;
          const normY = (evt.nativeEvent.locationY / h) * CANVAS_UNITS;
          const hit = hitTestItem(normX, normY);
          if (!hit) {
            dragStateRef.current = null;
            return;
          }
          if (modeRef.current === "select") {
            if (isVenueItemSoldOut(hit)) {
              hapticWarning();
            } else {
              hapticTick();
              onSelectRef.current?.(hit);
            }
            dragStateRef.current = null;
            return;
          }
          // Edit mode: select immediately and arm drag
          hapticTick();
          onSelectRef.current?.(hit);
          dragStateRef.current = {
            itemId: hit.id,
            startX: hit.x,
            startY: hit.y,
            moved: false,
          };
        },
        onPanResponderMove: (_, g) => {
          const drag = dragStateRef.current;
          if (!drag || modeRef.current !== "edit") return;
          const { width: w, height: h } = stageSizeRef.current;
          if (!w || !h) return;
          const dxNorm = (g.dx / w) * CANVAS_UNITS;
          const dyNorm = (g.dy / h) * CANVAS_UNITS;
          const nextX = clamp(snapCoord(drag.startX + dxNorm), 8, 92);
          const nextY = clamp(snapCoord(drag.startY + dyNorm), 8, 92);
          drag.moved = true;
          onMoveRef.current?.(drag.itemId, nextX, nextY);
        },
        onPanResponderRelease: () => {
          dragStateRef.current = null;
        },
        onPanResponderTerminate: () => {
          dragStateRef.current = null;
        },
      }),
    [],
  );

  // Order items back-to-front so 3D pedestals stack cleanly by Y & elevation
  const sortedItems = useMemo(() => {
    return [...layout.items].sort((a, b) => {
      const eDiff = (a.elevation ?? 0) - (b.elevation ?? 0);
      if (eDiff !== 0) return eDiff;
      return a.y - b.y;
    });
  }, [layout.items]);

  const stageFocal = useMemo(
    () => layout.items.find((i) => i.kind === "stage" || i.kind === "dj_booth"),
    [layout.items],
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
    setViewMode(next);
  };

  const adjustZoom = (delta: number) => {
    hapticTick();
    setZoom((z) => clamp(Number((z + delta).toFixed(2)), 1, 1.8));
  };

  return (
    <View style={styles.wrapper}>
      {/* Top Floating Controls: 2D / 3D Switcher + Zoom */}
      <View style={styles.toolbar}>
        <View style={styles.modeToggle}>
          {(["2d", "3d"] as const).map((m) => {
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
                  name={m === "3d" ? "cube-outline" : "grid-outline"}
                  size={13}
                  color={active ? "#141108" : "rgba(255,255,255,0.72)"}
                />
                <Text style={[styles.modePillText, active && styles.modePillTextActive]}>
                  {m.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.zoomRow}>
          {mode === "edit" ? (
            <View style={styles.dragHintChip}>
              <Ionicons name="move-outline" size={12} color="#F5B82E" />
              <Text style={styles.dragHintText}>Drag items</Text>
            </View>
          ) : (
            <View style={styles.zoomBtns}>
              <Pressable
                onPress={() => adjustZoom(-0.25)}
                disabled={zoom <= 1}
                style={[styles.zoomBtn, zoom <= 1 && { opacity: 0.35 }]}
                accessibilityRole="button"
                accessibilityLabel="Zoom out"
              >
                <Ionicons name="remove" size={14} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.zoomLabel}>{Math.round(zoom * 100)}%</Text>
              <Pressable
                onPress={() => adjustZoom(0.25)}
                disabled={zoom >= 1.75}
                style={[styles.zoomBtn, zoom >= 1.75 && { opacity: 0.35 }]}
                accessibilityRole="button"
                accessibilityLabel="Zoom in"
              >
                <Ionicons name="add" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        </View>
      </View>

      {/* Architectural Room Viewport */}
      <View style={[styles.viewport, { height }]}>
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
                <Stop offset="0%" stopColor="#F5B82E" stopOpacity="0.22" />
                <Stop offset="55%" stopColor="#F5B82E" stopOpacity="0.05" />
                <Stop offset="100%" stopColor="#0A0A0E" stopOpacity="0" />
              </RadialGradient>
              <SvgGradient id="stageTop" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#F5B82E" stopOpacity="0.34" />
                <Stop offset="100%" stopColor="#F5B82E" stopOpacity="0.14" />
              </SvgGradient>
              <SvgGradient id="goldSelected" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0%" stopColor="#FDE047" />
                <Stop offset="100%" stopColor="#F5B82E" />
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
              rx={6}
              fill="#0E0E13"
              stroke={is3D ? "rgba(245, 184, 46, 0.28)" : "rgba(255, 255, 255, 0.12)"}
              strokeWidth={0.6}
            />

            {/* Stage Ambient Spotlight */}
            <Rect x={2} y={2} width={96} height={96} rx={6} fill="url(#stageGlow)" />

            {/* Subtle Architectural Blueprint Grid */}
            {[20, 40, 60, 80].map((pos) => (
              <React.Fragment key={pos}>
                <Line
                  x1={pos}
                  y1={2}
                  x2={pos}
                  y2={98}
                  stroke="rgba(255,255,255,0.045)"
                  strokeWidth={0.3}
                />
                <Line
                  x1={2}
                  y1={pos}
                  x2={98}
                  y2={pos}
                  stroke="rgba(255,255,255,0.045)"
                  strokeWidth={0.3}
                />
              </React.Fragment>
            ))}

            {/* Venue Objects */}
            {sortedItems.map((item) => {
              const isSelected = item.id === selectedId;
              const soldOut = isVenueItemSoldOut(item);
              const avail = availableSeatsForItem(item);
              const depth = is3D
                ? item.elevation === 2
                  ? 3.4
                  : item.elevation === 1
                    ? 2.2
                    : 1.0
                : 0;

              return (
                <VenueItemSvg
                  key={item.id}
                  item={item}
                  isSelected={isSelected}
                  soldOut={soldOut}
                  availableSeats={avail}
                  depth={depth}
                  is3D={is3D}
                />
              );
            })}
          </Svg>
        </Animated.View>
      </View>

      {/* Crisp Color Legend */}
      {showLegend ? (
        <View style={styles.legend}>
          <LegendDot color="#F5B82E" label="Selected" />
          <LegendDot color="rgba(245, 184, 46, 0.55)" outlined label="VIP / Table" />
          <LegendDot color="rgba(255, 255, 255, 0.34)" outlined label="Regular" />
          <LegendDot color="rgba(255, 255, 255, 0.12)" label="Sold" />
        </View>
      ) : null}
    </View>
  );
}

function VenueItemSvg({
  item,
  isSelected,
  soldOut,
  availableSeats,
  depth,
  is3D,
}: {
  item: VenueItem;
  isSelected: boolean;
  soldOut: boolean;
  availableSeats: number;
  depth: number;
  is3D: boolean;
}) {
  const left = item.x - item.width / 2;
  const top = item.y - item.height / 2;
  const isVip = item.kind === "vip_booth" || item.elevation === 1;

  // Non-bookable architectural landmarks (Stage, DJ Booth, Dance Floor, Bar, Entrance)
  if (!item.bookable) {
    const isFocal = item.kind === "stage" || item.kind === "dj_booth";
    const isFloor = item.kind === "dance_floor";
    return (
      <>
        {is3D && depth > 0 && !isFloor ? (
          <Rect
            x={left}
            y={top + depth}
            width={item.width}
            height={item.height}
            rx={3}
            fill={isFocal ? "rgba(180, 83, 9, 0.45)" : "rgba(0,0,0,0.65)"}
          />
        ) : null}
        <Rect
          x={left}
          y={top}
          width={item.width}
          height={item.height}
          rx={isFloor ? 5 : 3}
          fill={
            isFocal
              ? "url(#stageTop)"
              : isFloor
                ? "rgba(255, 255, 255, 0.03)"
                : "rgba(255, 255, 255, 0.06)"
          }
          stroke={
            isSelected
              ? "#F5B82E"
              : isFocal
                ? "rgba(245, 184, 46, 0.65)"
                : "rgba(255, 255, 255, 0.18)"
          }
          strokeWidth={isSelected ? 0.9 : 0.45}
          strokeDasharray={isFloor ? "2 1.5" : undefined}
        />
        <SvgText
          x={item.x}
          y={item.y + 1.1}
          fill={isFocal ? "#F5B82E" : "rgba(255, 255, 255, 0.54)"}
          fontSize={2.7}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
      </>
    );
  }

  // Bookable Round Table with individual seat dots around circumference
  if (item.kind === "round_table") {
    const r = Math.min(item.width, item.height) / 2;
    const chairOrbit = r + 1.9;
    const chairCount = clamp(item.seats || 4, 2, 10);
    const bookedChairs = item.bookMode === "table" ? (soldOut ? chairCount : 0) : item.soldSeats;

    return (
      <>
        {/* 3D Table Pedestal Shadow */}
        {is3D && depth > 0 ? (
          <Ellipse
            cx={item.x}
            cy={item.y + depth}
            rx={r}
            ry={r * 0.95}
            fill={isSelected ? "rgba(180, 83, 9, 0.72)" : "rgba(0, 0, 0, 0.72)"}
          />
        ) : null}

        {/* Individual Chair Dots */}
        {Array.from({ length: chairCount }).map((_, idx) => {
          const angle = (idx / chairCount) * Math.PI * 2 - Math.PI / 2;
          const cx = item.x + Math.cos(angle) * chairOrbit;
          const cy = item.y + Math.sin(angle) * chairOrbit;
          const seatTaken = idx < bookedChairs;
          return (
            <Circle
              key={idx}
              cx={cx}
              cy={cy}
              r={1.05}
              fill={
                isSelected
                  ? "#F5B82E"
                  : seatTaken
                    ? "rgba(255,255,255,0.14)"
                    : isVip
                      ? "rgba(245, 184, 46, 0.62)"
                      : "rgba(255,255,255,0.45)"
              }
            />
          );
        })}

        {/* Selection Glow Ring */}
        {isSelected ? (
          <Circle
            cx={item.x}
            cy={item.y}
            r={r + 1.2}
            fill="none"
            stroke="#F5B82E"
            strokeWidth={0.7}
            strokeOpacity={0.7}
          />
        ) : null}

        {/* Table Top */}
        <Circle
          cx={item.x}
          cy={item.y}
          r={r}
          fill={
            isSelected
              ? "url(#goldSelected)"
              : soldOut
                ? "rgba(255, 255, 255, 0.07)"
                : isVip
                  ? "#1D1912"
                  : "#17181E"
          }
          stroke={
            isSelected
              ? "#FFFFFF"
              : soldOut
                ? "rgba(255, 255, 255, 0.14)"
                : isVip
                  ? "rgba(245, 184, 46, 0.65)"
                  : "rgba(255, 255, 255, 0.34)"
          }
          strokeWidth={isSelected ? 0.75 : 0.55}
        />

        <SvgText
          x={item.x}
          y={item.y + 0.4}
          fill={
            isSelected
              ? "#141108"
              : soldOut
                ? "rgba(255,255,255,0.34)"
                : "#FFFFFF"
          }
          fontSize={2.7}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
        <SvgText
          x={item.x}
          y={item.y + 3.2}
          fill={
            isSelected
              ? "rgba(20,17,8,0.75)"
              : soldOut
                ? "rgba(255,255,255,0.28)"
                : "#F5B82E"
          }
          fontSize={1.9}
          fontWeight="600"
          textAnchor="middle"
        >
          {soldOut ? "SOLD" : `${availableSeats}p`}
        </SvgText>
      </>
    );
  }

  // Bookable VIP Booth / Luxury Sofa Section
  if (item.kind === "vip_booth") {
    return (
      <>
        {is3D && depth > 0 ? (
          <Rect
            x={left}
            y={top + depth}
            width={item.width}
            height={item.height}
            rx={3.2}
            fill={isSelected ? "rgba(180, 83, 9, 0.75)" : "rgba(0, 0, 0, 0.72)"}
          />
        ) : null}
        <Rect
          x={left}
          y={top}
          width={item.width}
          height={item.height}
          rx={3.2}
          fill={
            isSelected
              ? "url(#goldSelected)"
              : soldOut
                ? "rgba(255, 255, 255, 0.06)"
                : "#1E1910"
          }
          stroke={
            isSelected
              ? "#FFFFFF"
              : soldOut
                ? "rgba(255, 255, 255, 0.14)"
                : "#F5B82E"
          }
          strokeWidth={isSelected ? 0.85 : 0.6}
        />
        {/* Subtle booth sofa inner rail */}
        <Path
          d={`M ${left + 2.2} ${top + item.height - 2.2} L ${left + 2.2} ${top + 2.2} L ${left + item.width - 2.2} ${top + 2.2} L ${left + item.width - 2.2} ${top + item.height - 2.2}`}
          fill="none"
          stroke={isSelected ? "rgba(20,17,8,0.28)" : "rgba(245,184,46,0.26)"}
          strokeWidth={0.5}
        />
        <SvgText
          x={item.x}
          y={item.y + 0.3}
          fill={
            isSelected
              ? "#141108"
              : soldOut
                ? "rgba(255,255,255,0.34)"
                : "#FFFFFF"
          }
          fontSize={2.6}
          fontWeight="700"
          textAnchor="middle"
        >
          {item.label}
        </SvgText>
        <SvgText
          x={item.x}
          y={item.y + 3.2}
          fill={
            isSelected
              ? "rgba(20,17,8,0.75)"
              : soldOut
                ? "rgba(255,255,255,0.28)"
                : "#F5B82E"
          }
          fontSize={1.85}
          fontWeight="600"
          textAnchor="middle"
        >
          {soldOut ? "SOLD" : `${availableSeats} seats`}
        </SvgText>
      </>
    );
  }

  // Bookable Standing / Seating Zone
  return (
    <>
      {is3D && depth > 0 ? (
        <Rect
          x={left}
          y={top + depth}
          width={item.width}
          height={item.height}
          rx={3.5}
          fill="rgba(0,0,0,0.55)"
        />
      ) : null}
      <Rect
        x={left}
        y={top}
        width={item.width}
        height={item.height}
        rx={3.5}
        fill={
          isSelected
            ? "url(#goldSelected)"
            : soldOut
              ? "rgba(255, 255, 255, 0.05)"
              : "rgba(255, 255, 255, 0.08)"
        }
        stroke={
          isSelected
            ? "#FFFFFF"
            : soldOut
              ? "rgba(255, 255, 255, 0.14)"
              : "rgba(255, 255, 255, 0.32)"
        }
        strokeWidth={isSelected ? 0.85 : 0.5}
      />
      <SvgText
        x={item.x}
        y={item.y + 0.3}
        fill={
          isSelected
            ? "#141108"
            : soldOut
              ? "rgba(255,255,255,0.34)"
              : "#FFFFFF"
        }
        fontSize={2.6}
        fontWeight="700"
        textAnchor="middle"
      >
        {item.label}
      </SvgText>
      <SvgText
        x={item.x}
        y={item.y + 3.2}
        fill={
          isSelected
            ? "rgba(20,17,8,0.78)"
            : soldOut
              ? "rgba(255,255,255,0.28)"
              : "rgba(255,255,255,0.62)"
        }
        fontSize={1.85}
        fontWeight="600"
        textAnchor="middle"
      >
        {soldOut ? "SOLD OUT" : `${availableSeats} open`}
      </SvgText>
    </>
  );
}

function LegendDot({
  color,
  label,
  outlined = false,
}: {
  color: string;
  label: string;
  outlined?: boolean;
}) {
  return (
    <View style={styles.legendItem}>
      <View
        style={[
          styles.legendDot,
          outlined
            ? { borderWidth: 1.5, borderColor: color, backgroundColor: "#141418" }
            : { backgroundColor: color },
        ]}
      />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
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
    backgroundColor: "#F5B82E",
  },
  modePillText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  modePillTextActive: {
    color: "#141108",
  },
  zoomRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  dragHintChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
  },
  dragHintText: {
    color: "#F5B82E",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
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
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    minWidth: 34,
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
    gap: 14,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  legendLabel: {
    color: "rgba(255, 255, 255, 0.58)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
});
