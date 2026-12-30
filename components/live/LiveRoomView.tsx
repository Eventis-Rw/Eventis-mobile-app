import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import {
  ImageBackground,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useKeyboardState } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  LIVE_GIFTS,
  liveBalance,
  type LiveAction,
  type LiveMessage,
  type LivePerson,
  type LiveRoom,
  type LiveState,
} from "@/services/liveState";
import {
  LiveAvatar,
  LiveButton,
  LiveOverlayAction,
  LiveSheet,
  liveColors as c,
  liveStyles as s,
} from "./LivePrimitives";
import { LiveGiftPicker, LiveRecharge } from "./LiveCoins";
import { LiveFloatingComments } from "./LiveFloatingComments";
import { LiveCommentsPanel } from "./LiveCommentsPanel";
import {
  createReactionBurst,
  LiveReactionStream,
  type ReactionBurstItem,
} from "./LiveReactionStream";
import { LIVE_MONETIZATION_ENV_ENABLED } from "@/services/liveCoinsService";
import { LiveReportForm } from "./LiveReport";
import { LiveSharePanel } from "./LiveSharePanel";
import { LiveBroadcastStage } from "./LiveBroadcastStage";
import type { LiveStageActions } from "@/services/liveStage";
import type { LiveVoice } from "@/hooks/useLiveBroadcast";
import type { LiveEventReference } from "@/services/liveDirectoryService";
import { useEvents } from "@/context/EventsContext";
import { getEventImage } from "@/constants/eventImages";
import { admissionLabel } from "@/utils/admission";
import { EventisShareIcon } from "@/components/icons/EventisActionIcons";

type Props = {
  room: LiveRoom;
  person: LivePerson;
  state: LiveState;
  now: number;
  closeSignal: number;
  act: (actor: LivePerson, action: LiveAction) => Promise<LiveState>;
  onClose: () => void;
  /** Fires with the real backend wallet balance right after a coin purchase completes,
   * so the gift tray can reflect it immediately — without this, a purchased coin only
   * shows up after leaving and re-entering the room (which refetches the wallet fresh). */
  onBalanceChange?: (balance: number) => void;
  /** Whether coin purchasing / recharge UI is enabled (defaults to env flag). */
  coinsEnabled?: boolean;
  /** Whether virtual gifting & gift revenue UI is enabled (defaults to env flag). */
  giftsFeatureEnabled?: boolean;
  broadcast?: {
    stage: (actions: LiveStageActions) => React.ReactNode;
    controls: React.ReactNode;
    playbackControl?: React.ReactNode;
    status: string;
    onShare: () => void;
    notice?: string;
    onDismissNotice?: () => void;
    event?: LiveEventReference;
    onStage?: boolean;
    micOn?: boolean;
    onToggleMic?: () => void;
    speakerOn?: boolean;
    onToggleSpeaker?: () => void;
    voice?: LiveVoice;
  };
};
type Panel =
  | "people"
  | "guest"
  | "viewer"
  | "comment"
  | "stage"
  | "gifts"
  | "recharge"
  | "report"
  | "share"
  | "inviteFriends"
  | "settings"
  | "topic"
  | "leave"
  | "event"
  | "comments"
  | null;
export function LiveRoomView({
  room,
  person,
  state,
  now,
  closeSignal,
  act,
  onClose,
  onBalanceChange,
  coinsEnabled = LIVE_MONETIZATION_ENV_ENABLED,
  giftsFeatureEnabled = LIVE_MONETIZATION_ENV_ENABLED,
  broadcast,
}: Props) {
  const insets = useAppSafeAreaInsets();
  const { events } = useEvents();
  const { height, width } = useWindowDimensions();
  const keyboard = useKeyboardState();
  const [rootHeight, setRootHeight] = useState(height);
  const idleHeightRef = useRef(height);
  const [chatVisible, setChatVisible] = useState(true);
  const [typing, setTyping] = useState(false);
  const [pinOnSend, setPinOnSend] = useState(false);
  const [localSpeakerOn, setLocalSpeakerOn] = useState(true);
  const [speakerHint, setSpeakerHint] = useState("");
  const speakerOn = broadcast?.speakerOn ?? localSpeakerOn;
  const toggleSpeaker = () => {
    const next = !speakerOn;
    if (broadcast?.onToggleSpeaker) broadcast.onToggleSpeaker();
    else setLocalSpeakerOn(next);
    setSpeakerHint(next ? "Speaker on" : "Earpiece mode");
  };
  useEffect(() => {
    if (!speakerHint) return;
    const timer = setTimeout(() => setSpeakerHint(""), 1800);
    return () => clearTimeout(timer);
  }, [speakerHint]);
  const [headerHeight, setHeaderHeight] = useState(insets.top + 105);
  const [bottomHeight, setBottomHeight] = useState(insets.bottom + 140);
  const [footerHeight, setFooterHeight] = useState(insets.bottom + 70);
  const [dockHeight, setDockHeight] = useState(108);
  useEffect(() => {
    if (!keyboard.isVisible && rootHeight > 0) {
      idleHeightRef.current = Math.max(idleHeightRef.current, rootHeight);
    }
  }, [keyboard.isVisible, rootHeight]);
  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidHide", () =>
      setTyping(false),
    );
    return () => subscription.remove();
  }, []);
  const osShrink = keyboard.isVisible
    ? Math.max(0, idleHeightRef.current - rootHeight)
    : 0;
  const keyboardLift = keyboard.isVisible
    ? Math.max(0, keyboard.height - osShrink)
    : 0;
  const QUICK_EMOJIS = ["🔥", "❤️", "👏", "😂", "🙌", "✨"];
  const REACTION_EMOJIS = ["❤️", "🔥", "👏", "😂", "🙌"] as const;
  const [reactionTrayOpen, setReactionTrayOpen] = useState(false);
  const reactionTrayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openReactionTray = () => {
    setReactionTrayOpen(true);
    if (reactionTrayTimerRef.current) clearTimeout(reactionTrayTimerRef.current);
    reactionTrayTimerRef.current = setTimeout(() => {
      setReactionTrayOpen(false);
    }, 4000);
  };
  useEffect(() => {
    return () => {
      if (reactionTrayTimerRef.current) clearTimeout(reactionTrayTimerRef.current);
    };
  }, []);
  const linkedEvent = broadcast?.event;
  const featuredEvent =
    events.find((e) => e.id === room.eventId) ??
    (linkedEvent && linkedEvent.id === room.eventId ? linkedEvent : undefined);
  const host = person.id === room.host.id;
  const isModerator = host || (room.moderatorIds ?? []).includes(person.id);
  const [topicDraft, setTopicDraft] = useState(room.title);
  const ended = !!room.endedAt;
  const blocked = room.blockedIds.includes(person.id);
  const guest = room.guests.some((p) => p.id === person.id);
  const requested = room.requests.some((p) => p.id === person.id);
  const invited = room.invitations.some((p) => p.id === person.id);
  const [panel, setPanel] = useState<Panel>(null);
  const [selectedGuest, setSelectedGuest] = useState<LivePerson | null>(null);
  const [selectedViewer, setSelectedViewer] = useState<LivePerson | null>(null);
  const [selectedComment, setSelectedComment] = useState<LiveMessage | null>(null);
  useEffect(() => {
    if (!closeSignal) return;
    if (typing) {
      Keyboard.dismiss();
      setTyping(false);
    } else if (panel) {
      setPanel(null);
      setSelectedGuest(null);
      setSelectedViewer(null);
      setSelectedComment(null);
      setError("");
    } else {
      setPanel("leave");
    }
  }, [closeSignal]);
  useEffect(() => {
    if (
      panel === "guest" &&
      selectedGuest &&
      !room.guests.some((g) => g.id === selectedGuest.id)
    ) {
      setPanel(null);
      setSelectedGuest(null);
    }
  }, [panel, selectedGuest, room.guests]);
  useEffect(() => {
    if (
      panel === "comment" &&
      selectedComment &&
      !room.messages.some((m) => m.id === selectedComment.id)
    ) {
      setPanel(null);
      setSelectedComment(null);
    }
  }, [panel, selectedComment, room.messages]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [bursts, setBursts] = useState<ReactionBurstItem[]>([]);
  const prevReactionsRef = useRef(room.reactions);

  const spawnBurst = (emoji?: string, count = 1) => {
    const fresh = Array.from({ length: count }, () =>
      createReactionBurst(emoji),
    );
    setBursts((prev) => [...prev.slice(-(24 - fresh.length)), ...fresh]);
  };

  // Sync incoming likes from other viewers into floating reaction hearts
  useEffect(() => {
    const diff = room.reactions - prevReactionsRef.current;
    prevReactionsRef.current = room.reactions;
    if (diff > 0) {
      spawnBurst(undefined, Math.min(diff, 4));
    }
  }, [room.reactions]);

  const lastGift = room.messages.filter((m) => m.kind === "gift").at(-1);
  useEffect(() => {
    if (!lastGift || Date.now() - lastGift.at > 5000) return;
    const giftEmoji =
      LIVE_GIFTS.find((g) => lastGift.text.startsWith(g.emoji))?.emoji ?? "✨";
    spawnBurst(giftEmoji, 3);
  }, [lastGift?.id]);

  const run = async (
    action: LiveAction,
    actor = person,
    after?: (next: LiveState) => void,
  ) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await act(actor, action);
      after?.(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const reactWith = (emoji?: string, showTray = false) => {
    if (ended || blocked || panel) return;
    prevReactionsRef.current += 1;
    spawnBurst(emoji, emoji ? 2 : 1);
    if (showTray) openReactionTray();
    void act(person, { type: "react", roomId: room.id }).catch((e) =>
      setError(e instanceof Error ? e.message : "Couldn't send your like. Try again."),
    );
  };
  const like = () => reactWith(undefined, false);
  const pinned = room.messages.find((m) => m.id === room.pinnedMessageId);
  const elapsed = Math.max(0, Math.floor((now - room.startedAt) / 1000));
  const received = state.transactions
    .filter((t) => t.roomId === room.id)
    .reduce((n, t) => n + t.coins, 0);
  const close = () => {
    if (ended || blocked) onClose();
    else setPanel("leave");
  };
  const notice = error ? (
    <Text accessibilityRole="alert" style={s.error}>
      {error}
    </Text>
  ) : null;
  if (ended || blocked)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: c.bg,
          padding: 24,
          justifyContent: "center",
          gap: 22,
        }}
      >
        <LiveAvatar person={room.host} size={84} />
        <Text style={s.title}>
          {blocked ? "You left this room" : "That’s a wrap."}
        </Text>
        <Text style={s.body}>
          {blocked
            ? "The host has removed your access to this Live."
            : `${room.title} has ended. Thanks for being part of it.`}
        </Text>
        {!blocked ? (
          <View style={s.card}>
            <Text style={s.label}>
              {room.reactions} reactions
              {broadcast || !giftsFeatureEnabled
                ? ""
                : ` · ${received.toLocaleString("en-US")} coins in gifts`}
            </Text>
          </View>
        ) : null}
        <LiveButton label="Back to Live" onPress={onClose} />
      </View>
    );
  const externalShare = () => {
    if (broadcast) broadcast.onShare();
    else
      void Share.share({
        message: `Join ${room.host.name}'s Live on Eventis: ${room.title}`,
      }).catch(() => setError("Sharing is unavailable right now."));
  };
  const share = () => setPanel("share");
  const canComment =
    (room.chatEnabled || host) && !room.mutedIds.includes(person.id);
  const sendMessage = () => {
    const text = message.trim();
    if (!text || busy || !canComment) return;
    const shouldPin = pinOnSend && isModerator;
    void run(
      { type: "message", roomId: room.id, text },
      person,
      (nextState) => {
        setMessage("");
        if (shouldPin) {
          setPinOnSend(false);
          const updatedRoom = nextState.rooms.find((r) => r.id === room.id);
          const latest = [...(updatedRoom?.messages ?? [])]
            .reverse()
            .find((m) => m.kind === "chat" && m.person.id === person.id);
          if (latest) {
            void act(person, {
              type: "pinMessage",
              roomId: room.id,
              messageId: latest.id,
            }).catch(() => {});
          }
        }
      },
    );
  };
  const sharedStage = room.mode === "voice" || room.guests.length > 0;
  const isAudioRoom = room.mode === "voice";
  const immersiveStage = room.mode === "video" && sharedStage;
  const openMemberControls = (p: LivePerson) => {
    if (p.id === person.id && !host) {
      setPanel("stage");
      return;
    }
    if (host && p.id !== person.id && room.guests.some((g) => g.id === p.id)) {
      setSelectedGuest(p);
      setPanel("guest");
      return;
    }
    setPanel("people");
  };
  const stageActions: LiveStageActions = {
    ownId: person.id, isHost: host,
    onLike: like,
    emptyLabel: host ? "Invite guest" : requested ? "Cancel request" : "Request to join",
    emptyDisabled: busy || guest || invited,
    requested: !host && requested,
    onMember: openMemberControls,
    onListener: host
      ? (viewer) => {
          setSelectedViewer(viewer);
          setPanel("viewer");
        }
      : undefined,
    onEmpty: () => {
      if (host) setPanel("inviteFriends");
      else if (!invited)
        void run({ type: requested ? "cancelRequest" : "request", roomId: room.id });
    },
  };
  const effectiveCommentsBottom = typing
    ? Math.max(headerHeight + 80, rootHeight - keyboardLift - dockHeight - 10)
    : Math.max(headerHeight + 80, rootHeight - bottomHeight - 10);

  return (
    <View
      style={ui.screen}
      onLayout={(event) => {
        const nextH = event.nativeEvent.layout.height;
        if (nextH > 0) setRootHeight(nextH);
      }}
    >
      <StatusBar style="light" />
      {isAudioRoom ? (
        <LinearGradient
          pointerEvents="none"
          colors={["#0A1628", "#070B14", "#000000"]}
          locations={[0, 0.38, 1]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View testID="live-media-canvas" style={[StyleSheet.absoluteFill, sharedStage && { top: headerHeight + 4, bottom: (immersiveStage ? footerHeight : bottomHeight) + 4 }]}>
        {broadcast ? (
          broadcast.stage(stageActions)
        ) : room.mode === "video" && room.cover && room.guests.length === 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Like video" onPress={like} style={{ flex: 1 }}>
            <ImageBackground source={getEventImage(room.cover)} style={{ flex: 1 }} resizeMode="cover" />
          </Pressable>
        ) : (
          <LiveBroadcastStage participants={[]} revision={0} voice={{}} hostId={room.host.id}
            host={room.host} guests={room.guests} audience={room.audience} mode={room.mode} connected={false} actions={stageActions} demo />
        )}
      </View>
      {!isAudioRoom ? (
        <LinearGradient
          pointerEvents="none"
          colors={["#0009", "#0000"]}
          style={ui.topShade}
        />
      ) : null}
      {!isAudioRoom ? (
        <LiveFloatingComments
          room={room}
          mode={room.mode}
          width={width}
          areaTop={headerHeight + 10}
          areaBottom={effectiveCommentsBottom}
          visible={chatVisible}
          onSelectMessage={
            isModerator
              ? (msg) => {
                  setSelectedComment(msg);
                  setPanel("comment");
                }
              : undefined
          }
          onUnpinMessage={
            isModerator
              ? () => void run({ type: "unpinMessage", roomId: room.id })
              : undefined
          }
        />
      ) : null}
      <View
        pointerEvents="box-none"
        onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}
        style={[ui.header, { paddingTop: insets.top + 10 }]}
      >
        <View style={ui.headerRow}>
          <View style={ui.hostChip}>
            <LiveAvatar person={room.host} size={30} />
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <View style={ui.hostNameRow}>
                <Text numberOfLines={1} style={ui.hostName}>
                  {room.host.name}
                </Text>
                <MaterialIcons name="verified" size={13} color="#0A84FF" />
              </View>
              <View style={ui.hostMeta}>
                <View style={ui.liveDot} />
                <Text style={ui.liveText}>
                  {broadcast
                    ? broadcast.status === "LIVE · TEST SESSION"
                      ? "LIVE"
                      : broadcast.status
                    : "LIVE"}
                </Text>
                <Text style={ui.timerSep}>·</Text>
                <Text style={ui.timer}>
                  {elapsed >= 3600
                    ? `${Math.floor(elapsed / 3600)}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`
                    : `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`}
                </Text>
              </View>
            </View>
          </View>
          <View style={ui.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={speakerOn ? "Turn speaker off" : "Turn speaker on"}
              accessibilityState={{ selected: speakerOn }}
              onPress={toggleSpeaker}
              style={({ pressed }) => [
                ui.headerCircleBtn,
                speakerOn && ui.speakerBtnOn,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons
                name={speakerOn ? "volume-high" : "volume-low-outline"}
                size={16}
                color={speakerOn ? "#0A84FF" : "rgba(255,255,255,0.72)"}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Participants, ${room.requests.length} requests`}
              onPress={() => setPanel("people")}
              style={({ pressed }) => [
                ui.audience,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="eye-outline" size={14} color="rgba(255,255,255,0.88)" />
              <Text style={ui.audienceCount}>{room.audience.length}</Text>
              {host && room.requests.length > 0 ? (
                <View style={ui.requestDot} />
              ) : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={host ? "End Live" : "Leave Live"}
              onPress={close}
              style={({ pressed }) => [
                host ? ui.hostEndPill : ui.headerCircleBtn,
                { opacity: pressed ? 0.78 : 1 },
              ]}
            >
              {host ? (
                <Text style={ui.hostEndPillText}>End</Text>
              ) : (
                <Ionicons name="close" size={18} color="#FFFFFF" />
              )}
            </Pressable>
          </View>
        </View>
        {speakerHint ? (
          <View style={ui.speakerHintPill}>
            <Ionicons
              name={speakerOn ? "volume-high" : "ear-outline"}
              size={12}
              color="#0A84FF"
            />
            <Text style={ui.speakerHintText}>{speakerHint}</Text>
          </View>
        ) : null}
        {room.title || room.eventId ? (
          <View style={ui.subHeaderRow}>
            {room.title ? (
              <Pressable
                disabled={!host}
                accessibilityRole={host ? "button" : undefined}
                accessibilityLabel={host ? "Edit live topic" : undefined}
                onPress={() => {
                  setTopicDraft(room.title);
                  setPanel("topic");
                }}
                style={ui.titleRow}
              >
                <Text numberOfLines={1} style={ui.roomTitle}>
                  {room.title}
                </Text>
              </Pressable>
            ) : null}
            {room.eventId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View pinned event"
                onPress={() => setPanel("event")}
                style={({ pressed }) => [
                  ui.eventChip,
                  { opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Ionicons name="calendar-outline" size={12} color="#0A84FF" />
                <Text numberOfLines={1} style={ui.eventText}>
                  {featuredEvent?.title || "Pinned event"}
                </Text>
                <Ionicons name="chevron-forward" size={11} color="rgba(255,255,255,0.55)" />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      {(!sharedStage || immersiveStage) && !typing && broadcast?.playbackControl ? (
        <View style={[ui.rail, { top: Math.max(headerHeight + 16, height * 0.32) }]}>
          {broadcast.playbackControl}
        </View>
      ) : null}
      <LiveReactionStream
        bursts={bursts}
        bottom={footerHeight + (reactionTrayOpen ? 64 : 14)}
        onDone={(id) => setBursts((prev) => prev.filter((item) => item.id !== id))}
      />
      {reactionTrayOpen && !typing && !panel ? (
        <View
          style={[
            ui.reactionTray,
            { bottom: footerHeight + 10 },
          ]}
        >
          {REACTION_EMOJIS.map((emoji) => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={`React with ${emoji}`}
              onPress={() => reactWith(emoji, true)}
              style={({ pressed }) => [
                ui.reactionTrayBtn,
                { transform: [{ scale: pressed ? 1.24 : 1 }] },
              ]}
            >
              <Text style={ui.reactionTrayEmoji}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {!typing ? (
        <View pointerEvents="box-none" onLayout={event => setBottomHeight(event.nativeEvent.layout.height)} style={[ui.bottomAnchor, sharedStage && !immersiveStage && ui.sharedBottom]}>
          {sharedStage && !immersiveStage && broadcast?.playbackControl ? (
            <View style={ui.mediaToolbar}>{broadcast.playbackControl}</View>
          ) : null}
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.34)", "rgba(0,0,0,0.72)"]}
            locations={[0, 0.45, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="box-none"
            style={[ui.bottomContent, { paddingRight: 14 }, immersiveStage && { marginBottom: 28 }]}
          >
            {host && room.requests.length > 0 ? (
              <View style={ui.inviteCard}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View stage requests"
                  onPress={() => setPanel("people")}
                  style={ui.inviteCardHeader}
                >
                  <LiveAvatar person={room.requests[0]} size={38} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text numberOfLines={1} style={ui.requestToastName}>
                      {room.requests[0].name}
                    </Text>
                    <Text numberOfLines={1} style={ui.requestToastSub}>
                      {room.requests.length > 1
                        ? `Wants to join · +${room.requests.length - 1} more`
                        : "Wants to join"}
                    </Text>
                  </View>
                </Pressable>
                <View style={ui.inviteCardActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Decline ${room.requests[0].name}`}
                    disabled={busy}
                    onPress={() =>
                      void run({
                        type: "reject",
                        roomId: room.id,
                        person: room.requests[0],
                      })
                    }
                    style={({ pressed }) => [
                      ui.declineBtnPill,
                      { opacity: busy ? 0.45 : pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Ionicons name="close" size={15} color="#FFFFFF" />
                    <Text style={ui.declineBtnPillText}>Decline</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Accept ${room.requests[0].name}`}
                    disabled={busy}
                    onPress={() =>
                      void run({
                        type: "accept",
                        roomId: room.id,
                        person: room.requests[0],
                      })
                    }
                    style={({ pressed }) => [
                      ui.joinBtnPill,
                      { opacity: busy ? 0.45 : pressed ? 0.82 : 1 },
                    ]}
                  >
                    <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                    <Text style={ui.joinBtnPillText}>Accept</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {invited ? (
              <View style={ui.inviteCard}>
                <View style={ui.inviteCardHeader}>
                  <LiveAvatar person={room.host} size={38} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text numberOfLines={1} style={ui.requestToastName}>
                      {room.host.name}
                    </Text>
                    <Text numberOfLines={1} style={ui.requestToastSub}>
                      Invited you to join
                    </Text>
                  </View>
                </View>
                <View style={ui.inviteCardActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Decline stage invite"
                    disabled={busy}
                    onPress={() =>
                      void run({ type: "declineInvite", roomId: room.id })
                    }
                    style={({ pressed }) => [
                      ui.declineBtnPill,
                      { opacity: busy ? 0.45 : pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Ionicons name="close" size={15} color="#FFFFFF" />
                    <Text style={ui.declineBtnPillText}>Decline</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Accept stage invite"
                    disabled={busy}
                    onPress={() =>
                      void run({ type: "acceptInvite", roomId: room.id })
                    }
                    style={({ pressed }) => [
                      ui.joinBtnPill,
                      { opacity: busy ? 0.45 : pressed ? 0.82 : 1 },
                    ]}
                  >
                    <Ionicons
                      name={room.mode === "voice" ? "mic" : "videocam"}
                      size={15}
                      color="#FFFFFF"
                    />
                    <Text style={ui.joinBtnPillText}>Join</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
            {error || broadcast?.notice ? (
              <View style={ui.notice}>
                <Text
                  accessibilityRole="alert"
                  numberOfLines={3}
                  style={ui.noticeText}
                >
                  {error || broadcast?.notice}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss Live notice"
                  hitSlop={8}
                  onPress={() => {
                    setError("");
                    broadcast?.onDismissNotice?.();
                  }}
                >
                  <Ionicons name="close" size={16} color="#FFF" />
                </Pressable>
              </View>
            ) : null}
          </View>
          <View testID="live-bottom-controls" onLayout={event => setFooterHeight(event.nativeEvent.layout.height)}>
          {isAudioRoom ? (
            host || broadcast?.onStage || guest ? (
              <View
                style={[
                  ui.audioCallDockWrap,
                  { paddingBottom: Math.max(insets.bottom, 16) },
                ]}
              >
                <View style={ui.audioCallDock}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={speakerOn ? "Turn speaker off" : "Turn speaker on"}
                    onPress={toggleSpeaker}
                    style={({ pressed }) => [
                      ui.callControlItem,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <View
                      style={[
                        ui.callCircleBtn,
                        speakerOn && ui.callCircleBtnActive,
                      ]}
                    >
                      <Ionicons
                        name={speakerOn ? "volume-high" : "volume-low-outline"}
                        size={19}
                        color={speakerOn ? "#0A84FF" : "#FFFFFF"}
                      />
                    </View>
                    <Text style={ui.callControlLabel}>
                      {speakerOn ? "Speaker" : "Phone"}
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      (broadcast?.micOn ?? broadcast?.voice?.[person.id]?.microphone ?? true)
                        ? "Mute microphone"
                        : "Unmute microphone"
                    }
                    disabled={busy || !broadcast?.onToggleMic}
                    onPress={() => broadcast?.onToggleMic?.()}
                    style={({ pressed }) => [
                      ui.callControlItem,
                      { opacity: busy ? 0.5 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    <View
                      style={[
                        ui.callMicBtn,
                        !(broadcast?.micOn ?? broadcast?.voice?.[person.id]?.microphone ?? true) &&
                          ui.callMicBtnMuted,
                      ]}
                    >
                      <Ionicons
                        name={
                          (broadcast?.micOn ?? broadcast?.voice?.[person.id]?.microphone ?? true)
                            ? "mic"
                            : "mic-off"
                        }
                        size={22}
                        color={
                          (broadcast?.micOn ?? broadcast?.voice?.[person.id]?.microphone ?? true)
                            ? "#FFFFFF"
                            : "#FFFFFF"
                        }
                      />
                    </View>
                    <Text style={ui.callControlLabel}>
                      {(broadcast?.micOn ?? broadcast?.voice?.[person.id]?.microphone ?? true)
                        ? "Mic on"
                        : "Muted"}
                    </Text>
                  </Pressable>

                  {host ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Guests and requests"
                      onPress={() => setPanel("people")}
                      style={({ pressed }) => [
                        ui.callControlItem,
                        { opacity: pressed ? 0.72 : 1 },
                      ]}
                    >
                      <View style={ui.callCircleBtn}>
                        <Ionicons name="people-outline" size={19} color="#FFFFFF" />
                        {room.requests.length > 0 ? (
                          <View style={ui.callBadge}>
                            <Text style={ui.callBadgeText}>
                              {room.requests.length}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={ui.callControlLabel}>Guests</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="React to Live"
                      onPress={() => reactWith("❤️", true)}
                      style={({ pressed }) => [
                        ui.callControlItem,
                        { opacity: pressed ? 0.72 : 1 },
                      ]}
                    >
                      <View
                        style={[
                          ui.callCircleBtn,
                          reactionTrayOpen && ui.callCircleBtnActive,
                        ]}
                      >
                        <Ionicons name="heart" size={19} color="#0A84FF" />
                      </View>
                      <Text style={ui.callControlLabel}>React</Text>
                    </Pressable>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Share Live"
                    onPress={share}
                    style={({ pressed }) => [
                      ui.callControlItem,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <View style={ui.callCircleBtn}>
                      <EventisShareIcon size={18} color="#FFFFFF" />
                    </View>
                    <Text style={ui.callControlLabel}>Share</Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={host ? "End Audio Live" : "Leave audio call"}
                    disabled={busy}
                    onPress={() => {
                      if (host) setPanel("leave");
                      else void run({ type: "leaveSeat", roomId: room.id });
                    }}
                    style={({ pressed }) => [
                      ui.callControlItem,
                      { opacity: busy ? 0.5 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    <View style={ui.callHangupBtn}>
                      <Ionicons
                        name="call"
                        size={19}
                        color="#FFFFFF"
                        style={{ transform: [{ rotate: "135deg" }] }}
                      />
                    </View>
                    <Text style={[ui.callControlLabel, { color: "#FF9AA5" }]}>
                      {host ? "End" : "Leave"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View
                style={[
                  ui.composerRow,
                  { paddingBottom: Math.max(insets.bottom, 16) },
                ]}
              >
                {invited ? (
                  <View style={ui.audioInvitedHint}>
                    <Ionicons name="mic-outline" size={15} color="#0A84FF" />
                    <Text numberOfLines={1} style={ui.audioInvitedHintText}>
                      Invited to speak
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={requested ? "Cancel request" : "Request to speak"}
                    disabled={busy}
                    onPress={() =>
                      void run({
                        type: requested ? "cancelRequest" : "request",
                        roomId: room.id,
                      })
                    }
                    style={({ pressed }) => [
                      ui.audioRequestPill,
                      requested && ui.audioRequestPillActive,
                      { opacity: busy ? 0.5 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    <Ionicons
                      name={requested ? "close-circle" : "mic-outline"}
                      size={18}
                      color={requested ? "#FFFFFF" : "#0A84FF"}
                    />
                    <Text
                      style={[
                        ui.audioRequestPillText,
                        requested && ui.audioRequestPillTextActive,
                      ]}
                    >
                      {requested ? "Cancel request" : "Request to speak"}
                    </Text>
                  </Pressable>
                )}
                {giftsFeatureEnabled && room.giftsEnabled !== false ? (
                  <LiveOverlayAction
                    name="gift-outline"
                    label="Send a gift"
                    onPress={() => setPanel("gifts")}
                  />
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Share Live"
                  onPress={share}
                  style={({ pressed }) => [
                    ui.actionCircleBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <EventisShareIcon size={19} color="#FFFFFF" />
                </Pressable>
                <LiveOverlayAction
                  name="flag-outline"
                  label="Report Live"
                  onPress={() => setPanel("report")}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="React to Live"
                  onPress={() => reactWith("❤️", true)}
                  style={({ pressed }) => [
                    ui.actionCircleBtn,
                    reactionTrayOpen && ui.likePillBtnActive,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="heart" size={20} color="#0A84FF" />
                </Pressable>
              </View>
            )
          ) : (
          <>
          {broadcast && (host || broadcast.onStage || guest) ? (
            <View style={ui.footerMedia}>
              {broadcast.controls}
              {host ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Invite anyone to Live"
                  onPress={() => setPanel("inviteFriends")}
                  style={({ pressed }) => [
                    ui.hostInviteQuickPill,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <Ionicons name="person-add-outline" size={15} color="#0A84FF" />
                  <Text style={ui.hostInviteQuickText}>Invite</Text>
                </Pressable>
              ) : guest ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Leave the stage"
                  disabled={busy}
                  onPress={() =>
                    void run({ type: "leaveSeat", roomId: room.id })
                  }
                  style={({ pressed }) => [
                    ui.leaveStageCircle,
                    { opacity: busy ? 0.45 : pressed ? 0.78 : 1 },
                  ]}
                >
                  <Ionicons
                    name="call"
                    size={17}
                    color="#FFFFFF"
                    style={{ transform: [{ rotate: "135deg" }] }}
                  />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <View
            style={[
              ui.composerRow,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a comment"
              disabled={!canComment}
              onPress={() => setTyping(true)}
              style={({ pressed }) => [
                ui.composerIdle,
                { opacity: !canComment ? 0.55 : pressed ? 0.82 : 1 },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  ui.composerIdleText,
                  message.trim() ? { color: "#FFFFFF" } : null,
                ]}
              >
                {message.trim()
                  ? message
                  : room.mutedIds.includes(person.id)
                    ? "You’re muted"
                    : room.chatEnabled || host
                      ? "Say something…"
                      : "Chat is paused"}
              </Text>
            </Pressable>
            {host ? (
              <>
                <LiveOverlayAction
                  name="people-outline"
                  label="Guests and requests"
                  badge={room.requests.length > 0 ? room.requests.length : undefined}
                  disabled={busy}
                  onPress={() => setPanel("people")}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Share Live"
                  onPress={share}
                  style={({ pressed }) => [
                    ui.actionCircleBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <EventisShareIcon size={19} color="#FFFFFF" />
                </Pressable>
                <LiveOverlayAction
                  name="ellipsis-horizontal"
                  label="Host options"
                  onPress={() => setPanel("settings")}
                />
              </>
            ) : (
              <>
                {!guest ? (
                  <LiveOverlayAction
                    name={
                      requested
                        ? "close-circle-outline"
                        : "person-add-outline"
                    }
                    label={
                      requested ? "Cancel request" : "Request to join"
                    }
                    active={requested}
                    disabled={busy || invited}
                    onPress={() => {
                      if (!invited)
                        void run({
                          type: requested ? "cancelRequest" : "request",
                          roomId: room.id,
                        });
                    }}
                  />
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Share Live"
                    onPress={share}
                    style={({ pressed }) => [
                      ui.actionCircleBtn,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <EventisShareIcon size={19} color="#FFFFFF" />
                  </Pressable>
                )}
                {giftsFeatureEnabled && room.giftsEnabled !== false ? (
                  <LiveOverlayAction
                    name="gift-outline"
                    label="Send a gift"
                    onPress={() => setPanel("gifts")}
                  />
                ) : null}
                <LiveOverlayAction
                  name="ellipsis-horizontal"
                  label="Options"
                  onPress={() => setPanel("settings")}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="React to Live"
                  onPress={() => reactWith("❤️", true)}
                  style={({ pressed }) => [
                    ui.actionCircleBtn,
                    reactionTrayOpen && ui.likePillBtnActive,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Ionicons name="heart" size={20} color="#0A84FF" />
                </Pressable>
              </>
            )}
          </View>
          </>
          )}
          </View>
        </View>
        ) : (
          <>
            <Pressable
              accessibilityLabel="Close keyboard"
              onPress={() => {
                Keyboard.dismiss();
                setTyping(false);
              }}
              style={ui.typingBackdrop}
            />
            <View
              onLayout={(e) => setDockHeight(e.nativeEvent.layout.height)}
              style={[
                ui.typingDock,
                {
                  bottom: keyboardLift,
                  paddingBottom: keyboard.isVisible
                    ? 10
                    : Math.max(insets.bottom, 12),
                },
              ]}
            >
              <View style={ui.quickStrip}>
                <ScrollView
                  horizontal
                  keyboardShouldPersistTaps="always"
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={ui.emojiStrip}
                >
                  {QUICK_EMOJIS.map((emoji) => (
                    <Pressable
                      key={emoji}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${emoji}`}
                      onPress={() =>
                        setMessage((prev) =>
                          prev.length + emoji.length <= 240
                            ? `${prev}${emoji}`
                            : prev,
                        )
                      }
                      style={({ pressed }) => [
                        ui.emojiChip,
                        { opacity: pressed ? 0.65 : 1 },
                      ]}
                    >
                      <Text style={ui.emojiChipText}>{emoji}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {isModerator ? (
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: pinOnSend }}
                    accessibilityLabel="Pin message when sent"
                    onPress={() => setPinOnSend((v) => !v)}
                    style={({ pressed }) => [
                      ui.pinTogglePill,
                      pinOnSend && ui.pinTogglePillActive,
                      { opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <Ionicons
                      name={pinOnSend ? "pin" : "pin-outline"}
                      size={13}
                      color={pinOnSend ? "#FFFFFF" : "#0A84FF"}
                    />
                    <Text
                      style={[
                        ui.pinToggleText,
                        pinOnSend && ui.pinToggleTextActive,
                      ]}
                    >
                      {pinOnSend ? "Pinning" : "Pin"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={ui.typingInputRow}>
                <View style={ui.typingInputBox}>
                  <TextInput
                    accessibilityLabel="Live message"
                    autoFocus
                    value={message}
                    onChangeText={setMessage}
                    maxLength={240}
                    placeholder={
                      pinOnSend
                        ? "Write a message to pin…"
                        : "Add a comment…"
                    }
                    placeholderTextColor="rgba(255, 255, 255, 0.48)"
                    style={ui.typingInput}
                    returnKeyType="send"
                    blurOnSubmit={false}
                    onSubmitEditing={sendMessage}
                  />
                  {message.length > 180 ? (
                    <Text style={ui.charCount}>{240 - message.length}</Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send comment"
                  accessibilityState={{ disabled: busy || !message.trim() }}
                  disabled={busy || !message.trim()}
                  onPress={sendMessage}
                  style={({ pressed }) => [
                    ui.sendCircle,
                    !message.trim() && ui.sendCircleIdle,
                    { opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <Ionicons
                    name="send"
                    size={16}
                    color={message.trim() ? "#FFFFFF" : "rgba(255,255,255,0.45)"}
                    style={{ marginLeft: 1.5 }}
                  />
                </Pressable>
              </View>
            </View>
          </>
        )}
      {panel ? (
        <LiveSheet
          title={
            {
              people: "People in Live",
              guest: selectedGuest ? selectedGuest.name : "Guest controls",
              viewer: selectedViewer ? selectedViewer.name : "Viewer",
              comment: "Comment",
              stage: "On stage",
              gifts: "Send a gift",
              recharge: "Recharge coins",
              report: "Report Live",
              share: "Share Live",
              inviteFriends: "Invite anyone",
              settings: host ? "Live options" : "Options",
              topic: "Edit topic",
              leave: host ? "End Live?" : "Leave Live?",
              event: "Featured event",
              comments: "Comments",
            }[panel]
          }
          onClose={() => {
            setPanel(null);
            setSelectedGuest(null);
            setSelectedViewer(null);
            setSelectedComment(null);
            setError("");
          }}
        >
          {notice}
          {panel === "event" ? (
            featuredEvent ? (
              <>
                <Text style={s.heading}>{featuredEvent.title}</Text>
                <Text style={s.body}>
                  {featuredEvent.date} · {featuredEvent.time}
                </Text>
                <Text style={s.label}>{featuredEvent.location}</Text>
                <Text style={s.body}>{featuredEvent.description}</Text>
                <Text style={s.body}>
                  {admissionLabel(featuredEvent)}
                </Text>
              </>
            ) : (
              <Text style={s.body}>Event unavailable.</Text>
            )
          ) : null}
          {panel === "leave" ? (
            <>
              <LiveButton
                danger
                disabled={busy}
                label={host ? "End Live" : "Leave Live"}
                onPress={() =>
                  void run(
                    { type: host ? "end" : "leave", roomId: room.id },
                    person,
                    () => {
                      setPanel(null);
                      onClose();
                    },
                  )
                }
              />
              <LiveButton
                secondary
                label={host ? "Cancel" : "Keep watching"}
                onPress={() => setPanel(null)}
              />
            </>
          ) : null}
          {panel === "guest" && selectedGuest && host ? (
            <>
              <View style={s.card}>
                <View style={s.row}>
                  <LiveAvatar person={selectedGuest} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>{selectedGuest.name}</Text>
                    <Text style={s.body}>
                      On stage · Co-host
                      {broadcast?.voice?.[selectedGuest.id]
                        ? broadcast.voice[selectedGuest.id].speaking
                          ? " · Speaking"
                          : broadcast.voice[selectedGuest.id].microphone
                            ? " · Mic on"
                            : " · Muted"
                        : ""}
                    </Text>
                  </View>
                </View>
              </View>
              <LiveButton
                danger
                disabled={busy}
                label="Put down from stage"
                onPress={() =>
                  void run(
                    {
                      type: "remove",
                      roomId: room.id,
                      person: selectedGuest,
                    },
                    person,
                    () => {
                      setPanel(null);
                      setSelectedGuest(null);
                    },
                  )
                }
              />
              {broadcast ? (
                <LiveButton
                  secondary
                  icon="mic-off-outline"
                  label="Mute microphone"
                  disabled={busy || !broadcast.voice?.[selectedGuest.id]?.microphone}
                  onPress={() =>
                    void run({
                      type: "muteMicrophone",
                      roomId: room.id,
                      person: selectedGuest,
                    })
                  }
                />
              ) : null}
              {!isAudioRoom ? (
                <>
                  <LiveButton
                    secondary
                    icon="shield-checkmark-outline"
                    label={
                      (room.moderatorIds ?? []).includes(selectedGuest.id)
                        ? "Remove comment moderator"
                        : "Make comment moderator"
                    }
                    disabled={busy}
                    onPress={() =>
                      void run({
                        type: "setModerator",
                        roomId: room.id,
                        person: selectedGuest,
                        enabled: !(room.moderatorIds ?? []).includes(selectedGuest.id),
                      })
                    }
                  />
                  <LiveButton
                    secondary
                    label={
                      room.mutedIds.includes(selectedGuest.id)
                        ? "Unmute chat"
                        : "Mute chat"
                    }
                    disabled={busy}
                    onPress={() =>
                      void run({
                        type: room.mutedIds.includes(selectedGuest.id)
                          ? "unmute"
                          : "mute",
                        roomId: room.id,
                        person: selectedGuest,
                      })
                    }
                  />
                </>
              ) : null}
              <LiveButton
                secondary
                danger
                label="Block from Live"
                disabled={busy}
                onPress={() =>
                  void run(
                    {
                      type: "block",
                      roomId: room.id,
                      person: selectedGuest,
                    },
                    person,
                    () => {
                      setPanel(null);
                      setSelectedGuest(null);
                    },
                  )
                }
              />
            </>
          ) : null}
          {panel === "stage" ? (
            <>
              {broadcast?.controls}
              <LiveButton
                danger
                label="Leave stage"
                disabled={busy}
                onPress={() =>
                  void run({ type: "leaveSeat", roomId: room.id }, person, () =>
                    setPanel(null),
                  )
                }
              />
              <LiveButton
                secondary
                label="Stay"
                onPress={() => setPanel(null)}
              />
            </>
          ) : null}
          {panel === "comment" && selectedComment && isModerator ? (
            <>
              <View style={s.card}>
                <View style={s.row}>
                  <LiveAvatar person={selectedComment.person} size={34} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.label}>{selectedComment.person.name}</Text>
                    <Text style={[s.body, { color: "#FFFFFF" }]}>
                      {selectedComment.text}
                    </Text>
                  </View>
                </View>
              </View>
              <LiveButton
                icon={
                  room.pinnedMessageId === selectedComment.id
                    ? "pin-outline"
                    : "pin"
                }
                label={
                  room.pinnedMessageId === selectedComment.id
                    ? "Unpin comment"
                    : "Pin comment"
                }
                disabled={busy}
                onPress={() =>
                  void run(
                    room.pinnedMessageId === selectedComment.id
                      ? { type: "unpinMessage", roomId: room.id }
                      : {
                          type: "pinMessage",
                          roomId: room.id,
                          messageId: selectedComment.id,
                        },
                    person,
                    () => {
                      setPanel(null);
                      setSelectedComment(null);
                    },
                  )
                }
              />
              <LiveButton
                secondary
                icon="trash-outline"
                label="Delete comment"
                disabled={busy}
                onPress={() =>
                  void run(
                    {
                      type: "deleteMessage",
                      roomId: room.id,
                      messageId: selectedComment.id,
                    },
                    person,
                    () => {
                      setPanel(null);
                      setSelectedComment(null);
                    },
                  )
                }
              />
              {selectedComment.person.id !== person.id &&
              selectedComment.person.id !== room.host.id ? (
                <LiveButton
                  secondary
                  danger
                  icon="mic-off-outline"
                  label={
                    room.mutedIds.includes(selectedComment.person.id)
                      ? `Unmute ${selectedComment.person.name}`
                      : `Mute ${selectedComment.person.name} in chat`
                  }
                  disabled={busy}
                  onPress={() =>
                    void run(
                      {
                        type: room.mutedIds.includes(selectedComment.person.id)
                          ? "unmute"
                          : "mute",
                        roomId: room.id,
                        person: selectedComment.person,
                      },
                      person,
                      () => {
                        setPanel(null);
                        setSelectedComment(null);
                      },
                    )
                  }
                />
              ) : null}
            </>
          ) : null}
          {panel === "viewer" && selectedViewer && host ? (
            <>
              <View style={s.card}>
                <View style={s.row}>
                  <LiveAvatar person={selectedViewer} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>{selectedViewer.name}</Text>
                    <Text style={s.body}>
                      {isAudioRoom ? "Listener" : "Viewer"}
                    </Text>
                  </View>
                </View>
              </View>
              <LiveButton
                icon={isAudioRoom ? "mic-outline" : "person-add-outline"}
                label={
                  room.invitations.some((i) => i.id === selectedViewer.id)
                    ? "Invited"
                    : isAudioRoom
                      ? "Invite to speak"
                      : "Invite on stage"
                }
                disabled={
                  busy ||
                  room.invitations.some((i) => i.id === selectedViewer.id)
                }
                onPress={() =>
                  void run(
                    {
                      type: "invite",
                      roomId: room.id,
                      person: selectedViewer,
                    },
                    person,
                    () => {
                      setPanel(null);
                      setSelectedViewer(null);
                    },
                  )
                }
              />
              {!isAudioRoom ? (
                <LiveButton
                  secondary
                  label={
                    room.mutedIds.includes(selectedViewer.id)
                      ? "Unmute chat"
                      : "Mute chat"
                  }
                  disabled={busy}
                  onPress={() =>
                    void run(
                      {
                        type: room.mutedIds.includes(selectedViewer.id)
                          ? "unmute"
                          : "mute",
                        roomId: room.id,
                        person: selectedViewer,
                      },
                      person,
                      () => {
                        setPanel(null);
                        setSelectedViewer(null);
                      },
                    )
                  }
                />
              ) : null}
              <LiveButton
                secondary
                danger
                label="Block from Live"
                disabled={busy}
                onPress={() =>
                  void run(
                    {
                      type: "block",
                      roomId: room.id,
                      person: selectedViewer,
                    },
                    person,
                    () => {
                      setPanel(null);
                      setSelectedViewer(null);
                    },
                  )
                }
              />
            </>
          ) : null}
          {panel === "people" ? (
            <>
              <Text style={s.body}>
                {room.guests.length} {room.guests.length === 1 ? "guest" : "guests"} on stage · {room.audience.length} watching
              </Text>
              {room.requests.length > 0 && host ? (
                <View style={ui.peopleGroup}>
                  <Text style={s.eyebrow}>
                    REQUESTS ({room.requests.length})
                  </Text>
                  {room.requests.map((p) => (
                    <View key={p.id} style={ui.personRow}>
                      <LiveAvatar person={p} size={38} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={s.label}>
                          {p.name}
                        </Text>
                        <Text style={ui.personSub}>Wants to join</Text>
                      </View>
                      <View style={ui.requestToastActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Decline ${p.name}`}
                          disabled={busy}
                          onPress={() =>
                            void run({
                              type: "reject",
                              roomId: room.id,
                              person: p,
                            })
                          }
                          style={({ pressed }) => [
                            ui.declineCircle,
                            { opacity: busy ? 0.45 : pressed ? 0.7 : 1 },
                          ]}
                        >
                          <Ionicons name="close" size={16} color="#FFFFFF" />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Accept ${p.name}`}
                          disabled={busy}
                          onPress={() =>
                            void run({
                              type: "accept",
                              roomId: room.id,
                              person: p,
                            })
                          }
                          style={({ pressed }) => [
                            ui.acceptPill,
                            { opacity: busy ? 0.45 : pressed ? 0.8 : 1 },
                          ]}
                        >
                          <Text style={ui.acceptPillText}>Accept</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}

              <View style={ui.peopleGroup}>
                <Text style={s.eyebrow}>ON STAGE</Text>
                <View style={ui.personRow}>
                  <LiveAvatar person={room.host} size={38} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={s.label}>
                      {room.host.name}
                    </Text>
                    <Text style={[ui.personSub, { color: "#0A84FF" }]}>
                      Host
                    </Text>
                  </View>
                </View>
                {room.guests.map((g) => (
                  <View key={g.id} style={ui.personRow}>
                    <LiveAvatar person={g} size={38} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={s.label}>
                        {g.name}
                      </Text>
                      <Text style={ui.personSub}>Co-host</Text>
                    </View>
                    {host ? (
                      <View style={ui.requestToastActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Put ${g.name} down from stage`}
                          disabled={busy}
                          onPress={() =>
                            void run({
                              type: "remove",
                              roomId: room.id,
                              person: g,
                            })
                          }
                          style={({ pressed }) => [
                            ui.removePill,
                            { opacity: busy ? 0.45 : pressed ? 0.75 : 1 },
                          ]}
                        >
                          <Text style={ui.removePillText}>Put down</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`More options for ${g.name}`}
                          onPress={() => {
                            setSelectedGuest(g);
                            setPanel("guest");
                          }}
                          style={({ pressed }) => [
                            ui.declineCircle,
                            { opacity: pressed ? 0.7 : 1 },
                          ]}
                        >
                          <Ionicons
                            name="ellipsis-horizontal"
                            size={16}
                            color="#FFFFFF"
                          />
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>

              {room.audience.filter(
                (p) =>
                  !room.guests.some((g) => g.id === p.id) &&
                  !room.requests.some((r) => r.id === p.id),
              ).length > 0 ? (
                <View style={ui.peopleGroup}>
                  <Text style={s.eyebrow}>
                    {isAudioRoom ? "LISTENERS" : "VIEWERS"}
                  </Text>
                  {room.audience
                    .filter(
                      (p) =>
                        !room.guests.some((g) => g.id === p.id) &&
                        !room.requests.some((r) => r.id === p.id),
                    )
                    .map((p) => {
                      const isInvited = room.invitations.some(
                        (i) => i.id === p.id,
                      );
                      return (
                        <View key={p.id} style={ui.personRow}>
                          <LiveAvatar person={p} size={36} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={s.label}>
                              {p.name}
                            </Text>
                          </View>
                          {host && p.id !== person.id ? (
                            <View style={ui.requestToastActions}>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={
                                  isInvited
                                    ? `${p.name} invited`
                                    : `Invite ${p.name}`
                                }
                                disabled={busy || isInvited}
                                onPress={() =>
                                  void run({
                                    type: "invite",
                                    roomId: room.id,
                                    person: p,
                                  })
                                }
                                style={({ pressed }) => [
                                  ui.inviteSmallPill,
                                  isInvited && ui.inviteSmallPillDone,
                                  {
                                    opacity:
                                      busy || isInvited
                                        ? 0.55
                                        : pressed
                                          ? 0.75
                                          : 1,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    ui.inviteSmallPillText,
                                    isInvited && { color: "#9CA3AF" },
                                  ]}
                                >
                                  {isInvited ? "Invited" : "Invite"}
                                </Text>
                              </Pressable>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`More options for ${p.name}`}
                                onPress={() => {
                                  setSelectedViewer(p);
                                  setPanel("viewer");
                                }}
                                style={({ pressed }) => [
                                  ui.declineCircle,
                                  { opacity: pressed ? 0.7 : 1 },
                                ]}
                              >
                                <Ionicons
                                  name="ellipsis-horizontal"
                                  size={16}
                                  color="#FFFFFF"
                                />
                              </Pressable>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                </View>
              ) : null}
              {host ? (
                <LiveButton
                  icon="person-add-outline"
                  label="Invite anyone"
                  onPress={() => setPanel("inviteFriends")}
                />
              ) : null}
            </>
          ) : null}
          {panel === "comments" ? (
            <LiveCommentsPanel
              room={room}
              person={person}
              host={host}
              isModerator={isModerator}
              busy={busy}
              message={message}
              onChangeMessage={setMessage}
              onSend={sendMessage}
              onModerate={(action) => void run(action)}
            />
          ) : null}
          {panel === "gifts" && giftsFeatureEnabled ? (
            <LiveGiftPicker
              balance={liveBalance(state, person.id)}
              recipient={room.host.name}
              enabled={room.giftsEnabled}
              busy={busy}
              onRecharge={coinsEnabled ? () => setPanel("recharge") : undefined}
              onSend={(gift) =>
                void run({
                  type: "gift",
                  roomId: room.id,
                  giftId: gift.id,
                  giftName: gift.name,
                  giftEmoji: gift.emoji,
                  coins: gift.coinCost,
                  transactionId: `gift_${person.id}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
                })
              }
            />
          ) : null}
          {panel === "recharge" && coinsEnabled ? (
            <LiveRecharge
              balance={liveBalance(state, person.id)}
              onDone={() => setPanel(giftsFeatureEnabled ? "gifts" : null)}
              onBalanceChange={onBalanceChange}
            />
          ) : null}
          {panel === "share" || panel === "inviteFriends" ? (
            <LiveSharePanel
              room={room}
              intent={panel === "inviteFriends" ? "invite" : "share"}
              onExternalShare={() => {
                setPanel(null);
                setTimeout(externalShare, 260);
              }}
            />
          ) : null}
          {panel === "report" ? (
            <LiveReportForm
              room={room}
              person={person}
              broadcast={!!broadcast}
              onDone={() => setPanel(null)}
              onLeave={() => {
                setPanel(null);
                void run({ type: "leave", roomId: room.id }, person, onClose);
              }}
            />
          ) : null}
          {panel === "topic" ? (
            <>
              <TextInput
                accessibilityLabel="Live topic"
                value={topicDraft}
                onChangeText={setTopicDraft}
                maxLength={80}
                placeholder="Add a topic…"
                placeholderTextColor={c.muted}
                style={s.input}
              />
              <LiveButton
                label="Save"
                disabled={busy || topicDraft.trim() === room.title}
                onPress={() =>
                  void run(
                    { type: "updateTopic", roomId: room.id, title: topicDraft },
                    person,
                    () => setPanel(null),
                  )
                }
              />
              <LiveButton
                secondary
                label="Cancel"
                onPress={() => setPanel(null)}
              />
            </>
          ) : null}
          {panel === "settings" ? (
            <>
              {host ? (
                <LiveButton
                  secondary
                  icon="create-outline"
                  label="Edit topic"
                  onPress={() => {
                    setTopicDraft(room.title);
                    setPanel("topic");
                  }}
                />
              ) : null}
              <LiveButton
                secondary
                iconElement={<EventisShareIcon size={19} color="#FFFFFF" />}
                label="Share Live"
                onPress={share}
              />
              {!isAudioRoom ? (
                <LiveButton
                  secondary
                  icon={chatVisible ? "eye-off-outline" : "eye-outline"}
                  label={chatVisible ? "Hide comments" : "Show comments"}
                  onPress={() => {
                    setChatVisible((v) => !v);
                    setPanel(null);
                  }}
                />
              ) : null}
              {host ? (
                <>
                  {!isAudioRoom ? (
                    <>
                      <LiveButton
                        secondary
                        icon="chatbubbles-outline"
                        label="Manage comments"
                        onPress={() => setPanel("comments")}
                      />
                      <LiveButton
                        secondary
                        icon={room.chatEnabled ? "pause-circle-outline" : "play-circle-outline"}
                        label={room.chatEnabled ? "Pause chat" : "Enable chat"}
                        disabled={busy}
                        onPress={() =>
                          void run({
                            type: "settings",
                            roomId: room.id,
                            chatEnabled: !room.chatEnabled,
                            giftsEnabled: room.giftsEnabled,
                          })
                        }
                      />
                      <LiveButton
                        secondary
                        icon="trash-outline"
                        label="Clear comments"
                        disabled={busy || room.messages.length === 0}
                        onPress={() => void run({ type: "clearMessages", roomId: room.id })}
                      />
                    </>
                  ) : null}
                  <LiveButton
                    danger
                    label="End Live"
                    onPress={() => setPanel("leave")}
                  />
                </>
              ) : (
                <LiveButton
                  secondary
                  danger
                  icon="flag-outline"
                  label="Report Live"
                  onPress={() => setPanel("report")}
                />
              )}
            </>
          ) : null}
        </LiveSheet>
      ) : null}
    </View>
  );
}

const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#08080A" },
  footerMedia: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 8,
    gap: 8,
  },
  hostInviteQuickPill: {
    height: 44,
    paddingHorizontal: 15,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.44)",
  },
  hostInviteQuickText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  leaveStageCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 6,
  },
  headerCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.11)",
  },
  hostEndPill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(239, 68, 68, 0.88)",
  },
  hostEndPillText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  speakerBtnOn: {
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderColor: "rgba(10, 132, 255, 0.36)",
  },
  subHeaderRow: {
    gap: 7,
    paddingTop: 4,
    paddingLeft: 2,
  },
  actionCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(8, 8, 10, 0.56)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  likePillBtnActive: {
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderColor: "rgba(10, 132, 255, 0.44)",
  },
  reactionTray: {
    position: "absolute",
    right: 14,
    zIndex: 26,
    elevation: 26,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(20, 20, 26, 0.94)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.34)",
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 8,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.38,
    shadowRadius: 14,
  },
  reactionTrayBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  reactionTrayEmoji: {
    fontSize: 22,
  },
  speakerHintPill: {
    alignSelf: "flex-end",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(12, 12, 16, 0.84)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.36)",
  },
  speakerHintText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  publisherControls: { gap: 5, paddingTop: 3 },
  publisherLabel: { color: "#A7B8CE", fontSize: 10, fontFamily: "Inter_500Medium", paddingLeft: 3 },
  stageHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  stageMeta: { color: "#A4B2C7", fontSize: 10, fontFamily: "Inter_500Medium", flexShrink: 1 },
  joinChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, minHeight: 32, borderRadius: 18, backgroundColor: "#142338" },
  joinText: { color: c.blue, fontSize: 11, fontFamily: "Inter_600SemiBold" },
  sharedBottom: { paddingTop: 6, backgroundColor: "transparent" },
  mediaToolbar: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 18, paddingVertical: 8 },
  topShade: { position: "absolute", top: 0, left: 0, right: 0, height: 200 },
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 24,
    elevation: 24,
    paddingHorizontal: 14,
    gap: 8,
  },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  hostChip: {
    flexShrink: 1,
    maxWidth: 215,
    height: 40,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    paddingLeft: 5,
    paddingRight: 13,
    borderRadius: 20,
  },
  hostNameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  hostName: { color: "#FFFFFF", fontFamily: "Inter_600SemiBold", fontSize: 13, flexShrink: 1, letterSpacing: -0.1 },
  hostMeta: { flexDirection: "row", alignItems: "center", gap: 4 },
  liveDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#FF4D5E" },
  liveText: {
    color: "#FF6B7A",
    fontSize: 9.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
  },
  timerSep: {
    color: "rgba(255, 255, 255, 0.35)",
    fontSize: 10,
  },
  timer: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 10,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
  },
  audience: {
    height: 36,
    minWidth: 46,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.11)",
    borderRadius: 18,
  },
  audienceCount: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    fontVariant: ["tabular-nums"],
  },
  requestDot: {
    position: "absolute",
    top: -1,
    right: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#0A84FF",
  },
  roomTitle: {
    color: "#FFFFFF",
    fontSize: 16.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.3,
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowRadius: 4,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "92%",
  },
  rail: { position: "absolute", right: 14, alignItems: "center", gap: 15 },
  reaction: { position: "absolute", bottom: 180, right: 22, fontSize: 56 },
  bottomAnchor: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    elevation: 20,
    paddingTop: 36,
  },
  bottomContent: { paddingLeft: 14, gap: 10, marginBottom: 4 },
  commentName: {
    color: "#FFFFFFB3",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    textShadowColor: "#000",
    textShadowRadius: 4,
  },
  commentText: {
    color: "#FFF",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
    textShadowColor: "#000",
    textShadowRadius: 4,
  },
  pinnedComment: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(12, 12, 16, 0.78)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.44)",
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  pinnedBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  pinnedAuthor: {
    color: "#0A84FF",
    fontFamily: "Inter_700Bold",
  },
  pinnedCommentText: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_500Medium",
  },
  pinnedClose: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  composerRow: {
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  composerIdle: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(12, 12, 16, 0.56)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    justifyContent: "center",
    paddingHorizontal: 15,
  },
  composerIdleText: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  typingBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 28,
    elevation: 28,
  },
  typingDock: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 30,
    elevation: 30,
    backgroundColor: "rgba(12, 12, 16, 0.94)",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.12)",
    paddingTop: 8,
    paddingHorizontal: 12,
    gap: 8,
  },
  quickStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  emojiStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  emojiChip: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  emojiChipText: {
    fontSize: 15,
  },
  pinTogglePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 15,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.42)",
  },
  pinTogglePillActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  pinToggleText: {
    color: "#0A84FF",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  pinToggleTextActive: {
    color: "#FFFFFF",
  },
  typingInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  typingInputBox: {
    flex: 1,
    minHeight: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255, 255, 255, 0.09)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 6,
  },
  typingInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    paddingVertical: 9,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: "#FFFFFF",
  },
  charCount: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  sendCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  sendCircleIdle: {
    backgroundColor: "rgba(255, 255, 255, 0.10)",
  },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(21, 21, 25, 0.90)",
    borderRadius: 12,
    padding: 11,
  },
  noticeText: {
    flex: 1,
    color: "#FFF",
    fontSize: 11,
    lineHeight: 16,
    fontFamily: "Inter_400Regular",
  },
  eventChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "88%",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.30)",
    borderRadius: 999,
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  eventText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
  },
  audioCallDockWrap: {
    alignItems: "center",
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  audioCallDock: {
    width: "100%",
    maxWidth: 400,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(20, 20, 26, 0.92)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 18,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 10,
  },
  callBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 8.5,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  callBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
  },
  audioRequestPill: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.36)",
    paddingHorizontal: 14,
  },
  audioRequestPillActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  audioRequestPillText: {
    color: "#FFFFFF",
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  audioRequestPillTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  audioInvitedHint: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    paddingHorizontal: 14,
  },
  audioInvitedHintText: {
    color: "rgba(255, 255, 255, 0.65)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  callControlItem: {
    alignItems: "center",
    gap: 4,
    minWidth: 50,
  },
  callCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  callCircleBtnActive: {
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderColor: "rgba(10, 132, 255, 0.44)",
  },
  callMicBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  callMicBtnMuted: {
    backgroundColor: "rgba(239, 68, 68, 0.28)",
    borderWidth: 1,
    borderColor: "rgba(255, 130, 145, 0.55)",
  },
  callHangupBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
  },
  callControlLabel: {
    color: "rgba(255, 255, 255, 0.82)",
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
  },
  inviteCard: {
    backgroundColor: "rgba(22, 22, 28, 0.96)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.42)",
    borderRadius: 22,
    padding: 14,
    gap: 12,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.38,
    shadowRadius: 14,
  },
  inviteCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  inviteCardActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  declineBtnPill: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
  },
  declineBtnPillText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  joinBtnPill: {
    flex: 1,
    height: 38,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#0A84FF",
  },
  joinBtnPillText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  requestToast: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "rgba(16, 16, 20, 0.88)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: 999,
    paddingVertical: 7,
    paddingLeft: 8,
    paddingRight: 8,
  },
  requestToastInfo: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  requestToastName: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  requestToastSub: {
    color: "rgba(255, 255, 255, 0.68)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  requestToastActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  inviteIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  declineCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  acceptPill: {
    height: 34,
    paddingHorizontal: 15,
    borderRadius: 17,
    backgroundColor: "#0A84FF",
    alignItems: "center",
    justifyContent: "center",
  },
  acceptPillText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  peopleGroup: {
    gap: 10,
  },
  personRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  personSub: {
    color: "#9CA3AF",
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  removePill: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: "rgba(255, 93, 108, 0.18)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 93, 108, 0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  removePillText: {
    color: "#FF8A96",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  inviteSmallPill: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  inviteSmallPillDone: {
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  inviteSmallPillText: {
    color: "#0A84FF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
});
