/** Local Live simulator. These client-side checks never authorize a real broadcast; wallets are credited only after a confirmed payment. */
export const LIVE_LIMITS = { rooms: 5, guests: 4, durationMs: 30 * 60_000, dailySessions: 1, dailyGiftCoins: 50_000 } as const;
export const LIVE_STARTING_COINS = 500;
export const LIVE_GIFTS = [
  { id: "rose", name: "Rose", emoji: "🌹", coins: 1 },
  { id: "gg", name: "GG", emoji: "👍", coins: 1 },
  { id: "finger_heart", name: "Finger Heart", emoji: "🫶", coins: 5 },
  { id: "spark", name: "Spark", emoji: "✨", coins: 10 },
  { id: "coffee", name: "Coffee", emoji: "☕", coins: 15 },
  { id: "mic_drop", name: "Mic Drop", emoji: "🎤", coins: 30 },
  { id: "applause", name: "Applause", emoji: "👏", coins: 50 },
  { id: "shades", name: "Cool Shades", emoji: "😎", coins: 75 },
  { id: "spotlight", name: "Spotlight", emoji: "🌟", coins: 100 },
  { id: "ingoma", name: "Ingoma", emoji: "🥁", coins: 150 },
  { id: "guitar", name: "Guitar", emoji: "🎸", coins: 199 },
  { id: "confetti", name: "Confetti", emoji: "🎊", coins: 299 },
  { id: "crown", name: "Crown", emoji: "👑", coins: 399 },
  { id: "encore", name: "Encore", emoji: "🎉", coins: 500 },
  { id: "fireworks", name: "Fireworks", emoji: "🎆", coins: 1000 },
  { id: "trophy", name: "Trophy", emoji: "🏆", coins: 1500 },
  { id: "diamond", name: "Diamond", emoji: "💎", coins: 2000 },
  { id: "silverback", name: "Silverback", emoji: "🦍", coins: 2999 },
  { id: "sports_car", name: "Sports Car", emoji: "🏎️", coins: 5000 },
  { id: "kivu_cruise", name: "Kivu Cruise", emoji: "🛥️", coins: 7500 },
  { id: "private_jet", name: "Private Jet", emoji: "🛩️", coins: 10000 },
  { id: "volcano", name: "Virunga", emoji: "🌋", coins: 20000 },
  { id: "lion", name: "Lion King", emoji: "🦁", coins: 29999 },
  { id: "galaxy", name: "Galaxy", emoji: "🌌", coins: 44999 },
] as const;
export type LiveGift = (typeof LIVE_GIFTS)[number];
export type LivePerson = { id: string; name: string; avatar?: string };
export type LiveMode = "video" | "voice";
export type LiveMessage = { id: string; person: LivePerson; text: string; at: number; kind: "chat" | "gift" | "system" };
export type LiveRoom = {
  id: string; host: LivePerson; title: string; mode: LiveMode; eventId?: string; cover?: string;
  /** Display-only count for seeded previews; never used as real audience or analytics. */
  previewViewers?: number;
  /** Host-issued, one-way microphone stop requests; guests explicitly unmute themselves. */
  microphoneMutes?: Record<string, number>;
  startedAt: number; endsAt: number; endedAt?: number; guests: LivePerson[]; requests: LivePerson[];
  invitations: LivePerson[]; audience: LivePerson[]; mutedIds: string[]; blockedIds: string[];
  messages: LiveMessage[]; chatEnabled: boolean; giftsEnabled: boolean; reactions: number;
  /** Guests the host has granted comment-moderation rights to (mute/pin/delete/clear). */
  moderatorIds?: string[];
  /** The single comment currently pinned to the top of chat, if any. */
  pinnedMessageId?: string;
};
export type LiveDraft = { title: string; mode: LiveMode; eventId?: string; cover?: string; chatEnabled: boolean; giftsEnabled: boolean };
export type LiveTransaction = { id: string; roomId: string; senderId: string; hostId: string; guestIds: string[]; giftId: string; coins: number; at: number };
export type LivePurchase = { id: string; userId: string; coins: number; priceRwf: number; at: number };
export type LiveState = {
  version: 1; rooms: LiveRoom[]; queue: { person: LivePerson; draft: LiveDraft; at: number }[];
  wallets: Record<string, number>; transactions: LiveTransaction[]; starts: { userId: string; at: number }[];
  purchases?: LivePurchase[];
};
export const liveBalance = (state: LiveState, userId: string) => state.wallets[userId] ?? LIVE_STARTING_COINS;

export type LiveMessageRole = "host" | "cohost" | "moderator" | "viewer";
/** Single source of truth for a message sender's badge — shared by the floating
 * comment overlay and the full comment panel, instead of each re-deriving it. */
export function getMessageRole(
  room: Pick<LiveRoom, "host" | "guests" | "moderatorIds">,
  personId: string,
): LiveMessageRole {
  if (personId === room.host.id) return "host";
  if ((room.moderatorIds ?? []).includes(personId)) return "moderator";
  if (room.guests.some((g) => g.id === personId)) return "cohost";
  return "viewer";
}
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
const id = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
const ensure = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
export function createLiveState(now = Date.now()): LiveState {
  const hosts = [
    { name: "Kigali Jazz", title: "Backstage pre-show", mode: "video" as const, previewViewers: 1200, cover: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=900" },
    { name: "DJ Mugo", title: "Friday warm-up set", mode: "video" as const, previewViewers: 348, cover: "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=900" },
    { name: "Aline U.", title: "Artist Q&A", mode: "voice" as const, previewViewers: 96 },
    { name: "Beats KG", title: "Live beat making", mode: "voice" as const, previewViewers: 52 },
    { name: "Nadia S.", title: "Open dance class", mode: "video" as const, previewViewers: 21 },
  ];
  return { version: 1, queue: [], wallets: {}, transactions: [], starts: [], rooms: hosts.map((h, i) => ({
    ...h, id: `sample_${i}`, host: { id: `sample_host_${i}`, name: h.name },
    startedAt: now, endsAt: now + LIVE_LIMITS.durationMs, guests: [], requests: [], invitations: [], audience: [],
    mutedIds: [], blockedIds: [], messages: [], chatEnabled: true, giftsEnabled: true, reactions: 0, moderatorIds: [],
  })) };
}
export function activeRooms(state: LiveState, now = Date.now()) { return state.rooms.filter(r => !r.endedAt && r.endsAt > now); }
export function refreshLiveSamples(state: LiveState, now = Date.now()): LiveState {
  const settled = tickLiveState(state, now);
  const templates = createLiveState(now).rooms;
  const sampleIds = new Set(templates.map(room => room.id));
  const otherRooms = settled.rooms.filter(room => !sampleIds.has(room.id));
  const available = Math.max(0, LIVE_LIMITS.rooms - otherRooms.filter(room => !room.endedAt && room.endsAt > now).length);
  const samples = templates.slice(0, available).map(template => {
    const existing = settled.rooms.find(room => room.id === template.id && !room.endedAt && room.endsAt > now);
    // Refresh fixture presentation for existing installs without losing their interactions.
    return existing ? { ...existing, host: template.host, title: template.title, mode: template.mode, cover: template.cover,
      previewViewers: template.previewViewers, startedAt: now, endsAt: now + LIVE_LIMITS.durationMs } : template;
  });
  return { ...settled, rooms: [...otherRooms, ...samples] };
}
export function readLiveState(raw: string | null, now = Date.now()): LiveState {
  if (!raw) return createLiveState(now);
  const data = JSON.parse(raw);
  const person = (p: any) => p && typeof p.id === "string" && typeof p.name === "string" && (!p.avatar || typeof p.avatar === "string");
  const people = (ps: any) => Array.isArray(ps) && ps.every(person);
  const strings = (xs: any) => Array.isArray(xs) && xs.every((x: any) => typeof x === "string");
  const draft = (d: any) => d && typeof d.title === "string" && ["voice", "video"].includes(d.mode) && typeof d.chatEnabled === "boolean" && typeof d.giftsEnabled === "boolean";
  const valid = data?.version === 1 && Array.isArray(data.rooms) && data.rooms.every((r: any) =>
    draft(r) && typeof r.id === "string" && person(r.host) && Number.isFinite(r.startedAt) && Number.isFinite(r.endsAt) &&
    (!r.endedAt || Number.isFinite(r.endedAt)) && Number.isFinite(r.reactions) &&
    people(r.guests) && people(r.requests) && people(r.invitations) && people(r.audience) && strings(r.mutedIds) && strings(r.blockedIds) &&
    (r.moderatorIds === undefined || strings(r.moderatorIds)) &&
    (r.pinnedMessageId === undefined || typeof r.pinnedMessageId === "string") &&
    (r.microphoneMutes === undefined || (r.microphoneMutes && typeof r.microphoneMutes === "object" && !Array.isArray(r.microphoneMutes) && Object.values(r.microphoneMutes).every(n => Number.isSafeInteger(n) && Number(n) > 0))) &&
    Array.isArray(r.messages) && r.messages.every((m: any) => m && typeof m.id === "string" && person(m.person) && typeof m.text === "string" && Number.isFinite(m.at) && ["chat", "gift", "system"].includes(m.kind))) &&
    Array.isArray(data.queue) && data.queue.every((q: any) => q && person(q.person) && draft(q.draft) && Number.isFinite(q.at)) &&
    Array.isArray(data.starts) && data.starts.every((s: any) => s && typeof s.userId === "string" && Number.isFinite(s.at)) &&
    data.wallets && typeof data.wallets === "object" && !Array.isArray(data.wallets) && Object.values(data.wallets).every(n => Number.isSafeInteger(n) && Number(n) >= 0) &&
    Array.isArray(data.transactions) && data.transactions.every((t: any) => t && [t.id, t.roomId, t.senderId, t.hostId, t.giftId].every(v => typeof v === "string") && strings(t.guestIds) && Number.isSafeInteger(t.coins) && t.coins > 0 && Number.isFinite(t.at)) &&
    (data.purchases === undefined || Array.isArray(data.purchases) && data.purchases.every((p: any) => p && typeof p.id === "string" && typeof p.userId === "string" && Number.isSafeInteger(p.coins) && p.coins > 0 && Number.isSafeInteger(p.priceRwf) && Number.isFinite(p.at)));
  ensure(valid, "Your Live demo data could not be read. Reset the demo to start again.");
  return tickLiveState(data as LiveState, now);
}
export function tickLiveState(state: LiveState, now = Date.now()): LiveState {
  if (!state.rooms.some(r => !r.endedAt && r.endsAt <= now)) return state;
  return { ...state, rooms: state.rooms.map(r => !r.endedAt && r.endsAt <= now ? { ...r, endedAt: r.endsAt, requests: [], invitations: [], audience: [] } : r) };
}
export type LiveAction =
  | { type: "start"; draft: LiveDraft }
  | { type: "cancelQueue" }
  | { type: "topUp"; paymentId: string; coins: number; priceRwf: number }
  | { type: "join" | "leave" | "end" | "request" | "cancelRequest" | "acceptInvite" | "declineInvite" | "leaveSeat" | "react"; roomId: string }
  | { type: "message"; roomId: string; text: string }
  | { type: "accept" | "reject" | "invite" | "remove" | "mute" | "unmute" | "muteMicrophone" | "block"; roomId: string; person: LivePerson }
  | { type: "settings"; roomId: string; chatEnabled: boolean; giftsEnabled: boolean }
  | { type: "updateTopic"; roomId: string; title: string }
  | { type: "setModerator"; roomId: string; person: LivePerson; enabled: boolean }
  | { type: "deleteMessage" | "pinMessage"; roomId: string; messageId: string }
  | { type: "unpinMessage" | "clearMessages"; roomId: string }
  | {
      type: "gift"; roomId: string; giftId: string; transactionId: string;
      /** Real (non-demo) gifts carry their own display info — the real catalog
       * lives server-side, not in the LIVE_GIFTS fixture below. */
      giftName?: string; giftEmoji?: string | null; coins?: number;
    }
  | {
      type: "giftDelivered"; roomId: string; giftId: string; transactionId: string;
      giftName: string; giftEmoji: string | null; coins: number;
    };

export function reduceLive(previous: LiveState, actor: LivePerson, action: LiveAction, now = Date.now()): LiveState {
  const state: LiveState = JSON.parse(JSON.stringify(tickLiveState(previous, now)));
  ensure(actor.id && actor.name, "Sign in to use Live.");
  if (action.type === "cancelQueue") { state.queue = state.queue.filter(q => q.person.id !== actor.id); return state; }
  if (action.type === "topUp") {
    ensure(action.paymentId.trim(), "A payment reference is required.");
    ensure(Number.isSafeInteger(action.coins) && action.coins > 0, "This coin package is unavailable.");
    state.purchases ??= [];
    if (state.purchases.some(p => p.id === action.paymentId)) return state;
    state.wallets[actor.id] = liveBalance(state, actor.id) + action.coins;
    state.purchases.push({ id: action.paymentId, userId: actor.id, coins: action.coins, priceRwf: action.priceRwf, at: now });
    return state;
  }
  if (action.type === "start") {
    ensure(action.draft.title.trim().length > 0 && action.draft.title.trim().length <= 80, "Add a title of up to 80 characters.");
    ensure(!activeRooms(state, now).some(r => r.host.id === actor.id), "You already have an active room.");
    ensure(state.starts.filter(s => s.userId === actor.id && day(s.at) === day(now)).length < LIVE_LIMITS.dailySessions, "You have used today's demo session. Come back tomorrow (UTC).");
    if (state.queue.length && state.queue[0].person.id !== actor.id || activeRooms(state, now).length >= LIVE_LIMITS.rooms) {
      if (!state.queue.some(q => q.person.id === actor.id)) state.queue.push({ person: actor, draft: action.draft, at: now });
      return state;
    }
    state.queue = state.queue.filter(q => q.person.id !== actor.id);
    state.starts.push({ userId: actor.id, at: now });
    state.rooms.unshift({ ...action.draft, title: action.draft.title.trim(), id: `room_${id()}`, host: actor,
      startedAt: now, endsAt: now + LIVE_LIMITS.durationMs, guests: [], requests: [], invitations: [], audience: [],
      mutedIds: [], blockedIds: [], messages: [], reactions: 0 });
    return state;
  }
  const room = state.rooms.find(r => r.id === action.roomId);
  ensure(room, "This room is no longer available.");
  if (!room) return state;
  const host = room.host.id === actor.id;
  if (action.type === "leave") {
    ensure(!host, "End your Live before leaving.");
    room.audience = room.audience.filter(p => p.id !== actor.id);
    room.requests = room.requests.filter(p => p.id !== actor.id);
    room.invitations = room.invitations.filter(p => p.id !== actor.id);
    room.guests = room.guests.filter(p => p.id !== actor.id);
    return state;
  }
  ensure(!room.endedAt && room.endsAt > now, "This Live has ended.");
  ensure(!room.blockedIds.includes(actor.id), "The host has blocked you from this room.");
  const hostActions = ["end", "accept", "reject", "invite", "remove", "muteMicrophone", "block", "settings", "updateTopic", "setModerator"];
  const commentModActions = ["mute", "unmute", "deleteMessage", "pinMessage", "unpinMessage", "clearMessages"];
  if (hostActions.includes(action.type)) ensure(host, "Only the host can do that.");
  if (commentModActions.includes(action.type)) ensure(host || (room.moderatorIds ?? []).includes(actor.id), "Only the host or a comment moderator can do that.");
  if (action.type !== "join" && !host) ensure(room.audience.some(p => p.id === actor.id), "Join the room first.");
  switch (action.type) {
    case "join":
      if (!host && !room.audience.some(p => p.id === actor.id)) {
        room.audience.push(actor);
        room.messages.push({ id: id(), person: actor, text: `${actor.name} joined`, at: now, kind: "system" });
      }
      break;
    case "end": room.endedAt = now; room.requests = []; room.invitations = []; room.audience = []; break;
    case "message":
      ensure(host || room.chatEnabled, "Chat is paused by the host.");
      ensure(!room.mutedIds.includes(actor.id), "The host has muted your chat.");
      ensure(action.text.trim().length > 0 && action.text.trim().length <= 240, "Use between 1 and 240 characters.");
      ensure(!room.messages.some(m => m.person.id === actor.id && m.kind === "chat" && now - m.at < 1000), "Please wait a moment before sending again.");
      room.messages.push({ id: id(), person: actor, text: action.text.trim(), at: now, kind: "chat" }); break;
    case "request":
      ensure(!host && !room.guests.some(p => p.id === actor.id), "You are already on stage.");
      ensure(room.guests.length < LIVE_LIMITS.guests, "All four guest seats are occupied.");
      if (!room.requests.some(p => p.id === actor.id)) room.requests.push(actor); break;
    case "cancelRequest": room.requests = room.requests.filter(p => p.id !== actor.id); break;
    case "invite":
      ensure(action.person.id !== actor.id && room.audience.some(p => p.id === action.person.id), "Invite someone currently in the room.");
      ensure(!room.guests.some(p => p.id === action.person.id) && !room.blockedIds.includes(action.person.id), "This viewer cannot be invited.");
      ensure(room.guests.length < LIVE_LIMITS.guests, "All four guest seats are occupied.");
      if (!room.invitations.some(p => p.id === action.person.id)) room.invitations.push(action.person); break;
    case "accept": case "acceptInvite": {
      const person = action.type === "accept" ? action.person : actor;
      ensure((action.type === "accept" ? room.requests : room.invitations).some(p => p.id === person.id), "This request is no longer available.");
      ensure(room.audience.some(p => p.id === person.id) && !room.blockedIds.includes(person.id), "This viewer has left the room.");
      ensure(room.guests.length < LIVE_LIMITS.guests, "All four guest seats are occupied.");
      if (!room.guests.some(p => p.id === person.id)) {
        room.guests.push(person);
        room.messages.push({ id: id(), person, text: `${person.name} is now co-hosting`, at: now, kind: "system" });
      }
      room.requests = room.requests.filter(p => p.id !== person.id); room.invitations = room.invitations.filter(p => p.id !== person.id); break;
    }
    case "declineInvite": room.invitations = room.invitations.filter(p => p.id !== actor.id); break;
    case "reject": room.requests = room.requests.filter(p => p.id !== action.person.id); break;
    case "remove":
      room.guests = room.guests.filter(p => p.id !== action.person.id);
      room.moderatorIds = (room.moderatorIds ?? []).filter(id => id !== action.person.id);
      break;
    case "leaveSeat":
      room.guests = room.guests.filter(p => p.id !== actor.id);
      room.moderatorIds = (room.moderatorIds ?? []).filter(id => id !== actor.id);
      break;
    case "muteMicrophone":
      ensure(room.guests.some(p => p.id === action.person.id), "Only a guest on stage can be muted.");
      room.microphoneMutes = { ...room.microphoneMutes, [action.person.id]: (room.microphoneMutes?.[action.person.id] ?? 0) + 1 };
      break;
    case "mute": if (!room.mutedIds.includes(action.person.id)) room.mutedIds.push(action.person.id); break;
    case "unmute": room.mutedIds = room.mutedIds.filter(p => p !== action.person.id); break;
    case "block":
      ensure(action.person.id !== actor.id, "You cannot block yourself.");
      if (!room.blockedIds.includes(action.person.id)) room.blockedIds.push(action.person.id);
      room.audience = room.audience.filter(p => p.id !== action.person.id); room.guests = room.guests.filter(p => p.id !== action.person.id);
      room.requests = room.requests.filter(p => p.id !== action.person.id); room.invitations = room.invitations.filter(p => p.id !== action.person.id);
      room.moderatorIds = (room.moderatorIds ?? []).filter(id => id !== action.person.id); break;
    case "settings": room.chatEnabled = action.chatEnabled; room.giftsEnabled = action.giftsEnabled; break;
    case "updateTopic":
      ensure(action.title.trim().length <= 80, "Keep the topic to 80 characters or fewer.");
      room.title = action.title.trim();
      break;
    case "setModerator": {
      ensure(room.guests.some(p => p.id === action.person.id), "Only a guest on stage can be made a comment moderator.");
      room.moderatorIds = action.enabled
        ? [...new Set([...(room.moderatorIds ?? []), action.person.id])]
        : (room.moderatorIds ?? []).filter(id => id !== action.person.id);
      break;
    }
    case "deleteMessage":
      room.messages = room.messages.filter(m => m.id !== action.messageId);
      if (room.pinnedMessageId === action.messageId) room.pinnedMessageId = undefined;
      break;
    case "pinMessage":
      ensure(room.messages.some(m => m.id === action.messageId), "This message is no longer available.");
      room.pinnedMessageId = action.messageId;
      break;
    case "unpinMessage": room.pinnedMessageId = undefined; break;
    case "clearMessages": room.messages = []; room.pinnedMessageId = undefined; break;
    case "react": room.reactions++; break;
    case "gift": {
      ensure(action.transactionId.trim(), "A transaction ID is required.");
      if (state.transactions.some(t => t.id === action.transactionId)) return state;
      ensure(!host && !room.guests.some(p => p.id === actor.id), "Hosts and guests cannot gift their own room.");
      ensure(room.giftsEnabled, "Gifts are paused by the host.");
      const gift = LIVE_GIFTS.find(g => g.id === action.giftId);
      ensure(gift, "This gift is unavailable."); if (!gift) return state;
      const spent = state.transactions.filter(t => t.senderId === actor.id && day(t.at) === day(now)).reduce((n, t) => n + t.coins, 0);
      ensure(spent + gift.coins <= LIVE_LIMITS.dailyGiftCoins, "You have reached the daily gifting limit.");
      const balance = liveBalance(state, actor.id);
      ensure(balance >= gift.coins, "Not enough coins. Recharge to send this gift.");
      state.wallets[actor.id] = balance - gift.coins;
      state.transactions.push({ id: action.transactionId, roomId: room.id, senderId: actor.id, hostId: room.host.id, guestIds: room.guests.map(p => p.id), giftId: gift.id, coins: gift.coins, at: now });
      room.messages.push({ id: action.transactionId, person: actor, text: `${gift.emoji} sent ${gift.name} · ${gift.coins} coins`, at: now, kind: "gift" }); break;
    }
    case "giftDelivered": {
      // The real coin debit/credit already happened against the real backend
      // wallet before this was dispatched — this only records it locally so
      // the room can show/animate it. No wallet math here.
      if (state.transactions.some(t => t.id === action.transactionId)) return state;
      state.transactions.push({ id: action.transactionId, roomId: room.id, senderId: actor.id, hostId: room.host.id, guestIds: room.guests.map(p => p.id), giftId: action.giftId, coins: action.coins, at: now });
      room.messages.push({ id: action.transactionId, person: actor, text: `${action.giftEmoji ?? "🎁"} sent ${action.giftName} · ${action.coins} coins`, at: now, kind: "gift" }); break;
    }
  }
  room.messages = room.messages.slice(-150);
  return state;
}
