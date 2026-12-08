const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadNotificationEngine({ platform = "android", appState = "active" } = {}) {
  const chatLists = {};
  new Function(
    "exports",
    ts.transpileModule(
      fs.readFileSync(path.join(__dirname, "../utils/chatLists.ts"), "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    ).outputText,
  )(chatLists);

  const storage = new Map();
  const channels = new Map();
  const categories = new Map();
  const scheduled = [];
  const dismissed = [];
  const badgeCalls = [];
  let presented = [];
  let registeredHandler = null;

  const state = {
    currentState: appState,
  };

  const mockNotifications = {
    AndroidImportance: { HIGH: 4, MAX: 5 },
    AndroidNotificationVisibility: { PUBLIC: 1, PRIVATE: 0 },
    setNotificationChannelAsync: async (id, config) => {
      channels.set(id, config);
    },
    setNotificationCategoryAsync: async (id, actions) => {
      categories.set(id, actions);
    },
    setNotificationHandler: (handler) => {
      registeredHandler = handler;
    },
    scheduleNotificationAsync: async (req) => {
      scheduled.push(req);
      return req.identifier || "auto";
    },
    dismissNotificationAsync: async (id) => {
      dismissed.push(id);
    },
    getPresentedNotificationsAsync: async () => presented,
    setBadgeCountAsync: async (count) => {
      badgeCalls.push(count);
    },
  };

  const mockAsyncStorage = {
    default: {
      getItem: async (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: async (k, v) => {
        storage.set(k, v);
      },
    },
  };

  const mockConstants = {
    ExecutionEnvironment: {
      Bare: "bare",
      Standalone: "standalone",
      StoreClient: "storeClient",
    },
    default: {
      executionEnvironment: "standalone",
    },
  };

  const mockReactNative = {
    AppState: state,
    Platform: { OS: platform },
  };

  const customRequire = (spec) => {
    if (spec === "@react-native-async-storage/async-storage") return mockAsyncStorage;
    if (spec === "expo-constants") return mockConstants;
    if (spec === "react-native") return mockReactNative;
    if (spec === "expo-notifications") return mockNotifications;
    if (spec === "@/utils/chatLists") return chatLists;
    throw new Error(`Unexpected require: ${spec}`);
  };

  const engineExports = {};
  const compiled = ts.transpileModule(
    fs.readFileSync(path.join(__dirname, "../services/notificationEngine.ts"), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    },
  ).outputText;

  new Function("exports", "require", "module", compiled)(
    engineExports,
    customRequire,
    { exports: engineExports },
  );

  return {
    engine: engineExports,
    chatLists,
    state,
    storage,
    channels,
    categories,
    scheduled,
    dismissed,
    badgeCalls,
    setPresented: (list) => {
      presented = list;
    },
    getHandler: () => registeredHandler,
  };
}

test("configures all 5 Android channels and interactive lock-screen categories", async () => {
  const ctx = loadNotificationEngine({ platform: "android", appState: "active" });
  await ctx.engine.configureNotificationEngine();

  assert.deepEqual(
    [...ctx.channels.keys()].sort(),
    ["calls", "eventis", "incoming_calls", "lists", "messages"],
  );
  assert.equal(ctx.channels.get("incoming_calls").importance, 5);
  assert.equal(ctx.channels.get("incoming_calls").bypassDnd, true);
  assert.equal(ctx.channels.get("messages").lockscreenVisibility, 1);

  assert.equal(ctx.categories.has("chat_message"), true);
  assert.deepEqual(
    ctx.categories.get("chat_message").map((a) => a.identifier),
    ["reply", "mark_read"],
  );
  assert.equal(ctx.categories.has("incoming_call"), true);
  assert.deepEqual(
    ctx.categories.get("incoming_call").map((a) => a.identifier),
    ["answer_call", "decline_call"],
  );

  // Turning off lock-screen previews switches Android channels to PRIVATE visibility
  await ctx.engine.updateDeviceNotificationPrefs({ lockScreenPreviews: false });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctx.channels.get("messages").lockscreenVisibility, 0);
  assert.equal(ctx.channels.get("lists").lockscreenVisibility, 0);
});

test("notification handler routes locked, unlocked, active-chat, and incoming-call states accurately", async () => {
  const ctx = loadNotificationEngine({ platform: "android", appState: "active" });
  await ctx.engine.configureNotificationEngine();
  const handler = ctx.getHandler();
  assert.ok(handler, "setNotificationHandler must be called");

  const makeNotif = (data) => ({ request: { content: { data } } });

  // 1. Incoming call ALWAYS shows banner + plays sound even while unlocked
  const callRes = await handler.handleNotification(
    makeNotif({ type: "incoming_call", callId: "c1" }),
  );
  assert.equal(callRes.shouldShowBanner, true);
  assert.equal(callRes.shouldPlaySound, true);

  // 2. Active open chat suppresses OS alert completely
  ctx.engine.setActiveNotificationConversation("conv_open");
  const sameChatRes = await handler.handleNotification(
    makeNotif({ type: "chat_message", conversationId: "conv_open" }),
  );
  assert.equal(sameChatRes.shouldShowBanner, false);
  assert.equal(sameChatRes.shouldPlaySound, false);

  // 3. Different chat while unlocked & inAppBanners=true defers banner to NotificationPopupHost
  const otherChatFg = await handler.handleNotification(
    makeNotif({ type: "chat_message", conversationId: "conv_other" }),
  );
  assert.equal(otherChatFg.shouldShowBanner, false);
  assert.equal(otherChatFg.shouldPlaySound, false);

  // 4. Turning off inAppBanners falls back to native OS banner while unlocked
  await ctx.engine.updateDeviceNotificationPrefs({ inAppBanners: false });
  const otherChatFallback = await handler.handleNotification(
    makeNotif({ type: "chat_message", conversationId: "conv_other" }),
  );
  assert.equal(otherChatFallback.shouldShowBanner, true);
  assert.equal(otherChatFallback.shouldPlaySound, true);

  // 5. Phone locked / backgrounded ALWAYS shows OS banner (even with inAppBanners=true)
  await ctx.engine.updateDeviceNotificationPrefs({ inAppBanners: true });
  ctx.state.currentState = "background";
  const lockedRes = await handler.handleNotification(
    makeNotif({ type: "chat_message", conversationId: "conv_open" }),
  );
  assert.equal(lockedRes.shouldShowBanner, true);
  assert.equal(lockedRes.shouldPlaySound, true);
});

test("presentBackgroundChatNotification strips list tags, respects lockScreenPreviews, and skips when unlocked", async () => {
  const ctx = loadNotificationEngine({ platform: "android", appState: "active" });
  await ctx.engine.configureNotificationEngine();

  // Unlocked: must NOT duplicate notification
  await ctx.engine.presentBackgroundChatNotification({
    messageId: "m0",
    conversationId: "conv_1",
    title: "Alice",
    body: "Hello",
  });
  assert.equal(ctx.scheduled.length, 0);

  // Locked: list message routes to "lists" channel with stripped clean summary
  ctx.state.currentState = "background";
  const encodedList = ctx.chatLists.encodeChatListMessage({
    id: "lst_1",
    title: "Weekend Trip",
    mode: "contribution",
    currency: "RWF",
    targetAmount: 50000,
    createdByName: "Pacific",
    initialEntries: [],
  });

  await ctx.engine.presentBackgroundChatNotification({
    messageId: "m1",
    conversationId: "conv_grp",
    title: "Kigali Friends",
    senderName: "Pacific",
    isGroup: true,
    body: encodedList,
    userId: "u_me",
  });

  assert.equal(ctx.scheduled.length, 1);
  assert.equal(ctx.scheduled[0].content.title, "Kigali Friends · Pacific");
  assert.equal(ctx.scheduled[0].content.body.includes("[[EVENTIS_LIST"), false);
  assert.equal(ctx.scheduled[0].content.categoryIdentifier, "chat_message");
  assert.equal(ctx.scheduled[0].trigger.channelId, "lists");

  // Privacy mode (lockScreenPreviews: false) hides private body text on lock screen
  await ctx.engine.updateDeviceNotificationPrefs({ lockScreenPreviews: false });
  await ctx.engine.presentBackgroundChatNotification({
    messageId: "m2",
    conversationId: "conv_dm",
    title: "Alice",
    body: "Secret PIN is 1234",
  });
  assert.equal(ctx.scheduled.length, 2);
  assert.equal(ctx.scheduled[1].content.body, "New message on Eventis");
  assert.equal(ctx.scheduled[1].trigger.channelId, "messages");
});

test("presentIncomingCallNotification & dismissIncomingCallNotification handle 1-on-1 and group locked calls", async () => {
  const ctx = loadNotificationEngine({ platform: "android", appState: "background" });
  await ctx.engine.configureNotificationEngine();

  await ctx.engine.presentIncomingCallNotification({
    callId: "call_42",
    conversationId: "conv_dm",
    callerName: "Jean",
    callType: "VIDEO",
    isGroup: false,
    userId: "u_me",
  });

  await ctx.engine.presentIncomingCallNotification({
    callId: "group-room99",
    conversationId: "conv_grp",
    callerName: "Eventis Team",
    callType: "VOICE",
    isGroup: true,
    roomName: "room99",
    userId: "u_me",
  });

  assert.equal(ctx.scheduled.length, 2);
  assert.equal(ctx.scheduled[0].identifier, "call_call_42");
  assert.equal(ctx.scheduled[0].content.body, "Incoming video call");
  assert.equal(ctx.scheduled[0].content.sound, "eventis_ringtone.wav");
  assert.equal(ctx.scheduled[0].content.sticky, true);
  assert.equal(ctx.scheduled[0].content.categoryIdentifier, "incoming_call");
  assert.equal(ctx.scheduled[0].content.threadIdentifier, "call_conv_dm");
  assert.equal(ctx.scheduled[0].content.interruptionLevel, "timeSensitive");
  assert.equal(ctx.scheduled[0].trigger.channelId, "incoming_calls");

  assert.equal(ctx.scheduled[1].identifier, "call_group-room99");
  assert.equal(ctx.scheduled[1].content.body, "Incoming group voice call");
  assert.equal(ctx.scheduled[1].content.sound, "eventis_ringtone.wav");
  assert.equal(ctx.scheduled[1].content.data.isGroup, true);
  assert.equal(ctx.scheduled[1].content.data.roomName, "room99");

  await ctx.engine.dismissIncomingCallNotification("call_42");
  assert.deepEqual(ctx.dismissed, ["call_call_42"]);
});

test("app.config.js deduplicates push plugins and sets iOS APNs mode per build profile", () => {
  const appJson = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../app.json"), "utf8"),
  );
  const appConfig = require(path.join(__dirname, "../app.config.js"));

  const prevProfile = process.env.EAS_BUILD_PROFILE;
  try {
    process.env.EAS_BUILD_PROFILE = "development";
    const devResolved = appConfig({ config: appJson.expo });
    const devNotifPlugins = devResolved.plugins.filter(
      (p) => (Array.isArray(p) ? p[0] : p) === "expo-notifications",
    );
    const devApplePlugins = devResolved.plugins.filter(
      (p) => (Array.isArray(p) ? p[0] : p) === "expo-apple-authentication",
    );
    assert.equal(devNotifPlugins.length, 1);
    assert.equal(devApplePlugins.length, 1);
    assert.equal(devNotifPlugins[0][1].defaultChannel, "messages");
    assert.equal(devNotifPlugins[0][1].mode, "development");
    assert.equal(devNotifPlugins[0][1].enableRemoteNotifications, true);
    assert.equal(devNotifPlugins[0][1].enableBackgroundRemoteNotifications, true);
    assert.deepEqual(devNotifPlugins[0][1].sounds, [
      "./assets/sounds/eventis_ringtone.wav",
    ]);

    process.env.EAS_BUILD_PROFILE = "testflight";
    const tfResolved = appConfig({ config: appJson.expo });
    const tfNotifPlugin = tfResolved.plugins.find(
      (p) => (Array.isArray(p) ? p[0] : p) === "expo-notifications",
    );
    assert.equal(tfNotifPlugin[1].mode, "production");

    process.env.EAS_BUILD_PROFILE = "production";
    const prodResolved = appConfig({ config: appJson.expo });
    const prodNotifPlugin = prodResolved.plugins.find(
      (p) => (Array.isArray(p) ? p[0] : p) === "expo-notifications",
    );
    assert.equal(prodNotifPlugin[1].mode, "production");
  } finally {
    if (prevProfile === undefined) delete process.env.EAS_BUILD_PROFILE;
    else process.env.EAS_BUILD_PROFILE = prevProfile;
  }
});

test("opening a chat dismisses only its delivered notifications and syncAppBadgeCount clamps & deduplicates", async () => {
  const ctx = loadNotificationEngine({ platform: "android", appState: "active" });
  ctx.setPresented([
    { request: { identifier: "n1", content: { data: { conversationId: "c1" } } } },
    { request: { identifier: "n2", content: { data: { conversationId: "c2" } } } },
    { request: { identifier: "n3", content: { data: { conversationId: "c1" } } } },
  ]);

  ctx.engine.setActiveNotificationConversation("c1");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(ctx.dismissed, ["n1", "n3"]);

  await ctx.engine.syncAppBadgeCount(-5);
  await ctx.engine.syncAppBadgeCount(0); // deduplicated
  await ctx.engine.syncAppBadgeCount(7);
  await ctx.engine.syncAppBadgeCount(7); // deduplicated
  await ctx.engine.syncAppBadgeCount(2500);
  assert.deepEqual(ctx.badgeCalls, [0, 7, 999]);
});
