const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadTs(relPath, modules = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", relPath), "utf8");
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
      if (name in modules) return modules[name];
      throw new Error(`Unexpected module: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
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
}

test("generateQrMatrix produces a valid square QR matrix with 3 finder patterns", () => {
  const { generateQrMatrix } = loadTs("utils/qrMatrix.ts");
  const payload = "eventis:ticket:v1:evt-123:EVT-9A4B2-K8Q1";
  const matrix = generateQrMatrix(payload);
  assert.ok(matrix.length >= 21 && (matrix.length - 21) % 4 === 0);
  for (const row of matrix) {
    assert.equal(row.length, matrix.length);
  }
  const n = matrix.length;
  // Verify top-left, top-right, bottom-left finder corners are dark modules
  assert.equal(matrix[0][0], true);
  assert.equal(matrix[3][3], true);
  assert.equal(matrix[0][n - 1], true);
  assert.equal(matrix[3][n - 4], true);
  assert.equal(matrix[n - 1][0], true);
  assert.equal(matrix[n - 4][3], true);
});

test("ticketing service validates Rwanda MoMo/Airtel numbers, QR payloads, and door check-ins", async () => {
  const storage = makeMemoryStorage();
  const svc = loadTs("services/ticketingService.ts", {
    "@react-native-async-storage/async-storage": storage,
    "@/utils/apiClient": {
      api: {
        put: async () => ({}),
        patch: async () => ({}),
        post: async () => ({}),
      },
      getToken: async () => null,
    },
  });

  // Rwanda MoMo / Airtel validation
  assert.equal(svc.validateRwandaMomoPhone("0788 123 456", "mtn_momo").valid, true);
  assert.equal(svc.validateRwandaMomoPhone("+250791234567", "mtn_momo").normalized, "+250791234567");
  assert.equal(svc.validateRwandaMomoPhone("0732 123 456", "mtn_momo").valid, false);
  assert.equal(svc.validateRwandaMomoPhone("0732 123 456", "airtel_money").valid, true);
  assert.equal(svc.validateRwandaMomoPhone("0788 123 456", "airtel_money").valid, false);

  // QR payload round-trip
  const qr = svc.buildTicketQrPayload("evt-42", "EVT-ABC12-99ZZ");
  assert.deepEqual(svc.parseTicketQrPayload(qr), {
    eventId: "evt-42",
    ticketCode: "EVT-ABC12-99ZZ",
  });
  assert.deepEqual(svc.parseTicketQrPayload("evt-abc12-99zz"), {
    ticketCode: "EVT-ABC12-99ZZ",
  });

  // Record a guest pass and verify door check-in + duplicate protection + wrong event protection
  await svc.recordGuestFromBooking({
    id: "bk-1",
    eventId: "evt-42",
    eventTitle: "Kigali Jazz Night",
    eventDate: "2026-12-25",
    eventTime: "19:00",
    eventLocation: "Kigali",
    eventImage: "concert",
    userId: "u-1",
    status: "confirmed",
    ticketCode: "EVT-ABC12-99ZZ",
    qrPayload: qr,
    quantity: 2,
    totalPrice: 50000,
    currency: "RWF",
    purchasedAt: new Date().toISOString(),
    isPaid: true,
    tierId: "vip",
    tierName: "VIP Pass",
    attendeeName: "Pacific Uwitonze",
    paymentMethod: "mtn_momo",
  });

  const wrong = await svc.scanTicketAtDoor("evt-999", qr, "Door Staff");
  assert.equal(wrong.kind, "wrong_event");

  const first = await svc.scanTicketAtDoor("evt-42", qr, "Door Staff");
  assert.equal(first.kind, "checked_in");
  assert.equal(first.guest.attendeeName, "Pacific Uwitonze");

  const duplicate = await svc.scanTicketAtDoor("evt-42", qr, "Door Staff");
  assert.equal(duplicate.kind, "already_checked_in");
});
