import type { VenueItem, VenueLayout } from "@/types/venue";

export type VenueAuditAction =
  | "reservation_created"
  | "reservation_released"
  | "reservation_expired"
  | "payment_pending"
  | "payment_failed"
  | "booking_confirmed"
  | "booking_cancelled"
  | "booking_refunded";

export interface VenueBookingAuditEntry {
  id: string;
  at: string;
  action: VenueAuditAction;
  eventId: string;
  itemId: string;
  seatIds?: string[];
  bookingId?: string;
  reservationId?: string;
  actorUserId?: string;
  note?: string;
}

export interface AtomicReservationRecord {
  id: string;
  eventId: string;
  itemId: string;
  seatIds: string[];
  quantity: number;
  userId: string;
  expiresAtMs: number;
  status: "active" | "payment_pending" | "confirmed" | "expired" | "released";
  idempotencyKey?: string;
}

export interface AtomicConfirmedBooking {
  id: string;
  reservationId: string;
  eventId: string;
  itemId: string;
  seatIds: string[];
  quantity: number;
  userId: string;
  paymentWebhookId: string;
  idempotencyKey: string;
  status: "sold_paid" | "cancelled" | "refunded";
  confirmedAt: string;
}

/**
 * Deterministic, atomic in-memory reference implementation of the Eventis
 * Venue Inventory & Booking Reliability State Machine.
 *
 * Enforces every invariant required across mobile offline simulations and the
 * Node/Express/MongoDB backend:
 * 1. Atomic seat/table locking (never double-sells a seat or whole table).
 * 2. Temporary reservation expiration + automatic release.
 * 3. Verified payment webhook gate (never confirms unpaid bookings).
 * 4. Idempotent booking confirmation & webhook replay safety.
 * 5. Exact inventory restoration on cancellation & refund.
 * 6. Complete immutable audit history.
 */
export class VenueInventoryEngine {
  private layout: VenueLayout;
  private reservations = new Map<string, AtomicReservationRecord>();
  private bookings = new Map<string, AtomicConfirmedBooking>();
  private bookingByIdempotencyKey = new Map<string, AtomicConfirmedBooking>();
  private processedWebhooks = new Set<string>();
  private auditLog: VenueBookingAuditEntry[] = [];
  private seq = 0;

  constructor(initialLayout: VenueLayout) {
    this.layout = JSON.parse(JSON.stringify(initialLayout)) as VenueLayout;
  }

  getLayout(): VenueLayout {
    return this.layout;
  }

  getAuditLog(): VenueBookingAuditEntry[] {
    return [...this.auditLog];
  }

  private recordAudit(entry: Omit<VenueBookingAuditEntry, "id" | "at">) {
    this.auditLog.push({
      ...entry,
      id: `aud_${++this.seq}`,
      at: new Date().toISOString(),
    });
  }

  private findItem(itemId: string): VenueItem {
    const item = this.layout.items.find((i) => i.id === itemId);
    if (!item || !item.bookable) {
      throw new Error(`Bookable venue item "${itemId}" not found.`);
    }
    return item;
  }

  /** Releases all expired unpaid reservations and restores their seats atomically. */
  expireReservations(nowMs = Date.now()): string[] {
    const expiredIds: string[] = [];
    for (const res of this.reservations.values()) {
      if ((res.status === "active" || res.status === "payment_pending") && res.expiresAtMs <= nowMs) {
        const item = this.layout.items.find((i) => i.id === res.itemId);
        if (item) {
          if (res.status === "payment_pending") {
            item.pendingPaymentSeats = Math.max(0, (item.pendingPaymentSeats ?? 0) - res.quantity);
          } else {
            item.heldSeats = Math.max(0, (item.heldSeats ?? 0) - res.quantity);
          }
          if (item.seatMap) {
            const set = new Set(res.seatIds);
            item.seatMap.forEach((s) => {
              if (set.has(s.id) || (item.bookMode === "table" && s.status !== "sold_paid")) {
                s.status = "available";
                s.holdExpiresAt = undefined;
              }
            });
          }
          if (item.bookMode === "table" && (item.soldSeats || 0) === 0) {
            item.availabilityStatus = "available";
          }
        }
        res.status = "expired";
        expiredIds.push(res.id);
        this.recordAudit({
          action: "reservation_expired",
          eventId: res.eventId,
          itemId: res.itemId,
          seatIds: res.seatIds,
          reservationId: res.id,
          actorUserId: res.userId,
        });
      }
    }
    return expiredIds;
  }

  /** Atomically acquires a temporary reservation lock on a whole table, specific seats, or GA spots. */
  acquireReservation(params: {
    itemId: string;
    userId: string;
    quantity?: number;
    seatIds?: string[];
    ttlMs?: number;
    nowMs?: number;
  }): AtomicReservationRecord {
    const nowMs = params.nowMs ?? Date.now();
    this.expireReservations(nowMs);

    const item = this.findItem(params.itemId);
    if (item.availabilityStatus === "blocked") {
      throw new Error("Item is blocked by the organiser.");
    }

    const occupied =
      (item.soldSeats || 0) +
      (item.heldSeats || 0) +
      (item.pendingPaymentSeats || 0) +
      (item.blockedSeats || 0);

    let seatIds: string[] = [];
    let qty = Math.max(1, params.quantity ?? 1);

    if (item.bookMode === "table") {
      if (occupied > 0) {
        throw new Error("Table is already reserved or sold.");
      }
      qty = item.seats;
      seatIds = (item.seatMap ?? []).map((s) => s.id);
    } else if (params.seatIds && params.seatIds.length > 0) {
      if (!item.seatMap) throw new Error("Item does not have individual seat map.");
      const requested = Array.from(new Set(params.seatIds));
      for (const sid of requested) {
        const seat = item.seatMap.find((s) => s.id === sid);
        if (!seat || seat.status !== "available") {
          throw new Error(`Seat "${sid}" is no longer available.`);
        }
      }
      seatIds = requested;
      qty = requested.length;
    } else {
      if (item.bookMode === "variable" && qty < (item.minOccupancy ?? 1)) {
        throw new Error(`Minimum occupancy is ${item.minOccupancy ?? 1}.`);
      }
      if (occupied + qty > item.seats) {
        throw new Error("Insufficient remaining seats.");
      }
    }

    item.heldSeats = (item.heldSeats ?? 0) + qty;
    const expiresAtMs = nowMs + (params.ttlMs ?? 10 * 60 * 1000);
    if (item.seatMap && seatIds.length > 0) {
      const set = new Set(seatIds);
      item.seatMap.forEach((s) => {
        if (set.has(s.id)) {
          s.status = "temporarily_reserved";
          s.holdExpiresAt = new Date(expiresAtMs).toISOString();
        }
      });
    }
    if (item.bookMode === "table") {
      item.availabilityStatus = "temporarily_reserved";
    }

    const reservation: AtomicReservationRecord = {
      id: `res_${++this.seq}`,
      eventId: this.layout.eventId,
      itemId: item.id,
      seatIds,
      quantity: qty,
      userId: params.userId,
      expiresAtMs,
      status: "active",
    };
    this.reservations.set(reservation.id, reservation);
    this.recordAudit({
      action: "reservation_created",
      eventId: reservation.eventId,
      itemId: item.id,
      seatIds,
      reservationId: reservation.id,
      actorUserId: params.userId,
    });
    return reservation;
  }

  /** Moves an active reservation into payment_pending while awaiting payment provider webhook. */
  markPaymentPending(reservationId: string, nowMs = Date.now()): AtomicReservationRecord {
    this.expireReservations(nowMs);
    const res = this.reservations.get(reservationId);
    if (!res || res.status !== "active") {
      throw new Error("Reservation is not active or has expired.");
    }
    const item = this.findItem(res.itemId);
    item.heldSeats = Math.max(0, (item.heldSeats ?? 0) - res.quantity);
    item.pendingPaymentSeats = (item.pendingPaymentSeats ?? 0) + res.quantity;
    if (item.seatMap && res.seatIds.length > 0) {
      const set = new Set(res.seatIds);
      item.seatMap.forEach((s) => {
        if (set.has(s.id)) s.status = "payment_pending";
      });
    }
    if (item.bookMode === "table") {
      item.availabilityStatus = "payment_pending";
    }
    res.status = "payment_pending";
    this.recordAudit({
      action: "payment_pending",
      eventId: res.eventId,
      itemId: res.itemId,
      seatIds: res.seatIds,
      reservationId: res.id,
      actorUserId: res.userId,
    });
    return res;
  }

  /**
   * Confirms a paid booking ONLY when payment webhook signature is verified.
   * Fully idempotent on both `idempotencyKey` and `paymentWebhookId`.
   */
  confirmBookingFromWebhook(params: {
    reservationId: string;
    idempotencyKey: string;
    paymentWebhookId: string;
    webhookSignatureValid: boolean;
    paymentSucceeded: boolean;
    nowMs?: number;
  }): AtomicConfirmedBooking | null {
    if (!params.webhookSignatureValid) {
      throw new Error("Invalid payment webhook signature — booking confirmation rejected.");
    }

    const existing = this.bookingByIdempotencyKey.get(params.idempotencyKey);
    if (existing) {
      return existing; // Idempotent replay
    }

    const res = this.reservations.get(params.reservationId);
    if (!res) {
      throw new Error("Reservation not found.");
    }

    const item = this.findItem(res.itemId);

    if (!params.paymentSucceeded) {
      // Payment failed -> release lock back to available
      if (res.status === "payment_pending") {
        item.pendingPaymentSeats = Math.max(0, (item.pendingPaymentSeats ?? 0) - res.quantity);
      } else if (res.status === "active") {
        item.heldSeats = Math.max(0, (item.heldSeats ?? 0) - res.quantity);
      }
      if (item.seatMap && res.seatIds.length > 0) {
        const set = new Set(res.seatIds);
        item.seatMap.forEach((s) => {
          if (set.has(s.id)) s.status = "available";
        });
      }
      if (item.bookMode === "table" && (item.soldSeats || 0) === 0) {
        item.availabilityStatus = "available";
      }
      res.status = "released";
      this.recordAudit({
        action: "payment_failed",
        eventId: res.eventId,
        itemId: res.itemId,
        seatIds: res.seatIds,
        reservationId: res.id,
        actorUserId: res.userId,
      });
      return null;
    }

    if (res.status === "expired" || res.status === "released") {
      throw new Error("Cannot confirm an expired or released reservation.");
    }
    if (this.processedWebhooks.has(params.paymentWebhookId)) {
      const prev = Array.from(this.bookings.values()).find(
        (b) => b.paymentWebhookId === params.paymentWebhookId,
      );
      if (prev) return prev;
    }

    if (res.status === "payment_pending") {
      item.pendingPaymentSeats = Math.max(0, (item.pendingPaymentSeats ?? 0) - res.quantity);
    } else if (res.status === "active") {
      item.heldSeats = Math.max(0, (item.heldSeats ?? 0) - res.quantity);
    }

    item.soldSeats = Math.min(item.seats, (item.soldSeats || 0) + res.quantity);
    if (item.seatMap && res.seatIds.length > 0) {
      const set = new Set(res.seatIds);
      item.seatMap.forEach((s) => {
        if (set.has(s.id)) s.status = "sold_paid";
      });
    }
    if (item.bookMode === "table") {
      item.availabilityStatus = "sold_paid";
    }

    res.status = "confirmed";
    const booking: AtomicConfirmedBooking = {
      id: `bk_${++this.seq}`,
      reservationId: res.id,
      eventId: res.eventId,
      itemId: res.itemId,
      seatIds: res.seatIds,
      quantity: res.quantity,
      userId: res.userId,
      paymentWebhookId: params.paymentWebhookId,
      idempotencyKey: params.idempotencyKey,
      status: "sold_paid",
      confirmedAt: new Date(params.nowMs ?? Date.now()).toISOString(),
    };
    this.bookings.set(booking.id, booking);
    this.bookingByIdempotencyKey.set(params.idempotencyKey, booking);
    this.processedWebhooks.add(params.paymentWebhookId);

    this.recordAudit({
      action: "booking_confirmed",
      eventId: booking.eventId,
      itemId: booking.itemId,
      seatIds: booking.seatIds,
      bookingId: booking.id,
      reservationId: res.id,
      actorUserId: booking.userId,
    });
    return booking;
  }

  /** Cancels or refunds a confirmed booking and atomically restores seat/table inventory. */
  cancelOrRefundBooking(bookingId: string, reason: "cancelled" | "refunded"): AtomicConfirmedBooking {
    const booking = this.bookings.get(bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "sold_paid") return booking; // Idempotent

    const item = this.findItem(booking.itemId);
    item.soldSeats = Math.max(0, (item.soldSeats || 0) - booking.quantity);
    if (reason === "cancelled") {
      item.cancelledSeats = (item.cancelledSeats ?? 0) + booking.quantity;
    } else {
      item.refundedSeats = (item.refundedSeats ?? 0) + booking.quantity;
    }
    if (item.seatMap && booking.seatIds.length > 0) {
      const set = new Set(booking.seatIds);
      item.seatMap.forEach((s) => {
        if (set.has(s.id)) s.status = "available";
      });
    }
    if (item.bookMode === "table" && item.soldSeats === 0) {
      item.availabilityStatus = "available";
    }

    booking.status = reason;
    this.recordAudit({
      action: reason === "cancelled" ? "booking_cancelled" : "booking_refunded",
      eventId: booking.eventId,
      itemId: booking.itemId,
      seatIds: booking.seatIds,
      bookingId: booking.id,
      actorUserId: booking.userId,
    });
    return booking;
  }
}
