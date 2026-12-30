const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(relPath, modules) {
  const source = fs.readFileSync(path.join(__dirname, "..", relPath), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exportsObject = {};
  new Function("require", "exports", compiled)((name) => {
    if (!modules[name]) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  }, exportsObject);
  return exportsObject;
}

const calls = [];
const service = load("services/assistantService.ts", {
  "@/utils/apiClient": {
    api: { post: async (...args) => calls.push(args), get: async (...args) => calls.push(args) },
  },
});
const { createAssistantChat, getAssistantChat } = load("utils/assistantChat.ts", {
  "@/services/assistantService": service,
});

const settle = () => new Promise((resolve) => setImmediate(resolve));
const reply = (text, conversationId = "c1") => ({ conversationId, reply: text, actions: [], outcome: "ANSWERED" });

test("waits longer than the server does for a reply", async () => {
  await service.askAssistant({ platform: "EVENTIS", message: "Hi" });
  const [url, body, timeout] = calls.pop();
  assert.equal(url, "/api/v1/assistant/messages");
  assert.deepEqual(body, { platform: "EVENTIS", message: "Hi" });
  assert.ok(timeout > 25_000);
});

test("keeps the conversation going and names the platform", async () => {
  const asked = [];
  const chat = createAssistantChat("FINDLOVE", async (input) => {
    asked.push(input);
    return reply(`re: ${input.message}`);
  });
  assert.equal(chat.send("  Hello  "), true);
  assert.equal(chat.getState().sending, true);
  assert.equal(chat.send("too soon"), false);
  await settle();
  chat.send("More");
  await settle();
  assert.deepEqual(chat.getState().messages.map((m) => m.text), ["Hello", "re: Hello", "More", "re: More"]);
  assert.equal(asked[0].conversationId, undefined);
  assert.equal(asked[1].conversationId, "c1");
  assert.equal(asked[1].platform, "FINDLOVE");
});

test("ignores blank messages and trims long ones to the server's limit", async () => {
  const asked = [];
  const chat = createAssistantChat("EVENTIS", async (input) => {
    asked.push(input);
    return reply("ok");
  });
  assert.equal(chat.send("   \n"), false);
  chat.send("a".repeat(1500));
  await settle();
  assert.equal(asked[0].message.length, 1000);
});

test("a failed question can be retried without showing it twice", async () => {
  let fail = true;
  const chat = createAssistantChat("EVENTIS", async () => {
    if (fail) throw new Error("Can't reach the server.");
    return reply("Back!");
  });
  chat.send("Hi");
  await settle();
  assert.equal(chat.getState().error, "Can't reach the server.");
  fail = false;
  chat.retry();
  await settle();
  assert.equal(chat.getState().error, null);
  assert.deepEqual(chat.getState().messages.map((m) => m.text), ["Hi", "Back!"]);
  chat.retry();
  assert.equal(chat.getState().sending, false);
});

test("an empty server response is an error, not a blank bubble", async () => {
  const chat = createAssistantChat("EVENTIS", async () => undefined);
  chat.send("Hi");
  await settle();
  assert.equal(chat.getState().messages.length, 1);
  assert.match(chat.getState().error, /try again/);
});

test("a reply that arrives after starting a new chat is dropped", async () => {
  let answer;
  const asked = [];
  const chat = createAssistantChat("EVENTIS", (input) => {
    asked.push(input);
    return new Promise((resolve) => (answer = resolve));
  });
  chat.send("Old");
  chat.reset();
  answer(reply("Late"));
  await settle();
  assert.deepEqual(chat.getState(), { messages: [], sending: false, error: null });
  chat.send("New");
  assert.equal(asked[1].conversationId, undefined);
});

test("chats survive closing, are separate per platform, and never cross accounts", () => {
  const first = getAssistantChat("EVENTIS", "user-a");
  assert.equal(getAssistantChat("EVENTIS", "user-a"), first);
  assert.notEqual(getAssistantChat("FINDLOVE", "user-a"), first);
  const other = getAssistantChat("EVENTIS", "user-b");
  assert.notEqual(other, first);
  assert.notEqual(getAssistantChat("EVENTIS", "user-a"), first);
});
