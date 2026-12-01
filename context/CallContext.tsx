import { setAudioModeAsync } from "expo-audio";
import * as Notifications from "expo-notifications";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, NativeModules, Platform } from "react-native";
import { CallOverlay } from "@/components/CallOverlay";
import { io, type Socket } from "socket.io-client";
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useCallTones, type CallToneMode } from "@/hooks/useCallTones";
import { mediaUnavailableReason, prepareLiveMedia, stopLiveMedia } from "@/services/liveMedia";
import { API_BASE, api, getToken } from "@/utils/apiClient";

type CallStatus = "RINGING" | "ACCEPTED" | "REJECTED" | "MISSED" | "ENDED" | "CANCELLED";
export type CallService = "EVENTIS" | "FINDLOVE";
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
  /** True once the callee's device actually received the call and acknowledged ringing. */
  peerRinging?: boolean;
  connectedAt?: number;
  error?: string;
  connectionState?: "connecting" | "connected" | "failed";
};
export type StartCallOptions = {
  avatarUrl?: string;
  service?: CallService;
};
export type CallContextValue = {
  call: ActiveCall | null;
  localStream: any;
  remoteStream: any;
  muted: boolean;
  cameraEnabled: boolean;
  speakerEnabled: boolean;
  startCall: (conversationId: string, type: "VOICE" | "VIDEO", peerName: string, options?: StartCallOptions) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => Promise<void>;
  toggleSpeaker: () => Promise<void>;
  flipCamera: () => Promise<void>;
};

const CallContext = createContext<CallContextValue | null>(null);
const DEFAULT_ICE = [{ urls: "stun:stun.l.google.com:19302" }];
const isSupportedCallService = (service?: string) => !service || service === "EVENTIS" || service === "FINDLOVE";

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
      await sdk.AudioSession.selectAudioOutput(useSpeaker ? "speaker" : "earpiece");
    }
  } catch {
    // LiveKit AudioSession may not expose selectAudioOutput on all platforms.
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
  const socketRef = useRef<Socket | null>(null);
  const callRef = useRef<ActiveCall | null>(null);
  const peerRef = useRef<any>(null);
  const localRef = useRef<any>(null);
  const remoteRef = useRef<any>(null);
  const pendingSignals = useRef<Record<string, any>[]>([]);

  const updateCall = useCallback((next: ActiveCall | null) => {
    callRef.current = next;
    setCall(next);
  }, []);

  // Compute live tone mode for incoming ringtone vs outgoing calling/ringing ringback.
  const toneMode: CallToneMode = useMemo(() => {
    if (!call || call.status !== "RINGING") return "none";
    if (call.direction === "incoming") return "incoming";
    return call.peerRinging ? "ringing" : "calling";
  }, [call]);

  useCallTones(toneMode, speakerEnabled);

  // Ensure Android has a high-priority incoming calls notification channel with default phone ring/alert sound.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    void Notifications.setNotificationChannelAsync("incoming_calls", {
      name: "Incoming Calls",
      importance: Notifications.AndroidImportance.MAX,
      sound: "default",
      vibrationPattern: [0, 650, 850, 650],
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
    }).catch(() => {});
  }, []);

  const sendSignal = useCallback(async (callId: string, signal: Record<string, unknown>) => {
    const socket = socketRef.current;
    if (!socket) throw new Error("Call connection is starting. Please try again in a moment.");
    if (!socket.connected) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Could not connect to Eventis calling. Check your internet and try again.")), 10000);
        socket.once("connect", () => { clearTimeout(timeout); resolve(); });
        socket.once("connect_error", () => { clearTimeout(timeout); reject(new Error("Could not connect to Eventis calling. Check your internet and try again.")); });
      });
    }
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("The call took too long to connect. Try again.")), 8000);
      socket.emit("chat:call:signal", { callId, signal }, (result: any) => {
        clearTimeout(timeout);
        if (result?.ok) resolve();
        else reject(new Error("Could not connect the call. Try again."));
      });
    });
  }, []);

  const handleSignal = useCallback(async (signal: Record<string, any>) => {
    const active = callRef.current;
    if (!active) return;

    // Peer's device confirmed receipt of the incoming call -> flip outgoing UI from "Calling…" to "Ringing…".
    if (signal.type === "ringing" && active.direction === "outgoing" && active.status === "RINGING") {
      if (!active.peerRinging) {
        updateCall({ ...active, peerRinging: true });
      }
      return;
    }

    const peer = peerRef.current;
    if (!peer) {
      pendingSignals.current.push(signal);
      return;
    }
    if (signal.type === "offer" && active.direction === "incoming" && active.status === "ACCEPTED") {
      await peer.setRemoteDescription(signal.description);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendSignal(active.id, { type: "answer", description: peer.localDescription });
      for (const item of pendingSignals.current.splice(0)) await handleSignal(item);
      return;
    }
    if (signal.type === "answer" && active.direction === "outgoing") {
      await peer.setRemoteDescription(signal.description);
      for (const item of pendingSignals.current.splice(0)) await handleSignal(item);
      return;
    }
    if (signal.type === "candidate" && signal.candidate) {
      if (!peer.remoteDescription) pendingSignals.current.push(signal);
      else await peer.addIceCandidate(signal.candidate);
    }
  }, [sendSignal, updateCall]);

  const connectPeer = useCallback(async (active: ActiveCall, makeOffer: boolean) => {
    updateCall({ ...active, connectionState: "connecting" });
    await prepareLiveMedia();
    const mediaDevices = (globalThis as any).navigator?.mediaDevices;
    if (!mediaDevices?.getUserMedia) throw new Error("This device does not support in-app calls. Install the Eventis app and allow microphone access.");
    const stream = await mediaDevices.getUserMedia({ audio: true, video: active.type === "VIDEO" }).catch(() => {
      throw new Error(active.type === "VIDEO"
        ? "Check that Eventis can use your microphone and camera, then try again."
        : "Check that Eventis can use your microphone, then try again.");
    });
    localRef.current = stream;
    setLocalStream(stream);
    const Peer = (globalThis as any).RTCPeerConnection;
    if (!Peer) throw new Error("Update Eventis to make calls on this device.");
    const relay = await api.get<{ iceServers?: any[] }>("/api/v1/chat/calls/ice-servers").catch(() => ({ iceServers: DEFAULT_ICE }));
    const peer = new Peer({ iceServers: relay.iceServers?.length ? relay.iceServers : DEFAULT_ICE });
    peerRef.current = peer;
    const MediaStreamClass = (globalThis as any).MediaStream;
    const remote = MediaStreamClass ? new MediaStreamClass() : null;
    remoteRef.current = remote;
    for (const track of stream.getTracks()) peer.addTrack(track, stream);
    peer.ontrack = (event: any) => {
      const incoming = event.streams?.[0];
      if (incoming) {
        remoteRef.current = incoming;
        setRemoteStream(incoming);
      } else if (remoteRef.current) {
        remoteRef.current.addTrack(event.track);
        setRemoteStream(remoteRef.current);
      }
    };
    peer.onicecandidate = (event: any) => {
      if (event.candidate) void sendSignal(active.id, { type: "candidate", candidate: event.candidate.toJSON?.() ?? event.candidate }).catch(() => {});
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") {
        updateCall(callRef.current ? { ...callRef.current, connectionState: "connected", connectedAt: callRef.current.connectedAt ?? Date.now(), error: undefined } : null);
      }
      if (["failed", "disconnected"].includes(peer.connectionState)) {
        updateCall(callRef.current ? { ...callRef.current, connectionState: "failed", error: "Connection lost. Check your internet connection." } : null);
      }
    };
    if (makeOffer) {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await sendSignal(active.id, { type: "offer", description: peer.localDescription });
    } else {
      for (const item of pendingSignals.current.splice(0)) await handleSignal(item);
    }
  }, [handleSignal, sendSignal, updateCall]);

  const cleanup = useCallback(async () => {
    peerRef.current?.close?.();
    peerRef.current = null;
    for (const track of localRef.current?.getTracks?.() ?? []) track.stop();
    localRef.current = null;
    remoteRef.current = null;
    pendingSignals.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraEnabled(true);
    setSpeakerEnabled(false);
    await stopLiveMedia().catch(() => {});
  }, []);

  const transition = useCallback(async (callId: string, status: string) => {
    await api.patch(`/api/v1/chat/calls/${callId}`, { status });
  }, []);

  const finish = useCallback(async (status: "REJECTED" | "CANCELLED" | "ENDED") => {
    const active = callRef.current;
    if (!active) return;
    if (active.direction === "incoming" && status === "REJECTED" && active.status === "RINGING") {
      void chat.logCall(active.conversationId, active.type, "MISSED").catch(() => {});
    }
    updateCall({ ...active, status });
    try { await transition(active.id, status); } finally {
      await cleanup();
      updateCall(null);
    }
  }, [cleanup, transition, updateCall, chat]);

  const startCall = useCallback(async (
    conversationId: string,
    type: "VOICE" | "VIDEO",
    peerName: string,
    options?: StartCallOptions,
  ) => {
    if (!user || user.isDemo) throw new Error("Sign in to make an Eventis call.");
    if (callRef.current) throw new Error("Finish your current call first.");
    const unavailable = mediaUnavailableReason();
    if (unavailable) throw new Error("Calling is unavailable in this version of Eventis. Install the latest app to call.");
    if (Platform.OS === "web" || NativeModules.RNCNetInfo) {
      const { default: NetInfo } = await import("@react-native-community/netinfo");
      const net = await NetInfo.fetch();
      if (net.isConnected === false || net.isInternetReachable === false) {
        throw new Error("No internet connection. Check your network and try again.");
      }
    }
    const defaultSpeaker = type === "VIDEO";
    setSpeakerEnabled(defaultSpeaker);
    try {
      const created = await api.post<ChatCall>("/api/v1/chat/calls", { conversationId, type });
      const active: ActiveCall = {
        ...created,
        direction: "outgoing",
        peerName,
        peerAvatar: options?.avatarUrl,
        service: options?.service ?? created.service ?? "EVENTIS",
        // Starts as "Calling…" until the callee's device acknowledges receipt via { type: "ringing" }.
        peerRinging: false,
      };
      updateCall(active);
      await connectPeer(active, true);
      if (defaultSpeaker) void applyAudioRoute(true);
    } catch (error) {
      const active = callRef.current as ActiveCall | null;
      if (active?.direction === "outgoing") await api.patch(`/api/v1/chat/calls/${active.id}`, { status: "CANCELLED" }).catch(() => {});
      await cleanup();
      updateCall(null);
      throw error;
    }
  }, [cleanup, connectPeer, updateCall, user]);

  const acceptCall = useCallback(async () => {
    const active = callRef.current;
    if (!active || active.direction !== "incoming") return;
    const defaultSpeaker = active.type === "VIDEO";
    setSpeakerEnabled(defaultSpeaker);
    try {
      await transition(active.id, "ACCEPTED");
      const accepted = { ...active, status: "ACCEPTED" as const };
      updateCall(accepted);
      await connectPeer(accepted, false);
      void applyAudioRoute(defaultSpeaker);
      for (const item of pendingSignals.current.splice(0)) await handleSignal(item);
    } catch (error) {
      updateCall({ ...active, error: error instanceof Error ? error.message : "Could not answer the call." });
    }
  }, [connectPeer, handleSignal, transition, updateCall]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    for (const track of localRef.current?.getAudioTracks?.() ?? []) track.enabled = !next;
    setMuted(next);
  }, [muted]);

  const toggleCamera = useCallback(async () => {
    const stream = localRef.current;
    if (!stream) return;
    const track = stream.getVideoTracks?.()[0];
    if (!track) return;
    const next = !cameraEnabled;
    track.enabled = next;
    setCameraEnabled(next);
  }, [cameraEnabled]);

  const toggleSpeaker = useCallback(async () => {
    const next = !speakerEnabled;
    setSpeakerEnabled(next);
    await applyAudioRoute(next);
  }, [speakerEnabled]);

  const flipCamera = useCallback(async () => {
    const stream = localRef.current;
    const track = stream?.getVideoTracks?.()[0];
    if (track && typeof track._switchCamera === "function") {
      try {
        track._switchCamera();
      } catch {
        // Ignore camera flip errors on devices with a single camera.
      }
    }
  }, []);

  useEffect(() => {
    if (!user || user.isDemo) return;
    let cancelled = false;
    void getToken().then((token) => {
      if (cancelled || !token) return;
      const socket = io(API_BASE, { path: "/socket.io", transports: ["websocket"], auth: { token } });
      socketRef.current = socket;
      socket.on("chat:call:incoming", (incoming: ChatCall & { service?: CallService }) => {
        if (!isSupportedCallService(incoming.service)) return;
        const conversation = chat.getConversation(incoming.conversationId);
        const contact =
          (conversation ? chat.getContact(conversation.contactId) : undefined) ??
          chat.getContact(incoming.callerId);
        if (callRef.current) {
          void transition(incoming.id, "REJECTED").catch(() => {});
          return;
        }
        const service: CallService = incoming.service === "FINDLOVE" ? "FINDLOVE" : "EVENTIS";
        const fallbackName = service === "FINDLOVE" ? "FindLove match" : "Eventis contact";
        updateCall({
          ...incoming,
          service,
          direction: "incoming",
          peerName: contact?.name || fallbackName,
          peerAvatar: contact?.avatarUrl,
          peerRinging: true,
        });
        // Acknowledge receipt to the caller so their screen transitions from "Calling…" to "Ringing…".
        void sendSignal(incoming.id, { type: "ringing" }).catch(() => {});
      });
      socket.on("chat:call:signal", (payload: { callId: string; service?: string; signal: Record<string, any> }) => {
        if (!isSupportedCallService(payload.service)) return;
        if (callRef.current?.id !== payload.callId) return;
        void handleSignal(payload.signal).catch(() => updateCall(callRef.current ? { ...callRef.current, error: "Couldn’t connect the call. Please try again." } : null));
      });
      socket.on("chat:call:updated", (updated: ChatCall & { service?: string }) => {
        if (!isSupportedCallService(updated.service)) return;
        const current = callRef.current;
        if (!current || current.id !== updated.id) return;
        updateCall({ ...current, status: updated.status });
        if (["REJECTED", "MISSED", "ENDED", "CANCELLED"].includes(updated.status)) {
          if (updated.status === "MISSED") {
            void chat.logCall(updated.conversationId, updated.type, "MISSED").catch(() => {});
          }
          void cleanup().finally(() => updateCall(null));
        }
      });
    });
    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [chat.getContact, chat.getConversation, cleanup, handleSignal, sendSignal, transition, updateCall, user?.id, user?.isDemo]);

  const presentIncomingCallFromPush = useCallback(async (callId: string) => {
    if (!user || user.isDemo || callRef.current) return;
    try {
      const latest = await api.get<ChatCall & { service?: CallService }>(`/api/v1/chat/calls/${callId}`);
      if (!isSupportedCallService(latest.service)) return;
      if (latest.status !== "RINGING") return;
      const conversation = chat.getConversation(latest.conversationId);
      const contact =
        (conversation ? chat.getContact(conversation.contactId) : undefined) ??
        chat.getContact(latest.callerId);
      const service: CallService = latest.service === "FINDLOVE" ? "FINDLOVE" : "EVENTIS";
      const fallbackName = service === "FINDLOVE" ? "FindLove match" : "Eventis contact";
      updateCall({
        ...latest,
        service,
        direction: "incoming",
        peerName: contact?.name || fallbackName,
        peerAvatar: contact?.avatarUrl,
        peerRinging: true,
      });
      void sendSignal(latest.id, { type: "ringing" }).catch(() => {});
    } catch {
      // The call may already have ended by the time the notification was tapped.
    }
  }, [chat, sendSignal, updateCall, user]);

  useEffect(() => {
    // Push notifications (and this listener) aren't supported on web — calls
    // there rely entirely on the live socket above, same as before.
    if (Platform.OS === "web") return;
    const handledIds = new Set<string>();
    const handle = (response: Notifications.NotificationResponse | null | undefined) => {
      const id = response?.notification?.request?.identifier;
      if (!id || handledIds.has(id)) return;
      handledIds.add(id);
      const data = response?.notification?.request?.content?.data as
        | { type?: string; callId?: string }
        | undefined;
      if (data?.type === "incoming_call" && data.callId) void presentIncomingCallFromPush(data.callId);
    };
    void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => {});
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    return () => subscription.remove();
  }, [presentIncomingCallFromPush]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" && callRef.current && peerRef.current?.connectionState === "failed") void finish("ENDED");
    });
    return () => subscription.remove();
  }, [finish]);

  const value = useMemo<CallContextValue>(() => ({
    call,
    localStream,
    remoteStream,
    muted,
    cameraEnabled,
    speakerEnabled,
    startCall,
    acceptCall,
    rejectCall: () => finish("REJECTED"),
    endCall: () => finish(call?.direction === "outgoing" && call.status === "RINGING" ? "CANCELLED" : "ENDED"),
    toggleMute,
    toggleCamera,
    toggleSpeaker,
    flipCamera,
  }), [acceptCall, call, cameraEnabled, finish, flipCamera, localStream, muted, remoteStream, speakerEnabled, startCall, toggleCamera, toggleMute, toggleSpeaker]);

  return <CallContext.Provider value={value}>{children}<CallOverlay {...value} /></CallContext.Provider>;
}

export function useCall() {
  const value = useContext(CallContext);
  if (!value) throw new Error("useCall must be used within CallProvider");
  return value;
}
