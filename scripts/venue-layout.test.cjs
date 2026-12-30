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

function loadVenueModules() {
  const map = new Map();
  const storage = {
    __esModule: true,
    default: {
      getItem: async (k) => map.get(k) ?? null,
      setItem: async (k, v) => {
        map.set(k, v);
      },
      removeItem: async (k) => {
        map.delete(k);
      },
    },
  };
  const typesMod = loadTsModule("types/venue.ts", (name) => {
    throw new Error(`Unexpected module in types/venue: ${name}`);
  });
  const geomMod = loadTsModule("utils/venueGeometry.ts", (name) => {
    if (name === "@/types/venue") return typesMod;
    throw new Error(`Unexpected module in venueGeometry: ${name}`);
  });
  const svcMod = loadTsModule("services/venueLayoutService.ts", (name) => {
    if (name === "@react-native-async-storage/async-storage") return storage;
    if (name === "@/utils/apiClient") {
      return {
        api: {
          get: async () => ({}),
          put: async () => ({}),
          post: async () => ({}),
          patch: async () => ({}),
          delete: async () => ({}),
        },
        getToken: async () => null,
      };
    }
    if (name === "@/types/venue") return typesMod;
    if (name === "@/utils/venueGeometry") return geomMod;
    throw new Error(`Unexpected module: ${name}`);
  });
  const storeMod = loadTsModule("utils/venueEditorStore.ts", (name) => {
    if (name === "@react-native-async-storage/async-storage") return storage;
    if (name === "@/types/venue") return typesMod;
    if (name === "@/utils/venueGeometry") return geomMod;
    throw new Error(`Unexpected module in venueEditorStore: ${name}`);
  });
  const proto3dMod = loadTsModule("utils/venue3dProtocol.ts", (name) => {
    if (name === "@/services/venueLayoutService") return svcMod;
    if (name === "@/types/venue") return typesMod;
    if (name === "@/utils/venueGeometry") return geomMod;
    throw new Error(`Unexpected module in venue3dProtocol: ${name}`);
  });
  const html3dMod = loadTsModule("utils/venue3dSceneHtml.ts", (name) => {
    if (name === "@/utils/venue3dProtocol") return proto3dMod;
    if (name === "@/utils/venue3dSceneryHtml") return loadTsModule("utils/venue3dSceneryHtml.ts", () => ({}));
    if (name === "@/utils/venue3dBuildingsHtml") return loadTsModule("utils/venue3dBuildingsHtml.ts", () => ({}));
    throw new Error(`Unexpected module in venue3dSceneHtml: ${name}`);
  });
  const realtimeMod = loadTsModule("services/venueRealtimeService.ts", (name) => {
    if (name === "react") return { useEffect: () => {}, useRef: () => ({}), useState: () => [false, () => {}] };
    if (name === "react-native") return { AppState: { addEventListener: () => ({ remove: () => {} }) } };
    if (name === "socket.io-client") return { io: () => ({}) };
    if (name === "@/types/venue") return typesMod;
    if (name === "@/utils/apiClient") return { API_BASE: "http://localhost:3000", getToken: async () => null };
    throw new Error(`Unexpected module in venueRealtimeService: ${name}`);
  });
  return {
    svc: svcMod,
    geom: geomMod,
    types: typesMod,
    store: storeMod,
    proto3d: proto3dMod,
    html3d: html3dMod,
    realtime: realtimeMod,
  };
}

test("venue templates build valid 2D/3D rooms and track whole-table vs per-seat inventory", async () => {
  const { svc } = loadVenueModules();
  const club = svc.createTemplateLayout("club_vip", "evt-night-1");
  const summary = svc.summarizeVenueLayout(club);
  assert.ok(summary.totalBookable >= 8);
  assert.equal(summary.availableTables, summary.totalBookable);
  assert.ok(summary.lowestPrice > 0);
  assert.equal(club.schemaVersion, 2);

  await svc.saveEventVenueLayout(club);

  // Book whole VIP booth (bookMode === "table") -> marks entire table sold
  const afterTableBook = await svc.markVenueTableBooked("evt-night-1", "vvip_1", 3);
  const vvip1 = afterTableBook.items.find((i) => i.id === "vvip_1");
  assert.equal(svc.isVenueItemSoldOut(vvip1), true);
  assert.equal(svc.availableSeatsForItem(vvip1), 0);
  assert.equal(svc.resolveItemAvailabilityStatus(vvip1), "sold_paid");

  // Book 2 spots in per-seat standing zone -> decrements remaining seats cleanly
  const afterSeatBook = await svc.markVenueTableBooked("evt-night-1", "zone_regular", 2);
  const regular = afterSeatBook.items.find((i) => i.id === "zone_regular");
  assert.equal(regular.soldSeats, 2);
  assert.equal(svc.availableSeatsForItem(regular), regular.seats - 2);

  // Releasing a cancelled whole-table booking restores availability
  const afterCancel = await svc.releaseVenueTableBooking("evt-night-1", "vvip_1", 3, "cancelled");
  const restored = afterCancel.items.find((i) => i.id === "vvip_1");
  assert.equal(svc.isVenueItemSoldOut(restored), false);
  assert.equal(svc.availableSeatsForItem(restored), restored.seats);
  assert.equal(restored.cancelledSeats, 3);

  // Reusable saved venue template resets soldSeats & event bindings to 0
  const savedTpl = await svc.saveReusableVenueTemplate("org-1", "The Rush VIP", afterTableBook);
  assert.equal(savedTpl.items.every((i) => i.soldSeats === 0 && (i.heldSeats ?? 0) === 0), true);
  const list = await svc.listSavedVenueTemplates("org-1");
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "The Rush VIP");
});

test("all 9 built-in venue templates instantiate cleanly with valid seats & capacity", () => {
  const { svc } = loadVenueModules();
  const ids = [
    "club_vip",
    "restaurant",
    "wedding_hall",
    "concert_stage",
    "gala_banquet",
    "conference",
    "festival_grounds",
    "arena_stadium",
    "blank",
  ];
  for (const id of ids) {
    const layout = svc.createTemplateLayout(id, `evt-${id}`);
    const summary = svc.summarizeVenueLayout(layout);
    assert.equal(layout.schemaVersion, 2);
    assert.ok(summary.totalBookable >= 1, `${id} should have bookable items`);
    assert.ok(summary.totalSeats >= 1, `${id} should have positive capacity`);
  }
});

test("8-state availability distinguishes held, payment_pending, sold_paid, and blocked", () => {
  const { svc } = loadVenueModules();
  const base = {
    id: "t1",
    kind: "round_table",
    label: "T-1",
    x: 50,
    y: 50,
    width: 14,
    height: 14,
    bookable: true,
    seats: 6,
    soldSeats: 0,
    heldSeats: 0,
    pendingPaymentSeats: 0,
    blockedSeats: 0,
    price: 100000,
    currency: "RWF",
    bookMode: "table",
  };
  assert.equal(svc.resolveItemAvailabilityStatus(base), "available");
  assert.equal(svc.resolveItemAvailabilityStatus(base, true), "selected");
  assert.equal(svc.resolveItemAvailabilityStatus({ ...base, heldSeats: 6 }), "temporarily_reserved");
  assert.equal(svc.resolveItemAvailabilityStatus({ ...base, pendingPaymentSeats: 6 }), "payment_pending");
  assert.equal(svc.resolveItemAvailabilityStatus({ ...base, soldSeats: 6 }), "sold_paid");
  assert.equal(svc.resolveItemAvailabilityStatus({ ...base, availabilityStatus: "blocked" }), "blocked");

  // Variable occupancy booking mode respects minOccupancy
  const varTable = { ...base, bookMode: "variable", minOccupancy: 2, seats: 6, soldSeats: 5 };
  assert.equal(svc.availableSeatsForItem(varTable), 1);
  assert.equal(svc.isVenueItemSoldOut(varTable), true);
});

test("Early Bird promotional pricing applies to selected sections/items without duplicating layout", () => {
  const { svc, geom } = loadVenueModules();
  const concert = svc.createTemplateLayout("concert_stage", "evt-promo-1");
  concert.promoPricingRules = [
    {
      id: "promo_eb",
      name: "Early Bird GA",
      categoryPreset: "early_bird",
      price: 6000,
      currency: "RWF",
      targetSectionIds: ["sec_ga"],
      active: true,
    },
  ];

  const ga = concert.items.find((i) => i.id === "zone_ga");
  const resolved = geom.resolveEffectiveItemPrice(ga, concert);
  assert.equal(resolved.price, 6000);
  assert.equal(resolved.basePrice, 10000);
  assert.equal(resolved.promoRuleName, "Early Bird GA");

  const summary = svc.summarizeVenueLayout(concert);
  assert.equal(summary.lowestPrice, 6000);
});

test("My Venue Designs CRUD keeps templates isolated from edited copies", async () => {
  const { svc } = loadVenueModules();
  const base = svc.createTemplateLayout("restaurant", "evt-1");
  const saved = await svc.saveReusableVenueTemplate("org-9", "Kigali Bistro", base, {
    venueCategory: "restaurant",
  });

  // Rename
  const renamed = await svc.renameSavedVenueTemplate("org-9", saved.id, "Kigali Fine Bistro");
  assert.equal(renamed.name, "Kigali Fine Bistro");

  // Duplicate
  const dup = await svc.duplicateSavedVenueTemplate("org-9", saved.id);
  assert.ok(dup && dup.id !== saved.id);
  assert.equal(dup.name, "Kigali Fine Bistro (Copy)");

  // Instantiate copy for an event and mutate it -> original template stays untouched
  const eventCopy = svc.instantiateEventLayoutFromTemplate(renamed, "evt-live-99");
  eventCopy.items[0].label = "MUTATED";
  const all = await svc.listSavedVenueTemplates("org-9");
  const original = all.find((t) => t.id === saved.id);
  assert.notEqual(original.items[0].label, "MUTATED");

  // Delete duplicate
  await svc.deleteSavedVenueTemplate("org-9", dup.id);
  const afterDelete = await svc.listSavedVenueTemplates("org-9");
  assert.equal(afterDelete.length, 1);
});

test("geometry tools detect overlaps, arrange chairs, align, distribute, and scale to 3,000 seats", () => {
  const { svc, geom } = loadVenueModules();
  const t1 = {
    id: "a",
    kind: "round_table",
    label: "T-1",
    x: 30,
    y: 40,
    width: 14,
    height: 14,
    bookable: true,
    seats: 8,
    soldSeats: 0,
    price: 50000,
    currency: "RWF",
    bookMode: "seat",
  };
  const t2 = { ...t1, id: "b", label: "T-2", x: 35, y: 40 }; // overlapping
  const t3 = { ...t1, id: "c", label: "T-3", x: 80, y: 40 }; // separated

  const { pairs, overlappingIds } = geom.detectOverlappingItems([t1, t2, t3]);
  assert.equal(pairs.length, 1);
  assert.ok(overlappingIds.has("a") && overlappingIds.has("b") && !overlappingIds.has("c"));

  // Auto-chair arrangement
  const seats = geom.generateSeatsForItem(t1);
  assert.equal(seats.length, 8);

  // Distribute horizontally
  const distributed = geom.distributeVenueItems([t1, t2, t3], ["a", "b", "c"], "horizontal");
  assert.equal(distributed.find((i) => i.id === "b").x, 55);

  // Large stadium stress test: 150 rows × 20 seats = 3,000 seats
  const stadiumItems = [];
  for (let i = 0; i < 150; i++) {
    stadiumItems.push({
      id: `row_${i}`,
      kind: "seating_row",
      label: `R-${i + 1}`,
      x: 15 + (i % 5) * 18,
      y: 8 + Math.floor(i / 5) * 3,
      width: 16,
      height: 2,
      bookable: true,
      seats: 20,
      soldSeats: 0,
      price: 15000,
      currency: "RWF",
      bookMode: "seat",
    });
  }
  const t0 = Date.now();
  const largeLayout = svc.normalizeVenueLayout({
    eventId: "evt-stadium-3k",
    name: "National Stadium",
    templateId: "arena_stadium",
    aspectRatio: 1.2,
    items: stadiumItems,
    updatedAt: new Date().toISOString(),
  });
  const summary = svc.summarizeVenueLayout(largeLayout);
  const elapsedMs = Date.now() - t0;
  assert.equal(summary.totalSeats, 3000);
  assert.ok(elapsedMs < 2000, `3,000-seat normalization + summary took ${elapsedMs}ms`);
});

test("2D editor store supports undo/redo, copy/paste, group/lock, z-order, all 26 kinds & autosave recovery", async () => {
  const { svc, store } = loadVenueModules();
  const base = svc.createTemplateLayout("blank", "evt-edit-1");

  // 1. Object factory creates valid objects for all 26 palette kinds
  assert.equal(store.VENUE_OBJECT_PALETTE.length, 26);
  for (const entry of store.VENUE_OBJECT_PALETTE) {
    const obj = store.createDefaultVenueItem(entry.kind, base.items);
    assert.equal(obj.kind, entry.kind);
    assert.ok(obj.width > 0 && obj.height > 0);
  }

  // 2. History undo / redo
  let hist = store.createEditorHistory(base);
  const newTable = store.createDefaultVenueItem("rect_table", hist.present.items);
  hist = store.pushEditorHistory(hist, {
    ...hist.present,
    items: [...hist.present.items, newTable],
  });
  assert.equal(hist.present.items.length, base.items.length + 1);
  hist = store.undoEditorHistory(hist);
  assert.equal(hist.present.items.length, base.items.length);
  hist = store.redoEditorHistory(hist);
  assert.equal(hist.present.items.length, base.items.length + 1);

  // 3. Copy / Paste & Duplicate
  const clip = store.copyVenueItems(hist.present.items, [newTable.id]);
  const { layout: afterPaste, pastedIds } = store.pasteVenueItems(hist.present, clip, 5);
  assert.equal(pastedIds.length, 1);
  assert.notEqual(pastedIds[0], newTable.id);
  assert.equal(afterPaste.items.length, hist.present.items.length + 1);

  // 4. Group / Ungroup & Lock / Unlock
  const grouped = store.groupVenueItems(afterPaste, [newTable.id, pastedIds[0]]);
  const g1 = grouped.items.find((i) => i.id === newTable.id).groupId;
  const g2 = grouped.items.find((i) => i.id === pastedIds[0]).groupId;
  assert.ok(g1 && g1 === g2);
  const ungrouped = store.ungroupVenueItems(grouped, [newTable.id]);
  assert.equal(ungrouped.items.find((i) => i.id === pastedIds[0]).groupId, undefined);

  const locked = store.toggleLockVenueItems(ungrouped, [newTable.id]);
  assert.equal(locked.items.find((i) => i.id === newTable.id).locked, true);
  const unlocked = store.toggleLockVenueItems(locked, [newTable.id]);
  assert.equal(unlocked.items.find((i) => i.id === newTable.id).locked, false);

  // 5. Layer z-ordering
  const toFront = store.reorderVenueItem(unlocked, unlocked.items[0].id, "front");
  const maxZ = Math.max(...toFront.items.map((i) => i.zIndex));
  assert.equal(toFront.items.find((i) => i.id === unlocked.items[0].id).zIndex, maxZ);

  // 6. Autosave & Draft Recovery
  await store.saveVenueAutosaveDraft("evt-edit-1", toFront);
  const recovered = await store.readVenueAutosaveDraft("evt-edit-1");
  assert.ok(recovered && recovered.layout.items.length === toFront.items.length);
  await store.clearVenueAutosaveDraft("evt-edit-1");
  assert.equal(await store.readVenueAutosaveDraft("evt-edit-1"), null);
});

test("3D visualizer protocol syncs 2D layout edits, filters hidden layers, parses messages & safely builds HTML", () => {
  const { svc, proto3d, html3d } = loadVenueModules();
  const arena = svc.createTemplateLayout("arena_stadium", "evt-3d-1");
  // Hide production layer and select first row
  const updated = {
    ...arena,
    layers: arena.layers.map((l) =>
      l.id === "layer_production" ? { ...l, visible: false } : l,
    ),
  };
  const snap = proto3d.serializeLayoutFor3D(updated, ["arena_row_A"], "gala");
  assert.equal(snap.lightingMood, "gala");
  assert.equal(snap.items.some((i) => i.kind === "stage"), false, "hidden layer items must be omitted in 3D");
  const rowA = snap.items.find((i) => i.id === "arena_row_A");
  assert.ok(rowA && rowA.selected === true);
  assert.ok(rowA.seatNodes.length >= 16);

  // Protocol message parsing
  assert.deepEqual(
    proto3d.parseVenue3DMessage(JSON.stringify({ type: "ITEM_SELECTED", itemId: "arena_row_A" })),
    { type: "ITEM_SELECTED", itemId: "arena_row_A" },
  );
  assert.equal(proto3d.parseVenue3DMessage("not-json"), null);

  // HTML generation escapes script tags safely & embeds Three.js + offline Canvas3D fallback
  snap.name = "</script><script>alert(1)</script>";
  const html = html3d.buildVenue3DSceneHtml(snap, "/*engine-source*/");
  assert.equal(html.includes("</script><script>alert(1)"), false);
  assert.ok(html.includes("startThreeEngine") && html.includes("startOfflineCanvas3D"));
  assert.ok(html.includes("<script>/*engine-source*/</script>"), "3D engine must be inlined");
  assert.equal(/<script[^>]+src=|https?:\/\//.test(html), false, "scene must not need the network");

  const { THREE_SOURCE } = loadTsModule("utils/vendor/threeSource.ts", () => ({}));
  assert.equal(/<\/script|<!--/i.test(THREE_SOURCE), false, "engine must be safe to inline");
});

test("3D snapshot keeps sold seats distinct, marks picked seats, and adds stands only to large venues", () => {
  const { svc, proto3d } = loadVenueModules();
  const surroundOf = (id) => proto3d.serializeLayoutFor3D(svc.createTemplateLayout(id, "e")).surround;
  assert.equal(surroundOf("arena_stadium"), "arena");
  assert.equal(surroundOf("festival_grounds"), "festival");
  for (const id of ["club_vip", "concert_stage", "gala_banquet", "conference", "restaurant", "wedding_hall", "blank"]) {
    assert.equal(surroundOf(id), null, `${id} must stay true to its layout`);
  }

  const arena = svc.createTemplateLayout("arena_stadium", "e");
  const row = arena.items.find((i) => i.id === "arena_row_A");
  row.bookMode = "seat";
  row.seatMap = row.seatMap.map((s, i) => ({ ...s, status: i === 0 ? "sold_paid" : "available" }));
  const picked = row.seatMap[2].id;
  const seats = proto3d
    .serializeLayoutFor3D(arena, [row.id], "concert", [picked])
    .items.find((i) => i.id === row.id).seatNodes;
  assert.equal(seats[0].status, "sold_paid");
  assert.equal(seats[1].status, "available");
  assert.equal(seats[2].status, "selected");
});

test("3D venue key changes when another venue is loaded but not when the current one is edited or booked", () => {
  const { svc, proto3d } = loadVenueModules();
  const key = (layout) => proto3d.serializeLayoutFor3D(layout).venueKey;
  const gala = svc.createTemplateLayout("gala_banquet", "draft");
  assert.notEqual(key(gala), key(svc.createTemplateLayout("arena_stadium", "draft")));
  assert.notEqual(key(gala), key({ ...gala, sourceTemplateId: "saved-design" }));
  assert.equal(
    key(gala),
    key({ ...gala, name: "Renamed", layoutVersion: 9, updatedAt: "later", items: gala.items.slice(1) }),
  );
});

test("customer venue layout sanitizer strips organizer booking references and PII", () => {
  const { svc } = loadVenueModules();
  const gala = svc.createTemplateLayout("gala_banquet", "evt-privacy-1");
  const target = gala.items.find((i) => i.id === "gala_1");
  target.seatMap[0].status = "sold_paid";
  target.seatMap[0].bookingRef = "ORD-SECRET-991 · Jane Doe (+250788000000)";

  const customerSafe = svc.sanitizeVenueLayoutForCustomer(gala);
  const safeTarget = customerSafe.items.find((i) => i.id === "gala_1");
  assert.equal(safeTarget.seatMap[0].status, "sold_paid");
  assert.equal(safeTarget.seatMap[0].bookingRef, undefined);
});

test("real-time Socket.IO availability patcher handles hold -> pending -> sold -> cancel/refund -> block transitions", () => {
  const { svc, realtime } = loadVenueModules();
  let layout = svc.createTemplateLayout("gala_banquet", "evt-rt-1");
  const firstSeatId = layout.items.find((i) => i.id === "gala_1").seatMap[0].id;

  // 1. Temporary reservation hold on seat 1
  layout = realtime.applyVenueAvailabilityPatch(layout, {
    eventId: "evt-rt-1",
    itemId: "gala_1",
    seatIds: [firstSeatId],
    heldSeats: 1,
    status: "temporarily_reserved",
  });
  let gala1 = layout.items.find((i) => i.id === "gala_1");
  assert.equal(gala1.heldSeats, 1);
  assert.equal(gala1.seatMap[0].status, "temporarily_reserved");
  assert.equal(svc.availableSeatsForItem(gala1), gala1.seats - 1);

  // 2. Payment pending
  layout = realtime.applyVenueAvailabilityPatch(layout, {
    eventId: "evt-rt-1",
    itemId: "gala_1",
    seatIds: [firstSeatId],
    heldSeats: 0,
    pendingPaymentSeats: 1,
    status: "payment_pending",
  });
  gala1 = layout.items.find((i) => i.id === "gala_1");
  assert.equal(gala1.pendingPaymentSeats, 1);
  assert.equal(gala1.seatMap[0].status, "payment_pending");

  // 3. Payment verified -> sold_paid
  layout = realtime.applyVenueAvailabilityPatch(layout, {
    eventId: "evt-rt-1",
    itemId: "gala_1",
    seatIds: [firstSeatId],
    pendingPaymentSeats: 0,
    soldSeats: 1,
    status: "sold_paid",
  });
  gala1 = layout.items.find((i) => i.id === "gala_1");
  assert.equal(gala1.soldSeats, 1);
  assert.equal(gala1.seatMap[0].status, "sold_paid");

  // 4. Refund releases seat back to available and tracks refundedSeats
  layout = realtime.applyVenueAvailabilityPatch(layout, {
    eventId: "evt-rt-1",
    itemId: "gala_1",
    seatIds: [firstSeatId],
    soldSeats: 0,
    refundedSeats: 1,
    status: "available",
  });
  gala1 = layout.items.find((i) => i.id === "gala_1");
  assert.equal(gala1.soldSeats, 0);
  assert.equal(gala1.refundedSeats, 1);
  assert.equal(svc.availableSeatsForItem(gala1), gala1.seats);
});
