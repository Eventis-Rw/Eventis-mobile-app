import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
import {
  ImageBackground,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { BootstrapIcon } from "@/components/icons/BootstrapIcons";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import type { LiveVoice } from "@/hooks/useLiveBroadcast";
import type { LiveEventReference } from "@/services/liveDirectoryService";
import {
  reduceLive,
  type LiveAction,
  type LiveMode,
  type LivePerson,
  type LiveRoom,
  type LiveState,
} from "@/services/liveState";
import { EVENTIS_WEB_ORIGIN } from "@/utils/openEventisWeb";
import { LiveBroadcastStage } from "./LiveBroadcastStage";
import { LiveCameraPreview } from "./LiveCameraPreview";
import { LiveGuestPreparation } from "./LiveGuestPreparation";
import { LiveMediaControls } from "./LiveMediaControls";
import {
  LiveAvatar,
  LiveButton,
  LiveSheet,
  liveColors as c,
  liveStyles as s,
} from "./LivePrimitives";
import { LiveRoomView } from "./LiveRoomView";

export type LivePreviewPreset =
  | { kind: "studio" }
  | { kind: "guest-prep"; mode: LiveMode }
  | { kind: "room"; role: "host" | "viewer"; mode: LiveMode; crowd?: boolean };

const MOCK_PEOPLE: LivePerson[] = [
  {
    id: "mock_host",
    name: "Kigali Nights",
    avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200",
  },
  {
    id: "mock_aline",
    name: "Aline",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200",
  },
  {
    id: "mock_eric",
    name: "Eric",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200",
  },
  {
    id: "mock_keza",
    name: "Keza",
    avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200",
  },
  {
    id: "mock_jules",
    name: "Jules",
    avatar: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=200",
  },
  {
    id: "mock_joy",
    name: "Joy",
    avatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200",
  },
];

const MOCK_EVENT: LiveEventReference = {
  id: "evt_preview_1",
  title: "Eventis Sound Night 2026",
  image: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=900",
  date: "Sat, Dec 31",
  time: "8:00 PM",
  location: "Main Arena",
  description: "Live performances, guest DJs, and backstage artist Q&A.",
  isPaid: true,
  price: 15000,
  currency: "RWF",
};

const CROWD_NAMES = [
  "Amara", "Cedric", "Diane", "Fabrice", "Grace", "Herve", "Ines", "Jean",
  "Kelia", "Lionel", "Mireille", "Nadia", "Olivier", "Peace", "Quentin",
  "Ritha", "Samuel", "Teta", "Umutoni", "Victor", "Winnie", "Xavier",
  "Yvette", "Zack", "Ange", "Boris", "Chantal", "David", "Elise", "Frank",
  "Gisele", "Honore", "Iradukunda", "Junior", "Karen", "Lydie", "Moise",
  "Nelly", "Oscar", "Patrick", "Queen", "Roger", "Sonia", "Thierry",
];

function buildCrowdListeners(): LivePerson[] {
  return CROWD_NAMES.map((name, i) => ({
    id: `crowd_user_${i}`,
    name,
    ...(i < MOCK_PEOPLE.length ? { avatar: MOCK_PEOPLE[i].avatar } : {}),
  }));
}

function buildInitialState(
  role: "host" | "viewer",
  mode: LiveMode,
  viewerPerson: LivePerson,
  overrides?: {
    title?: string;
    chatEnabled?: boolean;
    withEvent?: boolean;
    joinedGuest?: boolean;
    crowd?: boolean;
  },
): { state: LiveState; me: LivePerson; linkedEvent?: LiveEventReference } {
  const now = Date.now();
  const isHost = role === "host";
  const hostPerson: LivePerson = isHost ? viewerPerson : MOCK_PEOPLE[0];
  const me: LivePerson = viewerPerson;
  const crowdPeople = overrides?.crowd ? buildCrowdListeners() : [];
  const guests: LivePerson[] =
    mode === "voice"
      ? overrides?.crowd
        ? [
            MOCK_PEOPLE[1],
            MOCK_PEOPLE[2],
            MOCK_PEOPLE[3],
            MOCK_PEOPLE[4],
            MOCK_PEOPLE[5],
            crowdPeople[0],
            crowdPeople[1],
          ]
        : [MOCK_PEOPLE[1], MOCK_PEOPLE[2], MOCK_PEOPLE[3]]
      : overrides?.joinedGuest
        ? [viewerPerson]
        : [];
  const audience: LivePerson[] = overrides?.crowd
    ? [
        ...guests,
        ...crowdPeople.slice(2),
        ...(isHost ? [] : [viewerPerson]),
      ]
    : [
        MOCK_PEOPLE[1],
        MOCK_PEOPLE[2],
        MOCK_PEOPLE[3],
        MOCK_PEOPLE[4],
        MOCK_PEOPLE[5],
        ...(isHost ? [] : [viewerPerson]),
      ];
  const linkedEvent = overrides?.withEvent === false ? undefined : MOCK_EVENT;

  const room: LiveRoom = {
    id: `preview_${mode}_${role}`,
    host: hostPerson,
    title:
      overrides?.title?.trim() ||
      (mode === "voice"
        ? "Weekend Events & Music Talk"
        : "Backstage Warm-up Live"),
    mode,
    eventId: linkedEvent?.id,
    cover:
      mode === "video"
        ? "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=900"
        : undefined,
    startedAt: now - 4 * 60_000,
    endsAt: now + 30 * 60_000,
    guests,
    requests: isHost ? [MOCK_PEOPLE[5]] : [],
    invitations: isHost || overrides?.joinedGuest ? [] : [viewerPerson],
    audience,
    mutedIds: [],
    blockedIds: [],
    messages: [
      {
        id: "m1",
        person: MOCK_PEOPLE[1],
        text: mode === "voice" ? "Audio sounds super crisp!" : "Sound is fire!",
        at: now - 45_000,
        kind: "chat",
      },
      {
        id: "m2",
        person: MOCK_PEOPLE[2],
        text: "Coming with 3 friends tonight!",
        at: now - 25_000,
        kind: "chat",
      },
      {
        id: "m3",
        person: MOCK_PEOPLE[3],
        text: "sent Spotlight",
        at: now - 12_000,
        kind: "gift",
      },
      {
        id: "m4",
        person: MOCK_PEOPLE[4],
        text: mode === "voice" ? "Love this lineup!" : "Play the next track!",
        at: now - 4_000,
        kind: "chat",
      },
    ],
    chatEnabled: overrides?.chatEnabled ?? true,
    giftsEnabled: true,
    reactions: 142,
  };

  return {
    me,
    linkedEvent,
    state: {
      version: 1,
      rooms: [room],
      wallets: { [me.id]: 1500 },
      transactions: [],
      starts: [],
      queue: [],
    },
  };
}

export function LivePreviewPicker({
  visible,
  onSelect,
  onClose,
}: {
  visible: boolean;
  onSelect: (preset: LivePreviewPreset) => void;
  onClose: () => void;
}) {
  if (!visible) return null;
  const options: {
    label: string;
    sub: string;
    icon:
      | "broadcast"
      | "camera-video-fill"
      | "eye"
      | "soundwave"
      | "people-fill";
    preset: LivePreviewPreset;
  }[] = [
    {
      label: "Go Live Studio · Video & Audio",
      sub: "Full setup screen, mode toggle, event link, access card & 3-2-1 countdown",
      icon: "broadcast",
      preset: { kind: "studio" },
    },
    {
      label: "Video Live · Host (Full View)",
      sub: "Full-screen Live camera, pinned event, tap-to-pin chat & Accept/Put down guests",
      icon: "camera-video-fill",
      preset: { kind: "room", role: "host", mode: "video" },
    },
    {
      label: "Video Live · Viewer (Full View)",
      sub: "Full-screen Live stream, comments, likes, stage invite & Join with Video",
      icon: "eye",
      preset: { kind: "room", role: "viewer", mode: "video" },
    },
    {
      label: "Audio Live · Host view",
      sub: "Multi-speaker audio stage with request banner, host mic & End Live",
      icon: "soundwave",
      preset: { kind: "room", role: "host", mode: "voice" },
    },
    {
      label: "Audio Live · Listener view",
      sub: "Auto-balanced speaker grid, Listeners section, Speaker toggle & stage invite",
      icon: "soundwave",
      preset: { kind: "room", role: "viewer", mode: "voice" },
    },
    {
      label: "Audio Live · 50 Users (Crowd)",
      sub: "8 speakers in a 4-col balanced grid + 42 virtualized listeners below",
      icon: "people-fill",
      preset: { kind: "room", role: "viewer", mode: "voice", crowd: true },
    },
    {
      label: "Guest Stage Preview (Invited)",
      sub: "Co-host camera/mic check screen right after host accepts your request",
      icon: "people-fill",
      preset: { kind: "guest-prep", mode: "video" },
    },
  ];

  return (
    <LiveSheet
      title="Preview All Live Screens (Mock)"
      presentation="modal"
      onClose={onClose}
    >
      <Text style={s.body}>
        Interactive Expo Go mockups covering Go Live setup, Host &amp; Viewer
        rooms, incoming requests, guest stage preview, and ending Live.
      </Text>
      <View style={{ gap: 10 }}>
        {options.map((opt) => (
          <Pressable
            key={opt.label}
            onPress={() => onSelect(opt.preset)}
            style={({ pressed }) => [
              styles.optionCard,
              { opacity: pressed ? 0.78 : 1 },
            ]}
          >
            <View style={styles.optionIcon}>
              <BootstrapIcon name={opt.icon} size={18} color="#0A84FF" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.optionTitle}>{opt.label}</Text>
              <Text style={styles.optionSub}>{opt.sub}</Text>
            </View>
            <BootstrapIcon name="chevron-right" size={16} color="#9CA3AF" />
          </Pressable>
        ))}
      </View>
    </LiveSheet>
  );
}

function MockGoLiveStudio({
  person,
  onStartMockRoom,
  onClose,
}: {
  person: LivePerson;
  onStartMockRoom: (opts: {
    mode: LiveMode;
    title: string;
    chatEnabled: boolean;
    withEvent: boolean;
  }) => void;
  onClose: () => void;
}) {
  const insets = useAppSafeAreaInsets();
  const [mode, setMode] = useState<LiveMode>("video");
  const [facing, setFacing] = useState<"front" | "back">("front");
  const [title, setTitle] = useState("");
  const [chatEnabled, setChatEnabled] = useState(true);
  const [withEvent, setWithEvent] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      setCountdown(null);
      onStartMockRoom({
        mode,
        title: title.trim() || `${person.name}'s Live`,
        chatEnabled,
        withEvent,
      });
      return;
    }
    const timer = setTimeout(
      () => setCountdown((n) => (n === null ? n : n - 1)),
      1000,
    );
    return () => clearTimeout(timer);
  }, [countdown, mode, title, chatEnabled, withEvent, person.name, onStartMockRoom]);

  const canGoLive = countdown === null;

  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      visible
      onRequestClose={() => (countdown !== null ? setCountdown(null) : onClose())}
    >
      <StatusBar style="light" />
      <View style={styles.studioScreen}>
        <View style={StyleSheet.absoluteFill}>
          {mode === "video" && countdown === null ? (
            <LiveCameraPreview
              immersive
              facing={facing}
              onFlip={() => setFacing((f) => (f === "front" ? "back" : "front"))}
              onReadyChange={() => {}}
            />
          ) : mode === "video" ? (
            <View style={{ flex: 1, backgroundColor: "#08080A" }} />
          ) : (
            <LinearGradient
              colors={["#211A0C", "#0F0F13", "#08080A"]}
              style={[styles.voiceCanvas, { paddingTop: insets.top + 64 }]}
            >
              <View style={styles.voiceHaloOuter}>
                <View style={styles.voiceHaloInner}>
                  <LiveAvatar person={person} size={88} />
                </View>
              </View>
              <Text style={styles.voiceName} numberOfLines={1}>
                {person.name}
              </Text>
              <View style={styles.voiceRolePill}>
                <BootstrapIcon name="soundwave" size={13} color="#0A84FF" />
                <Text style={styles.voiceRoleText}>Audio Live</Text>
              </View>
              <Text style={styles.voiceHint} numberOfLines={2}>
                {title.trim() || "Your microphone goes live when you start."}
              </Text>
            </LinearGradient>
          )}
        </View>

        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.75)", "transparent"]}
          style={styles.topShade}
        />

        {/* Header */}
        <View style={[styles.studioHeader, { paddingTop: insets.top + 10 }]}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Exit preview studio"
            style={styles.circleToolBtn}
          >
            <BootstrapIcon name="x-lg" size={17} color="#FFFFFF" />
          </Pressable>

          <View style={styles.modeSwitch}>
            <Pressable
              onPress={() => setMode("video")}
              style={[
                styles.modeTab,
                mode === "video" && styles.modeTabActive,
              ]}
            >
              <BootstrapIcon
                name="camera-video-fill"
                size={14}
                color={mode === "video" ? "#FFF" : "#A5A2B8"}
              />
              <Text
                style={[
                  styles.modeText,
                  mode === "video" && styles.modeTextActive,
                ]}
              >
                Camera
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMode("voice")}
              style={[
                styles.modeTab,
                mode === "voice" && styles.modeTabActive,
              ]}
            >
              <BootstrapIcon
                name="soundwave"
                size={14}
                color={mode === "voice" ? "#FFF" : "#A5A2B8"}
              />
              <Text
                style={[
                  styles.modeText,
                  mode === "voice" && styles.modeTextActive,
                ]}
              >
                Audio
              </Text>
            </Pressable>
          </View>

          {mode === "video" ? (
            <Pressable
              onPress={() =>
                setFacing((f) => (f === "front" ? "back" : "front"))
              }
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              style={styles.circleToolBtn}
            >
              <BootstrapIcon name="arrow-repeat" size={18} color="#FFFFFF" />
            </Pressable>
          ) : (
            <View style={{ width: 42 }} />
          )}
        </View>

        {/* Bottom Studio Controls */}
        <KeyboardAvoidingView
          pointerEvents="box-none"
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
          style={{ flex: 1 }}
        >
          <View style={styles.setupBottom}>
            <LinearGradient
              pointerEvents="none"
              colors={["transparent", "rgba(0,0,0,0.45)", "rgba(0,0,0,0.92)"]}
              locations={[0, 0.35, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.bottomControls,
                { paddingBottom: Math.max(insets.bottom, 22) },
              ]}
            >
              <View style={styles.titleInputWrap}>
                <BootstrapIcon
                  name={mode === "voice" ? "soundwave" : "broadcast"}
                  size={15}
                  color="#0A84FF"
                />
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  placeholder={
                    mode === "voice"
                      ? "Add a topic for your Audio Live…"
                      : "Add a title for your Live…"
                  }
                  placeholderTextColor="rgba(255,255,255,0.52)"
                  maxLength={80}
                  style={styles.titleInput}
                />
              </View>

              <View style={styles.quickRow}>
                <Pressable
                  onPress={() => setWithEvent((v) => !v)}
                  style={[styles.pillTool, withEvent && styles.pillToolActive]}
                >
                  <BootstrapIcon
                    name="calendar-event"
                    size={15}
                    color={withEvent ? "#0A84FF" : "#FFFFFF"}
                  />
                  <Text style={styles.pillToolText} numberOfLines={1}>
                    {withEvent ? MOCK_EVENT.title : "Link Event"}
                  </Text>
                </Pressable>
                {mode === "video" ? (
                  <Pressable
                    onPress={() => setChatEnabled((v) => !v)}
                    style={[styles.pillTool, chatEnabled && styles.pillToolActive]}
                  >
                    <BootstrapIcon
                      name={chatEnabled ? "chat-dots-fill" : "chat-dots"}
                      size={15}
                      color={chatEnabled ? "#0A84FF" : "#A5A2B8"}
                    />
                    <Text style={styles.pillToolText}>
                      {chatEnabled ? "Chat On" : "Chat Off"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <Pressable
                disabled={!canGoLive}
                onPress={() => setCountdown(3)}
                style={({ pressed }) => [
                  styles.goLiveBtn,
                  { opacity: !canGoLive ? 0.45 : pressed ? 0.88 : 1 },
                ]}
              >
                <LinearGradient
                  colors={["#5EAFFF", "#0A84FF"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.goLiveGradient}
                >
                  <BootstrapIcon name="broadcast" size={22} color="#FFFFFF" />
                  <Text style={styles.goLiveText}>Start Live</Text>
                </LinearGradient>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>

        {countdown !== null ? (
          <Pressable
            onPress={() => setCountdown(null)}
            style={styles.countdownOverlay}
          >
            <LinearGradient
              colors={["rgba(8,8,10,0.84)", "rgba(8,8,10,0.96)"]}
              style={StyleSheet.absoluteFill}
            />
            <View style={{ alignItems: "center", gap: 12 }}>
              <BootstrapIcon name="broadcast" size={30} color="#0A84FF" />
              <Text style={styles.countdownNumber}>{countdown || ""}</Text>
              <Text style={styles.countdownSub}>
                Going Live · Tap anywhere to cancel
              </Text>
            </View>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}

export function LivePreviewModal({
  preset,
  person,
  onClose,
}: {
  preset: LivePreviewPreset;
  person: LivePerson;
  onClose: () => void;
}) {
  const [studioRoom, setStudioRoom] = useState<{
    mode: LiveMode;
    title: string;
    chatEnabled: boolean;
    withEvent: boolean;
  } | null>(null);
  const [guestPrepJoined, setGuestPrepJoined] = useState(false);
  const [facing, setFacing] = useState<"front" | "back">("front");

  const effectiveRole: "host" | "viewer" =
    preset.kind === "room"
      ? preset.role
      : preset.kind === "guest-prep"
        ? "viewer"
        : "host";
  const effectiveMode: LiveMode =
    preset.kind === "room"
      ? preset.mode
      : studioRoom?.mode ?? (preset.kind === "guest-prep" ? preset.mode : "video");

  const initial = useMemo(
    () =>
      buildInitialState(effectiveRole, effectiveMode, person, {
        title: studioRoom?.title,
        chatEnabled: studioRoom?.chatEnabled,
        withEvent: studioRoom?.withEvent,
        joinedGuest: preset.kind === "guest-prep" && guestPrepJoined,
        crowd: preset.kind === "room" && !!preset.crowd,
      }),
    [effectiveRole, effectiveMode, person, studioRoom, preset, guestPrepJoined],
  );

  const [state, setState] = useState<LiveState>(initial.state);
  const stateRef = React.useRef<LiveState>(initial.state);
  stateRef.current = state;
  const [closeSignal, setCloseSignal] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(effectiveMode === "video");
  const [speakerOn, setSpeakerOn] = useState(true);
  const [guestPrepOpen, setGuestPrepOpen] = useState(false);
  const [guestOnStage, setGuestOnStage] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    stateRef.current = initial.state;
    setState(initial.state);
    if (preset.kind !== "guest-prep") {
      setCamOn(effectiveMode === "video");
      setMicOn(true);
      setGuestOnStage(false);
    }
    setGuestPrepOpen(false);
    setNotice("");
  }, [initial.state, effectiveMode, preset.kind]);

  // Gently trickle realistic viewer comments & likes during mock preview so
  // the TikTok-style upward chat flow and floating heart stream are visible right away.
  useEffect(() => {
    if (
      (preset.kind === "guest-prep" && !guestPrepJoined) ||
      (preset.kind === "studio" && !studioRoom)
    ) {
      return;
    }
    const sampleLines = [
      "The vibe in here is unmatched!",
      "Greetings from Kigali!",
      "Turn the volume up!",
      "Can I join the stage next?",
      "Best Live tonight!",
      "Just got my ticket for the event!",
    ];
    let idx = 0;
    const chatTimer = setInterval(() => {
      const sender = MOCK_PEOPLE[1 + (idx % (MOCK_PEOPLE.length - 1))];
      const text = sampleLines[idx % sampleLines.length];
      idx += 1;
      setState((prev) => {
        const currentRoom = prev.rooms[0];
        if (!currentRoom || currentRoom.endedAt) return prev;
        if (currentRoom.mode === "voice") {
          return {
            ...prev,
            rooms: [
              {
                ...currentRoom,
                reactions: currentRoom.reactions + 1,
              },
            ],
          };
        }
        const appended = [
          ...currentRoom.messages,
          {
            id: `mock_drip_${Date.now()}_${idx}`,
            person: sender,
            text,
            at: Date.now(),
            kind: "chat" as const,
          },
        ];
        const recent = appended.slice(-40);
        const pinnedMsg = currentRoom.pinnedMessageId
          ? currentRoom.messages.find((m) => m.id === currentRoom.pinnedMessageId)
          : undefined;
        const nextMessages =
          pinnedMsg && !recent.some((m) => m.id === pinnedMsg.id)
            ? [pinnedMsg, ...recent.slice(-39)]
            : recent;
        return {
          ...prev,
          rooms: [
            {
              ...currentRoom,
              reactions: currentRoom.reactions + 1,
              messages: nextMessages,
            },
          ],
        };
      });
    }, 3500);
    return () => clearInterval(chatTimer);
  }, [preset.kind, studioRoom]);

  if (preset.kind === "studio" && !studioRoom) {
    return (
      <MockGoLiveStudio
        person={person}
        onStartMockRoom={(opts) => setStudioRoom(opts)}
        onClose={onClose}
      />
    );
  }

  if (preset.kind === "guest-prep" && !guestPrepJoined) {
    return (
      <LiveGuestPreparation
        mode={preset.mode}
        host={MOCK_PEOPLE[0]}
        onJoin={async ({ microphone, camera, facing: chosenFacing }) => {
          setMicOn(microphone);
          setCamOn(camera);
          setFacing(chosenFacing === "environment" ? "back" : "front");
          setGuestOnStage(true);
          setGuestPrepJoined(true);
        }}
        onCancel={onClose}
      />
    );
  }

  const room = state.rooms[0];
  const isHost = effectiveRole === "host";
  const canControlMedia = isHost || guestOnStage;

  const mockVoice: LiveVoice = {
    [room.host.id]: { microphone: isHost ? micOn : true, speaking: isHost ? micOn : true },
    ...Object.fromEntries(
      room.guests.map((g, i) => [
        g.id,
        {
          microphone: g.id === person.id ? micOn : i % 2 === 0,
          speaking: g.id === person.id ? micOn : i === 0,
        },
      ]),
    ),
  };

  const act = async (
    actor: LivePerson,
    action: LiveAction,
  ): Promise<LiveState> => {
    const nextState = reduceLive(stateRef.current, actor, action);
    stateRef.current = nextState;
    setState(nextState);
    if (action.type === "invite") {
      const invitedPerson = action.person;
      setTimeout(() => {
        try {
          const accepted = reduceLive(stateRef.current, invitedPerson, {
            type: "acceptInvite",
            roomId: action.roomId,
          });
          stateRef.current = accepted;
          setState(accepted);
        } catch {
          // Ignore if room closed or invite already resolved
        }
      }, 900);
    }
    if (action.type === "acceptInvite") {
      setGuestPrepOpen(true);
    }
    if (action.type === "leaveSeat") {
      setGuestOnStage(false);
    }
    if (action.type === "end" || action.type === "leave") {
      onClose();
    }
    return nextState;
  };

  return (
    <Modal
      animationType="slide"
      presentationStyle="fullScreen"
      visible
      onRequestClose={() => setCloseSignal((n) => n + 1)}
    >
      <LiveRoomView
        room={room}
        person={initial.me}
        state={state}
        now={Date.now()}
        closeSignal={closeSignal}
        act={act}
        onClose={onClose}
        broadcast={{
          status: "LIVE",
          onShare: () => {
            const url = `${EVENTIS_WEB_ORIGIN}/live/${encodeURIComponent(room.id)}`;
            void Share.share({
              message: `Watch ${room.title} live on Eventis: ${url}`,
            }).catch(() => setNotice("Sharing is unavailable right now."));
          },
          event: initial.linkedEvent,
          onStage: guestOnStage,
          micOn,
          onToggleMic: () => setMicOn((v) => !v),
          speakerOn,
          onToggleSpeaker: () => setSpeakerOn((v) => !v),
          voice: mockVoice,
          notice,
          onDismissNotice: () => setNotice(""),
          stage: (actions) =>
            effectiveMode === "video" && room.guests.length === 0 ? (
              isHost && camOn ? (
                <View style={{ flex: 1, backgroundColor: "#08080A" }}>
                  <LiveCameraPreview
                    immersive
                    facing={facing}
                    onFlip={() =>
                      setFacing((f) => (f === "front" ? "back" : "front"))
                    }
                    onReadyChange={() => {}}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Like Live"
                    onPress={actions.onLike}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Like Live"
                  onPress={actions.onLike}
                  style={{ flex: 1, backgroundColor: "#08080A" }}
                >
                  <ImageBackground
                    source={{ uri: room.cover }}
                    style={{ flex: 1, backgroundColor: "#08080A" }}
                    resizeMode="cover"
                  >
                    <LinearGradient
                      colors={["rgba(0,0,0,0.3)", "rgba(0,0,0,0.08)", "rgba(0,0,0,0.52)"]}
                      style={StyleSheet.absoluteFill}
                    />
                  </ImageBackground>
                </Pressable>
              )
            ) : (
              <LiveBroadcastStage
                actions={actions}
                participants={[]}
                revision={1}
                voice={mockVoice}
                hostId={room.host.id}
                host={room.host}
                guests={room.guests}
                audience={room.audience}
                connected
                mode={effectiveMode}
                demo
              />
            ),
          controls: canControlMedia ? (
            <LiveMediaControls
              microphone={micOn}
              camera={camOn}
              video={effectiveMode === "video"}
              disabled={false}
              onAction={(kind) => {
                if (kind === "mic") setMicOn((v) => !v);
                else if (kind === "camera") setCamOn((v) => !v);
                else if (kind === "flip")
                  setFacing((f) => (f === "front" ? "back" : "front"));
              }}
            />
          ) : null,
        }}
      />

      {guestPrepOpen ? (
        <LiveGuestPreparation
          mode={effectiveMode}
          host={room.host}
          onJoin={async ({ microphone, camera }) => {
            setMicOn(microphone);
            setCamOn(camera);
            setGuestOnStage(true);
            setGuestPrepOpen(false);
          }}
          onCancel={() => {
            setGuestPrepOpen(false);
            void act(initial.me, { type: "leaveSeat", roomId: room.id });
          }}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  optionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  optionIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  optionTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_700Bold",
  },
  optionSub: {
    color: "#9CA3AF",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 16,
  },
  studioScreen: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  topShade: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 140,
  },
  studioHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  circleToolBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(21, 21, 25, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  modeSwitch: {
    flexDirection: "row",
    backgroundColor: "rgba(21, 21, 25, 0.76)",
    borderRadius: 22,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  modeTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 18,
  },
  modeTabActive: {
    backgroundColor: "rgba(255, 255, 255, 0.22)",
  },
  modeText: {
    color: "#A5A2B8",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  modeTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  mockStrip: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 16,
  },
  mockChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(21, 21, 25, 0.76)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  mockChipActive: {
    backgroundColor: "rgba(10, 132, 255, 0.2)",
    borderColor: "#0A84FF",
  },
  mockChipText: {
    color: "#A5A2B8",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  mockChipTextActive: {
    color: "#0A84FF",
  },
  voiceCanvas: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 220,
    paddingHorizontal: 24,
    gap: 10,
  },
  voiceHaloOuter: {
    padding: 14,
    borderRadius: 120,
    backgroundColor: "rgba(10, 132, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.24)",
  },
  voiceHaloInner: {
    padding: 7,
    borderRadius: 100,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
  },
  voiceName: {
    color: "#FFFFFF",
    fontSize: 21,
    fontFamily: "Inter_700Bold",
  },
  voiceRolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.34)",
  },
  voiceRoleText: {
    color: "#0A84FF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  voiceHint: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 13.5,
    textAlign: "center",
    maxWidth: 280,
  },
  setupBottom: {
    marginTop: "auto",
    width: "100%",
  },
  bottomControls: {
    paddingHorizontal: 20,
    gap: 14,
    width: "100%",
  },
  titleInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(18, 18, 22, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
    borderRadius: 999,
    paddingHorizontal: 18,
    height: 46,
  },
  titleInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    paddingVertical: 0,
  },
  quickRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
  },
  pillTool: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: "rgba(21, 21, 25, 0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    maxWidth: "60%",
  },
  pillToolActive: {
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderColor: "rgba(10, 132, 255, 0.36)",
  },
  pillToolText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  accessCard: {
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 14,
    padding: 14,
  },
  accessTitle: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  accessBody: {
    color: "#C4C1D4",
    fontSize: 12.5,
    lineHeight: 18,
  },
  accessBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
  },
  accessBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  goLiveBtn: {
    borderRadius: 999,
    overflow: "hidden",
  },
  goLiveGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
  },
  goLiveText: {
    color: "#FFFFFF",
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
  },
  countdownOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 99,
  },
  countdownNumber: {
    color: "#FFFFFF",
    fontSize: 110,
    fontFamily: "Inter_800ExtraBold",
    lineHeight: 120,
  },
  countdownSub: {
    color: "#E2E0EC",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
