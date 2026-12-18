import AsyncStorage from "@react-native-async-storage/async-storage";

import type { VenueItem, VenueItemKind, VenueLayout } from "@/types/venue";
import {
  clampCoord,
  defaultLayerForKind,
  defaultShapeForKind,
  generateSeatsForItem,
  isBookableVenueKind,
} from "@/utils/venueGeometry";

const AUTOSAVE_KEY_PREFIX = "@eventis_venue_autosave_v2:";
const MAX_HISTORY = 40;

export interface VenueEditorHistory {
  past: VenueLayout[];
  present: VenueLayout;
  future: VenueLayout[];
}

export function createEditorHistory(initial: VenueLayout): VenueEditorHistory {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushEditorHistory(
  history: VenueEditorHistory,
  next: VenueLayout,
): VenueEditorHistory {
  const past = [...history.past, history.present].slice(-MAX_HISTORY);
  return {
    past,
    present: next,
    future: [],
  };
}

/** Replaces present without adding a history step (useful during continuous drag). */
export function replaceEditorPresent(
  history: VenueEditorHistory,
  next: VenueLayout,
): VenueEditorHistory {
  return {
    ...history,
    present: next,
  };
}

export function undoEditorHistory(history: VenueEditorHistory): VenueEditorHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, MAX_HISTORY),
  };
}

export function redoEditorHistory(history: VenueEditorHistory): VenueEditorHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present].slice(-MAX_HISTORY),
    present: next,
    future: history.future.slice(1),
  };
}

export function copyVenueItems(items: VenueItem[], selectedIds: string[]): VenueItem[] {
  const idSet = new Set(selectedIds);
  return items
    .filter((i) => idSet.has(i.id))
    .map((item) => ({
      ...item,
      seatMap: item.seatMap?.map((s) => ({ ...s })),
    }));
}

export function pasteVenueItems(
  layout: VenueLayout,
  clipboard: VenueItem[],
  offset = 4,
): { layout: VenueLayout; pastedIds: string[] } {
  if (clipboard.length === 0) return { layout, pastedIds: [] };
  const pastedIds: string[] = [];
  const nextItems = [...layout.items];
  const maxZ = nextItems.reduce((m, it) => Math.max(m, it.zIndex ?? 0), 0);

  clipboard.forEach((src, idx) => {
    const newId = `${src.kind}_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const countOfKind = nextItems.filter((i) => i.kind === src.kind).length + 1;
    const baseLabel = src.bookable ? `${src.label.replace(/\s*\(\d+\)$/, "")} (${countOfKind})` : src.label;
    const cloned: VenueItem = {
      ...src,
      id: newId,
      code: src.code ? `${src.code}-${countOfKind}` : baseLabel,
      label: baseLabel,
      x: clampCoord(src.x + offset, 6, 94),
      y: clampCoord(src.y + offset, 6, 94),
      soldSeats: 0,
      heldSeats: 0,
      pendingPaymentSeats: 0,
      locked: false,
      groupId: undefined,
      zIndex: maxZ + idx + 1,
      seatMap: undefined,
    };
    if (cloned.bookable && cloned.seats > 0 && cloned.kind !== "standing_zone") {
      cloned.seatMap = generateSeatsForItem(cloned);
    }
    pastedIds.push(newId);
    nextItems.push(cloned);
  });

  return {
    layout: {
      ...layout,
      items: nextItems,
      updatedAt: new Date().toISOString(),
    },
    pastedIds,
  };
}

export function duplicateVenueItems(
  layout: VenueLayout,
  selectedIds: string[],
  offset = 4,
): { layout: VenueLayout; duplicatedIds: string[] } {
  const copied = copyVenueItems(layout.items, selectedIds);
  const { layout: next, pastedIds } = pasteVenueItems(layout, copied, offset);
  return { layout: next, duplicatedIds: pastedIds };
}

export function groupVenueItems(layout: VenueLayout, selectedIds: string[]): VenueLayout {
  if (selectedIds.length < 2) return layout;
  const idSet = new Set(selectedIds);
  const groupId = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  return {
    ...layout,
    items: layout.items.map((item) => (idSet.has(item.id) ? { ...item, groupId } : item)),
    updatedAt: new Date().toISOString(),
  };
}

export function ungroupVenueItems(layout: VenueLayout, selectedIds: string[]): VenueLayout {
  const idSet = new Set(selectedIds);
  const groupIds = new Set(
    layout.items.filter((i) => idSet.has(i.id) && i.groupId).map((i) => i.groupId!),
  );
  if (groupIds.size === 0) return layout;
  return {
    ...layout,
    items: layout.items.map((item) =>
      item.groupId && groupIds.has(item.groupId) ? { ...item, groupId: undefined } : item,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function toggleLockVenueItems(layout: VenueLayout, selectedIds: string[]): VenueLayout {
  const idSet = new Set(selectedIds);
  const selected = layout.items.filter((i) => idSet.has(i.id));
  if (selected.length === 0) return layout;
  const shouldLock = selected.some((i) => !i.locked);
  return {
    ...layout,
    items: layout.items.map((item) =>
      idSet.has(item.id) ? { ...item, locked: shouldLock } : item,
    ),
    updatedAt: new Date().toISOString(),
  };
}

export type LayerOrderAction = "front" | "back" | "forward" | "backward";

export function reorderVenueItem(
  layout: VenueLayout,
  itemId: string,
  action: LayerOrderAction,
): VenueLayout {
  const indexed = layout.items.map((it, i) => ({ it, z: it.zIndex ?? i }));
  indexed.sort((a, b) => a.z - b.z);
  const pos = indexed.findIndex((entry) => entry.it.id === itemId);
  if (pos < 0) return layout;

  const [moved] = indexed.splice(pos, 1);
  if (action === "front") {
    indexed.push(moved);
  } else if (action === "back") {
    indexed.unshift(moved);
  } else if (action === "forward") {
    indexed.splice(Math.min(indexed.length, pos + 1), 0, moved);
  } else if (action === "backward") {
    indexed.splice(Math.max(0, pos - 1), 0, moved);
  }

  const zById = new Map<string, number>();
  indexed.forEach((entry, idx) => zById.set(entry.it.id, idx));

  return {
    ...layout,
    items: layout.items.map((item) => ({
      ...item,
      zIndex: zById.get(item.id) ?? item.zIndex ?? 0,
    })),
    updatedAt: new Date().toISOString(),
  };
}

export type PaletteGroup = "Tables" | "Seating" | "VIP & Zones" | "Stage & Tech" | "Facilities";

export interface VenuePaletteItem {
  kind: VenueItemKind;
  label: string;
  group: PaletteGroup;
  icon: string;
}

export const VENUE_OBJECT_PALETTE: ReadonlyArray<VenuePaletteItem> = [
  // Tables
  { kind: "round_table", label: "Round Table", group: "Tables", icon: "ellipse-outline" },
  { kind: "square_table", label: "Square Table", group: "Tables", icon: "square-outline" },
  { kind: "rect_table", label: "Rect Table", group: "Tables", icon: "tablet-landscape-outline" },
  { kind: "conference_table", label: "Conference", group: "Tables", icon: "easel-outline" },
  // Seating
  { kind: "chair", label: "Chair", group: "Seating", icon: "person-outline" },
  { kind: "seating_row", label: "Seating Row", group: "Seating", icon: "reorder-three-outline" },
  // VIP & Zones
  { kind: "vip_booth", label: "VIP Booth", group: "VIP & Zones", icon: "diamond-outline" },
  { kind: "vvip_section", label: "VVIP Section", group: "VIP & Zones", icon: "sparkles-outline" },
  { kind: "standing_zone", label: "Standing / GA", group: "VIP & Zones", icon: "expand-outline" },
  { kind: "exhibition_booth", label: "Expo Booth", group: "VIP & Zones", icon: "storefront-outline" },
  { kind: "custom_bookable", label: "Custom Space", group: "VIP & Zones", icon: "shapes-outline" },
  // Stage & Tech
  { kind: "stage", label: "Stage", group: "Stage & Tech", icon: "mic-outline" },
  { kind: "platform", label: "Platform", group: "Stage & Tech", icon: "layers-outline" },
  { kind: "dance_floor", label: "Dance Floor", group: "Stage & Tech", icon: "musical-notes-outline" },
  { kind: "dj_booth", label: "DJ Booth", group: "Stage & Tech", icon: "disc-outline" },
  { kind: "sound_booth", label: "Sound / FOH", group: "Stage & Tech", icon: "volume-high-outline" },
  { kind: "lighting_rig", label: "Lighting", group: "Stage & Tech", icon: "sunny-outline" },
  { kind: "camera_position", label: "Camera", group: "Stage & Tech", icon: "videocam-outline" },
  // Facilities
  { kind: "entrance", label: "Entrance", group: "Facilities", icon: "enter-outline" },
  { kind: "emergency_exit", label: "Emerg. Exit", group: "Facilities", icon: "exit-outline" },
  { kind: "bar", label: "Bar", group: "Facilities", icon: "wine-outline" },
  { kind: "kitchen", label: "Kitchen", group: "Facilities", icon: "restaurant-outline" },
  { kind: "toilet", label: "Toilets", group: "Facilities", icon: "man-outline" },
  { kind: "registration", label: "Registration", group: "Facilities", icon: "clipboard-outline" },
  { kind: "wall", label: "Wall / Divider", group: "Facilities", icon: "remove-outline" },
  { kind: "custom_fixture", label: "Custom Obj", group: "Facilities", icon: "cube-outline" },
];

export function createDefaultVenueItem(
  kind: VenueItemKind,
  existingItems: VenueItem[],
  currency = "RWF",
): VenueItem {
  const count = existingItems.filter((i) => i.kind === kind).length + 1;
  const bookable = isBookableVenueKind(kind);
  const maxZ = existingItems.reduce((m, it) => Math.max(m, it.zIndex ?? 0), 0);

  const specs: Record<
    VenueItemKind,
    Pick<VenueItem, "label" | "width" | "height" | "seats" | "price" | "bookMode" | "elevation"> & {
      rowLabel?: string;
    }
  > = {
    round_table: { label: `T-${count}`, width: 14, height: 14, seats: 6, price: 120000, bookMode: "table", elevation: 1 },
    square_table: { label: `SQ-${count}`, width: 12, height: 12, seats: 4, price: 80000, bookMode: "table", elevation: 1 },
    rect_table: { label: `RT-${count}`, width: 20, height: 11, seats: 8, price: 160000, bookMode: "table", elevation: 1 },
    chair: { label: `S-${count}`, width: 6, height: 6, seats: 1, price: 15000, bookMode: "seat", elevation: 0 },
    seating_row: { label: `ROW ${String.fromCharCode(64 + ((count - 1) % 26) + 1)}`, rowLabel: String.fromCharCode(64 + ((count - 1) % 26) + 1), width: 44, height: 6.5, seats: 12, price: 20000, bookMode: "seat", elevation: 1 },
    vip_booth: { label: `VIP-${count}`, width: 20, height: 12, seats: 6, price: 250000, bookMode: "table", elevation: 1 },
    vvip_section: { label: `VVIP-${count}`, width: 26, height: 18, seats: 16, price: 60000, bookMode: "seat", elevation: 2 },
    standing_zone: { label: `GA ZONE ${count}`, width: 34, height: 14, seats: 60, price: 12000, bookMode: "seat", elevation: 0 },
    conference_table: { label: `CONF-${count}`, width: 26, height: 12, seats: 10, price: 30000, bookMode: "seat", elevation: 0 },
    exhibition_booth: { label: `BOOTH-${count}`, width: 16, height: 12, seats: 4, price: 200000, bookMode: "table", elevation: 0 },
    custom_bookable: { label: `CUSTOM-${count}`, width: 16, height: 12, seats: 4, price: 50000, bookMode: "variable", elevation: 0 },
    stage: { label: "STAGE", width: 48, height: 12, seats: 0, price: 0, bookMode: "seat", elevation: 2 },
    platform: { label: "PLATFORM", width: 30, height: 12, seats: 0, price: 0, bookMode: "seat", elevation: 1 },
    dance_floor: { label: "DANCE FLOOR", width: 34, height: 20, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
    dj_booth: { label: "DJ BOOTH", width: 34, height: 11, seats: 0, price: 0, bookMode: "seat", elevation: 2 },
    sound_booth: { label: "SOUND / FOH", width: 18, height: 10, seats: 0, price: 0, bookMode: "seat", elevation: 1 },
    lighting_rig: { label: "LIGHTING", width: 24, height: 6, seats: 0, price: 0, bookMode: "seat", elevation: 2 },
    camera_position: { label: "CAMERA", width: 10, height: 8, seats: 0, price: 0, bookMode: "seat", elevation: 1 },
    entrance: { label: "ENTRANCE", width: 20, height: 8, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
    emergency_exit: { label: "EMERG. EXIT", width: 16, height: 7, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
    bar: { label: "BAR", width: 20, height: 10, seats: 0, price: 0, bookMode: "seat", elevation: 1 },
    kitchen: { label: "KITCHEN", width: 28, height: 12, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
    toilet: { label: "TOILETS", width: 18, height: 10, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
    registration: { label: "REGISTRATION", width: 28, height: 9, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
    wall: { label: "WALL", width: 32, height: 3, seats: 0, price: 0, bookMode: "seat", elevation: 1 },
    custom_fixture: { label: `OBJ-${count}`, width: 14, height: 10, seats: 0, price: 0, bookMode: "seat", elevation: 0 },
  };

  const spec = specs[kind];
  // Slight spiral offset so repeated adds don't stack directly on top of each other
  const spiral = (count - 1) % 6;
  const x = clampCoord(50 + ((spiral % 3) - 1) * 6, 12, 88);
  const y = clampCoord(50 + (Math.floor(spiral / 3) - 0.5) * 6, 12, 88);

  const item: VenueItem = {
    id: `${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    code: spec.label,
    kind,
    label: spec.label,
    rowLabel: spec.rowLabel,
    shape: defaultShapeForKind(kind),
    x,
    y,
    width: spec.width,
    height: spec.height,
    rotation: 0,
    bookable,
    seats: spec.seats,
    minOccupancy: spec.bookMode === "variable" ? 1 : undefined,
    soldSeats: 0,
    heldSeats: 0,
    pendingPaymentSeats: 0,
    blockedSeats: 0,
    price: spec.price,
    currency,
    bookMode: spec.bookMode,
    layerId: defaultLayerForKind(kind),
    zIndex: maxZ + 1,
    locked: false,
    visible: true,
    availabilityStatus: bookable ? "available" : undefined,
    elevation: spec.elevation,
  };

  if (bookable && item.seats > 0 && item.kind !== "standing_zone") {
    item.seatMap = generateSeatsForItem(item);
  }

  return item;
}

export interface AutosavedVenueDraft {
  layout: VenueLayout;
  savedAt: string;
}

export async function saveVenueAutosaveDraft(
  scopeKey: string,
  layout: VenueLayout,
): Promise<string> {
  const savedAt = new Date().toISOString();
  try {
    const payload: AutosavedVenueDraft = { layout, savedAt };
    await AsyncStorage.setItem(`${AUTOSAVE_KEY_PREFIX}${scopeKey}`, JSON.stringify(payload));
  } catch {}
  return savedAt;
}

export async function readVenueAutosaveDraft(
  scopeKey: string,
): Promise<AutosavedVenueDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(`${AUTOSAVE_KEY_PREFIX}${scopeKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutosavedVenueDraft>;
    if (!parsed?.layout || !Array.isArray(parsed.layout.items)) return null;
    return {
      layout: parsed.layout,
      savedAt: parsed.savedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function clearVenueAutosaveDraft(scopeKey: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(`${AUTOSAVE_KEY_PREFIX}${scopeKey}`);
  } catch {}
}
