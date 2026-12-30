const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function setup({ username = null, downloadFailure = false, initialSize, unauthorized = false } = {}) {
  const files = new Map();
  const calls = [];
  let token = "expired";
  let attempts = 0;
  const attachment = { id: "a1", fileName: "voice.m4a", mimeType: "audio/mp4", sizeBytes: 123, durationMs: 2000, width: null, height: null, downloadPath: "/media/a1" };
  const message = { id: "m1", conversationId: "c1", senderId: "other", type: "VOICE", content: null, replyToId: null, forwardedFromId: null, createdAt: "2026-01-01T00:00:00Z", editedAt: null, deletedAt: null, attachments: [attachment], receipts: [] };
  class File {
    constructor(base, name) { this.uri = name ? `${base}/${name}` : base; }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri) ?? 0; }
    delete() { files.delete(this.uri); }
    static async downloadFileAsync(url, file, options) {
      attempts++;
      calls.push({ url, authorization: options.headers.Authorization });
      if (unauthorized && attempts === 1) throw new Error("response has status: 401");
      if (downloadFailure) { files.set(file.uri, 50); throw new Error("Network error"); }
      files.set(file.uri, 123);
      return file;
    }
  }
  if (initialSize !== undefined) files.set("cache/chat-v2-self-a1.m4a", initialSize);
  const api = {
    get: async (url) => url.includes("/users/search")
      ? { items: [{ id: "u1", username, displayName: "Eden", firstName: null, lastName: null, avatarUrl: null }], page: 1, hasMore: false }
      : { items: [message] },
  };
  const loadTsUtil = (relPath, deps = {}) => {
    const src = fs.readFileSync(path.join(__dirname, relPath), "utf8");
    const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const mod = {};
    new Function("require", "exports", out)((name) => deps[name] ?? {}, mod);
    return mod;
  };
  const inviteExports = loadTsUtil("../utils/groupCallInvite.ts");
  const viewOnceExports = loadTsUtil("../utils/viewOnce.ts");
  const chatListsExports = loadTsUtil("../utils/chatLists.ts");
  const richExports = loadTsUtil("../utils/chatRichMessages.ts", { "@/utils/chatLists": chatListsExports, "@/utils/viewOnce": viewOnceExports });
  const shareEventExports = loadTsUtil("../utils/shareEvent.ts");

  const source = fs.readFileSync(path.join(__dirname, "../services/apiChatService.ts"), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exportsObject = {};
  new Function("require", "exports", compiled)((name) => {
    if (name === "expo-file-system") return { File, Paths: { cache: "cache" } };
    if (name === "react-native") return { Platform: { OS: "android" } };
    if (name === "@/utils/chatRichMessages") return richExports;
    if (name === "@/utils/groupCallInvite") return inviteExports;
    if (name === "@/utils/shareEvent") return shareEventExports;
    if (name === "@/utils/viewOnce") return viewOnceExports;
    if (name === "@/utils/chatLists") return chatListsExports;
    if (name === "@/utils/apiClient") return {
      api, API_BASE: "https://api.example.test",
      getToken: async () => token,
      refreshSession: async () => { token = "fresh"; return token; },
    };
    throw new Error(`Unexpected dependency: ${name}`);
  }, exportsObject);
  return { api, service: new exportsObject.ApiChatService(() => "self"), calls, files, allowDownloads: () => { downloadFailure = false; } };
}

test("directory profiles without usernames do not display @null", async () => {
  const { service } = setup();
  const result = await service.searchUsers("");
  assert.equal(result.items[0].name, "Eden");
  assert.equal(result.items[0].username, undefined);
  assert.equal(result.items[0].headline, "On Eventis");
});

test("directory profiles with usernames retain their handle", async () => {
  const { service } = setup({ username: "aline" });
  const result = await service.searchUsers("");
  assert.equal(result.items[0].headline, "@aline · On Eventis");
});

test("voice downloads refresh expired credentials and discard empty cached files", async () => {
  const { service, calls, files } = setup({ initialSize: 0, unauthorized: true });
  const [message] = await service.getMessages("c1");
  assert.equal(message.audioUri, "cache/chat-v2-self-a1.m4a");
  assert.equal(files.get(message.audioUri), 123);
  assert.deepEqual(calls.map((call) => call.authorization), ["Bearer expired", "Bearer fresh"]);
  await service.getMessages("c1");
  assert.equal(calls.length, 2);
});

test("failed downloads remain visible and can be retried", async () => {
  const { service, files, calls, allowDownloads } = setup({ downloadFailure: true });
  const [message] = await service.getMessages("c1");
  assert.match(message.attachmentError, /Tap to retry/);
  assert.equal(message.attachmentMimeType, "audio/mp4");
  assert.equal(files.size, 0);
  allowDownloads();
  const [retried] = await service.getMessages("c1");
  assert.equal(retried.audioUri, "cache/chat-v2-self-a1.m4a");
  assert.equal(retried.attachmentError, undefined);
  assert.equal(calls.length, 2);
});

test("concurrent loads share the same attachment download", async () => {
  const { service, calls } = setup();
  const [first, second] = await Promise.all([service.getMessages("c1"), service.getMessages("c1")]);
  assert.equal(calls.length, 1);
  assert.equal(first[0].audioUri, second[0].audioUri);
});

test("a direct chat follows replacement and removal of the peer's avatar across alias edits", async () => {
  const { api, service } = setup();
  const alias = { phone: "0780000000", contactUserId: "peer", firstName: "Friend", lastName: null };
  let avatarUrl = "https://media.example/first.jpg";
  api.get = async url => {
    if (url.endsWith("/aliases")) return { items: [alias] };
    if (url.endsWith("/invitations")) return [];
    if (url.endsWith("/blocks")) return { userIds: [] };
    assert.match(url, /chat\/conversations/);
    return { total: 1, items: [{ id: "chat", type: "DIRECT", participants: [
      { userId: "self" }, { userId: "peer", profile: { id: "peer", avatarUrl } },
    ] }] };
  };
  api.patch = async () => alias;
  const readPhoto = async () => (await service.load()).contacts.find(c => c.id === "peer").avatarUrl;
  assert.equal(await readPhoto(), avatarUrl);
  avatarUrl = "https://media.example/replacement.jpg";
  assert.equal(await readPhoto(), avatarUrl);
  assert.equal((await service.updateContactName("peer", "Friend")).avatarUrl, avatarUrl);
  avatarUrl = null;
  assert.equal(await readPhoto(), "");
});

test("opening history leaves media on the server until a bubble requests it", async () => {
  const { service, calls } = setup();
  const [preview] = await service.getMessages("c1", true);
  assert.equal(preview.attachmentDeferred, true);
  assert.equal(preview.attachmentMimeType, "audio/mp4");
  assert.equal(calls.length, 0);
  const attachment = await service.loadAttachment(preview.id);
  assert.equal(attachment.audioUri, "cache/chat-v2-self-a1.m4a");
  assert.equal(calls.length, 1);
});

test("inbox receipts follow the last outgoing message, including group delivery", async () => {
  const { api, service } = setup();
  let senderId = "self";
  let statuses = [];
  let directoryCalls = 0;
  api.get = async url => {
    if (!url.includes("/conversations?")) {
      directoryCalls++;
      return url.endsWith("/blocks") ? { userIds: [] } : url.endsWith("/aliases") ? { items: [] } : [];
    }
    return { total: 1, items: [{ id: "c1", type: "GROUP", participants: [], lastMessage: {
      senderId, content: "hello", receipts: statuses.map(status => ({ status }))
    } }] };
  };
  const receipt = async () => (await service.load(true)).conversations[0].lastMessageStatus;
  assert.equal(await receipt(), "sent");
  statuses = ["READ", "SENT"];
  assert.equal(await receipt(), "sent");
  statuses = ["READ", "DELIVERED"];
  assert.equal(await receipt(), "delivered");
  statuses = ["READ", "READ"];
  assert.equal(await receipt(), "read");
  senderId = "peer";
  assert.equal(await receipt(), undefined);
  assert.equal(directoryCalls, 3);
});


test("reaction mutations use the message endpoint and history maps stored reactions", async () => {
  const { service, api } = setup();
  const mutations = [];
  api.put = async (url, body) => {
    mutations.push([url, body]);
    return { reactions: body.emoji ? [{ userId: "self", emoji: body.emoji }] : [] };
  };
  assert.deepEqual(await service.reactToMessage("c1", "m/1", "👍"), [{ userId: "self", emoji: "👍" }]);
  assert.deepEqual(await service.reactToMessage("c1", "m/1", null), []);
  assert.deepEqual(mutations, [
    ["/api/v1/chat/messages/m%2F1/reaction", { emoji: "👍" }],
    ["/api/v1/chat/messages/m%2F1/reaction", { emoji: null }],
  ]);
  api.get = async () => ({ items: [{
    id: "text", conversationId: "c1", senderId: "other", type: "TEXT", content: "Hello",
    createdAt: "2026-01-01T00:00:00Z", attachments: [], receipts: [], reactions: [{ userId: "other", emoji: "❤️" }],
  }] });
  assert.deepEqual((await service.getMessages("c1"))[0].reactions, [{ userId: "other", emoji: "❤️" }]);
});

test("a server without reactions gives a clear availability message", async () => {
  const { service, api } = setup();
  api.put = async () => { throw new Error("Cannot PUT /api/v1/chat/messages/message-id/reaction"); };
  await assert.rejects(service.reactToMessage("conversation", "message-id", "👍"), /temporarily unavailable/);
  api.put = async () => { throw new Error("Message not found"); };
  await assert.rejects(service.reactToMessage("conversation", "message-id", "👍"), /Message not found/);
});

test("story replies retain their body and story card after acknowledgement and a fresh recipient history load", async () => {
  const sender = setup();
  const storyReply = { storyId: "story-1", ownerName: "Kigali Universe", mediaUrl: "https://cdn.example/story.jpg", mediaType: "image" };
  let stored;
  sender.api.post = async (url, body) => {
    assert.match(url, /conversations\/c1\/messages$/);
    assert.deepEqual(body.storyReply, storyReply);
    stored = { id: "reply-1", conversationId: "c1", senderId: "sender", type: "TEXT", content: body.content, storyReply: body.storyReply, replyToId: null, createdAt: "2026-12-02T12:00:00Z", attachments: [], receipts: [] };
    return stored;
  };
  const sent = await sender.service.sendMessage("c1", "Nice event!", { storyReply });
  assert.equal(sent.text, "Nice event!");
  assert.deepEqual(sent.storyReply, storyReply);
  const recipient = setup(); // New service, no sender cache or optimistic bubble.
  recipient.api.get = async () => ({ items: [stored] });
  const [received] = await recipient.service.getMessages("c1");
  assert.equal(received.direction, "incoming");
  assert.equal(received.text, "Nice event!");
  assert.deepEqual(received.storyReply, storyReply);
  stored.deletedAt = "2026-12-02T13:00:00Z";
  const [removed] = await recipient.service.getMessages("c1", true);
  assert.equal(removed.deleted, true, "a deleted message leaves a marker in the chat");
  assert.equal(removed.text, "");
  assert.equal(removed.storyReply, undefined);
});
