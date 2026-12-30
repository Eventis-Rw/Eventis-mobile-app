const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(file, modules) {
  const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  }, exports);
  return exports;
}

function sessionFixture() {
  const values = new Map([["eventis_access_token", "access"], ["eventis_refresh_token", "refresh"], ["eventis_cached_user", "user"]]);
  const storage = { getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value) };
  const service = load("services/findLoveSession.ts", { "@react-native-async-storage/async-storage": { __esModule: true, default: storage } });
  return { values, storage, service };
}

test("FindLove sign-out persists per account without touching Eventis credentials", async () => {
  const { service, values } = sessionFixture();
  assert.equal(await service.isFindLoveSignedOut("alice"), false);
  await service.setFindLoveSignedOut("alice", true);
  assert.equal(await service.isFindLoveSignedOut("alice"), true);
  assert.equal(await service.isFindLoveSignedOut("bob"), false);
  await service.setFindLoveSignedOut("alice", false);
  assert.equal(await service.isFindLoveSignedOut("alice"), false);
  assert.equal(values.get("eventis_access_token"), "access");
  assert.equal(values.get("eventis_refresh_token"), "refresh");
  assert.equal(values.get("eventis_cached_user"), "user");
});

test("storage failures surface instead of silently changing the sign-out preference", async () => {
  const { service, storage } = sessionFixture();
  storage.setItem = async () => { throw new Error("storage full"); };
  await assert.rejects(service.setFindLoveSignedOut("alice", true), /storage full/);
  assert.equal(await service.isFindLoveSignedOut("alice"), false);
  storage.getItem = async () => "invalid";
  await assert.rejects(service.isFindLoveSignedOut("alice"), /restore your FindLove session/);
});

// The provider polls while active; never let that timer hold the test process open
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realSetInterval(...args).unref();

test("interactions stay locked without an active plan", async () => {
  const host = providerFixture();
  host.fetchProfile(async () => ({ username: "alice", membership: { type: "public", status: "inactive" } }));
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  assert.equal(state.requiresPayment, true);
  assert.equal(state.canInteract, false);
});

// Render the real provider with a small hook host so transitions can be exercised without RN or a device.
function providerFixture(fixture = sessionFixture(), { phoneEnabled } = {}) {
  const hooks = [];
  let cursor = 0, dirty = true, value;
  let user = { id: "alice" };
  const effects = [];
  const counts = { profile: 0, authLogout: 0, saves: 0 };
  let verificationStatus = "verified";
  let fetchProfile = async () => ({ username: "alice", membership: { type: "public", status: "active" } });
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const memo = (factory, deps) => {
    const index = cursor++;
    if (!hooks[index] || !same(hooks[index].deps, deps)) hooks[index] = { value: factory(), deps };
    return hooks[index].value;
  };
  const react = {
    createContext: () => ({ Provider: "provider" }),
    useContext: () => undefined,
    useState: (initial) => {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial;
      return [hooks[index], (next) => { const result = typeof next === "function" ? next(hooks[index]) : next; if (!Object.is(result, hooks[index])) { hooks[index] = result; dirty = true; } }];
    },
    useRef: (initial) => { const index = cursor++; return hooks[index] ?? (hooks[index] = { current: initial }); },
    useMemo: memo,
    useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect: (effect, deps) => {
      const index = cursor++;
      if (!hooks[index] || !same(hooks[index].deps, deps)) {
        const previous = hooks[index];
        hooks[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); hooks[index].cleanup = effect(); });
      }
    },
  };
  const phoneService = load("services/findLovePhoneVerification.ts", { "@react-native-async-storage/async-storage": { __esModule: true, default: fixture.storage } });
  const { MyLoveProfileProvider } = load("context/MyLoveProfileContext.tsx", {
    react,
    "react-native": { AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) } },
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
    "@/context/AuthContext": { useAuth: () => ({ user, logout: async () => { counts.authLogout++; } }) },
    "@/services/organiserService": { describeError: (err) => err.message },
    "@/services/findLovePhoneVerification": phoneEnabled === undefined ? phoneService : { ...phoneService, FINDLOVE_PHONE_VERIFICATION_ENABLED: phoneEnabled },
    "@/services/findLoveService": { LoveProfileInputError: class extends Error { constructor(field, message) { super(message); this.field = field; } }, saveMyLoveProfile: async () => { counts.saves++; return { username: "new", membership: { type: "public" } }; }, USE_FINDLOVE_API: true, fetchMyLoveProfile: async () => { counts.profile++; return fetchProfile(); }, fetchAgeVerification: async () => ({ status: verificationStatus }) },
    "@/services/findLoveApi": { apiFetchLoveOnboarding: async () => "complete" },
    "@/services/findLoveSession": fixture.service,
    "@/utils/findLoveAgeVerification": { AGE_VERIFICATION_NOT_STARTED: { status: "not_started" } },
    "@/utils/findLoveOnboarding": {},
    "@/utils/findLoveMembership": { activeAccountType: () => "public", hasActiveMembership: (membership) => membership?.status === "active" },
  });
  const flush = async () => {
    for (let i = 0; i < 15; i++) {
      if (dirty) { dirty = false; cursor = 0; value = MyLoveProfileProvider({ children: null }).props.value; }
      effects.splice(0).forEach((effect) => effect());
      await new Promise((resolve) => setImmediate(resolve));
      if (!dirty && !effects.length) break;
    }
    return value;
  };
  return { flush, counts, service: fixture.service, values: fixture.values, storage: fixture.storage,
    switchUser: (id) => { user = id ? { id } : null; dirty = true; },
    fetchProfile: (callback) => { fetchProfile = callback; },
    ageStatus: (status) => { verificationStatus = status; } };
}

test("provider signs out only FindLove, clears interaction access, and restores the existing profile on login", async () => {
  const host = providerFixture();
  let state = await host.flush();
  assert.equal(state.sessionStatus, "active");
  state.ensureLoaded(); state = await host.flush();
  assert.equal(state.myProfile.username, "alice");
  assert.equal(state.canInteract, true);
  await state.signOut(); state = await host.flush();
  assert.equal(state.sessionStatus, "signed_out");
  assert.equal(state.myProfile, null);
  assert.equal(state.canInteract, false);
  state.ensureLoaded(); await state.reload(); await host.flush();
  assert.equal(host.counts.profile, 1, "signed-out FindLove must not fetch a profile");
  assert.equal(host.counts.authLogout, 0, "Eventis logout must never be called");
  await state.signIn(); state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  assert.equal(state.myProfile.username, "alice");
  assert.equal(state.canInteract, true);
  assert.equal(host.values.get("eventis_access_token"), "access");
});

test("FindLove remains signed out after restart and another Eventis account has its own session", async () => {
  const fixture = sessionFixture();
  await fixture.service.setFindLoveSignedOut("alice", true);
  const host = providerFixture(fixture);
  let state = await host.flush();
  assert.equal(state.sessionStatus, "signed_out");
  host.switchUser("bob"); state = await host.flush();
  assert.equal(state.sessionStatus, "active");
  host.switchUser("alice"); state = await host.flush();
  assert.equal(state.sessionStatus, "signed_out");
});

test("a profile response that finishes after signing out cannot reopen FindLove", async () => {
  const host = providerFixture();
  let finish;
  host.fetchProfile(() => new Promise((resolve) => { finish = resolve; }));
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  await state.signOut(); state = await host.flush();
  finish({ username: "stale", membership: { type: "public" } });
  state = await host.flush();
  assert.equal(state.sessionStatus, "signed_out");
  assert.equal(state.myProfile, null);
  assert.equal(state.canInteract, false);
});

test("failed FindLove sign-out leaves the current session usable", async () => {
  const host = providerFixture();
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  host.storage.setItem = async () => { throw new Error("storage full"); };
  await assert.rejects(state.signOut(), /storage full/);
  state = await host.flush();
  assert.equal(state.sessionStatus, "active");
  assert.equal(state.canInteract, true);
});


test("storage read errors keep FindLove closed until retry succeeds", async () => {
  const fixture = sessionFixture();
  const originalRead = fixture.storage.getItem;
  fixture.storage.getItem = async () => { throw new Error("storage unavailable"); };
  const host = providerFixture(fixture);
  let state = await host.flush();
  assert.equal(state.sessionStatus, "error");
  assert.equal(state.canInteract, false);
  state.ensureLoaded(); await host.flush();
  assert.equal(host.counts.profile, 0);
  fixture.storage.getItem = originalRead;
  await state.retrySession(); state = await host.flush();
  assert.equal(state.sessionStatus, "active");
});

test("a response from the previous FindLove session cannot overwrite the resumed session", async () => {
  const host = providerFixture();
  let finishOld;
  host.fetchProfile(() => new Promise((resolve) => { finishOld = resolve; }));
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  await state.signOut(); state = await host.flush();
  host.fetchProfile(async () => ({ username: "fresh", membership: { type: "public" } }));
  await state.signIn(); state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  assert.equal(state.myProfile.username, "fresh");
  finishOld({ username: "stale", membership: { type: "public" } });
  state = await host.flush();
  assert.equal(state.myProfile.username, "fresh");
  assert.equal(state.sessionStatus, "active");
});


test("new FindLove profiles save without phone confirmation while phone OTP is disabled", async () => {
  const host = providerFixture(sessionFixture(), { phoneEnabled: false });
  host.fetchProfile(async () => null);
  host.ageStatus("manual_review");
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  await state.save({}); state = await host.flush();
  assert.equal(host.counts.saves, 1);
  assert.equal(state.verification.status, "manual_review");
  assert.equal(state.canInteract, false);
});

test("when enabled, new FindLove profiles require local phone confirmation before saving, without approving age verification", async () => {
  const host = providerFixture(sessionFixture(), { phoneEnabled: true });
  host.fetchProfile(async () => null);
  host.ageStatus("manual_review");
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  await assert.rejects(state.save({}), (error) => error.field === "phone");
  assert.equal(host.counts.saves, 0);
  await assert.rejects(state.confirmPhone("+250788123456", "123"), /six-digit/);
  state = await host.flush();
  assert.equal(state.phoneConfirmation, null);
  await state.confirmPhone("+250788123456", "000000"); state = await host.flush();
  assert.equal(state.phoneConfirmation.phoneNumber, "+250788123456");
  assert.equal(state.phoneConfirmation.mode, "frontend_preview");
  await state.save({}); state = await host.flush();
  assert.equal(host.counts.saves, 1);
  assert.equal(state.verification.status, "manual_review");
  assert.equal(state.canInteract, false, "the mock phone code never approves age verification");
  assert.equal(host.values.get("eventis_cached_user"), "user");
  assert.equal(host.counts.authLogout, 0);
});

test("phone setup is restored for its account after FindLove logout and login", async () => {
  const host = providerFixture();
  let state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  await state.confirmPhone("+250788123456", "654321"); state = await host.flush();
  await state.signOut(); state = await host.flush();
  assert.equal(state.phoneConfirmation, null);
  await state.signIn(); state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  assert.equal(state.phoneConfirmation.phoneNumber, "+250788123456");
  host.switchUser("bob"); state = await host.flush();
  state.ensureLoaded(); state = await host.flush();
  assert.equal(state.phoneConfirmation, null);
});

test("FindLove heart intro is remembered per account and skipped for existing members", async () => {
  const { storage } = sessionFixture();
  const { claimFindLoveIntro } = load("services/findLoveIntro.ts", { "@react-native-async-storage/async-storage": { __esModule: true, default: storage } });
  assert.equal(await claimFindLoveIntro("new-user", false), true);
  assert.equal(await claimFindLoveIntro("new-user", false), false);
  assert.equal(await claimFindLoveIntro("existing-member", true), false);
  assert.equal(await claimFindLoveIntro("existing-member", false), false);
  assert.equal(await claimFindLoveIntro("another-user", false), true);
});
