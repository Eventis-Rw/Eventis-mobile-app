import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Crypto from "expo-crypto";
import { setAudioModeAsync } from "expo-audio";
import * as Notifications from "expo-notifications";
import {
  Room,
  RoomEvent,
  Track,
  type LocalVideoTrack,
  type Participant,
} from "livekit-client";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, NativeModules, Platform } from "react-native";
import { io, type Socket } from "socket.io-client";

import { CallOverlay } from "@/components/CallOverlay";
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import {
  useCallTones,
  type CallToneMode,
  type IncomingCallRingMeta,
} from "@/hooks/useCallTones";
import {
  addCallKitListener,
  endNativeCall,
  isNativeCallRingAvailable,
  reportCallConnected,
  startOngoingCallService,
  stopOngoingCallService,
} from "@/modules/native-call-ring";
import { liveDirectoryApi } from "@/services/liveDirectoryService";
import {
  attachRoomAudio,
  mediaUnavailableReason,
  prepareLiveMedia,
  stopLiveMedia,
} from "@/services/liveMedia";
import {
  configureNotificationEngine,
  dismissIncomingCallNotification,
  NOTIFICATION_ACTIONS,
  presentIncomingCallNotification,
} from "@/services/notificationEngine";
import { API_BASE, api, getToken } from "@/utils/apiClient";
import {
  findRecentGroupCallInvite,
  formatGroupCallEnded,
  formatGroupCallInvite,
  makeGroupCallRoomName,
  parseGroupCallEnded,
  parseGroupCallInvite,
} from "@/utils/groupCallInvite";

type CallStatus =
  | "RINGING"
  | "ACCEPTED"
  | "REJECTED"
  | "MISSED"
  | "ENDED"
  | "CANCELLED";
export type CallService = "EVENTIS" | "FINDLOVE";
export type CameraFacingMode = "user" | "environment";

export type ChatCall = {
  id: string;
  conversationId: string;
  callerId: string;
  type: "VOICE" | "VIDEO";
  status: CallStatus;
  startedAt: string;
  service?: CallService;
};

export type ActiveCall = ChatCall & {
  direction: "incoming" | "outgoing";
  peerName: string;
  peerAvatar?: string;
  /** True when this is a multi-party / group call backed by a LiveKit room. */
  isGroup?: boolean;
  /** LiveKit room name for multi-party / group calls. */
  roomName?: string;
  /** True once the callee's device actually received the call and acknowledged ringing. */
  peerRinging?: boolean;
  /** True only when previewing Call UI inside Expo Go (no native WebRTC module). */
  isPreview?: boolean;
  connectedAt?: number;
  error?: string;
  connectionState?: "connecting" | "connected" | "failed";
};

/** Maximum number of people allowed in an Eventis group call (matches WhatsApp's 32-person cap). */
export const MAX_GROUP_CALL_PARTICIPANTS = 32;

export type GroupCallParticipant = {
  id: string;
  name: string;
  avatarUrl?: string;
  isLocal: boolean;
  isSpeaking: boolean;
  isMuted: boolean;
  hasVideo: boolean;
  /** True when this participant is sharing their screen in a LiveKit room. */
  hasScreenShare?: boolean;
  /** True while an added invitee's phone is ringing before they join the LiveKit room. */
  isRinging?: boolean;
  participant?: Participant;
};

export type StartCallOptions = {
  avatarUrl?: string;
  service?: CallService;
  roomName?: string;
};

export type AddCallContact = {
  id: string;
  name: string;
  avatarUrl?: string;
};

export type CallContextValue = {
  call: ActiveCall | null;
  localStream: any;
  remoteStream: any;
  muted: boolean;
  cameraEnabled: boolean;
  speakerEnabled: boolean;
  facingMode: CameraFacingMode;
  isScreenSharing: boolean;
  screenShareStream: any;
  remoteScreenSharing: boolean;
  canShareScreen: boolean;
  groupRoom: Room | null;
  groupParticipants: GroupCallParticipant[];
  groupRevision: number;
  endedRoomNames: ReadonlySet<string>;
  invitedNames: string[];
  invitedContacts: AddCallContact[];
  startCall: (
    conversationId: string,
    type: "VOICE" | "VIDEO",
    peerName: string,
    options?: StartCallOptions,
  ) => Promise<void>;
  startGroupCall: (
    conversationId: string,
    type: "VOICE" | "VIDEO",
    groupName: string,
    options?: StartCallOptions,
  ) => Promise<void>;
  joinGroupCall: (
    roomName: string,
    type: "VOICE" | "VIDEO",
    title: string,
    conversationId?: string,
    options?: StartCallOptions,
  ) => Promise<void>;
  addParticipantToCall: (contact: AddCallContact) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  flipCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  setPreviewStage?: (stage: "calling" | "ringing" | "incoming" | "connected" | "group") => void;
};

const IS_EXPO_GO =
  __DEV__ &&
  (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    Constants.appOwnership === "expo" ||
    Boolean(mediaUnavailableReason()));

const CallContext = createContext<CallContextValue | null>(null);
const DEFAULT_ICE = [{ urls: "stun:stun.l.google.com:19302" }];
const PENDING_CALLS_STORAGE_KEY = "@eventis:pending_call_ids:v1";
const OUTGOING_RING_TIMEOUT_MS = 45_000;
const GROUP_SOLO_AUTO_END_MS = 1_200;
const CLEANUP_DISCONNECT_TIMEOUT_MS = 1_500;
const ICE_CACHE_TTL_MS = 5 * 60 * 1000;
const CALL_STATUS_SYNC_INTERVAL_MS = 3_000;
const ICE_DISCONNECT_GRACE_MS = 4_500;

let cachedIceServers: { servers: any[]; fetchedAt: number } | null = null;

async function fetchIceServers(): Promise<any[]> {
  if (
    cachedIceServers &&
    Date.now() - cachedIceServers.fetchedAt < ICE_CACHE_TTL_MS
  ) {
    return cachedIceServers.servers;
  }
  const relay = await api
    .get<{ iceServers?: any[] }>("/api/v1/chat/calls/ice-servers")
    .catch(() => ({ iceServers: DEFAULT_ICE }));
  const servers = relay.iceServers?.length ? relay.iceServers : DEFAULT_ICE;
  cachedIceServers = { servers, fetchedAt: Date.now() };
  return servers;
}
const isSupportedCallService = (service?: string) =>
  !service || service === "EVENTIS" || service === "FINDLOVE";

function isPendingLimitError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  return /pending[\s_-]*limit|too many (pending|active) calls|call limit reached/i.test(
    msg,
  );
}

async function readPendingCallIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_CALLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

async function trackPendingCallId(callId: string): Promise<void> {
  if (!callId || callId.startsWith("group-") || callId.startsWith("preview-")) return;
  try {
    const existing = await readPendingCallIds();
    if (existing.includes(callId)) return;
    await AsyncStorage.setItem(
      PENDING_CALLS_STORAGE_KEY,
      JSON.stringify([...existing.slice(-9), callId]),
    );
  } catch {
    // Best-effort tracking only.
  }
}

async function untrackPendingCallId(callId: string): Promise<void> {
  if (!callId) return;
  try {
    const existing = await readPendingCallIds();
    const next = existing.filter((id) => id !== callId);
    if (next.length === existing.length) return;
    if (next.length === 0) {
      await AsyncStorage.removeItem(PENDING_CALLS_STORAGE_KEY);
    } else {
      await AsyncStorage.setItem(PENDING_CALLS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Best-effort tracking only.
  }
}

async function cleanupStalePendingCalls(excludeCallId?: string): Promise<number> {
  const idsToClose = new Set<string>();
  const stored = await readPendingCallIds();
  for (const id of stored) {
    if (id && id !== excludeCallId) idsToClose.add(id);
  }

  // Also query the server if an active/pending calls listing endpoint exists.
  try {
    const res = await api.get<any>("/api/v1/chat/calls");
    const rows: any[] = Array.isArray(res)
      ? res
      : Array.isArray(res?.calls)
        ? res.calls
        : Array.isArray(res?.items)
          ? res.items
          : Array.isArray(res?.data)
            ? res.data
            : [];
    for (const row of rows) {
      const id = typeof row?.id === "string" ? row.id : "";
      const status = typeof row?.status === "string" ? row.status.toUpperCase() : "";
      if (id && id !== excludeCallId && (status === "RINGING" || status === "ACCEPTED")) {
        idsToClose.add(id);
      }
    }
  } catch {
    // Listing endpoint may not exist on all backend versions; rely on stored IDs.
  }

  let closed = 0;
  for (const id of idsToClose) {
    let settled = false;
    for (const status of ["CANCELLED", "ENDED"] as const) {
      try {
        await api.patch(`/api/v1/chat/calls/${id}`, { status });
        settled = true;
        closed += 1;
        break;
      } catch {
        // Try next terminal status or ignore if already closed.
      }
    }
    if (settled || stored.includes(id)) {
      await untrackPendingCallId(id);
    }
  }
  return closed;
}

async function applyAudioRoute(useSpeaker: boolean) {
  if (Platform.OS === "web") return;
  try {
    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
      shouldRouteThroughEarpiece: !useSpeaker,
    });
  } catch {
    // Ignore audio mode error if native audio session manages routing.
  }
  try {
    const sdk = require("@livekit/react-native") as any;
    if (sdk?.AudioSession?.selectAudioOutput) {
      await sdk.AudioSession.selectAudioOutput(
        useSpeaker ? "speaker" : "earpiece",
      );
    }
  } catch {
    // LiveKit AudioSession may not expose selectAudioOutput on all platforms.
  }
}

function buildGroupParticipants(
  room: Room | null,
  resolveName: (id: string, fallback: string) => string,
  resolveAvatar: (id: string, isLocal: boolean) => string | undefined,
): GroupCallParticipant[] {
  if (!room) return [];
  const list: Participant[] = [
    room.localParticipant,
    ...room.remoteParticipants.values(),
  ];
  return list.map((p) => {
    const cam = p.getTrackPublication(Track.Source.Camera);
    const screen = p.getTrackPublication(Track.Source.ScreenShare);
    const hasVideo = Boolean(cam?.track && !cam.isMuted);
    const hasScreenShare = Boolean(screen?.track && !screen.isMuted);
    const isMuted = !p.isMicrophoneEnabled;
    const id = p.identity || (p.isLocal ? "me" : "guest");
    return {
      id,
      name: p.isLocal
        ? "You"
        : resolveName(p.identity, p.name || "Participant"),
      avatarUrl: resolveAvatar(p.identity, p.isLocal),
      isLocal: p.isLocal,
      isSpeaking: !isMuted && p.isSpeaking,
      isMuted,
      hasVideo,
      hasScreenShare,
      participant: p,
    };
  });
}

async function ensureInternetReachable() {
  if (Platform.OS === "web" || NativeModules.RNCNetInfo) {
    const { default: NetInfo } = await import(
      "@react-native-community/netinfo"
    );
    const net = await NetInfo.fetch();
    // Only reject when explicitly offline; Android's isInternetReachable probe can lag on wake.
    if (net.isConnected === false) {
      throw new Error(
        "No internet connection. Check your network and try again.",
      );
    }
  }
}

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const chat = useChat();
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [localStream, setLocalStream] = useState<any>(null);
  const [remoteStream, setRemoteStream] = useState<any>(null);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(false);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>("user");
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenShareStream, setScreenShareStream] = useState<any>(null);
  const [remoteScreenSharing, setRemoteScreenSharing] = useState(false);
  const [groupRoom, setGroupRoom] = useState<Room | null>(null);
  const [groupParticipants, setGroupParticipants] = useState<
    GroupCallParticipant[]
  >([]);
  const [groupRevision, setGroupRevision] = useState(0);
  const [endedRoomNames, setEndedRoomNames] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [invitedNames, setInvitedNames] = useState<string[]>([]);
  const [invitedContacts, setInvitedContacts] = useState<AddCallContact[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const callRef = useRef<ActiveCall | null>(null);
  const peerRef = useRef<any>(null);
  const localRef = useRef<any>(null);
  const remoteRef = useRef<any>(null);
  const groupRoomRef = useRef<Room | null>(null);
  const detachWebAudioRef = useRef<(() => void) | null>(null);
  const facingRef = useRef<CameraFacingMode>("user");
  const flippingRef = useRef(false);
  const isScreenSharingRef = useRef(false);
  const screenShareBusyRef = useRef(false);
  const videoUpgradeBusyRef = useRef(false);
  const screenStreamRef = useRef<any>(null);
  const savedCameraTrackRef = useRef<any>(null);
  const savedVideoSenderRef = useRef<any>(null);
  const previewTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pendingSignals = useRef<Record<string, any>[]>([]);
  const localCandidatesRef = useRef<any[]>([]);
  const disconnectGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const requestOfferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const mutedRef = useRef(muted);
  const cameraEnabledRef = useRef(cameraEnabled);
  const speakerEnabledRef = useRef(speakerEnabled);
  const chatRef = useRef(chat);
  mutedRef.current = muted;
  cameraEnabledRef.current = cameraEnabled;
  speakerEnabledRef.current = speakerEnabled;
  chatRef.current = chat;
  const callKitCallIdRef = useRef<string | null>(null);
  const callKitUuidRef = useRef<string | null>(null);
  const callKitAnsweredByNativeRef = useRef(false);
  const activeIncomingNotifCallIdRef = useRef<string | null>(null);
  const callSessionSeqRef = useRef(0);
  const endingCallIdRef = useRef<string | null>(null);
  const hadRemoteParticipantRef = useRef(false);
  const soloEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inviteExpiryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const invitedContactsRef = useRef<AddCallContact[]>([]);
  invitedContactsRef.current = invitedContacts;
  const endedRoomsRef = useRef<Set<string>>(new Set());
  const endedRoomsBroadcastRef = useRef<Set<string>>(new Set());
  /** Tracks every conversationId (group chat + any 1-on-1 DM where someone was added) linked to a LiveKit roomName. */
  const callRoomConversationsRef = useRef<Map<string, Set<string>>>(new Map());
  const groupMemberCacheRef = useRef<
    Map<string, { name: string; avatarUrl?: string }>
  >(new Map());

  const registerCallConversation = useCallback(
    (roomName?: string | null, conversationId?: string | null) => {
      if (!roomName || !conversationId) return;
      let set = callRoomConversationsRef.current.get(roomName);
      if (!set) {
        set = new Set<string>();
        callRoomConversationsRef.current.set(roomName, set);
      }
      set.add(conversationId);
    },
    [],
  );

  const markRoomEndedLocally = useCallback((roomName?: string | null) => {
    if (!roomName) return;
    if (endedRoomsRef.current.has(roomName)) return;
    endedRoomsRef.current.add(roomName);
    setEndedRoomNames((prev) => {
      if (prev.has(roomName)) return prev;
      const next = new Set(prev);
      next.add(roomName);
      return next;
    });
  }, []);

  const broadcastGroupCallEnded = useCallback(
    (
      roomName: string | undefined,
      type: "VOICE" | "VIDEO",
      primaryConversationId?: string,
      durationSec?: number,
    ) => {
      if (!roomName) return;
      markRoomEndedLocally(roomName);
      const targets = new Set<string>();
      if (primaryConversationId) targets.add(primaryConversationId);
      const tracked = callRoomConversationsRef.current.get(roomName);
      if (tracked) {
        for (const cid of tracked) targets.add(cid);
      }
      if (targets.size === 0) return;
      const body = formatGroupCallEnded(type, roomName, durationSec);
      for (const convId of targets) {
        const dedupeKey = `${roomName}:${convId}`;
        if (endedRoomsBroadcastRef.current.has(dedupeKey)) continue;
        endedRoomsBroadcastRef.current.add(dedupeKey);
        void chatRef.current.sendMessage(convId, body).catch(() => {});
      }
    },
    [markRoomEndedLocally],
  );

  const clearPreviewTimers = useCallback(() => {
    for (const timer of previewTimersRef.current.splice(0)) clearTimeout(timer);
  }, []);

  const clearSoloEndTimer = useCallback(() => {
    if (soloEndTimerRef.current) {
      clearTimeout(soloEndTimerRef.current);
      soloEndTimerRef.current = null;
    }
  }, []);

  const clearInviteExpiryTimers = useCallback(() => {
    for (const timer of inviteExpiryTimersRef.current.values()) {
      clearTimeout(timer);
    }
    inviteExpiryTimersRef.current.clear();
  }, []);

  const updateCall = useCallback((next: ActiveCall | null) => {
    callRef.current = next;
    setCall(next);
  }, []);

  const resolvePeerName = useCallback(
    (identity: string, fallback: string) => {
      if (identity && identity === user?.id) return "You";
      if (identity) {
        const contact = chatRef.current.getContact(identity);
        if (contact?.name) return contact.name;
        const cached = groupMemberCacheRef.current.get(identity);
        if (cached?.name) return cached.name;
      }
      return fallback;
    },
    [user?.id],
  );

  const resolvePeerAvatar = useCallback(
    (identity: string, isLocal: boolean) => {
      if (isLocal) return user?.avatarUrl || undefined;
      if (!identity) return undefined;
      return (
        chatRef.current.getContact(identity)?.avatarUrl ??
        groupMemberCacheRef.current.get(identity)?.avatarUrl
      );
    },
    [user?.avatarUrl],
  );

  const warmGroupMemberCache = useCallback((conversationId?: string) => {
    if (!conversationId) return;
    const conv = chatRef.current.getConversation(conversationId);
    if (!conv?.isGroup) return;
    void chatRef.current
      .refreshGroup(conversationId)
      .then((res) => {
        if (!Array.isArray(res?.members)) return;
        for (const m of res.members) {
          if (m.userId && m.name && m.name !== "You") {
            groupMemberCacheRef.current.set(m.userId, {
              name: m.name,
              avatarUrl: m.avatarUrl,
            });
          }
        }
        if (groupRoomRef.current) {
          setGroupParticipants(
            buildGroupParticipants(
              groupRoomRef.current,
              resolvePeerName,
              resolvePeerAvatar,
            ),
          );
          setGroupRevision((r) => r + 1);
        }
      })
      .catch(() => {});
  }, [resolvePeerAvatar, resolvePeerName]);

  const syncGroupRoom = useCallback(
    (room: Room | null) => {
      setGroupParticipants(
        buildGroupParticipants(room, resolvePeerName, resolvePeerAvatar),
      );
      setGroupRevision((r) => r + 1);
    },
    [resolvePeerAvatar, resolvePeerName],
  );

  // Compute live tone mode for incoming ringtone vs outgoing calling/ringing ringback.
  const toneMode: CallToneMode = useMemo(() => {
    if (!call || call.status !== "RINGING") return "none";
    if (call.direction === "incoming") return "incoming";
    return call.peerRinging ? "ringing" : "calling";
  }, [call]);

  // Keep a stable RFC-4122 UUID per incoming call so Apple CallKit reports it once and cleanly tracks accept/end.
  const incomingRingMeta = useMemo<IncomingCallRingMeta | null>(() => {
    if (!call || call.direction !== "incoming" || call.status !== "RINGING") {
      return null;
    }
    if (callKitCallIdRef.current !== call.id || !callKitUuidRef.current) {
      callKitCallIdRef.current = call.id;
      callKitUuidRef.current = Crypto.randomUUID();
      callKitAnsweredByNativeRef.current = false;
    }
    return {
      uuid: callKitUuidRef.current,
      callerName: call.peerName,
      isVideo: call.type === "VIDEO",
      isPreview: call.isPreview,
    };
  }, [call]);

  useCallTones(toneMode, speakerEnabled, incomingRingMeta);

  // Ensure notification engine, Android MAX-priority incoming_calls channel, and Answer/Decline actions are registered.
  useEffect(() => {
    if (Platform.OS === "web") return;
    void configureNotificationEngine().catch(() => {});
  }, []);

  // Android 11+: keep a microphone Foreground Service alive while a real call is active
  // so backgrounding Eventis or locking the screen never mutes the mic, and stop it
  // immediately when the call finishes so Android's green mic dot clears right away.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const isLiveMediaCall =
      Boolean(call) &&
      !call!.isPreview &&
      (call!.status === "ACCEPTED" ||
        (call!.status === "RINGING" && call!.direction === "outgoing"));

    if (isLiveMediaCall && call) {
      void startOngoingCallService(call.peerName, call.type === "VIDEO");
    } else {
      void stopOngoingCallService();
    }
  }, [call?.id, call?.status, call?.direction, call?.peerName, call?.type, call?.isPreview]);

  const sendSignal = useCallback(
    async (callId: string, signal: Record<string, unknown>) => {
      const socket = socketRef.current;
      if (!socket)
        throw new Error(
          "Call connection is starting. Please try again in a moment.",
        );
      if (!socket.connected) {
        try {
          socket.connect();
        } catch {}
        await new Promise<void>((resolve, reject) => {
          const onConnect = () => {
            clearTimeout(timeout);
            socket.off("connect_error", onError);
            resolve();
          };
          const onError = () => {
            clearTimeout(timeout);
            socket.off("connect", onConnect);
            reject(
              new Error(
                "Could not connect to Eventis calling. Check your internet and try again.",
              ),
            );
          };
          const timeout = setTimeout(() => {
            socket.off("connect", onConnect);
            socket.off("connect_error", onError);
            reject(
              new Error(
                "Could not connect to Eventis calling. Check your internet and try again.",
              ),
            );
          }, 8000);
          socket.once("connect", onConnect);
          socket.once("connect_error", onError);
        });
      }
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("The call took too long to connect. Try again.")),
          8000,
        );
        socket.emit("chat:call:signal", { callId, signal }, (result: any) => {
          clearTimeout(timeout);
          if (result?.ok) resolve();
          else reject(new Error("Could not connect the call. Try again."));
        });
      });
    },
    [],
  );

  const cleanupPeerOnly = useCallback(() => {
    if (disconnectGraceTimerRef.current) {
      clearTimeout(disconnectGraceTimerRef.current);
      disconnectGraceTimerRef.current = null;
    }
    if (requestOfferTimerRef.current) {
      clearTimeout(requestOfferTimerRef.current);
      requestOfferTimerRef.current = null;
    }
    localCandidatesRef.current = [];
    for (const track of screenStreamRef.current?.getTracks?.() ?? []) {
      try {
        track.stop();
      } catch {}
    }
    screenStreamRef.current = null;
    savedCameraTrackRef.current = null;
    savedVideoSenderRef.current = null;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setScreenShareStream(null);
    setRemoteScreenSharing(false);
    peerRef.current?.close?.();
    peerRef.current = null;
    for (const track of localRef.current?.getTracks?.() ?? []) {
      try {
        track.stop();
      } catch {}
    }
    localRef.current = null;
    remoteRef.current = null;
    pendingSignals.current = [];
    setLocalStream(null);
    setRemoteStream(null);
  }, []);

  const cleanupGroupRoom = useCallback(async () => {
    clearSoloEndTimer();
    clearInviteExpiryTimers();
    hadRemoteParticipantRef.current = false;
    detachWebAudioRef.current?.();
    detachWebAudioRef.current = null;
    const room = groupRoomRef.current;
    groupRoomRef.current = null;
    setGroupRoom(null);
    setGroupParticipants([]);
    setGroupRevision(0);
    if (room) {
      // Stop local hardware tracks synchronously so mic/camera lights turn off instantly.
      try {
        for (const pub of room.localParticipant.trackPublications.values()) {
          try {
            pub.track?.stop();
          } catch {}
        }
      } catch {}
      // Disconnect directly (sends Leave frame immediately) with a short timeout cap so hangup never stalls.
      try {
        await Promise.race([
          room.disconnect(true).catch(() => {}),
          new Promise<void>((resolve) =>
            setTimeout(resolve, CLEANUP_DISCONNECT_TIMEOUT_MS),
          ),
        ]);
      } catch {}
    }
  }, [clearInviteExpiryTimers, clearSoloEndTimer]);

  const cleanup = useCallback(async () => {
    clearPreviewTimers();
    clearSoloEndTimer();
    clearInviteExpiryTimers();
    const notifCallId = activeIncomingNotifCallIdRef.current ?? callRef.current?.id;
    activeIncomingNotifCallIdRef.current = null;
    if (notifCallId) {
      void dismissIncomingCallNotification(notifCallId);
    }
    const nativeUuid = callKitUuidRef.current;
    callKitCallIdRef.current = null;
    callKitUuidRef.current = null;
    callKitAnsweredByNativeRef.current = false;
    if (nativeUuid || Platform.OS === "android") {
      void endNativeCall(nativeUuid);
    }
    if (Platform.OS === "android") {
      void stopOngoingCallService();
    }
    cleanupPeerOnly();
    setMuted(false);
    setCameraEnabled(true);
    setSpeakerEnabled(false);
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setScreenShareStream(null);
    setRemoteScreenSharing(false);
    facingRef.current = "user";
    setFacingMode("user");
    setInvitedNames([]);
    setInvitedContacts([]);
    // Run room disconnect and native audio teardown in parallel with a short timeout so cleanup is fast.
    await Promise.all([
      cleanupGroupRoom(),
      stopLiveMedia().catch(() => {}),
      Platform.OS !== "web"
        ? setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
            shouldRouteThroughEarpiece: false,
          }).catch(() => {})
        : Promise.resolve(),
    ]);
  }, [
    cleanupGroupRoom,
    cleanupPeerOnly,
    clearInviteExpiryTimers,
    clearPreviewTimers,
    clearSoloEndTimer,
  ]);

  const connectLiveKitCall = useCallback(
    async (
      roomName: string,
      type: "VOICE" | "VIDEO",
      initialMuted = false,
      initialCameraOn = type === "VIDEO",
      prefetchedCredentials?: { serverUrl: string; participantToken: string },
      conversationId?: string,
    ) => {
      await prepareLiveMedia();
      const { serverUrl, participantToken } =
        prefetchedCredentials ??
        (await liveDirectoryApi.groupCallToken(roomName, conversationId));
      if (
        typeof serverUrl !== "string" ||
        !serverUrl.trim() ||
        typeof participantToken !== "string" ||
        !participantToken.trim()
      ) {
        throw new Error("Could not connect to the call room. Please try again.");
      }
      const sessionSeq = ++callSessionSeqRef.current;
      clearSoloEndTimer();
      hadRemoteParticipantRef.current = false;
      registerCallConversation(roomName, conversationId);
      warmGroupMemberCache(conversationId);

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });
      groupRoomRef.current = room;
      setGroupRoom(room);

      const refresh = () => {
        if (groupRoomRef.current !== room || callSessionSeqRef.current !== sessionSeq) {
          return;
        }
        if (room.remoteParticipants.size > 0) {
          hadRemoteParticipantRef.current = true;
          clearSoloEndTimer();
          // Start the group call duration timer only once at least one other person joins.
          const current = callRef.current;
          if (current && current.isGroup && current.roomName === roomName && !current.connectedAt) {
            updateCall({
              ...current,
              connectionState: "connected",
              connectedAt: Date.now(),
            });
          }
          // Clear any "Ringing…" invitee tile once that person joins the room.
          const joinedIds = new Set(
            Array.from(room.remoteParticipants.values()).map((p) => p.identity),
          );
          if (invitedContactsRef.current.some((c) => joinedIds.has(c.id))) {
            for (const jid of joinedIds) {
              const t = inviteExpiryTimersRef.current.get(jid);
              if (t) {
                clearTimeout(t);
                inviteExpiryTimersRef.current.delete(jid);
              }
            }
            setInvitedContacts((prev) => prev.filter((c) => !joinedIds.has(c.id)));
          }
        }
        syncGroupRoom(room);
      };

      const handleParticipantDisconnected = () => {
        refresh();
        if (groupRoomRef.current !== room || callSessionSeqRef.current !== sessionSeq) {
          return;
        }
        // When everyone else has left after we were in a live call (e.g., 1 of 2 people hung up),
        // auto-end cleanly after a brief reconnect grace so nobody stays stuck alone in an empty room.
        if (
          hadRemoteParticipantRef.current &&
          room.remoteParticipants.size === 0 &&
          invitedContactsRef.current.length === 0
        ) {
          clearSoloEndTimer();
          soloEndTimerRef.current = setTimeout(() => {
            soloEndTimerRef.current = null;
            if (
              groupRoomRef.current === room &&
              callSessionSeqRef.current === sessionSeq &&
              room.remoteParticipants.size === 0 &&
              invitedContactsRef.current.length === 0
            ) {
              void finishRef.current("ENDED");
            }
          }, GROUP_SOLO_AUTO_END_MS);
        }
      };

      const handleDataReceived = (payload: Uint8Array) => {
        if (groupRoomRef.current !== room || callSessionSeqRef.current !== sessionSeq) {
          return;
        }
        try {
          const decoded = new TextDecoder().decode(payload);
          const msg = JSON.parse(decoded) as {
            type?: string;
            roomName?: string;
            durationSec?: number;
          };
          if (
            msg?.type === "eventis_call_ended" &&
            (!msg.roomName || msg.roomName === roomName)
          ) {
            endedRoomsRef.current.add(roomName);
            const current = callRef.current;
            if (current && current.roomName === roomName) {
              // Notify any conversations registered on this device (e.g. an added participant's DM)
              // and immediately close the call screen without waiting for disconnect timeout.
              broadcastGroupCallEnded(
                roomName,
                current.type,
                current.conversationId || undefined,
                msg.durationSec,
              );
              void finishRef.current("ENDED");
            }
          }
        } catch {
          // Ignore non-JSON data packets.
        }
      };

      room.on(RoomEvent.ParticipantConnected, refresh);
      room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
      room.on(RoomEvent.DataReceived, handleDataReceived);
      room.on(RoomEvent.ParticipantNameChanged, refresh);
      room.on(RoomEvent.ConnectionStateChanged, refresh);
      room.on(RoomEvent.TrackPublished, refresh);
      room.on(RoomEvent.TrackSubscribed, refresh);
      room.on(RoomEvent.TrackUnsubscribed, refresh);
      room.on(RoomEvent.TrackMuted, refresh);
      room.on(RoomEvent.TrackUnmuted, refresh);
      room.on(RoomEvent.LocalTrackPublished, refresh);
      room.on(RoomEvent.LocalTrackUnpublished, (pub) => {
        if (pub.source === Track.Source.ScreenShare) {
          isScreenSharingRef.current = false;
          setIsScreenSharing(false);
          setScreenShareStream(null);
        }
        refresh();
      });
      room.on(RoomEvent.ActiveSpeakersChanged, refresh);
      room.on(RoomEvent.Disconnected, () => {
        if (groupRoomRef.current === room && callSessionSeqRef.current === sessionSeq) {
          updateCall(null);
          void cleanup();
        }
      });

      await room.connect(serverUrl, participantToken);
      if (groupRoomRef.current !== room || callSessionSeqRef.current !== sessionSeq) {
        void room.disconnect(true).catch(() => {});
        return room;
      }
      if (room.remoteParticipants.size > 0) {
        hadRemoteParticipantRef.current = true;
      }
      detachWebAudioRef.current = attachRoomAudio(room);

      let micEnabled = !initialMuted;
      if (micEnabled) {
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
        } catch {
          // Retry briefly in case audio hardware is still releasing from a 1-on-1 upgrade.
          await new Promise((r) => setTimeout(r, 250));
          try {
            await room.localParticipant.setMicrophoneEnabled(true);
          } catch {
            micEnabled = false;
          }
        }
      } else {
        await room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      }

      let camEnabled = type === "VIDEO" && initialCameraOn;
      if (camEnabled) {
        try {
          await room.localParticipant.setCameraEnabled(true, {
            facingMode: facingRef.current,
          });
        } catch {
          // On Android, releasing the camera after a 1-on-1 WebRTC peer close can take ~250ms.
          await new Promise((r) => setTimeout(r, 300));
          try {
            await room.localParticipant.setCameraEnabled(true, {
              facingMode: facingRef.current,
            });
          } catch {
            // Keep the call connected with audio even if camera couldn't start immediately.
            camEnabled = false;
          }
        }
      }
      setMuted(!micEnabled);
      setCameraEnabled(camEnabled);
      syncGroupRoom(room);
      return room;
    },
    [
      broadcastGroupCallEnded,
      cleanup,
      clearSoloEndTimer,
      registerCallConversation,
      syncGroupRoom,
      updateCall,
      warmGroupMemberCache,
    ],
  );

  const resendOfferAndCandidates = useCallback(
    async (callId: string) => {
      const peer = peerRef.current;
      const active = callRef.current;
      if (
        !peer ||
        !active ||
        active.id !== callId ||
        active.direction !== "outgoing" ||
        active.isGroup ||
        peer.remoteDescription
      ) {
        return;
      }
      try {
        let description = peer.localDescription;
        if (!description) {
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          description = peer.localDescription;
        }
        if (description) {
          await sendSignal(callId, { type: "offer", description });
        }
        for (const candidate of localCandidatesRef.current) {
          void sendSignal(callId, { type: "candidate", candidate }).catch(
            () => {},
          );
        }
      } catch {
        // Ignore transient resend failures; normal signaling or next retry handles it.
      }
    },
    [sendSignal],
  );

  const handleSignal = useCallback(
    async (signal: Record<string, any>) => {
      const active = callRef.current;
      if (!active) return;

      // Callee answered via push notification or missed the initial offer -> re-send offer + ICE right away.
      if (
        signal.type === "request_offer" &&
        active.direction === "outgoing" &&
        !active.isGroup
      ) {
        void resendOfferAndCandidates(active.id);
        return;
      }

      // Peer's device confirmed receipt of the incoming call -> flip outgoing UI from "Calling…" to "Ringing…".
      if (
        signal.type === "ringing" &&
        active.direction === "outgoing" &&
        active.status === "RINGING"
      ) {
        if (!active.peerRinging) {
          updateCall({ ...active, peerRinging: true });
        }
        return;
      }

      // Peer upgraded our 1-on-1 call to a multi-party LiveKit room (WhatsApp-style "Add participant").
      if (
        signal.type === "upgrade_group" &&
        typeof signal.roomName === "string" &&
        !active.isGroup
      ) {
        const roomName = signal.roomName;
        const callType: "VOICE" | "VIDEO" =
          signal.callType === "VIDEO" ? "VIDEO" : active.type;
        const nextTitle =
          typeof signal.title === "string" && signal.title.trim()
            ? signal.title.trim()
            : active.peerName;
        const wasMuted = mutedRef.current;
        const wasCamOn = cameraEnabledRef.current;
        // Close the 1-on-1 call record on the server so it doesn't linger toward pending call limits.
        if (!active.id.startsWith("group-") && !active.id.startsWith("preview-")) {
          void api
            .patch(`/api/v1/chat/calls/${active.id}`, { status: "ENDED" })
            .catch(() => {});
          void untrackPendingCallId(active.id);
        }

        cleanupPeerOnly();
        updateCall({
          ...active,
          isGroup: true,
          roomName,
          type: callType,
          peerName: nextTitle,
          status: "ACCEPTED",
          connectionState: "connecting",
          error: undefined,
        });
        try {
          await connectLiveKitCall(
            roomName,
            callType,
            wasMuted,
            wasCamOn,
            undefined,
            active.conversationId || undefined,
          );
          updateCall({
            ...(callRef.current ?? active),
            isGroup: true,
            roomName,
            type: callType,
            peerName: nextTitle,
            status: "ACCEPTED",
            connectionState: "connected",
            connectedAt: active.connectedAt ?? Date.now(),
            error: undefined,
          });
          void applyAudioRoute(callType === "VIDEO" || speakerEnabledRef.current);
        } catch (err) {
          updateCall(
            callRef.current
              ? {
                  ...callRef.current,
                  connectionState: "failed",
                  error:
                    err instanceof Error
                      ? err.message
                      : "Could not join group call.",
                }
              : null,
          );
        }
        return;
      }

      if (signal.type === "screen_share") {
        setRemoteScreenSharing(Boolean(signal.active));
        return;
      }

      if (signal.type === "video_upgrade") {
        if (signal.active && active.type === "VOICE") {
          const hasOwnVideo = Boolean(localRef.current?.getVideoTracks?.().length);
          setCameraEnabled(hasOwnVideo);
          updateCall({ ...active, type: "VIDEO" });
          setSpeakerEnabled(true);
          void applyAudioRoute(true);
        }
        return;
      }

      const peer = peerRef.current;
      if (!peer) {
        pendingSignals.current.push(signal);
        return;
      }
      if (signal.type === "renegotiate_offer" && signal.description) {
        if (signal.upgradeToVideo && active.type === "VOICE") {
          const hasOwnVideo = Boolean(localRef.current?.getVideoTracks?.().length);
          setCameraEnabled(hasOwnVideo);
          updateCall({ ...active, type: "VIDEO" });
          setSpeakerEnabled(true);
          void applyAudioRoute(true);
        }
        await peer.setRemoteDescription(signal.description);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        await sendSignal(active.id, {
          type: "renegotiate_answer",
          description: peer.localDescription,
        });
        return;
      }
      if (signal.type === "renegotiate_answer" && signal.description) {
        await peer.setRemoteDescription(signal.description);
        return;
      }
      if (signal.type === "offer" && active.direction === "incoming") {
        if (active.status !== "ACCEPTED") {
          pendingSignals.current.push(signal);
          return;
        }
        if (requestOfferTimerRef.current) {
          clearTimeout(requestOfferTimerRef.current);
          requestOfferTimerRef.current = null;
        }
        if (peer.signalingState === "have-remote-offer" || peer.remoteDescription) {
          return;
        }
        await peer.setRemoteDescription(signal.description);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        await sendSignal(active.id, {
          type: "answer",
          description: peer.localDescription,
        });
        for (const item of pendingSignals.current.splice(0))
          await handleSignal(item);
        return;
      }
      if (signal.type === "answer" && active.direction === "outgoing") {
        if (peer.remoteDescription) return;
        await peer.setRemoteDescription(signal.description);
        for (const item of pendingSignals.current.splice(0))
          await handleSignal(item);
        return;
      }
      if (signal.type === "candidate" && signal.candidate) {
        if (!peer.remoteDescription) pendingSignals.current.push(signal);
        else await peer.addIceCandidate(signal.candidate).catch(() => {});
      }
    },
    [
      cleanupPeerOnly,
      connectLiveKitCall,
      resendOfferAndCandidates,
      sendSignal,
      updateCall,
    ],
  );

  const connectPeer = useCallback(
    async (active: ActiveCall, makeOffer: boolean) => {
      updateCall({ ...active, connectionState: "connecting" });
      facingRef.current = "user";
      setFacingMode("user");
      localCandidatesRef.current = [];
      // Fetch ICE servers in parallel with native media prep so calls connect noticeably faster.
      const [, iceServers] = await Promise.all([
        prepareLiveMedia(),
        fetchIceServers(),
      ]);
      const mediaDevices = (globalThis as any).navigator?.mediaDevices;
      if (!mediaDevices?.getUserMedia)
        throw new Error(
          "This device does not support in-app calls. Install the Eventis app and allow microphone access.",
        );
      const stream = await mediaDevices
        .getUserMedia({
          audio: true,
          video: active.type === "VIDEO" ? { facingMode: "user" } : false,
        })
        .catch(() => {
          throw new Error(
            active.type === "VIDEO"
              ? "Check that Eventis can use your microphone and camera, then try again."
              : "Check that Eventis can use your microphone, then try again.",
          );
        });
      localRef.current = stream;
      setLocalStream(stream);
      const Peer = (globalThis as any).RTCPeerConnection;
      if (!Peer) throw new Error("Update Eventis to make calls on this device.");
      const peer = new Peer({ iceServers });
      peerRef.current = peer;
      const MediaStreamClass = (globalThis as any).MediaStream;
      const remote = MediaStreamClass ? new MediaStreamClass() : null;
      remoteRef.current = remote;
      for (const track of stream.getTracks()) peer.addTrack(track, stream);
      peer.ontrack = (event: any) => {
        const incoming = event.streams?.[0];
        const track = event.track;
        if (MediaStreamClass && remoteRef.current) {
          const existingTracks: any[] = remoteRef.current.getTracks?.() ?? [];
          const incomingTracks: any[] = incoming?.getTracks?.() ?? (track ? [track] : []);
          const byId = new Map<string, any>();
          for (const t of existingTracks) {
            if (t?.readyState !== "ended") byId.set(t.id, t);
          }
          for (const t of incomingTracks) {
            if (t && t.readyState !== "ended") byId.set(t.id, t);
          }
          const merged = new MediaStreamClass([...byId.values()]);
          remoteRef.current = merged;
          setRemoteStream(merged);
        } else if (incoming) {
          remoteRef.current = incoming;
          setRemoteStream(incoming);
        } else if (remoteRef.current && track) {
          remoteRef.current.addTrack(track);
          setRemoteStream(remoteRef.current);
        }
      };
      peer.onicecandidate = (event: any) => {
        if (event.candidate) {
          const candidateJson = event.candidate.toJSON?.() ?? event.candidate;
          localCandidatesRef.current.push(candidateJson);
          void sendSignal(active.id, {
            type: "candidate",
            candidate: candidateJson,
          }).catch(() => {});
        }
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") {
          if (disconnectGraceTimerRef.current) {
            clearTimeout(disconnectGraceTimerRef.current);
            disconnectGraceTimerRef.current = null;
          }
          updateCall(
            callRef.current
              ? {
                  ...callRef.current,
                  status: "ACCEPTED",
                  connectionState: "connected",
                  connectedAt: callRef.current.connectedAt ?? Date.now(),
                  error: undefined,
                }
              : null,
          );
        } else if (peer.connectionState === "disconnected") {
          // Give mobile networks a brief grace period to self-heal before flagging Connection lost.
          if (!disconnectGraceTimerRef.current) {
            try {
              peer.restartIce?.();
            } catch {}
            disconnectGraceTimerRef.current = setTimeout(() => {
              disconnectGraceTimerRef.current = null;
              if (
                peerRef.current === peer &&
                ["disconnected", "failed"].includes(peer.connectionState)
              ) {
                updateCall(
                  callRef.current
                    ? {
                        ...callRef.current,
                        connectionState: "failed",
                        error: "Connection lost. Check your internet connection.",
                      }
                    : null,
                );
              }
            }, ICE_DISCONNECT_GRACE_MS);
          }
        } else if (peer.connectionState === "failed") {
          if (disconnectGraceTimerRef.current) {
            clearTimeout(disconnectGraceTimerRef.current);
            disconnectGraceTimerRef.current = null;
          }
          updateCall(
            callRef.current
              ? {
                  ...callRef.current,
                  connectionState: "failed",
                  error: "Connection lost. Check your internet connection.",
                }
              : null,
          );
        }
      };
      if (makeOffer) {
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        await sendSignal(active.id, {
          type: "offer",
          description: peer.localDescription,
        });
      } else {
        for (const item of pendingSignals.current.splice(0))
          await handleSignal(item);
        // If the caller's initial offer was sent before we joined (e.g. answered via push), ask for it now.
        if (!peer.remoteDescription) {
          requestOfferTimerRef.current = setTimeout(() => {
            requestOfferTimerRef.current = null;
            if (
              peerRef.current === peer &&
              !peer.remoteDescription &&
              callRef.current?.id === active.id
            ) {
              void sendSignal(active.id, { type: "request_offer" }).catch(
                () => {},
              );
            }
          }, 900);
        }
      }
    },
    [handleSignal, sendSignal, updateCall],
  );

  const transition = useCallback(async (callId: string, status: string) => {
    await api.patch(`/api/v1/chat/calls/${callId}`, { status });
  }, []);

  const finishRef = useRef<
    (status: "REJECTED" | "CANCELLED" | "ENDED") => Promise<void>
  >(async () => {});

  const finish = useCallback(
    async (status: "REJECTED" | "CANCELLED" | "ENDED") => {
      const active = callRef.current;
      if (!active || endingCallIdRef.current === active.id) return;
      endingCallIdRef.current = active.id;
      callSessionSeqRef.current += 1;

      if (activeIncomingNotifCallIdRef.current === active.id) {
        activeIncomingNotifCallIdRef.current = null;
      }
      void dismissIncomingCallNotification(active.id);

      // Snapshot group state BEFORE clearing UI and room ref.
      const roomBeforeLeave = groupRoomRef.current;
      const remoteCountBeforeLeave = roomBeforeLeave?.remoteParticipants.size ?? 0;
      const wasDecliningIncomingGroupRing =
        Boolean(active.isGroup) &&
        active.direction === "incoming" &&
        active.status === "RINGING";

      // Dismiss UI IMMEDIATELY so hangup feels instant for BOTH 1-on-1 and group calls.
      updateCall(null);

      try {
        if (active.isGroup || active.isPreview) {
          // If this is a real group / multi-party call and ending it leaves 0 or 1 person
          // (i.e. caller cancelled before anyone joined, OR only 2 people were on the call and one hung up),
          // end the call for the remaining peer immediately via DataChannel AND notify every linked
          // group chat + added-participant DM that the call has ended.
          if (
            active.isGroup &&
            !wasDecliningIncomingGroupRing &&
            active.roomName &&
            (active.isPreview || remoteCountBeforeLeave <= 1)
          ) {
            const hadAnyone =
              active.isPreview ||
              hadRemoteParticipantRef.current ||
              remoteCountBeforeLeave > 0;
            const durationSec =
              hadAnyone && active.connectedAt
                ? Math.max(1, Math.round((Date.now() - active.connectedAt) / 1000))
                : undefined;

            // Tell the remaining peer inside the LiveKit room right away (fast <100ms end)
            // before disconnecting the room.
            if (!active.isPreview && roomBeforeLeave && remoteCountBeforeLeave === 1) {
              try {
                const encoded = new TextEncoder().encode(
                  JSON.stringify({
                    type: "eventis_call_ended",
                    roomName: active.roomName,
                    ...(durationSec ? { durationSec } : {}),
                  }),
                );
                await Promise.race([
                  roomBeforeLeave.localParticipant
                    .publishData(encoded, { reliable: true })
                    .catch(() => {}),
                  new Promise<void>((resolve) => setTimeout(resolve, 250)),
                ]);
              } catch {}
            }

            broadcastGroupCallEnded(
              active.roomName,
              active.type,
              active.conversationId || undefined,
              durationSec,
            );
          }
          await cleanup();
          return;
        }

        if (
          active.direction === "incoming" &&
          status === "REJECTED" &&
          active.status === "RINGING"
        ) {
          void chat
            .logCall(active.conversationId, active.type, "MISSED")
            .catch(() => {});
        } else if (
          active.direction === "outgoing" &&
          status === "CANCELLED" &&
          active.status === "RINGING"
        ) {
          void chat
            .logCall(active.conversationId, active.type, "CANCELLED")
            .catch(() => {});
        } else if (status === "ENDED" && active.connectedAt) {
          const durationSec = Math.max(
            1,
            Math.round((Date.now() - active.connectedAt) / 1000),
          );
          void chat
            .logCall(active.conversationId, active.type, "ENDED", durationSec)
            .catch(() => {});
        }

        const notifyServer = !active.id.startsWith("group-")
          ? transition(active.id, status).catch(() => {})
          : Promise.resolve();
        await Promise.all([cleanup(), notifyServer]);
        void untrackPendingCallId(active.id);
      } finally {
        if (endingCallIdRef.current === active.id) {
          endingCallIdRef.current = null;
        }
      }
    },
    [broadcastGroupCallEnded, cleanup, transition, updateCall, chat],
  );
  finishRef.current = finish;

  const startCall = useCallback(
    async (
      conversationId: string,
      type: "VOICE" | "VIDEO",
      peerName: string,
      options?: StartCallOptions,
    ) => {
      if (callRef.current) throw new Error("Finish your current call first.");

      // Interactive UI Preview inside Expo Go (which lacks native WebRTC).
      if (IS_EXPO_GO) {
        clearPreviewTimers();
        const defaultSpeaker = type === "VIDEO";
        setSpeakerEnabled(defaultSpeaker);
        setMuted(false);
        setCameraEnabled(type === "VIDEO");
        facingRef.current = "user";
        setFacingMode("user");
        const previewCall: ActiveCall = {
          id: `preview-${Date.now()}`,
          conversationId,
          callerId: user?.id ?? "preview-self",
          type,
          status: "RINGING",
          startedAt: new Date().toISOString(),
          service: options?.service ?? "EVENTIS",
          direction: "outgoing",
          peerName,
          peerAvatar: options?.avatarUrl,
          peerRinging: false,
          isPreview: true,
        };
        updateCall(previewCall);
        // Auto-demo Calling… -> Ringing… -> Connected so you can test every state hands-free.
        const t1 = setTimeout(() => {
          if (callRef.current?.id === previewCall.id && callRef.current.status === "RINGING") {
            updateCall({ ...callRef.current, peerRinging: true });
          }
        }, 2500);
        const t2 = setTimeout(() => {
          if (callRef.current?.id === previewCall.id && callRef.current.status === "RINGING") {
            updateCall({
              ...callRef.current,
              status: "ACCEPTED",
              connectionState: "connected",
              connectedAt: Date.now(),
            });
          }
        }, 5500);
        previewTimersRef.current.push(t1, t2);
        return;
      }

      if (!user || user.isDemo)
        throw new Error("Sign in to make an Eventis call.");
      const unavailable = mediaUnavailableReason();
      if (unavailable)
        throw new Error(
          "Calling is unavailable in this version of Eventis. Install the latest app to call.",
        );
      await ensureInternetReachable();

      const defaultSpeaker = type === "VIDEO";
      setSpeakerEnabled(defaultSpeaker);
      try {
        let created: ChatCall;
        try {
          created = await api.post<ChatCall>("/api/v1/chat/calls", {
            conversationId,
            type,
          });
        } catch (initialError) {
          if (!isPendingLimitError(initialError)) throw initialError;
          // Auto-clear any stale pending/ringing calls left over from a prior disconnect and retry once.
          await cleanupStalePendingCalls();
          try {
            created = await api.post<ChatCall>("/api/v1/chat/calls", {
              conversationId,
              type,
            });
          } catch (retryError) {
            if (isPendingLimitError(retryError)) {
              throw new Error(
                "A previous call is still closing. Please wait a moment and try calling again.",
              );
            }
            throw retryError;
          }
        }
        void trackPendingCallId(created.id);
        const active: ActiveCall = {
          ...created,
          direction: "outgoing",
          peerName,
          peerAvatar: options?.avatarUrl,
          service: options?.service ?? created.service ?? "EVENTIS",
          peerRinging: false,
        };
        updateCall(active);
        await connectPeer(active, true);
        if (defaultSpeaker) void applyAudioRoute(true);
      } catch (error) {
        const active = callRef.current as ActiveCall | null;
        if (active?.direction === "outgoing" && !active.isGroup) {
          await api
            .patch(`/api/v1/chat/calls/${active.id}`, { status: "CANCELLED" })
            .catch(() => {});
          void untrackPendingCallId(active.id);
        }
        await cleanup();
        updateCall(null);
        throw error;
      }
    },
    [cleanup, connectPeer, updateCall, user],
  );

  const joinGroupCall = useCallback(
    async (
      roomName: string,
      type: "VOICE" | "VIDEO",
      title: string,
      conversationId = "",
      options?: StartCallOptions,
    ) => {
      if (callRef.current) {
        if (callRef.current.roomName === roomName) return;
        throw new Error("Finish your current call first.");
      }
      registerCallConversation(roomName, conversationId);

      // Interactive Group Call UI Preview inside Expo Go.
      if (IS_EXPO_GO) {
        clearPreviewTimers();
        const defaultSpeaker = type === "VIDEO";
        setSpeakerEnabled(defaultSpeaker);
        setMuted(false);
        setCameraEnabled(type === "VIDEO");
        facingRef.current = "user";
        setFacingMode("user");
        const active: ActiveCall = {
          id: `preview-group-${roomName}`,
          conversationId,
          callerId: user?.id ?? "preview-self",
          type,
          status: "ACCEPTED",
          startedAt: new Date().toISOString(),
          service: options?.service ?? "EVENTIS",
          direction: "outgoing",
          peerName: title,
          peerAvatar: options?.avatarUrl,
          isGroup: true,
          roomName,
          isPreview: true,
          connectionState: "connected",
          connectedAt: Date.now(),
        };
        updateCall(active);
        setGroupParticipants([
          {
            id: user?.id ?? "preview-self",
            name: "You",
            isLocal: true,
            isSpeaking: false,
            isMuted: false,
            hasVideo: type === "VIDEO",
          },
          {
            id: "preview-peer-1",
            name: "Aline",
            isLocal: false,
            isSpeaking: true,
            isMuted: false,
            hasVideo: type === "VIDEO",
          },
          {
            id: "preview-peer-2",
            name: "Kevin",
            isLocal: false,
            isSpeaking: false,
            isMuted: true,
            hasVideo: false,
          },
        ]);
        return;
      }

      if (!user || user.isDemo)
        throw new Error("Sign in to join an Eventis group call.");
      const unavailable = mediaUnavailableReason();
      if (unavailable)
        throw new Error(
          "Calling is unavailable in this version of Eventis. Install the latest app to call.",
        );
      await ensureInternetReachable();

      const defaultSpeaker = type === "VIDEO";
      setSpeakerEnabled(defaultSpeaker);
      facingRef.current = "user";
      setFacingMode("user");

      const active: ActiveCall = {
        id: `group-${roomName}`,
        conversationId,
        callerId: user.id,
        type,
        status: "ACCEPTED",
        startedAt: new Date().toISOString(),
        service: options?.service ?? "EVENTIS",
        direction: "outgoing",
        peerName: title,
        peerAvatar: options?.avatarUrl,
        isGroup: true,
        roomName,
        connectionState: "connecting",
      };
      updateCall(active);

      try {
        const room = await connectLiveKitCall(
          roomName,
          type,
          false,
          type === "VIDEO",
          undefined,
          conversationId || undefined,
        );
        const hasRemotePeer = (room?.remoteParticipants.size ?? 0) > 0;
        updateCall({
          ...active,
          connectionState: "connected",
          ...(hasRemotePeer ? { connectedAt: Date.now() } : {}),
        });
        void applyAudioRoute(defaultSpeaker);
      } catch (error) {
        await cleanup();
        updateCall(null);
        throw error;
      }
    },
    [cleanup, connectLiveKitCall, updateCall, user],
  );

  const startGroupCall = useCallback(
    async (
      conversationId: string,
      type: "VOICE" | "VIDEO",
      groupName: string,
      options?: StartCallOptions,
    ) => {
      // If this group already has an active ongoing call and no explicit roomName was forced,
      // join that existing live call instead of splitting the group into a duplicate room.
      if (!options?.roomName) {
        const existingMessages = (
          chatRef.current.messagesByConversation[conversationId] ?? []
        ).map((m) => ({
          id: m.id,
          text: m.text,
          createdAt: m.sentAt,
          deleted: m.deleted,
        }));
        const ongoing = findRecentGroupCallInvite(existingMessages);
        if (ongoing && !endedRoomsRef.current.has(ongoing.roomName)) {
          await joinGroupCall(
            ongoing.roomName,
            ongoing.type,
            groupName,
            conversationId,
            options,
          );
          return;
        }
      }
      const roomName =
        options?.roomName || makeGroupCallRoomName(conversationId, type);
      registerCallConversation(roomName, conversationId);
      await joinGroupCall(roomName, type, groupName, conversationId, options);
      // Guard against sending a stale invite if the caller cancelled while connecting.
      if (
        callRef.current?.roomName !== roomName ||
        endedRoomsRef.current.has(roomName)
      ) {
        return;
      }
      // Notify all group members with an interactive call invite card & ongoing banner.
      void chat
        .sendMessage(conversationId, formatGroupCallInvite(type, roomName))
        .catch(() => {});
    },
    [chat, joinGroupCall, registerCallConversation],
  );

  const addParticipantToCall = useCallback(
    async (contact: AddCallContact) => {
      const active = callRef.current;
      if (!active) throw new Error("Start a call before adding people.");

      const uniqueCount = new Set([
        ...groupParticipants.map((p) => p.id),
        ...invitedContacts.map((c) => c.id),
      ]).size;
      const effectiveCount = Math.max(uniqueCount, active.isGroup ? 1 : 2);
      const alreadyTracked =
        groupParticipants.some((p) => p.id === contact.id) ||
        invitedContacts.some((c) => c.id === contact.id);
      if (!alreadyTracked && effectiveCount >= MAX_GROUP_CALL_PARTICIPANTS) {
        throw new Error(
          `Group calls support up to ${MAX_GROUP_CALL_PARTICIPANTS} people.`,
        );
      }

      // Expo Go UI Preview: immediately upgrade to Group Grid, show "Ringing…" tile, then connect after 2.2s.
      if (active.isPreview) {
        clearPreviewTimers();
        const nextRoom = active.roomName || makeGroupCallRoomName(active.id);
        const nextTitle = active.isGroup
          ? active.peerName.includes(contact.name)
            ? active.peerName
            : `${active.peerName}, ${contact.name}`
          : `${active.peerName}, ${contact.name}`;
        updateCall({
          ...active,
          isGroup: true,
          roomName: nextRoom,
          peerName: nextTitle,
          status: "ACCEPTED",
          connectionState: "connected",
          connectedAt: active.connectedAt ?? Date.now(),
        });
        setGroupParticipants((current) => {
          const base = current.length
            ? current
            : [
                {
                  id: user?.id ?? "preview-self",
                  name: "You",
                  avatarUrl: user?.avatarUrl || undefined,
                  isLocal: true,
                  isSpeaking: false,
                  isMuted: muted,
                  hasVideo: active.type === "VIDEO" && cameraEnabled,
                },
                {
                  id: "preview-original-peer",
                  name: active.peerName,
                  avatarUrl: active.peerAvatar,
                  isLocal: false,
                  isSpeaking: true,
                  isMuted: false,
                  hasVideo: active.type === "VIDEO",
                },
              ];
          if (base.some((p) => p.id === contact.id)) return base;
          return [
            ...base,
            {
              id: contact.id,
              name: contact.name,
              avatarUrl: contact.avatarUrl,
              isLocal: false,
              isSpeaking: false,
              isMuted: false,
              hasVideo: active.type === "VIDEO",
              isRinging: true,
            },
          ];
        });
        setInvitedNames((current) =>
          current.includes(contact.name) ? current : [...current, contact.name],
        );
        setInvitedContacts((current) =>
          current.some((c) => c.id === contact.id)
            ? current
            : [...current, contact],
        );
        const joinTimer = setTimeout(() => {
          setGroupParticipants((current) =>
            current.map((p) =>
              p.id === contact.id ? { ...p, isRinging: false } : p,
            ),
          );
        }, 2200);
        previewTimersRef.current.push(joinTimer);
        return;
      }

      if (!user || user.isDemo)
        throw new Error("Start a call before adding people.");
      if (
        !contact.id ||
        typeof contact.id !== "string" ||
        contact.id.startsWith("phone:") ||
        contact.id.startsWith("group:")
      ) {
        throw new Error("This person needs an Eventis account before joining a call.");
      }

      let roomName = active.roomName;

      // Seamlessly upgrade an active 1-on-1 call into a multi-party LiveKit room.
      if (!active.isGroup || !roomName) {
        roomName = makeGroupCallRoomName(active.id, active.type);
        const combinedTitle = `${active.peerName}, ${contact.name}`;
        const wasMuted = muted;
        const wasCamOn = cameraEnabled;

        // Fetch LiveKit room credentials FIRST so an error never drops the live 1-on-1 call.
        const credentials = await liveDirectoryApi.groupCallToken(
          roomName,
          active.conversationId || undefined,
        );
        if (
          typeof credentials?.serverUrl !== "string" ||
          !credentials.serverUrl.trim() ||
          typeof credentials?.participantToken !== "string" ||
          !credentials.participantToken.trim()
        ) {
          throw new Error("Could not upgrade this call to a group room right now.");
        }

        // Tell the existing 1-on-1 peer to auto-switch into the LiveKit room.
        void sendSignal(active.id, {
          type: "upgrade_group",
          roomName,
          callType: active.type,
          title: combinedTitle,
        }).catch(() => {});

        // Close the 1-on-1 call record on the server so it doesn't linger toward pending call limits.
        if (!active.id.startsWith("group-") && !active.id.startsWith("preview-")) {
          void api
            .patch(`/api/v1/chat/calls/${active.id}`, { status: "ENDED" })
            .catch(() => {});
          void untrackPendingCallId(active.id);
        }

        cleanupPeerOnly();
        updateCall({
          ...active,
          isGroup: true,
          roomName,
          peerName: combinedTitle,
          status: "ACCEPTED",
          connectionState: "connecting",
          error: undefined,
        });

        await connectLiveKitCall(
          roomName,
          active.type,
          wasMuted,
          wasCamOn,
          credentials,
          active.conversationId || undefined,
        );
        updateCall({
          ...(callRef.current ?? active),
          isGroup: true,
          roomName,
          peerName: combinedTitle,
          status: "ACCEPTED",
          connectionState: "connected",
          connectedAt: active.connectedAt ?? Date.now(),
          error: undefined,
        });
        void applyAudioRoute(active.type === "VIDEO" || speakerEnabled);
      }

      // Send a live call invite to the added contact so their phone rings / shows a Join card.
      const convo = await chat.startConversation(contact.id);
      registerCallConversation(roomName, active.conversationId);
      registerCallConversation(roomName, convo.id);
      await chat.sendMessage(
        convo.id,
        formatGroupCallInvite(active.type, roomName),
      );
      setInvitedNames((current) =>
        current.includes(contact.name) ? current : [...current, contact.name],
      );
      setInvitedContacts((current) =>
        current.some((c) => c.id === contact.id)
          ? current
          : [...current, contact],
      );
      // Automatically clear the unanswered "Ringing…" tile after 45s so it never stays stuck forever.
      const prevTimer = inviteExpiryTimersRef.current.get(contact.id);
      if (prevTimer) clearTimeout(prevTimer);
      const expiryTimer = setTimeout(() => {
        inviteExpiryTimersRef.current.delete(contact.id);
        setInvitedContacts((current) => current.filter((c) => c.id !== contact.id));
      }, OUTGOING_RING_TIMEOUT_MS);
      inviteExpiryTimersRef.current.set(contact.id, expiryTimer);
    },
    [
      cameraEnabled,
      chat,
      cleanupPeerOnly,
      connectLiveKitCall,
      muted,
      registerCallConversation,
      sendSignal,
      speakerEnabled,
      updateCall,
      user,
    ],
  );

  const acceptCall = useCallback(async () => {
    const active = callRef.current;
    if (!active || active.direction !== "incoming") return;
    if (activeIncomingNotifCallIdRef.current === active.id) {
      activeIncomingNotifCallIdRef.current = null;
    }
    void dismissIncomingCallNotification(active.id);
    const defaultSpeaker = active.type === "VIDEO";
    setSpeakerEnabled(defaultSpeaker);
    setCameraEnabled(active.type === "VIDEO");

    if (active.isPreview) {
      clearPreviewTimers();
      updateCall({
        ...active,
        status: "ACCEPTED",
        connectionState: "connected",
        connectedAt: Date.now(),
        error: undefined,
      });
      return;
    }

    // Notify iOS CallKit if accepted from the in-app Eventis button so the system ringtone stops immediately.
    if (callKitUuidRef.current && !callKitAnsweredByNativeRef.current) {
      void reportCallConnected(callKitUuidRef.current);
    }

    // Accepting an incoming group / multi-party invite joins the LiveKit room directly.
    if (active.isGroup && active.roomName) {
      updateCall({ ...active, status: "ACCEPTED", connectionState: "connecting" });
      try {
        await connectLiveKitCall(
          active.roomName,
          active.type,
          false,
          active.type === "VIDEO",
          undefined,
          active.conversationId || undefined,
        );
        updateCall({
          ...active,
          status: "ACCEPTED",
          connectionState: "connected",
          connectedAt: Date.now(),
          error: undefined,
        });
        void applyAudioRoute(defaultSpeaker);
      } catch (error) {
        updateCall({
          ...active,
          error:
            error instanceof Error
              ? error.message
              : "Could not join the call.",
        });
      }
      return;
    }

    let transitionedAccepted = false;
    try {
      await transition(active.id, "ACCEPTED");
      transitionedAccepted = true;
      void trackPendingCallId(active.id);
      const accepted = { ...active, status: "ACCEPTED" as const };
      updateCall(accepted);
      await connectPeer(accepted, false);
      void applyAudioRoute(defaultSpeaker);
      for (const item of pendingSignals.current.splice(0))
        await handleSignal(item);
    } catch (error) {
      if (transitionedAccepted && !active.id.startsWith("group-")) {
        void api
          .patch(`/api/v1/chat/calls/${active.id}`, { status: "ENDED" })
          .catch(() => {});
        void untrackPendingCallId(active.id);
      }
      updateCall({
        ...active,
        error:
          error instanceof Error ? error.message : "Could not answer the call.",
      });
    }
  }, [connectLiveKitCall, connectPeer, handleSignal, transition, updateCall]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    if (callRef.current?.isPreview) {
      setMuted(next);
      setGroupParticipants((list) =>
        list.map((p) => (p.isLocal ? { ...p, isMuted: next } : p)),
      );
      return;
    }
    const room = groupRoomRef.current;
    if (room) {
      void room.localParticipant
        .setMicrophoneEnabled(!next)
        .then(() => syncGroupRoom(room))
        .catch(() => {});
    } else {
      for (const track of localRef.current?.getAudioTracks?.() ?? [])
        track.enabled = !next;
    }
    setMuted(next);
  }, [muted, syncGroupRoom]);

  const toggleCamera = useCallback(async () => {
    const active = callRef.current;
    if (!active) return;

    const upgradingFromVoice = active.type === "VOICE";
    const next = upgradingFromVoice ? true : !cameraEnabled;

    if (active.isPreview) {
      if (upgradingFromVoice) {
        updateCall({ ...active, type: "VIDEO" });
        setSpeakerEnabled(true);
      }
      setCameraEnabled(next);
      setGroupParticipants((list) =>
        list.map((p) => (p.isLocal ? { ...p, hasVideo: next } : p)),
      );
      return;
    }

    const room = groupRoomRef.current;
    if (room) {
      try {
        await room.localParticipant.setCameraEnabled(
          next,
          next ? { facingMode: facingRef.current } : undefined,
        );
        if (upgradingFromVoice && next) {
          updateCall({ ...(callRef.current ?? active), type: "VIDEO" });
          setSpeakerEnabled(true);
          void applyAudioRoute(true);
        }
        setCameraEnabled(next);
        syncGroupRoom(room);
      } catch {
        // Ignore camera toggle errors.
      }
      return;
    }

    if (isScreenSharingRef.current) {
      if (savedCameraTrackRef.current) {
        savedCameraTrackRef.current.enabled = next;
      }
      if (upgradingFromVoice && next) {
        updateCall({ ...(callRef.current ?? active), type: "VIDEO" });
      }
      setCameraEnabled(next);
      return;
    }

    const stream = localRef.current;
    if (!stream) return;
    const existingTrack = stream.getVideoTracks?.()[0];
    if (existingTrack) {
      existingTrack.enabled = next;
      if (upgradingFromVoice && next) {
        updateCall({ ...(callRef.current ?? active), type: "VIDEO" });
        setSpeakerEnabled(true);
        void applyAudioRoute(true);
        void sendSignal(active.id, { type: "video_upgrade", active: true }).catch(
          () => {},
        );
      }
      setCameraEnabled(next);
      return;
    }

    // Audio-only 1-on-1 call (or peer whose call was upgraded by the other side):
    // acquire a camera track, attach/renegotiate on the live WebRTC peer, and switch to video.
    if (!next || videoUpgradeBusyRef.current) return;
    const peer = peerRef.current;
    const mediaDevices = (globalThis as any).navigator?.mediaDevices;
    if (!peer || !mediaDevices?.getUserMedia) return;

    videoUpgradeBusyRef.current = true;
    try {
      let camStream: any = null;
      try {
        camStream = await mediaDevices.getUserMedia({
          video: { facingMode: facingRef.current },
          audio: false,
        });
      } catch {
        camStream = await mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      const videoTrack = camStream?.getVideoTracks?.()?.[0];
      if (!videoTrack) {
        throw new Error(
          "Could not turn on your camera. Check camera permissions and try again.",
        );
      }

      const MediaStreamClass = (globalThis as any).MediaStream;
      const existingAudio = stream.getAudioTracks?.() ?? [];
      let nextLocalStream = stream;
      if (MediaStreamClass) {
        nextLocalStream = new MediaStreamClass([...existingAudio, videoTrack]);
      } else if (typeof stream.addTrack === "function") {
        stream.addTrack(videoTrack);
      }
      localRef.current = nextLocalStream;
      setLocalStream(nextLocalStream);

      const senders = peer.getSenders?.() ?? [];
      let videoSender =
        savedVideoSenderRef.current ??
        senders.find((s: any) => s?.track?.kind === "video");

      if (videoSender && typeof videoSender.replaceTrack === "function") {
        savedVideoSenderRef.current = videoSender;
        await videoSender.replaceTrack(videoTrack);
        void sendSignal(active.id, {
          type: "video_upgrade",
          active: true,
        }).catch(() => {});
      } else {
        videoSender = peer.addTrack(videoTrack, nextLocalStream);
        savedVideoSenderRef.current = videoSender;
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        await sendSignal(active.id, {
          type: "renegotiate_offer",
          description: peer.localDescription,
          upgradeToVideo: true,
        });
      }

      updateCall({
        ...(callRef.current ?? active),
        type: "VIDEO",
        error: undefined,
      });
      setCameraEnabled(true);
      setSpeakerEnabled(true);
      void applyAudioRoute(true);
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : "Could not switch to video. Check camera permission and try again.";
      if (callRef.current?.id === active.id) {
        updateCall({ ...callRef.current, error: msg });
        setTimeout(() => {
          if (callRef.current?.id === active.id) {
            updateCall({ ...callRef.current, error: undefined });
          }
        }, 3600);
      }
    } finally {
      videoUpgradeBusyRef.current = false;
    }
  }, [cameraEnabled, sendSignal, syncGroupRoom, updateCall]);

  const stopScreenShare = useCallback(async () => {
    if (!isScreenSharingRef.current) return;
    const active = callRef.current;

    if (active?.isPreview) {
      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      setScreenShareStream(null);
      setGroupParticipants((list) =>
        list.map((p) => (p.isLocal ? { ...p, hasScreenShare: false } : p)),
      );
      return;
    }

    const room = groupRoomRef.current;
    if (room) {
      try {
        await room.localParticipant.setScreenShareEnabled(false);
      } catch {
        // Ignore stop errors if already unpublished.
      }
      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      setScreenShareStream(null);
      syncGroupRoom(room);
      return;
    }

    const screenStream = screenStreamRef.current;
    screenStreamRef.current = null;
    for (const track of screenStream?.getTracks?.() ?? []) {
      try {
        track.onended = null;
        track.stop();
      } catch {}
    }

    const peer = peerRef.current;
    if (peer) {
      const senders = peer.getSenders?.() ?? [];
      const videoSender =
        savedVideoSenderRef.current ??
        senders.find((s: any) => s?.track?.kind === "video");
      if (videoSender && typeof videoSender.replaceTrack === "function") {
        const restoreTrack =
          savedCameraTrackRef.current &&
          savedCameraTrackRef.current.readyState !== "ended"
            ? savedCameraTrackRef.current
            : null;
        try {
          await videoSender.replaceTrack(restoreTrack);
        } catch {
          // Ignore track restore error if peer is closing.
        }
      }
    }
    savedCameraTrackRef.current = null;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setScreenShareStream(null);

    if (active && !active.isGroup && !active.id.startsWith("group-")) {
      void sendSignal(active.id, { type: "screen_share", active: false }).catch(
        () => {},
      );
    }
  }, [sendSignal, syncGroupRoom]);

  const toggleScreenShare = useCallback(async () => {
    if (screenShareBusyRef.current) return;
    const active = callRef.current;
    if (!active) return;

    if (isScreenSharingRef.current) {
      screenShareBusyRef.current = true;
      try {
        await stopScreenShare();
      } finally {
        screenShareBusyRef.current = false;
      }
      return;
    }

    // Screen sharing requires an active video call (user must switch from audio to video first).
    if (active.type !== "VIDEO") {
      updateCall({
        ...active,
        error: "Switch to a video call first to share your screen.",
      });
      setTimeout(() => {
        if (callRef.current?.id === active.id) {
          updateCall({ ...callRef.current, error: undefined });
        }
      }, 3200);
      return;
    }

    if (active.isPreview) {
      isScreenSharingRef.current = true;
      setIsScreenSharing(true);
      setGroupParticipants((list) =>
        list.map((p) => (p.isLocal ? { ...p, hasScreenShare: true } : p)),
      );
      return;
    }

    if (Platform.OS === "ios") {
      updateCall({
        ...active,
        error:
          "Sharing your screen from iOS is coming soon. You can still view shared screens.",
      });
      setTimeout(() => {
        if (callRef.current?.id === active.id) {
          updateCall({ ...callRef.current, error: undefined });
        }
      }, 3600);
      return;
    }

    screenShareBusyRef.current = true;
    try {
      // 1. LiveKit Group / Multi-Party Call path
      const room = groupRoomRef.current;
      if (room) {
        const pub = await room.localParticipant.setScreenShareEnabled(true);
        const published = Boolean(
          pub?.track ||
            room.localParticipant.getTrackPublication(Track.Source.ScreenShare)
              ?.track,
        );
        if (published) {
          isScreenSharingRef.current = true;
          setIsScreenSharing(true);
          const mediaTrack = pub?.track?.mediaStreamTrack;
          if (mediaTrack) {
            mediaTrack.onended = () => {
              void stopScreenShare();
            };
          }
          syncGroupRoom(room);
        }
        return;
      }

      // 2. 1-on-1 WebRTC Call path (both Video and Voice calls)
      const peer = peerRef.current;
      const mediaDevices = (globalThis as any).navigator?.mediaDevices;
      if (!peer || !mediaDevices?.getDisplayMedia) {
        throw new Error("Screen sharing is not available on this device.");
      }

      const displayStream =
        Platform.OS === "web"
          ? await mediaDevices.getDisplayMedia({ video: true, audio: false })
          : await mediaDevices.getDisplayMedia();
      const screenTrack = displayStream?.getVideoTracks?.()?.[0];
      if (!screenTrack) {
        throw new Error("Could not capture your screen.");
      }

      screenStreamRef.current = displayStream;
      const senders = peer.getSenders?.() ?? [];
      let videoSender =
        savedVideoSenderRef.current ??
        senders.find((s: any) => s?.track?.kind === "video") ??
        senders.find((s: any) => s?.track == null && savedVideoSenderRef.current === s);

      if (videoSender && typeof videoSender.replaceTrack === "function") {
        savedVideoSenderRef.current = videoSender;
        savedCameraTrackRef.current =
          localRef.current?.getVideoTracks?.()?.[0] ?? videoSender.track ?? null;
        await videoSender.replaceTrack(screenTrack);
      } else {
        // Voice-only 1-on-1 call: add screen video track and renegotiate cleanly over the existing signal channel.
        savedCameraTrackRef.current = null;
        videoSender = peer.addTrack(screenTrack, displayStream);
        savedVideoSenderRef.current = videoSender;
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        await sendSignal(active.id, {
          type: "renegotiate_offer",
          description: peer.localDescription,
        });
      }

      screenTrack.onended = () => {
        void stopScreenShare();
      };

      isScreenSharingRef.current = true;
      setIsScreenSharing(true);
      setScreenShareStream(displayStream);
      void sendSignal(active.id, { type: "screen_share", active: true }).catch(
        () => {},
      );
    } catch (error) {
      // Dismissing the Android/Browser "Share screen" permission prompt is a normal user cancel.
      const msg = error instanceof Error ? error.message : "";
      const isUserCancel =
        /cancel|denied|permission|aborted|notallowederror/i.test(msg);
      if (!isUserCancel && callRef.current?.id === active.id) {
        updateCall({
          ...callRef.current,
          error: msg || "Could not start screen sharing.",
        });
        setTimeout(() => {
          if (callRef.current?.id === active.id) {
            updateCall({ ...callRef.current, error: undefined });
          }
        }, 3600);
      }
    } finally {
      screenShareBusyRef.current = false;
    }
  }, [sendSignal, stopScreenShare, syncGroupRoom, updateCall]);

  const toggleSpeaker = useCallback(async () => {
    const next = !speakerEnabled;
    setSpeakerEnabled(next);
    await applyAudioRoute(next);
  }, [speakerEnabled]);

  const flipCamera = useCallback(async () => {
    if (flippingRef.current || isScreenSharingRef.current) return;
    flippingRef.current = true;
    const nextFacing: CameraFacingMode =
      facingRef.current === "user" ? "environment" : "user";

    try {
      if (callRef.current?.isPreview) {
        facingRef.current = nextFacing;
        setFacingMode(nextFacing);
        return;
      }

      // 1. LiveKit Group / Multi-Party Call path
      const room = groupRoomRef.current;
      if (room) {
        const pub = room.localParticipant.getTrackPublication(
          Track.Source.Camera,
        );
        const videoTrack = pub?.track as LocalVideoTrack | undefined;
        if (!videoTrack) return;
        try {
          await videoTrack.restartTrack({ facingMode: nextFacing });
        } catch {
          await room.localParticipant.setCameraEnabled(false);
          await room.localParticipant.setCameraEnabled(true, {
            facingMode: nextFacing,
          });
        }
        facingRef.current = nextFacing;
        setFacingMode(nextFacing);
        syncGroupRoom(room);
        return;
      }

      // 2. 1-on-1 WebRTC Call path
      const stream = localRef.current;
      const oldTrack = stream?.getVideoTracks?.()[0];
      if (!stream || !oldTrack) return;

      let switched = false;

      // Attempt A: Clean single-constraint applyConstraints (avoids stale front-camera resolution bug).
      if (Platform.OS !== "web" && typeof oldTrack.applyConstraints === "function") {
        try {
          await oldTrack.applyConstraints({ facingMode: nextFacing });
          const appliedFacing = oldTrack.getSettings?.()?.facingMode;
          if (!appliedFacing || appliedFacing === nextFacing) {
            switched = true;
          }
        } catch {
          switched = false;
        }
      }

      // Attempt B: Re-acquire fresh video track with nextFacing and swap via RTCRtpSender.replaceTrack().
      if (!switched) {
        const mediaDevices = (globalThis as any).navigator?.mediaDevices;
        if (mediaDevices?.getUserMedia) {
          let freshStream: any = null;
          try {
            freshStream = await mediaDevices.getUserMedia({
              audio: false,
              video: { facingMode: { exact: nextFacing } },
            });
          } catch {
            freshStream = await mediaDevices
              .getUserMedia({
                audio: false,
                video: { facingMode: nextFacing },
              })
              .catch(() => null);
          }
          const newTrack = freshStream?.getVideoTracks?.()[0];
          if (newTrack) {
            newTrack.enabled = cameraEnabled;
            const senders = peerRef.current?.getSenders?.() ?? [];
            const videoSender = senders.find(
              (s: any) => s?.track?.kind === "video",
            );
            if (videoSender && typeof videoSender.replaceTrack === "function") {
              await videoSender.replaceTrack(newTrack);
            }
            const audioTracks = stream.getAudioTracks?.() ?? [];
            const MediaStreamClass = (globalThis as any).MediaStream;
            const nextStream = MediaStreamClass
              ? new MediaStreamClass([...audioTracks, newTrack])
              : freshStream;
            try {
              oldTrack.stop();
            } catch {}
            localRef.current = nextStream;
            setLocalStream(nextStream);
            switched = true;
          }
        }
      }

      if (switched) {
        facingRef.current = nextFacing;
        setFacingMode(nextFacing);
      }
    } catch (err) {
      console.warn("Camera flip failed:", err);
    } finally {
      flippingRef.current = false;
    }
  }, [cameraEnabled, syncGroupRoom]);

  const socketHandlersRef = useRef({
    cleanup,
    handleSignal,
    resendOfferAndCandidates,
    sendSignal,
    transition,
    updateCall,
  });
  socketHandlersRef.current = {
    cleanup,
    handleSignal,
    resendOfferAndCandidates,
    sendSignal,
    transition,
    updateCall,
  };

  // Sync active 1-on-1 call status from server in case a socket event was missed during a network switch.
  const syncActiveCallStatus = useCallback(async () => {
    const current = callRef.current;
    if (
      !current ||
      current.isGroup ||
      current.isPreview ||
      current.id.startsWith("group-") ||
      current.id.startsWith("preview-")
    ) {
      return;
    }
    try {
      const latest = await api.get<ChatCall & { service?: string }>(
        `/api/v1/chat/calls/${current.id}`,
      );
      const active = callRef.current;
      if (!active || active.id !== latest.id || active.isGroup) return;
      if (
        ["REJECTED", "MISSED", "ENDED", "CANCELLED"].includes(latest.status)
      ) {
        void untrackPendingCallId(latest.id);
        if (latest.status === "MISSED") {
          void chatRef.current
            .logCall(latest.conversationId, latest.type, "MISSED")
            .catch(() => {});
        }
        await socketHandlersRef.current.cleanup();
        socketHandlersRef.current.updateCall(null);
      } else if (latest.status === "ACCEPTED" && active.status !== "ACCEPTED") {
        socketHandlersRef.current.updateCall({ ...active, status: "ACCEPTED" });
        if (active.direction === "outgoing") {
          void socketHandlersRef.current.resendOfferAndCandidates(active.id);
        }
      }
    } catch {
      // Ignore transient polling errors.
    }
  }, []);

  useEffect(() => {
    if (!user || user.isDemo) return;
    let cancelled = false;
    void getToken().then((token) => {
      if (cancelled || !token) return;
      const socket = io(API_BASE, {
        path: "/socket.io",
        transports: ["websocket"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 600,
        reconnectionDelayMax: 4000,
        timeout: 8000,
        auth: { token },
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        void syncActiveCallStatus();
      });

      socket.on("connect_error", () => {
        // Refresh JWT on reconnect in case the previous access token expired.
        void getToken()
          .then((fresh) => {
            if (fresh && socketRef.current === socket) {
              socket.auth = { token: fresh };
            }
          })
          .catch(() => {});
      });

      socket.on(
        "chat:call:incoming",
        (incoming: ChatCall & { service?: CallService }) => {
          if (!isSupportedCallService(incoming.service)) return;
          const latestChat = chatRef.current;
          const handlers = socketHandlersRef.current;
          const conversation = latestChat.getConversation(
            incoming.conversationId,
          );
          const contact =
            (conversation
              ? latestChat.getContact(conversation.contactId)
              : undefined) ?? latestChat.getContact(incoming.callerId);
          if (callRef.current) {
            void handlers.transition(incoming.id, "REJECTED").catch(() => {});
            return;
          }
          const service: CallService =
            incoming.service === "FINDLOVE" ? "FINDLOVE" : "EVENTIS";
          const fallbackName =
            service === "FINDLOVE" ? "FindLove match" : "Eventis contact";
          handlers.updateCall({
            ...incoming,
            service,
            direction: "incoming",
            peerName: contact?.name || fallbackName,
            peerAvatar: contact?.avatarUrl,
            peerRinging: true,
          });
          // When phone is locked/backgrounded (and native iOS CallKit isn't already showing the system call screen),
          // fire a MAX-priority lock-screen incoming-call notification with Answer / Decline buttons.
          if (
            AppState.currentState !== "active" &&
            !(Platform.OS === "ios" && isNativeCallRingAvailable)
          ) {
            activeIncomingNotifCallIdRef.current = incoming.id;
            void presentIncomingCallNotification({
              callId: incoming.id,
              conversationId: incoming.conversationId,
              callerName: contact?.name || fallbackName,
              callType: incoming.type,
              isGroup: false,
              userId: user.id,
            });
          }
          // Acknowledge receipt to the caller so their screen transitions from "Calling…" to "Ringing…".
          void handlers
            .sendSignal(incoming.id, { type: "ringing" })
            .catch(() => {});
        },
      );

      // Ring the user immediately when someone invites them to a group/multi-party call,
      // and stop ringing immediately if the call ends before they answer.
      socket.on(
        "chat:message:new",
        (payload: {
          id?: string;
          conversationId?: string;
          senderId?: string;
          content?: string | null;
        }) => {
          const ended = parseGroupCallEnded(payload?.content);
          if (ended) {
            markRoomEndedLocally(ended.roomName);
            const current = callRef.current;
            if (
              current?.isGroup &&
              current.roomName === ended.roomName &&
              current.status === "RINGING"
            ) {
              void dismissIncomingCallNotification(current.id);
              socketHandlersRef.current.updateCall(null);
              void socketHandlersRef.current.cleanup();
            }
            return;
          }
          if (callRef.current) return;
          if (!payload?.conversationId || payload.senderId === user.id) return;
          const invite = parseGroupCallInvite(payload.content);
          if (!invite || endedRoomsRef.current.has(invite.roomName)) return;
          const latestChat = chatRef.current;
          const conversation = latestChat.getConversation(
            payload.conversationId,
          );
          const sender = payload.senderId
            ? latestChat.getContact(payload.senderId)
            : undefined;
          const isGroupConv = Boolean(conversation?.isGroup);
          const title = isGroupConv
            ? conversation?.title || "Group call"
            : sender?.name || "Group call";
          const avatar = isGroupConv
            ? conversation?.avatarUrl
            : sender?.avatarUrl;
          const groupCallId = `group-${invite.roomName}`;
          socketHandlersRef.current.updateCall({
            id: groupCallId,
            conversationId: payload.conversationId,
            callerId: payload.senderId || "",
            type: invite.type,
            status: "RINGING",
            startedAt: new Date().toISOString(),
            service: "EVENTIS",
            direction: "incoming",
            peerName: title,
            peerAvatar: avatar,
            isGroup: true,
            roomName: invite.roomName,
            peerRinging: true,
          });
          if (
            AppState.currentState !== "active" &&
            !(Platform.OS === "ios" && isNativeCallRingAvailable)
          ) {
            activeIncomingNotifCallIdRef.current = groupCallId;
            void presentIncomingCallNotification({
              callId: groupCallId,
              conversationId: payload.conversationId,
              callerName: title,
              callType: invite.type,
              isGroup: true,
              roomName: invite.roomName,
              userId: user.id,
            });
          }
        },
      );

      socket.on(
        "chat:call:signal",
        (payload: {
          callId: string;
          service?: string;
          signal: Record<string, any>;
        }) => {
          if (!isSupportedCallService(payload.service)) return;
          if (callRef.current?.id !== payload.callId) return;
          void socketHandlersRef.current.handleSignal(payload.signal).catch(() =>
            socketHandlersRef.current.updateCall(
              callRef.current
                ? {
                    ...callRef.current,
                    error: "Couldn’t connect the call. Please try again.",
                  }
                : null,
            ),
          );
        },
      );

      socket.on(
        "chat:call:updated",
        (updated: ChatCall & { service?: string }) => {
          if (!isSupportedCallService(updated.service)) return;
          const current = callRef.current;
          if (!current || current.id !== updated.id || current.isGroup) return;
          const handlers = socketHandlersRef.current;
          handlers.updateCall({ ...current, status: updated.status });
          if (updated.status === "ACCEPTED" && current.direction === "outgoing") {
            // Re-send offer + ICE candidates if callee answered after initial offer (e.g. push notification).
            void handlers.resendOfferAndCandidates(current.id);
          }
          if (
            ["REJECTED", "MISSED", "ENDED", "CANCELLED"].includes(
              updated.status,
            )
          ) {
            void dismissIncomingCallNotification(updated.id);
            void untrackPendingCallId(updated.id);
            if (updated.status === "MISSED") {
              void chatRef.current
                .logCall(updated.conversationId, updated.type, "MISSED")
                .catch(() => {});
            }
            void handlers.cleanup().finally(() => handlers.updateCall(null));
          }
        },
      );
    });
    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [syncActiveCallStatus, user?.id, user?.isDemo]);

  // Lightweight fallback sync while a 1-on-1 call is ringing or connecting so missed socket updates never stall a phone.
  useEffect(() => {
    if (
      !call ||
      call.isGroup ||
      call.isPreview ||
      (call.status !== "RINGING" && call.connectionState !== "connecting")
    ) {
      return;
    }
    const timer = setInterval(() => {
      void syncActiveCallStatus();
    }, CALL_STATUS_SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [call?.id, call?.isGroup, call?.isPreview, call?.status, call?.connectionState, syncActiveCallStatus]);

  const callNotificationActionsRef = useRef({ acceptCall, finish });
  callNotificationActionsRef.current = { acceptCall, finish };

  const presentIncomingCallFromPush = useCallback(
    async (callId: string, autoAccept = false) => {
      if (!user || user.isDemo) return;
      if (callRef.current) {
        if (
          autoAccept &&
          callRef.current.id === callId &&
          callRef.current.direction === "incoming" &&
          callRef.current.status === "RINGING"
        ) {
          void callNotificationActionsRef.current.acceptCall();
        }
        return;
      }
      if (callId.startsWith("group-")) return;
      try {
        const latest = await api.get<ChatCall & { service?: CallService }>(
          `/api/v1/chat/calls/${callId}`,
        );
        if (!isSupportedCallService(latest.service)) return;
        if (latest.status !== "RINGING") return;
        const conversation = chat.getConversation(latest.conversationId);
        const contact =
          (conversation ? chat.getContact(conversation.contactId) : undefined) ??
          chat.getContact(latest.callerId);
        const service: CallService =
          latest.service === "FINDLOVE" ? "FINDLOVE" : "EVENTIS";
        const fallbackName =
          service === "FINDLOVE" ? "FindLove match" : "Eventis contact";
        updateCall({
          ...latest,
          status: autoAccept ? "ACCEPTED" : latest.status,
          ...(autoAccept ? { connectionState: "connecting" as const } : {}),
          service,
          direction: "incoming",
          peerName: contact?.name || fallbackName,
          peerAvatar: contact?.avatarUrl,
          peerRinging: !autoAccept,
        });
        if (!autoAccept) {
          void sendSignal(latest.id, { type: "ringing" }).catch(() => {});
        }
        if (autoAccept) {
          void callNotificationActionsRef.current.acceptCall();
        }
      } catch {
        // The call may already have ended by the time the notification was tapped.
      }
    },
    [chat, sendSignal, updateCall, user],
  );

  useEffect(() => {
    if (Platform.OS === "web") return;
    const handledKeys = new Set<string>();
    const handle = (
      response: Notifications.NotificationResponse | null | undefined,
    ) => {
      const id = response?.notification?.request?.identifier;
      const actionId = response?.actionIdentifier ?? "";
      const key = `${id}:${actionId}`;
      if (!id || handledKeys.has(key)) return;
      handledKeys.add(key);
      const data = response?.notification?.request?.content?.data as
        | {
            type?: string;
            callId?: string;
            conversationId?: string;
            callType?: "VOICE" | "VIDEO";
            isGroup?: boolean;
            roomName?: string;
          }
        | undefined;
      if (data?.type !== "incoming_call" || !data.callId) return;

      void dismissIncomingCallNotification(data.callId);

      // Lock-screen Decline button: stop live ringing immediately if app is alive in memory.
      if (actionId === NOTIFICATION_ACTIONS.DECLINE_CALL) {
        if (callRef.current?.id === data.callId) {
          void callNotificationActionsRef.current.finish("REJECTED");
        }
        return;
      }

      const wantsAutoAccept = actionId === NOTIFICATION_ACTIONS.ANSWER_CALL;

      // Group call invite tapped / answered from lock screen while app was warm
      if (
        data.isGroup &&
        data.roomName &&
        data.conversationId &&
        !callRef.current
      ) {
        const conv = chatRef.current.getConversation(data.conversationId);
        updateCall({
          id: data.callId,
          conversationId: data.conversationId,
          callerId: "",
          type: data.callType === "VIDEO" ? "VIDEO" : "VOICE",
          status: wantsAutoAccept ? "ACCEPTED" : "RINGING",
          ...(wantsAutoAccept ? { connectionState: "connecting" as const } : {}),
          startedAt: new Date().toISOString(),
          service: "EVENTIS",
          direction: "incoming",
          peerName: conv?.title || "Group call",
          peerAvatar: conv?.avatarUrl,
          isGroup: true,
          roomName: data.roomName,
          peerRinging: !wantsAutoAccept,
        });
        if (wantsAutoAccept) {
          void callNotificationActionsRef.current.acceptCall();
        }
        return;
      }

      void presentIncomingCallFromPush(data.callId, wantsAutoAccept);
    };
    void Notifications.getLastNotificationResponseAsync()
      .then(handle)
      .catch(() => {});
    const subscription =
      Notifications.addNotificationResponseReceivedListener(handle);
    return () => subscription.remove();
  }, [presentIncomingCallFromPush, updateCall]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        // Ensure signaling socket is connected after waking from background and sync any active call.
        const socket = socketRef.current;
        if (socket && !socket.connected) {
          void getToken()
            .then((fresh) => {
              if (fresh && socketRef.current === socket) {
                socket.auth = { token: fresh };
              }
              if (socketRef.current === socket && !socket.connected) {
                socket.connect();
              }
            })
            .catch(() => {});
        }
        void syncActiveCallStatus();
        return;
      }
      if (
        callRef.current &&
        !callRef.current.isGroup &&
        peerRef.current?.connectionState === "failed"
      ) {
        void finish("ENDED");
      }
    });
    return () => subscription.remove();
  }, [finish, syncActiveCallStatus]);

  // Wire native iOS CallKit Answer / Decline actions back into CallContext.
  useEffect(() => {
    if (!isNativeCallRingAvailable || Platform.OS !== "ios") return;

    const answerSub = addCallKitListener("onAnswer", ({ uuid }) => {
      const active = callRef.current;
      if (
        !active ||
        active.direction !== "incoming" ||
        active.status !== "RINGING"
      ) {
        return;
      }
      if (
        callKitUuidRef.current &&
        uuid &&
        callKitUuidRef.current.toLowerCase() !== uuid.toLowerCase()
      ) {
        return;
      }
      callKitAnsweredByNativeRef.current = true;
      void acceptCall();
    });

    const declineSub = addCallKitListener("onDecline", ({ uuid }) => {
      const active = callRef.current;
      if (
        callKitUuidRef.current &&
        uuid &&
        callKitUuidRef.current.toLowerCase() !== uuid.toLowerCase()
      ) {
        return;
      }
      callKitCallIdRef.current = null;
      callKitUuidRef.current = null;
      callKitAnsweredByNativeRef.current = false;
      if (!active) return;
      void finish(active.status === "RINGING" ? "REJECTED" : "ENDED");
    });

    return () => {
      answerSub.remove();
      declineSub.remove();
    };
  }, [acceptCall, finish]);

  // Clean up any stale pending/ringing calls left over from an unexpected app termination.
  useEffect(() => {
    if (!user || user.isDemo) return;
    void cleanupStalePendingCalls(callRef.current?.id);
  }, [user]);

  // Automatically stop unanswered ringing calls (both outgoing 1-on-1 and incoming group invites) after 45s.
  useEffect(() => {
    if (!call || call.status !== "RINGING" || call.isPreview) return;
    const isOutgoingDirect = call.direction === "outgoing" && !call.isGroup;
    const isIncomingGroup = call.direction === "incoming" && Boolean(call.isGroup);
    if (!isOutgoingDirect && !isIncomingGroup) return;
    const callId = call.id;
    const timer = setTimeout(() => {
      if (
        callRef.current?.id === callId &&
        callRef.current.status === "RINGING"
      ) {
        void finish(isIncomingGroup ? "REJECTED" : "CANCELLED");
      }
    }, OUTGOING_RING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [call, finish]);

  // Ensure any native CallKit / Android ringtone session stops if CallProvider unmounts.
  useEffect(() => {
    return () => {
      const nativeUuid = callKitUuidRef.current;
      callKitCallIdRef.current = null;
      callKitUuidRef.current = null;
      callKitAnsweredByNativeRef.current = false;
      if (nativeUuid || Platform.OS === "android") {
        void endNativeCall(nativeUuid);
      }
    };
  }, []);

  const setPreviewStage = useCallback(
    (stage: "calling" | "ringing" | "incoming" | "connected" | "group") => {
      const active = callRef.current;
      if (!active || !active.isPreview) return;
      clearPreviewTimers();
      if (stage === "calling") {
        setGroupParticipants([]);
        updateCall({
          ...active,
          isGroup: false,
          direction: "outgoing",
          status: "RINGING",
          peerRinging: false,
          connectionState: undefined,
          connectedAt: undefined,
        });
      } else if (stage === "ringing") {
        setGroupParticipants([]);
        updateCall({
          ...active,
          isGroup: false,
          direction: "outgoing",
          status: "RINGING",
          peerRinging: true,
          connectionState: undefined,
          connectedAt: undefined,
        });
      } else if (stage === "incoming") {
        setGroupParticipants([]);
        updateCall({
          ...active,
          isGroup: false,
          direction: "incoming",
          status: "RINGING",
          peerRinging: true,
          connectionState: undefined,
          connectedAt: undefined,
        });
      } else if (stage === "connected") {
        setGroupParticipants([]);
        updateCall({
          ...active,
          isGroup: false,
          direction: "outgoing",
          status: "ACCEPTED",
          connectionState: "connected",
          connectedAt: active.connectedAt ?? Date.now(),
        });
      } else if (stage === "group") {
        updateCall({
          ...active,
          isGroup: true,
          roomName: active.roomName || makeGroupCallRoomName(active.id),
          direction: "outgoing",
          status: "ACCEPTED",
          connectionState: "connected",
          connectedAt: active.connectedAt ?? Date.now(),
        });
        setGroupParticipants([
          {
            id: user?.id ?? "preview-self",
            name: "You",
            avatarUrl: user?.avatarUrl || undefined,
            isLocal: true,
            isSpeaking: false,
            isMuted: muted,
            hasVideo: active.type === "VIDEO" && cameraEnabled,
          },
          {
            id: "preview-peer-1",
            name: active.peerName,
            avatarUrl: active.peerAvatar,
            isLocal: false,
            isSpeaking: true,
            isMuted: false,
            hasVideo: active.type === "VIDEO",
          },
          {
            id: "preview-peer-2",
            name: "Aline",
            isLocal: false,
            isSpeaking: false,
            isMuted: true,
            hasVideo: false,
          },
        ]);
      }
    },
    [
      cameraEnabled,
      clearPreviewTimers,
      muted,
      updateCall,
      user?.avatarUrl,
      user?.id,
    ],
  );

  const canShareScreen =
    Platform.OS === "android" ||
    Platform.OS === "web" ||
    Boolean(call?.isPreview);

  const value = useMemo<CallContextValue>(
    () => ({
      call,
      localStream,
      remoteStream,
      muted,
      cameraEnabled,
      speakerEnabled,
      facingMode,
      isScreenSharing,
      screenShareStream,
      remoteScreenSharing,
      canShareScreen,
      groupRoom,
      groupParticipants,
      groupRevision,
      endedRoomNames,
      invitedNames,
      invitedContacts,
      startCall,
      startGroupCall,
      joinGroupCall,
      addParticipantToCall,
      acceptCall,
      rejectCall: () => finish("REJECTED"),
      endCall: () =>
        finish(
          call?.direction === "outgoing" && call.status === "RINGING"
            ? "CANCELLED"
            : "ENDED",
        ),
      toggleMute,
      toggleCamera,
      toggleSpeaker,
      flipCamera,
      toggleScreenShare,
      stopScreenShare,
      setPreviewStage: IS_EXPO_GO ? setPreviewStage : undefined,
    }),
    [
      acceptCall,
      addParticipantToCall,
      call,
      cameraEnabled,
      canShareScreen,
      facingMode,
      finish,
      flipCamera,
      groupParticipants,
      groupRevision,
      groupRoom,
      endedRoomNames,
      invitedContacts,
      invitedNames,
      isScreenSharing,
      joinGroupCall,
      localStream,
      muted,
      remoteScreenSharing,
      remoteStream,
      screenShareStream,
      setPreviewStage,
      speakerEnabled,
      startCall,
      startGroupCall,
      stopScreenShare,
      toggleCamera,
      toggleMute,
      toggleScreenShare,
      toggleSpeaker,
    ],
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      <CallOverlay {...value} />
    </CallContext.Provider>
  );
}

export function useCall() {
  const value = useContext(CallContext);
  if (!value) throw new Error("useCall must be used within CallProvider");
  return value;
}
