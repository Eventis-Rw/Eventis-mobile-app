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
  new Function("require", "exports", "__DEV__", compiled)((name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  }, exports, false);
  return exports;
}
const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const native = { Image: "Image", Pressable: "Pressable", Text: "Text", View: "View", Modal: "Modal", ActivityIndicator: "ActivityIndicator", Platform: { OS: "android" }, BackHandler: {}, StyleSheet: { create: (value) => value, hairlineWidth: 1 } };
const ageRules = load("utils/findLoveAgeVerification.ts");
const onboarding = load("utils/findLoveOnboarding.ts", { "@/utils/findLoveMembership": { hasActiveMembership: () => false } });
const access = { sessionStatus: "active", status: "ready", onboardingStep: "complete", myProfile: { username: "alice" }, verification: { status: "manual_review" }, requiresPayment: false };

function navigation(state = access) {
  const calls = [];
  const router = { push: (destination) => calls.push(destination) };
  const hook = load("hooks/useLoveMessageNavigation.ts", {
    react: { useCallback: (callback) => callback },
    "expo-router": { useRouter: () => router },
    "@/context/MyLoveProfileContext": { useMyLoveProfile: () => state },
    "@/utils/findLoveOnboarding": onboarding,
  });
  return { open: hook.useLoveMessageNavigation(), calls };
}

function find(tree, predicate) {
  if (!tree || typeof tree !== "object") return undefined;
  if (predicate(tree)) return tree;
  const children = [tree.props?.children].flat(Infinity);
  for (const child of children) { const result = find(child, predicate); if (result) return result; }
}

test("tapping the feed-card message bubble opens pending verification directly, without opening the profile or chat", () => {
  const nav = navigation();
  let openedProfile = 0, stopped = 0;
  const { LoveProfileCard } = load("components/LoveProfileCard.tsx", {
    react: {
      memo: (component) => component,
      useState: (initial) => [initial, () => {}],
      useMemo: (factory) => factory(),
      useCallback: (callback) => callback,
      useRef: (initial) => ({ current: initial }),
      useEffect: () => {},
    },
    "react/jsx-runtime": runtime,
    "react-native": { ...native, Animated: { Image: "AnimatedImage", Value: class { interpolate() { return 1; } } } },
    "expo-blur": { BlurView: "BlurView", BlurTargetView: "BlurTargetView" },
    "expo-linear-gradient": { LinearGradient: "Gradient" },
    "@expo/vector-icons": { Ionicons: "Icon" },
    "@/components/love/MembershipBadge": { MembershipBadge: "Badge" },
    "@/hooks/useColors": { useColors: () => ({}) },
  });
  const tree = LoveProfileCard({ profile: { id: "bob", username: "bob", interests: [], postImageUrls: [] }, connectionStatus: "none", onOpen: () => openedProfile++, onConnect: () => {}, onMessage: () => nav.open("bob") });
  const button = find(tree, (node) => node.props?.accessibilityLabel === "Message bob");
  assert.ok(button);
  button.props.onPress({ stopPropagation: () => stopped++ });
  assert.equal(stopped, 1);
  assert.equal(openedProfile, 0);
  assert.deepEqual(nav.calls, [{ pathname: "/love/verify", params: { from: "interaction" } }]);
});

test("processing and manual review both go to verification; approved members go to chat", () => {
  for (const status of ["processing", "manual_review"]) {
    const nav = navigation({ ...access, verification: { status } });
    nav.open("bob");
    assert.deepEqual(nav.calls, [{ pathname: "/love/verify", params: { from: "interaction" } }]);
  }
  const approved = navigation({ ...access, verification: { status: "verified" } });
  approved.open("bob");
  assert.deepEqual(approved.calls, [{ pathname: "/love/chat/[id]", params: { id: "bob" } }]);
});

test("reply sheets also require approval, and pending Private payment stays gated", () => {
  let opened = 0;
  const pending = navigation();
  pending.open("bob", () => opened++);
  assert.equal(opened, 0);
  const paid = navigation({ ...access, verification: { status: "verified" } });
  paid.open("bob", () => opened++);
  assert.equal(opened, 1);
  assert.deepEqual(paid.calls, []);
  const payment = navigation({ ...access, verification: { status: "verified" }, requiresPayment: true });
  payment.open("bob");
  assert.deepEqual(payment.calls, [{ pathname: "/love/membership", params: { from: "interaction" } }]);
});

test("message navigation respects loading, sign-out, and unfinished onboarding", () => {
  const loading = navigation({ ...access, status: "loading" }); loading.open("bob");
  assert.deepEqual(loading.calls, []);
  const signedOut = navigation({ ...access, sessionStatus: "signed_out", status: "idle" }); signedOut.open("bob");
  assert.deepEqual(signedOut.calls, ["/love/onboarding"]);
  const unfinished = navigation({ ...access, onboardingStep: "profile" }); unfinished.open("bob");
  assert.deepEqual(unfinished.calls, ["/love/create"]);
});

function verificationScreen(status) {
  const effects = [], calls = [];
  const router = { replace: (destination) => calls.push(["replace", destination]), push: (destination) => calls.push(["push", destination]), canGoBack: () => true, back: () => calls.push(["back"]) };
  const { default: Screen } = load("app/love/verify.tsx", {
    react: { useState: (initial) => [initial, () => {}], useEffect: (effect) => effects.push(effect) },
    "react/jsx-runtime": runtime,
    "react-native": native,
    "@expo/vector-icons": { Ionicons: "Icon" }, "@/utils/haptics": {}, "expo-image-picker": {}, "expo-web-browser": {},
    "expo-router": { useRouter: () => router, useLocalSearchParams: () => ({ from: "interaction" }), Stack: { Screen: "StackScreen" } },
    "@/components/love/DateOfBirthPicker": { DateOfBirthPicker: "DatePicker" },
    "@/components/love/LoveScreenShell": { LoveScreenShell: "Shell" },
    "@/components/media/CoverImageCropper": { CoverImageCropper: "CoverImageCropper" },
    "@/components/profile/ProfileSection": { InlineError: "Error", SectionState: "State" },
    "@/constants/legal": {},
    "@/context/AuthContext": { useAuth: () => ({ user: { id: "alice" } }) },
    "@/context/FindLovePasscodeContext": { useFindLovePasscode: () => ({ hasPasscode: false, hasSeenSetupPrompt: true, isLoading: false }) },
    "@/context/MyLoveProfileContext": { useMyLoveProfile: () => ({ ...access, verification: { status } }) },
    "@/hooks/useColors": { useColors: () => ({}) },
    "@/services/organiserService": {},
    "@/services/findLoveService": { USE_FINDLOVE_API: true },
    "@/utils/findLoveProfile": {},
    "@/utils/findLoveAgeVerification": ageRules,
    "@/utils/findLoveOnboarding": onboarding,
  });
  const tree = Screen();
  effects.forEach((effect) => effect());
  return { tree, calls };
}

test("pending verification stays visible and Back to browsing restores the feed without replacing FindLove", () => {
  const { tree, calls } = verificationScreen("manual_review");
  assert.ok(find(tree, (node) => node.props?.children === "Waiting for age verification"));
  assert.deepEqual(calls, []);
  const back = find(tree, (node) => node.props?.label === "Back to browsing");
  assert.ok(back);
  back.props.onPress();
  assert.deepEqual(calls, [["back"]]);
});

test("approval status refresh does not automatically bounce the interaction screen back to the feed", () => {
  const { tree, calls } = verificationScreen("verified");
  assert.ok(find(tree, (node) => node.props?.children === "You're verified"));
  assert.deepEqual(calls, []);
});
