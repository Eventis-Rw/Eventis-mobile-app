const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
function load(file, modules = {}, testExports = "") {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8") + testExports, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const result = {};
  new Function("require", "exports", js)((name) => { if (!(name in modules)) throw new Error(`Unexpected module: ${name}`); return modules[name]; }, result);
  return result;
}
const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx, Fragment: "Fragment" };
const colors = { primary: "#00A3FF", background: "#10141B", foreground: "#FFFFFF", secondary: "#202430", border: "#303440" };
const native = { View: "View", Text: "Text", Pressable: "Pressable", Modal: "Modal", Image: "Image", ImageBackground: "ImageBackground", TextInput: "TextInput", ScrollView: "ScrollView", FlatList: "FlatList", RefreshControl: "RefreshControl", ActivityIndicator: "ActivityIndicator", Keyboard: {}, Platform: { OS: "android" }, StyleSheet: { create: (value) => value, absoluteFill: {}, absoluteFillObject: {}, hairlineWidth: 1 }, AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) } };
function host() {
  const hooks = [], effects = []; let cursor = 0, dirty = true, render, tree;
  const same = (a, b) => a && b && a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  const memo = (factory, deps) => { const index = cursor++; if (!hooks[index] || !same(hooks[index].deps, deps)) hooks[index] = { deps, value: factory() }; return hooks[index].value; };
  const react = {
    createContext: () => ({ Provider: "Provider" }), useContext: () => undefined,
    useState: (initial) => { const index = cursor++; if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial; return [hooks[index], (value) => { const next = typeof value === "function" ? value(hooks[index]) : value; if (!Object.is(next, hooks[index])) { hooks[index] = next; dirty = true; } }]; },
    useRef: (initial) => { const index = cursor++; return hooks[index] ?? (hooks[index] = { current: initial }); },
    useMemo: memo, useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect: (effect, deps) => { const index = cursor++; if (!hooks[index] || !same(hooks[index].deps, deps)) { const previous = hooks[index]; hooks[index] = { deps }; effects.push(() => { previous?.cleanup?.(); hooks[index].cleanup = effect(); }); } },
  };
  return { react, unmount: () => hooks.forEach((hook) => hook?.cleanup?.()), mount: (callback) => { render = callback; dirty = true; }, invalidate: () => { dirty = true; }, flush: async () => { for (let i = 0; i < 20; i++) { if (dirty) { dirty = false; cursor = 0; tree = render(); } effects.splice(0).forEach((effect) => effect()); await new Promise((resolve) => setImmediate(resolve)); if (!dirty && !effects.length) break; } return tree; } };
}
function find(tree, predicate) { if (!tree || typeof tree !== "object") return; if (predicate(tree)) return tree; for (const child of [tree.props?.children].flat(Infinity)) { const match = find(child, predicate); if (match) return match; } }
function store() { const values = new Map(); return { values, getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value), removeItem: async (key) => values.delete(key), getAllKeys: async () => [...values.keys()], multiGet: async (keys) => keys.map((key) => [key, values.get(key) ?? null]), multiSet: async (pairs) => pairs.forEach(([key, value]) => values.set(key, value)), multiRemove: async (keys) => keys.forEach((key) => values.delete(key)) }; }
const guest = load("utils/guestAccess.ts");
const event = { id: "11111111-1111-4111-8111-111111111111", ownerId: "host", title: "Kigali Live", organizer: "Kigali Universe", description: "A live music night", category: "Music", city: "Kigali", location: "Convention Centre", image: "https://cdn.example/event.jpg", date: "2026-12-20", time: "19:00", price: 0, tags: [], interactions: { likeCount: 3, commentCount: 2, liked: false } };

test("guests can open the feed, event details and search while private routes stay protected", () => {
  for (const segments of [[], ["(tabs)"], ["(tabs)", "index"], ["event", "[id]"], ["search"], ["assistant"], ["auth", "register"]]) assert.equal(guest.isGuestRoute(segments), true, segments.join("/"));
  for (const segments of [["(tabs)", "profile"], ["chat"], ["love"], ["business"], ["saved-events"], ["event", "create"], ["notifications"]]) assert.equal(guest.isGuestRoute(segments), false, segments.join("/"));
});

test("each guest action offers login, account creation, and keeping the feed open", async () => {
  const h = host(), routes = []; let user = null;
  const { AccountPromptProvider } = load("context/AccountPromptContext.tsx", { react: h.react, "react/jsx-runtime": runtime, "react-native": native, "@expo/vector-icons": { Ionicons: "Icon" }, "@/components/GoogleIcon": { GoogleIcon: "GoogleIcon" }, "@/components/KeyboardCompat": { KeyboardAvoidingView: "KeyboardAvoidingView" }, "expo-router": { useRouter: () => ({ push: (route) => routes.push(route) }) }, "@/context/AuthContext": { useAuth: () => ({ user, isLoading: false }) }, "@/hooks/useAppSafeAreaInsets": { useAppSafeAreaInsets: () => ({ bottom: 0 }) }, "@/hooks/useColors": { useColors: () => colors }, "@/utils/guestAccess": guest });
  h.mount(() => AccountPromptProvider({ children: "Feed" }));
  let tree = await h.flush();
  for (const action of ["like", "comment", "share", "save"]) {
    assert.equal(tree.props.value(action), false); tree = await h.flush();
    assert.equal(find(tree, (node) => node.type === "Modal").props.visible, true);
    assert.ok(find(tree, (node) => node.props?.children === "Login / Signup"));
    assert.ok(find(tree, (node) => node.props?.children === "Continue with Google"));
    assert.ok(find(tree, (node) => node.props?.children === "Continue with email"));
    assert.equal(find(tree, (node) => node.props?.name === "sparkles-outline"), undefined);
    find(tree, (node) => node.props?.accessibilityLabel === "Keep exploring").props.onPress(); tree = await h.flush();
    assert.equal(find(tree, (node) => node.type === "Modal").props.visible, false);
  }
  assert.deepEqual(routes, []);
  tree.props.value("save"); tree = await h.flush();
  find(tree, (node) => node.type === "Pressable" && !!find(node.props.children, (child) => child.props?.children === "Continue with email")).props.onPress();
  tree = await h.flush();
  assert.equal(find(tree, (node) => node.props?.children === "Continue with Google"), undefined);
  assert.equal(find(tree, (node) => node.props?.children === "Continue with email"), undefined);
  assert.ok(find(tree, (node) => node.props?.children === "Sign up with email"));
  tree.props.value("login"); tree = await h.flush();
  find(tree, (node) => node.type === "Pressable" && !!find(node.props.children, (child) => child.props?.children === "Continue with email")).props.onPress();
  tree = await h.flush();
  assert.ok(find(tree, (node) => node.props?.children === "Log in with email"));
  tree.props.value("like"); tree = await h.flush();
  user = { id: "member" }; h.invalidate(); tree = await h.flush();
  assert.equal(find(tree, (node) => node.type === "Modal").props.visible, false);
  assert.equal(tree.props.value("like"), true);
});

function interactions(member = false) {
  const h = host(), requests = [], prompts = [];
  const service = { setEventLike: async (...args) => { requests.push(args); return { liked: true, likeCount: 4 }; }, listEventComments: async () => { requests.push("comments"); return { items: [], total: 0 }; }, resolveCommentAvatarUrl: (v) => v || undefined };
  const { EventInteractions } = load("components/EventInteractions.tsx", { react: h.react, "react/jsx-runtime": runtime, "react-native": native, "@expo/vector-icons": { Ionicons: "Icon" }, "@tanstack/react-query": { useQueryClient: () => ({ setQueriesData() {} }) }, "@react-native-async-storage/async-storage": { __esModule: true, default: store() }, "expo-haptics": {}, "react-native-safe-area-context": { useSafeAreaInsets: () => ({ bottom: 0 }) }, "@/components/BlurredSheet": { BlurredSheetModal: "Modal", BlurredSheetSurface: "View", BlurredSheetBackdrop: "View" }, "@/components/icons/EventisActionIcons": { EventisCommentIcon: "CommentIcon", EventisShareIcon: "ShareIcon", EventisSaveIcon: "SaveIcon", EventisImpressionsIcon: "ImpressionsIcon" }, "@/utils/haptics": { hapticTick() {}, hapticLight() {}, hapticRefreshStart() {}, hapticRefreshDone() {} }, "@/components/KeyboardCompat": { KeyboardAvoidingView: "KeyboardView" }, "@/context/ChatContext": { useChatOptional: () => null }, "@/context/StoriesContext": { useStoriesOptional: () => null }, "@/hooks/useColors": { useColors: () => colors }, "@/services/eventInteractionService": service, "@/context/AccountPromptContext": { useRequireAccount: () => (action) => { if (!member) prompts.push(action); return member; } } });
  h.mount(() => EventInteractions({ event, viewer: member ? { id: "member" } : null }));
  return { h, requests, prompts };
}
test("guest likes and comments prompt before writes, optimistic counts, or comment loading", async () => {
  const { h, requests, prompts } = interactions();
  let tree = await h.flush();
  await find(tree, (node) => node.props?.accessibilityLabel === "Like post").props.onPress({ stopPropagation() {} });
  find(tree, (node) => node.props?.accessibilityLabel === "2 comments").props.onPress({ stopPropagation() {} });
  tree = await h.flush();
  assert.deepEqual(prompts, ["like", "comment"]); assert.deepEqual(requests, []);
  assert.equal(find(tree, (node) => node.props?.accessibilityLabel === "Like post").props.accessibilityState.selected, false);
});
test("signed-in likes keep the existing optimistic interaction flow", async () => {
  const { h, requests, prompts } = interactions(true);
  let tree = await h.flush();
  await find(tree, (node) => node.props?.accessibilityLabel === "Like post").props.onPress({ stopPropagation() {} });
  tree = await h.flush();
  assert.deepEqual(requests, [[event.id, true]]); assert.deepEqual(prompts, []);
  assert.equal(find(tree, (node) => node.props?.accessibilityLabel === "Unlike post").props.accessibilityState.selected, true);
});

test("guest cards open event details freely but sharing and saving never execute their actions", async () => {
  const h = host(), routes = [], prompts = [], mutations = [];
  const animated = { createAnimatedComponent: (component) => component };
  const { EventCard } = load("components/EventCard.tsx", { react: h.react, "react/jsx-runtime": runtime, "react-native": native, "@expo/vector-icons": { Ionicons: "Icon" }, "expo-blur": { BlurView: "Blur" }, "expo-linear-gradient": { LinearGradient: "LinearGradient" }, "expo-clipboard": {}, "expo-haptics": {}, "expo-router": { useRouter: () => ({ push: (route) => routes.push(route) }) }, "react-native-reanimated": { __esModule: true, default: animated, useAnimatedStyle: (factory) => factory(), useSharedValue: (value) => ({ value }), withSpring: (value) => value }, "@/components/BlurredSheet": { BlurredSheetModal: "Modal", BlurredSheetSurface: "View", BlurredSheetBackdrop: "View" }, "@/context/AuthContext": { useAuth: () => ({ user: null, toggleSaveEvent: async () => { mutations.push("save"); } }) }, "@/context/ChatContext": {}, "@/context/FindLoveChatContext": { useFindLoveChatOptional: () => null }, "@/context/FindLoveDemoContext": { useFindLoveDemoOptional: () => null }, "@/context/ThemeContext": { useTheme: () => ({ scheme: "dark" }) }, "@/hooks/useColors": { useColors: () => colors }, "@/utils/shareEvent": { shareEvent: async () => mutations.push("share") }, "@/constants/eventImages": { getEventImage: () => "image" }, "@/context/AnalyticsContext": { useAnalytics: () => ({ records: [], trackEvent() {} }) }, "@/components/EventInteractions": { EventInteractions: "Interactions" }, "@/components/icons/EventisActionIcons": { EventisCommentIcon: "CommentIcon", EventisShareIcon: "ShareIcon", EventisSaveIcon: "SaveIcon", EventisImpressionsIcon: "ImpressionsIcon" }, "@/utils/haptics": { hapticTick() {}, hapticLight() {}, hapticRefreshStart() {}, hapticRefreshDone() {} }, "@/constants/eventPresentation": { formatEventLocation: () => "Kigali", getEventTiming: () => ({ kind: "upcoming" }) }, "@/context/AccountPromptContext": { useRequireAccount: () => (action) => { prompts.push(action); return false; } } });
  h.mount(() => EventCard({ event, variant: "feed" }));
  const tree = await h.flush();
  find(tree, (node) => node.props?.testID === `event-card-${event.id}`).props.onPress();
  assert.deepEqual(routes, [], "a single tap waits briefly in case it becomes a double-tap like");
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(routes, [{ pathname: "/event/[id]", params: { id: event.id, source: "home" } }]);
  find(tree, (node) => node.props?.accessibilityLabel === "Share event, 0 shares").props.onPress({ stopPropagation() {} });
  await find(tree, (node) => node.props?.accessibilityLabel === "Save post, 0 saves").props.onPress({ stopPropagation() {} });
  assert.deepEqual(prompts, ["share", "save"]); assert.deepEqual(mutations, []);
});

test("opening an event as a guest records one anonymous view and suppresses duplicate opens", async () => {
  const h = host(), storage = store(), requests = [];
  const analytics = load("services/analyticsService.ts", { "@react-native-async-storage/async-storage": { __esModule: true, default: storage } });
  const { AnalyticsProvider } = load("context/AnalyticsContext.tsx", { react: h.react, "react/jsx-runtime": runtime, "react-native": native, "@/context/AuthContext": { useAuth: () => ({ user: null }) }, "@/services/analyticsService": analytics, "@/utils/apiClient": { api: { post: async (url, body) => requests.push({ url, body }) } } });
  h.mount(() => AnalyticsProvider({ children: "Feed" }));
  let tree = await h.flush(); tree.props.value.trackEvent(event, "detail_view", "home"); await h.flush();
  tree.props.value.trackEvent(event, "detail_view", "home"); await h.flush();
  assert.deepEqual(requests, [{ url: `/api/v1/events/${event.id}/analytics`, body: { type: "VIEW", source: "home" } }]);
  const records = await analytics.getAnalyticsRecords(); assert.equal(records.length, 1); assert.ok(records[0].viewerId.startsWith("guest_"));
});

test("the public catalogue loads without an account and is isolated from account-specific caches", async () => {
  const h = host(); let user = null, loads = 0;
  const query = { invalidateQueries() {} };
  const { EventsProvider } = load("context/EventsContext.tsx", { react: h.react, "react/jsx-runtime": runtime, "@tanstack/react-query": { useQueryClient: () => query }, "@/constants/events": { CATEGORIES: ["All"] }, "@/context/AuthContext": { useAuth: () => ({ user }) }, "@/utils/eventsService": { fetchEvents: async () => { loads++; return [event]; } } });
  h.mount(() => EventsProvider({ children: "Feed" })); let tree = await h.flush();
  tree.props.value.ensureEvents(); tree = await h.flush(); assert.equal(tree.props.value.events[0].id, event.id); assert.equal(loads, 1);
  user = { id: "member" }; h.invalidate(); tree = await h.flush(); assert.deepEqual(tree.props.value.events, []);
  tree.props.value.ensureEvents(); tree = await h.flush(); assert.equal(loads, 2); assert.equal(tree.props.value.events.length, 1);
});


test("restoring an existing session does not count the same event as both a guest and a member", async () => {
  const h = host(), storage = store(), requests = [];
  let user = null, isLoading = true;
  const analytics = load("services/analyticsService.ts", { "@react-native-async-storage/async-storage": { __esModule: true, default: storage } });
  const { AnalyticsProvider } = load("context/AnalyticsContext.tsx", { react: h.react, "react/jsx-runtime": runtime, "react-native": native, "@/context/AuthContext": { useAuth: () => ({ user, isLoading }) }, "@/services/analyticsService": analytics, "@/utils/apiClient": { api: { post: async (url, body) => requests.push({ url, body }) } } });
  h.mount(() => AnalyticsProvider({ children: "Feed" }));
  let tree = await h.flush(); tree.props.value.trackEvent(event, "detail_view", "direct"); await h.flush();
  assert.equal(requests.length, 0);
  user = { id: "member" }; isLoading = false; h.invalidate(); tree = await h.flush();
  tree.props.value.trackEvent(event, "detail_view", "direct"); await h.flush();
  assert.equal(requests.length, 1);
  const records = await analytics.getAnalyticsRecords(); assert.equal(records.length, 1); assert.equal(records[0].viewerId, "member");
});


test("guest story tray shows public organisers and opens stories without an account or an add-story control", async () => {
  const h = host(), opened = [];
  const { StoriesBar } = load("components/StoriesBar.tsx", {
    react: h.react, "react/jsx-runtime": runtime, "react-native": native,
    "expo-router": { useRouter: () => ({ push() { throw new Error("Guest stories should not need navigation to login"); } }) },
    "@/components/StoryAvatar": { StoryAvatar: "Avatar" },
    "@/hooks/useColors": { useColors: () => colors },
    "@/utils/haptics": { hapticLight() {} },
    "@/context/StoriesContext": { useStories: () => ({ collections: [{ id: "org", organizerName: "Kigali Universe", hasUnwatched: true }, { id: "org2", organizerName: "Second organiser", hasUnwatched: true }], openStories: (id) => opened.push(id), loading: false }) },
  });
  h.mount(() => StoriesBar({ user: null, onOpenBecomeOrganizer: () => { throw new Error("Guest creation control should not be visible"); } }));
  const tree = await h.flush();
  assert.equal(find(tree, (node) => node.props?.accessibilityLabel === "Add your story"), undefined);
  find(tree, (node) => node.props?.accessibilityLabel === "Kigali Universe stories, unwatched").props.onPress();
  find(tree, (node) => node.props?.accessibilityLabel === "Second organiser stories, unwatched").props.onPress();
  assert.deepEqual(opened, ["org", "org2"]);
});

test("guest story provider fetches public stories and keeps watched rings local without an authenticated view write", async () => {
  const h = host(), calls = [], persisted = [];
  let fail = false;
  const story = { id: "story", ownerId: "owner", organisationId: "org", source: "api", expiresAt: Date.now() + 3600000 };
  const { StoriesProvider } = load("context/StoriesContext.tsx", {
    react: h.react, "react/jsx-runtime": runtime, "react-native": native,
    "@/context/AuthContext": { useAuth: () => ({ user: null }) },
    "@/services/eventApi": { USE_EVENTS_API: true },
    "@/components/StoryViewer": { StoryViewer: "StoryViewer" },
    "@/utils/storyPlayback": { buildStorySession: () => ({ ids: ["story"], index: 0 }) },
    "@/services/statusService": { fetchStatusStories: async (includeMine) => { calls.push(["feed", includeMine]); if (fail) throw new Error("offline"); return [story]; }, recordStatusView: async () => calls.push(["private-view"]) },
    "@/services/storyService": { getStoryFeed: async () => { throw new Error("Live guests must not receive local demo stories"); }, getViewedStories: async () => ({}), persistStoryView: async (viewerId) => persisted.push(viewerId), storyKey: (item) => item.id, subscribeStories: () => () => {}, groupStories: (items) => items.length ? [{ id: "org", items }] : [] },
    "@/utils/apiClient": { getToken: async () => null },
  });
  h.mount(() => { const scope = StoriesProvider({ children: "Feed" }); return scope.type(scope.props); });
  try {
    let tree = await h.flush();
    assert.deepEqual(calls, [["feed", false]]);
    assert.equal(tree.props.value.collections[0].items[0].id, "story");
    tree.props.value.openStories("org"); tree = await h.flush();
    find(tree, (node) => node.type === "StoryViewer").props.onViewed(story);
    await h.flush();
    assert.deepEqual(persisted, ["guest"]);
    assert.deepEqual(calls, [["feed", false]], "guest viewing must not call the account-only view endpoint");
    fail = true;
    await tree.props.value.refresh();
    tree = await h.flush();
    assert.equal(tree.props.value.error, "Stories couldn't load. Tap to retry.");
    assert.equal(tree.props.value.collections[0].items[0].id, "story");
  } finally { h.unmount(); }
});

test("main profile logout confirms, blocks duplicate taps, and reports failed logout", async () => {
  for (const fail of [false, true]) {
    const h = host(); let calls = 0, finish;
    const Row = "SettingsRow", Dialog = "ChatConfirmDialog", Group = "SettingsGroup";
    const { ProfileLogout } = load("components/profile/ProfileLogout.tsx", {
      react: h.react, "react/jsx-runtime": runtime, "react-native": native,
      "@/components/ChatConfirmDialog": { ChatConfirmDialog: Dialog },
      "@/components/settings/SettingsPrimitives": { SettingsRow: Row, SettingsGroup: Group },
      "@/context/AuthContext": { useAuth: () => ({ logout: () => { calls++; return new Promise((resolve, reject) => { finish = () => fail ? reject(new Error("offline")) : resolve(); }); } }) },
    });
    h.mount(() => ProfileLogout());
    let tree = await h.flush();
    find(tree, n => n.type === Row).props.onPress();
    tree = await h.flush();
    assert.equal(find(tree, n => n.type === Dialog).props.visible, true);
    find(tree, n => n.type === Dialog).props.onConfirm();
    tree = await h.flush();
    // The dialog closes before the session is cleared, so Android never unmounts an open window
    assert.equal(find(tree, n => n.type === Dialog).props.visible, false);
    assert.equal(find(tree, n => n.type === Dialog).props.busy, true);
    find(tree, n => n.type === Dialog).props.onConfirm();
    await new Promise((resolve) => setTimeout(resolve, 200));
    tree = await h.flush();
    assert.equal(calls, 1);
    assert.equal(find(tree, n => n.type === Row).props.onPress, undefined);
    finish(); tree = await h.flush();
    assert.equal(find(tree, n => n.type === Dialog).props.visible, false);
    assert.equal(find(tree, n => n.type === Group).props.footer, fail ? "We couldn't log you out. Please try again." : undefined);
    h.unmount();
  }
});

test("a rejected story reply keeps its draft and shows an error instead of a sent confirmation", async () => {
  const h = host();
  const animation = () => ({ start: () => {}, stop: () => {} });
  class Value { setValue() {} interpolate() { return 0; } stopAnimation() {} }
  const story = { id: "story", ownerId: "host", organizerName: "Kigali Universe", mediaType: "text", createdAt: Date.now(), background: "#000" };
  let fail = true, sends = 0;
  const { StoryPlayback } = load("components/StoryViewer.tsx", {
    react: { ...h.react, useEffect: () => {} }, "react/jsx-runtime": runtime,
    "react-native": { ...native, Keyboard: { dismiss() {} }, TextInput: "TextInput", KeyboardAvoidingView: "KeyboardAvoidingView", useWindowDimensions: () => ({ width: 400, height: 800 }), PanResponder: { create: () => ({ panHandlers: {} }) }, Animated: { Value, View: "AnimatedView", timing: animation, spring: animation, sequence: animation, parallel: animation, delay: animation } },
    "@expo/vector-icons": { Ionicons: "Icon" }, "expo-linear-gradient": { LinearGradient: "LinearGradient" }, "@/utils/haptics": { impactAsync: async () => {}, ImpactFeedbackStyle: {}, notificationAsync: async () => {}, NotificationFeedbackType: { Success: "success" } },
    "expo-router": { useRouter: () => ({}) }, "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }), SafeAreaProvider: "SafeAreaProvider" },
    "@/context/AuthContext": { useAuth: () => ({ user: { id: "me" } }) },
    "@/context/AccountPromptContext": { useRequireAccount: () => () => true },
    "@/context/ChatContext": { useChatOptional: () => ({ startConversation: async () => ({ id: "conversation" }), sendMessage: async (_id, text, options) => { sends++; assert.equal(text, "Nice event!"); assert.equal(options.storyReply.storyId, "story"); if (fail) throw new Error("Couldn't reach server. Please try again."); } }) },
    "@/context/FindLoveChatContext": { useFindLoveChatOptional: () => null }, "@/context/FindLoveDemoContext": { useFindLoveDemoOptional: () => null }, "@/context/EventsContext": { useListedEvent: () => ({ event: undefined }) }, "@/context/AnalyticsContext": { useAnalytics: () => ({ track() {} }) },
    "@/components/StoryCanvas": { StoryCanvas: "StoryCanvas" }, "@/components/StoryVideo": { StoryVideo: "StoryVideo" }, "@/components/StoryAvatar": { StoryAvatar: "StoryAvatar" },
    "@/components/KeyboardCompat": { KeyboardAvoidingView: "KeyboardAvoidingView" },
    "@/services/storyService": { storyKey: item => item.id, isStoryAvailable: () => true, isStoryLikedCached: () => false, getLikedStories: async () => new Set(), persistStoryLike: async () => {} }, "@/services/statusService": {}, "@/utils/storyPlayback": {},
  }, "\nexport { StoryPlayback };\n");
  h.mount(() => StoryPlayback({ story, group: { items: [story] }, own: false, closeRequest: { current: null }, onViewed() {}, onClose() {}, onNext() {}, onPrevious() {}, onDelete: async () => {} }));
  let tree = await h.flush();
  find(tree, n => n.props?.accessibilityLabel === "Send message to story owner").props.onPress();
  tree = await h.flush();
  find(tree, n => n.type === "TextInput").props.onChangeText("Nice event!");
  tree = await h.flush();
  await find(tree, n => n.type === "TextInput").props.onSubmitEditing();
  tree = await h.flush();
  assert.equal(find(tree, n => n.type === "TextInput").props.value, "Nice event!");
  assert.ok(find(tree, n => n.type === "Text" && n.props.children === "Couldn't reach server. Please try again."));
  fail = false;
  await find(tree, n => n.type === "TextInput").props.onSubmitEditing();
  tree = await h.flush();
  assert.equal(sends, 2);
  assert.equal(find(tree, n => n.type === "TextInput"), undefined);
  assert.ok(find(tree, n => n.type === "Text" && n.props.children === "Reply sent to Kigali Universe"));
});

test("returning FindLove members skip the heart while first-time visitors see it once", async () => {
  for (const { show, member } of [{ show: true, member: false }, { show: false, member: false }, { show: false, member: true }]) {
    const h = host(), routes = [];
    const router = { replace: route => routes.push(route) };
    const { default: LoveIndex } = load("app/love/index.tsx", {
      react: h.react, "react/jsx-runtime": runtime, "react-native": native,
      "expo-router": { useRouter: () => router },
      "@/components/love/FindLoveSplash": { FindLoveSplash: "Splash" },
      "@/components/love/LoveScreenShell": { LoveScreenShell: "Shell" },
      "@/components/profile/ProfileSection": { SectionState: "State" },
      "@/context/AuthContext": { useAuth: () => ({ user: { id: "me" } }) },
      "@/context/MyLoveProfileContext": { useMyLoveProfile: () => ({ myProfile: member ? { username: "me" } : null, status: "ready", onboardingStep: "complete" }) },
      "@/hooks/useColors": { useColors: () => ({ background: "#000000" }) },
      "@/services/findLoveIntro": { claimFindLoveIntro: async () => show },
      "@/utils/findLoveOnboarding": { loveOnboardingRoute: () => "/love/(tabs)" },
    });
    h.mount(() => LoveIndex());
    let tree = await h.flush();
    if (show) {
      assert.deepEqual(routes, []);
      find(tree, n => n.type === "Splash").props.onDone();
      tree = await h.flush();
      assert.deepEqual(routes, ["/love/onboarding"]);
    } else {
      assert.equal(find(tree, n => n.type === "Splash"), undefined);
      assert.deepEqual(routes, [member ? "/love/(tabs)" : "/love/onboarding"]);
    }
    h.unmount();
  }
});
