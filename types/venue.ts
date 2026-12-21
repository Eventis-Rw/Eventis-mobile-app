/**
 * Unified 2D & 3D Venue Designer, Seating Planner & Integrated Ticketing Types (Schema v2).
 *
 * Designed for 100% backward compatibility with v1 VenueLayout payloads while supporting:
 * - Small venues, restaurants, lounges, hotels, wedding halls, conference rooms,
 *   concerts, festivals, arenas & stadiums.
 * - Physical layouts strictly decoupled from event pricing, promo windows, bookings & payments.
 * - 8-state real-time availability with non-color-only visual cues.
 */

export type VenueSeatingType = "standard" | "reserved" | "mixed";

export type VenueCategory =
  | "club_lounge"
  | "restaurant"
  | "hotel"
  | "wedding_hall"
  | "conference"
  | "concert_hall"
  | "festival"
  | "arena_stadium"
  | "exhibition"
  | "custom";

export type VenueTemplateId =
  | "club_vip"
  | "concert_stage"
  | "gala_banquet"
  | "conference"
  | "restaurant"
  | "wedding_hall"
  | "festival_grounds"
  | "arena_stadium"
  | "blank";

export type VenueItemKind =
  // Bookable objects
  | "round_table"
  | "square_table"
  | "rect_table"
  | "chair"
  | "seating_row"
  | "vip_booth"
  | "vvip_section"
  | "standing_zone"
  | "conference_table"
  | "exhibition_booth"
  | "custom_bookable"
  // Architectural, staging & production objects
  | "stage"
  | "platform"
  | "dance_floor"
  | "dj_booth"
  | "entrance"
  | "emergency_exit"
  | "toilet"
  | "bar"
  | "kitchen"
  | "registration"
  | "sound_booth"
  | "lighting_rig"
  | "camera_position"
  | "wall"
  | "custom_fixture";

export type VenueObjectShape = "circle" | "square" | "rectangle" | "pill" | "arc" | "polygon";

/**
 * `"table"` = whole-table booking as one unit;
 * `"seat"` = individual-seat booking;
 * `"variable"` = variable-occupancy booking (between `minOccupancy` and `seats`).
 */
export type TableBookMode = "table" | "seat" | "variable";

export type TicketCategoryPreset =
  | "early_bird"
  | "regular"
  | "vip"
  | "vvip"
  | "student"
  | "corporate"
  | "group"
  | "custom";

export type SeatAvailabilityStatus =
  | "available"
  | "selected"
  | "temporarily_reserved"
  | "payment_pending"
  | "sold_paid"
  | "cancelled"
  | "refunded"
  | "blocked";

export interface SeatStatusVisualSpec {
  status: SeatAvailabilityStatus;
  label: string;
  shortLabel: string;
  color: string;
  stroke: string;
  textColor: string;
  /** Non-color-only visual indicator symbol / icon key */
  symbol: string;
  icon:
    | "checkmark-circle-outline"
    | "radio-button-on"
    | "time-outline"
    | "hourglass-outline"
    | "lock-closed"
    | "close-circle-outline"
    | "return-up-back-outline"
    | "ban-outline";
  pattern: "solid" | "ring" | "dashed" | "striped" | "filled" | "cross" | "slash" | "blocked";
}

export const SEAT_STATUS_SPECS: Record<SeatAvailabilityStatus, SeatStatusVisualSpec> = {
  available: {
    status: "available",
    label: "Available",
    shortLabel: "Open",
    color: "rgba(34, 197, 94, 0.22)",
    stroke: "#22C55E",
    textColor: "#DCFCE7",
    symbol: "○",
    icon: "checkmark-circle-outline",
    pattern: "solid",
  },
  selected: {
    status: "selected",
    label: "Selected",
    shortLabel: "Picked",
    color: "rgba(245, 184, 46, 0.34)",
    stroke: "#F5B82E",
    textColor: "#FEF3C7",
    symbol: "★",
    icon: "radio-button-on",
    pattern: "ring",
  },
  temporarily_reserved: {
    status: "temporarily_reserved",
    label: "Temporarily Reserved",
    shortLabel: "Held",
    color: "rgba(56, 189, 248, 0.22)",
    stroke: "#38BDF8",
    textColor: "#E0F2FE",
    symbol: "◷",
    icon: "time-outline",
    pattern: "dashed",
  },
  payment_pending: {
    status: "payment_pending",
    label: "Payment Pending",
    shortLabel: "Pending",
    color: "rgba(251, 146, 60, 0.24)",
    stroke: "#FB923C",
    textColor: "#FFEDD5",
    symbol: "◔",
    icon: "hourglass-outline",
    pattern: "striped",
  },
  sold_paid: {
    status: "sold_paid",
    label: "Sold & Paid",
    shortLabel: "Sold",
    color: "rgba(148, 163, 184, 0.22)",
    stroke: "#64748B",
    textColor: "#CBD5E1",
    symbol: "●",
    icon: "lock-closed",
    pattern: "filled",
  },
  cancelled: {
    status: "cancelled",
    label: "Cancelled",
    shortLabel: "Cancelled",
    color: "rgba(248, 113, 113, 0.16)",
    stroke: "#F87171",
    textColor: "#FEE2E2",
    symbol: "✕",
    icon: "close-circle-outline",
    pattern: "cross",
  },
  refunded: {
    status: "refunded",
    label: "Refunded",
    shortLabel: "Refunded",
    color: "rgba(192, 132, 252, 0.18)",
    stroke: "#C084FC",
    textColor: "#F3E8FF",
    symbol: "↺",
    icon: "return-up-back-outline",
    pattern: "slash",
  },
  blocked: {
    status: "blocked",
    label: "Blocked",
    shortLabel: "Blocked",
    color: "rgba(71, 85, 105, 0.35)",
    stroke: "#475569",
    textColor: "#94A3B8",
    symbol: "⊘",
    icon: "ban-outline",
    pattern: "blocked",
  },
};

export interface VenueDimensions {
  widthMeters: number;
  heightMeters: number;
  unit: "m" | "ft";
}

export interface VenueLayer {
  id: string;
  name: string;
  order: number;
  visible: boolean;
  locked: boolean;
}

export interface VenueSection {
  id: string;
  name: string;
  code: string;
  color: string;
  ticketCategoryId?: string;
  description?: string;
}

export interface VenueSeat {
  id: string;
  /** Display label such as "S1", "A-12". */
  label: string;
  rowLabel?: string;
  seatNumber: number;
  /** Offset relative to parent item center in normalized 0..100 room coordinates. */
  offsetX: number;
  offsetY: number;
  status: SeatAvailabilityStatus;
  ticketCategoryId?: string;
  priceOverride?: number;
  /** Booking reference (only populated for authorized organisers, never customer views). */
  bookingRef?: string;
  holdExpiresAt?: string;
}

/**
 * Promotional pricing overlay (e.g., Early Bird) assigned to selected physical
 * sections, tables, or individual seats without duplicating the physical layout.
 */
export interface VenuePromoPricingRule {
  id: string;
  name: string;
  ticketCategoryId?: string;
  categoryPreset?: TicketCategoryPreset;
  price: number;
  currency: string;
  startsAt?: string;
  endsAt?: string;
  maxQuantity?: number;
  soldQuantity?: number;
  targetSectionIds?: string[];
  targetItemIds?: string[];
  targetSeatIds?: string[];
  active: boolean;
}

export interface VenueItem {
  id: string;
  /** Optional human-readable identification number/code (e.g. "T-01", "VVIP-2", "ROW-A"). */
  code?: string;
  kind: VenueItemKind;
  label: string;
  shape?: VenueObjectShape;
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
  /** Only true for bookable objects (tables, chairs, rows, VIP/VVIP, standing zones, booths). */
  bookable: boolean;
  /** Maximum seat / guest capacity for this table, row, chair, or zone. */
  seats: number;
  /** Minimum seats required when `bookMode === "variable"`. */
  minOccupancy?: number;
  /** Live confirmed paid seat count (for whole-table mode, equals `seats` once sold). */
  soldSeats: number;
  /** Seats currently in a temporary reservation hold (kept distinct from soldSeats in v2). */
  heldSeats?: number;
  /** Seats awaiting payment webhook confirmation. */
  pendingPaymentSeats?: number;
  /** Seats explicitly blocked by the organiser. */
  blockedSeats?: number;
  /** Historical cancelled seat count for organiser analytics. */
  cancelledSeats?: number;
  /** Historical refunded seat count for organiser analytics. */
  refundedSeats?: number;
  /** Price in `currency` (per whole table if `bookMode === "table"`, else per seat). */
  price: number;
  currency: string;
  /** `"table"` = whole table, `"seat"` = individual seat, `"variable"` = variable occupancy. */
  bookMode: TableBookMode;
  /** Linked Eventis TicketTier / Category ID. */
  ticketCategoryId?: string;
  ticketCategoryName?: string;
  ticketCategoryPreset?: TicketCategoryPreset;
  /** Optional section grouping (e.g. "Main Floor", "Balcony", "VVIP Wing"). */
  sectionId?: string;
  sectionName?: string;
  /** Visual & editor organization */
  layerId?: string;
  zIndex?: number;
  groupId?: string;
  locked?: boolean;
  visible?: boolean;
  color?: string;
  /** High-level item availability status (used for whole-table, blocked, or aggregate display). */
  availabilityStatus?: SeatAvailabilityStatus;
  /** Generated or customized individual seat coordinates & statuses for this object. */
  seatMap?: VenueSeat[];
  /** Optional curve angle in degrees for curved seating rows (arenas/theaters). */
  curveAngle?: number;
  /** Row label for seating rows (e.g., "A", "B", "R1"). */
  rowLabel?: string;
  /** Short perk/description shown in inspector and buyer tooltip. */
  perk?: string;
  description?: string;
  /** Visual elevation tier in 3D view (`0` floor, `1` raised VIP, `2` stage/balcony, `3` upper tier). */
  elevation?: 0 | 1 | 2 | 3;
}

export interface VenueLayout {
  id?: string;
  eventId: string;
  name: string;
  templateId: VenueTemplateId;
  venueCategory?: VenueCategory;
  /** Schema version (2 for upgraded 2D/3D Venue Designer). */
  schemaVersion?: number;
  /** Monotonically increasing revision number for versioned layouts & conflict checks. */
  layoutVersion?: number;
  /** Source reusable template ID if imported from My Venue Designs. */
  sourceTemplateId?: string;
  /** Room aspect ratio width / height (default 1.05). */
  aspectRatio: number;
  /** Real-world room dimensions for measurement tools & 3D scale. */
  dimensions?: VenueDimensions;
  /** Grid step in normalized 0..100 coordinates (default 2). */
  gridSize?: number;
  snapToGrid?: boolean;
  layers?: VenueLayer[];
  sections?: VenueSection[];
  /** Promotional pricing overlays (e.g. Early Bird) applied without duplicating the layout. */
  promoPricingRules?: VenuePromoPricingRule[];
  items: VenueItem[];
  updatedAt: string;
}

export interface SavedVenueTemplate {
  id: string;
  ownerId: string;
  name: string;
  description?: string;
  venueCategory?: VenueCategory;
  tags?: string[];
  isReusableTemplate?: boolean;
  templateId: VenueTemplateId;
  schemaVersion?: number;
  layoutVersion?: number;
  aspectRatio: number;
  dimensions?: VenueDimensions;
  layers?: VenueLayer[];
  sections?: VenueSection[];
  items: VenueItem[];
  createdAt?: string;
  updatedAt: string;
}

export interface TableHold {
  id: string;
  eventId: string;
  tierId?: string | null;
  tableId?: string | null;
  seatIds?: string[];
  quantity: number;
  expiresAt: string;
  status?: "active" | "converted" | "expired" | "released";
}

export interface VenueCapacitySummary {
  totalBookable: number;
  availableTables: number;
  totalSeats: number;
  availableSeats: number;
  heldSeats: number;
  pendingPaymentSeats: number;
  soldSeats: number;
  blockedSeats: number;
  cancelledSeats: number;
  refundedSeats: number;
  lowestPrice: number | null;
  highestPrice: number | null;
  estimatedMaxRevenue: number;
  bySection: Record<
    string,
    {
      sectionName: string;
      totalSeats: number;
      availableSeats: number;
      soldSeats: number;
      revenuePotential: number;
    }
  >;
  byCategory: Record<
    string,
    {
      categoryName: string;
      totalSeats: number;
      availableSeats: number;
      soldSeats: number;
      revenuePotential: number;
    }
  >;
}

export interface VenueOverlapPair {
  aId: string;
  bId: string;
  aLabel: string;
  bLabel: string;
}
