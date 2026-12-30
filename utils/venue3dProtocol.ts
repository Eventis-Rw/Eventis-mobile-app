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
import {
  DEFAULT_VENUE_DIMENSIONS,
  generateSeatsForItem,
  resolveEffectiveItemPrice,
} from "@/utils/venueGeometry";

export type Venue3DCameraPreset =
  | "isometric"
  | "top"
  | "stage"
  | "entrance"
  | "seat_sightline";

export type Venue3DLightingMood = "concert" | "gala" | "daylight";

/** Decorative, non-bookable stands and crowd drawn around large venues. */
export type Venue3DSurround = "arena" | "festival";

export type Venue3DFocusView = "overview" | "section" | "seat";

export interface Venue3DFocus {
  itemId: string | null;
  seatId: string | null;
  view: Venue3DFocusView;
}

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

/** Which building, furniture and stage the scene draws. */
export type Venue3DStyle =
  | "club"
  | "restaurant"
  | "wedding"
  | "concert"
  | "hotel"
  | "conference"
  | "festival"
  | "arena"
  | "custom";

export interface Venue3DSceneSnapshot {
  venueKey: string;
  name: string;
  widthMeters: number;
  heightMeters: number;
  lightingMood: Venue3DLightingMood;
  surround: Venue3DSurround | null;
  style: Venue3DStyle;
  selectedIds: string[];
  items: Venue3DItemNode[];
}

export type Venue3DHostMessage =
  | { type: "SYNC_LAYOUT"; payload: Venue3DSceneSnapshot }
  | { type: "SET_CAMERA"; payload: { preset: Venue3DCameraPreset; targetItemId?: string | null } }
  | { type: "SET_LIGHTING"; payload: { mood: Venue3DLightingMood } }
  | { type: "SET_FOCUS"; payload: Venue3DFocus };

export type Venue3DSceneMessage =
  | { type: "SCENE_READY"; engine: "three" | "canvas3d" }
  | { type: "ITEM_SELECTED"; itemId: string }
  | { type: "SEAT_SELECTED"; itemId: string; seatId: string };

/** Huge venues skip per-seat chairs so mobile WebGL stays smooth; sections are picked whole. */
export function showsIndividualSeats(items: VenueLayout["items"]): boolean {
  return items.reduce((sum, it) => sum + (it.bookable ? it.seats : 0), 0) <= 2500;
}

/** Changes only when a different venue is loaded, never when the current one is edited or booked. */
export function venue3DKey(
  layout: Pick<VenueLayout, "eventId" | "templateId" | "sourceTemplateId">,
): string {
  return [layout.eventId, layout.templateId, layout.sourceTemplateId ?? ""].join("|");
}

export function resolveVenue3DSurround(
  layout: Pick<VenueLayout, "venueCategory" | "templateId">,
): Venue3DSurround | null {
  const category = layout.venueCategory;
  if (category === "arena_stadium") return "arena";
  if (category === "festival") return "festival";
  if (category && category !== "custom") return null;
  if (layout.templateId === "arena_stadium") return "arena";
  if (layout.templateId === "festival_grounds") return "festival";
  return null;
}

const STYLE_BY_CATEGORY: Partial<Record<string, Venue3DStyle>> = {
  club_lounge: "club",
  restaurant: "restaurant",
  wedding_hall: "wedding",
  concert_hall: "concert",
  hotel: "hotel",
  conference: "conference",
  festival: "festival",
  arena_stadium: "arena",
};

const STYLE_BY_TEMPLATE: Partial<Record<string, Venue3DStyle>> = {
  club_vip: "club",
  restaurant: "restaurant",
  wedding_hall: "wedding",
  concert_stage: "concert",
  gala_banquet: "hotel",
  conference: "conference",
  festival_grounds: "festival",
  arena_stadium: "arena",
};

export function resolveVenue3DStyle(
  layout: Pick<VenueLayout, "venueCategory" | "templateId">,
): Venue3DStyle {
  const byCategory = layout.venueCategory ? STYLE_BY_CATEGORY[layout.venueCategory] : undefined;
  return byCategory ?? STYLE_BY_TEMPLATE[layout.templateId ?? ""] ?? "custom";
}

/** Concert lighting only suits venues built for shows; dinners and talks open warmly or brightly lit. */
export function defaultVenue3DMood(
  layout: Pick<VenueLayout, "venueCategory" | "templateId">,
): Venue3DLightingMood {
  const style = resolveVenue3DStyle(layout);
  if (style === "conference") return "daylight";
  if (style === "restaurant" || style === "wedding" || style === "hotel" || style === "custom") return "gala";
  return "concert";
}

/**
 * Serializes any Schema v2 VenueLayout into a compact, deterministic 3D scene snapshot
 * so every 2D edit (position, rotation, size, chair count, elevation, status) immediately
 * reflects in the Three.js / Canvas3D viewport.
 */
export function serializeLayoutFor3D(
  layout: VenueLayout,
  selectedIds: string[] = [],
  lightingMood: Venue3DLightingMood = "concert",
  pickedSeatIds: string[] = [],
): Venue3DSceneSnapshot {
  const pickedSeats = new Set(pickedSeatIds);
  const hiddenLayers = new Set(
    (layout.layers ?? []).filter((l) => !l.visible).map((l) => l.id),
  );
  const selectedSet = new Set(selectedIds);
  const dims = layout.dimensions ?? DEFAULT_VENUE_DIMENSIONS;

  const visibleItems = layout.items.filter(
    (item) => item.visible !== false && (!item.layerId || !hiddenLayers.has(item.layerId)),
  );

  const includeIndividualSeats = showsIndividualSeats(visibleItems);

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
      seatNodes = seats.slice(0, 120).map((s) => {
        // Selecting a per-seat section must not repaint its sold or held seats as picked.
        const wholeItemPicked =
          selected && item.bookMode !== "seat" && s.status === "available";
        const seatStatus: SeatAvailabilityStatus =
          pickedSeats.has(s.id) || wholeItemPicked ? "selected" : s.status;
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
      price: item.bookable ? resolveEffectiveItemPrice(item, layout).price : item.price,
      currency: item.currency,
      seatNodes,
    };
  });

  return {
    name: layout.name || "Eventis Venue",
    widthMeters: Math.max(8, dims.widthMeters || 24),
    heightMeters: Math.max(8, dims.heightMeters || 20),
    lightingMood,
    venueKey: venue3DKey(layout),
    surround: resolveVenue3DSurround(layout),
    style: resolveVenue3DStyle(layout),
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
