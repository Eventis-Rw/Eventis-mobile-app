import AsyncStorage from "@react-native-async-storage/async-storage";

import type {
  SavedVenueTemplate,
  SeatAvailabilityStatus,
  TableBookMode,
  TableHold,
  TicketCategoryPreset,
  VenueCapacitySummary,
  VenueCategory,
  VenueDimensions,
  VenueItem,
  VenueItemKind,
  VenueLayer,
  VenueLayout,
  VenuePromoPricingRule,
  VenueSection,
  VenueTemplateId,
} from "@/types/venue";
import { api, getToken } from "@/utils/apiClient";
import {
  DEFAULT_VENUE_DIMENSIONS,
  DEFAULT_VENUE_LAYERS,
  defaultLayerForKind,
  defaultShapeForKind,
  generateSeatsForItem,
  isBookableVenueKind,
  resolveEffectiveItemPrice,
  stripEventBindingsForTemplate,
} from "@/utils/venueGeometry";

export type {
  SavedVenueTemplate,
  SeatAvailabilityStatus,
  TableBookMode,
  TableHold,
  TicketCategoryPreset,
  VenueCapacitySummary,
  VenueCategory,
  VenueDimensions,
  VenueItem,
  VenueItemKind,
  VenueLayer,
  VenueLayout,
  VenuePromoPricingRule,
  VenueSection,
  VenueTemplateId,
};

/**
 * Interactive 2D / 3D Venue Designer, Seating Planner & Template Service (Schema v2).
 *
 * Uses normalized 0..100 room coordinates paired with real-world room dimensions
 * (meters/ft) so every layout scales cleanly across phones, tablets, and web, and
 * renders identically in both the 2D CAD Editor and the Three.js 3D Visualizer.
 */

const EVENT_LAYOUTS_KEY = "@eventis_venue_layouts_v1";
const SAVED_TEMPLATES_KEY = "@eventis_saved_venue_templates_v1";
const DRAFT_LAYOUT_KEY = "@eventis_venue_builder_draft_v1";

export function isBookableKind(kind: VenueItemKind): boolean {
  return isBookableVenueKind(kind);
}

export function createVenueItemId(prefix = "item"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeBookMode(raw?: string | null): TableBookMode {
  if (raw === "seat" || raw === "individual_seat") return "seat";
  if (raw === "variable" || raw === "variable_occupancy") return "variable";
  return "table";
}

/** Total seats currently unavailable due to paid sales, temporary holds, pending payments, or blocks. */
export function occupiedSeatsForItem(item: VenueItem): number {
  if (!item.bookable) return 0;
  if (item.availabilityStatus === "blocked") return item.seats;
  const sold = Math.max(0, item.soldSeats || 0);
  const held = Math.max(0, item.heldSeats || 0);
  const pending = Math.max(0, item.pendingPaymentSeats || 0);
  const blocked = Math.max(0, item.blockedSeats || 0);
  return Math.min(item.seats, sold + held + pending + blocked);
}

export function isVenueItemSoldOut(item: VenueItem): boolean {
  if (!item.bookable) return false;
  if (item.availabilityStatus === "blocked") return true;
  if (item.bookMode === "table") {
    return occupiedSeatsForItem(item) > 0;
  }
  if (item.bookMode === "variable") {
    const remaining = Math.max(0, item.seats - occupiedSeatsForItem(item));
    const minReq = Math.max(1, item.minOccupancy ?? 1);
    return remaining < minReq;
  }
  return occupiedSeatsForItem(item) >= item.seats;
}

export function availableSeatsForItem(item: VenueItem): number {
  if (!item.bookable) return 0;
  if (item.availabilityStatus === "blocked") return 0;
  if (item.bookMode === "table") {
    return occupiedSeatsForItem(item) > 0 ? 0 : item.seats;
  }
  return Math.max(0, item.seats - occupiedSeatsForItem(item));
}

/** Resolves the canonical 8-state visual status for an item. */
export function resolveItemAvailabilityStatus(
  item: VenueItem,
  isSelected = false,
): SeatAvailabilityStatus {
  if (isSelected) return "selected";
  if (item.availabilityStatus === "blocked" || (item.blockedSeats ?? 0) >= item.seats && item.seats > 0) {
    return "blocked";
  }
  if (item.bookMode === "table") {
    if ((item.soldSeats || 0) > 0) return "sold_paid";
    if ((item.pendingPaymentSeats || 0) > 0) return "payment_pending";
    if ((item.heldSeats || 0) > 0) return "temporarily_reserved";
    if (item.availabilityStatus === "refunded") return "refunded";
    if (item.availabilityStatus === "cancelled") return "cancelled";
    return "available";
  }
  const available = availableSeatsForItem(item);
  if (available > 0) return "available";
  if ((item.pendingPaymentSeats || 0) > 0 && (item.soldSeats || 0) < item.seats) {
    return "payment_pending";
  }
  if ((item.heldSeats || 0) > 0 && (item.soldSeats || 0) < item.seats) {
    return "temporarily_reserved";
  }
  return "sold_paid";
}

/** Normalizes v1 or partial VenueLayout objects into complete Schema v2 structures. */
export function normalizeVenueLayout(raw: VenueLayout): VenueLayout {
  const dimensions: VenueDimensions = raw.dimensions ?? { ...DEFAULT_VENUE_DIMENSIONS };
  const layers: VenueLayer[] =
    Array.isArray(raw.layers) && raw.layers.length > 0
      ? raw.layers
      : DEFAULT_VENUE_LAYERS.map((l) => ({ ...l }));
  const sections: VenueSection[] = Array.isArray(raw.sections) ? raw.sections : [];

  const items: VenueItem[] = (raw.items ?? []).map((item, index) => {
    const bookable = typeof item.bookable === "boolean" ? item.bookable : isBookableKind(item.kind);
    const normalized: VenueItem = {
      ...item,
      code: item.code ?? item.label,
      shape: item.shape ?? defaultShapeForKind(item.kind),
      rotation: Number.isFinite(item.rotation) ? item.rotation : 0,
      elevation: (item.elevation ?? (item.kind === "stage" || item.kind === "dj_booth" ? 2 : item.kind === "vip_booth" ? 1 : 0)) as
        | 0
        | 1
        | 2
        | 3,
      bookable,
      bookMode: normalizeBookMode(item.bookMode),
      seats: Math.max(0, Number(item.seats) || 0),
      soldSeats: Math.max(0, Number(item.soldSeats) || 0),
      heldSeats: Math.max(0, Number(item.heldSeats) || 0),
      pendingPaymentSeats: Math.max(0, Number(item.pendingPaymentSeats) || 0),
      blockedSeats: Math.max(0, Number(item.blockedSeats) || 0),
      cancelledSeats: Math.max(0, Number(item.cancelledSeats) || 0),
      refundedSeats: Math.max(0, Number(item.refundedSeats) || 0),
      price: Math.max(0, Number(item.price) || 0),
      currency: item.currency || "RWF",
      layerId: item.layerId ?? defaultLayerForKind(item.kind),
      zIndex: item.zIndex ?? index,
      visible: item.visible ?? true,
      locked: item.locked ?? false,
    };
    if (
      bookable &&
      normalized.seats > 0 &&
      normalized.kind !== "standing_zone" &&
      (!normalized.seatMap || normalized.seatMap.length === 0)
    ) {
      normalized.seatMap = generateSeatsForItem(normalized);
    }
    return normalized;
  });

  return {
    ...raw,
    schemaVersion: 2,
    layoutVersion: Math.max(1, raw.layoutVersion ?? 1),
    aspectRatio: raw.aspectRatio || 1.05,
    dimensions,
    gridSize: raw.gridSize ?? 2,
    snapToGrid: raw.snapToGrid ?? true,
    layers,
    sections,
    promoPricingRules: Array.isArray(raw.promoPricingRules) ? raw.promoPricingRules : [],
    items,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function summarizeVenueLayout(layout: VenueLayout, nowMs = Date.now()): VenueCapacitySummary {
  const bookable = layout.items.filter((i) => i.bookable && i.visible !== false);
  let availableTables = 0;
  let totalSeats = 0;
  let availableSeats = 0;
  let heldSeats = 0;
  let pendingPaymentSeats = 0;
  let soldSeats = 0;
  let blockedSeats = 0;
  let cancelledSeats = 0;
  let refundedSeats = 0;
  let estimatedMaxRevenue = 0;
  const prices: number[] = [];

  const bySection: VenueCapacitySummary["bySection"] = {};
  const byCategory: VenueCapacitySummary["byCategory"] = {};

  for (const item of bookable) {
    const avail = availableSeatsForItem(item);
    const sold = Math.min(item.seats, Math.max(0, item.soldSeats || 0));
    const held = Math.min(item.seats, Math.max(0, item.heldSeats || 0));
    const pending = Math.min(item.seats, Math.max(0, item.pendingPaymentSeats || 0));
    const blocked =
      item.availabilityStatus === "blocked"
        ? item.seats
        : Math.min(item.seats, Math.max(0, item.blockedSeats || 0));

    if (!isVenueItemSoldOut(item)) availableTables++;
    totalSeats += item.seats;
    availableSeats += avail;
    heldSeats += held;
    pendingPaymentSeats += pending;
    soldSeats += sold;
    blockedSeats += blocked;
    cancelledSeats += Math.max(0, item.cancelledSeats || 0);
    refundedSeats += Math.max(0, item.refundedSeats || 0);

    const { price } = resolveEffectiveItemPrice(item, layout, nowMs);
    if (price > 0) prices.push(price);

    const revenuePotential =
      item.bookMode === "table" ? price : price * Math.max(0, item.seats - blocked);
    estimatedMaxRevenue += revenuePotential;

    const sectionKey = item.sectionId || "main_floor";
    const sectionName = item.sectionName || "Main Floor";
    if (!bySection[sectionKey]) {
      bySection[sectionKey] = {
        sectionName,
        totalSeats: 0,
        availableSeats: 0,
        soldSeats: 0,
        revenuePotential: 0,
      };
    }
    bySection[sectionKey].totalSeats += item.seats;
    bySection[sectionKey].availableSeats += avail;
    bySection[sectionKey].soldSeats += sold;
    bySection[sectionKey].revenuePotential += revenuePotential;

    const categoryKey = item.ticketCategoryId || item.ticketCategoryPreset || "general";
    const categoryName = item.ticketCategoryName || (item.kind === "vip_booth" ? "VIP" : "Regular");
    if (!byCategory[categoryKey]) {
      byCategory[categoryKey] = {
        categoryName,
        totalSeats: 0,
        availableSeats: 0,
        soldSeats: 0,
        revenuePotential: 0,
      };
    }
    byCategory[categoryKey].totalSeats += item.seats;
    byCategory[categoryKey].availableSeats += avail;
    byCategory[categoryKey].soldSeats += sold;
    byCategory[categoryKey].revenuePotential += revenuePotential;
  }

  return {
    totalBookable: bookable.length,
    availableTables,
    totalSeats,
    availableSeats,
    heldSeats,
    pendingPaymentSeats,
    soldSeats,
    blockedSeats,
    cancelledSeats,
    refundedSeats,
    lowestPrice: prices.length ? Math.min(...prices) : null,
    highestPrice: prices.length ? Math.max(...prices) : null,
    estimatedMaxRevenue,
    bySection,
    byCategory,
  };
}

export const VENUE_CATEGORY_META: ReadonlyArray<{
  id: VenueCategory;
  label: string;
  icon:
    | "wine-outline"
    | "restaurant-outline"
    | "bed-outline"
    | "heart-outline"
    | "easel-outline"
    | "musical-notes-outline"
    | "bonfire-outline"
    | "trophy-outline"
    | "storefront-outline"
    | "grid-outline";
}> = [
  { id: "club_lounge", label: "Club & Lounge", icon: "wine-outline" },
  { id: "restaurant", label: "Restaurant", icon: "restaurant-outline" },
  { id: "hotel", label: "Hotel Ballroom", icon: "bed-outline" },
  { id: "wedding_hall", label: "Wedding Hall", icon: "heart-outline" },
  { id: "conference", label: "Conference", icon: "easel-outline" },
  { id: "concert_hall", label: "Concert Hall", icon: "musical-notes-outline" },
  { id: "festival", label: "Festival", icon: "bonfire-outline" },
  { id: "arena_stadium", label: "Arena / Stadium", icon: "trophy-outline" },
  { id: "exhibition", label: "Exhibition", icon: "storefront-outline" },
  { id: "custom", label: "Custom", icon: "grid-outline" },
];

export const VENUE_TEMPLATE_META: ReadonlyArray<{
  id: VenueTemplateId;
  name: string;
  subtitle: string;
  category: VenueCategory;
  icon:
    | "musical-notes-outline"
    | "wine-outline"
    | "easel-outline"
    | "grid-outline"
    | "restaurant-outline"
    | "heart-outline"
    | "bonfire-outline"
    | "trophy-outline";
}> = [
  {
    id: "club_vip",
    name: "Club & VIP Tables",
    subtitle: "DJ booth, VVIP booths & lounge tables",
    category: "club_lounge",
    icon: "wine-outline",
  },
  {
    id: "restaurant",
    name: "Restaurant & Lounge",
    subtitle: "Dining tables, chef kitchen, bar & patio",
    category: "restaurant",
    icon: "restaurant-outline",
  },
  {
    id: "wedding_hall",
    name: "Wedding Hall",
    subtitle: "Head stage, banquet rounds, dance floor & bar",
    category: "wedding_hall",
    icon: "heart-outline",
  },
  {
    id: "concert_stage",
    name: "Concert & Stage",
    subtitle: "Main stage, Golden Circle, VIP tables & GA",
    category: "concert_hall",
    icon: "musical-notes-outline",
  },
  {
    id: "gala_banquet",
    name: "Gala / Hotel Banquet",
    subtitle: "Head stage & 9 round dining tables",
    category: "hotel",
    icon: "wine-outline",
  },
  {
    id: "conference",
    name: "Conference Hall",
    subtitle: "Speaker stage, VIP front rows & registration",
    category: "conference",
    icon: "easel-outline",
  },
  {
    id: "festival_grounds",
    name: "Festival Grounds",
    subtitle: "Main stage, VIP deck, FOH sound, bars & exits",
    category: "festival",
    icon: "bonfire-outline",
  },
  {
    id: "arena_stadium",
    name: "Arena / Stadium",
    subtitle: "Curved tiered seating rows, VVIP boxes & floor",
    category: "arena_stadium",
    icon: "trophy-outline",
  },
  {
    id: "blank",
    name: "Blank Venue",
    subtitle: "Start fresh & place your own architecture",
    category: "custom",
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
    return normalizeVenueLayout({
      eventId,
      name: "Club & VIP Lounge",
      templateId,
      venueCategory: "club_lounge",
      aspectRatio: 0.96,
      dimensions: { widthMeters: 22, heightMeters: 24, unit: "m" },
      sections: [
        { id: "sec_vvip", name: "VVIP Wing", code: "VVIP", color: "#C084FC" },
        { id: "sec_vip", name: "VIP Lounge", code: "VIP", color: "#F5B82E" },
        { id: "sec_ga", name: "Main Floor", code: "GA", color: "#22C55E" },
      ],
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
        {
          id: "vvip_1",
          code: "VVIP-1",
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
          sectionId: "sec_vvip",
          sectionName: "VVIP Wing",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Front DJ view · 6 guests",
          elevation: 1,
        },
        {
          id: "vvip_2",
          code: "VVIP-2",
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
          sectionId: "sec_vvip",
          sectionName: "VVIP Wing",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Front DJ view · 6 guests",
          elevation: 1,
        },
        {
          id: "vvip_3",
          code: "VVIP-3",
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
          sectionId: "sec_vvip",
          sectionName: "VVIP Wing",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Side lounge booth · 6 guests",
          elevation: 1,
        },
        {
          id: "vvip_4",
          code: "VVIP-4",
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
          sectionId: "sec_vvip",
          sectionName: "VVIP Wing",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Side lounge booth · 6 guests",
          elevation: 1,
        },
        {
          id: "vip_1",
          code: "T-1",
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
          sectionId: "sec_vip",
          sectionName: "VIP Lounge",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "VIP round table · 4 guests",
          elevation: 1,
        },
        {
          id: "vip_2",
          code: "T-2",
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
          sectionId: "sec_vip",
          sectionName: "VIP Lounge",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "Center VIP table · 4 guests",
          elevation: 1,
        },
        {
          id: "vip_3",
          code: "T-3",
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
          sectionId: "sec_vip",
          sectionName: "VIP Lounge",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "VIP round table · 4 guests",
          elevation: 1,
        },
        {
          id: "zone_regular",
          code: "GA-1",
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
          sectionId: "sec_ga",
          sectionName: "Main Floor",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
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
    });
  }

  if (templateId === "restaurant") {
    return normalizeVenueLayout({
      eventId,
      name: "Restaurant & Fine Dining",
      templateId,
      venueCategory: "restaurant",
      aspectRatio: 1.05,
      dimensions: { widthMeters: 18, heightMeters: 16, unit: "m" },
      sections: [
        { id: "sec_dining", name: "Main Dining", code: "DINE", color: "#22C55E" },
        { id: "sec_private", name: "Private Booths", code: "PRIV", color: "#F5B82E" },
      ],
      updatedAt: now,
      items: [
        {
          id: "lm_kitchen",
          kind: "kitchen",
          label: "KITCHEN",
          x: 24,
          y: 11,
          width: 36,
          height: 12,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_bar",
          kind: "bar",
          label: "COCKTAIL BAR",
          x: 74,
          y: 11,
          width: 34,
          height: 12,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 1,
        },
        {
          id: "rest_t1",
          code: "T-1",
          kind: "square_table",
          label: "T-1",
          x: 20,
          y: 36,
          width: 12,
          height: 12,
          bookable: true,
          seats: 2,
          soldSeats: 0,
          price: 25000,
          currency,
          bookMode: "table",
          sectionId: "sec_dining",
          sectionName: "Main Dining",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          perk: "Window table for 2",
          elevation: 0,
        },
        {
          id: "rest_t2",
          code: "T-2",
          kind: "square_table",
          label: "T-2",
          x: 44,
          y: 36,
          width: 12,
          height: 12,
          bookable: true,
          seats: 4,
          soldSeats: 0,
          price: 45000,
          currency,
          bookMode: "variable",
          minOccupancy: 2,
          sectionId: "sec_dining",
          sectionName: "Main Dining",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          perk: "Flexible table · 2–4 guests",
          elevation: 0,
        },
        {
          id: "rest_t3",
          code: "T-3",
          kind: "rect_table",
          label: "T-3",
          x: 74,
          y: 36,
          width: 22,
          height: 12,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 80000,
          currency,
          bookMode: "table",
          sectionId: "sec_private",
          sectionName: "Private Booths",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "Group dining table · 6 guests",
          elevation: 1,
        },
        {
          id: "rest_t4",
          code: "T-4",
          kind: "round_table",
          label: "T-4",
          x: 24,
          y: 62,
          width: 14,
          height: 14,
          bookable: true,
          seats: 4,
          soldSeats: 0,
          price: 50000,
          currency,
          bookMode: "table",
          sectionId: "sec_dining",
          sectionName: "Main Dining",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          elevation: 0,
        },
        {
          id: "rest_t5",
          code: "T-5",
          kind: "round_table",
          label: "T-5",
          x: 52,
          y: 62,
          width: 14,
          height: 14,
          bookable: true,
          seats: 4,
          soldSeats: 0,
          price: 50000,
          currency,
          bookMode: "table",
          sectionId: "sec_dining",
          sectionName: "Main Dining",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          elevation: 0,
        },
        {
          id: "rest_vip1",
          code: "VIP-1",
          kind: "vip_booth",
          label: "VIP-1",
          x: 80,
          y: 62,
          width: 20,
          height: 14,
          bookable: true,
          seats: 6,
          soldSeats: 0,
          price: 120000,
          currency,
          bookMode: "table",
          sectionId: "sec_private",
          sectionName: "Private Booths",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "Private corner booth · 6 guests",
          elevation: 1,
        },
        {
          id: "lm_toilet",
          kind: "toilet",
          label: "RESTROOMS",
          x: 16,
          y: 88,
          width: 20,
          height: 9,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_entry",
          kind: "entrance",
          label: "HOST DESK",
          x: 52,
          y: 88,
          width: 24,
          height: 9,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_exit",
          kind: "emergency_exit",
          label: "EXIT",
          x: 84,
          y: 88,
          width: 16,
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
    });
  }

  if (templateId === "wedding_hall") {
    const tables: VenueItem[] = [];
    const positions = [
      [18, 42],
      [82, 42],
      [18, 62],
      [82, 62],
      [26, 80],
      [50, 80],
      [74, 80],
    ];
    positions.forEach(([x, y], idx) => {
      const isFamily = idx < 2;
      tables.push({
        id: `wed_t${idx + 1}`,
        code: `T-${idx + 1}`,
        kind: "round_table",
        label: `T-${idx + 1}`,
        x,
        y,
        width: 14,
        height: 14,
        bookable: true,
        seats: 8,
        soldSeats: 0,
        price: isFamily ? 50000 : 25000,
        currency,
        bookMode: "seat",
        sectionId: isFamily ? "sec_family" : "sec_guests",
        sectionName: isFamily ? "VIP Family Wing" : "Main Banquet",
        ticketCategoryPreset: isFamily ? "vip" : "regular",
        ticketCategoryName: isFamily ? "VIP" : "Regular",
        perk: isFamily ? "Front banquet seating" : "Main hall round table",
        elevation: isFamily ? 1 : 0,
      });
    });

    return normalizeVenueLayout({
      eventId,
      name: "Grand Wedding Hall",
      templateId,
      venueCategory: "wedding_hall",
      aspectRatio: 0.96,
      dimensions: { widthMeters: 28, heightMeters: 30, unit: "m" },
      sections: [
        { id: "sec_family", name: "VIP Family Wing", code: "VIP", color: "#F5B82E" },
        { id: "sec_guests", name: "Main Banquet", code: "HALL", color: "#22C55E" },
      ],
      updatedAt: now,
      items: [
        {
          id: "lm_stage",
          kind: "stage",
          label: "HEAD TABLE STAGE",
          x: 50,
          y: 11,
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
        {
          id: "lm_dance",
          kind: "dance_floor",
          label: "DANCE FLOOR",
          x: 50,
          y: 48,
          width: 34,
          height: 28,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        ...tables,
        {
          id: "lm_bar",
          kind: "bar",
          label: "BAR",
          x: 16,
          y: 14,
          width: 16,
          height: 10,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 1,
        },
        {
          id: "lm_dj",
          kind: "dj_booth",
          label: "BAND / DJ",
          x: 84,
          y: 14,
          width: 16,
          height: 10,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 1,
        },
        {
          id: "lm_entry",
          kind: "entrance",
          label: "GRAND ENTRY",
          x: 50,
          y: 94,
          width: 28,
          height: 7,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    });
  }

  if (templateId === "concert_stage") {
    return normalizeVenueLayout({
      eventId,
      name: "Concert Arena",
      templateId,
      venueCategory: "concert_hall",
      aspectRatio: 0.96,
      dimensions: { widthMeters: 36, heightMeters: 42, unit: "m" },
      sections: [
        { id: "sec_golden", name: "Golden Circle", code: "GC", color: "#38BDF8" },
        { id: "sec_vip", name: "VIP Deck", code: "VIP", color: "#F5B82E" },
        { id: "sec_ga", name: "General Admission", code: "GA", color: "#22C55E" },
      ],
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
          code: "GC-1",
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
          sectionId: "sec_golden",
          sectionName: "Golden Circle",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "Front-of-stage standing access",
          elevation: 0,
        },
        {
          id: "vip_t1",
          code: "VIP-1",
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
          sectionId: "sec_vip",
          sectionName: "VIP Deck",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Elevated VIP table · 6 seats",
          elevation: 1,
        },
        {
          id: "vip_t2",
          code: "VIP-2",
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
          sectionId: "sec_vip",
          sectionName: "VIP Deck",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Center VIP table · 6 seats",
          elevation: 1,
        },
        {
          id: "vip_t3",
          code: "VIP-3",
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
          sectionId: "sec_vip",
          sectionName: "VIP Deck",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          perk: "Elevated VIP table · 6 seats",
          elevation: 1,
        },
        {
          id: "zone_ga",
          code: "GA-1",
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
          sectionId: "sec_ga",
          sectionName: "General Admission",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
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
    });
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
          code: `T-${n}`,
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
          sectionId: isFront ? "sec_front" : "sec_main",
          sectionName: isFront ? "Front Gala Row" : "Main Banquet",
          ticketCategoryPreset: isFront ? "vip" : "regular",
          ticketCategoryName: isFront ? "VIP" : "Regular",
          perk: isFront ? "Front-row gala dining seat" : "Main hall banquet seat",
          elevation: isFront ? 1 : 0,
        });
        n++;
      }
    }
    return normalizeVenueLayout({
      eventId,
      name: "Gala Banquet Hall",
      templateId,
      venueCategory: "hotel",
      aspectRatio: 0.96,
      dimensions: { widthMeters: 26, heightMeters: 28, unit: "m" },
      sections: [
        { id: "sec_front", name: "Front Gala Row", code: "VIP", color: "#F5B82E" },
        { id: "sec_main", name: "Main Banquet", code: "MAIN", color: "#22C55E" },
      ],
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
    });
  }

  if (templateId === "conference") {
    return normalizeVenueLayout({
      eventId,
      name: "Conference Hall",
      templateId,
      venueCategory: "conference",
      aspectRatio: 0.96,
      dimensions: { widthMeters: 24, heightMeters: 26, unit: "m" },
      sections: [
        { id: "sec_vip", name: "Front VIP", code: "VIP", color: "#F5B82E" },
        { id: "sec_delegate", name: "Delegate Hall", code: "DEL", color: "#22C55E" },
      ],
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
          code: "VIP-A",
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
          sectionId: "sec_vip",
          sectionName: "Front VIP",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "Front-row VIP + speaker Q&A",
          elevation: 1,
        },
        {
          id: "conf_vip_2",
          code: "VIP-B",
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
          sectionId: "sec_vip",
          sectionName: "Front VIP",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          perk: "Front-row VIP + speaker Q&A",
          elevation: 1,
        },
        {
          id: "conf_left",
          code: "SEC-L",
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
          sectionId: "sec_delegate",
          sectionName: "Delegate Hall",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          perk: "Standard conference seating",
          elevation: 0,
        },
        {
          id: "conf_right",
          code: "SEC-R",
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
          sectionId: "sec_delegate",
          sectionName: "Delegate Hall",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          perk: "Standard conference seating",
          elevation: 0,
        },
        {
          id: "lm_entry",
          kind: "registration",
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
    });
  }

  if (templateId === "festival_grounds") {
    return normalizeVenueLayout({
      eventId,
      name: "Festival Grounds",
      templateId,
      venueCategory: "festival",
      aspectRatio: 1.05,
      dimensions: { widthMeters: 80, heightMeters: 90, unit: "m" },
      sections: [
        { id: "sec_pit", name: "Front Pit", code: "PIT", color: "#38BDF8" },
        { id: "sec_vip", name: "Elevated VIP Deck", code: "VIP", color: "#F5B82E" },
        { id: "sec_lawn", name: "Festival Lawn", code: "GA", color: "#22C55E" },
      ],
      updatedAt: now,
      items: [
        {
          id: "lm_stage",
          kind: "stage",
          label: "FESTIVAL MAIN STAGE",
          x: 50,
          y: 11,
          width: 68,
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
          id: "fest_pit",
          code: "PIT",
          kind: "standing_zone",
          label: "FRONT PIT",
          x: 50,
          y: 31,
          width: 56,
          height: 16,
          bookable: true,
          seats: 300,
          soldSeats: 0,
          price: 30000,
          currency,
          bookMode: "seat",
          sectionId: "sec_pit",
          sectionName: "Front Pit",
          ticketCategoryPreset: "vip",
          ticketCategoryName: "VIP",
          elevation: 0,
        },
        {
          id: "fest_vip_l",
          code: "VIP-L",
          kind: "vvip_section",
          label: "VIP DECK WEST",
          x: 15,
          y: 52,
          width: 20,
          height: 24,
          bookable: true,
          seats: 40,
          soldSeats: 0,
          price: 60000,
          currency,
          bookMode: "seat",
          sectionId: "sec_vip",
          sectionName: "Elevated VIP Deck",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          elevation: 2,
        },
        {
          id: "fest_foh",
          kind: "sound_booth",
          label: "FOH SOUND / LIGHTS",
          x: 50,
          y: 52,
          width: 18,
          height: 10,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 1,
        },
        {
          id: "fest_vip_r",
          code: "VIP-R",
          kind: "vvip_section",
          label: "VIP DECK EAST",
          x: 85,
          y: 52,
          width: 20,
          height: 24,
          bookable: true,
          seats: 40,
          soldSeats: 0,
          price: 60000,
          currency,
          bookMode: "seat",
          sectionId: "sec_vip",
          sectionName: "Elevated VIP Deck",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          elevation: 2,
        },
        {
          id: "fest_lawn",
          code: "GA-LAWN",
          kind: "standing_zone",
          label: "FESTIVAL LAWN (GA)",
          x: 50,
          y: 74,
          width: 62,
          height: 18,
          bookable: true,
          seats: 1200,
          soldSeats: 0,
          price: 12000,
          currency,
          bookMode: "seat",
          sectionId: "sec_lawn",
          sectionName: "Festival Lawn",
          ticketCategoryPreset: "regular",
          ticketCategoryName: "Regular",
          elevation: 0,
        },
        {
          id: "lm_bar_w",
          kind: "bar",
          label: "BARS & FOOD",
          x: 15,
          y: 76,
          width: 16,
          height: 14,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_toilet_e",
          kind: "toilet",
          label: "TOILETS",
          x: 85,
          y: 76,
          width: 16,
          height: 14,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_exit_w",
          kind: "emergency_exit",
          label: "EXIT W",
          x: 16,
          y: 93,
          width: 16,
          height: 7,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_entry",
          kind: "entrance",
          label: "MAIN GATES",
          x: 50,
          y: 93,
          width: 28,
          height: 7,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
        {
          id: "lm_exit_e",
          kind: "emergency_exit",
          label: "EXIT E",
          x: 84,
          y: 93,
          width: 16,
          height: 7,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    });
  }

  if (templateId === "arena_stadium") {
    const rows: VenueItem[] = [];
    const rowLabels = ["A", "B", "C", "D", "E", "F"];
    rowLabels.forEach((rowLabel, idx) => {
      const isLower = idx < 2;
      rows.push({
        id: `arena_row_${rowLabel}`,
        code: `ROW-${rowLabel}`,
        rowLabel,
        kind: "seating_row",
        label: `ROW ${rowLabel}`,
        x: 50,
        y: 36 + idx * 9,
        width: 56 + idx * 4,
        height: 6,
        curveAngle: 26,
        bookable: true,
        seats: 16 + idx * 2,
        soldSeats: 0,
        price: isLower ? 45000 : 18000,
        currency,
        bookMode: "seat",
        sectionId: isLower ? "sec_lower" : "sec_upper",
        sectionName: isLower ? "Lower Bowl VIP" : "Upper Bowl",
        ticketCategoryPreset: isLower ? "vip" : "regular",
        ticketCategoryName: isLower ? "VIP" : "Regular",
        elevation: (isLower ? 1 : 2) as 0 | 1 | 2 | 3,
      });
    });

    return normalizeVenueLayout({
      eventId,
      name: "Arena & Stadium Bowl",
      templateId,
      venueCategory: "arena_stadium",
      aspectRatio: 1.05,
      dimensions: { widthMeters: 64, heightMeters: 72, unit: "m" },
      sections: [
        { id: "sec_lower", name: "Lower Bowl VIP", code: "LWR", color: "#F5B82E" },
        { id: "sec_upper", name: "Upper Bowl", code: "UPR", color: "#22C55E" },
        { id: "sec_boxes", name: "VVIP Suites", code: "SUITE", color: "#C084FC" },
      ],
      updatedAt: now,
      items: [
        {
          id: "lm_stage",
          kind: "stage",
          label: "ARENA STAGE",
          x: 50,
          y: 12,
          width: 58,
          height: 14,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 2,
        },
        ...rows,
        {
          id: "suite_l",
          code: "SUITE-1",
          kind: "vip_booth",
          label: "SUITE 1",
          x: 10,
          y: 50,
          width: 14,
          height: 20,
          bookable: true,
          seats: 10,
          soldSeats: 0,
          price: 500000,
          currency,
          bookMode: "table",
          sectionId: "sec_boxes",
          sectionName: "VVIP Suites",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          elevation: 3,
        },
        {
          id: "suite_r",
          code: "SUITE-2",
          kind: "vip_booth",
          label: "SUITE 2",
          x: 90,
          y: 50,
          width: 14,
          height: 20,
          bookable: true,
          seats: 10,
          soldSeats: 0,
          price: 500000,
          currency,
          bookMode: "table",
          sectionId: "sec_boxes",
          sectionName: "VVIP Suites",
          ticketCategoryPreset: "vvip",
          ticketCategoryName: "VVIP",
          elevation: 3,
        },
        {
          id: "lm_entry",
          kind: "entrance",
          label: "CONCOURSE ENTRY",
          x: 50,
          y: 93,
          width: 34,
          height: 7,
          bookable: false,
          seats: 0,
          soldSeats: 0,
          price: 0,
          currency,
          bookMode: "seat",
          elevation: 0,
        },
      ],
    });
  }

  // Blank room
  return normalizeVenueLayout({
    eventId,
    name: "Custom Venue Room",
    templateId: "blank",
    venueCategory: "custom",
    aspectRatio: 0.96,
    dimensions: { widthMeters: 20, heightMeters: 20, unit: "m" },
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
        code: "T-1",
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
        ticketCategoryPreset: "vip",
        ticketCategoryName: "VIP",
        perk: "VIP Table · 6 guests",
        elevation: 1,
      },
    ],
  });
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

interface ApiVenueLayoutItemWire {
  id?: string;
  client_key?: string | null;
  code?: string | null;
  kind: string;
  label: string;
  shape?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  elevation?: number;
  bookable: boolean;
  book_mode: string;
  seats: number;
  min_occupancy?: number;
  sold_seats?: number;
  held_seats?: number;
  pending_payment_seats?: number;
  blocked_seats?: number;
  cancelled_seats?: number;
  refunded_seats?: number;
  price_minor: string;
  currency: string;
  ticket_category_id?: string | null;
  ticket_category_name?: string | null;
  section_id?: string | null;
  section_name?: string | null;
  layer_id?: string | null;
  z_index?: number;
  group_id?: string | null;
  locked?: boolean;
  visible?: boolean;
  color?: string | null;
  availability_status?: SeatAvailabilityStatus | null;
  curve_angle?: number;
  row_label?: string | null;
  perk?: string | null;
  description?: string | null;
  meta?: Record<string, unknown> | null;
}

interface ApiVenueLayoutWire {
  id: string;
  event_id: string;
  name: string;
  template_id: string;
  venue_category?: VenueCategory | null;
  schema_version?: number;
  layout_version?: number;
  source_template_id?: string | null;
  aspect_ratio: number;
  dimensions?: VenueDimensions | null;
  grid_size?: number;
  snap_to_grid?: boolean;
  layers?: VenueLayer[] | null;
  sections?: VenueSection[] | null;
  promo_pricing_rules?: VenuePromoPricingRule[] | null;
  updated_at: string;
  items: ApiVenueLayoutItemWire[];
}

function mapWireKindToMobile(raw: string, bookable: boolean): VenueItemKind {
  if (raw === "seat_row") return "seating_row";
  if (raw === "custom_object") return bookable ? "custom_bookable" : "custom_fixture";
  return raw as VenueItemKind;
}

function mapWireShapeToMobile(raw?: string | null): VenueItem["shape"] | undefined {
  if (!raw) return undefined;
  if (raw === "round") return "circle";
  if (raw === "circle" || raw === "square" || raw === "rectangle" || raw === "pill" || raw === "arc" || raw === "polygon") {
    return raw;
  }
  return undefined;
}

function mapWireItemToVenueItem(it: ApiVenueLayoutItemWire, fallbackIdx: number): VenueItem {
  const meta = it.meta && typeof it.meta === "object" ? it.meta : undefined;
  const bookable = Boolean(it.bookable);
  return {
    id: it.id || it.client_key || `item_${fallbackIdx}`,
    code: it.code ?? it.label,
    kind: mapWireKindToMobile(it.kind, bookable),
    label: it.label,
    shape:
      mapWireShapeToMobile(it.shape) ??
      mapWireShapeToMobile(typeof meta?.shape === "string" ? meta.shape : undefined),
    x: it.x,
    y: it.y,
    width: it.width,
    height: it.height,
    rotation: it.rotation ?? 0,
    elevation: (it.elevation === 3 ? 3 : it.elevation === 2 ? 2 : it.elevation === 1 ? 1 : 0) as
      | 0
      | 1
      | 2
      | 3,
    bookable,
    bookMode: normalizeBookMode(it.book_mode),
    seats: it.seats ?? 0,
    minOccupancy: it.min_occupancy ?? undefined,
    soldSeats: it.sold_seats ?? 0,
    heldSeats: it.held_seats ?? 0,
    pendingPaymentSeats: it.pending_payment_seats ?? 0,
    blockedSeats: it.blocked_seats ?? 0,
    cancelledSeats: it.cancelled_seats ?? 0,
    refundedSeats: it.refunded_seats ?? 0,
    price: Number(it.price_minor || 0),
    currency: it.currency || "RWF",
    ticketCategoryId: it.ticket_category_id ?? undefined,
    ticketCategoryName:
      it.ticket_category_name ??
      (typeof meta?.ticket_category_name === "string" ? meta.ticket_category_name : undefined),
    sectionId:
      it.section_id ??
      (typeof meta?.section_id === "string" ? meta.section_id : undefined),
    sectionName: it.section_name ?? undefined,
    layerId:
      it.layer_id ??
      (typeof meta?.layer_id === "string" ? meta.layer_id : undefined),
    zIndex: it.z_index ?? fallbackIdx,
    groupId: it.group_id ?? undefined,
    locked: Boolean(it.locked),
    visible: it.visible ?? (typeof meta?.visible === "boolean" ? meta.visible : true),
    color:
      it.color ??
      (typeof meta?.color === "string" ? meta.color : undefined),
    availabilityStatus: it.availability_status ?? undefined,
    curveAngle:
      it.curve_angle ??
      (typeof meta?.curve_angle === "number" ? meta.curve_angle : undefined),
    rowLabel:
      it.row_label ??
      (typeof meta?.row_label === "string" ? meta.row_label : undefined),
    perk: it.perk ?? undefined,
    description: it.description ?? undefined,
  };
}

const VALID_WIRE_SHAPES = new Set(["round", "square", "rectangle", "polygon", "custom", "circle", "pill", "arc"]);

function toWireTemplateId(templateId?: string | null): string {
  switch (templateId) {
    case "club_vip":
    case "concert_stage":
    case "gala_banquet":
    case "conference":
    case "restaurant":
    case "lounge":
    case "hotel_ballroom":
    case "wedding_hall":
    case "festival":
    case "arena":
    case "stadium":
    case "blank":
      return templateId;
    case "festival_grounds":
      return "festival";
    case "arena_stadium":
      return "arena";
    default:
      return "blank";
  }
}

function toWireTemplateCategory(category?: VenueCategory | null): string {
  switch (category) {
    case "restaurant":
    case "hotel":
    case "conference":
    case "festival":
      return category;
    case "club_lounge":
      return "lounge";
    case "wedding_hall":
      return "wedding";
    case "concert_hall":
      return "concert";
    case "arena_stadium":
      return "arena";
    default:
      return "general";
  }
}

function clampNum(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function mapVenueItemToWire(item: VenueItem, includeId: boolean): ApiVenueLayoutItemWire {
  const safeLabel = (item.label || item.code || "Item").trim().slice(0, 80) || "Item";
  const safeCode = (item.code ?? safeLabel).trim().slice(0, 40) || null;
  const safeShape = item.shape && VALID_WIRE_SHAPES.has(item.shape) ? item.shape : undefined;
  const safeMinOccupancy =
    typeof item.minOccupancy === "number" && Number.isFinite(item.minOccupancy) && item.minOccupancy >= 1
      ? Math.min(25000, Math.round(item.minOccupancy))
      : undefined;
  const safeCurrency = (item.currency || "RWF").trim().toUpperCase().slice(0, 3).padEnd(3, "F");
  const safeTierId =
    item.ticketCategoryId && UUID_PATTERN.test(item.ticketCategoryId)
      ? item.ticketCategoryId
      : null;
  const safeElevation = clampNum(Math.round(item.elevation ?? 0), 0, 3, 0);
  const safeZIndex = clampNum(Math.round(item.zIndex ?? 0), -100, 1000, 0);
  const meta: Record<string, unknown> = {
    ...(item.ticketCategoryName ? { ticket_category_name: item.ticketCategoryName } : {}),
    ...(item.sectionId ? { section_id: item.sectionId } : {}),
    ...(item.layerId ? { layer_id: item.layerId } : {}),
    ...(item.color ? { color: item.color } : {}),
    ...(item.curveAngle !== undefined ? { curve_angle: item.curveAngle } : {}),
    ...(item.rowLabel ? { row_label: item.rowLabel } : {}),
    ...(item.shape ? { shape: item.shape } : {}),
    visible: item.visible ?? true,
  };

  return {
    ...(includeId && item.id ? { id: item.id.slice(0, 80) } : {}),
    client_key: item.id ? item.id.slice(0, 80) : null,
    code: safeCode,
    kind: item.kind,
    label: safeLabel,
    ...(safeShape ? { shape: safeShape } : {}),
    x: clampNum(item.x, 0, 100, 50),
    y: clampNum(item.y, 0, 100, 50),
    width: clampNum(item.width, 0.5, 100, 8),
    height: clampNum(item.height, 0.5, 100, 8),
    rotation: clampNum(item.rotation ?? 0, -360, 360, 0),
    elevation: safeElevation,
    bookable: Boolean(item.bookable),
    book_mode: item.bookMode || "table",
    seats: clampNum(Math.round(item.seats || 0), 0, 25000, 0),
    ...(safeMinOccupancy !== undefined ? { min_occupancy: safeMinOccupancy } : {}),
    price_minor: String(Math.max(0, Math.round(item.price || 0))),
    currency: safeCurrency,
    ticket_category_id: safeTierId,
    section_name: item.sectionName ? item.sectionName.trim().slice(0, 80) : null,
    z_index: safeZIndex,
    group_id: item.groupId ? item.groupId.trim().slice(0, 80) : null,
    locked: Boolean(item.locked),
    perk: item.perk ? item.perk.trim().slice(0, 200) : null,
    description: item.description ? item.description.trim().slice(0, 500) : null,
    meta,
  };
}

function mapApiVenueLayout(wire: ApiVenueLayoutWire): VenueLayout {
  return normalizeVenueLayout({
    id: wire.id,
    eventId: wire.event_id,
    name: wire.name,
    templateId: (wire.template_id || "blank") as VenueTemplateId,
    venueCategory: wire.venue_category ?? undefined,
    schemaVersion: wire.schema_version ?? 2,
    layoutVersion: wire.layout_version ?? 1,
    sourceTemplateId: wire.source_template_id ?? undefined,
    aspectRatio: wire.aspect_ratio || 1.05,
    dimensions: wire.dimensions ?? undefined,
    gridSize: wire.grid_size ?? 2,
    snapToGrid: wire.snap_to_grid ?? true,
    layers: wire.layers ?? undefined,
    sections: wire.sections ?? undefined,
    promoPricingRules: wire.promo_pricing_rules ?? undefined,
    updatedAt: wire.updated_at || new Date().toISOString(),
    items: (wire.items ?? []).map((it, idx) => mapWireItemToVenueItem(it, idx)),
  });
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
        if (eventId in all) {
          delete all[eventId];
          try {
            await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
          } catch {}
        }
        return null;
      }
    } catch {}
  }
  const all = await readEventLayouts();
  return all[eventId] ? normalizeVenueLayout(all[eventId]) : null;
}

export async function saveEventVenueLayout(layout: VenueLayout): Promise<VenueLayout> {
  let next: VenueLayout = normalizeVenueLayout({
    ...layout,
    layoutVersion: (layout.layoutVersion ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  });

  const token = await getToken().catch(() => null);
  const isServerEvent = Boolean(
    token && layout.eventId !== "draft" && UUID_PATTERN.test(layout.eventId),
  );
  if (isServerEvent) {
    try {
      const res = await api.put<{ venue_layout?: ApiVenueLayoutWire }>(
        `/api/v1/events/${encodeURIComponent(layout.eventId)}/venue-layout`,
        {
          name: (next.name || "Venue Floor Plan").trim().slice(0, 120) || "Venue Floor Plan",
          template_id: toWireTemplateId(next.templateId),
          aspect_ratio: clampNum(next.aspectRatio || 1.05, 0.4, 3.0, 1.05),
          ...(next.dimensions ? { dimensions: next.dimensions } : {}),
          layers: next.layers ?? [],
          sections: next.sections ?? [],
          promo_pricing_rules: next.promoPricingRules ?? [],
          items: next.items.map((item) => mapVenueItemToWire(item, true)),
        },
      );
      if (res?.venue_layout) {
        next = mapApiVenueLayout(res.venue_layout);
      }
    } catch (err) {
      if (__DEV__) {
        console.warn("[venueLayoutService] saveEventVenueLayout failed:", err);
      }
      throw err;
    }
  }

  const all = await readEventLayouts();
  all[layout.eventId] = next;
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
  return next;
}

export async function removeEventVenueLayout(eventId: string): Promise<void> {
  const token = await getToken().catch(() => null);
  if (token && eventId && eventId !== "draft") {
    try {
      await api.delete(`/api/v1/events/${encodeURIComponent(eventId)}/venue-layout`);
    } catch {}
  }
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
      await AsyncStorage.setItem(DRAFT_LAYOUT_KEY, JSON.stringify(normalizeVenueLayout(layout)));
    }
  } catch {}
}

export async function readDraftVenueLayout(): Promise<VenueLayout | null> {
  try {
    const raw = await AsyncStorage.getItem(DRAFT_LAYOUT_KEY);
    return raw ? normalizeVenueLayout(JSON.parse(raw) as VenueLayout) : null;
  } catch {
    return null;
  }
}

interface ApiTableHoldWire {
  id: string;
  event_id: string;
  tier_id: string | null;
  table_id: string | null;
  seat_ids?: string[] | null;
  quantity: number;
  expires_at: string;
  status?: TableHold["status"];
}

interface ApiSavedTemplateWire {
  id: string;
  owner_id: string;
  name: string;
  description?: string | null;
  venue_category?: VenueCategory | null;
  tags?: string[] | null;
  is_reusable_template?: boolean;
  template_id: string;
  schema_version?: number;
  layout_version?: number;
  aspect_ratio: number;
  dimensions?: VenueDimensions | null;
  layers?: VenueLayer[] | null;
  sections?: VenueSection[] | null;
  created_at?: string;
  updated_at: string;
  items: ApiVenueLayoutItemWire[];
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Acquires an atomic server hold for a table, individual seats, or ticket tier. */
export async function createTableHold(
  eventId: string,
  params: { tableId?: string; tierId?: string; seatIds?: string[]; quantity: number },
): Promise<TableHold | null> {
  if (!eventId || !UUID_PATTERN.test(eventId)) return null;
  const token = await getToken().catch(() => null);
  if (!token) return null;
  const res = await api.post<{ hold?: ApiTableHoldWire }>(
    `/api/v1/events/${encodeURIComponent(eventId)}/table-holds`,
    {
      ...(params.tableId ? { table_id: params.tableId } : {}),
      ...(params.tierId ? { tier_id: params.tierId } : {}),
      ...(params.seatIds?.length ? { seat_ids: params.seatIds } : {}),
      quantity: Math.max(1, params.quantity),
    },
  );
  if (!res?.hold) return null;
  return {
    id: res.hold.id,
    eventId: res.hold.event_id,
    tierId: res.hold.tier_id,
    tableId: res.hold.table_id,
    seatIds: res.hold.seat_ids ?? undefined,
    quantity: res.hold.quantity,
    expiresAt: res.hold.expires_at,
    status: res.hold.status ?? "active",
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

// ---------------------------------------------------------------------------
// My Venue Designs — Reusable Templates CRUD (Strictly separated from events)
// ---------------------------------------------------------------------------

async function readLocalSavedTemplates(): Promise<SavedVenueTemplate[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_TEMPLATES_KEY);
    return raw ? (JSON.parse(raw) as SavedVenueTemplate[]) : [];
  } catch {
    return [];
  }
}

async function writeLocalSavedTemplates(list: SavedVenueTemplate[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SAVED_TEMPLATES_KEY, JSON.stringify(list));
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
          description: tpl.description ?? undefined,
          venueCategory: tpl.venue_category ?? "custom",
          tags: tpl.tags ?? [],
          isReusableTemplate: tpl.is_reusable_template ?? true,
          templateId: (tpl.template_id || "blank") as VenueTemplateId,
          schemaVersion: tpl.schema_version ?? 2,
          layoutVersion: tpl.layout_version ?? 1,
          aspectRatio: tpl.aspect_ratio || 1.05,
          dimensions: tpl.dimensions ?? { ...DEFAULT_VENUE_DIMENSIONS },
          layers: tpl.layers ?? DEFAULT_VENUE_LAYERS.map((l) => ({ ...l })),
          sections: tpl.sections ?? [],
          createdAt: tpl.created_at,
          updatedAt: tpl.updated_at || new Date().toISOString(),
          items: (tpl.items ?? []).map((it, idx) => ({
            ...mapWireItemToVenueItem(it, idx),
            soldSeats: 0,
            heldSeats: 0,
            pendingPaymentSeats: 0,
          })),
        }));
        await writeLocalSavedTemplates(mapped);
        return mapped;
      }
    } catch {}
  }
  const list = await readLocalSavedTemplates();
  return list.filter((t) => t.ownerId === ownerId);
}

export async function saveReusableVenueTemplate(
  ownerId: string,
  name: string,
  layout: VenueLayout,
  options?: {
    existingId?: string;
    description?: string;
    venueCategory?: VenueCategory;
    tags?: string[];
    isReusableTemplate?: boolean;
  },
): Promise<SavedVenueTemplate> {
  const normalized = normalizeVenueLayout(layout);
  const cleanItems = stripEventBindingsForTemplate(normalized);
  const now = new Date().toISOString();

  let template: SavedVenueTemplate = {
    id: options?.existingId ?? `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    ownerId,
    name: name.trim() || normalized.name || "My Venue Design",
    description: options?.description,
    venueCategory: options?.venueCategory ?? normalized.venueCategory ?? "custom",
    tags: options?.tags ?? [],
    isReusableTemplate: options?.isReusableTemplate ?? true,
    templateId: normalized.templateId,
    schemaVersion: 2,
    layoutVersion: (normalized.layoutVersion ?? 1),
    aspectRatio: normalized.aspectRatio,
    dimensions: normalized.dimensions,
    layers: normalized.layers,
    sections: normalized.sections,
    items: cleanItems,
    createdAt: now,
    updatedAt: now,
  };

  const token = await getToken().catch(() => null);
  if (token) {
    try {
      const res = await api.post<{ template?: ApiSavedTemplateWire }>("/api/v1/venues/templates", {
        name: template.name.trim().slice(0, 120) || "My Venue Design",
        category: toWireTemplateCategory(template.venueCategory),
        description: template.description ? template.description.trim().slice(0, 400) : null,
        template_id: toWireTemplateId(template.templateId),
        aspect_ratio: clampNum(template.aspectRatio || 1.05, 0.4, 3.0, 1.05),
        ...(template.dimensions ? { dimensions: template.dimensions } : {}),
        layers: template.layers ?? [],
        sections: template.sections ?? [],
        items: template.items.map((item) => mapVenueItemToWire(item, false)),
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

  const list = await readLocalSavedTemplates();
  const next = [template, ...list.filter((t) => t.id !== template.id)];
  await writeLocalSavedTemplates(next);
  return template;
}

export async function renameSavedVenueTemplate(
  ownerId: string,
  templateId: string,
  newName: string,
): Promise<SavedVenueTemplate | null> {
  const trimmed = newName.trim();
  if (!trimmed) return null;

  const list = await readLocalSavedTemplates();
  const target = list.find((t) => t.id === templateId && t.ownerId === ownerId);
  if (!target) return null;

  const updated: SavedVenueTemplate = {
    ...target,
    name: trimmed,
    updatedAt: new Date().toISOString(),
  };

  const token = await getToken().catch(() => null);
  if (token) {
    try {
      await api.patch(`/api/v1/venues/templates/${encodeURIComponent(templateId)}`, {
        name: trimmed,
      });
    } catch {}
  }

  await writeLocalSavedTemplates(list.map((t) => (t.id === templateId ? updated : t)));
  return updated;
}

export async function updateSavedVenueTemplateMeta(
  ownerId: string,
  templateId: string,
  patch: Partial<Pick<SavedVenueTemplate, "name" | "description" | "venueCategory" | "tags" | "isReusableTemplate">>,
): Promise<SavedVenueTemplate | null> {
  const list = await readLocalSavedTemplates();
  const target = list.find((t) => t.id === templateId && t.ownerId === ownerId);
  if (!target) return null;

  const updated: SavedVenueTemplate = {
    ...target,
    ...patch,
    name: patch.name?.trim() || target.name,
    updatedAt: new Date().toISOString(),
  };

  const token = await getToken().catch(() => null);
  if (token) {
    try {
      await api.patch(`/api/v1/venues/templates/${encodeURIComponent(templateId)}`, {
        name: updated.name,
        description: updated.description ?? null,
        venue_category: updated.venueCategory ?? "custom",
        tags: updated.tags ?? [],
        is_reusable_template: updated.isReusableTemplate ?? true,
      });
    } catch {}
  }

  await writeLocalSavedTemplates(list.map((t) => (t.id === templateId ? updated : t)));
  return updated;
}

export async function duplicateSavedVenueTemplate(
  ownerId: string,
  templateId: string,
  customName?: string,
): Promise<SavedVenueTemplate | null> {
  const list = await readLocalSavedTemplates();
  const source = list.find((t) => t.id === templateId && t.ownerId === ownerId);
  if (!source) return null;

  const copyLayout = instantiateEventLayoutFromTemplate(source, "draft");
  const copyName = customName?.trim() || `${source.name} (Copy)`;
  return saveReusableVenueTemplate(ownerId, copyName, copyLayout, {
    description: source.description,
    venueCategory: source.venueCategory,
    tags: [...(source.tags ?? [])],
    isReusableTemplate: source.isReusableTemplate ?? true,
  });
}

export async function deleteSavedVenueTemplate(
  ownerId: string,
  templateId: string,
): Promise<void> {
  const token = await getToken().catch(() => null);
  if (token) {
    try {
      await api.delete(`/api/v1/venues/templates/${encodeURIComponent(templateId)}`);
    } catch {}
  }
  const list = await readLocalSavedTemplates();
  await writeLocalSavedTemplates(
    list.filter((t) => !(t.id === templateId && t.ownerId === ownerId)),
  );
}

/**
 * Instantiates an independent, editable Event VenueLayout from a saved template.
 * Deep-clones all items/seats/layers/sections so editing the copy never mutates the original template.
 */
export function instantiateEventLayoutFromTemplate(
  template: SavedVenueTemplate,
  eventId = "draft",
): VenueLayout {
  const clonedItems: VenueItem[] = template.items.map((item) => ({
    ...item,
    soldSeats: 0,
    heldSeats: 0,
    pendingPaymentSeats: 0,
    blockedSeats: 0,
    cancelledSeats: 0,
    refundedSeats: 0,
    availabilityStatus: item.bookable ? "available" : undefined,
    seatMap: item.seatMap?.map((s) => ({
      ...s,
      status: "available",
      bookingRef: undefined,
      holdExpiresAt: undefined,
    })),
  }));

  return normalizeVenueLayout({
    eventId,
    name: template.name,
    templateId: template.templateId,
    venueCategory: template.venueCategory,
    sourceTemplateId: template.id,
    aspectRatio: template.aspectRatio,
    dimensions: template.dimensions ? { ...template.dimensions } : undefined,
    layers: template.layers?.map((l) => ({ ...l })),
    sections: template.sections?.map((s) => ({ ...s })),
    promoPricingRules: [],
    items: clonedItems,
    updatedAt: new Date().toISOString(),
  });
}

// ---------------------------------------------------------------------------
// Local optimistic inventory & status helpers
// ---------------------------------------------------------------------------

/**
 * Strips any organiser-only booking references or customer PII before rendering
 * a venue layout on customer-facing maps or list views.
 */
export function sanitizeVenueLayoutForCustomer(layout: VenueLayout): VenueLayout {
  return {
    ...layout,
    items: layout.items.map((item) => ({
      ...item,
      seatMap: item.seatMap?.map((seat) => ({
        ...seat,
        bookingRef: undefined,
      })),
    })),
  };
}

/** Updates local cached table availability after confirmed paid booking (server owns authoritative counts). */
export async function markVenueTableBooked(
  eventId: string,
  itemId: string,
  seatsBooked: number,
): Promise<VenueLayout | null> {
  const all = await readEventLayouts();
  const layout = all[eventId];
  if (!layout) return null;
  const updated: VenueLayout = normalizeVenueLayout({
    ...layout,
    updatedAt: new Date().toISOString(),
    items: layout.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextSold =
        item.bookMode === "table"
          ? item.seats
          : Math.min(item.seats, item.soldSeats + Math.max(1, seatsBooked));
      const nextHeld = Math.max(0, (item.heldSeats ?? 0) - Math.max(1, seatsBooked));
      const nextPending = Math.max(0, (item.pendingPaymentSeats ?? 0) - Math.max(1, seatsBooked));
      return {
        ...item,
        soldSeats: nextSold,
        heldSeats: nextHeld,
        pendingPaymentSeats: nextPending,
        availabilityStatus: nextSold >= item.seats ? "sold_paid" : item.availabilityStatus,
      };
    }),
  });
  all[eventId] = updated;
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
  return updated;
}

/** Updates local cached table availability after cancellation or refund (server releases authoritative counts). */
export async function releaseVenueTableBooking(
  eventId: string,
  itemId: string,
  seatsReleased: number,
  reason: "cancelled" | "refunded" = "cancelled",
): Promise<VenueLayout | null> {
  const all = await readEventLayouts();
  const layout = all[eventId];
  if (!layout) return null;
  const count = Math.max(1, seatsReleased);
  const updated: VenueLayout = normalizeVenueLayout({
    ...layout,
    updatedAt: new Date().toISOString(),
    items: layout.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextSold =
        item.bookMode === "table" ? 0 : Math.max(0, item.soldSeats - count);
      return {
        ...item,
        soldSeats: nextSold,
        cancelledSeats:
          reason === "cancelled" ? (item.cancelledSeats ?? 0) + count : item.cancelledSeats ?? 0,
        refundedSeats:
          reason === "refunded" ? (item.refundedSeats ?? 0) + count : item.refundedSeats ?? 0,
        availabilityStatus: nextSold === 0 ? "available" : item.availabilityStatus,
      };
    }),
  });
  all[eventId] = updated;
  try {
    await AsyncStorage.setItem(EVENT_LAYOUTS_KEY, JSON.stringify(all));
  } catch {}
  return updated;
}
