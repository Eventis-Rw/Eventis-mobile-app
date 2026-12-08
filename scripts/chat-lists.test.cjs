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


test("Attendance lists track Present, Absent, and Pending statuses cleanly", () => {
  assert.equal(chatLists.statusLabelForMode("attendance", "paid"), "Present");
  assert.equal(chatLists.statusLabelForMode("attendance", "declined"), "Absent");
  assert.equal(chatLists.statusLabelForMode("attendance", "pending"), "Pending");
  assert.equal(chatLists.nextToggleStatus("paid", "attendance"), "declined");
  assert.equal(chatLists.nextToggleStatus("declined", "attendance"), "paid");
  assert.equal(chatLists.nextToggleStatus("pending", "attendance"), "paid");

  const listMsg = {
    id: "att_1",
    sentAt: "2026-12-06T08:00:00Z",
    senderId: "u1",
    senderName: "Pacific",
    text: chatLists.encodeChatListMessage({
      id: "lst_att",
      title: "Sunday Rehearsal",
      mode: "attendance",
      currency: "RWF",
      createdById: "u1",
      createdByName: "Pacific",
      initialEntries: [
        { id: "e1", name: "Pacific", status: "paid", userId: "u1" },
        { id: "e2", name: "Aline", status: "declined", userId: "u2" },
        { id: "e3", name: "Kevin", status: "pending", userId: "u3" },
      ],
    }),
  };

  const { listsById } = chatLists.resolveChatLists([listMsg]);
  const live = listsById.lst_att;
  assert.equal(live.mode, "attendance");
  assert.equal(live.paidCount, 1);
  assert.equal(live.declinedCount, 1);
  assert.equal(live.pendingCount, 1);
  assert.match(
    chatLists.formatChatListSummaryText(live),
    /1 present · 1 absent · 1 pending/,
  );
});

test("Ikibina generates periods, preserves history, supports partial & late payments, and only counts verified money", () => {
  const createdMsg = {
    id: "ik_m1",
    sentAt: "2026-10-01T08:00:00Z",
    senderId: "u_creator",
    senderName: "Pacific",
    text: chatLists.encodeChatListMessage({
      id: "lst_ikibina_1",
      title: "Kigali Monthly Ikibina",
      mode: "ikibina",
      currency: "RWF",
      createdById: "u_creator",
      createdByName: "Pacific",
      treasurerIds: ["u_treas"],
      ikibina: {
        frequency: "monthly",
        amountPerMember: 20000,
        startDate: "2026-10-01",
        paymentDeadline: "5th of every month",
        rules: "All payments verified by Treasurer.",
        payoutRotationEnabled: true,
      },
      paymentDetails: {
        method: "mobile_money",
        provider: "MTN MoMo",
        accountNumber: "0788123456",
        accountHolderName: "Pacific Uwitonze",
        currency: "RWF",
      },
      initialEntries: [
        { id: "e1", name: "Pacific", status: "pending", userId: "u_creator" },
        { id: "e2", name: "Aline", status: "pending", userId: "u_treas" },
        { id: "e3", name: "Eric", status: "pending", userId: "u_member" },
      ],
    }),
  };

  // Eric submits a PARTIAL payment (8,000) for Period 1 (Oct 2026)
  const submitPartialP1 = {
    id: "ik_m2",
    sentAt: "2026-10-03T10:00:00Z",
    senderId: "u_member",
    senderName: "Eric",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_ikibina_1",
        op: "submit_payment",
        entryId: "e3",
        actorName: "Eric",
        payment: {
          id: "pay_1",
          periodId: "per_1",
          entryId: "e3",
          userId: "u_member",
          memberName: "Eric",
          amount: 8000,
          status: "submitted",
          reference: "MOMO-1001",
          submittedAt: "2026-10-03T10:00:00Z",
        },
      },
      { listTitle: "Kigali Monthly Ikibina", mode: "ikibina", currency: "RWF" },
    ),
  };

  // Before Treasurer verifies: confirmed collected MUST remain 0!
  const beforeVerify = chatLists.resolveChatLists(
    [createdMsg, submitPartialP1],
    new Date("2026-12-06T12:00:00Z"),
  ).listsById.lst_ikibina_1;

  // Oct, Nov, Dec -> 3 periods auto-generated and preserved!
  assert.equal(beforeVerify.resolvedPeriods.length, 3);
  const p1Before = beforeVerify.resolvedPeriods.find((p) => p.period.id === "per_1");
  assert.equal(p1Before.totalConfirmedCollected, 0);
  assert.equal(p1Before.awaitingVerificationAmount, 8000);
  assert.equal(p1Before.awaitingVerificationCount, 1);
  // Pacific & Aline missed Oct 2026 due date -> automatically Overdue!
  assert.equal(
    p1Before.records.find((r) => r.entryId === "e1").status,
    "overdue",
  );
  assert.equal(
    p1Before.records.find((r) => r.entryId === "e3").status,
    "submitted",
  );

  // Treasurer verifies Eric's 8,000 partial payment on Period 1
  const verifyPartial = {
    id: "ik_m3",
    sentAt: "2026-10-04T09:00:00Z",
    senderId: "u_treas",
    senderName: "Aline",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_ikibina_1",
        op: "review_payment",
        entryId: "_payment",
        paymentId: "pay_1",
        paymentDecision: "paid",
        actorName: "Aline",
      },
      { listTitle: "Kigali Monthly Ikibina", mode: "ikibina", currency: "RWF" },
    ),
  };

  // Eric makes a LATE remaining payment (12,000) in December against original Period 1 (Oct)!
  const submitLateBalanceP1 = {
    id: "ik_m4",
    sentAt: "2026-12-06T11:00:00Z",
    senderId: "u_member",
    senderName: "Eric",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_ikibina_1",
        op: "submit_payment",
        entryId: "e3",
        actorName: "Eric",
        payment: {
          id: "pay_2",
          periodId: "per_1",
          entryId: "e3",
          userId: "u_member",
          memberName: "Eric",
          amount: 12000,
          status: "submitted",
          reference: "MOMO-2002",
          submittedAt: "2026-12-06T11:00:00Z",
        },
      },
      { listTitle: "Kigali Monthly Ikibina", mode: "ikibina", currency: "RWF" },
    ),
  };

  const verifyLateBalance = {
    id: "ik_m5",
    sentAt: "2026-12-06T11:05:00Z",
    senderId: "u_treas",
    senderName: "Aline",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_ikibina_1",
        op: "review_payment",
        entryId: "_payment",
        paymentId: "pay_2",
        paymentDecision: "paid",
        actorName: "Aline",
      },
      { listTitle: "Kigali Monthly Ikibina", mode: "ikibina", currency: "RWF" },
    ),
  };

  // Pacific submits a payment for Period 3 (Dec) that gets REJECTED
  const submitBadP3 = {
    id: "ik_m6",
    sentAt: "2026-12-06T11:10:00Z",
    senderId: "u_creator",
    senderName: "Pacific",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_ikibina_1",
        op: "submit_payment",
        entryId: "e1",
        actorName: "Pacific",
        payment: {
          id: "pay_3",
          periodId: "per_3",
          entryId: "e1",
          userId: "u_creator",
          memberName: "Pacific",
          amount: 20000,
          status: "submitted",
          reference: "WRONG-REF",
          submittedAt: "2026-12-06T11:10:00Z",
        },
      },
      { listTitle: "Kigali Monthly Ikibina", mode: "ikibina", currency: "RWF" },
    ),
  };

  const rejectBadP3 = {
    id: "ik_m7",
    sentAt: "2026-12-06T11:12:00Z",
    senderId: "u_treas",
    senderName: "Aline",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_ikibina_1",
        op: "review_payment",
        entryId: "_payment",
        paymentId: "pay_3",
        paymentDecision: "rejected",
        rejectionReason: "Reference not found",
        actorName: "Aline",
      },
      { listTitle: "Kigali Monthly Ikibina", mode: "ikibina", currency: "RWF" },
    ),
  };

  const afterAll = chatLists.resolveChatLists(
    [
      createdMsg,
      submitPartialP1,
      verifyPartial,
      submitLateBalanceP1,
      verifyLateBalance,
      submitBadP3,
      rejectBadP3,
    ],
    new Date("2026-12-06T12:00:00Z"),
  ).listsById.lst_ikibina_1;

  // Period 1 preserved with Eric fully paid (8,000 + 12,000 = 20,000)!
  const p1After = afterAll.resolvedPeriods.find((p) => p.period.id === "per_1");
  const ericP1 = p1After.records.find((r) => r.entryId === "e3");
  assert.equal(ericP1.verifiedPaidAmount, 20000);
  assert.equal(ericP1.outstandingBalance, 0);
  assert.equal(ericP1.status, "paid");
  assert.equal(p1After.totalConfirmedCollected, 20000);
  assert.equal(p1After.paidMembersCount, 1);

  // Period 3 rejected payment does NOT count as collected and shows Rejected
  const p3After = afterAll.resolvedPeriods.find((p) => p.period.id === "per_3");
  assert.equal(p3After.totalConfirmedCollected, 0);
  assert.equal(p3After.records.find((r) => r.entryId === "e1").status, "rejected");

  // Payout rotation rotates cleanly across periods 1 -> 2 -> 3
  assert.equal(p1After.period.payoutRecipientName, "Pacific");
  assert.equal(afterAll.resolvedPeriods[1].period.payoutRecipientName, "Aline");
  assert.equal(p3After.period.payoutRecipientName, "Eric");

  // Payment details copy string includes provider, account number, holder, currency
  assert.match(
    chatLists.formatPaymentDetailsCopyText(afterAll.paymentDetails, "RWF"),
    /Mobile Money · MTN MoMo · 0788123456 · Pacific Uwitonze · RWF/,
  );
});

test("enforces permissions for Admin, Creator, Treasurer, and Ordinary Members", () => {
  const list = {
    mode: "ikibina",
    createdById: "u_creator",
    treasurerIds: ["u_treas"],
  };
  const ownEntry = {
    id: "e_member",
    name: "Eric",
    userId: "u_member",
    status: "pending",
    updatedAt: "2026-12-06T00:00:00Z",
  };
  const otherEntry = {
    id: "e_other",
    name: "Diane",
    userId: "u_other",
    status: "pending",
    updatedAt: "2026-12-06T00:00:00Z",
  };

  const creatorPerms = chatLists.getChatListPermissions(list, {
    userId: "u_creator",
    groupRole: "MEMBER",
  });
  assert.equal(creatorPerms.canManageParticipants, true);
  assert.equal(creatorPerms.canManageSettings, true);
  assert.equal(creatorPerms.canVerifyPayments, true);
  assert.equal(creatorPerms.canRemoveEntry(otherEntry), true);

  const adminPerms = chatLists.getChatListPermissions(list, {
    userId: "u_admin",
    groupRole: "ADMIN",
  });
  assert.equal(adminPerms.canManageParticipants, true);
  assert.equal(adminPerms.canManageSettings, true);
  assert.equal(adminPerms.canVerifyPayments, true);

  const treasurerPerms = chatLists.getChatListPermissions(list, {
    userId: "u_treas",
    groupRole: "MEMBER",
  });
  assert.equal(treasurerPerms.canVerifyPayments, true);
  assert.equal(treasurerPerms.canManageParticipants, true);
  assert.equal(treasurerPerms.canManageSettings, true);
  assert.equal(treasurerPerms.canRemoveEntry(otherEntry), false);

  const memberPerms = chatLists.getChatListPermissions(list, {
    userId: "u_member",
    groupRole: "MEMBER",
  });
  assert.equal(memberPerms.canManageParticipants, false);
  assert.equal(memberPerms.canManageSettings, false);
  assert.equal(memberPerms.canVerifyPayments, false);
  assert.equal(memberPerms.canEditEntry(ownEntry), true);
  assert.equal(memberPerms.canSubmitPaymentFor(ownEntry), true);
  assert.equal(memberPerms.canEditEntry(otherEntry), false);
  assert.equal(memberPerms.canRemoveEntry(otherEntry), false);
  assert.equal(memberPerms.canRemoveEntry(ownEntry), false);
});

test("supports per-member custom amounts, global Other payment method, and 3-step Unpaid/Pending Review/Paid labels", () => {
  assert.equal(chatLists.ikibinaStatusLabel("pending"), "Unpaid");
  assert.equal(chatLists.ikibinaStatusLabel("submitted"), "Pending Review");
  assert.equal(chatLists.ikibinaStatusLabel("verification"), "Pending Review");
  assert.equal(chatLists.ikibinaStatusLabel("paid"), "Paid");
  assert.equal(chatLists.paymentMethodLabel("other"), "Other");
  assert.equal(chatLists.paymentMethodLabel("bank_account"), "Bank");
  assert.equal(chatLists.paymentMethodLabel("mobile_money"), "Mobile Money");

  const msg = {
    id: "global_1",
    sentAt: "2026-12-08T08:00:00Z",
    senderId: "u1",
    senderName: "Alice",
    text: chatLists.encodeChatListMessage({
      id: "lst_global",
      title: "Team Savings Group",
      mode: "ikibina",
      currency: "USD",
      createdById: "u1",
      ikibina: {
        frequency: "monthly",
        amountPerMember: 100,
        startDate: "2026-12-01",
      },
      paymentDetails: {
        method: "other",
        provider: "PayPal",
        accountNumber: "treasurer@eventis.today",
        accountHolderName: "Group Treasurer",
        currency: "USD",
      },
      initialEntries: [
        { id: "e1", name: "Alice M.", amount: 150, status: "pending", userId: "u1" },
        { id: "e2", name: "Brian K.", status: "pending", userId: "u2" },
      ],
    }),
  };

  const live = chatLists.resolveChatLists(
    [msg],
    new Date("2026-12-08T09:00:00Z"),
  ).listsById.lst_global;

  // Alice has custom $150, Brian defaults to $100 -> Total Target = $250
  assert.equal(live.ikibinaDashboard.totalExpected, 250);
  assert.equal(live.paymentDetails.method, "other");
  assert.equal(live.paymentDetails.provider, "PayPal");
  assert.match(
    chatLists.formatPaymentDetailsCopyText(live.paymentDetails, "USD"),
    /Other · PayPal · treasurer@eventis\.today · Group Treasurer · USD/,
  );
});


test("builds MTN MoMo, Airtel Money, and eKash dial options dynamically from payment details", () => {
  // 1. MTN MoMo phone -> direct MTN USSD with amount + Airtel Money via eKash
  const mtnOpts = chatLists.buildListPayOptions(
    {
      method: "mobile_money",
      provider: "MTN",
      accountNumber: "+250 788 123 456",
      accountHolderName: "Pacific",
      currency: "RWF",
    },
    10000,
    "RWF",
  );
  assert.equal(mtnOpts.length, 2);
  assert.equal(mtnOpts[0].brand, "mtn");
  assert.equal(mtnOpts[0].ussdCode, "*182*1*1*0788123456*10000#");
  assert.equal(mtnOpts[1].brand, "airtel");
  assert.equal(mtnOpts[1].badge, "eKash");
  assert.equal(mtnOpts[1].ussdCode, "*500*1*2#");

  // 2. Airtel Money merchant code -> direct Airtel USSD + MTN via eKash
  const airtelOpts = chatLists.buildListPayOptions(
    {
      method: "mobile_money",
      provider: "Airtel Money",
      accountNumber: "33918481",
      accountHolderName: "Group Treasurer",
      currency: "RWF",
    },
    5000,
    "RWF",
  );
  assert.equal(airtelOpts[0].brand, "airtel");
  assert.equal(airtelOpts[0].ussdCode, "*185*9*33918481*5000#");
  assert.equal(airtelOpts[1].brand, "mtn");
  assert.equal(airtelOpts[1].badge, "eKash");
  assert.equal(airtelOpts[1].ussdCode, "*182*1*2#");

  // 3. Bank Account (RWF) -> Bank Transfer + MTN eKash + Airtel eKash
  const bankOpts = chatLists.buildListPayOptions(
    {
      method: "bank_account",
      provider: "Bank of Kigali",
      accountNumber: "00040-00123456-78",
      accountHolderName: "Kigali Savings",
      currency: "RWF",
    },
    undefined,
    "RWF",
  );
  assert.equal(bankOpts.length, 3);
  assert.equal(bankOpts[0].brand, "bank");
  assert.equal(bankOpts[1].badge, "eKash");
  assert.equal(bankOpts[2].badge, "eKash");

  // 4. Global Other (PayPal USD) -> single clean Copy option, no Rwanda USSD
  const globalOpts = chatLists.buildListPayOptions(
    {
      method: "other",
      provider: "PayPal",
      accountNumber: "treasurer@eventis.today",
      accountHolderName: "Group Treasurer",
      currency: "USD",
    },
    100,
    "USD",
  );
  assert.equal(globalOpts.length, 1);
  assert.equal(globalOpts[0].brand, "other");
  assert.equal(globalOpts[0].ussdCode, undefined);
});

test("Attendance planned eventDate countdown & custom status labels encode, resolve, and update cleanly", () => {
  const fixedNow = new Date("2026-12-08T10:00:00Z");
  const todayCd = chatLists.formatEventCountdown("2026-12-08", fixedNow);
  assert.equal(todayCd.countdownLabel, "Today");
  assert.equal(todayCd.daysRemaining, 0);

  const tomorrowCd = chatLists.formatEventCountdown("2026-12-09", fixedNow);
  assert.equal(tomorrowCd.countdownLabel, "Tomorrow");
  assert.equal(tomorrowCd.daysRemaining, 1);

  const futureCd = chatLists.formatEventCountdown("2026-12-15", fixedNow);
  assert.equal(futureCd.countdownLabel, "In 7 days");
  assert.equal(futureCd.dateLabel, "Dec 15");

  const pastCd = chatLists.formatEventCountdown("2026-12-05", fixedNow);
  assert.equal(pastCd.countdownLabel, "3 days ago");
  assert.equal(pastCd.isPast, true);

  const createMsg = {
    id: "m1",
    sentAt: "2026-12-08T08:00:00Z",
    senderId: "u1",
    senderName: "Pacific",
    text: chatLists.encodeChatListMessage({
      id: "lst_att_custom",
      title: "Saturday Choir Practice",
      mode: "attendance",
      description: "Kigali Heights",
      eventDate: "2026-12-15",
      attendanceLabels: { positive: "Available", negative: "Not available" },
      currency: "",
      initialEntries: [
        { id: "e1", name: "Pacific", status: "paid", userId: "u1" },
        { id: "e2", name: "Aline", status: "paid", userId: "u2" },
      ],
    }),
  };

  const toggleOp = {
    id: "m2",
    sentAt: "2026-12-08T08:05:00Z",
    senderId: "u2",
    senderName: "Aline",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_att_custom",
        op: "status",
        entryId: "e2",
        name: "Aline",
        status: "declined",
        userId: "u2",
      },
      { listTitle: "Saturday Choir Practice", mode: "attendance" },
    ),
  };

  const updateLabelsOp = {
    id: "m3",
    sentAt: "2026-12-08T08:10:00Z",
    senderId: "u1",
    senderName: "Pacific",
    text: chatLists.encodeChatListOp(
      {
        listId: "lst_att_custom",
        op: "update_settings",
        entryId: "_settings",
        eventDate: "2026-12-20",
        attendanceLabels: { positive: "True", negative: "False" },
      },
      { listTitle: "Saturday Choir Practice", mode: "attendance" },
    ),
  };

  const { listsById } = chatLists.resolveChatLists([
    createMsg,
    toggleOp,
    updateLabelsOp,
  ]);
  const live = listsById.lst_att_custom;
  assert.equal(live.eventDate, "2026-12-20");
  assert.deepEqual(live.attendanceLabels, { positive: "True", negative: "False" });
  assert.equal(
    chatLists.statusLabelForMode("attendance", "paid", live.attendanceLabels),
    "True",
  );
  assert.equal(
    chatLists.statusLabelForMode("attendance", "declined", live.attendanceLabels),
    "False",
  );
  assert.equal(live.paidCount, 1);
  assert.equal(live.declinedCount, 1);
});

test("Group Savings calculates member expected amounts from number of shares × amount per share", () => {
  const createMsg = {
    id: "m1",
    sentAt: "2026-12-08T08:00:00Z",
    senderId: "u1",
    senderName: "Pacific",
    text: chatLists.encodeChatListMessage({
      id: "lst_shares",
      title: "Kigali Monthly Savings",
      mode: "ikibina",
      currency: "RWF",
      ikibina: {
        frequency: "monthly",
        amountPerMember: 10000, // 1 share = 10,000 RWF
        startDate: "2026-12-01",
      },
      initialEntries: [
        { id: "e1", name: "Pacific", shares: 2, status: "pending", userId: "u1" },
        { id: "e2", name: "Aline", shares: 1, status: "pending", userId: "u2" },
        { id: "e3", name: "Eric", shares: 3, status: "pending", userId: "u3" },
      ],
    }),
  };

  const { listsById } = chatLists.resolveChatLists(
    [createMsg],
    new Date("2026-12-08T10:00:00Z"),
  );
  const live = listsById.lst_shares;
  const recs = live.resolvedPeriods[0].records;
  const byId = Object.fromEntries(recs.map((r) => [r.entryId, r]));

  assert.equal(byId.e1.shares, 2);
  assert.equal(byId.e1.expectedAmount, 20000);
  assert.equal(byId.e2.shares, 1);
  assert.equal(byId.e2.expectedAmount, 10000);
  assert.equal(byId.e3.shares, 3);
  assert.equal(byId.e3.expectedAmount, 30000);
  assert.equal(live.ikibinaDashboard.totalExpected, 60000);
});

test("validates Rwandan 10-digit phones, alphanumeric telecom codes, and digits-only bank numbers", () => {
  // Valid MTN 10-digit phone (078 / 079)
  assert.equal(
    chatLists.validateRwandaPaymentDetails({
      method: "mobile_money",
      provider: "MTN MoMo",
      mobileAccountKind: "phone",
      accountNumber: "0788123456",
      accountHolderName: "Pacific",
    }).valid,
    true,
  );
  // Reject Airtel prefix on MTN MoMo
  assert.equal(
    chatLists.validateRwandaPaymentDetails({
      method: "mobile_money",
      provider: "MTN MoMo",
      mobileAccountKind: "phone",
      accountNumber: "0738123456",
      accountHolderName: "Pacific",
    }).valid,
    false,
  );
  // Reject non-digits or wrong length on phone
  assert.equal(
    chatLists.validateRwandaPaymentDetails({
      method: "mobile_money",
      provider: "Airtel Money",
      mobileAccountKind: "phone",
      accountNumber: "073812345",
      accountHolderName: "Pacific",
    }).valid,
    false,
  );
  // Valid Airtel 10-digit phone (072 / 073)
  assert.equal(
    chatLists.validateRwandaPaymentDetails({
      method: "mobile_money",
      provider: "Airtel Money",
      mobileAccountKind: "phone",
      accountNumber: "0738123456",
      accountHolderName: "Pacific",
    }).valid,
    true,
  );
  // Valid mixed alphanumeric telecom merchant/pay code
  const codeCheck = chatLists.validateRwandaPaymentDetails({
    method: "mobile_money",
    provider: "MTN MoMo",
    mobileAccountKind: "code",
    accountNumber: "mt123ab",
    accountHolderName: "Kigali Group",
  });
  assert.equal(codeCheck.valid, true);
  assert.equal(codeCheck.normalizedAccount, "MT123AB");
  const codeOpts = chatLists.buildListPayOptions(
    {
      method: "mobile_money",
      provider: "MTN MoMo",
      accountNumber: codeCheck.normalizedAccount,
      accountHolderName: "Kigali Group",
      currency: "RWF",
    },
    10000,
    "RWF",
  );
  assert.equal(codeOpts[0].ussdCode, "*182*8*1*MT123AB*10000#");

  // Bank: digits only, 10-16 digits
  assert.equal(
    chatLists.validateRwandaPaymentDetails({
      method: "bank_account",
      provider: "Bank of Kigali",
      accountNumber: "000400012345678",
      accountHolderName: "Kigali Savings",
    }).valid,
    true,
  );
  assert.equal(
    chatLists.validateRwandaPaymentDetails({
      method: "bank_account",
      provider: "Bank of Kigali",
      accountNumber: "00040-00123-78",
      accountHolderName: "Kigali Savings",
    }).valid,
    false,
  );
});
