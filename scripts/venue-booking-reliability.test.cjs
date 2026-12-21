const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadTsModule(relPath, customRequire) {
  const source = fs.readFileSync(path.join(__dirname, "..", relPath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(customRequire, mod, mod.exports);
  return mod.exports;
}

function loadReliabilityStack() {
  const map = new Map();
  const storage = {
    __esModule: true,
    default: {
      getItem: async (k) => map.get(k) ?? null,
      setItem: async (k, v) => map.set(k, v),
      removeItem: async (k) => map.delete(k),
    },
  };
  const typesMod = loadTsModule("types/venue.ts", () => {
    throw new Error("Unexpected import in types/venue");
  });
  const geomMod = loadTsModule("utils/venueGeometry.ts", (name) => {
    if (name === "@/types/venue") return typesMod;
    throw new Error(`Unexpected import: ${name}`);
  });
  const svcMod = loadTsModule("services/venueLayoutService.ts", (name) => {
    if (name === "@react-native-async-storage/async-storage") return storage;
    if (name === "@/utils/apiClient") return { api: {}, getToken: async () => null };
    if (name === "@/types/venue") return typesMod;
    if (name === "@/utils/venueGeometry") return geomMod;
    throw new Error(`Unexpected import: ${name}`);
  });
  const relMod = loadTsModule("utils/venueBookingReliability.ts", (name) => {
    if (name === "@/types/venue") return typesMod;
    throw new Error(`Unexpected import: ${name}`);
  });
  return { svc: svcMod, rel: relMod };
}

test("simultaneous bookings racing for the same whole table or seat never double-sell", async () => {
  const { svc, rel } = loadReliabilityStack();
  const club = svc.createTemplateLayout("club_vip", "evt-race-1");
  const engine = new rel.VenueInventoryEngine(club);

  // 20 concurrent buyers attempt to reserve VVIP-1 (whole table) at the exact same instant
  const tableAttempts = await Promise.allSettled(
    Array.from({ length: 20 }, (_, idx) =>
      Promise.resolve().then(() =>
        engine.acquireReservation({ itemId: "vvip_1", userId: `user_${idx}` }),
      ),
    ),
  );
  const wonTable = tableAttempts.filter((r) => r.status === "fulfilled");
  const rejectedTable = tableAttempts.filter((r) => r.status === "rejected");
  assert.equal(wonTable.length, 1, "exactly ONE buyer must win a whole-table reservation");
  assert.equal(rejectedTable.length, 19);

  // 10 concurrent buyers attempt to reserve the exact same individual seat on gala_1
  const gala = svc.createTemplateLayout("gala_banquet", "evt-race-2");
  const galaEngine = new rel.VenueInventoryEngine(gala);
  const targetSeatId = gala.items.find((i) => i.id === "gala_1").seatMap[0].id;
  const seatAttempts = await Promise.allSettled(
    Array.from({ length: 10 }, (_, idx) =>
      Promise.resolve().then(() =>
        galaEngine.acquireReservation({
          itemId: "gala_1",
          userId: `buyer_${idx}`,
          seatIds: [targetSeatId],
        }),
      ),
    ),
  );
  assert.equal(seatAttempts.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(seatAttempts.filter((r) => r.status === "rejected").length, 9);
});

test("expired unpaid reservations auto-release inventory cleanly and allow next buyer", () => {
  const { svc, rel } = loadReliabilityStack();
  const club = svc.createTemplateLayout("club_vip", "evt-exp-1");
  const engine = new rel.VenueInventoryEngine(club);

  const t0 = 1_700_000_000_000;
  const res1 = engine.acquireReservation({
    itemId: "vvip_1",
    userId: "user_a",
    ttlMs: 10 * 60 * 1000,
    nowMs: t0,
  });
  engine.markPaymentPending(res1.id, t0 + 1000);

  // Still locked at +9 minutes
  assert.throws(() =>
    engine.acquireReservation({ itemId: "vvip_1", userId: "user_b", nowMs: t0 + 9 * 60 * 1000 }),
  );

  // At +10m01s, expired unpaid reservation auto-releases and user_b succeeds
  const res2 = engine.acquireReservation({
    itemId: "vvip_1",
    userId: "user_b",
    nowMs: t0 + 10 * 60 * 1000 + 1000,
  });
  assert.equal(res2.userId, "user_b");
  assert.ok(engine.getAuditLog().some((e) => e.action === "reservation_expired"));
});

test("payment webhook verification, payment failure release, idempotent confirmation & cancel/refund restoration", () => {
  const { svc, rel } = loadReliabilityStack();
  const gala = svc.createTemplateLayout("gala_banquet", "evt-pay-1");
  const engine = new rel.VenueInventoryEngine(gala);
  const s1 = gala.items.find((i) => i.id === "gala_1").seatMap[0].id;
  const s2 = gala.items.find((i) => i.id === "gala_1").seatMap[1].id;

  // 1. Payment failure releases seats immediately
  const failedRes = engine.acquireReservation({
    itemId: "gala_1",
    userId: "u_fail",
    seatIds: [s1],
  });
  engine.markPaymentPending(failedRes.id);
  const failResult = engine.confirmBookingFromWebhook({
    reservationId: failedRes.id,
    idempotencyKey: "idem_fail_1",
    paymentWebhookId: "wh_fail_1",
    webhookSignatureValid: true,
    paymentSucceeded: false,
  });
  assert.equal(failResult, null);
  assert.equal(engine.getLayout().items.find((i) => i.id === "gala_1").pendingPaymentSeats, 0);

  // 2. Unverified webhook signature MUST be rejected
  const goodRes = engine.acquireReservation({
    itemId: "gala_1",
    userId: "u_ok",
    seatIds: [s1, s2],
  });
  assert.throws(() =>
    engine.confirmBookingFromWebhook({
      reservationId: goodRes.id,
      idempotencyKey: "idem_ok_1",
      paymentWebhookId: "wh_forged",
      webhookSignatureValid: false,
      paymentSucceeded: true,
    }),
  );

  // 3. Verified webhook confirms idempotently (replay returns same booking without double-decrementing)
  const confirmed1 = engine.confirmBookingFromWebhook({
    reservationId: goodRes.id,
    idempotencyKey: "idem_ok_1",
    paymentWebhookId: "wh_ok_1",
    webhookSignatureValid: true,
    paymentSucceeded: true,
  });
  const confirmed2 = engine.confirmBookingFromWebhook({
    reservationId: goodRes.id,
    idempotencyKey: "idem_ok_1",
    paymentWebhookId: "wh_ok_1",
    webhookSignatureValid: true,
    paymentSucceeded: true,
  });
  assert.equal(confirmed1.id, confirmed2.id);
  assert.equal(engine.getLayout().items.find((i) => i.id === "gala_1").soldSeats, 2);

  // 4. Refund restores exact inventory & records audit trail
  engine.cancelOrRefundBooking(confirmed1.id, "refunded");
  const afterRefund = engine.getLayout().items.find((i) => i.id === "gala_1");
  assert.equal(afterRefund.soldSeats, 0);
  assert.equal(afterRefund.refundedSeats, 2);
  assert.equal(afterRefund.seatMap[0].status, "available");

  const actions = engine.getAuditLog().map((a) => a.action);
  assert.ok(actions.includes("payment_failed"));
  assert.ok(actions.includes("booking_confirmed"));
  assert.ok(actions.includes("booking_refunded"));
});

test("large stadium with 5,000 seats handles concurrent reservations & summary quickly", () => {
  const { svc, rel } = loadReliabilityStack();
  const rows = [];
  for (let i = 0; i < 200; i++) {
    rows.push({
      id: `st_row_${i}`,
      kind: "seating_row",
      label: `R-${i + 1}`,
      x: 15 + (i % 4) * 22,
      y: 6 + Math.floor(i / 4) * 1.8,
      width: 20,
      height: 1.5,
      bookable: true,
      seats: 25,
      soldSeats: 0,
      price: 20000,
      currency: "RWF",
      bookMode: "seat",
    });
  }
  const t0 = Date.now();
  const stadium = svc.normalizeVenueLayout({
    eventId: "evt-stadium-5k",
    name: "Amahoro Stadium 5K",
    templateId: "arena_stadium",
    aspectRatio: 1.2,
    items: rows,
    updatedAt: new Date().toISOString(),
  });
  const engine = new rel.VenueInventoryEngine(stadium);
  for (let r = 0; r < 50; r++) {
    const res = engine.acquireReservation({
      itemId: `st_row_${r}`,
      userId: `fan_${r}`,
      quantity: 4,
    });
    engine.confirmBookingFromWebhook({
      reservationId: res.id,
      idempotencyKey: `idem_st_${r}`,
      paymentWebhookId: `wh_st_${r}`,
      webhookSignatureValid: true,
      paymentSucceeded: true,
    });
  }
  const summary = svc.summarizeVenueLayout(engine.getLayout());
  const elapsedMs = Date.now() - t0;
  assert.equal(summary.totalSeats, 5000);
  assert.equal(summary.soldSeats, 200);
  assert.equal(summary.availableSeats, 4800);
  assert.ok(elapsedMs < 3000, `5,000-seat stadium ops took ${elapsedMs}ms`);
});
