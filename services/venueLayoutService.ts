import AsyncStorage from "@react-native-async-storage/async-storage";

import { api, getToken } from "@/utils/apiClient";

/**
 * Interactive 2D / 3D Venue Room & Table Layout Service.
 *
 * Uses normalized 0..100 room coordinates so every layout scales cleanly across
 * phones, tablets, and web, and renders seamlessly in both flat 2D Blueprint
 * mode and extruded 3D Perspective mode from one lightweight JSON schema.
 */

export type VenueTemplateId =
  | "club_vip"
  | "concert_stage"
  | "gala_banquet"
  | "conference"
  | "blank";

export type VenueItemKind =
  | "round_table"
  | "vip_booth"
  | "standing_zone"
  | "stage"
  | "dj_booth"
  | "bar"
  | "dance_floor"
  | "entrance";

export type TableBookMode = "table" | "seat";

export interface VenueItem {
  id: string;
  kind: VenueItemKind;
  label: string;
  /** Center X in normalized 0..100 room coordinates. */
  x: number;
  /** Center Y in normalized 0..100 room coordinates. */
  y: number;
  /** Width in normalized 0..100 room units. */
  width: number;
  /** Height in normalized 0..100 room units. */
  height: number;
  /** Rotation in degrees (default 0). */
  rotation?: number;
  /** Only set for bookable items (`round_table`, `vip_booth`, `standing_zone`). */
  bookable: boolean;
  /** Number of seats / capacity on this table or zone. */
  seats: number;
  /** Live booked seat count (for whole-table mode, equals `seats` once booked). */
  soldSeats: number;
  /** Price in `currency` (per whole table if `bookMode === "table"`, else per seat). */
  price: number;
  currency: string;
  /** `"table"` = sell whole table as one unit; `"seat"` = sell individual seats/spots. */
  bookMode: TableBookMode;
  /** Optional short perk note shown when a buyer taps this table (e.g. "Front row · 1 bottle"). */
  perk?: string;
  /** Visual elevation tier in 3D view (`0` floor, `1` raised VIP, `2` main stage). */
  elevation?: 0 | 1 | 2;
}

export interface VenueLayout {
  eventId: string;
  name: string;
  templateId: VenueTemplateId;
  /** Room aspect ratio width / height (default 1.05). */
  aspectRatio: number;
  items: VenueItem[];
  updatedAt: string;
}

export interface SavedVenueTemplate {
  id: string;
  ownerId: string;
  name: string;
  templateId: VenueTemplateId;
  aspectRatio: number;
  items: VenueItem[];
  updatedAt: string;
}

const EVENT_LAYOUTS_KEY = "@eventis_venue_layouts_v1";
const SAVED_TEMPLATES_KEY = "@eventis_saved_venue_templates_v1";
const DRAFT_LAYOUT_KEY = "@eventis_venue_builder_draft_v1";

export function isBookableKind(kind: VenueItemKind): boolean {
  return kind === "round_table" || kind === "vip_booth" || kind === "standing_zone";
}

export function createVenueItemId(prefix = "item"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function isVenueItemSoldOut(item: VenueItem): boolean {
  if (!item.bookable) return false;
  if (item.bookMode === "table") return item.soldSeats > 0;
  return item.soldSeats >= item.seats;
}

export function availableSeatsForItem(item: VenueItem): number {
  if (!item.bookable) return 0;
  if (item.bookMode === "table") return item.soldSeats > 0 ? 0 : item.seats;
  return Math.max(0, item.seats - item.soldSeats);
}

export function summarizeVenueLayout(layout: VenueLayout): {
  totalBookable: number;
  availableTables: number;
  totalSeats: number;
  lowestPrice: number | null;
} {
  const bookable = layout.items.filter((i) => i.bookable);
  let availableTables = 0;
  let totalSeats = 0;
  const prices: number[] = [];
  for (const item of bookable) {
    if (!isVenueItemSoldOut(item)) availableTables++;
    totalSeats += item.seats;
    if (item.price > 0) prices.push(item.price);
  }
  return {
    totalBookable: bookable.length,
    availableTables,
    totalSeats,
    lowestPrice: prices.length ? Math.min(...prices) : null,
  };
}

export const VENUE_TEMPLATE_META: ReadonlyArray<{
  id: VenueTemplateId;
  name: string;
  subtitle: string;
  icon: "musical-notes-outline" | "wine-outline" | "easel-outline" | "grid-outline";
}> = [
  {
    id: "club_vip",
    name: "Club & VIP Tables",
    subtitle: "DJ booth, VVIP booths & lounge tables",
    icon: "wine-outline",
  },
  {
    id: "concert_stage",
    name: "Concert & Stage",
    subtitle: "Main stage, VIP tables & standing floor",
    icon: "musical-notes-outline",
  },
  {
    id: "gala_banquet",
    name: "Gala / Banquet",
    subtitle: "Head stage & 9 round dining tables",
    icon: "wine-outline",
  },
  {
    id: "conference",
    name: "Conference Hall",
    subtitle: "Podium stage, front VIP & attendee sections",
    icon: "easel-outline",
  },
  {
    id: "blank",
    name: "Blank Room",
    subtitle: "Start fresh & place your own tables",
    icon: "grid-outline",
  },
];

export function createTemplateLayout(
  templateId: VenueTemplateId,
  eventId = "draft",
  currency = "RWF",
): VenueLayout {
  const now = new Date().toISOString();

  if (templateId === "club_vip") {
    return {
      eventId,
      name: "Club & VIP Lounge",
      templateId,
      aspectRatio: 0.96,
      updatedAt: now,
      items: [
        {
          id: "lm_dj",
          kind: "dj_booth",
          label: "DJ BOOTH",
          x: 50,
          y: 11,
          width: 44,
          height: 11,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "table",
          elevation: 2,
        },
        {
          id: "lm_dance",
          kind: "dance_floor",
          label: "DANCE FLOOR",
          x: 50,
          y: 35,
          width: 40,
          height: 22,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        // Left & right VVIP Booths flanking the dance floor
        {
          id: "vvip_1",
          kind: "vip_booth",
          label: "VVIP-1",
          x: 15,
          y: 29,
          width: 20,
          height: 12,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 250000,
          currency,
          bookMode: "table",
          perk: "Front DJ view · 6 guests",
          elevation: 1,
        },
        {
          id: "vvip_2",
          kind: "vip_booth",
          label: "VVIP-2",
          x: 85,
          y: 29,
          width: 20,
          height: 12,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 250000,
          currency,
          bookMode: "table",
          perk: "Front DJ view · 6 guests",
          elevation: 1,
        },
        {
          id: "vvip_3",
          kind: "vip_booth",
          label: "VVIP-3",
          x: 15,
          y: 46,
          width: 20,
          height: 12,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 200000,
          currency,
          bookMode: "table",
          perk: "Side lounge booth · 6 guests",
          elevation: 1,
        },
        {
          id: "vvip_4",
          kind: "vip_booth",
          label: "VVIP-4",
          x: 85,
          y: 46,
          width: 20,
          height: 12,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 200000,
          currency,
          bookMode: "table",
          perk: "Side lounge booth · 6 guests",
          elevation: 1,
        },
        // Round VIP Tables mid-floor
        {
          id: "vip_1",
          kind: "round_table",
          label: "T-1",
          x: 24,
          y: 66,
          width: 14,
          height: 14,
          bookable: true,
          seats: 4,
          soldSeats: 0,
          price: 120000,
          currency,
          bookMode: "table",
          perk: "VIP round table · 4 guests",
          elevation: 1,
        },
        {
          id: "vip_2",
          kind: "round_table",
          label: "T-2",
          x: 50,
          y: 66,
          width: 14,
          height: 14,
          bookable: true,
          seats: 4,
          soldSeats: 0,
          price: 120000,
          currency,
          bookMode: "table",
          perk: "Center VIP table · 4 guests",
          elevation: 1,
        },
        {
          id: "vip_3",
          kind: "round_table",
          label: "T-3",
          x: 76,
          y: 66,
          width: 14,
          height: 14,
          bookable: true,
          seats: 4,
          soldSeats: 0,
          price: 120000,
          currency,
          bookMode: "table",
          perk: "VIP round table · 4 guests",
          elevation: 1,
        },
        // General standing & Bar + Entrance
        {
          id: "zone_regular",
          kind: "standing_zone",
          label: "REGULAR FLOOR",
          x: 50,
          y: 82,
          width: 44,
          height: 11,
          bookable: true,
          seats: 120,
          soldSeats: 0,
          price: 10000,
          currency,
          bookMode: "seat",
          perk: "General admission standing",
          elevation: 0,
        },
        {
          id: "lm_bar",
          kind: "bar",
          label: "BAR",
          x: 15,
          y: 82,
          width: 18,
          height: 11,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 1,
        },
        {
          id: "lm_entrance",
          kind: "entrance",
          label: "ENTRY",
          x: 85,
          y: 82,
          width: 18,
          height: 11,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    };
  }

  if (templateId === "concert_stage") {
    return {
      eventId,
      name: "Concert Arena",
      templateId,
      aspectRatio: 0.96,
      updatedAt: now,
      items: [
        {
          id: "lm_stage",
          kind: "stage",
          label: "MAIN STAGE",
          x: 50,
          y: 11,
          width: 64,
          height: 13,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 2,
        },
        {
          id: "zone_golden",
          kind: "standing_zone",
          label: "GOLDEN CIRCLE",
          x: 50,
          y: 31,
          width: 58,
          height: 15,
          bookable: true,
          seats: 80,
          soldSeats: 0,
          price: 25000,
          currency,
          bookMode: "seat",
          perk: "Front-of-stage standing access",
          elevation: 0,
        },
        {
          id: "vip_t1",
          kind: "round_table",
          label: "VIP-1",
          x: 20,
          y: 54,
          width: 15,
          height: 15,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 200000,
          currency,
          bookMode: "table",
          perk: "Elevated VIP table · 6 seats",
          elevation: 1,
        },
        {
          id: "vip_t2",
          kind: "round_table",
          label: "VIP-2",
          x: 50,
          y: 54,
          width: 15,
          height: 15,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 220000,
          currency,
          bookMode: "table",
          perk: "Center VIP table · 6 seats",
          elevation: 1,
        },
        {
          id: "vip_t3",
          kind: "round_table",
          label: "VIP-3",
          x: 80,
          y: 54,
          width: 15,
          height: 15,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 200000,
          currency,
          bookMode: "table",
          perk: "Elevated VIP table · 6 seats",
          elevation: 1,
        },
        {
          id: "zone_ga",
          kind: "standing_zone",
          label: "GENERAL ADMISSION",
          x: 50,
          y: 77,
          width: 62,
          height: 16,
          bookable: true,
          seats: 250,
          soldSeats: 0,
          price: 10000,
          currency,
          bookMode: "seat",
          perk: "Main arena floor",
          elevation: 0,
        },
        {
          id: "lm_entry",
          kind: "entrance",
          label: "GATES",
          x: 50,
          y: 93,
          width: 26,
          height: 8,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    };
  }

  if (templateId === "gala_banquet") {
    const tables: VenueItem[] = [];
    const cols = [22, 50, 78];
    const rows = [34, 56, 78];
    let n = 1;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < cols.length; c++) {
        const isFront = r === 0;
        tables.push({
          id: `gala_${n}`,
          kind: "round_table",
          label: `T-${n}`,
          x: cols[c],
          y: rows[r],
          width: 15,
          height: 15,
          bookable: true,
          seats: 8,
          soldSeats: 0,
          price: isFront ? 35000 : 20000,
          currency,
          bookMode: "seat",
          perk: isFront ? "Front-row gala dining seat" : "Main hall banquet seat",
          elevation: isFront ? 1 : 0,
        });
        n++;
      }
    }
    return {
      eventId,
      name: "Gala Banquet Hall",
      templateId,
      aspectRatio: 0.96,
      updatedAt: now,
      items: [
        {
          id: "lm_stage",
          kind: "stage",
          label: "HEAD STAGE",
          x: 50,
          y: 12,
          width: 56,
          height: 12,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 2,
        },
        ...tables,
        {
          id: "lm_entry",
          kind: "entrance",
          label: "ENTRANCE",
          x: 50,
          y: 93,
          width: 28,
          height: 8,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    };
  }

  if (templateId === "conference") {
    return {
      eventId,
      name: "Conference Hall",
      templateId,
      aspectRatio: 0.96,
      updatedAt: now,
      items: [
        {
          id: "lm_podium",
          kind: "stage",
          label: "SPEAKER STAGE",
          x: 50,
          y: 12,
          width: 54,
          height: 12,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 2,
        },
        {
          id: "conf_vip_1",
          kind: "vip_booth",
          label: "VIP ROW A",
          x: 30,
          y: 34,
          width: 34,
          height: 13,
          bookable: true,
          seats: 12,
          soldSeats: 0,
          price: 30000,
          currency,
          bookMode: "seat",
          perk: "Front-row VIP + speaker Q&A",
          elevation: 1,
        },
        {
          id: "conf_vip_2",
          kind: "vip_booth",
          label: "VIP ROW B",
          x: 70,
          y: 34,
          width: 34,
          height: 13,
          bookable: true,
          seats: 12,
          soldSeats: 0,
          price: 30000,
          currency,
          bookMode: "seat",
          perk: "Front-row VIP + speaker Q&A",
          elevation: 1,
        },
        {
          id: "conf_left",
          kind: "standing_zone",
          label: "LEFT SECTION",
          x: 28,
          y: 62,
          width: 38,
          height: 28,
          bookable: true,
          seats: 60,
          soldSeats: 0,
          price: 10000,
          currency,
          bookMode: "seat",
          perk: "Standard conference seating",
          elevation: 0,
        },
        {
          id: "conf_right",
          kind: "standing_zone",
          label: "RIGHT SECTION",
          x: 72,
          y: 62,
          width: 38,
          height: 28,
          bookable: true,
          seats: 60,
          soldSeats: 0,
          price: 10000,
          currency,
          bookMode: "seat",
          perk: "Standard conference seating",
          elevation: 0,
        },
        {
          id: "lm_entry",
          kind: "entrance",
          label: "CHECK-IN DESK",
          x: 50,
          y: 90,
          width: 34,
          height: 9,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    };
  }

  // Blank room
  return {
    eventId,
    name: "Custom Venue Room",
    templateId: "blank",
    aspectRatio: 0.96,
    updatedAt: now,
    items: [
      {
        id: "lm_stage",
        kind: "stage",
        label: "STAGE",
        x: 50,
        y: 12,
        width: 46,
        height: 11,
        bookable: false,
        seats: 0,
        soldSeats: 0,
        price: 0,
        currency,
        bookMode: "seat",
        elevation: 2,
      },
      {
        id: "tbl_1",
        kind: "round_table",
        label: "T-1",
        x: 50,
        y: 50,
        width: 15,
        height: 15,
        bookable: true,
        seats: 6,
        soldSeats: 0,
        price: 100000,
        currency,
        bookMode: "table",
        perk: "VIP Table · 6 guests",
        elevation: 1,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Storage (Event layouts, Draft handoff, Reusable Org Templates)
// ---------------------------------------------------------------------------

async function readEventLayouts(): Promise<Record<string, VenueLayout>> {
  try {
    const raw = await AsyncStorage.getItem(EVENT_LAYOUTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, VenueLayout>) : {};
  } catch {
    return {};
  }
}

interface ApiVenueLayoutWire {
  id: string;
  event_id: string;
  name: string;
  template_id: string;
  aspect_ratio: number;
  updated_at: string;
  items: Array<{
    id: string;
    client_key?: string | null;
    kind: string;
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    elevation?: number;
    bookable: boolean;
    book_mode: string;
    seats: number;
    sold_seats: number;
    held_seats?: number;
    price_minor: string;
    currency: string;
    perk?: string | null;
  }>;
}

function mapApiVenueLayout(wire: ApiVenueLayoutWire): VenueLayout {
  return {
    eventId: wire.event_id,
    name: wire.name,
    templateId: (wire.template_id || "blank") as VenueTemplateId,
    aspectRatio: wire.aspect_ratio || 1.05,
    updatedAt: wire.updated_at || new Date().toISOString(),
    items: (wire.items ?? []).map((it) => ({
      id: it.id,
      kind: it.kind as VenueItemKind,
      label: it.label,
      x: it.x,
      y: it.y,
      width: it.width,
      height: it.height,
      rotation: it.rotation ?? 0,
      elevation: (it.elevation === 2 ? 2 : it.elevation === 1 ? 1 : 0) as 0 | 1 | 2,
      bookable: Boolean(it.bookable),
      bookMode: it.book_mode === "seat" ? "seat" : "table",
      seats: it.seats ?? 0,
      soldSeats: (it.sold_seats ?? 0) + (it.held_seats ?? 0),
      price: Number(it.price_minor || 0),
      currency: it.currency || "RWF",
      perk: it.perk ?? undefined,
    })),
  };
}

export async function getEventVenueLayout(eventId: string): Promise<VenueLayout | null> {
  if (!eventId) return null;
  if (eventId !== "draft") {
    try {
      const res = await api.get<{ venue_layout?: ApiVenueLayoutWire | null }>(
        `/api/v1/events/${encodeURIComponent(eventId)}/venue-layout`,
      );
      if (res?.venue_layout) {
        const mapped = mapApiVenueLayout(res.venue_layout);
        const all = await readEventLayouts();
        all[eventId] = mapped;
        try {
          await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
        } catch {}
        return mapped;
      }
      if (res && res.venue_layout === null) {
        const all = await readEventLayouts();
        return all[eventId] ?? null;
      }
    } catch {}
  }
  const all = await readEventLayouts();
  return all[eventId] ?? null;
}

export async function saveEventVenueLayout(layout: VenueLayout): Promise<VenueLayout> {
  let next: VenueLayout = {
    ...layout,
    updatedAt: new Date().toISOString(),
  };

  const token = await getToken().catch(() => null);
  if (token && layout.eventId !== "draft") {
    try {
      const res = await api.put<{ venue_layout?: ApiVenueLayoutWire }>(
        `/api/v1/events/${encodeURIComponent(layout.eventId)}/venue-layout`,
        {
          name: layout.name,
          template_id: layout.templateId,
          aspect_ratio: layout.aspectRatio,
          items: layout.items.map((item) => ({
            id: item.id,
            client_key: item.id,
            kind: item.kind,
            label: item.label,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
            rotation: item.rotation ?? 0,
            elevation: item.elevation ?? 0,
            bookable: item.bookable,
            book_mode: item.bookMode,
            seats: item.seats,
            price_minor: String(Math.max(0, Math.round(item.price || 0))),
            currency: item.currency || "RWF",
            perk: item.perk ?? null,
          })),
        },
      );
      if (res?.venue_layout) {
        next = mapApiVenueLayout(res.venue_layout);
      }
    } catch {}
  }

  const all = await readEventLayouts();
  all[layout.eventId] = next;
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
  return next;
}

export async function removeEventVenueLayout(eventId: string): Promise<void> {
  const all = await readEventLayouts();
  if (!(eventId in all)) return;
  delete all[eventId];
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
}

/** Temporary draft handoff between Create Event screen and Venue Room Builder. */
export async function saveDraftVenueLayout(layout: VenueLayout | null): Promise<void> {
  try {
    if (!layout) {
      await AsyncStorage.removeItem(DRAFT_LAYOUT_KEY);
    } else {
      await AsyncStorage.setItem(DRAFT_LAYOUT_KEY, JSON.stringify(layout));
    }
  } catch {}
}

export async function readDraftVenueLayout(): Promise<VenueLayout | null> {
  try {
    const raw = await AsyncStorage.getItem(DRAFT_LAYOUT_KEY);
    return raw ? (JSON.parse(raw) as VenueLayout) : null;
  } catch {
    return null;
  }
}

export interface TableHold {
  id: string;
  eventId: string;
  tierId?: string | null;
  tableId?: string | null;
  quantity: number;
  expiresAt: string;
}

interface ApiTableHoldWire {
  id: string;
  event_id: string;
  tier_id: string | null;
  table_id: string | null;
  quantity: number;
  expires_at: string;
}

interface ApiSavedTemplateWire {
  id: string;
  owner_id: string;
  name: string;
  template_id: string;
  aspect_ratio: number;
  updated_at: string;
  items: Array<{
    client_key?: string | null;
    kind: string;
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    elevation?: number;
    bookable: boolean;
    book_mode: string;
    seats: number;
    price_minor: string;
    currency: string;
    perk?: string | null;
  }>;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Acquires an atomic 10-minute server hold for a 2D/3D table or ticket tier. */
export async function createTableHold(
  eventId: string,
  params: { tableId?: string; tierId?: string; quantity: number },
): Promise<TableHold | null> {
  if (!eventId || !UUID_PATTERN.test(eventId)) return null;
  const token = await getToken().catch(() => null);
  if (!token) return null;
  const res = await api.post<{ hold?: ApiTableHoldWire }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/table-holds`,
    {
      ...(params.tableId ? { table_id: params.tableId } : {}),
      ...(params.tierId ? { tier_id: params.tierId } : {}),
      quantity: Math.max(1, params.quantity),
    },
  );
  if (!res?.hold) return null;
  return {
    id: res.hold.id,
    eventId: res.hold.event_id,
    tierId: res.hold.tier_id,
    tableId: res.hold.table_id,
    quantity: res.hold.quantity,
    expiresAt: res.hold.expires_at,
  };
}

/** Releases an active table/tier hold early when the buyer backs out of checkout. */
export async function releaseTableHold(holdId: string): Promise<void> {
  if (!holdId) return;
  const token = await getToken().catch(() => null);
  if (!token) return;
  try {
    await api.delete(`/api/v1/table-holds/${encodeURIComponent(holdId)}`);
  } catch {}
}

export async function listSavedVenueTemplates(ownerId: string): Promise<SavedVenueTemplate[]> {
  const token = await getToken().catch(() => null);
  if (token) {
    try {
      const res = await api.get<{ templates?: ApiSavedTemplateWire[] }>("/api/v1/venues/templates");
      if (Array.isArray(res?.templates)) {
        const mapped: SavedVenueTemplate[] = res.templates.map((tpl) => ({
          id: tpl.id,
          ownerId: tpl.owner_id,
          name: tpl.name,
          templateId: (tpl.template_id || "blank") as VenueTemplateId,
          aspectRatio: tpl.aspect_ratio || 1.05,
          updatedAt: tpl.updated_at || new Date().toISOString(),
          items: (tpl.items ?? []).map((it, idx) => ({
            id: it.client_key || `tpl_item_${idx}`,
            kind: it.kind as VenueItemKind,
            label: it.label,
            x: it.x,
            y: it.y,
            width: it.width,
            height: it.height,
            rotation: it.rotation ?? 0,
            elevation: (it.elevation === 2 ? 2 : it.elevation === 1 ? 1 : 0) as 0 | 1 | 2,
            bookable: Boolean(it.bookable),
            bookMode: it.book_mode === "seat" ? "seat" : "table",
            seats: it.seats ?? 0,
            soldSeats: 0,
            price: Number(it.price_minor || 0),
            currency: it.currency || "RWF",
            perk: it.perk ?? undefined,
          })),
        }));
        try {
          await AsyncStorage.setItem(SAVED_TEMPLATES_KEY, JSON.stringify(mapped));
        } catch {}
        return mapped;
      }
    } catch {}
  }
  try {
    const raw = await AsyncStorage.getItem(SAVED_TEMPLATES_KEY);
    const list = raw ? (JSON.parse(raw) as SavedVenueTemplate[]) : [];
    return list.filter((t) => t.ownerId === ownerId);
  } catch {
    return [];
  }
}

export async function saveReusableVenueTemplate(
  ownerId: string,
  name: string,
  layout: VenueLayout,
): Promise<SavedVenueTemplate> {
  let template: SavedVenueTemplate = {
    id: `tpl_${Date.now().toString(36)}`,
    ownerId,
    name: name.trim() || layout.name || "My Venue",
    templateId: layout.templateId,
    aspectRatio: layout.aspectRatio,
    items: layout.items.map((item) => ({ ...item, soldSeats: 0 })),
    updatedAt: new Date().toISOString(),
  };

  const token = await getToken().catch(() => null);
  if (token) {
    try {
      const res = await api.post<{ template?: ApiSavedTemplateWire }>("/api/v1/venues/templates", {
        name: template.name,
        template_id: template.templateId,
        aspect_ratio: template.aspectRatio,
        items: template.items.map((item) => ({
          client_key: item.id,
          kind: item.kind,
          label: item.label,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          rotation: item.rotation ?? 0,
          elevation: item.elevation ?? 0,
          bookable: item.bookable,
          book_mode: item.bookMode,
          seats: item.seats,
          price_minor: String(Math.max(0, Math.round(item.price || 0))),
          currency: item.currency || "RWF",
          perk: item.perk ?? null,
        })),
      });
      if (res?.template) {
        template = {
          ...template,
          id: res.template.id,
          ownerId: res.template.owner_id,
          updatedAt: res.template.updated_at || template.updatedAt,
        };
      }
    } catch {}
  }

  try {
    const raw = await AsyncStorage.getItem(SAVED_TEMPLATES_KEY);
    const list = raw ? (JSON.parse(raw) as SavedVenueTemplate[]) : [];
    const next = [template, ...list.filter((t) => t.id !== template.id)];
    await AsyncStorage.setItem(SAVED_TEMPLATES_KEY, JSON.stringify(next));
  } catch {}
  return template;
}

/** Updates local cached table availability after booking (server owns authoritative counts). */
export async function markVenueTableBooked(
  eventId: string,
  itemId: string,
  seatsBooked: number,
): Promise<VenueLayout | null> {
  const all = await readEventLayouts();
  const layout = all[eventId];
  if (!layout) return null;
  const updated: VenueLayout = {
    ...layout,
    updatedAt: new Date().toISOString(),
    items: layout.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextSold =
        item.bookMode === "table"
          ? item.seats
          : Math.min(item.seats, item.soldSeats + Math.max(1, seatsBooked));
      return { ...item, soldSeats: nextSold };
    }),
  };
  all[eventId] = updated;
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
  return updated;
}

/** Updates local cached table availability after cancellation (server releases authoritative counts). */
export async function releaseVenueTableBooking(
  eventId: string,
  itemId: string,
  seatsReleased: number,
): Promise<VenueLayout | null> {
  const all = await readEventLayouts();
  const layout = all[eventId];
  if (!layout) return null;
  const updated: VenueLayout = {
    ...layout,
    updatedAt: new Date().toISOString(),
    items: layout.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextSold =
        item.bookMode === "table"
          ? 0
          : Math.max(0, item.soldSeats - Math.max(1, seatsReleased));
      return { ...item, soldSeats: nextSold };
    }),
  };
  all[eventId] = updated;
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
  return updated;
}
