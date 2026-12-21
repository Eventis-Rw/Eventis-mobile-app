# Eventis 2D & 3D Venue Designer — Backend API & Socket.IO Contract

This document defines the exact Node.js / Express / MongoDB (Mongoose) / Socket.IO backend modules and contracts consumed by `Eventis-mobile-app` (Schema v2). It integrates cleanly with Eventis's existing ticketing, payment, and QR check-in systems without duplicating payments or ticketing.

---

## 1. Backend Module Architecture

Organize the backend into 6 focused modules under `src/modules/venues/`:

1. `venueLayouts` — Event-specific physical layouts, versioned revisions (`layout_version`), sections, layers, and item catalog.
2. `venueTemplates` — Reusable organizer templates ("My Venue Designs"), strictly isolated from event pricing, customer bookings, and payment records.
3. `venueTicketMappings` — Links physical venue sections/tables/seats to Eventis `TicketTier` categories and manages promotional pricing rules (`promo_pricing_rules`, e.g., Early Bird) without duplicating physical layouts.
4. `venueReservations` — Atomic temporary seat/table holds with TTL expiration and automatic background release.
5. `venueBookings` — Bridges atomic venue reservations into Eventis's existing `/api/v1/bookings` order/payment pipeline with webhook verification, idempotency keys, and cancellation/refund restoration.
6. `venueAuditLogs` — Append-only audit history of every hold, expiration, payment verification, confirmation, block/unblock, cancellation, and refund.

---

## 2. MongoDB / Mongoose Schemas

### `VenueLayout` (`venue_layouts`)
- `event_id`: ObjectId/UUID (unique index)
- `owner_id`: ObjectId/UUID (indexed)
- `name`: String
- `template_id`: String (`club_vip`, `restaurant`, `wedding_hall`, `concert_stage`, `gala_banquet`, `conference`, `festival_grounds`, `arena_stadium`, `blank`)
- `venue_category`: String
- `schema_version`: Number (default `2`)
- `layout_version`: Number (optimistic concurrency control, incremented on every PUT)
- `source_template_id`: ObjectId/UUID | null
- `aspect_ratio`: Number
- `dimensions`: `{ widthMeters, heightMeters, unit: "m" | "ft" }`
- `grid_size`: Number, `snap_to_grid`: Boolean
- `layers`: `[{ id, name, order, visible, locked }]`
- `sections`: `[{ id, name, code, color, ticketCategoryId, description }]`
- `promo_pricing_rules`: `[{ id, name, ticketCategoryId, categoryPreset, price, currency, startsAt, endsAt, maxQuantity, soldQuantity, targetSectionIds, targetItemIds, targetSeatIds, active }]`
- `items`: Array of `VenueItem` subdocuments with:
  - `id`, `client_key`, `code`, `kind` (26 supported kinds), `label`, `shape`, `x`, `y`, `width`, `height`, `rotation`, `elevation`
  - `bookable`, `book_mode` (`"table" | "seat" | "variable"`), `seats`, `min_occupancy`
  - `sold_seats`, `held_seats`, `pending_payment_seats`, `blocked_seats`, `cancelled_seats`, `refunded_seats`
  - `price_minor` (String), `currency`, `ticket_category_id`, `ticket_category_name`, `section_id`, `section_name`
  - `layer_id`, `z_index`, `group_id`, `locked`, `visible`, `color`, `availability_status`, `curve_angle`, `row_label`, `perk`, `description`
  - `seat_map`: `[{ id, label, rowLabel, seatNumber, offsetX, offsetY, status, ticketCategoryId, priceOverride, bookingRef, holdExpiresAt }]`

### `VenueTemplate` (`venue_templates`)
- Same physical geometry/layers/sections/items structure, **explicitly excluding** `event_id`, `sold_seats`, `held_seats`, `pending_payment_seats`, `bookingRef`, and `promo_pricing_rules`.
- Additional fields: `owner_id` (indexed), `description`, `venue_category`, `tags[]`, `is_reusable_template`.

### `VenueReservation` (`venue_reservations`)
- `event_id`, `item_id`, `tier_id`, `seat_ids[]`, `quantity`, `user_id`, `status` (`active | payment_pending | confirmed | expired | released`), `expires_at` (indexed for TTL reaper), `idempotency_key` (unique sparse index).

### `VenueAuditLog` (`venue_audit_logs`)
- `event_id`, `item_id`, `seat_ids[]`, `reservation_id`, `booking_id`, `actor_user_id`, `action`, `metadata`, `created_at`.

---

## 3. REST API Endpoints

### Venue Layouts (Event-scoped)
- `GET /api/v1/events/:eventId/venue-layout`
  - Public/Customer responses **MUST** strip `bookingRef` and any customer PII.
  - Organiser responses include full operational counts (`sold_seats`, `held_seats`, `pending_payment_seats`, `blocked_seats`, `cancelled_seats`, `refunded_seats`).
- `PUT /api/v1/events/:eventId/venue-layout` (Organiser owner/admin only)
  - Rejects shrinking `seats` below currently sold/held counts; bumps `layout_version`; broadcasts `venue:layout:updated`.
- `DELETE /api/v1/events/:eventId/venue-layout` (Organiser owner/admin only; disallowed if paid seat bookings exist).

### My Venue Designs (Reusable Templates)
- `GET /api/v1/venues/templates` (Authenticated organiser's templates)
- `POST /api/v1/venues/templates` (Creates or updates a clean reusable template)
- `PATCH /api/v1/venues/templates/:templateId` (Rename, update category/tags/description)
- `DELETE /api/v1/venues/templates/:templateId` (Deletes template without affecting existing events)

### Atomic Reservations & Bookings
- `POST /api/v1/events/:eventId/table-holds`
  - Body: `{ table_id?, tier_id?, seat_ids?: string[], quantity: number }`
  - Executes inside a MongoDB multi-document transaction (`session.withTransaction`) or atomic conditional `findOneAndUpdate` checking `(sold_seats + held_seats + pending_payment_seats + blocked_seats + quantity) <= seats` (and individual `seat_map.$.status === "available"`).
  - Returns `{ hold: { id, event_id, tier_id, table_id, seat_ids, quantity, expires_at, status } }`.
  - Broadcasts `venue:reservation:created` on Socket.IO room `event:${eventId}`.
- `DELETE /api/v1/table-holds/:holdId`
  - Releases an unconsumed hold atomically and broadcasts `venue:reservation:released`.
- `POST /api/v1/bookings` (Existing Eventis endpoint — extended fields)
  - Accepts `tier_id`, `table_id`, `section_id`, `section_name`, `seat_ids[]`, `seat_labels[]`, `hold_id`, `idempotency_key`.
  - Enforces unique `idempotency_key` so retries never double-book.
  - For paid orders: transitions hold to `payment_pending`, initiates existing Eventis MoMo/Airtel/Card payment flow, and **ONLY** transitions seats to `sold_paid` & issues valid paid QR passes when the verified payment webhook confirms settlement.
- Payment Webhook Handler (Existing Eventis payment provider webhook)
  - Verifies cryptographic HMAC signature before touching booking/inventory state.
  - Deduplicates by `payment_webhook_id`.
  - On success -> transitions `pending_payment_seats` → `sold_seats`, marks seats `sold_paid`, emits `venue:booking:confirmed`.
  - On failure/timeout -> releases `pending_payment_seats` → `available`, emits `venue:reservation:released`.
- Cancellation / Refund Handler
  - Atomically decrements `sold_seats`, increments `cancelled_seats` or `refunded_seats`, restores seat statuses to `available`, writes `VenueAuditLog`, and emits `venue:booking:cancelled` or `venue:booking:refunded`.

### Check-In & Ticket Responses
- `GET /api/v1/events/:eventId/ticketing` & `PUT /api/v1/events/:eventId/ticketing`
  - Supports `seating_type: "standard" | "reserved" | "mixed"` and tier fields `category_preset`, `color`, `sales_start_at`, `sales_end_at`, `available`.
- `GET /api/v1/bookings/me`, `GET /api/v1/events/:eventId/guests`, `POST /api/v1/events/:eventId/gates/scan`, `POST /api/v1/ticketing/scanner/scan`
  - Include `section_name`, `table_label`, `row_label`, `seat_label`, `payment_status`, and `booking_ref` on each pass summary.
  - Reject check-in when `payment_status` is `pending`, `failed`, or `refunded`.

---

## 4. Real-Time Socket.IO Contract (`/socket.io`)

### Client -> Server Events
- `venue:join` `{ eventId: string }` — Joins room `venue:${eventId}` (allows both authenticated users and public event viewers; never emits customer PII over public room broadcasts).
- `venue:leave` `{ eventId: string }`

### Server -> Client Events (broadcast to `venue:${eventId}`)
All availability payloads follow `VenueAvailabilityPatch`:
```json
{
  "eventId": "uuid",
  "itemId": "vvip_1",
  "seatIds": ["vvip_1_s1"],
  "soldSeats": 1,
  "heldSeats": 0,
  "pendingPaymentSeats": 0,
  "blockedSeats": 0,
  "cancelledSeats": 0,
  "refundedSeats": 0,
  "status": "sold_paid",
  "updatedAt": "2026-12-18T00:00:00.000Z"
}
```
Event names:
- `venue:availability:patch`
- `venue:reservation:created`
- `venue:reservation:released`
- `venue:reservation:expired`
- `venue:booking:pending`
- `venue:booking:confirmed`
- `venue:booking:cancelled`
- `venue:booking:refunded`
- `venue:layout:updated`
- `venue:checkin:updated`

---

## 5. Background Expiration Reaper

Run a lightweight job every 30 seconds scanning `venue_reservations` where `status IN ("active", "payment_pending") AND expires_at <= now`:
- Atomically marks the reservation `expired` inside a transaction.
- Decrements `held_seats` / `pending_payment_seats` on the parent `VenueLayout` item and resets locked `seat_map` entries to `available`.
- Appends `reservation_expired` to `venue_audit_logs`.
- Emits `venue:reservation:expired` to Socket.IO room `venue:${eventId}`.
