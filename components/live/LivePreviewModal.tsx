import React, { useMemo, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { BootstrapIcon } from "@/components/icons/BootstrapIcons";
import { LiveRoomView } from "./LiveRoomView";
import { LiveSheet, liveColors as c, liveStyles as s } from "./LivePrimitives";
import {
  reduceLive,
  type LiveAction,
  type LiveMode,
  type LivePerson,
  type LiveRoom,
  type LiveState,
} from "@/services/liveState";

export type LivePreviewPreset = {
  role: "host" | "viewer";
  mode: LiveMode;
};

const MOCK_PEOPLE: LivePerson[] = [
  { id: "mock_host", name: "Kigali Nights", avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200" },
  { id: "mock_aline", name: "Aline", avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200" },
  { id: "mock_eric", name: "Eric", avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200" },
  { id: "mock_keza", name: "Keza", avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200" },
  { id: "mock_jules", name: "Jules", avatar: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=200" },
  { id: "mock_joy", name: "Joy", avatar: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200" },
];

function buildInitialState(
  preset: LivePreviewPreset,
  viewerPerson: LivePerson,
): { state: LiveState; me: LivePerson } {
  const now = Date.now();
  const isHost = preset.role === "host";
  const hostPerson: LivePerson = isHost ? viewerPerson : MOCK_PEOPLE[0];
  const me: LivePerson = viewerPerson;
  const guests: LivePerson[] =
    preset.mode === "voice"
      ? [MOCK_PEOPLE[1], MOCK_PEOPLE[2], MOCK_PEOPLE[3], MOCK_PEOPLE[4]]
      : [MOCK_PEOPLE[1]];
  const audience: LivePerson[] = [
    ...guests,
    MOCK_PEOPLE[5],
    ...(isHost ? [] : [viewerPerson]),
  ];

  const room: LiveRoom = {
    id: `preview_${preset.mode}_${preset.role}`,
    host: hostPerson,
    title:
      preset.mode === "voice"
        ? "Kigali Weekend Events & Music Talk"
        : "Afro Fest Backstage Live",
    mode: preset.mode,
    cover: preset.mode === "video" ? "evt_1" : undefined,
    startedAt: now - 4 * 60_000,
    endsAt: now + 30 * 60_000,
    guests,
    requests: isHost ? [MOCK_PEOPLE[5]] : [],
    invitations: [],
    audience,
    mutedIds: [],
    blockedIds: [],
    messages: [
      {
        id: "m1",
        person: MOCK_PEOPLE[1],
        text: preset.mode === "voice" ? "Audio sounds super crisp!" : "Sound is fire 🔥",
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
        text: "sent Spotlight 🌟",
        at: now - 12_000,
        kind: "gift",
      },
      {
        id: "m4",
        person: MOCK_PEOPLE[4],
        text: preset.mode === "voice" ? "Love this lineup!" : "Play the next track!",
        at: now - 4_000,
        kind: "chat",
      },
    ],
    chatEnabled: true,
    giftsEnabled: true,
    reactions: 142,
  };

  return {
    me,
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
    icon: "camera-video-fill" | "soundwave" | "eye" | "broadcast";
    preset: LivePreviewPreset;
  }[] = [
    {
      label: "Video Live · Host view",
      sub: "What the broadcaster sees (guest requests, controls, comments)",
      icon: "camera-video-fill",
      preset: { role: "host", mode: "video" },
    },
    {
      label: "Video Live · Viewer view",
      sub: "What watchers see (join live, send gifts, comments, likes)",
      icon: "eye",
      preset: { role: "viewer", mode: "video" },
    },
    {
      label: "Audio Live · Host view",
      sub: "Multi-speaker voice stage as the host",
      icon: "broadcast",
      preset: { role: "host", mode: "voice" },
    },
    {
      label: "Audio Live · Listener view",
      sub: "Multi-speaker voice stage as a listener",
      icon: "soundwave",
      preset: { role: "viewer", mode: "voice" },
    },
  ];

  return (
    <LiveSheet title="Preview Live UI (Mock)" onClose={onClose}>
      <Text style={s.body}>
        Interactive local preview so you can test both Host and Viewer screens right inside Expo.
      </Text>
      <View style={{ gap: 10 }}>
        {options.map((opt) => (
          <Pressable
            key={`${opt.preset.mode}-${opt.preset.role}`}
            onPress={() => onSelect(opt.preset)}
            style={({ pressed }) => [
              styles.optionCard,
              { opacity: pressed ? 0.78 : 1 },
            ]}
          >
            <View style={styles.optionIcon}>
              <BootstrapIcon name={opt.icon} size={18} color="#F5B82E" />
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

export function LivePreviewModal({
  preset,
  person,
  onClose,
}: {
  preset: LivePreviewPreset;
  person: LivePerson;
  onClose: () => void;
}) {
  const initial = useMemo(() => buildInitialState(preset, person), [preset, person]);
  const [state, setState] = useState<LiveState>(initial.state);
  const [closeSignal, setCloseSignal] = useState(0);
  const room = state.rooms[0];

  const act = async (actor: LivePerson, action: LiveAction): Promise<LiveState> => {
    let nextState = state;
    setState((prev) => {
      nextState = reduceLive(prev, actor, action);
      return nextState;
    });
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
      />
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
    backgroundColor: "rgba(245, 184, 46, 0.14)",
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
});
