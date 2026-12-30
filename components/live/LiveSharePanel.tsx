import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { EventisShareIcon } from "@/components/icons/EventisActionIcons";
import { useChatOptional } from "@/context/ChatContext";
import { useFindLoveChatOptional } from "@/context/FindLoveChatContext";
import { useFindLoveDemoOptional } from "@/context/FindLoveDemoContext";
import type { ChatContact } from "@/services/chatService";
import type { LiveRoom } from "@/services/liveState";
import { formatLiveChatMessage } from "@/utils/liveShareLink";
import { LiveAvatar, liveStyles as s } from "./LivePrimitives";

export function LiveSharePanel({
  room,
  intent = "share",
  onExternalShare,
}: {
  room: Pick<LiveRoom, "id" | "title" | "host" | "mode">;
  intent?: "share" | "invite";
  onExternalShare: () => void;
}) {
  const chat = useChatOptional();
  const findLoveChat = useFindLoveChatOptional();
  const findLoveDemo = useFindLoveDemoOptional();

  const [query, setQuery] = useState("");
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({});
  const [directoryResults, setDirectoryResults] = useState<ChatContact[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  const isInvite = intent === "invite";
  const actionLabel = isInvite ? "Invite" : "Send";
  const doneLabel = isInvite ? "Invited" : "Sent";

  const shareText = useMemo(
    () =>
      formatLiveChatMessage({
        roomId: room.id,
        hostName: room.host.name,
        title: room.title,
        mode: room.mode,
        intent: isInvite ? "invite" : "share",
      }),
    [room.id, room.title, room.host.name, room.mode, isInvite],
  );

  const conversations = chat?.conversations ?? [];
  const contacts = chat?.contacts ?? [];
  const loveConnections = findLoveDemo?.connections ?? [];

  const q = query.trim().toLowerCase();

  // Search all Eventis users (online or offline) when typing
  useEffect(() => {
    if (!chat?.searchUsers || q.length < 2) {
      setDirectoryResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void chat
        .searchUsers(query.trim(), 1)
        .then((page) => {
          if (!cancelled) setDirectoryResults(page.items ?? []);
        })
        .catch(() => {
          if (!cancelled) setDirectoryResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chat, q, query]);

  const filteredLove = useMemo(() => {
    if (!q) return loveConnections;
    return loveConnections.filter((p) =>
      `${p.username} ${p.neighborhood ?? ""} ${p.city ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [loveConnections, q]);

  const filteredGroups = useMemo(() => {
    const groups = conversations.filter((conv) => conv.isGroup);
    if (!q) return groups;
    return groups.filter((conv) =>
      `${conv.title ?? ""} ${conv.description ?? ""} ${conv.lastMessage ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [conversations, q]);

  const filteredChats = useMemo(() => {
    const direct = conversations.filter((conv) => !conv.isGroup);
    if (!q) return direct;
    return direct.filter((conv) => {
      const contact = chat?.getContact(conv.contactId);
      const label = `${contact?.name ?? ""} ${contact?.username ?? ""} ${conv.lastMessage ?? ""}`;
      return label.toLowerCase().includes(q);
    });
  }, [conversations, chat, q]);

  // All Eventis people (online or offline) not already listed in recent chats above
  const extraEventisUsers = useMemo(() => {
    const shownContactIds = new Set(
      filteredChats.filter((c) => !c.isGroup).map((c) => c.contactId),
    );
    const merged: ChatContact[] = [];
    const seen = new Set<string>();
    const add = (user: ChatContact) => {
      if (!user?.id || !user.isEventisUser || user.blocked) return;
      if (shownContactIds.has(user.id) || seen.has(user.id)) return;
      seen.add(user.id);
      merged.push(user);
    };
    for (const u of directoryResults) add(u);
    for (const u of contacts) {
      if (
        !q ||
        `${u.name} ${u.username ?? ""} ${u.headline ?? ""}`
          .toLowerCase()
          .includes(q)
      ) {
        add(u);
      }
    }
    return merged.slice(0, 40);
  }, [directoryResults, contacts, filteredChats, q]);

  const sendToConversation = async (convId: string) => {
    if (!chat || sentIds[convId] || sendingIds[convId]) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSendingIds((prev) => ({ ...prev, [convId]: true }));
    setError("");
    try {
      await chat.sendMessage(convId, shareText);
      setSentIds((prev) => ({ ...prev, [convId]: true }));
    } catch {
      setError("Couldn't send right now. Please try again.");
    } finally {
      setSendingIds((prev) => ({ ...prev, [convId]: false }));
    }
  };

  const sendToEventisUser = async (contact: ChatContact) => {
    const key = `user:${contact.id}`;
    if (!chat || sentIds[key] || sendingIds[key]) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSendingIds((prev) => ({ ...prev, [key]: true }));
    setError("");
    try {
      const conv = await chat.startConversation(contact.id);
      await chat.sendMessage(conv.id, shareText);
      setSentIds((prev) => ({ ...prev, [key]: true, [conv.id]: true }));
    } catch {
      setError(`Couldn't invite ${contact.name} right now. Try again.`);
    } finally {
      setSendingIds((prev) => ({ ...prev, [key]: false }));
    }
  };

  const sendToFindLove = async (profileId: string) => {
    const key = `love:${profileId}`;
    if (!findLoveChat || sentIds[key] || sendingIds[key]) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setSendingIds((prev) => ({ ...prev, [key]: true }));
    setError("");
    try {
      await findLoveChat.sendMessage(profileId, {
        kind: "text",
        text: shareText,
      });
      setSentIds((prev) => ({ ...prev, [key]: true }));
    } catch {
      setError("Couldn't send to FindLove right now. Try again.");
    } finally {
      setSendingIds((prev) => ({ ...prev, [key]: false }));
    }
  };

  const hasAny =
    (filteredGroups.length > 0 && !!chat) ||
    (filteredLove.length > 0 && !!findLoveChat) ||
    filteredChats.length > 0 ||
    extraEventisUsers.length > 0;

  return (
    <View style={styles.wrap}>
      {/* Search Bar */}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={16} color="rgba(255,255,255,0.48)" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search Eventis & FindLove…"
          placeholderTextColor="rgba(255,255,255,0.46)"
          style={styles.searchInput}
        />
        {searching ? (
          <ActivityIndicator size="small" color="#0A84FF" />
        ) : query ? (
          <Pressable hitSlop={8} onPress={() => setQuery("")}>
            <Ionicons
              name="close-circle"
              size={16}
              color="rgba(255,255,255,0.45)"
            />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      ) : null}

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
        {/* Eventis Groups (1-tap invite entire group) */}
        {filteredGroups.length > 0 && chat ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Ionicons name="people-circle" size={14} color="#0A84FF" />
              <Text style={styles.sectionLabel}>EVENTIS GROUPS</Text>
            </View>
            {filteredGroups.map((group) => {
              const name = group.title || "Eventis Group";
              const isSent = !!sentIds[group.id];
              const isBusy = !!sendingIds[group.id];
              return (
                <View key={group.id} style={styles.row}>
                  <LiveAvatar
                    person={{
                      id: group.id,
                      name,
                      avatar: group.avatarUrl || undefined,
                    }}
                    size={38}
                  />
                  <View style={styles.info}>
                    <Text numberOfLines={1} style={styles.name}>
                      {name}
                    </Text>
                    <Text numberOfLines={1} style={styles.sub}>
                      {group.memberCount
                        ? `${group.memberCount} members`
                        : "Group"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isSent
                        ? `${doneLabel} ${name}`
                        : `${actionLabel} group ${name}`
                    }
                    disabled={isSent || isBusy}
                    onPress={() => void sendToConversation(group.id)}
                    style={({ pressed }) => [
                      styles.sendBtn,
                      isSent ? styles.sendBtnDone : styles.sendBtnEventis,
                      { opacity: isBusy ? 0.6 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    {isSent ? (
                      <>
                        <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                        <Text style={styles.sendTextDone}>{doneLabel}</Text>
                      </>
                    ) : (
                      <Text style={styles.sendTextEventis}>
                        {isBusy ? "…" : actionLabel}
                      </Text>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* FindLove Connections (online or offline) */}
        {filteredLove.length > 0 && findLoveChat ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Ionicons name="heart" size={12} color="#DB2777" />
              <Text style={[styles.sectionLabel, { color: "#F472B6" }]}>
                FINDLOVE
              </Text>
            </View>
            {filteredLove.map((profile) => {
              const key = `love:${profile.id}`;
              const isSent = !!sentIds[key];
              const isBusy = !!sendingIds[key];
              return (
                <View key={`love-${profile.id}`} style={styles.row}>
                  {profile.imageUrl ? (
                    <Image
                      source={{ uri: profile.imageUrl }}
                      style={styles.avatar}
                    />
                  ) : (
                    <View
                      style={[
                        styles.avatarFallback,
                        { backgroundColor: "rgba(219, 39, 119, 0.24)" },
                      ]}
                    >
                      <Text style={[styles.avatarLetter, { color: "#F472B6" }]}>
                        {profile.username.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={styles.info}>
                    <Text numberOfLines={1} style={styles.name}>
                      {profile.username}
                    </Text>
                    <Text numberOfLines={1} style={styles.sub}>
                      {profile.neighborhood || profile.city || "FindLove"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isSent
                        ? `${doneLabel} ${profile.username}`
                        : `${actionLabel} ${profile.username} on FindLove`
                    }
                    disabled={isSent || isBusy}
                    onPress={() => void sendToFindLove(profile.id)}
                    style={({ pressed }) => [
                      styles.sendBtn,
                      isSent ? styles.sendBtnDone : styles.sendBtnLove,
                      { opacity: isBusy ? 0.6 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    {isSent ? (
                      <>
                        <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                        <Text style={styles.sendTextDone}>{doneLabel}</Text>
                      </>
                    ) : (
                      <Text style={styles.sendTextLove}>
                        {isBusy ? "…" : actionLabel}
                      </Text>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* Eventis Recent Chats & Groups */}
        {filteredChats.length > 0 && chat ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Ionicons name="chatbubble-ellipses" size={12} color="#0A84FF" />
              <Text style={styles.sectionLabel}>EVENTIS CHATS</Text>
            </View>
            {filteredChats.map((conv) => {
              const contact = chat.getContact(conv.contactId);
              const name =
                conv.isGroup && conv.title
                  ? conv.title
                  : contact?.name || "Eventis user";
              const avatar = conv.isGroup
                ? conv.avatarUrl
                : contact?.avatarUrl;
              const isOnline = !conv.isGroup && !!contact?.isOnline;
              const isSent = !!sentIds[conv.id];
              const isBusy = !!sendingIds[conv.id];
              return (
                <View key={conv.id} style={styles.row}>
                  <View style={styles.avatarWrap}>
                    <LiveAvatar
                      person={{ id: conv.id, name, avatar: avatar ?? undefined }}
                      size={38}
                    />
                    {isOnline ? <View style={styles.onlineDot} /> : null}
                  </View>
                  <View style={styles.info}>
                    <Text numberOfLines={1} style={styles.name}>
                      {name}
                    </Text>
                    <Text numberOfLines={1} style={styles.sub}>
                      {conv.isGroup
                        ? "Group"
                        : isOnline
                          ? "Online"
                          : contact?.headline || "Eventis"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isSent
                        ? `${doneLabel} ${name}`
                        : `${actionLabel} ${name} on Eventis`
                    }
                    disabled={isSent || isBusy}
                    onPress={() => void sendToConversation(conv.id)}
                    style={({ pressed }) => [
                      styles.sendBtn,
                      isSent ? styles.sendBtnDone : styles.sendBtnEventis,
                      { opacity: isBusy ? 0.6 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    {isSent ? (
                      <>
                        <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                        <Text style={styles.sendTextDone}>{doneLabel}</Text>
                      </>
                    ) : (
                      <Text style={styles.sendTextEventis}>
                        {isBusy ? "…" : actionLabel}
                      </Text>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}

        {/* All Eventis People (Contacts & Directory Search — Online or Offline) */}
        {extraEventisUsers.length > 0 && chat ? (
          <View style={styles.section}>
            <View style={styles.sectionHead}>
              <Ionicons name="people" size={12} color="#0A84FF" />
              <Text style={styles.sectionLabel}>PEOPLE ON EVENTIS</Text>
            </View>
            {extraEventisUsers.map((contact) => {
              const key = `user:${contact.id}`;
              const isSent = !!sentIds[key];
              const isBusy = !!sendingIds[key];
              return (
                <View key={key} style={styles.row}>
                  <View style={styles.avatarWrap}>
                    <LiveAvatar
                      person={{
                        id: contact.id,
                        name: contact.name,
                        avatar: contact.avatarUrl || undefined,
                      }}
                      size={38}
                    />
                    {contact.isOnline ? <View style={styles.onlineDot} /> : null}
                  </View>
                  <View style={styles.info}>
                    <Text numberOfLines={1} style={styles.name}>
                      {contact.name}
                    </Text>
                    <Text numberOfLines={1} style={styles.sub}>
                      {contact.isOnline
                        ? "Online"
                        : contact.username
                          ? `@${contact.username}`
                          : "Eventis"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      isSent
                        ? `${doneLabel} ${contact.name}`
                        : `${actionLabel} ${contact.name}`
                    }
                    disabled={isSent || isBusy}
                    onPress={() => void sendToEventisUser(contact)}
                    style={({ pressed }) => [
                      styles.sendBtn,
                      isSent ? styles.sendBtnDone : styles.sendBtnEventis,
                      { opacity: isBusy ? 0.6 : pressed ? 0.78 : 1 },
                    ]}
                  >
                    {isSent ? (
                      <>
                        <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                        <Text style={styles.sendTextDone}>{doneLabel}</Text>
                      </>
                    ) : (
                      <Text style={styles.sendTextEventis}>
                        {isBusy ? "…" : actionLabel}
                      </Text>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}

        {!hasAny && !searching ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              {q ? "No results." : "Search a name to invite."}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {/* External Share Pill */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Share link"
        onPress={onExternalShare}
        style={({ pressed }) => [
          styles.externalBtn,
          { opacity: pressed ? 0.75 : 1 },
        ]}
      >
        <EventisShareIcon size={17} color="#FFFFFF" />
        <Text style={styles.externalText}>Share link</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 12,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.64)",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Inter_400Regular",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    borderRadius: 999,
    paddingHorizontal: 14,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
  },
  searchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  list: {
    maxHeight: 320,
  },
  listContent: {
    gap: 14,
  },
  section: {
    gap: 8,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 2,
  },
  sectionLabel: {
    color: "#0A84FF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1.1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  avatarWrap: {
    position: "relative",
  },
  onlineDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: "#151519",
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  avatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarLetter: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  name: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  sub: {
    color: "rgba(255, 255, 255, 0.54)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  sendBtn: {
    height: 34,
    minWidth: 74,
    paddingHorizontal: 14,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  sendBtnEventis: {
    backgroundColor: "#0A84FF",
  },
  sendBtnLove: {
    backgroundColor: "#DB2777",
  },
  sendBtnDone: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  sendTextEventis: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  sendTextLove: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  sendTextDone: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  empty: {
    paddingVertical: 18,
    alignItems: "center",
  },
  emptyText: {
    color: "rgba(255, 255, 255, 0.56)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  externalBtn: {
    height: 48,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  externalText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
});
