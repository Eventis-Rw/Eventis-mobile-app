import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { io, type Socket } from "socket.io-client";

import type { SeatAvailabilityStatus, VenueLayout } from "@/types/venue";
import { API_BASE, getToken } from "@/utils/apiClient";

export interface VenueAvailabilityPatch {
  eventId: string;
  itemId: string;
  seatIds?: string[];
  /** Absolute count overrides (server authoritative) */
  soldSeats?: number;
  heldSeats?: number;
  pendingPaymentSeats?: number;
  blockedSeats?: number;
  cancelledSeats?: number;
  refundedSeats?: number;
  /** Optional relative count deltas */
  deltaSold?: number;
  deltaHeld?: number;
  deltaPending?: number;
  status?: SeatAvailabilityStatus;
  updatedAt?: string;
}

/**
 * Pure, immutable state reducer that applies a real-time Socket.IO availability
 * patch onto a VenueLayout (both item-level counts and individual seat statuses).
 */
export function applyVenueAvailabilityPatch(
  layout: VenueLayout,
  patch: VenueAvailabilityPatch,
): VenueLayout {
  if (!layout || layout.eventId !== patch.eventId) return layout;

  const seatIdSet = patch.seatIds && patch.seatIds.length > 0 ? new Set(patch.seatIds) : null;
  let changed = false;

  const items = layout.items.map((item) => {
    if (item.id !== patch.itemId) return item;
    changed = true;

    const nextSold =
      patch.soldSeats !== undefined
        ? Math.max(0, Math.min(item.seats, patch.soldSeats))
        : Math.max(0, Math.min(item.seats, (item.soldSeats || 0) + (patch.deltaSold ?? 0)));

    const nextHeld =
      patch.heldSeats !== undefined
        ? Math.max(0, Math.min(item.seats, patch.heldSeats))
        : Math.max(0, Math.min(item.seats, (item.heldSeats ?? 0) + (patch.deltaHeld ?? 0)));

    const nextPending =
      patch.pendingPaymentSeats !== undefined
        ? Math.max(0, Math.min(item.seats, patch.pendingPaymentSeats))
        : Math.max(
            0,
            Math.min(item.seats, (item.pendingPaymentSeats ?? 0) + (patch.deltaPending ?? 0)),
          );

    const nextBlocked =
      patch.blockedSeats !== undefined
        ? Math.max(0, Math.min(item.seats, patch.blockedSeats))
        : patch.status === "blocked"
          ? item.seats
          : patch.status === "available"
            ? 0
            : (item.blockedSeats ?? 0);

    const nextCancelled =
      patch.cancelledSeats !== undefined
        ? Math.max(0, patch.cancelledSeats)
        : (item.cancelledSeats ?? 0);

    const nextRefunded =
      patch.refundedSeats !== undefined
        ? Math.max(0, patch.refundedSeats)
        : (item.refundedSeats ?? 0);

    const nextSeatMap = item.seatMap?.map((seat) => {
      if (seatIdSet && seatIdSet.has(seat.id) && patch.status) {
        return { ...seat, status: patch.status };
      }
      if (!seatIdSet && item.bookMode === "table" && patch.status) {
        return { ...seat, status: patch.status };
      }
      return seat;
    });

    return {
      ...item,
      soldSeats: nextSold,
      heldSeats: nextHeld,
      pendingPaymentSeats: nextPending,
      blockedSeats: nextBlocked,
      cancelledSeats: nextCancelled,
      refundedSeats: nextRefunded,
      availabilityStatus: patch.status ?? item.availabilityStatus,
      seatMap: nextSeatMap,
    };
  });

  if (!changed) return layout;
  return {
    ...layout,
    items,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  };
}

export interface UseVenueRealtimeOptions {
  enabled?: boolean;
  /** Safety-net refresh interval when Socket.IO is disconnected (default 15s). */
  pollIntervalMs?: number;
  onPatch?: (patch: VenueAvailabilityPatch) => void;
  onLayoutUpdated?: () => void;
  onCheckInUpdated?: () => void;
  onPollRefresh?: () => void;
}

/**
 * Subscribes to live Socket.IO venue availability updates for an event room,
 * with automatic JWT auth, AppState foreground recovery, and polling fallback.
 */
export function useVenueRealtimeSync(
  eventId: string | null | undefined,
  options: UseVenueRealtimeOptions = {},
): { connected: boolean; lastEventAt: string | null } {
  const { enabled = true, pollIntervalMs = 15_000 } = options;
  const [connected, setConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const callbacksRef = useRef(options);
  callbacksRef.current = options;

  useEffect(() => {
    if (!enabled || !eventId || eventId === "draft") {
      setConnected(false);
      return;
    }

    let disposed = false;
    let socket: Socket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const startPollingFallback = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        if (!disposed) {
          callbacksRef.current.onPollRefresh?.();
        }
      }, pollIntervalMs);
    };

    const stopPollingFallback = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const emitPatch = (raw: any, forcedStatus?: SeatAvailabilityStatus) => {
      if (!raw || typeof raw !== "object") return;
      const itemId = raw.itemId || raw.tableId || raw.table_id;
      if (!itemId) {
        callbacksRef.current.onLayoutUpdated?.();
        return;
      }
      const patch: VenueAvailabilityPatch = {
        eventId,
        itemId: String(itemId),
        seatIds: Array.isArray(raw.seatIds ?? raw.seat_ids)
          ? (raw.seatIds ?? raw.seat_ids)
          : undefined,
        soldSeats: raw.soldSeats ?? raw.sold_seats,
        heldSeats: raw.heldSeats ?? raw.held_seats,
        pendingPaymentSeats: raw.pendingPaymentSeats ?? raw.pending_payment_seats,
        blockedSeats: raw.blockedSeats ?? raw.blocked_seats,
        cancelledSeats: raw.cancelledSeats ?? raw.cancelled_seats,
        refundedSeats: raw.refundedSeats ?? raw.refunded_seats,
        deltaSold: raw.deltaSold,
        deltaHeld: raw.deltaHeld,
        deltaPending: raw.deltaPending,
        status: forcedStatus ?? raw.status,
        updatedAt: raw.updatedAt ?? new Date().toISOString(),
      };
      setLastEventAt(patch.updatedAt ?? new Date().toISOString());
      callbacksRef.current.onPatch?.(patch);
    };

    (async () => {
      const token = await getToken().catch(() => null);
      if (disposed) return;

      socket = io(API_BASE, {
        path: "/socket.io",
        transports: ["websocket"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 800,
        reconnectionDelayMax: 6000,
        timeout: 8000,
        ...(token ? { auth: { token } } : {}),
      });

      socket.on("connect", () => {
        if (disposed) return;
        setConnected(true);
        stopPollingFallback();
        socket?.emit("venue:join", { eventId });
      });

      socket.on("disconnect", () => {
        if (disposed) return;
        setConnected(false);
        startPollingFallback();
      });

      socket.on("connect_error", () => {
        if (disposed) return;
        setConnected(false);
        startPollingFallback();
      });

      socket.on("venue:availability:patch", (payload) => emitPatch(payload));
      socket.on("venue:reservation:created", (payload) =>
        emitPatch(payload, "temporarily_reserved"),
      );
      socket.on("venue:reservation:expired", (payload) => emitPatch(payload, "available"));
      socket.on("venue:reservation:released", (payload) => emitPatch(payload, "available"));
      socket.on("venue:booking:pending", (payload) => emitPatch(payload, "payment_pending"));
      socket.on("venue:booking:confirmed", (payload) => emitPatch(payload, "sold_paid"));
      socket.on("venue:booking:cancelled", (payload) => emitPatch(payload, "cancelled"));
      socket.on("venue:booking:refunded", (payload) => emitPatch(payload, "refunded"));
      socket.on("venue:layout:updated", () => {
        setLastEventAt(new Date().toISOString());
        callbacksRef.current.onLayoutUpdated?.();
      });
      socket.on("venue:checkin:updated", () => {
        setLastEventAt(new Date().toISOString());
        callbacksRef.current.onCheckInUpdated?.();
      });

      startPollingFallback();
    })();

    const appSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && !disposed) {
        if (socket && !socket.connected) socket.connect();
        callbacksRef.current.onPollRefresh?.();
      }
    });

    return () => {
      disposed = true;
      stopPollingFallback();
      appSub.remove();
      if (socket) {
        try {
          socket.emit("venue:leave", { eventId });
          socket.removeAllListeners();
          socket.disconnect();
        } catch {}
      }
    };
  }, [enabled, eventId, pollIntervalMs]);

  return { connected, lastEventAt };
}
