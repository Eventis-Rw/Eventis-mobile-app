import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/utils/haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useChat } from "@/context/ChatContext";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatColors } from "@/hooks/useChatColors";

export const MAX_FORWARD_RECIPIENTS = 10;

type ForwardTarget = {
  key: string;
  kind: "group" | "contact";
  targetId: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
  searchText: string;
  recentTs: number;
};

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

export default function ForwardMessageScreen() {
  const { conversationId, messageId } = useLocalSearchParams<{
    conversationId: string;
    messageId: string;
  }>();
  const router = useRouter();
  const insets = useAppSafeAreaInsets();
  const colors = useChatColors();
  const chat = useChat();

  const [query, setQuery] = useState("");
  const [directoryUsers, setDirectoryUsers] = useState<
    import("@/services/chatService").ChatContact[]
  >([]);
  const directoryReq = useRef(0);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const selectedCacheRef = useRef<Map<string, ForwardTarget>>(new Map());

  useEffect(() => {
    const trimmed = query.trim();
    if (chat.isDemoMode || !trimmed) {
      directoryReq.current += 1;
      setDirectoryUsers([]);
      return;
    }
    const reqId = ++directoryReq.current;
    const timer = setTimeout(() => {
      void chat
        .searchUsers(trimmed, 1)
        .then((res) => {
          if (reqId === directoryReq.current) setDirectoryUsers(res.items);
        })
        .catch(() => {
          if (reqId === directoryReq.current) setDirectoryUsers([]);
        });
    }, 260);
    return () => clearTimeout(timer);
  }, [chat.isDemoMode, chat.searchUsers, query]);
  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [limitNotice, setLimitNotice] = useState(false);
  const [error, setError] = useState("");

  const message =
    chat.allMessages.find(
      (item) => item.id === messageId && item.conversationId === conversationId,
    ) ??
    chat.messagesByConversation[conversationId]?.find(
      (item) => item.id === messageId,
    );

  // Build unified, deduplicated recipient list (active group chats + direct Eventis contacts),
  // prioritizing recent conversations at the top for fewer taps.
  const allTargets = useMemo<ForwardTarget[]>(() => {
    const lastTsByContactId = new Map<string, number>();
    const groupTargets: ForwardTarget[] = [];

    for (const conv of chat.conversations) {
      const ts = Date.parse(conv.lastMessageAt || "") || 0;
      if (conv.isGroup) {
        if (conv.myStatus && conv.myStatus !== "ACTIVE") continue;
        const title = conv.title?.trim() || "Group Chat";
        const membersBit = conv.memberCount
          ? `${conv.memberCount} members`
          : "Group";
        groupTargets.push({
          key: `group:${conv.id}`,
          kind: "group",
          targetId: conv.id,
          name: title,
          subtitle: membersBit,
          avatarUrl: conv.avatarUrl || undefined,
          searchText: `${title} group`.toLowerCase(),
          recentTs: ts,
        });
      } else if (conv.contactId) {
        const prev = lastTsByContactId.get(conv.contactId) ?? 0;
        if (ts > prev) lastTsByContactId.set(conv.contactId, ts);
      }
    }

    const seenContactIds = new Set<string>();
    const contactTargets: ForwardTarget[] = [];
    for (const contact of [...chat.contacts, ...directoryUsers]) {
      if (
        !contact.isEventisUser ||
        contact.blocked ||
        contact.isGroup ||
        contact.id.startsWith("group:") ||
        seenContactIds.has(contact.id)
      ) {
        continue;
      }
      seenContactIds.add(contact.id);
      contactTargets.push({
        key: `contact:${contact.id}`,
        kind: "contact" as const,
        targetId: contact.id,
        name:
          contact.isInAddressBook === false && contact.phone
            ? contact.phone
            : contact.name,
        subtitle: contact.headline || contact.phone || "On Eventis",
        avatarUrl: contact.avatarUrl || undefined,
        searchText: `${contact.name} ${contact.username ?? ""} @${contact.username ?? ""} ${contact.phone} ${contact.headline || ""}`.toLowerCase(),
        recentTs: lastTsByContactId.get(contact.id) ?? 0,
      });
    }

    return [...groupTargets, ...contactTargets].sort((a, b) => {
      if (b.recentTs !== a.recentTs) return b.recentTs - a.recentTs;
      return a.name.localeCompare(b.name);
    });
  }, [chat.contacts, chat.conversations, directoryUsers]);

  const targetsByKey = useMemo(() => {
    const map = new Map<string, ForwardTarget>();
    for (const item of allTargets) map.set(item.key, item);
    return map;
  }, [allTargets]);

  const filteredTargets = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^@+/, "");
    if (!q) return allTargets;
    return allTargets.filter((item) => item.searchText.includes(q));
  }, [allTargets, query]);

  const selectedSet = useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const selectedTargets = useMemo(
    () =>
      selectedKeys
        .map((k) => targetsByKey.get(k) ?? selectedCacheRef.current.get(k))
        .filter((t): t is ForwardTarget => Boolean(t)),
    [selectedKeys, targetsByKey],
  );
  const atLimit = selectedKeys.length >= MAX_FORWARD_RECIPIENTS;

  const back = () =>
    router.canGoBack() ? router.back() : router.replace("/chat");

  const toggleSelect = (target: ForwardTarget) => {
    if (sending) return;
    setError("");
    if (selectedSet.has(target.key)) {
      setLimitNotice(false);
      setSelectedKeys((prev) => prev.filter((k) => k !== target.key));
      if (Platform.OS !== "web") {
        void Haptics.selectionAsync().catch(() => {});
      }
      return;
    }
    if (selectedKeys.length >= MAX_FORWARD_RECIPIENTS) {
      setLimitNotice(true);
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning,
        ).catch(() => {});
      }
      return;
    }
    setLimitNotice(false);
    selectedCacheRef.current.set(target.key, target);
    setSelectedKeys((prev) => [...prev, target.key]);
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync().catch(() => {});
    }
  };

  async function forwardSelected() {
    if (!message || message.deleted || sending || selectedTargets.length === 0) return;
    setSending(true);
    setError("");
    setLimitNotice(false);
    setSendProgress({ done: 0, total: selectedTargets.length });

    try {
      // Load deferred attachment once and reuse across all selected recipients.
      const media = message.attachmentDeferred
        ? await chat.loadAttachment(message.id)
        : message;
      if (media.attachmentError) throw new Error(media.attachmentError);

      const payloadOptions = {
        forwarded: true,
        imageUri: media.imageUri,
        audioUri: media.audioUri,
        audioDurationMs: media.audioDurationMs,
        videoUri: media.videoUri,
        videoDurationMs: media.videoDurationMs,
        fileUri: media.fileUri,
        attachmentName: message.attachmentName,
        attachmentMimeType: message.attachmentMimeType,
        attachmentSizeBytes: message.attachmentSizeBytes,
        attachmentWidth: message.attachmentWidth,
        attachmentHeight: message.attachmentHeight,
      };

      const failedKeys: string[] = [];
      let lastErrorMessage = "";
      let completed = 0;

      for (const target of selectedTargets) {
        try {
          const targetConversationId =
            target.kind === "group"
              ? target.targetId
              : (await chat.startConversation(target.targetId)).id;
          await chat.sendMessage(
            targetConversationId,
            message.text,
            payloadOptions,
          );
        } catch (err) {
          failedKeys.push(target.key);
          lastErrorMessage =
            err instanceof Error ? err.message : "Could not forward message.";
        }
        completed += 1;
        setSendProgress({ done: completed, total: selectedTargets.length });
      }

      if (failedKeys.length === 0) {
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          ).catch(() => {});
        }
        router.dismissTo({
          pathname: "/chat/[id]",
          params: { id: conversationId },
        });
      } else {
        // Keep only the failed recipients selected so the user can retry cleanly.
        setSelectedKeys(failedKeys);
        const sentCount = selectedTargets.length - failedKeys.length;
        setError(
          sentCount > 0
            ? `Forwarded to ${sentCount} chat${sentCount === 1 ? "" : "s"}, but ${failedKeys.length} failed: ${lastErrorMessage}`
            : lastErrorMessage || "Could not forward this message.",
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not forward this message.",
      );
    } finally {
      setSending(false);
      setSendProgress(null);
    }
  }

  const selectedNamesSummary = useMemo(() => {
    if (selectedTargets.length === 0) return "";
    const names = selectedTargets.slice(0, 3).map((t) => t.name);
    const extra = selectedTargets.length - names.length;
    return extra > 0 ? `${names.join(", ")} +${extra} more` : names.join(", ");
  }, [selectedTargets]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.workspace, { paddingTop: insets.top + 4 }]}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Pressable
            onPress={back}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={styles.icon}
          >
            <Ionicons name="chevron-back" size={27} color={colors.foreground} />
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              Forward to
            </Text>
            <Text
              style={[styles.subtitle, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {selectedKeys.length > 0
                ? `${selectedKeys.length} of ${MAX_FORWARD_RECIPIENTS} selected`
                : `Select up to ${MAX_FORWARD_RECIPIENTS} chats`}
            </Text>
          </View>
          {selectedKeys.length > 0 && !sending ? (
            <Pressable
              onPress={() => {
                setSelectedKeys([]);
                setLimitNotice(false);
              }}
              hitSlop={8}
              style={styles.clearBtn}
            >
              <Text style={[styles.clearText, { color: colors.primary }]}>
                Clear
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Search */}
        <View style={[styles.search, { backgroundColor: colors.input }]}>
          <Ionicons name="search" size={19} color={colors.mutedForeground} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search people or groups"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { color: colors.foreground }]}
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={8}>
              <Ionicons
                name="close-circle"
                size={18}
                color={colors.mutedForeground}
              />
            </Pressable>
          ) : null}
        </View>

        {limitNotice ? (
          <View
            style={[
              styles.noticeBanner,
              { backgroundColor: "rgba(10, 132, 255, 0.14)" },
            ]}
          >
            <Ionicons name="information-circle" size={16} color="#64B5FF" />
            <Text style={[styles.noticeText, { color: "#64B5FF" }]}>
              You can forward to up to {MAX_FORWARD_RECIPIENTS} chats at a time.
            </Text>
          </View>
        ) : null}

        {error ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.error, { color: colors.destructive }]}
          >
            {error}
          </Text>
        ) : null}

        {!message ? (
          <View style={styles.empty}>
            <Text style={{ color: colors.foreground }}>
              This message is no longer available.
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredTargets}
            keyExtractor={(item) => item.key}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingBottom:
                selectedKeys.length > 0
                  ? insets.bottom + 92
                  : insets.bottom + 20,
            }}
            renderItem={({ item }) => {
              const isSelected = selectedSet.has(item.key);
              const dimmed = atLimit && !isSelected;
              return (
                <Pressable
                  disabled={sending}
                  onPress={() => toggleSelect(item)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isSelected }}
                  accessibilityLabel={`${item.name}, ${item.subtitle}`}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor: isSelected
                        ? `${colors.primary}10`
                        : pressed
                          ? colors.secondary
                          : "transparent",
                      opacity: dimmed ? 0.52 : 1,
                    },
                  ]}
                >
                  <View style={styles.avatarWrap}>
                    {item.avatarUrl ? (
                      <Image
                        source={{ uri: item.avatarUrl }}
                        style={[
                          styles.avatar,
                          { backgroundColor: colors.secondary },
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          styles.avatar,
                          styles.avatarFallback,
                          {
                            backgroundColor: isSelected
                              ? `${colors.primary}22`
                              : colors.secondary,
                          },
                        ]}
                      >
                        {item.kind === "group" ? (
                          <Ionicons
                            name="people"
                            size={20}
                            color={
                              isSelected
                                ? colors.primary
                                : colors.mutedForeground
                            }
                          />
                        ) : (
                          <Text
                            style={[
                              styles.avatarInitials,
                              {
                                color: isSelected
                                  ? colors.primary
                                  : colors.foreground,
                              },
                            ]}
                          >
                            {initialsOf(item.name)}
                          </Text>
                        )}
                      </View>
                    )}
                    {isSelected ? (
                      <View
                        style={[
                          styles.avatarCheckBadge,
                          {
                            backgroundColor: colors.primary,
                            borderColor: colors.background,
                          },
                        ]}
                      >
                        <Ionicons name="checkmark" size={11} color={colors.primaryForeground} />
                      </View>
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.rowBody,
                      { borderBottomColor: colors.border },
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.rowName, { color: colors.foreground }]}
                      >
                        {item.name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.rowSub,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {item.subtitle}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.checkCircle,
                        {
                          backgroundColor: isSelected
                            ? colors.primary
                            : "transparent",
                          borderColor: isSelected
                            ? colors.primary
                            : colors.border,
                        },
                      ]}
                    >
                      {isSelected ? (
                        <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                      ) : null}
                    </View>
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={{ color: colors.mutedForeground }}>
                  No contacts or groups found.
                </Text>
              </View>
            }
          />
        )}

        {/* Pinned Multi-Send Footer Bar */}
        {selectedKeys.length > 0 && message ? (
          <View
            style={[
              styles.bottomBar,
              {
                backgroundColor: colors.card,
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={[styles.selectedLabel, { color: colors.foreground }]}
              >
                {selectedNamesSummary}
              </Text>
              <Text
                style={[styles.selectedSub, { color: colors.mutedForeground }]}
              >
                {sendProgress
                  ? `Sending ${sendProgress.done} of ${sendProgress.total}…`
                  : `${selectedKeys.length} recipient${selectedKeys.length === 1 ? "" : "s"}`}
              </Text>
            </View>
            <Pressable
              disabled={sending}
              onPress={() => void forwardSelected()}
              accessibilityRole="button"
              accessibilityLabel={`Forward to ${selectedKeys.length} recipients`}
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: sending ? 0.7 : pressed ? 0.86 : 1,
                },
              ]}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <>
                  <Text style={[styles.sendBtnText, { color: colors.primaryForeground }]}>
                    Send ({selectedKeys.length})
                  </Text>
                  <Ionicons name="send" size={15} color={colors.primaryForeground} />
                </>
              )}
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  workspace: { flex: 1, width: "100%", maxWidth: 820 },
  header: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingRight: 14,
  },
  icon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  title: { fontFamily: "Inter_700Bold", fontSize: 18 },
  subtitle: { fontFamily: "Inter_500Medium", fontSize: 12, marginTop: 1 },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  clearText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13.5,
  },
  search: {
    marginHorizontal: 14,
    marginVertical: 10,
    minHeight: 44,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 14,
  },
  input: { flex: 1, minWidth: 0, fontSize: 15, fontFamily: "Inter_400Regular" },
  noticeBanner: {
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  noticeText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  error: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  empty: { padding: 40, alignItems: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 14,
  },
  avatarWrap: {
    position: "relative",
    marginRight: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  avatarCheckBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingRight: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  rowSub: {
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.75,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
  },
  selectedLabel: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  selectedSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  sendBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  sendBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
});
