const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadTs(relPath, mocks = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", relPath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  const customRequire = (id) => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    return require(id);
  };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, customRequire);
  return mod.exports;
}

test("door scanner routes allow zero-friction guest access without login wall", () => {
  const { isGuestRoute } = loadTs("utils/guestAccess.ts");
  assert.equal(isGuestRoute(["scanner"]), true);
  assert.equal(isGuestRoute(["scanner", "GT7K-2M9P"]), true);
  assert.equal(isGuestRoute(["business", "guests", "123"]), false);
});

test("gateCheckInService normalizes invite codes and inspects signed QRs offline", () => {
  const storage = new Map();
  const svc = loadTs("services/gateCheckInService.ts", {
    "@react-native-async-storage/async-storage": {
      default: {
        getItem: async (k) => storage.get(k) ?? null,
        setItem: async (k, v) => void storage.set(k, v),
        removeItem: async (k) => void storage.delete(k),
      },
    },
    "react-native": { Platform: { OS: "ios" } },
    "@/utils/apiClient": {
      API_BASE: "http://localhost:3000",
      ApiError: class ApiError extends Error {},
      api: {},
      getToken: async () => null,
    },
  });

  assert.equal(svc.normalizeGateInviteInput("eventis:gate-invite:v1:GT7K-2M9P"), "GT7K-2M9P");
  assert.equal(svc.normalizeGateInviteInput("mobile://scanner/gt7k2m9p"), "GT7K-2M9P");
  assert.equal(svc.normalizeGateInviteInput("gt7k 2m9p"), "GT7K-2M9P");
  assert.equal(svc.normalizeGateInviteInput("short"), null);

  // Valid future signed token
  const futurePayload = Buffer.from(
    JSON.stringify({
      t: "pass-1",
      e: "event-123",
      c: "EVT-9K2M-4P8Q",
      x: Math.floor(Date.now() / 1000) + 3600,
      v: 1,
    }),
  ).toString("base64url");
  const validLocal = svc.inspectTicketPayloadLocally(`ev1.${futurePayload}.sigstub`);
  assert.equal(validLocal.validFormat, true);
  assert.equal(validLocal.eventId, "event-123");
  assert.equal(validLocal.ticketCode, "EVT-9K2M-4P8Q");
  assert.equal(validLocal.expired, false);

  // Expired signed token
  const expiredPayload = Buffer.from(
    JSON.stringify({
      t: "pass-2",
      e: "event-123",
      c: "EVT-OLD1-2222",
      x: Math.floor(Date.now() / 1000) - 3600,
      v: 1,
    }),
  ).toString("base64url");
  const expiredLocal = svc.inspectTicketPayloadLocally(`ev1.${expiredPayload}.sigstub`);
  assert.equal(expiredLocal.validFormat, true);
  assert.equal(expiredLocal.expired, true);

  // Manual code
  const manual = svc.inspectTicketPayloadLocally("evt-ab12-cd34");
  assert.equal(manual.validFormat, true);
  assert.equal(manual.ticketCode, "EVT-AB12-CD34");
});
