import { Ionicons } from "@expo/vector-icons";
import React, { type ComponentRef, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { getMessageRole, type LiveAction, type LiveMessageRole, type LivePerson, type LiveRoom } from "@/services/liveState";
import { LiveAvatar, liveColors as c, liveStyles as s } from "./LivePrimitives";

function roleBadgeLabel(role: LiveMessageRole): string | null {
  if (role === "host") return "HOST";
  if (role === "moderator") return "MOD";
  if (role === "cohost") return "CO-HOST";
  return null;
}

/** The full chronological comment history + its own composer — extracted out of
 * LiveRoomView so it can live inside the "comments" LiveSheet panel instead of the
 * fixed inline list. Moderation (pin/delete) reuses the same `onModerate` dispatch
 * the rest of the room's host controls go through, so it stays in sync everywhere. */
export function LiveCommentsPanel({
  room,
  person,
  host,
  isModerator,
  busy,
  message,
  onChangeMessage,
  onSend,
  onModerate,
}: {
  room: LiveRoom;
  person: LivePerson;
  host: boolean;
  isModerator: boolean;
  busy: boolean;
  message: string;
  onChangeMessage: (text: string) => void;
  onSend: () => void;
  onModerate: (action: LiveAction) => void;
}) {
  const chat = useRef<ComponentRef<typeof ScrollView>>(null);
  const followChat = useRef(true);
  const muted = room.mutedIds.includes(person.id);
  const canType = (room.chatEnabled || host) && !muted;

  return (
    <>
      <ScrollView
        ref={chat}
        style={{ maxHeight: 420 }}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          followChat.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 48;
        }}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (followChat.current) chat.current?.scrollToEnd({ animated: true });
        }}
        contentContainerStyle={{ gap: 14, paddingBottom: 4 }}
        keyboardShouldPersistTaps="handled"
      >
        {room.messages.length === 0 ? (
          <Text style={s.body}>No comments yet. Be the first to say something.</Text>
        ) : null}
        {room.messages.slice(-150).map((m) => {
          const role = getMessageRole(room, m.person.id);
          const badge = roleBadgeLabel(role);
          return (
            <View key={m.id} style={styles.row}>
              <LiveAvatar person={m.person} size={28} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.nameRow}>
                  <Text style={s.label}>{m.person.name}</Text>
                  {badge ? <Text style={styles.badge}>{badge}</Text> : null}
                  {room.pinnedMessageId === m.id ? <Ionicons name="pin" size={12} color={c.blue} /> : null}
                </View>
                <Text style={[s.body, m.kind === "gift" ? { color: c.blue } : null]}>{m.text}</Text>
              </View>
              {isModerator && m.kind === "chat" ? (
                <View style={styles.modRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={room.pinnedMessageId === m.id ? "Unpin comment" : "Pin comment"}
                    hitSlop={6}
                    onPress={() =>
                      onModerate(
                        room.pinnedMessageId === m.id
                          ? { type: "unpinMessage", roomId: room.id }
                          : { type: "pinMessage", roomId: room.id, messageId: m.id },
                      )
                    }
                    style={[
                      styles.pinPill,
                      room.pinnedMessageId === m.id && styles.pinPillActive,
                    ]}
                  >
                    <Ionicons
                      name={room.pinnedMessageId === m.id ? "pin" : "pin-outline"}
                      size={13}
                      color={room.pinnedMessageId === m.id ? "#FFFFFF" : "#0A84FF"}
                    />
                    <Text
                      style={[
                        styles.pinPillText,
                        room.pinnedMessageId === m.id && styles.pinPillTextActive,
                      ]}
                    >
                      {room.pinnedMessageId === m.id ? "Pinned" : "Pin"}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Delete comment"
                    hitSlop={8}
                    onPress={() => onModerate({ type: "deleteMessage", roomId: room.id, messageId: m.id })}
                    style={styles.deleteBtn}
                  >
                    <Ionicons name="trash-outline" size={15} color={c.muted} />
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      <View style={styles.composer}>
        <TextInput
          accessibilityLabel="Comment"
          value={message}
          onChangeText={onChangeMessage}
          maxLength={240}
          editable={canType}
          placeholder={muted ? "You’re muted" : canType ? "Say something…" : "Chat is paused"}
          placeholderTextColor={c.muted}
          style={[s.input, { flex: 1, minHeight: 44, paddingVertical: 10 }]}
          returnKeyType="send"
          onSubmitEditing={onSend}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send comment"
          accessibilityState={{ disabled: busy || !message.trim() }}
          disabled={busy || !message.trim()}
          onPress={onSend}
          style={[styles.send, { opacity: busy || !message.trim() ? 0.4 : 1 }]}
        >
          <Ionicons name="send" size={16} color="#FFFFFF" style={{ marginLeft: 1.5 }} />
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  badge: { color: c.blue, fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 0.3 },
  modRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  pinPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.38)",
  },
  pinPillActive: {
    backgroundColor: "#0A84FF",
    borderColor: "#0A84FF",
  },
  pinPillText: {
    color: "#0A84FF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  pinPillTextActive: {
    color: "#FFFFFF",
  },
  deleteBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.06)",
  },
  composer: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 12 },
  send: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.blue, alignItems: "center", justifyContent: "center" },
});
