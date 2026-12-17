const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadService(api, fetch) {
  const source = fs.readFileSync(path.join(__dirname, "..", "services", "placeSuggestions.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("require", "exports", "process", "fetch", compiled)(
    (name) => {
      if (name === "@/utils/apiClient") return { api };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    exports,
    { env: {} },
    fetch,
  );
  return exports;
}

test("organiser suggestions use the venue API and ignore aborted results", async () => {
  const calls = [];
  const items = [{ id: "1", label: "Kigali", secondaryLabel: "", latitude: -1.94, longitude: 30.06 }];
  const service = loadService({
    get: async (url) => {
      calls.push(url);
      return { items };
    },
  }, () => { throw new Error("Unexpected external request"); });
  assert.deepEqual(await service.fetchVenueSuggestions("Ki"), []);
  assert.deepEqual(await service.fetchVenueSuggestions(" Kigali "), items);
  assert.deepEqual(calls, ["/api/v1/venues/search?q=Kigali&limit=6"]);

  const controller = new AbortController();
  controller.abort();
  assert.deepEqual(await service.fetchVenueSuggestions("Kigali", controller.signal), []);
  assert.equal(calls.length, 1);
});

test("public event map geocoding retains keyless Photon search", async () => {
  const urls = [];
  const service = loadService({ get: () => { throw new Error("Unexpected venue API request"); } }, async (url) => {
    urls.push(url);
    return {
      ok: true,
      json: async () => ({ features: [
        { properties: { name: "Arena", osm_id: 1 }, geometry: { coordinates: [30.06, -1.94] } },
        { properties: { name: "Hall", osm_id: 2 }, geometry: { coordinates: [30.07, -1.95] } },
      ] }),
    };
  });
  const items = await service.fetchPlaceSuggestions("Kigali");
  assert.match(urls[0], /^https:\/\/photon\.komoot\.io\/api\//);
  assert.equal(items[0].latitude, -1.94);
  assert.equal(items[0].longitude, 30.06);
});
