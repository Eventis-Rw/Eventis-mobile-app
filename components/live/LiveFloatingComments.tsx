import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { getMessageRole, type LiveMessageRole, type LiveRoom } from "@/services/liveState";
import {
  assignLane,
  createLaneSchedulerState,
  estimateCommentWidth,
  isTooStaleToSchedule,
  laneCountForWidth,
  MAX_QUEUE_BACKLOG,
  pushWithBacklogCap,
  resizeLaneScheduler,
  type LaneSchedulerState,
} from "@/services/liveCommentLanes";
import { LiveAvatar, liveColors as c } from "./LivePrimitives";

/** Reserves space for the right-edge control rail so in-flight lanes never need
 * to jump targets when the rail toggles with `typing` (see LiveRoomView). */
const RAIL_SAFE_MARGIN = 72;
const CHAT_TICK_MS = 200;
const LANE_HEIGHT = 34;
const LANE_GAP = 6;

const GIFT_CONCURRENT = 2;
const GIFT_QUEUE_CAP = 6;
const GIFT_COMBO_WINDOW_MS = 2500;
const GIFT_MAX_LIFE_MS = 6000;

const TOAST_CONCURRENT = 1;
const TOAST_QUEUE_CAP = 5;
const TOAST_LIFE_MS = 2500;

type ChatItem = {
  id: string;
  name: string;
  avatar?: string;
  text: string;
  role: LiveMessageRole;
  lane: number;
  startAt: number;
  durationMs: number;
  width: number;
};
type PendingChat = { id: string; name: string; avatar?: string; text: string; role: LiveMessageRole; width: number };
type GiftCardState = {
  key: string;
  senderName: string;
  recipientName: string;
  emoji: string;
  giftName: string;
  qty: number;
  startedAt: number;
  expiresAt: number;
};
type PendingGift = { key: string; senderName: string; recipientName: string; emoji: string; giftName: string };
type ToastItem = { key: string; text: string; expiresAt: number };

interface Props {
  room: Pick<LiveRoom, "host" | "guests" | "moderatorIds" | "messages">;
  width: number;
  areaTop: number;
  areaBottom: number;
  visible: boolean;
}

/** Gift messages are already formatted as "{emoji} sent {name} · {coins} coins"
 * (see services/liveState.ts) — parsed here instead of duplicating the catalog lookup. */
function parseGiftText(text: string): { emoji: string; giftName: string } | null {
  const match = /^(\S+) sent (.+) · \d+ coins$/.exec(text);
  return match ? { emoji: match[1], giftName: match[2] } : null;
}

function roleBadgeLabel(role: LiveMessageRole): string | null {
  if (role === "host") return "HOST";
  if (role === "moderator") return "MOD";
  if (role === "cohost") return "CO-HOST";
  return null;
}

function sameIdList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Only re-render this subtree when something it actually draws changed — not on
 * the 1s `now` tick LiveRoomView re-renders on regardless of chat activity. */
function arePropsEqual(prev: Props, next: Props): boolean {
  if (prev.visible !== next.visible) return false;
  if (prev.width !== next.width) return false;
  if (prev.areaTop !== next.areaTop || prev.areaBottom !== next.areaBottom) return false;
  if (prev.room.messages.length !== next.room.messages.length) return false;
  for (let i = 0; i < prev.room.messages.length; i++) {
    if (prev.room.messages[i].id !== next.room.messages[i].id) return false;
  }
  if (prev.room.host.id !== next.room.host.id) return false;
  if (!sameIdList(prev.room.guests.map((g) => g.id), next.room.guests.map((g) => g.id))) return false;
  if (!sameIdList(prev.room.moderatorIds ?? [], next.room.moderatorIds ?? [])) return false;
  return true;
}

export const LiveFloatingComments = React.memo(function LiveFloatingComments({
  room,
  width,
  areaTop,
  areaBottom,
  visible,
}: Props) {
  const trackWidth = width;
  const laneCount = laneCountForWidth(trackWidth);
  const schedulerRef = useRef<LaneSchedulerState | null>(null);
  if (!schedulerRef.current) schedulerRef.current = createLaneSchedulerState(laneCount, Date.now());
  useEffect(() => {
    resizeLaneScheduler(schedulerRef.current!, laneCount, Date.now());
  }, [laneCount]);

  const seenIds = useRef<Set<string>>(new Set());
  const seeded = useRef(false);
  const pendingChatRef = useRef<PendingChat[]>([]);
  const pendingGiftRef = useRef<PendingGift[]>([]);
  const pendingToastRef = useRef<{ key: string; text: string }[]>([]);

  const [activeChat, setActiveChat] = useState<ChatItem[]>([]);
  const [activeGifts, setActiveGifts] = useState<GiftCardState[]>([]);
  const [activeToasts, setActiveToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    if (!seeded.current) {
      // Mounting mid-stream: don't dump up to 150 messages of history onto the overlay at once.
      seeded.current = true;
      for (const m of room.messages) seenIds.current.add(m.id);
      return;
    }
    const currentIds = new Set(room.messages.map((m) => m.id));
    setActiveChat((prev) => prev.filter((i) => currentIds.has(i.id)));
    pendingChatRef.current = pendingChatRef.current.filter((i) => currentIds.has(i.id));

    for (const m of room.messages) {
      if (seenIds.current.has(m.id)) continue;
      seenIds.current.add(m.id);
      if (!visible) continue;
      if (m.kind === "chat") {
        const role = getMessageRole(room, m.person.id);
        const w = estimateCommentWidth(m.person.name, m.text, role !== "viewer", trackWidth);
        pushWithBacklogCap(
          pendingChatRef.current,
          { id: m.id, name: m.person.name, avatar: m.person.avatar, text: m.text, role, width: w },
          MAX_QUEUE_BACKLOG,
        );
      } else if (m.kind === "gift") {
        const parsed = parseGiftText(m.text);
        pushWithBacklogCap(
          pendingGiftRef.current,
          {
            key: m.id,
            senderName: m.person.name,
            recipientName: room.host.name,
            emoji: parsed?.emoji ?? "🎁",
            giftName: parsed?.giftName ?? "a gift",
          },
          GIFT_QUEUE_CAP,
        );
      } else {
        pushWithBacklogCap(pendingToastRef.current, { key: m.id, text: m.text }, TOAST_QUEUE_CAP);
      }
    }
    // Re-running on every message-id change is the point: this is the diff loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.messages, visible, trackWidth]);

  useEffect(() => {
    if (!visible) return;
    const interval = setInterval(() => {
      const now = Date.now();
      const scheduler = schedulerRef.current!;
      if (pendingChatRef.current.length > 0) {
        const admitted: ChatItem[] = [];
        while (pendingChatRef.current.length > 0) {
          if (isTooStaleToSchedule(scheduler, now)) {
            pendingChatRef.current.shift();
            continue;
          }
          const next = pendingChatRef.current.shift()!;
          const { lane, startAt, durationMs } = assignLane(scheduler, now, next.width, trackWidth);
          admitted.push({ ...next, lane, startAt, durationMs });
        }
        if (admitted.length > 0) setActiveChat((prev) => [...prev, ...admitted]);
      }
      if (pendingGiftRef.current.length > 0 || activeGifts.length) {
        setActiveGifts((prev) => {
          let next = prev.filter((g) => g.expiresAt > now);
          while (next.length < GIFT_CONCURRENT && pendingGiftRef.current.length > 0) {
            const g = pendingGiftRef.current.shift()!;
            const match = next.find(
              (card) => card.senderName === g.senderName && card.giftName === g.giftName && now - card.startedAt < GIFT_COMBO_WINDOW_MS,
            );
            if (match) {
              next = next.map((card) =>
                card === match
                  ? { ...card, qty: card.qty + 1, expiresAt: Math.min(card.startedAt + GIFT_MAX_LIFE_MS, now + GIFT_COMBO_WINDOW_MS) }
                  : card,
              );
            } else {
              next = [
                ...next,
                { key: g.key, senderName: g.senderName, recipientName: g.recipientName, emoji: g.emoji, giftName: g.giftName, qty: 1, startedAt: now, expiresAt: now + GIFT_COMBO_WINDOW_MS },
              ];
            }
          }
          return next;
        });
      }
      if (pendingToastRef.current.length > 0 || activeToasts.length) {
        setActiveToasts((prev) => {
          let next = prev.filter((t) => t.expiresAt > now);
          while (next.length < TOAST_CONCURRENT && pendingToastRef.current.length > 0) {
            const t = pendingToastRef.current.shift()!;
            next = [...next, { key: t.key, text: t.text, expiresAt: now + TOAST_LIFE_MS }];
          }
          return next;
        });
      }
    }, CHAT_TICK_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, trackWidth]);

  if (!visible) return null;

  const totalLanesHeight = laneCount * (LANE_HEIGHT + LANE_GAP);
  const rawLanesTop = areaTop + Math.max(0, (areaBottom - areaTop) * 0.35);
  const lanesTop = Math.min(rawLanesTop, Math.max(areaTop, areaBottom - totalLanesHeight));

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      <View style={{ position: "absolute", top: areaTop, left: 14, right: RAIL_SAFE_MARGIN, gap: 6 }}>
        {activeGifts.map((g) => (
          <GiftSpotlightCard key={g.key} card={g} />
        ))}
        {activeToasts.map((t) => (
          <SystemToast key={t.key} text={t.text} />
        ))}
      </View>
      {activeChat.map((item) => (
        <ChatBubble
          key={item.id}
          item={item}
          trackWidth={trackWidth}
          top={lanesTop + item.lane * (LANE_HEIGHT + LANE_GAP)}
          onDone={(id) => setActiveChat((prev) => prev.filter((i) => i.id !== id))}
        />
      ))}
    </View>
  );
}, arePropsEqual);

function ChatBubble({
  item,
  trackWidth,
  top,
  onDone,
}: {
  item: ChatItem;
  trackWidth: number;
  top: number;
  onDone: (id: string) => void;
}) {
  const x = useSharedValue(trackWidth);
  useEffect(() => {
    const delay = Math.max(0, item.startAt - Date.now());
    x.value = withDelay(
      delay,
      withTiming(-item.width, { duration: item.durationMs, easing: Easing.linear }, (finished) => {
        if (finished) runOnJS(onDone)(item.id);
      }),
    );
    return () => cancelAnimation(x);
    // One-shot per mounted item: item/onDone never change for a given id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const badge = roleBadgeLabel(item.role);
  return (
    <Animated.View style={[styles.bubbleWrap, { top, width: item.width }, style]}>
      <LiveAvatar person={{ id: item.id, name: item.name, avatar: item.avatar }} size={22} />
      <View style={styles.bubble}>
        <View style={styles.bubbleNameRow}>
          <Text numberOfLines={1} style={styles.bubbleName}>
            {item.name}
          </Text>
          {badge ? <Text style={styles.bubbleBadge}>{badge}</Text> : null}
        </View>
        <Text numberOfLines={1} style={styles.bubbleText}>
          {item.text}
        </Text>
      </View>
    </Animated.View>
  );
}

function GiftSpotlightCard({ card }: { card: GiftCardState }) {
  const scale = useSharedValue(0.6);
  const opacity = useSharedValue(0);
  useEffect(() => {
    scale.value = withSpring(1, { damping: 11 });
    opacity.value = withTiming(1, { duration: 200 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[styles.giftCard, style]}>
      <Text style={styles.giftEmoji}>{card.emoji}</Text>
      <Text numberOfLines={1} style={styles.giftText}>
        <Text style={styles.giftSender}>{card.senderName}</Text> sent {card.giftName} to {card.recipientName}
      </Text>
      {card.qty > 1 ? <Text style={styles.giftQty}>{`x${card.qty}`}</Text> : null}
    </Animated.View>
  );
}

function SystemToast({ text }: { text: string }) {
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.value = withTiming(1, { duration: 200 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View style={[styles.toast, style]}>
      <Text numberOfLines={1} style={styles.toastText}>
        {text}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bubbleWrap: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: LANE_HEIGHT,
  },
  bubble: {
    flexShrink: 1,
    backgroundColor: "rgba(8,12,22,0.56)",
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 1,
  },
  bubbleNameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  bubbleName: { color: "#FFFFFFCC", fontSize: 10, fontFamily: "Inter_600SemiBold" },
  bubbleBadge: { color: c.blue, fontSize: 8, fontFamily: "Inter_700Bold", letterSpacing: 0.3 },
  bubbleText: { color: "#FFF", fontSize: 12, fontFamily: "Inter_400Regular" },
  giftCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    maxWidth: "88%",
    backgroundColor: "rgba(56,189,248,0.22)",
    borderWidth: 1,
    borderColor: "rgba(56,189,248,0.5)",
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  giftEmoji: { fontSize: 20 },
  giftText: { color: "#FFF", fontSize: 12, fontFamily: "Inter_400Regular", flexShrink: 1 },
  giftSender: { fontFamily: "Inter_700Bold" },
  giftQty: { color: c.blue, fontSize: 12, fontFamily: "Inter_700Bold" },
  toast: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  toastText: { color: "#FFFFFFE6", fontSize: 11, fontFamily: "Inter_500Medium" },
});
