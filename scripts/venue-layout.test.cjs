const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadVenueService() {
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
  const source = fs.readFileSync(
    path.join(__dirname, "..", "services", "venueLayoutService.ts"),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (name) => {
      if (name === "@react-native-async-storage/async-storage") return storage;
      if (name === "@/utils/apiClient") {
        return { api: { put: async () => ({}) }, getToken: async () => null };
      }
      throw new Error(`Unexpected module: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

test("venue templates build valid 2D/3D rooms and track whole-table vs per-seat inventory", async () => {
  const svc = loadVenueService();
  const club = svc.createTemplateLayout("club_vip", "evt-night-1");
  const summary = svc.summarizeVenueLayout(club);
  assert.ok(summary.totalBookable >= 8);
  assert.equal(summary.availableTables, summary.totalBookable);
  assert.ok(summary.lowestPrice > 0);

  await svc.saveEventVenueLayout(club);

  // Book whole VIP booth (bookMode === "table") -> marks entire table sold
  const afterTableBook = await svc.markVenueTableBooked("evt-night-1", "vvip_1", 3);
  const vvip1 = afterTableBook.items.find((i) => i.id === "vvip_1");
  assert.equal(svc.isVenueItemSoldOut(vvip1), true);
  assert.equal(svc.availableSeatsForItem(vvip1), 0);

  // Book 2 spots in per-seat standing zone -> decrements remaining seats cleanly
  const afterSeatBook = await svc.markVenueTableBooked("evt-night-1", "zone_regular", 2);
  const regular = afterSeatBook.items.find((i) => i.id === "zone_regular");
  assert.equal(regular.soldSeats, 2);
  assert.equal(svc.availableSeatsForItem(regular), regular.seats - 2);

  // Releasing a cancelled whole-table booking restores availability
  const afterCancel = await svc.releaseVenueTableBooking("evt-night-1", "vvip_1", 3);
  const restored = afterCancel.items.find((i) => i.id === "vvip_1");
  assert.equal(svc.isVenueItemSoldOut(restored), false);
  assert.equal(svc.availableSeatsForItem(restored), restored.seats);

  // Reusable saved venue template resets soldSeats to 0
  const savedTpl = await svc.saveReusableVenueTemplate("org-1", "The Rush VIP", afterTableBook);
  assert.equal(savedTpl.items.every((i) => i.soldSeats === 0), true);
  const list = await svc.listSavedVenueTemplates("org-1");
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "The Rush VIP");
});
