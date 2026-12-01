const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(file, modules = {}) {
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
function fixture() {
  const values = new Map([["eventis_user", JSON.stringify({ phoneVerified: false })]]);
  const storage = { getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value) };
  const service = load("services/findLovePhoneVerification.ts", { "@react-native-async-storage/async-storage": { __esModule: true, default: storage } });
  return { service, storage, values };
}

test("phone preview accepts any six-digit code, saves locally per account, and never stores the code", async () => {
  const { service, values } = fixture();
  for (const code of ["000000", "123456", "987654"]) {
    const record = await service.confirmFindLovePhonePreview("alice", "+250 788-123-456", code);
    assert.equal(record.phoneNumber, "+250788123456");
    assert.equal(record.mode, "frontend_preview");
    assert.equal(record.code, undefined);
    assert.deepEqual(await service.readFindLovePhoneConfirmation("alice"), record);
  }
  assert.equal(await service.readFindLovePhoneConfirmation("bob"), null);
  assert.equal(values.get("eventis_user"), JSON.stringify({ phoneVerified: false }));
});

test("invalid phone numbers and incomplete or nonnumeric codes never create a confirmation", async () => {
  const { service } = fixture();
  for (const number of ["", "788123456", "+250", "+250abc788123456", "+01234567890"]) {
    await assert.rejects(service.confirmFindLovePhonePreview("alice", number, "123456"), /valid phone number/);
  }
  for (const code of ["", "12345", "1234567", "abcdef", "123 45"]) {
    await assert.rejects(service.confirmFindLovePhonePreview("alice", "+250788123456", code), /six-digit/);
  }
  assert.equal(await service.readFindLovePhoneConfirmation("alice"), null);
});

test("corrupt or real-verification-shaped local data cannot become frontend phone confirmation", async () => {
  const { service, storage } = fixture();
  for (const value of ["not-json", JSON.stringify({ mode: "verified", phoneNumber: "+250788123456", confirmedAt: new Date().toISOString() }), JSON.stringify({ mode: "frontend_preview", phoneNumber: "abc", confirmedAt: "invalid" })]) {
    storage.getItem = async () => value;
    assert.equal(await service.readFindLovePhoneConfirmation("alice"), null);
  }
});

test("failed persistence does not report a successful confirmation", async () => {
  const { service, storage } = fixture();
  storage.setItem = async () => { throw new Error("storage full"); };
  await assert.rejects(service.confirmFindLovePhonePreview("alice", "+250788123456", "000000"), /storage full/);
  assert.equal(await service.readFindLovePhoneConfirmation("alice"), null);
});

function find(tree, predicate) {
  if (!tree || typeof tree !== "object") return undefined;
  if (predicate(tree)) return tree;
  for (const child of [tree.props?.children].flat(Infinity)) { const result = find(child, predicate); if (result) return result; }
}
function formFixture() {
  const { service } = fixture();
  const hooks = [];
  let cursor = 0, dirty = true, tree, confirmation = null;
  const react = { useState: (initial) => {
    const index = cursor++;
    if (!(index in hooks)) hooks[index] = initial;
    return [hooks[index], (value) => { hooks[index] = typeof value === "function" ? value(hooks[index]) : value; dirty = true; }];
  } };
  const jsx = (type, props) => ({ type, props });
  const { LovePhoneVerification } = load("components/love/LovePhoneVerification.tsx", {
    react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "@expo/vector-icons": { Ionicons: "Icon" },
    "react-native": { ActivityIndicator: "ActivityIndicator", Pressable: "Pressable", Text: "Text", TextInput: "TextInput", View: "View", StyleSheet: { create: (value) => value } },
    "@/components/PhoneInput": { PhoneInput: "PhoneInput", COUNTRIES: [{ name: "Rwanda", code: "+250" }, { name: "United States", code: "+1" }] },
    "@/components/profile/ProfileSection": { InlineError: "Error" },
    "@/hooks/useColors": { useColors: () => ({}) },
    "@/services/findLovePhoneVerification": service,
    "@/services/organiserService": { describeError: (error) => error.message },
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      if (dirty) { dirty = false; cursor = 0; tree = LovePhoneVerification({ confirmation, onReset: () => { confirmation = null; dirty = true; }, onConfirm: async (phone, code) => { confirmation = await service.confirmFindLovePhonePreview("alice", phone, code); dirty = true; } }); }
      await new Promise((resolve) => setImmediate(resolve));
      if (!dirty) break;
    }
    return tree;
  };
  return { flush, confirmed: () => confirmation };
}

test("phone entry leads to a labeled preview code step and any complete code finishes the setup", async () => {
  const form = formFixture();
  let tree = await form.flush();
  assert.equal(find(tree, (node) => node.type === "PhoneInput").props.value, "", "first-time FindLove setup starts with an empty number");
  find(tree, (node) => node.type === "PhoneInput").props.onChangeText("788123456");
  tree = await form.flush();
  assert.ok(find(tree, (node) => node.props?.children === "Continue to code"));
  const buttonFor = (label) => find(tree, (node) => node.type === "Pressable" && !!find(node.props?.children, (child) => child.props?.children === label));
  buttonFor("Continue to code").props.onPress(); tree = await form.flush();
  assert.ok(find(tree, (node) => typeof node.props?.children === "string" && node.props.children.includes("SMS isn't enabled")));
  assert.equal(buttonFor("Confirm phone number").props.disabled, true);
  find(tree, (node) => node.props?.accessibilityLabel === "FindLove phone confirmation code").props.onChangeText("000000");
  tree = await form.flush();
  assert.equal(buttonFor("Confirm phone number").props.disabled, false);
  buttonFor("Confirm phone number").props.onPress(); tree = await form.flush();
  assert.equal(form.confirmed().phoneNumber, "+250788123456");
  assert.ok(find(tree, (node) => node.props?.children === "Phone setup complete (preview)"));
  buttonFor("Change number").props.onPress(); tree = await form.flush();
  assert.equal(form.confirmed(), null);
  assert.ok(find(tree, (node) => node.type === "PhoneInput"));
});
