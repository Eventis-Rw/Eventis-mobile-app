const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// Exercise the real module against in-memory storage and a stub API; no RN runtime required.
let stored = new Map();
const storage = {
  getItem: async (key) => stored.get(key) ?? null,
  setItem: async (key, value) => {
    stored.set(key, value);
  },
};
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
let apiCalls = [];
let apiHandler = async () => undefined;
const api = {
  get: (p) => {
    apiCalls.push(["GET", p]);
    return apiHandler("GET", p);
  },
  post: (p, body) => {
    apiCalls.push(["POST", p, body]);
    return apiHandler("POST", p, body);
  },
  postForm: (p, form) => {
    apiCalls.push(["POST_FORM", p, form]);
    return apiHandler("POST_FORM", p, form);
  },
  put: (p, body) => {
    apiCalls.push(["PUT", p, body]);
    return apiHandler("PUT", p, body);
  },
  patch: (p, body) => {
    apiCalls.push(["PATCH", p, body]);
    return apiHandler("PATCH", p, body);
  },
  delete: (p) => {
    apiCalls.push(["DELETE", p]);
    return apiHandler("DELETE", p);
  },
};

function load(relPath, env, resolve) {
  const source = fs.readFileSync(path.join(__dirname, "..", relPath), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exportsObject = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      const mod = resolve(name);
      if (!mod) throw new Error(`Unexpected dependency: ${name}`);
      return mod;
    },
    exportsObject,
    { env },
  );
  return exportsObject;
}

const pictureRules = load("utils/findLovePhotos.ts", {}, () => undefined);
const rules = load("utils/findLoveProfile.ts", {}, () => undefined);
const profiles = load("constants/loveProfiles.ts", {}, () => undefined);
const membership = load("utils/findLoveMembership.ts", {}, () => undefined);
const ageCheck = load("utils/findLoveAgeVerification.ts", {}, () => undefined);
const connections = load("utils/findLoveConnections.ts", {}, () => undefined);
const ageRange = load("utils/findLoveAgeRange.ts", {}, () => undefined);
const legalContent = load("constants/legalContent.generated.ts", {}, () => undefined);
const findLoveLegal = load("constants/findLoveLegal.ts", {}, (name) => {
  if (name === "@/constants/legalContent.generated") return legalContent;
});
// The real API mapping layer, wired to the same stub API and storage as the service.
function loadApi(env) {
  return load("services/findLoveApi.ts", env, (name) => {
    if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: storage };
    if (name === "@/utils/apiClient") return { api, ApiError, EMAIL_DISPATCH_TIMEOUT_MS: 15000 };
    if (name === "@/utils/findLoveAgeRange") return ageRange;
    if (name === "@/utils/findLoveAgeVerification") return ageCheck;
    if (name === "@/utils/findLoveMembership") return membership;
    if (name === "@/utils/findLoveProfile") return rules;
    if (name === "@/utils/formDataFile") return { appendLocalFile: (form, field, uri) => form.append(field, uri) };
    if (name === "@/constants/findLoveLegal") return findLoveLegal;
  });
}

function loadService(env) {
  const findLoveApi = loadApi(env);
  return load("services/findLoveService.ts", env, (name) => {
    if (name === "@/services/findLoveApi") return findLoveApi;
    if (name === "@/utils/findLovePhotos") return pictureRules;
    if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: storage };
    if (name === "@/utils/findLoveAgeRange") return ageRange;
    if (name === "@/constants/loveProfiles") return profiles;
    if (name === "@/utils/apiClient") return { api, ApiError, EMAIL_DISPATCH_TIMEOUT_MS: 15000 };
    if (name === "@/utils/findLoveProfile") return rules;
    if (name === "@/utils/findLoveMembership") return membership;
    if (name === "@/utils/findLoveAgeVerification") return ageCheck;
    if (name === "react-native") return { Platform: { OS: "ios" } };
  });
}

const demo = loadService({});
const real = loadService({ EXPO_PUBLIC_FINDLOVE_ENABLED: "true", EXPO_PUBLIC_USE_FINDLOVE_API: "true" });

beforeEach(() => {
  stored = new Map();
  apiCalls = [];
  apiHandler = async () => undefined;
});

test("FindLove and its API are off unless explicitly switched on", () => {
  assert.equal(demo.FIND_LOVE_ENABLED, false);
  assert.equal(demo.USE_FINDLOVE_API, false);
  assert.equal(loadService({ EXPO_PUBLIC_FINDLOVE_ENABLED: "1" }).FIND_LOVE_ENABLED, false);
  assert.equal(real.FIND_LOVE_ENABLED, true);
  assert.equal(real.USE_FINDLOVE_API, true);
});

test("an age, when sent, must be a whole 18+; rows without one are kept with no age", () => {
  const base = { id: "p1", name: "Ana", gender: "female" };
  // The server stops sending ages once age search runs there.
  const noAge = demo.normalizeLoveProfile(base);
  assert.ok(noAge);
  assert.equal(noAge.age, undefined);
  assert.equal(demo.normalizeLoveProfile({ ...base, age: 17 }), null);
  assert.equal(demo.normalizeLoveProfile({ ...base, age: "abc" }), null);
  assert.equal(demo.normalizeLoveProfile({ ...base, age: 18.5 }), null);
  assert.equal(demo.normalizeLoveProfile({ ...base, age: null }), null);
  assert.equal(demo.normalizeLoveProfile({ ...base, age: 18 }).age, 18);
  assert.equal(demo.normalizeLoveProfile({ ...base, age: "24" }).age, 24);
});

test("rows are mapped to the FindLove profile model", () => {
  assert.equal(demo.normalizeLoveProfile({ age: 22 }), null);
  const profile = demo.normalizeLoveProfile({
    id: 7,
    age: 30,
    displayName: "Kalisa",
    handle: "kalisa_k",
    gender: "male",
    accountType: "private",
    online: true,
    neighbourhood: "Remera",
    connectionStatus: "connected",
  });
  assert.equal(profile.id, "7");
  assert.equal(profile.username, "kalisa_k");
  assert.equal(profile.name, "Kalisa");
  assert.equal(profile.gender, "Man");
  assert.equal(profile.accountType, "private");
  assert.equal(profile.isOnline, true);
  assert.equal(profile.neighborhood, "Remera");
  assert.equal(profile.connectionStatus, "connected");
  const withGoal = demo.normalizeLoveProfile({ id: "g", age: 26, gender: "F", relationship_goal: "long-term relationship", looking_for: "  A kind soul " });
  assert.equal(withGoal.relationshipGoal, "Long-term relationship");
  assert.equal(withGoal.lookingFor, "A kind soul");
  assert.equal(demo.normalizeLoveProfile({ id: "h", age: 26, gender: "F", relationshipGoal: "secret" }).relationshipGoal, undefined);

  const sparse = demo.normalizeLoveProfile({ id: "x", age: 21, gender: "F", accountType: "secret", connectionStatus: "weird" });
  assert.equal(sparse.accountType, "public");
  // A membership object decides the badge: unpaid or expired Private shows as Public.
  const row = { id: "m", age: 25, gender: "F" };
  assert.equal(demo.normalizeLoveProfile({ ...row, accountType: "private", membership: { type: "private", status: "pending_payment" } }).accountType, "public");
  assert.equal(demo.normalizeLoveProfile({ ...row, membership: { type: "private", status: "active", expiresAt: "2000-01-01T00:00:00Z" } }).accountType, "public");
  assert.equal(demo.normalizeLoveProfile({ ...row, membership: { type: "private", status: "active" } }).accountType, "private");
  assert.equal(sparse.isOnline, false);
  assert.equal(sparse.neighborhood, undefined);
  assert.equal(sparse.connectionStatus, "none");
});

test("both list response shapes are read and invalid rows filtered", () => {
  const rows = [{ id: "a", age: 20, gender: "woman" }, { id: "b", age: 16, gender: "man" }, { id: "c", age: 30, gender: "they" }, null];
  assert.deepEqual(demo.readLoveProfilesResponse(rows).map((p) => p.id), ["a"]);
  assert.deepEqual(demo.readLoveProfilesResponse({ profiles: rows }).map((p) => p.id), ["a"]);
  assert.deepEqual(demo.readLoveProfilesResponse({ data: rows }), []);
});

test("every mock profile passes the same rules as server data", () => {
  for (const profile of profiles.MOCK_LOVE_PROFILES) {
    assert.ok(demo.normalizeLoveProfile(profile), `${profile.id} would be dropped`);
    assert.ok(profile.username && profile.country, `${profile.id} is missing new fields`);
    if (rules.neighborhoodsFor(profile.country).length) assert.ok(profile.neighborhood, `${profile.id} has no neighbourhood`);
  }
});

test("demo mode never calls the API and remembers connection requests", async () => {
  const target = profiles.MOCK_LOVE_PROFILES.find((p) => (p.connectionStatus ?? "none") === "none");
  assert.equal(await demo.requestLoveConnection(target.id), "pending");
  await demo.requestLoveConnection(target.id);

  const list = await demo.fetchLoveProfiles();
  assert.equal(list.find((p) => p.id === target.id).connectionStatus, "pending");
  assert.equal(list.find((p) => p.connectionStatus === "connected")?.connectionStatus, "connected");
  assert.equal(Object.keys(JSON.parse(stored.get("@eventis_love_demo_connections_v2"))).length, 1);
  assert.deepEqual(apiCalls, []);
});

test("demo: requests saved by the old version are still pending", async () => {
  const target = profiles.MOCK_LOVE_PROFILES.find((p) => (p.connectionStatus ?? "none") === "none");
  stored.set("@eventis_love_demo_requests_v1", JSON.stringify([target.id]));
  assert.equal((await demo.fetchLoveProfiles()).find((p) => p.id === target.id).connectionStatus, "pending");
});

test("demo: received requests can be accepted or declined", async () => {
  const [first, second] = profiles.MOCK_LOVE_PROFILES.filter((p) => p.connectionStatus === "received");
  assert.ok(first && second, "the demo has two received requests");
  assert.ok(first.requestMessage, "a received request carries its message");

  assert.equal(await demo.respondToLoveConnection(first.id, true), "connected");
  assert.equal(await demo.respondToLoveConnection(second.id, false), "none");
  const list = await demo.fetchLoveProfiles();
  assert.equal(list.find((p) => p.id === first.id).connectionStatus, "connected");
  assert.equal(list.find((p) => p.id === second.id).connectionStatus, "none");
  assert.deepEqual(apiCalls, []);
});

test("demo: connecting with someone who asked first accepts, whatever the membership", async () => {
  const asker = profiles.MOCK_LOVE_PROFILES.find((p) => p.connectionStatus === "received");
  await demo.saveMyLoveProfile("u1", validInput, true);
  assert.equal(await demo.requestLoveConnection(asker.id, "u1"), "connected");
});

test("demo: a sent request can be cancelled, including a seeded one", async () => {
  const seeded = profiles.MOCK_LOVE_PROFILES.find((p) => p.connectionStatus === "pending");
  await demo.cancelLoveConnection(seeded.id);
  assert.equal((await demo.fetchLoveProfiles()).find((p) => p.id === seeded.id).connectionStatus, "none");
});

test("demo: the auto-accept member accepts a request after a while", async () => {
  await demo.requestLoveConnection("love-ineza");
  assert.equal((await demo.fetchLoveProfiles()).find((p) => p.id === "love-ineza").connectionStatus, "pending");
  const saved = JSON.parse(stored.get("@eventis_love_demo_connections_v2"));
  saved["love-ineza"].at = Date.now() - 60_000;
  stored.set("@eventis_love_demo_connections_v2", JSON.stringify(saved));
  assert.equal((await demo.fetchLoveProfiles()).find((p) => p.id === "love-ineza").connectionStatus, "connected");
});

test("real mode: request message, accept, decline and cancel use the API", async () => {
  const other = (id) => apiProfileRow({ id, username: `m.${id}` });
  apiHandler = async () => ({ connection: { id: "c1", status: "PENDING", direction: "outgoing", otherProfile: other("p1") } });
  assert.equal(await real.requestLoveConnection("p1", "u1", "Hi there"), "pending");
  assert.deepEqual(apiCalls[0], ["POST", "/api/v1/findlove/connections", { profileId: "p1", message: "Hi there" }]);

  // Accept/decline need the connection id, which comes from the connections list.
  apiHandler = async (_method, p) =>
    p.includes("direction=incoming")
      ? {
          items: [
            { id: "c2", status: "PENDING", direction: "incoming", message: "Hello", otherProfile: other("p2") },
            { id: "c3", status: "PENDING", direction: "incoming", otherProfile: other("p3") },
          ],
        }
      : { items: [] };
  const rows = await real.fetchLoveProfiles();
  assert.equal(rows.find((row) => row.id === "p2").requestMessage, "Hello", "the request note reaches the screens");

  apiCalls = [];
  apiHandler = async (_method, _p, body) => ({ connection: { id: "c2", status: body.status, direction: "incoming", otherProfile: other("p2") } });
  assert.equal(await real.respondToLoveConnection("p2", true), "connected");
  assert.deepEqual(apiCalls[0], ["PATCH", "/api/v1/findlove/connections/c2", { status: "ACCEPTED" }]);
  apiHandler = async (_method, _p, body) => ({ connection: { id: "c3", status: body.status, direction: "incoming", otherProfile: other("p3") } });
  assert.equal(await real.respondToLoveConnection("p3", false), "none");
  assert.deepEqual(apiCalls[1], ["PATCH", "/api/v1/findlove/connections/c3", { status: "DECLINED" }]);

  await assert.rejects(real.respondToLoveConnection("unknown", true), /no longer waiting/);
  // Cancelling a pending connection calls DELETE /connections/:id (and falls back to PATCH REMOVED).
  apiCalls = [];
  apiHandler = async () => ({ ok: true });
  await real.cancelLoveConnection("p2");
  assert.deepEqual(apiCalls[0], ["DELETE", "/api/v1/findlove/connections/c2"]);
  assertOnlyLocalExtras();
});

test("received requests and their message come from the API", () => {
  const row = { id: "x", age: 25, gender: "F" };
  assert.equal(demo.normalizeLoveProfile({ ...row, connectionStatus: "received", requestMessage: " Hello " }).requestMessage, "Hello");
  assert.equal(demo.normalizeLoveProfile({ ...row, connectionStatus: "received" }).connectionStatus, "received");
  assert.equal(demo.normalizeLoveProfile({ ...row, connectionStatus: "incoming" }).connectionStatus, "received");
  assert.equal(demo.normalizeLoveProfile({ ...row, connectionStatus: "sent" }).connectionStatus, "pending");
});

test("one message each before connecting; connected members chat freely", () => {
  const own = (id) => ({ id, own: true, kind: "text", text: "hi", sentAt: "2026-10-28T10:00:00Z" });
  const theirs = { id: "t", own: false, kind: "text", text: "hey", sentAt: "2026-10-28T09:00:00Z" };
  assert.equal(connections.messagesLeft("none", undefined), 1);
  assert.equal(connections.messagesLeft("pending", { messages: [theirs] }), 1, "their messages don't count");
  assert.equal(connections.messagesLeft("pending", { messages: [own("a")] }), 0);
  assert.equal(connections.messagesLeft("received", { messages: [theirs, own("a")] }), 0);
  assert.equal(connections.messagesLeft("connected", { messages: [own("a"), own("b")] }), Infinity);
  assert.equal(connections.validateLoveRequestMessage("  "), "Write a message first.");
  assert.match(connections.validateLoveRequestMessage("x".repeat(connections.LOVE_REQUEST_MESSAGE_MAX + 1)), /under/);
  assert.equal(connections.validateLoveRequestMessage("Hello!"), undefined);
});

test("real mode uses the server's status and surfaces errors", async () => {
  apiHandler = async (_method, p) =>
    p.startsWith("/api/v1/findlove/discover")
      ? { items: [apiProfileRow({ id: "srv" }), apiProfileRow({ id: "other", username: "other.one" })] }
      : p.includes("direction=accepted")
        ? { items: [{ id: "c1", status: "ACCEPTED", direction: "outgoing", otherProfile: apiProfileRow({ id: "srv" }) }] }
        : { items: [] };
  const list = await real.fetchLoveProfiles();
  assert.deepEqual(
    list.map((p) => [p.id, p.connectionStatus]),
    [["srv", "connected"], ["other", "none"]],
  );
  assert.deepEqual(apiCalls[0], ["GET", "/api/v1/findlove/discover?page=1&limit=100"]);
  assert.deepEqual(
    apiCalls.slice(1).map((call) => call[1]),
    ["incoming", "outgoing", "accepted"].map((direction) => `/api/v1/findlove/connections?direction=${direction}`),
  );

  // Asking someone who already asked you accepts their request instead.
  apiHandler = async () => ({ connection: { id: "c9", status: "ACCEPTED", direction: "incoming" } });
  assert.equal(await real.requestLoveConnection("someone"), "connected");
  apiHandler = async () => undefined;
  assert.equal(await real.requestLoveConnection("c"), "pending");

  apiHandler = async () => {
    throw new ApiError(503, "Service unavailable");
  };
  await assert.rejects(real.fetchLoveProfiles(), /Service unavailable/);
  await assert.rejects(real.requestLoveConnection("c"), /Service unavailable/);
  apiHandler = async () => {
    throw new ApiError(403, "Private members only");
  };
  await assert.rejects(real.requestLoveConnection("c"), (err) => err.name === "MembershipRequiredError");
  assert.equal(stored.size, 0);
});

// ---- Phase 1: entry, 18+ and the member's own profile ----

const TODAY = new Date(2026, 9, 15); // 15 Oct 2026, local time

test("age is counted in whole years and the 18th birthday is the cut-off", () => {
  assert.equal(rules.ageOn("2008-10-15", TODAY), 18);
  assert.equal(rules.ageOn("2008-10-16", TODAY), 17);
  assert.equal(rules.isAdult("2008-10-15", TODAY), true);
  assert.equal(rules.isAdult("2008-10-16", TODAY), false);
  assert.equal(rules.isAdult("not a date", TODAY), false);
});

test("date of birth inputs are parsed strictly", () => {
  assert.deepEqual(rules.parseDateOfBirth("5", "3", "1998", TODAY), { value: "1998-03-05" });
  assert.ok("error" in rules.parseDateOfBirth("31", "2", "1998", TODAY), "31 Feb rejected");
  assert.ok("error" in rules.parseDateOfBirth("1", "13", "1998", TODAY), "month 13 rejected");
  assert.ok("error" in rules.parseDateOfBirth("1", "1", "98", TODAY), "2-digit year rejected");
  assert.ok("error" in rules.parseDateOfBirth("", "1", "1998", TODAY), "missing day rejected");
  assert.ok("error" in rules.parseDateOfBirth("1", "1", "2030", TODAY), "future date rejected");
  assert.ok("error" in rules.parseDateOfBirth("1", "1", "1890", TODAY), "implausible year rejected");
});

test("usernames are lowercased and limited to safe characters", () => {
  assert.equal(rules.normalizeLoveUsername("  @Amara.K "), "amara.k");
  assert.equal(rules.validateLoveUsername("amara_k2"), undefined);
  assert.ok(rules.validateLoveUsername("ab"));
  assert.ok(rules.validateLoveUsername("a".repeat(21)));
  assert.ok(rules.validateLoveUsername("2amara"));
  assert.ok(rules.validateLoveUsername("amara k"));
  assert.ok(rules.validateLoveUsername("amara."));
  assert.ok(rules.validateLoveUsername("am..ara"));
  assert.equal(rules.validateLoveGender("Woman"), undefined);
  assert.ok(rules.validateLoveGender("They"));
  assert.equal(rules.validateLoveInterestedIn("All"), undefined);
  assert.ok(rules.validateLoveInterestedIn(undefined));
});

const validInput = {
  username: "New.Member",
  gender: "Woman",
  interestedIn: "Man",
  dateOfBirth: "1998-03-05",
  accountType: "public",
  photoUrls: ["file:///a.jpg", "file:///background.jpg"],
  country: "RW",
  confirmedAdult: true,
};

// ---- Real API fixtures (shapes from Eventis-api /api/v1/findlove/*) ----

const LOCAL_EXTRAS_KEY = "@eventis_love_api_local_extras_v1";
/** A profile row as the API returns it. */
const apiProfileRow = (over = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  userId: "u1",
  username: "new.member",
  gender: "WOMAN",
  interestedIn: "MEN",
  dateOfBirth: "1998-03-05",
  age: 28,
  country: "RW",
  city: "",
  neighborhood: "",
  occupation: null,
  bio: null,
  interests: [],
  relationshipGoal: null,
  lookingFor: null,
  photos: [
    { key: "love/a.jpg", url: "https://cdn.example/love/a.jpg", position: 0, isPrimary: true },
    { key: "love/background.jpg", url: "https://cdn.example/love/background.jpg", position: 1, isPrimary: false },
  ],
  createdAt: "2026-11-01T10:00:00.000Z",
  ...over,
});
/** Answers uploads with a key, and every other call with `reply(method, path, body)`. */
const withUploads = (reply) => async (method, p, body) =>
  method === "POST_FORM" ? { key: `uploads/${apiCalls.length}`, url: null } : reply(method, p, body);
/** Real mode may only keep its local extras (mocked membership, age range) on the device. */
const assertOnlyLocalExtras = () =>
  assert.ok([...stored.keys()].every((key) => key === LOCAL_EXTRAS_KEY), "real mode never writes demo storage");

test("own-profile input breaking a rule is rejected with the field name", () => {
  const field = (input, isNew = true) => {
    try {
      demo.checkMyLoveProfileInput(input, isNew, TODAY);
      return null;
    } catch (err) {
      return err.field;
    }
  };
  assert.equal(field(validInput), null);
  assert.equal(field({ ...validInput, dateOfBirth: "2010-01-01" }), "dateOfBirth");
  assert.equal(field({ ...validInput, confirmedAdult: false }), "confirmedAdult");
  assert.equal(field({ ...validInput, confirmedAdult: false }, false), null, "edits don't re-ask");
  assert.equal(field({ ...validInput, gender: "They" }), "gender");
  assert.equal(field({ ...validInput, interestedIn: undefined }), "interestedIn");
  assert.equal(field({ ...validInput, photoUrls: [] }), "photoUrls", "profile and background pictures are required");
  assert.equal(field({ ...validInput, photoUrls: ["1", "2", "3", "4"] }), null);
  assert.equal(field({ ...validInput, photoUrls: ["1", "2", "3", "4", "5"] }), "photoUrls");
  assert.equal(field({ ...validInput, username: "x" }), "username");
  assert.equal(field({ ...validInput, country: undefined }), "country");
  assert.equal(field({ ...validInput, country: "XX" }), "country", "only listed countries");
});

test("demo mode creates, reloads and updates a profile per account", async () => {
  assert.equal(await demo.fetchMyLoveProfile("u1"), null);
  const created = await demo.saveMyLoveProfile("u1", validInput, true);
  assert.equal(created.username, "new.member");
  assert.equal((await demo.fetchMyLoveProfile("u1")).username, "new.member");
  assert.equal(await demo.fetchMyLoveProfile("u2"), null, "other accounts don't see it");

  const updated = await demo.saveMyLoveProfile("u1", { ...validInput, username: "renamed", confirmedAdult: undefined }, false);
  assert.equal(updated.username, "renamed");
  assert.equal(updated.createdAt, created.createdAt);
  assert.deepEqual(apiCalls, []);
});

test("demo mode rejects a username another member already uses", async () => {
  const taken = profiles.MOCK_LOVE_PROFILES[0].username.toUpperCase();
  await assert.rejects(demo.saveMyLoveProfile("u1", { ...validInput, username: taken }, true), (err) => err.field === "username");
  assert.equal(stored.size, 0);
});

test("real mode: null means no profile, 409 means username taken, other errors surface", async () => {
  apiHandler = async () => null;
  assert.equal(await real.fetchMyLoveProfile("u1"), null);
  assert.deepEqual(apiCalls[0], ["GET", "/api/v1/findlove/profile"]);

  apiHandler = async () => {
    throw new ApiError(500, "Server error");
  };
  await assert.rejects(real.fetchMyLoveProfile("u1"), /Server error/);

  apiHandler = withUploads(() => {
    throw new ApiError(409, "Conflict");
  });
  await assert.rejects(real.saveMyLoveProfile("u1", validInput, true), (err) => err.field === "username");
});

test("real mode creates with POST, updates with PATCH + PUT photos and reads the reply", async () => {
  apiHandler = withUploads(() => apiProfileRow());
  const created = await real.saveMyLoveProfile("u1", validInput, true);
  const [upload] = apiCalls;
  const create = apiCalls.find(([method, endpoint]) => method === "POST" && endpoint.endsWith("/profile"));
  assert.equal(upload[0], "POST_FORM", "a local photo is uploaded first");
  assert.equal(upload[2].get("purpose"), "LOVE_PHOTO");
  assert.equal(create[0], "POST");
  assert.equal(create[1], "/api/v1/findlove/profile");
  assert.equal(create[2].username, "new.member");
  assert.equal(create[2].gender, "WOMAN");
  assert.equal(create[2].interestedIn, "MEN");
  assert.deepEqual(create[2].photoKeys, ["uploads/1", "uploads/2"]);
  assert.equal(created.gender, "Woman");
  assert.equal(created.interestedIn, "Man");
  assert.deepEqual(created.photoUrls, ["https://cdn.example/love/a.jpg", "https://cdn.example/love/background.jpg"]);

  // An unchanged photo goes back as its key, not a new upload, and username edits are sent in PATCH.
  apiCalls = [];
  await real.saveMyLoveProfile("u1", { ...validInput, username: "renamed.member", photoUrls: created.photoUrls }, false);
  assert.deepEqual(apiCalls.map((call) => [call[0], call[1]]), [
    ["PATCH", "/api/v1/findlove/profile"],
    ["PUT", "/api/v1/findlove/profile/photos"],
    ["GET", "/api/v1/findlove/subscription"],
  ]);
  assert.equal(apiCalls[0][2].username, "renamed.member", "username updates are sent in PATCH");
  assert.deepEqual(apiCalls[1][2], { photoKeys: ["love/a.jpg", "love/background.jpg"] });

  // A 409 on PATCH surfaces as a username input error without uploading photos.
  apiCalls = [];
  apiHandler = async () => {
    throw new ApiError(409, "That username is already taken");
  };
  await assert.rejects(
    real.saveMyLoveProfile("u1", { ...validInput, username: "taken.name" }, false),
    (err) => err.field === "username",
  );
  assert.deepEqual(apiCalls.map((call) => call[0]), ["PATCH"], "fails fast before uploading photos");

  apiHandler = withUploads(() => ({ unexpected: true }));
  await assert.rejects(real.saveMyLoveProfile("u1", validInput, false), /unexpected reply/);
  assertOnlyLocalExtras();
});
test("bio, interests and neighbourhood are optional but checked when given", () => {
  const field = (input) => {
    try {
      demo.checkMyLoveProfileInput({ ...validInput, ...input }, false, TODAY);
      return null;
    } catch (err) {
      return err.field;
    }
  };
  assert.equal(field({ bio: "Coffee and concerts", interests: ["Coffee", "Dance"], neighborhood: "Remera" }), null);
  assert.equal(field({ bio: "x".repeat(rules.LOVE_BIO_MAX + 1) }), "bio");
  assert.equal(field({ interests: ["Coffee", "Dance", "Art", "Books", "Food", "Travel"] }), "interests");
  assert.equal(field({ interests: ["Knitting"] }), "interests", "only listed interests");
  assert.equal(field({ neighborhood: "Exact GPS spot" }), "neighborhood", "only listed neighbourhoods");
  assert.equal(field({ relationshipGoal: "Marriage", lookingFor: "Someone kind" }), null);
  assert.equal(field({ relationshipGoal: "Anything" }), "relationshipGoal", "only listed goals");
  assert.equal(field({ lookingFor: "x".repeat(rules.LOVE_LOOKING_FOR_MAX + 1) }), "lookingFor");
});

test("extras are saved, trimmed and read back; empty ones are dropped", async () => {
  await demo.saveMyLoveProfile("u1", validInput, true);
  const saved = await demo.saveMyLoveProfile(
    "u1",
    { ...validInput, bio: "  Hi there  ", interests: ["Coffee", "Coffee", "Dance"], neighborhood: "Remera" },
    false,
  );
  assert.equal(saved.bio, "Hi there");
  assert.deepEqual(saved.interests, ["Coffee", "Dance"]);
  assert.equal(saved.neighborhood, "Remera");
  const reloaded = await demo.fetchMyLoveProfile("u1");
  assert.deepEqual([reloaded.bio, reloaded.interests, reloaded.neighborhood], ["Hi there", ["Coffee", "Dance"], "Remera"]);

  const cleared = await demo.saveMyLoveProfile("u1", { ...validInput, bio: "   ", interests: [], neighborhood: undefined }, false);
  assert.equal(cleared.bio, undefined);
  assert.equal(cleared.neighborhood, undefined);

  apiCalls = [];
  apiHandler = withUploads(() => apiProfileRow());
  await real.saveMyLoveProfile("u1", { ...validInput, bio: " Hey ", neighborhood: "Kiyovu" }, false);
  const patch = apiCalls.find((call) => call[0] === "PATCH");
  assert.equal(patch[2].bio, "Hey");
  assert.equal(patch[2].neighborhood, "Kiyovu");
  assert.equal(patch[2].city, "Kigali", "the city comes from the neighbourhood");

  apiCalls = [];
  await real.saveMyLoveProfile("u1", { ...validInput, bio: "   ", neighborhood: undefined }, false);
  const clearPatch = apiCalls.find((call) => call[0] === "PATCH");
  assert.equal(clearPatch[2].bio, null);
  assert.equal(clearPatch[2].neighborhood, "", "clearing neighbourhood sends empty string");
  assert.equal(clearPatch[2].city, "", "clearing neighbourhood clears city");
});
// ---- Phase 2: discovery ----

const discovery = load("utils/findLoveDiscovery.ts", {}, (name) => (name === "@/utils/findLoveAgeRange" ? ageRange : undefined));
const NOW = Date.parse("2026-10-15T12:00:00Z");
const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const person = (over) => ({
  username: "x",
  gender: "Woman",
  isOnline: false,
  bio: "",
  interests: [],
  ...over,
});

test("presence: online within 5 min, recent within 24 h, otherwise away", () => {
  assert.equal(discovery.presenceOf(person({ lastActiveAt: ago(0) }), NOW), "online");
  assert.equal(discovery.presenceOf(person({ lastActiveAt: ago(5) }), NOW), "online");
  assert.equal(discovery.presenceOf(person({ lastActiveAt: ago(6) }), NOW), "recent");
  assert.equal(discovery.presenceOf(person({ lastActiveAt: ago(24 * 60) }), NOW), "recent");
  assert.equal(discovery.presenceOf(person({ lastActiveAt: ago(24 * 60 + 1) }), NOW), "away");
  // A stale isOnline flag can't override an old timestamp...
  assert.equal(discovery.presenceOf(person({ isOnline: true, lastActiveAt: ago(60 * 48) }), NOW), "away");
  // ...but is used when no timestamp is sent.
  assert.equal(discovery.presenceOf(person({ isOnline: true }), NOW), "online");
  assert.equal(discovery.presenceOf(person({ lastActiveAt: "garbage" }), NOW), "away");
});

test("presence labels", () => {
  assert.equal(discovery.presenceLabel(person({ lastActiveAt: ago(2) }), NOW), "Online now");
  assert.equal(discovery.presenceLabel(person({ lastActiveAt: ago(12) }), NOW), "Active 12m ago");
  assert.equal(discovery.presenceLabel(person({ lastActiveAt: ago(185) }), NOW), "Active 3h ago");
  assert.equal(discovery.presenceLabel(person({ lastActiveAt: ago(60 * 30) }), NOW), null);
});


test("filters combine and results are ordered online, recent, away", () => {
  const list = [
    person({ username: "away_w", lastActiveAt: ago(60 * 48), neighborhood: "Remera" }),
    person({ username: "recent_m", gender: "Man", lastActiveAt: ago(120), interests: ["Coffee"] }),
    person({ username: "online_w", lastActiveAt: ago(1), neighborhood: "Remera", bio: "Jazz nights" }),
  ];
  const names = (filters) => discovery.filterProfiles(list, { ...discovery.DEFAULT_DISCOVERY_FILTERS, ...filters }, NOW).map((p) => p.username);
  assert.deepEqual(names({}), ["online_w", "recent_m", "away_w"]);
  assert.deepEqual(names({ gender: "Woman" }), ["online_w", "away_w"]);
  assert.deepEqual(names({ presence: "online" }), ["online_w"]);
  assert.deepEqual(names({ presence: "recent" }), ["online_w", "recent_m"], "recent includes online");
  assert.deepEqual(names({ neighborhood: "Remera" }), ["online_w", "away_w"]);
  assert.deepEqual(names({ query: "@ONLINE" }), ["online_w"], "username search ignores @ and case");
  assert.deepEqual(names({ query: "coffee" }), ["recent_m"]);
  assert.deepEqual(names({ query: "jazz" }), ["online_w"]);
  assert.deepEqual(names({ query: "man" }), [], "gender is not text-searchable");
  assert.equal(discovery.activeFilterCount({ gender: "Man", presence: "online", neighborhood: "Remera", query: "" }), 3);
  const forMen = discovery.defaultFiltersFor("Man");
  assert.equal(forMen.gender, "Man");
  assert.equal(discovery.activeFilterCount(forMen, forMen), 0, "the member's own preference is not an active filter");
  assert.equal(discovery.defaultFiltersFor(undefined).gender, "All");
});

// ---- Age-range search (ages never shown) ----

test("age ranges cover at least 5 years and stay within 18–70+", () => {
  assert.equal(ageRange.validateLoveAgeRange(undefined), undefined);
  assert.equal(ageRange.validateLoveAgeRange({ min: 25, max: 30 }), undefined);
  assert.match(ageRange.validateLoveAgeRange({ min: 25, max: 29 }), /at least 5 years/);
  assert.match(ageRange.validateLoveAgeRange({ min: 30, max: 30 }), /at least 5 years/);
  assert.match(ageRange.validateLoveAgeRange({ min: 17, max: 30 }), /18/);
  assert.match(ageRange.validateLoveAgeRange({ min: 20, max: 71 }), /70/);
  assert.match(ageRange.validateLoveAgeRange({ min: 20.5, max: 30 }), /whole/);
});

test("stepping one end pushes the other to keep the 5-year gap, within bounds", () => {
  assert.deepEqual(ageRange.stepAgeRange({ min: 25, max: 30 }, "min", 1), { min: 26, max: 31 });
  assert.deepEqual(ageRange.stepAgeRange({ min: 25, max: 30 }, "max", -1), { min: 24, max: 29 });
  assert.deepEqual(ageRange.stepAgeRange({ min: 25, max: 40 }, "min", 1), { min: 26, max: 40 });
  assert.deepEqual(ageRange.stepAgeRange({ min: 18, max: 23 }, "min", -1), { min: 18, max: 23 });
  assert.deepEqual(ageRange.stepAgeRange({ min: 18, max: 23 }, "max", -1), { min: 18, max: 23 });
  assert.deepEqual(ageRange.stepAgeRange({ min: 65, max: 70 }, "min", 1), { min: 65, max: 70 });
  assert.deepEqual(ageRange.stepAgeRange({ min: 65, max: 70 }, "max", 1), { min: 65, max: 70 });
});

test("age range labels, query and API parsing", () => {
  assert.equal(ageRange.formatAgeRange(undefined), "Any age");
  assert.equal(ageRange.formatAgeRange({ min: 18, max: 70 }), "Any age");
  assert.equal(ageRange.formatAgeRange({ min: 25, max: 32 }), "25–32");
  assert.equal(ageRange.formatAgeRange({ min: 40, max: 70 }), "40+");
  assert.equal(ageRange.ageRangeQuery(undefined), "");
  assert.equal(ageRange.ageRangeQuery({ min: 25, max: 32 }), "ageMin=25&ageMax=32");
  assert.equal(ageRange.ageRangeQuery({ min: 40, max: 70 }), "ageMin=40", "70 means and older");
  assert.equal(ageRange.ageRangeQuery({ min: 18, max: 30 }), "ageMax=30");
  assert.deepEqual(ageRange.normalizeLoveAgeRange({ preferredAgeMin: 25, preferredAgeMax: 32 }), { min: 25, max: 32 });
  assert.deepEqual(ageRange.normalizeLoveAgeRange({ preferred_age_min: "30", preferred_age_max: 70 }), { min: 30, max: 70 });
  assert.deepEqual(ageRange.normalizeLoveAgeRange({ ageRange: { min: 22, max: 27 } }), { min: 22, max: 27 });
  assert.equal(ageRange.normalizeLoveAgeRange({ preferredAgeMin: 30, preferredAgeMax: 31 }), undefined, "too narrow = no preference");
  assert.equal(ageRange.normalizeLoveAgeRange({ preferredAgeMin: null, preferredAgeMax: null }), undefined);
  assert.equal(ageRange.normalizeLoveAgeRange({}), undefined);
});

test("the saved range is the starting filter, not an active one; a different range is", () => {
  const defaults = discovery.defaultFiltersFor("Woman", { min: 25, max: 32 });
  assert.deepEqual(defaults.ageRange, { min: 25, max: 32 });
  assert.equal(discovery.activeFilterCount(defaults, defaults), 0);
  assert.equal(discovery.activeFilterCount({ ...defaults, ageRange: { min: 25, max: 35 } }, defaults), 1);
  assert.equal(discovery.activeFilterCount({ ...defaults, ageRange: undefined }, defaults), 1);
  assert.equal(discovery.defaultFiltersFor("Woman", { min: 18, max: 70 }).ageRange, undefined, "18–70+ is any age");
});

test("demo: the profile list carries no ages; age search returns only matching ids", async () => {
  const list = await demo.fetchLoveProfiles("RW");
  assert.ok(list.length > 0);
  assert.ok(list.every((p) => !("age" in p)), "no ages reach the phone");
  assert.equal(await demo.fetchLoveProfileIdsInAgeRange("RW", undefined), null, "any age: no search");
  const ids = await demo.fetchLoveProfileIdsInAgeRange("RW", { min: 25, max: 30 });
  const expected = profiles.MOCK_LOVE_PROFILES.filter((p) => p.country === "RW" && p.age >= 25 && p.age <= 30).map((p) => p.id);
  assert.deepEqual([...ids].sort(), expected.sort());
  assert.ok(ids.size < list.length, "the demo range leaves someone out");
  await assert.rejects(demo.fetchLoveProfileIdsInAgeRange("RW", { min: 30, max: 31 }), /at least 5 years/);
  assert.deepEqual(apiCalls, []);
});

test("real mode: age search goes to the server as query params", async () => {
  apiHandler = async () => ({ items: [apiProfileRow({ id: "a" }), apiProfileRow({ id: "b", gender: "MAN" })] });
  const ids = await real.fetchLoveProfileIdsInAgeRange("RW", { min: 25, max: 32 });
  assert.deepEqual(apiCalls[0], ["GET", "/api/v1/findlove/discover?page=1&limit=100&country=RW&minAge=25&maxAge=32"]);
  assert.deepEqual([...ids], ["a", "b"]);
  await real.fetchLoveProfileIdsInAgeRange(undefined, { min: 40, max: 70 });
  assert.deepEqual(apiCalls[1], ["GET", "/api/v1/findlove/discover?page=1&limit=100&minAge=40"], "70+ has no upper limit");
});

test("the preferred range is kept on the device in real mode, and checked", async () => {
  // The backend doesn't store the preferred range yet, so it never goes to the server.
  apiHandler = withUploads(() => apiProfileRow());
  const saved = await real.saveMyLoveProfile("u1", { ...validInput, ageRange: { min: 25, max: 32 } }, false);
  assert.ok(apiCalls.every((call) => call[2]?.ageRange === undefined && call[2]?.preferredAgeMin === undefined));
  assert.deepEqual(saved.ageRange, { min: 25, max: 32 });
  apiHandler = async () => apiProfileRow();
  assert.deepEqual((await real.fetchMyLoveProfile("u1")).ageRange, { min: 25, max: 32 }, "read back from the device");

  apiHandler = withUploads(() => apiProfileRow());
  const cleared = await real.saveMyLoveProfile("u1", { ...validInput, ageRange: undefined }, false);
  assert.equal(cleared.ageRange, undefined);

  await assert.rejects(
    real.saveMyLoveProfile("u1", { ...validInput, ageRange: { min: 30, max: 32 } }, false),
    (err) => err.field === "ageRange",
  );

  const demoSaved = await demo.saveMyLoveProfile("u2", { ...validInput, ageRange: { min: 22, max: 28 } }, true);
  assert.deepEqual(demoSaved.ageRange, { min: 22, max: 28 });
  assert.deepEqual((await demo.fetchMyLoveProfile("u2")).ageRange, { min: 22, max: 28 });
});

test("demo list gives every member a last-active time and includes a private member", async () => {
  const list = await demo.fetchLoveProfiles();
  assert.ok(list.every((p) => typeof p.lastActiveAt === "string"));
  assert.ok(list.some((p) => discovery.presenceOf(p) === "online"));
  assert.ok(list.some((p) => discovery.presenceOf(p) === "recent"));
  assert.ok(list.some((p) => p.accountType === "private"), "a Private demo member is listed: everyone can discover them");
  for (const p of list) {
    if (p.neighborhood) assert.ok(rules.LOVE_NEIGHBORHOODS.some((n) => n.name === p.neighborhood), `${p.id} neighbourhood not in list`);
  }
});
// ---- Task 2: Public and Private membership ----

const DAY = 24 * 60 * 60 * 1000;

test("only an active, unexpired Private membership counts as Private", () => {
  const now = Date.UTC(2026, 9, 16);
  assert.equal(membership.activeAccountType(undefined, now), "public");
  assert.equal(membership.activeAccountType({ type: "public", status: "active" }, now), "public");
  assert.equal(membership.activeAccountType({ type: "private", status: "pending_payment" }, now), "public", "no privileges before payment");
  assert.equal(membership.activeAccountType({ type: "private", status: "expired" }, now), "public");
  assert.equal(membership.activeAccountType({ type: "private", status: "active" }, now), "private");
  assert.equal(membership.activeAccountType({ type: "private", status: "active", expiresAt: new Date(now + DAY).toISOString() }, now), "private");
  assert.equal(membership.activeAccountType({ type: "private", status: "active", expiresAt: new Date(now).toISOString() }, now), "public");
  assert.equal(membership.activeAccountType({ type: "private", status: "active", expiresAt: "garbage" }, now), "public");
});

test("FindLove needs a paid, unexpired plan of either type", () => {
  const now = Date.UTC(2026, 9, 16);
  assert.equal(membership.hasActiveMembership(undefined, now), false);
  assert.equal(membership.hasActiveMembership({ type: "public", status: "pending_payment" }, now), false);
  assert.equal(membership.hasActiveMembership({ type: "public", status: "expired" }, now), false);
  assert.equal(membership.hasActiveMembership({ type: "public", status: "active", expiresAt: new Date(now + DAY).toISOString() }, now), true);
  assert.equal(membership.hasActiveMembership({ type: "public", status: "active", expiresAt: new Date(now).toISOString() }, now), false);
  assert.equal(membership.hasActiveMembership({ type: "private", status: "active", expiresAt: new Date(now + DAY).toISOString() }, now), true);
});

test("both types offer weekly, monthly and yearly plans; only the price differs", () => {
  assert.deepEqual(
    membership.MEMBERSHIP_INTERVALS.map((i) => i.id),
    ["week", "month", "year"],
  );
  for (const type of ["public", "private"]) {
    for (const { id, periodDays } of membership.MEMBERSHIP_INTERVALS) {
      const plan = membership.membershipPlan(type, id);
      assert.equal(plan.id, `findlove_${type}_${id}`);
      assert.equal(plan.periodDays, periodDays);
      assert.ok(plan.price > 0);
    }
    assert.equal(membership.cheapestPlan(type).interval, "week");
  }
  for (const { id } of membership.MEMBERSHIP_INTERVALS) {
    assert.ok(membership.membershipPlan("private", id).price > membership.membershipPlan("public", id).price, `Private costs more (${id})`);
  }
  assert.equal(membership.membershipPlan("public", "bogus").interval, "month", "unknown period falls back to monthly");
  assert.equal(membership.formatMembershipPrice(24999), "RWF 24,999");
});

test("demo: paying for Public opens FindLove without Private privileges", async () => {
  await demo.saveMyLoveProfile("u1", validInput, true);
  const result = await demo.buyMembership("u1", { type: "public", interval: "week", paymentMethod: "mtn_momo", payerPhone: "+250788000000" });
  assert.equal(result.status, "succeeded");
  const mine = await demo.fetchMyLoveProfile("u1");
  assert.equal(membership.hasActiveMembership(mine.membership), true);
  assert.equal(membership.activeAccountType(mine.membership), "public");
  const days = (Date.parse(mine.membership.expiresAt) - Date.now()) / DAY;
  assert.ok(days > 6.9 && days <= 7, "a weekly plan runs 7 days");
});

test("membership from the API never defaults to Private", () => {
  assert.deepEqual(membership.normalizeMembership(undefined), { type: "public", status: "pending_payment" });
  assert.deepEqual(membership.normalizeMembership({ type: "gold" }), { type: "public", status: "pending_payment" });
  assert.deepEqual(membership.normalizeMembership({ type: "public" }), { type: "public", status: "pending_payment" }, "never paid by default");
  assert.deepEqual(membership.normalizeMembership({ type: "private" }), { type: "private", status: "pending_payment" });
  assert.deepEqual(membership.normalizeMembership({ type: "private", status: "active", expiresAt: "2027-01-01T00:00:00Z" }), {
    type: "private",
    status: "active",
    expiresAt: "2027-01-01T00:00:00Z",
  });
});

test("connecting with a Private member needs Private; everyone may connect with Public", () => {
  assert.deepEqual(membership.canConnect("public", "public"), { allowed: true });
  assert.deepEqual(membership.canConnect("public", "private"), { allowed: false, reason: "upgrade_required" });
  assert.deepEqual(membership.canConnect("private", "private"), { allowed: true });
  assert.deepEqual(membership.canConnect("private", "public"), { allowed: true });
});

test("demo: choosing Private starts unpaid, and the profile form can't grant it", async () => {
  const created = await demo.saveMyLoveProfile("u1", { ...validInput, accountType: "private" }, true);
  assert.deepEqual(created.membership, { type: "private", status: "pending_payment" });
  assert.equal(membership.activeAccountType(created.membership), "public");

  const publicOne = await demo.saveMyLoveProfile("u2", { ...validInput, username: "other.one" }, true);
  assert.deepEqual(publicOne.membership, { type: "public", status: "pending_payment" }, "Public is paid too");
  assert.equal(membership.hasActiveMembership(publicOne.membership), false);
  // Editing with accountType "private" must not change the membership.
  const edited = await demo.saveMyLoveProfile("u2", { ...validInput, username: "other.one", accountType: "private" }, false);
  assert.deepEqual(edited.membership, { type: "public", status: "pending_payment" });
});

test("demo: a Public member is refused a Private member until payment succeeds", async () => {
  const privateMember = profiles.MOCK_LOVE_PROFILES.find((p) => p.accountType === "private" && (p.connectionStatus ?? "none") === "none");
  const publicMember = profiles.MOCK_LOVE_PROFILES.find((p) => p.accountType === "public" && (p.connectionStatus ?? "none") === "none");
  await demo.saveMyLoveProfile("u1", { ...validInput, accountType: "private" }, true);

  await assert.rejects(demo.requestLoveConnection(privateMember.id, "u1"), (err) => err instanceof demo.MembershipRequiredError);
  assert.equal(await demo.requestLoveConnection(publicMember.id, "u1"), "pending");

  assert.equal((await demo.buyMembership("u1", { type: "private", interval: "month", paymentMethod: "mtn_momo", payerPhone: "+250788000000" }, "failed")).status, "failed");
  assert.equal((await demo.buyMembership("u1", { type: "private", interval: "month", paymentMethod: "mtn_momo", payerPhone: "+250788000000" }, "cancelled")).status, "cancelled");
  assert.equal(membership.activeAccountType((await demo.fetchMyLoveProfile("u1")).membership), "public", "failed/cancelled grant nothing");
  await assert.rejects(demo.requestLoveConnection(privateMember.id, "u1"), (err) => err instanceof demo.MembershipRequiredError);

  assert.equal((await demo.buyMembership("u1", { type: "private", interval: "month", paymentMethod: "mtn_momo", payerPhone: "+250788000000" })).status, "succeeded");
  const mine = await demo.fetchMyLoveProfile("u1");
  assert.equal(membership.activeAccountType(mine.membership), "private");
  assert.ok(Date.parse(mine.membership.expiresAt) > Date.now());
  assert.equal(await demo.requestLoveConnection(privateMember.id, "u1"), "pending");
  assert.deepEqual(apiCalls, []);
});

test("real mode: 403 on connect means membership required", async () => {
  apiHandler = async () => {
    throw new ApiError(403, "Private membership required");
  };
  await assert.rejects(real.requestLoveConnection("p"), (err) => err instanceof real.MembershipRequiredError);
  apiHandler = async () => {
    throw new ApiError(500, "Boom");
  };
  await assert.rejects(real.requestLoveConnection("p"), (err) => !(err instanceof real.MembershipRequiredError) && /Boom/.test(err.message));
});

test("real mode: membership comes from the server, including after a profile edit", async () => {
  let subscription = { account_type: "private", has_active_subscription: false };
  apiHandler = withUploads((method, path) => path.endsWith("/subscription") ? subscription : apiProfileRow());
  const created = await real.saveMyLoveProfile("u1", { ...validInput, accountType: "private" }, true);
  assert.deepEqual(created.membership, { type: "private", status: "pending_payment" });
  subscription = { account_type: "private", has_active_subscription: true, subscription: { account_type: "private", expires_at: "2030-01-01T00:00:00.000Z" } };
  const updated = await real.saveMyLoveProfile("u1", { ...validInput, accountType: "public" }, false);
  assert.deepEqual(updated.membership, { type: "private", status: "active", expiresAt: "2030-01-01T00:00:00.000Z" });
  assertOnlyLocalExtras();
});

test("real mode requires receipt checkout and cannot activate a membership on the device", async () => {
  apiCalls = [];
  await assert.rejects(real.buyMembership("u1", { type: "private", interval: "year", paymentMethod: "airtel_money", payerPhone: "+250730000000" }), /manual payment flow/i);
  assert.deepEqual(apiCalls, []);
  assertOnlyLocalExtras();
});

// ---- ID age check ----

const idPhotos = {
  documentType: "national_id",
  photos: { front: "file:///front.jpg", back: "file:///back.jpg" },
  confirmedAdult: true,
};

test("age check replies never default to verified and attempts stay in range", () => {
  assert.deepEqual(ageCheck.normalizeAgeVerification(undefined), ageCheck.AGE_VERIFICATION_NOT_STARTED);
  assert.equal(ageCheck.normalizeAgeVerification({ status: "approved" }).status, "not_started");
  assert.equal(ageCheck.normalizeAgeVerification({ status: "verified" }).status, "verified");
  assert.equal(ageCheck.normalizeAgeVerification({ status: "failed", attemptsLeft: 99 }).attemptsLeft, ageCheck.MAX_AUTOMATIC_ATTEMPTS);
  assert.equal(ageCheck.normalizeAgeVerification({ status: "failed", attemptsLeft: -2 }).attemptsLeft, 0);
  assert.equal(ageCheck.normalizeAgeVerification({ status: "failed", attemptsLeft: "x" }).attemptsLeft, 0);
  assert.equal(ageCheck.isAgeVerified(null), false);
  assert.equal(ageCheck.normalizeAgeVerification({ status: "verified", dateOfBirth: "2000-02-29" }).dateOfBirth, "2000-02-29");
  assert.equal(ageCheck.normalizeAgeVerification({ status: "verified", dateOfBirth: "29/02/2000" }).dateOfBirth, undefined);
});

test("a national ID needs front and back; a passport only its photo page", () => {
  assert.deepEqual(ageCheck.missingSides("national_id", { front: "a" }), ["back"]);
  assert.deepEqual(ageCheck.missingSides("national_id", { front: "a", back: "b" }), []);
  assert.deepEqual(ageCheck.missingSides("passport", {}), ["front"]);
});

test("failed reads use up attempts, then the case goes to manual review", () => {
  let state = ageCheck.AGE_VERIFICATION_NOT_STARTED;
  for (let left = ageCheck.MAX_AUTOMATIC_ATTEMPTS - 1; left > 0; left--) {
    state = ageCheck.afterFailedRead(state, "Blurry");
    assert.equal(state.status, "failed");
    assert.equal(state.attemptsLeft, left);
    assert.equal(ageCheck.canSubmitAgeVerification(state), true);
  }
  state = ageCheck.afterFailedRead(state, "Blurry");
  assert.equal(state.status, "manual_review");
  assert.equal(ageCheck.canSubmitAgeVerification(state), false);
  assert.equal(ageCheck.describeAgeVerification({ status: "rejected", attemptsLeft: 0 }).action, null);
});

test("demo: the ID check is per account and follows the chosen outcome", async () => {
  assert.equal((await demo.fetchAgeVerification("u1")).status, "not_started");
  assert.equal((await demo.submitAgeVerification("u1", idPhotos, "unreadable")).status, "failed");
  assert.equal((await demo.fetchAgeVerification("u1")).attemptsLeft, ageCheck.MAX_AUTOMATIC_ATTEMPTS - 1);
  assert.equal((await demo.fetchAgeVerification("u2")).status, "not_started", "another account is unaffected");
  const verified = await demo.submitAgeVerification("u1", idPhotos, "verified");
  assert.equal(verified.status, "verified");
  assert.equal(rules.isAdult(verified.dateOfBirth), true, "a verified demo ID carries an adult date of birth");

  const rejected = await demo.submitAgeVerification("u2", idPhotos, "rejected");
  assert.equal(rejected.status, "rejected");
  assert.equal((await demo.submitAgeVerification("u2", idPhotos, "verified")).status, "rejected", "a final no can't be retried");

  await demo.resetDemoAgeVerification("u2");
  assert.equal((await demo.fetchAgeVerification("u2")).status, "not_started");
  assert.equal(apiCalls.length, 0, "demo mode never calls the API");
});

test("missing ID photos or a missing 18+ confirmation are refused before anything is sent", async () => {
  await assert.rejects(
    real.submitAgeVerification("u1", { documentType: "national_id", photos: { front: "f" }, confirmedAdult: true }),
    /every side/,
  );
  await assert.rejects(real.submitAgeVerification("u1", { ...idPhotos, confirmedAdult: false }), /18 or older/);
  assert.equal(apiCalls.length, 0);
});

test("real mode: the check belongs to the account; null means not started; photos upload privately first", async () => {
  apiHandler = async () => null;
  assert.equal((await real.fetchAgeVerification("u1")).status, "not_started");
  assert.deepEqual(apiCalls[0], ["GET", "/api/v1/findlove/age-verification"]);

  apiHandler = withUploads(() => ({ status: "VERIFIED", dateOfBirth: "1999-04-02", submittedAt: "2026-11-01T10:00:00.000Z" }));
  const result = await real.submitAgeVerification("u1", { ...idPhotos, dateOfBirth: "1999-04-02" });
  assert.equal(result.status, "verified");
  assert.equal(result.dateOfBirth, "1999-04-02");
  const uploads = apiCalls.filter((call) => call[0] === "POST_FORM");
  assert.equal(uploads.length, 2, "front and back");
  assert.ok(uploads.every((call) => call[1] === "/api/v1/uploads" && call[2].get("purpose") === "AGE_ID"));
  const submit = apiCalls.find((call) => call[0] === "POST");
  assert.equal(submit[1], "/api/v1/findlove/age-verification");
  assert.deepEqual(submit[2], {
    documentType: "NATIONAL_ID",
    frontKey: "uploads/2",
    backKey: "uploads/3",
    dateOfBirth: "1999-04-02",
    adultConfirmed: true,
    termsVersion: findLoveLegal.FINDLOVE_LEGAL_VERSION,
  });

  // No date of birth, or under 18: refused before anything is uploaded.
  apiCalls = [];
  await assert.rejects(real.submitAgeVerification("u1", idPhotos), /date of birth/);
  await assert.rejects(real.submitAgeVerification("u1", { ...idPhotos, dateOfBirth: "2015-01-01" }), /aged 18/);
  assert.deepEqual(apiCalls, []);

  apiHandler = withUploads(() => {
    throw new ApiError(500, "Review queue down");
  });
  await assert.rejects(real.submitAgeVerification("u1", { ...idPhotos, dateOfBirth: "1999-04-02" }), /Review queue down/);
  assert.equal(stored.size, 0, "real mode never writes demo storage");
});

// ---- Country ----

test("countries are listed with unique codes and readable names", () => {
  const codes = rules.LOVE_COUNTRIES.map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every((code) => /^[A-Z]{2}$/.test(code)));
  assert.equal(rules.countryName("RW"), "Rwanda");
  assert.equal(rules.countryName("XX"), undefined);
  assert.equal(rules.countryFlag("RW"), "\u{1F1F7}\u{1F1FC}");
  assert.equal(rules.validateLoveCountry("KE"), undefined);
  assert.ok(rules.validateLoveCountry(undefined));
});

test("neighbourhoods belong to Rwanda; elsewhere none can be picked", () => {
  assert.ok(rules.neighborhoodsFor("RW").length > 0);
  assert.deepEqual(rules.neighborhoodsFor("KE"), []);
  assert.equal(rules.validateLoveNeighborhood("Remera", "RW"), undefined);
  assert.ok(rules.validateLoveNeighborhood("Remera", "KE"));
  const field = (input) => {
    try {
      demo.checkMyLoveProfileInput({ ...validInput, ...input }, false, TODAY);
      return null;
    } catch (err) {
      return err.field;
    }
  };
  assert.equal(field({ country: "KE", neighborhood: "Remera" }), "neighborhood");
});

test("country is saved and read back, and normalised from server data", async () => {
  const created = await demo.saveMyLoveProfile("u1", { ...validInput, country: "KE" }, true);
  assert.equal(created.country, "KE");
  assert.equal((await demo.fetchMyLoveProfile("u1")).country, "KE");
  assert.equal(demo.normalizeLoveProfile({ id: "a", age: 22, gender: "F", country: "ug" }).country, "UG");
  assert.equal(demo.normalizeLoveProfile({ id: "a", age: 22, gender: "F", countryCode: "Uganda" }).country, undefined);
});

test("discovery only lists people from the member's country", async () => {
  const rwanda = await demo.fetchLoveProfiles("RW");
  assert.ok(rwanda.length > 0 && rwanda.every((p) => p.country === "RW"));
  const kenya = await demo.fetchLoveProfiles("KE");
  assert.ok(kenya.length > 0 && kenya.every((p) => p.country === "KE"));
  assert.equal((await demo.fetchLoveProfiles()).length, profiles.MOCK_LOVE_PROFILES.length, "no country, no filter");

  assert.equal(discovery.inCountry({ country: "RW" }, "RW"), true);
  assert.equal(discovery.inCountry({ country: "KE" }, "RW"), false);
  assert.equal(discovery.inCountry({}, "RW"), false, "unknown country is hidden once the member has one");
  assert.equal(discovery.inCountry({ country: "KE" }, undefined), true);
});

test("real mode asks the server for the member's country and sends it on save", async () => {
  apiHandler = async () => ({ items: [] });
  await real.fetchLoveProfiles("RW");
  assert.deepEqual(apiCalls[0], ["GET", "/api/v1/findlove/discover?page=1&limit=100&country=RW"]);

  apiCalls = [];
  apiHandler = withUploads(() => apiProfileRow({ country: "RW" }));
  const saved = await real.saveMyLoveProfile("u1", validInput, true);
  assert.equal(apiCalls.find((call) => call[0] === "POST")[2].country, "RW");
  assert.equal(saved.country, "RW");
});

const settings = load("utils/findLoveSettings.ts", {}, () => undefined);

test("stored FindLove settings fall back to safe defaults", () => {
  assert.deepEqual(settings.normalizeLoveSettings(null), settings.DEFAULT_LOVE_SETTINGS);
  assert.deepEqual(settings.normalizeLoveSettings("junk"), settings.DEFAULT_LOVE_SETTINGS);
  const saved = settings.normalizeLoveSettings({ maxDistanceKm: 50, showOnlineStatus: false, readReceipts: false, pauseProfile: true });
  assert.deepEqual(saved, { maxDistanceKm: 50, showOnlineStatus: false, readReceipts: false, pauseProfile: true });
  // Only the listed distances are allowed; anything else is the default.
  assert.equal(settings.normalizeLoveSettings({ maxDistanceKm: 7 }).maxDistanceKm, 25);
  assert.equal(settings.normalizeLoveSettings({ maxDistanceKm: "50" }).maxDistanceKm, 25);
  assert.equal(settings.normalizeLoveSettings({ readReceipts: "no" }).readReceipts, true);
});

const chat = load("utils/findLoveChat.ts", {}, () => undefined);
const chatStore = load("services/findLoveChatService.ts", {}, (name) => {
  if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: storage };
});

test("inbox counts unread messages from the other person after the last read", () => {
  const msg = (id, sentAt, own) => ({ id, sentAt, own, kind: "text", text: id });
  const thread = {
    readAt: "2026-10-27T10:00:00.000Z",
    messages: [msg("a", "2026-10-27T09:00:00.000Z", false), msg("b", "2026-10-27T11:00:00.000Z", true), msg("c", "2026-10-27T12:00:00.000Z", false)],
  };
  assert.equal(chat.countUnread(thread), 1, "own messages and older ones are not unread");
  assert.equal(chat.countUnread({ messages: thread.messages }), 2, "never-opened chats count every incoming message");
  assert.equal(chat.countUnread(undefined), 0);

  const order = chat.summarizeConversations(["none", "old", "new"], {
    old: { messages: [msg("o", "2026-10-20T08:00:00.000Z", true)] },
    new: { messages: [msg("n", "2026-10-27T08:00:00.000Z", false)] },
  });
  assert.deepEqual(order.map((s) => s.profileId), ["new", "old", "none"], "newest chat first, empty chats last");
  assert.equal(order[0].unreadCount, 1);

  assert.equal(chat.loveMessagePreview(msg("hi", "2026-10-27T08:00:00.000Z", true)), "You: hi");
  assert.equal(chat.loveMessagePreview({ id: "v", sentAt: "", own: false, kind: "voice", uri: "x", durationMs: 1 }), "Voice message");
});

test("inbox and chat times read naturally", () => {
  const now = new Date(2026, 9, 27, 15, 0);
  const at = (d, h = 9, m = 5) => new Date(2026, 9, d, h, m).toISOString();
  assert.equal(chat.formatInboxTime(at(27), now), "09:05");
  assert.equal(chat.formatInboxTime(at(26), now), "Yesterday");
  assert.equal(chat.formatInboxTime(at(23), now), "Fri");
  assert.equal(chat.formatInboxTime(at(12), now), "12 Oct");
  assert.equal(chat.formatInboxTime(new Date(2025, 0, 3).toISOString(), now), "3 Jan 2025");
  assert.equal(chat.formatChatDay(at(27), now), "Today");
  assert.equal(chat.formatChatDay(at(12), now), "Mon 12 Oct");
  assert.equal(chat.startsNewDay({ sentAt: at(27) }, { sentAt: at(27, 8) }), false);
  assert.equal(chat.startsNewDay({ sentAt: at(27) }, { sentAt: at(26) }), true);
});

test("FindLove chats are saved per member and seeded once", async () => {
  const seeded = await chatStore.loadLoveChats("u1");
  assert.ok(chat.countUnread(seeded["love-amara"]) > 0, "demo starts with an unread chat");
  const threads = { "love-amara": { messages: [{ id: "m", sentAt: new Date().toISOString(), own: true, kind: "text", text: "hey" }] } };
  await chatStore.saveLoveChats("u1", threads);
  assert.deepEqual(await chatStore.loadLoveChats("u1"), threads);
  assert.notDeepEqual(await chatStore.loadLoveChats("u2"), threads, "another member never sees these chats");
});

test("with the real API on, sample chats never load and never count as unread", async () => {
  const apiChatStore = load("services/findLoveChatService.ts", { EXPO_PUBLIC_USE_FINDLOVE_API: "true" }, (name) => {
    if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: storage };
  });
  assert.deepEqual(await apiChatStore.loadLoveChats("api-new"), {}, "no demo chats for a new member");
  const realId = "6f1c2a1e-1111-4a2b-9c3d-123456789abc";
  const msg = { id: "m", sentAt: new Date().toISOString(), own: false, kind: "text", text: "hi" };
  await apiChatStore.saveLoveChats("api-old", { "love-amara": { messages: [msg] }, [realId]: { messages: [msg] } });
  assert.deepEqual(Object.keys(await apiChatStore.loadLoveChats("api-old")), [realId], "leftover demo chats are dropped");
});

test("verified free browsing skips subscription-protected connections and follows discovery pages", async () => {
  apiHandler = async (_method, url) => {
    if (!url.includes("/discover?")) throw new Error("Free discovery requested a paid endpoint");
    const page = Number(new URL(url, "https://fixture").searchParams.get("page"));
    return {
      items: [{ id: `page-${page}`, username: `person${page}`, gender: "WOMAN", country: "RW" }],
      total: 2, limit: 1,
    };
  };
  const result = await real.fetchLoveProfiles("RW", false);
  assert.equal(result.length, 2);
  assert.equal(apiCalls.length, 2);
  assert.ok(apiCalls.every(([, url]) => url.includes("/discover?") && url.includes("country=RW")));
});


const onboarding = load("utils/findLoveOnboarding.ts", {}, (name) => name === "@/utils/findLoveMembership" ? membership : undefined);

test("onboarding requires ID submission, a profile, and payment submission for both Public and Private", () => {
  const pending = { status: "manual_review", attemptsLeft: 3 };
  const publicProfile = { membership: { type: "public", status: "inactive" } };
  const activePublic = { membership: { type: "public", status: "active", expiresAt: "2099-01-01T00:00:00.000Z" } };
  const privateProfile = { membership: { type: "private", status: "inactive" } };
  assert.equal(onboarding.loveOnboardingStep(null, ageCheck.AGE_VERIFICATION_NOT_STARTED), "verification");
  assert.equal(onboarding.loveOnboardingStep(null, pending), "profile");
  assert.equal(onboarding.loveOnboardingStep(publicProfile, pending), "payment", "unpaid Public requires payment");
  assert.equal(onboarding.loveOnboardingStep(publicProfile, pending, true), "complete", "submitted Public payment suffices for browsing");
  assert.equal(onboarding.loveOnboardingStep(activePublic, pending), "complete", "active Public satisfies payment");
  assert.equal(onboarding.loveOnboardingStep(privateProfile, pending), "payment");
  assert.equal(onboarding.loveOnboardingStep(privateProfile, pending, true), "complete", "pending receipt suffices for browsing");
  for (const status of ["failed", "rejected", "not_started"]) {
    assert.equal(onboarding.loveOnboardingStep(publicProfile, { ...pending, status }), "verification");
  }
  assert.equal(onboarding.loveOnboardingRoute("verification"), "/love/verify");
  assert.equal(onboarding.loveOnboardingRoute("profile"), "/love/create");
  assert.equal(onboarding.loveOnboardingRoute("payment"), "/love/membership");
  assert.equal(onboarding.loveOnboardingRoute("complete"), "/love/(tabs)");
});

test("Public discovery hides Private profiles while Private discovery shows both with Private priority", () => {
  const list = [
    { id: "pub-1", accountType: "public", gender: "Woman", isOnline: true, username: "pub", bio: "", interests: [] },
    { id: "vip-1", accountType: "private", gender: "Woman", isOnline: false, username: "vip", bio: "", interests: [] },
  ];
  const forPublic = discovery.filterProfiles(list, discovery.DEFAULT_DISCOVERY_FILTERS, Date.now(), "public");
  assert.deepEqual(forPublic.map((p) => p.id), ["pub-1"]);
  const forPrivate = discovery.filterProfiles(list, discovery.DEFAULT_DISCOVERY_FILTERS, Date.now(), "private");
  assert.deepEqual(forPrivate.map((p) => p.id), ["vip-1", "pub-1"]);
});

test("real onboarding API trusts only known steps and propagates server failures", async () => {
  const client = loadApi({});
  for (const step of ["verification", "profile", "payment", "complete"]) {
    apiHandler = async () => ({ step });
    assert.equal(await client.apiFetchLoveOnboarding(), step);
    assert.deepEqual(apiCalls.at(-1), ["GET", "/api/v1/findlove/onboarding"]);
  }
  apiHandler = async () => ({ step: "unknown" });
  await assert.rejects(client.apiFetchLoveOnboarding(), /check your FindLove onboarding/);
  apiHandler = async () => { throw new ApiError(503, "unavailable"); };
  await assert.rejects(client.apiFetchLoveOnboarding(), /unavailable/);
});


test("review banner shows only the approvals still needed", () => {
  const pending = { status: "manual_review", attemptsLeft: 3 };
  const approved = { ...pending, status: "verified" };
  assert.equal(onboarding.loveReviewNotice(pending, false), "Waiting for age verification");
  assert.equal(onboarding.loveReviewNotice(pending, true), "Waiting for age and payment verification");
  assert.equal(onboarding.loveReviewNotice(approved, true), "Waiting for payment verification");
  assert.equal(onboarding.loveReviewNotice(approved, false), null);
});


test("profile creation sends the chosen Public or Private account type to the server", async () => {
  const client = loadApi({});
  apiHandler = async (method, endpoint) => endpoint.endsWith("/subscription") ? { account_type: "public", has_active_subscription: false, subscription: null } : { id: "profile", username: "member", photos: [] };
  for (const type of ["public", "private"]) {
    await client.apiSaveMyProfile("member", { ...validInput, accountType: type, photoUrls: [] }, true);
    assert.equal(apiCalls.findLast(([method, endpoint]) => method === "POST" && endpoint.endsWith("/profile"))[2].accountType, type.toUpperCase());
  }
});


test("picture slots keep required roles when removing or independently selecting pictures", () => {
  assert.equal(pictureRules.validateLovePhotos([]), "Add a profile picture.");
  assert.equal(pictureRules.validateLovePhotos(["profile"]), "Add a background picture.");
  assert.equal(pictureRules.validateLovePhotos(["", "background"]), "Add a profile picture.");
  assert.equal(pictureRules.validateLovePhotos(["profile", "background"]), undefined);
  assert.equal(pictureRules.validateLovePhotos(["profile", "background", "extra1", "extra2"]), undefined);
  assert.ok(pictureRules.validateLovePhotos(["profile", "background", "extra1", "extra2", "extra3"]));
  const photos = ["profile", "background", "extra1", "extra2"];
  assert.deepEqual(pictureRules.removeLovePhoto(photos, 0), ["", "background", "extra1", "extra2"]);
  assert.deepEqual(pictureRules.removeLovePhoto(photos, 1), ["profile", "", "extra1", "extra2"]);
  assert.deepEqual(pictureRules.removeLovePhoto(photos, 2), ["profile", "background", "extra2"]);
  assert.deepEqual(pictureRules.setLovePhoto([], 1, "background"), ["", "background"]);
  assert.deepEqual(pictureRules.setLovePhoto(["profile", "background"], 3, "extra"), ["profile", "background", "extra"]);
  assert.deepEqual(pictureRules.setLovePhoto(photos, 0, "new-profile"), ["new-profile", "background", "extra1", "extra2"]);
});

test("discovery maps the background and extras separately without promoting moderated pictures", async () => {
  const client = loadApi({});
  apiHandler = async () => ({ items: [apiProfileRow({ photos: [
    { key: "extra", url: "https://cdn.example/extra", position: 2, isPrimary: false },
    { key: "background", url: "https://cdn.example/background", position: 1, isPrimary: false },
  ] })], total: 1 });
  const [profile] = await client.apiDiscover();
  assert.equal(profile.imageUrl, "", "a missing primary image must not become the background");
  assert.equal(profile.backgroundImageUrl, "https://cdn.example/background");
  assert.deepEqual(profile.postImageUrls, ["https://cdn.example/extra"]);
});
