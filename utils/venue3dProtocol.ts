import {
  availableSeatsForItem,
  isVenueItemSoldOut,
  resolveItemAvailabilityStatus,
} from "@/services/venueLayoutService";
import {
  SEAT_STATUS_SPECS,
  type SeatAvailabilityStatus,
  type VenueItemKind,
  type VenueLayout,
} from "@/types/venue";
import { DEFAULT_VENUE_DIMENSIONS, generateSeatsForItem } from "@/utils/venueGeometry";

export type Venue3DCameraPreset =
  | "isometric"
  | "top"
  | "stage"
  | "entrance"
  | "seat_sightline";

export type Venue3DLightingMood = "concert" | "gala" | "daylight";

export interface Venue3DSeatNode {
  id: string;
  label: string;
  ox: number;
  oy: number;
  status: SeatAvailabilityStatus;
  color: string;
}

export interface Venue3DItemNode {
  id: string;
  kind: VenueItemKind;
  label: string;
  code?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  elevation: number;
  bookable: boolean;
  seats: number;
  availableSeats: number;
  soldOut: boolean;
  selected: boolean;
  status: SeatAvailabilityStatus;
  statusColor: string;
  statusSymbol: string;
  statusLabel: string;
  price: number;
  currency: string;
  seatNodes: Venue3DSeatNode[];
}

export interface Venue3DSceneSnapshot {
  name: string;
  widthMeters: number;
  heightMeters: number;
  lightingMood: Venue3DLightingMood;
  selectedIds: string[];
  items: Venue3DItemNode[];
}

export type Venue3DHostMessage =
  | { type: "SYNC_LAYOUT"; payload: Venue3DSceneSnapshot }
  | { type: "SET_CAMERA"; payload: { preset: Venue3DCameraPreset; targetItemId?: string | null } }
  | { type: "SET_LIGHTING"; payload: { mood: Venue3DLightingMood } };

export type Venue3DSceneMessage =
  | { type: "SCENE_READY"; engine: "three" | "canvas3d" }
  | { type: "ITEM_SELECTED"; itemId: string }
  | { type: "SEAT_SELECTED"; itemId: string; seatId: string };

/**
 * Serializes any Schema v2 VenueLayout into a compact, deterministic 3D scene snapshot
 * so every 2D edit (position, rotation, size, chair count, elevation, status) immediately
 * reflects in the Three.js / Canvas3D viewport.
 */
export function serializeLayoutFor3D(
  layout: VenueLayout,
  selectedIds: string[] = [],
  lightingMood: Venue3DLightingMood = "concert",
): Venue3DSceneSnapshot {
  const hiddenLayers = new Set(
    (layout.layers ?? []).filter((l) => !l.visible).map((l) => l.id),
  );
  const selectedSet = new Set(selectedIds);
  const dims = layout.dimensions ?? DEFAULT_VENUE_DIMENSIONS;

  const visibleItems = layout.items.filter(
    (item) => item.visible !== false && (!item.layerId || !hiddenLayers.has(item.layerId)),
  );

  // Guard total chair/seat mesh count for huge arenas so mobile WebGL stays 60fps
  const totalSeats = visibleItems.reduce((sum, it) => sum + (it.bookable ? it.seats : 0), 0);
  const includeIndividualSeats = totalSeats <= 2500;

  const items: Venue3DItemNode[] = visibleItems.map((item) => {
    const selected = selectedSet.has(item.id);
    const status = resolveItemAvailabilityStatus(item, selected);
    const spec = SEAT_STATUS_SPECS[status];
    const soldOut = isVenueItemSoldOut(item);
    const availableSeats = availableSeatsForItem(item);

    let seatNodes: Venue3DSeatNode[] = [];
    if (
      includeIndividualSeats &&
      item.bookable &&
      item.seats > 0 &&
      item.kind !== "standing_zone"
    ) {
      const seats =
        item.seatMap && item.seatMap.length > 0 ? item.seatMap : generateSeatsForItem(item);
      seatNodes = seats.slice(0, 60).map((s) => {
        const seatStatus = selected ? "selected" : s.status;
        return {
          id: s.id,
          label: s.label,
          ox: s.offsetX,
          oy: s.offsetY,
          status: seatStatus,
          color: SEAT_STATUS_SPECS[seatStatus].stroke,
        };
      });
    }

    return {
      id: item.id,
      kind: item.kind,
      label: item.label,
      code: item.code,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation ?? 0,
      elevation: item.elevation ?? 0,
      bookable: item.bookable,
      seats: item.seats,
      availableSeats,
      soldOut,
      selected,
      status,
      statusColor: spec.stroke,
      statusSymbol: spec.symbol,
      statusLabel: spec.shortLabel,
      price: item.price,
      currency: item.currency,
      seatNodes,
    };
  });

  return {
    name: layout.name || "Eventis Venue",
    widthMeters: Math.max(8, dims.widthMeters || 24),
    heightMeters: Math.max(8, dims.heightMeters || 20),
    lightingMood,
    selectedIds: [...selectedIds],
    items,
  };
}

export function parseVenue3DMessage(raw: string): Venue3DSceneMessage | null {
  try {
    const data = JSON.parse(raw) as Partial<Venue3DSceneMessage>;
    if (!data || typeof data !== "object" || typeof data.type !== "string") return null;
    if (data.type === "SCENE_READY") {
      return {
        type: "SCENE_READY",
        engine: data.engine === "three" ? "three" : "canvas3d",
      };
    }
    if (data.type === "ITEM_SELECTED" && typeof data.itemId === "string") {
      return { type: "ITEM_SELECTED", itemId: data.itemId };
    }
    if (
      data.type === "SEAT_SELECTED" &&
      typeof data.itemId === "string" &&
      typeof data.seatId === "string"
    ) {
      return { type: "SEAT_SELECTED", itemId: data.itemId, seatId: data.seatId };
    }
    return null;
  } catch {
    return null;
  }
}
