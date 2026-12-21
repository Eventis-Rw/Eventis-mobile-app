import type {
  SeatAvailabilityStatus,
  TicketCategoryPreset,
  VenueDimensions,
  VenueItem,
  VenueItemKind,
  VenueLayer,
  VenueLayout,
  VenueObjectShape,
  VenueOverlapPair,
  VenueSeat,
} from "@/types/venue";

const BOOKABLE_KINDS = new Set<VenueItemKind>([
  "round_table",
  "square_table",
  "rect_table",
  "chair",
  "seating_row",
  "vip_booth",
  "vvip_section",
  "standing_zone",
  "conference_table",
  "exhibition_booth",
  "custom_bookable",
]);

/** Zones that intentionally sit underneath or surround other objects and should not flag overlaps. */
const PASS_THROUGH_OVERLAP_KINDS = new Set<VenueItemKind>([
  "dance_floor",
  "standing_zone",
  "vvip_section",
  "lighting_rig",
]);

export const DEFAULT_VENUE_LAYERS: VenueLayer[] = [
  { id: "layer_structure", name: "Architecture & Zones", order: 0, visible: true, locked: false },
  { id: "layer_seating", name: "Tables & Seating", order: 1, visible: true, locked: false },
  { id: "layer_production", name: "Stage & Production", order: 2, visible: true, locked: false },
];

export const DEFAULT_VENUE_DIMENSIONS: VenueDimensions = {
  widthMeters: 24,
  heightMeters: 20,
  unit: "m",
};

export const TICKET_CATEGORY_PRESETS: ReadonlyArray<{
  preset: TicketCategoryPreset;
  name: string;
  defaultPrice: number;
  color: string;
  description: string;
}> = [
  {
    preset: "early_bird",
    name: "Early Bird",
    defaultPrice: 5000,
    color: "#38BDF8",
    description: "Limited-time discounted promotional pricing",
  },
  {
    preset: "regular",
    name: "Regular",
    defaultPrice: 10000,
    color: "#22C55E",
    description: "Standard event admission & QR pass",
  },
  {
    preset: "vip",
    name: "VIP",
    defaultPrice: 25000,
    color: "#F5B82E",
    description: "Priority entry, prime sightline & VIP lounge access",
  },
  {
    preset: "vvip",
    name: "VVIP",
    defaultPrice: 100000,
    color: "#C084FC",
    description: "Front-row premium tables, hospitality & dedicated host",
  },
  {
    preset: "student",
    name: "Student",
    defaultPrice: 4000,
    color: "#2DD4BF",
    description: "Discounted pass with valid student ID at check-in",
  },
  {
    preset: "corporate",
    name: "Corporate",
    defaultPrice: 150000,
    color: "#60A5FA",
    description: "Reserved corporate seating & branded hospitality",
  },
  {
    preset: "group",
    name: "Group",
    defaultPrice: 40000,
    color: "#FB923C",
    description: "Bundled group seating with savings per attendee",
  },
];

export function isBookableVenueKind(kind: VenueItemKind): boolean {
  return BOOKABLE_KINDS.has(kind);
}

export function defaultShapeForKind(kind: VenueItemKind): VenueObjectShape {
  switch (kind) {
    case "round_table":
    case "chair":
      return "circle";
    case "square_table":
      return "square";
    case "seating_row":
      return "arc";
    case "vip_booth":
      return "pill";
    default:
      return "rectangle";
  }
}

export function defaultLayerForKind(kind: VenueItemKind): string {
  if (
    kind === "stage" ||
    kind === "platform" ||
    kind === "dj_booth" ||
    kind === "sound_booth" ||
    kind === "lighting_rig" ||
    kind === "camera_position"
  ) {
    return "layer_production";
  }
  if (isBookableVenueKind(kind)) {
    return "layer_seating";
  }
  return "layer_structure";
}

export function clampCoord(v: number, min = 2, max = 98): number {
  return Math.max(min, Math.min(max, v));
}

export function snapToGridCoord(v: number, gridSize = 2): number {
  const step = Math.max(0.5, gridSize);
  return Math.round(v / step) * step;
}

/**
 * Generates individual chair / seat coordinates relative to the parent object center.
 * Preserves existing seat statuses when regenerating after resize or chair-count change.
 */
export function generateSeatsForItem(item: VenueItem): VenueSeat[] {
  if (!item.bookable || item.seats <= 0) return [];
  // Large standing zones (> 60 capacity) stay aggregate capacity-only for performance.
  if (item.kind === "standing_zone" && item.seats > 60) return [];

  const count = Math.max(1, Math.min(item.seats, 120));
  const prevByNum = new Map<number, VenueSeat>();
  for (const s of item.seatMap ?? []) {
    prevByNum.set(s.seatNumber, s);
  }

  const rowPrefix = item.rowLabel?.trim() || item.code?.trim() || item.label.trim() || "S";
  const seats: VenueSeat[] = [];

  const buildSeat = (index: number, offsetX: number, offsetY: number): VenueSeat => {
    const seatNumber = index + 1;
    const prev = prevByNum.get(seatNumber);
    const defaultStatus: SeatAvailabilityStatus =
      item.availabilityStatus === "blocked"
        ? "blocked"
        : prev?.status ??
          (index < item.soldSeats
            ? "sold_paid"
            : index < item.soldSeats + (item.heldSeats ?? 0)
              ? "temporarily_reserved"
              : index < item.soldSeats + (item.heldSeats ?? 0) + (item.pendingPaymentSeats ?? 0)
                ? "payment_pending"
                : "available");

    return {
      id: prev?.id ?? `${item.id}_s${seatNumber}`,
      label: prev?.label ?? `${rowPrefix}-${seatNumber}`,
      rowLabel: item.rowLabel ?? prev?.rowLabel,
      seatNumber,
      offsetX: Number(offsetX.toFixed(2)),
      offsetY: Number(offsetY.toFixed(2)),
      status: defaultStatus,
      ticketCategoryId: prev?.ticketCategoryId ?? item.ticketCategoryId,
      priceOverride: prev?.priceOverride,
      bookingRef: prev?.bookingRef,
      holdExpiresAt: prev?.holdExpiresAt,
    };
  };

  if (item.kind === "chair") {
    return [buildSeat(0, 0, 0)];
  }

  if (item.kind === "round_table") {
    const rx = item.width / 2 + 1.8;
    const ry = item.height / 2 + 1.8;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      seats.push(buildSeat(i, Math.cos(angle) * rx, Math.sin(angle) * ry));
    }
    return seats;
  }

  if (item.kind === "seating_row") {
    const spanW = Math.max(item.width - 2, 4);
    const curveRad = ((item.curveAngle ?? 0) * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ox = t * spanW;
      const oy = curveRad !== 0 ? Math.sin(t * curveRad) * (spanW * 0.25) : 0;
      seats.push(buildSeat(i, ox, oy));
    }
    return seats;
  }

  if (item.kind === "vip_booth" || item.kind === "vvip_section") {
    // Arrange chairs around the left, bottom, and right sides facing stage (top)
    const halfW = item.width / 2 + 1.4;
    const halfH = item.height / 2 + 1.4;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      if (t < 0.25) {
        seats.push(buildSeat(i, -halfW, -halfH * 0.4 + (t / 0.25) * halfH * 0.9));
      } else if (t > 0.75) {
        seats.push(buildSeat(i, halfW, halfH * 0.5 - ((t - 0.75) / 0.25) * halfH * 0.9));
      } else {
        const bt = (t - 0.25) / 0.5;
        seats.push(buildSeat(i, -halfW * 0.75 + bt * halfW * 1.5, halfH));
      }
    }
    return seats;
  }

  // Rectangular / Square / Conference / Exhibition tables: distribute seats cleanly along perimeter
  const halfW = item.width / 2 + 1.5;
  const halfH = item.height / 2 + 1.5;
  const aspect = item.width / Math.max(item.height, 1);
  const topCount = Math.max(1, Math.round((count * aspect) / (2 * (aspect + 1))));
  const bottomCount = Math.max(1, Math.min(count - topCount, topCount));
  const remaining = Math.max(0, count - topCount - bottomCount);
  const leftCount = Math.ceil(remaining / 2);
  const rightCount = Math.max(0, remaining - leftCount);

  let idx = 0;
  for (let i = 0; i < topCount && idx < count; i++) {
    const t = topCount === 1 ? 0 : i / (topCount - 1) - 0.5;
    seats.push(buildSeat(idx++, t * (item.width * 0.78), -halfH));
  }
  for (let i = 0; i < bottomCount && idx < count; i++) {
    const t = bottomCount === 1 ? 0 : i / (bottomCount - 1) - 0.5;
    seats.push(buildSeat(idx++, t * (item.width * 0.78), halfH));
  }
  for (let i = 0; i < leftCount && idx < count; i++) {
    const t = leftCount === 1 ? 0 : i / (leftCount - 1) - 0.5;
    seats.push(buildSeat(idx++, -halfW, t * (item.height * 0.72)));
  }
  for (let i = 0; i < rightCount && idx < count; i++) {
    const t = rightCount === 1 ? 0 : i / (rightCount - 1) - 0.5;
    seats.push(buildSeat(idx++, halfW, t * (item.height * 0.72)));
  }
  return seats;
}

/**
 * Computes the 4 rotated corner points of an item's oriented bounding box.
 */
function getItemCorners(item: VenueItem): Array<{ x: number; y: number }> {
  const hw = item.width / 2;
  const hh = item.height / 2;
  const rad = ((item.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const local = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  return local.map((p) => ({
    x: item.x + p.x * cos - p.y * sin,
    y: item.y + p.x * sin + p.y * cos,
  }));
}

function projectCorners(
  corners: Array<{ x: number; y: number }>,
  axis: { x: number; y: number },
): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const c of corners) {
    const p = c.x * axis.x + c.y * axis.y;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

/** Separating Axis Theorem (SAT) overlap test for two rotated rectangles with small tolerance. */
export function doItemsOverlap(a: VenueItem, b: VenueItem, tolerance = 0.35): boolean {
  if (a.id === b.id) return false;
  if (a.visible === false || b.visible === false) return false;
  if (PASS_THROUGH_OVERLAP_KINDS.has(a.kind) || PASS_THROUGH_OVERLAP_KINDS.has(b.kind)) {
    return false;
  }

  const cornersA = getItemCorners(a);
  const cornersB = getItemCorners(b);
  const axes: Array<{ x: number; y: number }> = [];

  for (const corners of [cornersA, cornersB]) {
    for (let i = 0; i < 2; i++) {
      const p1 = corners[i];
      const p2 = corners[(i + 1) % 4];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      axes.push({ x: -dy / len, y: dx / len });
    }
  }

  for (const axis of axes) {
    const projA = projectCorners(cornersA, axis);
    const projB = projectCorners(cornersB, axis);
    if (projA.max - tolerance <= projB.min || projB.max - tolerance <= projA.min) {
      return false;
    }
  }
  return true;
}

export function detectOverlappingItems(items: VenueItem[]): {
  pairs: VenueOverlapPair[];
  overlappingIds: Set<string>;
} {
  const pairs: VenueOverlapPair[] = [];
  const overlappingIds = new Set<string>();
  const candidates = items.filter(
    (it) => it.visible !== false && !PASS_THROUGH_OVERLAP_KINDS.has(it.kind),
  );

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i];
      const b = candidates[j];
      // Fast coarse AABB reject before SAT
      const maxSpanA = Math.max(a.width, a.height);
      const maxSpanB = Math.max(b.width, b.height);
      if (
        Math.abs(a.x - b.x) > (maxSpanA + maxSpanB) * 0.72 ||
        Math.abs(a.y - b.y) > (maxSpanA + maxSpanB) * 0.72
      ) {
        continue;
      }
      if (doItemsOverlap(a, b)) {
        pairs.push({ aId: a.id, bId: b.id, aLabel: a.label, bLabel: b.label });
        overlappingIds.add(a.id);
        overlappingIds.add(b.id);
      }
    }
  }
  return { pairs, overlappingIds };
}

/** Spatial top-to-bottom, left-to-right auto-numbering for bookable objects. */
export function autoNumberVenueItems(items: VenueItem[]): VenueItem[] {
  const counters: Record<string, number> = {};
  const prefixForKind = (kind: VenueItemKind): string => {
    switch (kind) {
      case "round_table":
      case "square_table":
      case "rect_table":
      case "conference_table":
        return "T";
      case "vip_booth":
        return "VIP";
      case "vvip_section":
        return "VVIP";
      case "seating_row":
        return "R";
      case "chair":
        return "S";
      case "exhibition_booth":
        return "B";
      case "standing_zone":
        return "Z";
      default:
        return "OBJ";
    }
  };

  const sortedBookableIds = items
    .filter((i) => i.bookable)
    .slice()
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x))
    .map((i) => i.id);

  const labelById = new Map<string, { code: string; label: string }>();
  for (const id of sortedBookableIds) {
    const item = items.find((i) => i.id === id);
    if (!item) continue;
    const prefix = prefixForKind(item.kind);
    counters[prefix] = (counters[prefix] ?? 0) + 1;
    const code = `${prefix}-${counters[prefix]}`;
    labelById.set(id, { code, label: code });
  }

  return items.map((item) => {
    const assigned = labelById.get(item.id);
    if (!assigned) return item;
    return {
      ...item,
      code: assigned.code,
      label: assigned.label,
    };
  });
}

export type AlignmentMode = "left" | "center_h" | "right" | "top" | "center_v" | "bottom";

export function alignVenueItems(
  items: VenueItem[],
  selectedIds: string[],
  mode: AlignmentMode,
): VenueItem[] {
  const idSet = new Set(selectedIds);
  const targets = items.filter((i) => idSet.has(i.id) && !i.locked);
  if (targets.length < 2) return items;

  const minX = Math.min(...targets.map((i) => i.x - i.width / 2));
  const maxX = Math.max(...targets.map((i) => i.x + i.width / 2));
  const centerX = (minX + maxX) / 2;
  const minY = Math.min(...targets.map((i) => i.y - i.height / 2));
  const maxY = Math.max(...targets.map((i) => i.y + i.height / 2));
  const centerY = (minY + maxY) / 2;

  return items.map((item) => {
    if (!idSet.has(item.id) || item.locked) return item;
    switch (mode) {
      case "left":
        return { ...item, x: clampCoord(minX + item.width / 2) };
      case "right":
        return { ...item, x: clampCoord(maxX - item.width / 2) };
      case "center_h":
        return { ...item, x: clampCoord(centerX) };
      case "top":
        return { ...item, y: clampCoord(minY + item.height / 2) };
      case "bottom":
        return { ...item, y: clampCoord(maxY - item.height / 2) };
      case "center_v":
        return { ...item, y: clampCoord(centerY) };
    }
  });
}

export function distributeVenueItems(
  items: VenueItem[],
  selectedIds: string[],
  axis: "horizontal" | "vertical",
): VenueItem[] {
  const idSet = new Set(selectedIds);
  const targets = items
    .filter((i) => idSet.has(i.id) && !i.locked)
    .sort((a, b) => (axis === "horizontal" ? a.x - b.x : a.y - b.y));
  if (targets.length < 3) return items;

  const first = axis === "horizontal" ? targets[0].x : targets[0].y;
  const last =
    axis === "horizontal" ? targets[targets.length - 1].x : targets[targets.length - 1].y;
  const step = (last - first) / (targets.length - 1);

  const posMap = new Map<string, number>();
  targets.forEach((t, idx) => {
    posMap.set(t.id, Number((first + step * idx).toFixed(2)));
  });

  return items.map((item) => {
    const pos = posMap.get(item.id);
    if (pos === undefined) return item;
    return axis === "horizontal" ? { ...item, x: clampCoord(pos) } : { ...item, y: clampCoord(pos) };
  });
}

/** Converts normalized width/height to real-world measurements (meters or feet). */
export function formatItemDimensions(
  item: Pick<VenueItem, "width" | "height">,
  dimensions: VenueDimensions = DEFAULT_VENUE_DIMENSIONS,
): string {
  const factor = dimensions.unit === "ft" ? 3.28084 : 1;
  const w = (item.width / 100) * dimensions.widthMeters * factor;
  const h = (item.height / 100) * dimensions.heightMeters * factor;
  return `${w.toFixed(1)}${dimensions.unit} × ${h.toFixed(1)}${dimensions.unit}`;
}

export function measureDistanceBetweenItems(
  a: Pick<VenueItem, "x" | "y">,
  b: Pick<VenueItem, "x" | "y">,
  dimensions: VenueDimensions = DEFAULT_VENUE_DIMENSIONS,
): { distance: number; unit: "m" | "ft"; formatted: string } {
  const factor = dimensions.unit === "ft" ? 3.28084 : 1;
  const dx = ((b.x - a.x) / 100) * dimensions.widthMeters * factor;
  const dy = ((b.y - a.y) / 100) * dimensions.heightMeters * factor;
  const distance = Number(Math.hypot(dx, dy).toFixed(2));
  return { distance, unit: dimensions.unit, formatted: `${distance.toFixed(1)}${dimensions.unit}` };
}

/**
 * Resolves effective price for an item, honoring active Early Bird / promotional
 * pricing rules assigned to specific sections or items without duplicating the layout.
 */
export function resolveEffectiveItemPrice(
  item: VenueItem,
  layout: Pick<VenueLayout, "promoPricingRules">,
  nowMs = Date.now(),
): {
  price: number;
  basePrice: number;
  promoRuleName?: string;
  promoRuleId?: string;
} {
  const basePrice = Math.max(0, item.price || 0);
  const rules = layout.promoPricingRules ?? [];
  for (const rule of rules) {
    if (!rule.active) continue;
    if (rule.startsAt && Date.parse(rule.startsAt) > nowMs) continue;
    if (rule.endsAt && Date.parse(rule.endsAt) < nowMs) continue;
    if (
      rule.maxQuantity &&
      rule.maxQuantity > 0 &&
      (rule.soldQuantity ?? 0) >= rule.maxQuantity
    ) {
      continue;
    }
    const matchesItem = rule.targetItemIds?.includes(item.id);
    const matchesSection =
      Boolean(item.sectionId) && rule.targetSectionIds?.includes(item.sectionId!);
    if (matchesItem || matchesSection) {
      return {
        price: Math.max(0, rule.price),
        basePrice,
        promoRuleName: rule.name,
        promoRuleId: rule.id,
      };
    }
  }
  return { price: basePrice, basePrice };
}

/**
 * Strips all event-specific pricing, bookings, holds, promo rules & payment records
 * when saving or exporting a layout as a reusable template in "My Venue Designs".
 */
export function stripEventBindingsForTemplate(layout: VenueLayout): VenueItem[] {
  return layout.items.map((item) => ({
    ...item,
    soldSeats: 0,
    heldSeats: 0,
    pendingPaymentSeats: 0,
    blockedSeats: 0,
    cancelledSeats: 0,
    refundedSeats: 0,
    availabilityStatus: item.bookable ? "available" : undefined,
    seatMap: item.seatMap?.map((seat) => ({
      ...seat,
      status: "available",
      bookingRef: undefined,
      holdExpiresAt: undefined,
      priceOverride: undefined,
    })),
  }));
}
