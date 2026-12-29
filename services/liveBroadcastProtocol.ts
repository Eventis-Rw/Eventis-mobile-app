import type {
  LiveListing,
  LiveReservation,
  LiveWatchSession,
} from "./liveDirectoryService";
import {
  createLiveState,
  LIVE_GIFTS,
  readLiveState,
  type LiveAction,
  type LivePerson,
  type LiveRoom,
  type LiveState,
} from "./liveState";

export const LIVE_DATA_TOPIC = "eventis.live.v1";
export const liveProject = {
  tokenServerId: process.env.EXPO_PUBLIC_LIVEKIT_TOKEN_SERVER_ID?.trim() ?? "",
  serverUrl: process.env.EXPO_PUBLIC_LIVEKIT_URL?.trim() ?? "",
};
export type BroadcastSession = {
  code: string;
  identity: string;
  hostId: string;
  title: string;
  mode: "video" | "voice";
  hosting: boolean;
  facingMode?: "user" | "environment";
  listing?: LiveListing;
  controlToken?: string;
  profile?: LivePerson;
  sample?: { id: string; host: LivePerson };
};
export function createBroadcastSession(
  title: string,
  mode: "video" | "voice",
  nonce: string,
): BroadcastSession {
  if (!title.trim() || title.trim().length > 80)
    throw new Error("Add a title of up to 80 characters.");
  if (!/^[a-z0-9]{12,40}$/.test(nonce))
    throw new Error("Could not create a room code.");
  const code = `ev1-${mode === "video" ? "v" : "a"}-${nonce}`;
  return {
    code,
    identity: `host-${nonce}`,
    hostId: `host-${nonce}`,
    title: title.trim(),
    mode,
    hosting: true,
  };
}
export function joinBroadcastSession(
  code: string,
  nonce: string,
): BroadcastSession {
  const clean = code.trim().toLowerCase();
  const match = /^ev1-([va])-([a-z0-9]{12,40})$/.exec(clean);
  if (!match)
    throw new Error("Enter the full Eventis room code shared by the host.");
  return {
    code: clean,
    identity: `viewer-${nonce}`,
    hostId: `host-${match[2]}`,
    title: "Joining Live…",
    mode: match[1] === "v" ? "video" : "voice",
    hosting: false,
  };
}
export function reservationSession(
  reservation: LiveReservation,
  profile: LivePerson,
  facingMode: "user" | "environment",
): BroadcastSession {
  return {
    code: reservation.roomName,
    identity: reservation.hostIdentity,
    hostId: reservation.hostIdentity,
    title: reservation.listing.title,
    mode: reservation.listing.mode,
    hosting: true,
    listing: reservation.listing,
    controlToken: reservation.controlToken,
    profile,
    facingMode,
  };
}
export function watchSession(
  watch: LiveWatchSession,
  profile: LivePerson,
  nonce: string,
): BroadcastSession {
  return {
    code: watch.roomName,
    identity: `viewer-${profile.id}`,
    hostId: watch.hostIdentity,
    title: watch.listing.title,
    mode: watch.listing.mode,
    hosting: false,
    listing: watch.listing,
    profile,
  };
}
export function sampleBroadcastSession(
  id: string,
  profile: LivePerson,
  nonce: string,
): BroadcastSession {
  const room = createLiveState().rooms.find((r) => r.id === id);
  if (!room) throw new Error("This Live is unavailable.");
  return {
    code: `eventis-sample-v1-${id}`,
    identity: `viewer-${nonce}`,
    hostId: room.host.id,
    title: room.title,
    mode: room.mode,
    hosting: false,
    profile,
    sample: { id, host: room.host },
  };
}
export function liveCoordinator(
  people: { identity: string; joinedAt?: Date }[],
): string | undefined {
  return [...people]
    .filter((p) => p.identity)
    .sort(
      (a, b) =>
        (a.joinedAt?.getTime() ?? Infinity) -
          (b.joinedAt?.getTime() ?? Infinity) ||
        a.identity.localeCompare(b.identity),
    )[0]?.identity;
}
export function roomState(room: LiveRoom): LiveState {
  return {
    version: 1,
    rooms: [room],
    wallets: {},
    transactions: [],
    starts: [],
    queue: [],
  };
}
export function initialBroadcastRoom(
  session: BroadcastSession,
  person: LivePerson,
  now = Date.now(),
): LiveRoom {
  return {
    id: session.code,
    title: session.title,
    mode: session.mode,
    host: {
      ...(session.sample?.host ?? session.listing?.host ?? person),
      id: session.hostId,
    },
    ...(session.listing?.event
      ? {
          eventId: session.listing.event.id,
          cover: session.listing.event.image,
        }
      : {}),
    startedAt: session.listing?.startedAt ?? now,
    endsAt: session.listing?.endsAt ?? now + 30 * 60_000,
    guests: [],
    requests: [],
    invitations: [],
    audience: [],
    mutedIds: [],
    blockedIds: [],
    messages: [],
    chatEnabled: session.listing?.chatEnabled ?? true,
    giftsEnabled: true,
    reactions: 0,
  };
}
// SDK sender identity, never identity supplied in JSON, determines the actor.
export function parseGuestAction(
  value: unknown,
  roomId: string,
  sample = false,
): LiveAction | null {
  if (!value || typeof value !== "object") return null;
  const a = value as Record<string, unknown>;
  if (a.roomId !== roomId) return null;
  if (
    sample &&
    a.type === "gift" &&
    LIVE_GIFTS.some((g) => g.id === a.giftId) &&
    typeof a.transactionId === "string" &&
    a.transactionId.length > 0 &&
    a.transactionId.length <= 160
  )
    return {
      type: "gift",
      roomId,
      giftId: String(a.giftId),
      transactionId: a.transactionId,
    };
  // Real (non-demo) gifts are charged via a direct REST call before this ever
  // reaches the room channel — this only carries the "it was sent" notice so
  // the room can display/animate it, so it's allowed for every room, sample
  // or not (unlike the wallet-simulated "gift" type above).
  if (
    a.type === "giftDelivered" &&
    typeof a.giftId === "string" &&
    a.giftId.length > 0 &&
    a.giftId.length <= 80 &&
    typeof a.transactionId === "string" &&
    a.transactionId.length > 0 &&
    a.transactionId.length <= 160 &&
    typeof a.giftName === "string" &&
    a.giftName.length > 0 &&
    a.giftName.length <= 80 &&
    (a.giftEmoji === null || (typeof a.giftEmoji === "string" && a.giftEmoji.length <= 16)) &&
    typeof a.coins === "number" &&
    Number.isSafeInteger(a.coins) &&
    a.coins > 0
  )
    return {
      type: "giftDelivered",
      roomId,
      giftId: a.giftId,
      transactionId: a.transactionId,
      giftName: a.giftName,
      giftEmoji: a.giftEmoji ?? null,
      coins: a.coins,
    };
  if (a.type === "message")
    return typeof a.text === "string" && a.text.length <= 240
      ? { type: "message", roomId, text: a.text }
      : null;
  // Comment-moderation actions a co-host with moderator rights may take. These
  // still go through the host's device for authoritative processing — the
  // reducer checks the real sender identity against room.moderatorIds, so a
  // non-moderator relaying one of these is rejected there, not trusted here.
  if (a.type === "mute" || a.type === "unmute") {
    const p = a.person as Record<string, unknown> | undefined;
    return p && typeof p.id === "string" && typeof p.name === "string"
      ? {
          type: a.type,
          roomId,
          person: {
            id: p.id,
            name: p.name,
            ...(typeof p.avatar === "string" ? { avatar: p.avatar } : {}),
          },
        }
      : null;
  }
  if (
    (a.type === "deleteMessage" || a.type === "pinMessage") &&
    typeof a.messageId === "string" &&
    a.messageId.length > 0 &&
    a.messageId.length <= 100
  )
    return { type: a.type, roomId, messageId: a.messageId };
  if (
    [
      "request",
      "cancelRequest",
      "acceptInvite",
      "declineInvite",
      "leaveSeat",
      "react",
      "leave",
      "unpinMessage",
      "clearMessages",
    ].includes(String(a.type))
  )
    return { type: a.type, roomId } as LiveAction;
  return null;
}
export function serializeBroadcastRoom(room: LiveRoom): LiveRoom {
  const compact = (p: LivePerson): LivePerson => ({
    id: p.id,
    name: p.name.slice(0, 64),
    ...(p.avatar && /^https?:\/\//.test(p.avatar) && p.avatar.length <= 300
      ? { avatar: p.avatar }
      : {}),
  });
  const recentMessages = room.messages.slice(-15);
  const pinnedMessage = room.pinnedMessageId
    ? room.messages.find((m) => m.id === room.pinnedMessageId)
    : undefined;
  const boundedMessages =
    pinnedMessage && !recentMessages.some((m) => m.id === pinnedMessage.id)
      ? [pinnedMessage, ...room.messages.slice(-14)]
      : recentMessages;
  return {
    ...room,
    host: compact(room.host),
    audience: [],
    guests: room.guests.map(compact),
    microphoneMutes: Object.fromEntries(
      room.guests
        .filter((p) => room.microphoneMutes?.[p.id])
        .map((p) => [p.id, room.microphoneMutes![p.id]]),
    ),
    requests: room.requests.slice(0, 20).map(compact),
    invitations: room.invitations.slice(0, 20).map(compact),
    messages: boundedMessages.map((m) => ({ ...m, person: compact(m.person) })),
  };
}
export function parseHostSnapshot(
  value: unknown,
  senderId: string,
  session: BroadcastSession,
  coordinatorId?: string,
): LiveRoom | null {
  if (senderId !== (session.sample ? coordinatorId : session.hostId))
    return null;
  try {
    const rawRoom = value as LiveRoom;
    // Prevent minor clock skew between host and viewer phones from prematurely
    // marking an active room as ended inside tickLiveState().
    const normalized: LiveRoom =
      rawRoom && typeof rawRoom === "object" && !rawRoom.endedAt
        ? {
            ...rawRoom,
            endsAt: Math.max(
              Number.isFinite(rawRoom.endsAt) ? rawRoom.endsAt : 0,
              Date.now() + 10 * 60_000,
            ),
          }
        : rawRoom;
    const parsed = readLiveState(JSON.stringify(roomState(normalized)))
      .rooms[0];
    if (
      parsed.id !== session.code ||
      parsed.host.id !== session.hostId
    )
      return null;
    return parsed;
  } catch {
    return null;
  }
}
