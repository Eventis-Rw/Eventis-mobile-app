const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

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

test("encodes and decodes contribution list with UTF-8 names and flexible amounts", () => {
  const encoded = chatLists.encodeChatListMessage({
    id: "lst_trip_1",
    title: "Trip to Gisenyi 🏖️",
    mode: "contribution",
    currency: "RWF",
    targetAmount: 100000,
    description: "Contribute based on what you have",
    createdByName: "Pacific",
    initialEntries: [
      { id: "e1", name: "Pacific", amount: 25000, status: "paid", userId: "u1" },
    ],
  });

  assert.equal(chatLists.isChatListMessage(encoded), true);
  assert.equal(
    chatLists.stripChatListTags(encoded),
    "📋 Trip to Gisenyi 🏖️ · Contribution",
  );

  const parsed = chatLists.parseChatListMessage(encoded, {
    sentAt: "2026-12-05T08:00:00Z",
    senderId: "u1",
  });
  assert.equal(parsed.id, "lst_trip_1");
  assert.equal(parsed.title, "Trip to Gisenyi 🏖️");
  assert.equal(parsed.targetAmount, 100000);
  assert.equal(parsed.initialEntries.length, 1);
  assert.equal(parsed.initialEntries[0].amount, 25000);
});

test("folds concurrent member joins, status flips, and removals without overwrites", () => {
  const listMsg = {
    id: "m1",
    sentAt: "2026-12-05T08:00:00Z",
    senderId: "u1",
    senderName: "Pacific",
    text: chatLists.encodeChatListMessage({
      id: "lst_trip",
      title: "Dream Trip",
      mode: "contribution",
      currency: "RWF",
      targetAmount: 60000,
      initialEntries: [
        { id: "e1", name: "Pacific", amount: 20000, status: "paid", userId: "u1" },
      ],
    }),
  };

  const normalMsg = {
    id: "m2",
    sentAt: "2026-12-05T08:01:00Z",
    senderId: "u2",
    senderName: "Eric",
    text: "Let's go!",
  };

  const opEricJoins = {
    id: "m3",
    sentAt: "2026-12-05T08:02:00Z",
    senderId: "u2",
    senderName: "Eric",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_trip",
        op: "upsert",
        entryId: "e2",
        name: "Eric",
        amount: 15000,
        status: "pending",
        note: "Sending tonight",
        userId: "u2",
      },
      { listTitle: "Dream Trip", mode: "contribution", currency: "RWF" },
    ),
  };

  const opAlineJoins = {
    id: "m4",
    sentAt: "2026-12-05T08:02:01Z",
    senderId: "u3",
    senderName: "Aline",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_trip",
        op: "upsert",
        entryId: "e3",
        name: "Aline",
        amount: 25000,
        status: "paid",
        userId: "u3",
      },
      { listTitle: "Dream Trip", mode: "contribution", currency: "RWF" },
    ),
  };

  const opEricPaid = {
    id: "m5",
    sentAt: "2026-12-05T08:05:00Z",
    senderId: "u2",
    senderName: "Eric",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_trip",
        op: "status",
        entryId: "e2",
        name: "Eric",
        amount: 15000,
        status: "paid",
      },
      { listTitle: "Dream Trip", mode: "contribution", currency: "RWF" },
    ),
  };

  // Deliberately pass out-of-order messages to verify deterministic chronological replay.
  const { listsByMessageId, visibleMessages, latestActiveList } =
    chatLists.resolveChatLists([opEricPaid, listMsg, opAlineJoins, normalMsg, opEricJoins]);

  // Raw op messages are folded out of the chat timeline, leaving only the list card and normal message.
  assert.deepEqual(
    visibleMessages.map((m) => m.id),
    ["m1", "m2"],
  );

  const live = listsByMessageId.m1;
  assert.equal(live.entries.length, 3);
  assert.equal(live.paidCount, 3);
  assert.equal(live.pendingCount, 0);
  assert.equal(live.totalCollected, 60000);
  assert.equal(live.progressPercent, 100);
  assert.equal(latestActiveList.id, "lst_trip");

  const summary = chatLists.formatChatListSummaryText(live);
  assert.match(summary, /60,000 RWF \/ 60,000 RWF/);
  assert.match(summary, /1\. Pacific — 20,000 RWF ✅ Paid/);
  assert.match(summary, /2\. Eric — 15,000 RWF ✅ Paid/);
  assert.match(summary, /3\. Aline — 25,000 RWF ✅ Paid/);
});

test("supports removing entries and stripping op preview tags cleanly", () => {
  const listMsg = {
    id: "m1",
    sentAt: "2026-12-05T09:00:00Z",
    text: chatLists.encodeChatListMessage({
      id: "lst_rsvp",
      title: "Friday Football",
      mode: "attendance",
      currency: "RWF",
      initialEntries: [
        { id: "e1", name: "Kevin", status: "paid" },
        { id: "e2", name: "Diane", status: "pending" },
      ],
    }),
  };

  const removeOpText = chatLists.encodeChatListOp(
    {
      listId: "lst_rsvp",
      op: "remove",
      entryId: "e2",
      name: "Diane",
    },
    { listTitle: "Friday Football", mode: "attendance" },
  );

  assert.equal(
    chatLists.stripChatListTags(removeOpText),
    "📋 Removed Diane from list (Friday Football)",
  );

  const { listsById } = chatLists.resolveChatLists([
    listMsg,
    { id: "m2", sentAt: "2026-12-05T09:02:00Z", text: removeOpText },
  ]);

  assert.equal(listsById.lst_rsvp.entries.length, 1);
  assert.equal(listsById.lst_rsvp.entries[0].name, "Kevin");
  assert.equal(listsById.lst_rsvp.paidCount, 1);
});

test("displays paid members first followed by pending, tracks avatars, and calculates remaining balances", () => {
  const listMsg = {
    id: "m1",
    sentAt: "2026-12-05T10:00:00Z",
    senderId: "u1",
    senderAvatarUrl: "https://cdn.eventis.today/u1.jpg",
    text: chatLists.encodeChatListMessage({
      id: "lst_weekend",
      title: "Weekend Trip",
      mode: "contribution",
      currency: "RWF",
      targetAmount: 100000,
      initialEntries: [
        { id: "e1", name: "Eric", amount: 15000, status: "pending", userId: "u1" },
      ],
    }),
  };

  const opAlinePaid = {
    id: "m2",
    sentAt: "2026-12-05T10:01:00Z",
    senderId: "u2",
    senderAvatarUrl: "https://cdn.eventis.today/u2.jpg",
    text: chatLists.encodeChatListOp({
      listId: "lst_weekend",
      op: "upsert",
      entryId: "e2",
      name: "Aline",
      amount: 30000,
      status: "paid",
      userId: "u2",
    }),
  };

  const opKevinPending = {
    id: "m3",
    sentAt: "2026-12-05T10:02:00Z",
    senderId: "u3",
    text: chatLists.encodeChatListOp({
      listId: "lst_weekend",
      op: "upsert",
      entryId: "e3",
      name: "Kevin",
      amount: 20000,
      status: "pending",
      userId: "u3",
      avatarUrl: "https://cdn.eventis.today/u3.jpg",
    }),
  };

  const opDianePaid = {
    id: "m4",
    sentAt: "2026-12-05T10:03:00Z",
    senderId: "u4",
    text: chatLists.encodeChatListOp({
      listId: "lst_weekend",
      op: "upsert",
      entryId: "e4",
      name: "Diane",
      amount: 25000,
      status: "paid",
      userId: "u4",
    }),
  };

  const { listsById } = chatLists.resolveChatLists([
    listMsg,
    opAlinePaid,
    opKevinPending,
    opDianePaid,
  ]);
  const live = listsById.lst_weekend;

  // Paid members appear FIRST (Aline, Diane), followed by Pending members (Eric, Kevin).
  assert.deepEqual(
    live.entries.map((e) => `${e.name}:${e.status}`),
    ["Aline:paid", "Diane:paid", "Eric:pending", "Kevin:pending"],
  );
  // Avatars resolved from both op payload and message envelope.
  assert.equal(live.entries.find((e) => e.name === "Aline").avatarUrl, "https://cdn.eventis.today/u2.jpg");
  assert.equal(live.entries.find((e) => e.name === "Kevin").avatarUrl, "https://cdn.eventis.today/u3.jpg");
  assert.equal(live.entries.find((e) => e.name === "Eric").avatarUrl, "https://cdn.eventis.today/u1.jpg");
  // Collected = 55,000; Goal = 100,000 -> Remaining = 45,000.
  assert.equal(live.totalCollected, 55000);
  assert.equal(live.remainingBalance, 45000);
  assert.equal(live.progressPercent, 55);
});

test("maps backend ApiChatListPayload cleanly and adopts API-backed lists directly in resolveChatLists", () => {
  const mapped = chatLists.mapApiChatList(
    {
      id: "db-list-1",
      title: "Gisenyi Weekend",
      currency: "RWF",
      targetAmount: 200000,
      createdById: "u1",
      createdAt: "2026-12-05T09:00:00Z",
      updatedAt: "2026-12-05T09:10:00Z",
      entries: [
        {
          id: "ent-1",
          userId: "u2",
          name: "Eric",
          avatarUrl: "/uploads/eric.jpg",
          amount: 20000,
          status: "PENDING",
        },
        {
          id: "ent-2",
          userId: "u1",
          name: "Aline",
          avatarUrl: "/uploads/aline.jpg",
          amount: 50000,
          status: "PAID",
        },
      ],
    },
    "msg-api-1",
    (raw) => (raw ? `https://api.eventis.rw${raw}` : ""),
  );

  assert.equal(mapped.source, "api");
  assert.equal(mapped.messageId, "msg-api-1");
  assert.deepEqual(
    mapped.entries.map((e) => `${e.name}:${e.status}`),
    ["Aline:paid", "Eric:pending"],
  );
  assert.equal(mapped.entries[0].avatarUrl, "https://api.eventis.rw/uploads/aline.jpg");
  assert.equal(mapped.totalCollected, 50000);
  assert.equal(mapped.remainingBalance, 150000);
  assert.equal(mapped.progressPercent, 25);

  const { listsByMessageId, latestActiveList } = chatLists.resolveChatLists([
    { id: "msg-api-1", text: "", sentAt: "2026-12-05T09:00:00Z", list: mapped },
  ]);
  assert.equal(listsByMessageId["msg-api-1"].id, "db-list-1");
  assert.equal(listsByMessageId["msg-api-1"].source, "api");
  assert.equal(latestActiveList.id, "db-list-1");
});
