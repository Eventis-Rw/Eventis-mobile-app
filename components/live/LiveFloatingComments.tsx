import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import {
  getMessageRole,
  type LiveMessage,
  type LiveMessageRole,
  type LiveMode,
  type LiveRoom,
} from "@/services/liveState";
import { LiveAvatar } from "./LivePrimitives";

/** Reserves space on the right for the TikTok-style floating reaction stream. */
const RIGHT_REACTION_GUTTER = 74;
const MAX_VISIBLE_MESSAGES = 40;
const GIFT_CONCURRENT = 2;
const GIFT_COMBO_WINDOW_MS = 3200;
const GIFT_MAX_LIFE_MS = 6500;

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

interface Props {
  room: Pick<
    LiveRoom,
    "host" | "guests" | "moderatorIds" | "messages" | "pinnedMessageId"
  >;
  mode?: LiveMode;
  width: number;
  areaTop: number;
  areaBottom: number;
  visible: boolean;
  onSelectMessage?: (message: LiveMessage) => void;
  onUnpinMessage?: () => void;
}

function parseGiftText(text: string): { emoji: string; giftName: string } | null {
  const full = /^(\S+)\s+sent\s+(.+?)\s+·\s+\d+\s+coins$/i.exec(text);
  if (full) return { emoji: full[1], giftName: full[2] };
  const simple = /^sent\s+(.+)$/i.exec(text);
  if (simple) return { emoji: "🎁", giftName: simple[1] };
  return null;
}

function roleBadge(role: LiveMessageRole): {
  label: string;
  bg: string;
  fg: string;
} | null {
  if (role === "host")
    return { label: "HOST", bg: "#0A84FF", fg: "#FFFFFF" };
  if (role === "cohost")
    return {
      label: "GUEST",
      bg: "rgba(10, 132, 255, 0.22)",
      fg: "#0A84FF",
    };
  if (role === "moderator")
    return {
      label: "MOD",
      bg: "rgba(56, 189, 248, 0.22)",
      fg: "#7DD3FC",
    };
  return null;
}

function sameIdList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function arePropsEqual(prev: Props, next: Props): boolean {
  if (prev.visible !== next.visible) return false;
  if (prev.mode !== next.mode) return false;
  if (prev.width !== next.width) return false;
  if (prev.areaTop !== next.areaTop || prev.areaBottom !== next.areaBottom)
    return false;
  if (prev.room.pinnedMessageId !== next.room.pinnedMessageId) return false;
  if (Boolean(prev.onSelectMessage) !== Boolean(next.onSelectMessage))
    return false;
  if (Boolean(prev.onUnpinMessage) !== Boolean(next.onUnpinMessage))
    return false;
  if (prev.room.messages.length !== next.room.messages.length) return false;
  for (let i = 0; i < prev.room.messages.length; i++) {
    if (prev.room.messages[i].id !== next.room.messages[i].id) return false;
  }
  if (prev.room.host.id !== next.room.host.id) return false;
  if (
    !sameIdList(
      prev.room.guests.map((g) => g.id),
      next.room.guests.map((g) => g.id),
    )
  )
    return false;
  if (!sameIdList(prev.room.moderatorIds ?? [], next.room.moderatorIds ?? []))
    return false;
  return true;
}

/**
 * TikTok / Instagram Live–style bottom-left comment stream.
 * Uses an inverted FlatList so the newest comment is always anchored cleanly
 * at the bottom (never clipped in half), while older comments glide upward and
 * softly fade out at the top edge.
 */
export const LiveFloatingComments = React.memo(function LiveFloatingComments({
  room,
  mode = "video",
  width,
  areaTop,
  areaBottom,
  visible,
  onSelectMessage,
  onUnpinMessage,
}: Props) {
  const seenGiftIds = useRef<Set<string>>(new Set());
  const seededGifts = useRef(false);
  const [activeGifts, setActiveGifts] = useState<GiftCardState[]>([]);

  const pinnedMessage = useMemo(
    () =>
      room.pinnedMessageId
        ? room.messages.find((m) => m.id === room.pinnedMessageId)
        : undefined,
    [room.messages, room.pinnedMessageId],
  );

  // Reversed for inverted FlatList: index 0 is always the newest comment at the bottom.
  // Exclude the pinned message from the scrolling list so it renders cleanly pinned once right in the feed.
  const invertedMessages = useMemo(
    () =>
      room.messages
        .filter((m) => !pinnedMessage || m.id !== pinnedMessage.id)
        .slice(-MAX_VISIBLE_MESSAGES)
        .reverse(),
    [room.messages, pinnedMessage],
  );

  // Track incoming gifts for TikTok-style slide-in combo banners
  useEffect(() => {
    if (!seededGifts.current) {
      seededGifts.current = true;
      for (const m of room.messages) {
        if (m.kind === "gift") seenGiftIds.current.add(m.id);
      }
      return;
    }
    const now = Date.now();
    const freshGifts: LiveMessage[] = [];
    for (const m of room.messages) {
      if (m.kind !== "gift" || seenGiftIds.current.has(m.id)) continue;
      seenGiftIds.current.add(m.id);
      if (visible) freshGifts.push(m);
    }
    if (freshGifts.length === 0) return;

    setActiveGifts((prev) => {
      let next = prev.filter((g) => g.expiresAt > now);
      for (const m of freshGifts) {
        const parsed = parseGiftText(m.text);
        const giftName = parsed?.giftName ?? "a gift";
        const emoji = parsed?.emoji ?? "🎁";
        const match = next.find(
          (card) =>
            card.senderName === m.person.name &&
            card.giftName === giftName &&
            now - card.startedAt < GIFT_COMBO_WINDOW_MS,
        );
        if (match) {
          next = next.map((card) =>
            card === match
              ? {
                  ...card,
                  qty: card.qty + 1,
                  expiresAt: Math.min(
                    card.startedAt + GIFT_MAX_LIFE_MS,
                    now + GIFT_COMBO_WINDOW_MS,
                  ),
                }
              : card,
          );
        } else {
          next = [
            ...next.slice(-(GIFT_CONCURRENT - 1)),
            {
              key: m.id,
              senderName: m.person.name,
              recipientName: room.host.name,
              emoji,
              giftName,
              qty: 1,
              startedAt: now,
              expiresAt: now + GIFT_COMBO_WINDOW_MS,
            },
          ];
        }
      }
      return next;
    });
  }, [room.messages, room.host.name, visible]);

  // Expire gift combo cards automatically
  useEffect(() => {
    if (activeGifts.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setActiveGifts((prev) => {
        const kept = prev.filter((g) => g.expiresAt > now);
        return kept.length === prev.length ? prev : kept;
      });
    }, 400);
    return () => clearInterval(timer);
  }, [activeGifts.length]);

  if (!visible) return null;
  if (
    invertedMessages.length === 0 &&
    !pinnedMessage &&
    activeGifts.length === 0
  ) {
    return null;
  }

  const availableHeight = Math.max(110, areaBottom - areaTop);
  const feedHeight = Math.min(
    236,
    Math.max(120, availableHeight * 0.44),
  );
  const feedWidth = Math.min(
    316,
    Math.max(208, width - RIGHT_REACTION_GUTTER - 12),
  );

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.container,
        {
          top: areaTop,
          height: availableHeight,
          width: feedWidth,
        },
      ]}
    >
      {/* Slide-in gift combo banners directly above the vertical chat stream */}
      {activeGifts.length > 0 ? (
        <View pointerEvents="none" style={styles.giftStack}>
          {activeGifts.map((card) => (
            <GiftSpotlightCard key={card.key} card={card} />
          ))}
        </View>
      ) : null}

      {/* Pure transparent bottom-anchored chat stream directly over live video (no box/div background) */}
      <View pointerEvents="box-none" style={[styles.feedBox, { maxHeight: feedHeight }]}>
        {invertedMessages.length > 0 ? (
        <FlatList
          data={invertedMessages}
          inverted
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          style={[styles.feedList, { maxHeight: feedHeight }]}
          contentContainerStyle={styles.feedContent}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
          renderItem={({ item, index }) => {
            const role = getMessageRole(room, item.person.id);
            // Gently dissolve older comments near the top via row opacity instead of a dark overlay box
            const rowFade =
              index <= 3 ? 1 : index === 4 ? 0.62 : index === 5 ? 0.34 : 0.16;
            return (
              <CommentRow
                message={item}
                role={role}
                isPinned={false}
                rowFade={rowFade}
                onSelect={
                  onSelectMessage && item.kind === "chat"
                    ? () => onSelectMessage(item)
                    : undefined
                }
              />
            );
          }}
        />
        ) : null}
        {pinnedMessage ? (
          <View style={styles.pinnedInlineRow}>
            <Pressable
              disabled={!onSelectMessage}
              onPress={() => onSelectMessage?.(pinnedMessage)}
              style={({ pressed }) => [
                styles.pinnedInlinePress,
                { opacity: pressed && onSelectMessage ? 0.72 : 1 },
              ]}
            >
              <LiveAvatar person={pinnedMessage.person} size={22} />
              <View style={styles.chatBody}>
                <View style={styles.metaRow}>
                  <Ionicons name="pin" size={11} color="#0A84FF" />
                  <Text numberOfLines={1} style={styles.pinnedName}>
                    {pinnedMessage.person.name}
                  </Text>
                </View>
                <Text numberOfLines={2} style={styles.pinnedText}>
                  {pinnedMessage.text}
                </Text>
              </View>
            </Pressable>
            {onUnpinMessage ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Unpin comment"
                hitSlop={10}
                onPress={onUnpinMessage}
                style={({ pressed }) => [
                  styles.pinnedUnpin,
                  { opacity: pressed ? 0.6 : 1 },
                ]}
              >
                <Ionicons name="close" size={14} color="#0A84FF" />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}, arePropsEqual);

function CommentRow({
  message,
  role,
  isPinned,
  rowFade,
  onSelect,
}: {
  message: LiveMessage;
  role: LiveMessageRole;
  isPinned: boolean;
  rowFade: number;
  onSelect?: () => void;
}) {
  const translateY = useSharedValue(14);
  const opacity = useSharedValue(0);

  useEffect(() => {
    translateY.value = withTiming(0, {
      duration: 210,
      easing: Easing.out(Easing.cubic),
    });
    opacity.value = withTiming(1, {
      duration: 190,
      easing: Easing.out(Easing.quad),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value * rowFade,
    transform: [{ translateY: translateY.value }],
  }));

  if (message.kind === "system") {
    return (
      <Animated.View style={[styles.systemRow, animStyle]}>
        <View style={styles.systemDot} />
        <Text style={styles.systemText} numberOfLines={2}>
          {message.text}
        </Text>
      </Animated.View>
    );
  }

  if (message.kind === "gift") {
    return (
      <Animated.View style={[styles.giftRow, animStyle]}>
        <LiveAvatar person={message.person} size={24} />
        <View style={styles.chatBody}>
          <Text style={styles.giftRowText}>
            <Text style={styles.giftRowName}>{message.person.name} </Text>
            {message.text}
          </Text>
        </View>
      </Animated.View>
    );
  }

  const badge = roleBadge(role);

  const rowContent = (
    <Animated.View style={[styles.chatRow, animStyle]}>
      <LiveAvatar person={message.person} size={22} />
      <View style={styles.chatBody}>
        <View style={styles.metaRow}>
          {badge ? (
            <Text style={[styles.roleText, { color: badge.fg === "#FFFFFF" ? "#0A84FF" : badge.fg }]}>
              {badge.label}
            </Text>
          ) : null}
          <Text numberOfLines={1} style={styles.chatName}>
            {message.person.name}
          </Text>
          {isPinned ? (
            <Ionicons name="pin" size={10} color="#0A84FF" />
          ) : null}
        </View>
        <Text style={styles.chatText}>{message.text}</Text>
      </View>
    </Animated.View>
  );

  if (!onSelect) return rowContent;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Moderate ${message.person.name}'s comment`}
      onPress={onSelect}
      style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
    >
      {rowContent}
    </Pressable>
  );
}

function GiftSpotlightCard({ card }: { card: GiftCardState }) {
  const translateX = useSharedValue(-64);
  const scale = useSharedValue(0.88);
  const opacity = useSharedValue(0);

  useEffect(() => {
    translateX.value = withSpring(0, { damping: 14, stiffness: 170 });
    scale.value = withSpring(1, { damping: 11, stiffness: 180 });
    opacity.value = withTiming(1, { duration: 180 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: translateX.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View style={[styles.giftCard, style]}>
      <Text style={styles.giftEmoji}>{card.emoji}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={styles.giftSender}>
          {card.senderName}
        </Text>
        <Text numberOfLines={1} style={styles.giftSub}>
          sent {card.giftName}
        </Text>
      </View>
      <Text style={styles.giftQty}>{`x${card.qty}`}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 14,
    justifyContent: "flex-end",
    gap: 8,
    zIndex: 8,
  },
  giftStack: {
    gap: 6,
    marginBottom: 2,
  },
  feedBox: {
    width: "100%",
    backgroundColor: "transparent",
  },
  feedList: {
    flexGrow: 0,
    backgroundColor: "transparent",
  },
  feedContent: {
    // Inverted FlatList: paddingTop = visual bottom, paddingBottom = visual top
    paddingTop: 2,
    paddingBottom: 12,
    paddingHorizontal: 0,
  },
  chatRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 8,
    backgroundColor: "transparent",
  },
  chatBody: {
    flexShrink: 1,
    minWidth: 0,
    gap: 1,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  roleText: {
    fontSize: 9.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
  },
  chatName: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 11,
    lineHeight: 14,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
    textShadowColor: "rgba(0, 0, 0, 0.85)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  chatText: {
    color: "rgba(255, 255, 255, 0.96)",
    fontSize: 13,
    lineHeight: 17.5,
    fontFamily: "Inter_400Regular",
    textShadowColor: "rgba(0, 0, 0, 0.88)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  pinnedInlineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 8,
    backgroundColor: "transparent",
  },
  pinnedInlinePress: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  pinnedName: {
    color: "#0A84FF",
    fontSize: 11,
    lineHeight: 14,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
    textShadowColor: "rgba(0, 0, 0, 0.9)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  pinnedText: {
    color: "#0A84FF",
    fontSize: 13,
    lineHeight: 17.5,
    fontFamily: "Inter_600SemiBold",
    textShadowColor: "rgba(0, 0, 0, 0.92)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  pinnedUnpin: {
    paddingTop: 2,
    paddingLeft: 4,
  },
  systemRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 6,
    paddingVertical: 1,
    paddingLeft: 4,
  },
  systemDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: "rgba(10, 132, 255, 0.72)",
  },
  systemText: {
    color: "rgba(255, 255, 255, 0.62)",
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: "Inter_500Medium",
    flexShrink: 1,
    textShadowColor: "rgba(0, 0, 0, 0.82)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  giftRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 8,
    backgroundColor: "transparent",
    paddingVertical: 1,
  },
  giftRowName: {
    color: "#0A84FF",
    fontFamily: "Inter_700Bold",
  },
  giftRowText: {
    color: "#FDE68A",
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 1,
    textShadowColor: "rgba(0, 0, 0, 0.85)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  giftCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    maxWidth: "96%",
    backgroundColor: "rgba(20, 17, 8, 0.84)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.6)",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  giftEmoji: {
    fontSize: 22,
  },
  giftSender: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  giftSub: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  giftQty: {
    color: "#0A84FF",
    fontSize: 15,
    fontFamily: "Inter_800ExtraBold",
    marginLeft: 4,
  },
});
