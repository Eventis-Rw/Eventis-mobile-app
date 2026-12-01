import { MessageReactions, ReactionPicker } from "@/components/MessageReactions";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { type ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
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
import {
  KeyboardAvoidingView,
  useKeyboardState,
} from "@/components/KeyboardCompat";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { ChatActionSheet, type ChatAction } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatEmojiPicker } from "@/components/ChatEmojiPicker";
import { ChatEventCard } from "@/components/ChatEventCard";
import { ChatPollBubble } from "@/components/ChatPollBubble";
import { ChatQuickReplyPanel } from "@/components/ChatQuickReplyPanel";
import {
  ChatPopupMenu,
  type ChatMenuAnchor,
} from "@/components/ChatPopupMenu";
import { ChatVideoBubble } from "@/components/ChatVideoBubble";
import { VoiceNoteBubble } from "@/components/VoiceNoteBubble";
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useCall } from "@/context/CallContext";
import { useChatColors } from "@/hooks/useChatColors";
import { useChatBottomInset } from "@/hooks/useChatBottomInset";
import {
  chatMessagePreview,
  DEMO_SELF_ID,
  type ChatContact,
  type ChatMessage,
} from "@/services/chatService";
import { extractSharedEventId } from "@/utils/shareEvent";

function dayLabel(value: string) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatRecordingTime(durationMillis: number) {
  const seconds = Math.floor(durationMillis / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type ComposerMedia = {
  kind: "image" | "video";
  uri: string;
  mimeType: string;
  fileName: string;
  durationMs?: number;
  width?: number;
  height?: number;
};

function MessageBubble({
  message: summary,
  previous,
  isGroupChat = false,
  resolveSender,
  onActions,
  onImage,
  loadAttachment,
  highlighted,
  onReply,
  replyEnabled,
  contactName,
  onCallBack,
  yourUserId,
  resolveVoterName,
  onVotePoll,
  onRetractPollVote,
}: {
  message: ChatMessage;
  previous?: ChatMessage;
  isGroupChat?: boolean;
  resolveSender?: (userId: string) => ChatContact | undefined;
  onActions: (message: ChatMessage) => void;
  onImage: (uri: string) => void;
  loadAttachment: (id: string) => Promise<Partial<ChatMessage>>;
  highlighted: boolean;
  onReply: (message: ChatMessage) => void;
  replyEnabled: boolean;
  contactName: string;
  onCallBack?: (type: "VOICE" | "VIDEO") => void;
  yourUserId: string | undefined;
  resolveVoterName: (userId: string) => string;
  onVotePoll: (messageId: string, pollOptionId: string) => void;
  onRetractPollVote: (messageId: string) => void;
}) {
  const colors = useChatColors();
  const [attempt, setAttempt] = useState(0);
  const [media, setMedia] = useState<{ id: string; fields: Partial<ChatMessage> }>();
  useEffect(() => {
    if (!summary.attachmentDeferred) return;
    let active = true;
    void loadAttachment(summary.id).then(fields => {
      if (active) setMedia({ id: summary.id, fields });
    }).catch(() => {
      if (active) setMedia({ id: summary.id, fields: { attachmentError: "Attachment could not be downloaded. Tap to retry." } });
    });
    return () => { active = false; };
  }, [summary.id, summary.attachmentDeferred, loadAttachment, attempt]);
  const resolved = media?.id === summary.id ? media.fields : undefined;
  const message = resolved ? { ...summary, ...resolved } : summary;
  const sharedEventId = useMemo(() => extractSharedEventId(message.text), [message.text]);
  const showActions = () => onActions(message);
  const swipe = useRef<SwipeableMethods>(null);
  const own = message.direction === "outgoing";
  const sameDay =
    previous && dayLabel(previous.sentAt) === dayLabel(message.sentAt);
  const grouped =
    sameDay &&
    previous.direction === message.direction &&
    Date.parse(message.sentAt) - Date.parse(previous.sentAt) < 300000;
  const senderContact = !own && isGroupChat && message.senderId && resolveSender ? resolveSender(message.senderId) : undefined;
  const senderName = message.senderName || senderContact?.name || contactName;
  const senderAvatar = message.senderAvatarUrl || senderContact?.avatarUrl;
  const showSenderInfo = isGroupChat && !own && (!previous || previous.direction === "outgoing" || previous.senderId !== message.senderId);

  return (
    <View>
      {!sameDay ? (
        <View style={styles.day}>
          <Text
            style={[
              styles.dayText,
              {
                color: colors.mutedForeground,
                backgroundColor: colors.secondary,
              },
            ]}
          >
            {dayLabel(message.sentAt)}
          </Text>
        </View>
      ) : null}
      <ReanimatedSwipeable
        ref={swipe}
        enabled={replyEnabled}
        friction={2}
        leftThreshold={32}
        overshootLeft={false}
        overshootRight={false}
        renderLeftActions={() => <View style={styles.swipeReply} />}
        onSwipeableOpen={() => {
          swipe.current?.close();
          onReply(message);
        }}
      >
        <View
          style={[
            styles.messageRow,
            {
              justifyContent: own ? "flex-end" : "flex-start",
              marginTop: grouped ? 3 : 8,
            },
          ]}
        >
          {!own && isGroupChat ? (
            <View style={styles.bubbleAvatarWrap}>
              {senderAvatar ? (
                <Image source={{ uri: senderAvatar }} style={styles.bubbleAvatar} />
              ) : (
                <View style={[styles.bubbleAvatar, { backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }]}>
                  <Text style={{ fontSize: 10, fontFamily: "Inter_700Bold", color: colors.mutedForeground }}>
                    {senderName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>
          ) : null}
          <Pressable
            onLongPress={showActions}
            onPress={
              message.imageUri
                ? () => onImage(message.imageUri!)
                : Platform.OS === "web"
                  ? showActions
                  : undefined
            }
            delayLongPress={300}
            accessibilityRole="button"
            accessibilityLabel={`${own ? "You" : contactName}: ${chatMessagePreview(message)}`}
            accessibilityHint="Long press for message actions"
            onAccessibilityTap={showActions}
            accessibilityActions={[
              { name: "activate", label: "Message actions" },
            ]}
            onAccessibilityAction={showActions}
            style={[
              styles.bubble,
              {
                backgroundColor: highlighted
                  ? colors.highlight
                  : own
                    ? colors.outgoing
                    : colors.incoming,
                borderTopRightRadius: own && !grouped ? 2 : 9,
                borderTopLeftRadius: !own && !grouped ? 2 : 9,
              },
            ]}
          >
            {showSenderInfo ? (
              <Text style={[styles.bubbleSenderName, { color: colors.primary }]}>
                {senderName}
              </Text>
            ) : null}
            {message.forwarded ? (
              <Text
                style={[styles.smallText, { color: colors.mutedForeground }]}
              >
                ↪ Forwarded
              </Text>
            ) : null}
            {message.callInfo ? (
              <View style={styles.callMessageContent}>
                <View style={styles.callMessageRow}>
                  <View
                    style={[
                      styles.callMessageIconWrap,
                      {
                        backgroundColor:
                          message.callInfo.status === "MISSED"
                            ? "rgba(239, 68, 68, 0.15)"
                            : colors.glass,
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        message.callInfo.type === "VIDEO"
                          ? "videocam"
                          : "call"
                      }
                      size={20}
                      color={
                        message.callInfo.status === "MISSED"
                          ? "#EF4444"
                          : colors.primary
                      }
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.callMessageTitle,
                        {
                          color:
                            message.callInfo.status === "MISSED"
                              ? "#EF4444"
                              : colors.foreground,
                        },
                      ]}
                    >
                      {message.callInfo.status === "MISSED"
                        ? message.callInfo.type === "VIDEO"
                          ? "Missed video call"
                          : "Missed voice call"
                        : message.callInfo.type === "VIDEO"
                          ? "Video call"
                          : "Voice call"}
                    </Text>
                    <Text
                      style={[styles.smallText, { color: colors.mutedForeground }]}
                    >
                      {message.callInfo.status === "MISSED"
                        ? "Tap to call back"
                        : message.callInfo.durationSec
                          ? `${Math.floor(message.callInfo.durationSec / 60)}m ${message.callInfo.durationSec % 60}s`
                          : "Completed"}
                    </Text>
                  </View>
                </View>
                {onCallBack && message.callInfo.status === "MISSED" ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Call back ${message.callInfo.type === "VIDEO" ? "video" : "voice"}`}
                    onPress={() => onCallBack(message.callInfo!.type)}
                    style={[styles.callBackPill, { backgroundColor: colors.primary }]}
                  >
                    <Ionicons
                      name={
                        message.callInfo.type === "VIDEO"
                          ? "videocam"
                          : "call"
                      }
                      size={14}
                      color="#FFFFFF"
                    />
                    <Text style={styles.callBackPillText}>Call back</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {message.storyReply ? (
              <View
                style={[
                  styles.storyReplyCard,
                  {
                    backgroundColor: colors.glass,
                    borderLeftColor: colors.primary,
                  },
                ]}
              >
                <View style={styles.storyReplyHeader}>
                  <Ionicons name="sparkles" size={13} color={colors.primary} />
                  <Text
                    style={[styles.storyReplyTag, { color: colors.primary }]}
                  >
                    {own ? "Replied to their story" : `${contactName}'s story`}
                  </Text>
                </View>
                {message.storyReply.mediaUrl ? (
                  <Image
                    source={{ uri: message.storyReply.mediaUrl }}
                    style={styles.storyReplyThumb}
                    resizeMode="cover"
                  />
                ) : null}
              </View>
            ) : null}
            {message.replyTo ? (
              <View
                style={[
                  styles.quote,
                  {
                    backgroundColor: colors.glass,
                    borderLeftColor: colors.primary,
                  },
                ]}
              >
                <Text style={[styles.quoteAuthor, { color: colors.primary }]}>
                  {message.replyTo.direction === "outgoing"
                    ? "You"
                    : contactName}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[styles.quoteText, { color: colors.foreground }]}
                >
                  {message.replyTo.text || "Attachment"}
                </Text>
              </View>
            ) : null}
            {message.imageUri ? (
              <Image
                source={{ uri: message.imageUri }}
                style={styles.messageImage}
                resizeMode="cover"
              />
            ) : null}
            {message.audioUri ? (
              <VoiceNoteBubble
                uri={message.audioUri}
                durationMs={message.audioDurationMs}
              />
            ) : null}
            {summary.attachmentDeferred && !resolved ? <Text style={[styles.smallText, { color: colors.mutedForeground }]}>
              {chatMessagePreview({ ...summary, text: "" })} · Loading…
            </Text> : null}
            {message.attachmentError ? (
              <Pressable onPress={() => { setMedia(undefined); setAttempt(value => value + 1); }} accessibilityRole="button" accessibilityLabel="Retry downloading attachment">
                <Text accessibilityLiveRegion="polite" style={[styles.smallText, { color: colors.destructive }]}>
                  {message.attachmentError}
                </Text>
              </Pressable>
            ) : null}
            {message.videoUri ? (
              <ChatVideoBubble uri={message.videoUri} />
            ) : null}
            {message.text ? (
              <Text style={[styles.messageText, { color: colors.foreground }]}>
                {message.text}
              </Text>
            ) : null}
            {sharedEventId ? <ChatEventCard eventId={sharedEventId} /> : null}
            {message.poll ? (
              <ChatPollBubble
                poll={message.poll}
                yourUserId={yourUserId}
                resolveName={resolveVoterName}
                onVote={(pollOptionId) => onVotePoll(message.id, pollOptionId)}
                onRetract={() => onRetractPollVote(message.id)}
              />
            ) : null}
            <View style={styles.meta}>
              {message.editedAt ? (
                <Text
                  style={[styles.timestamp, { color: colors.mutedForeground }]}
                >
                  edited
                </Text>
              ) : null}
              <Text
                style={[
                  styles.timestamp,
                  {
                    color: colors.mutedForeground,
                  },
                ]}
              >
                {new Date(message.sentAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </Text>
              {own ? (
                <MaterialCommunityIcons
                  accessibilityLabel={`Message status: ${message.status}`}
                  name={
                    message.status === "pending"
                      ? "clock-outline"
                      : ["delivered", "read"].includes(message.status)
                        ? "check-all"
                        : "check"
                  }
                  size={15}
                  color={
                    message.status === "read"
                      ? colors.receipt
                      : colors.mutedForeground
                  }
                />
              ) : null}
            </View>
            <MessageReactions reactions={message.deleted ? [] : message.reactions} viewerId={yourUserId} onPress={showActions} />
          </Pressable>
        </View>
      </ReanimatedSwipeable>
    </View>
  );
}

export default function ConversationScreen() {
  const { id, messageId } = useLocalSearchParams<{
    id: string;
    messageId?: string;
  }>();
  const router = useRouter();
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const { viewport, measureViewport, bottomInset } =
    useChatBottomInset(keyboardVisible);
  const chat = useChat();
  const { user } = useAuth();
  const yourUserId = chat.isDemoMode ? DEMO_SELF_ID : user?.id;
  const resolveVoterName = useCallback(
    (userId: string) => chat.getContact(userId)?.name ?? "Someone",
    [chat],
  );
  const votePollOption = useCallback(
    (messageId: string, pollOptionId: string) => {
      void chat.votePoll(id, messageId, pollOptionId).catch((error) => {
        setNotice(
          error instanceof Error ? error.message : "Could not vote on this poll.",
        );
      });
    },
    [chat, id],
  );
  const retractPollVote = useCallback(
    (messageId: string) => {
      void chat.retractPollVote(id, messageId).catch((error) => {
        setNotice(
          error instanceof Error ? error.message : "Could not update your vote.",
        );
      });
    },
    [chat, id],
  );
  const callActions = useCall();
  const audioRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    directory: "document",
    isMeteringEnabled: true,
  });
  const conversation = chat.getConversation(id ?? "");
  const contact = conversation
    ? chat.getContact(conversation.contactId)
    : undefined;

  const isGroupChat = Boolean(
    conversation?.isGroup || contact?.isGroup || contact?.id.startsWith("group:"),
  );

  const contactDisplayName = isGroupChat
    ? conversation?.title || contact?.name || "Group Chat"
    : contact?.isInAddressBook === false
      ? contact.phone || contact.name
      : contact?.name;

  const nonMemberContacts = useMemo(() => {
    const currentMemberIds = new Set(conversation?.memberIds ?? []);
    return chat.contacts.filter(
      (c) =>
        !c.blocked &&
        !c.isGroup &&
        !c.id.startsWith("group:") &&
        !currentMemberIds.has(c.id),
    );
  }, [chat.contacts, conversation?.memberIds]);

  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [selectedNewMembers, setSelectedNewMembers] = useState<string[]>([]);
  const [addMembersBusy, setAddMembersBusy] = useState(false);
  const [addMembersError, setAddMembersError] = useState<string | null>(null);

  // Looks up every Eventis account, not just existing/synced contacts — same
  // pattern as the create-group member picker in app/chat/index.tsx.
  const [addMemberSearchQuery, setAddMemberSearchQuery] = useState("");
  const [addMemberSearchResults, setAddMemberSearchResults] = useState<ChatContact[]>([]);
  const [addMemberSearchLoading, setAddMemberSearchLoading] = useState(false);
  const [addMemberSearchError, setAddMemberSearchError] = useState<string | null>(null);
  const [addMemberSearchHasMore, setAddMemberSearchHasMore] = useState(false);
  const addMemberSearchRequest = useRef(0);
  const addMemberSearchPage = useRef(1);

  useEffect(() => {
    if (!addMembersOpen) return;
    const needle = addMemberSearchQuery.trim();
    if (!needle) {
      addMemberSearchRequest.current += 1;
      setAddMemberSearchResults([]);
      setAddMemberSearchLoading(false);
      setAddMemberSearchError(null);
      setAddMemberSearchHasMore(false);
      addMemberSearchPage.current = 1;
      return;
    }
    const requestId = ++addMemberSearchRequest.current;
    const timeout = setTimeout(() => {
      setAddMemberSearchLoading(true);
      setAddMemberSearchError(null);
      addMemberSearchPage.current = 1;
      void chat
        .searchUsers(needle, 1)
        .then((result) => {
          if (requestId !== addMemberSearchRequest.current) return;
          setAddMemberSearchResults(result.items);
          setAddMemberSearchHasMore(result.hasMore);
        })
        .catch((err) => {
          if (requestId !== addMemberSearchRequest.current) return;
          setAddMemberSearchResults([]);
          setAddMemberSearchHasMore(false);
          setAddMemberSearchError(
            err instanceof Error ? err.message : "Could not search Eventis users.",
          );
        })
        .finally(() => {
          if (requestId === addMemberSearchRequest.current) setAddMemberSearchLoading(false);
        });
    }, 300);
    return () => clearTimeout(timeout);
  }, [addMembersOpen, addMemberSearchQuery, chat]);

  const loadMoreAddMemberResults = async () => {
    if (addMemberSearchLoading || !addMemberSearchHasMore) return;
    const needle = addMemberSearchQuery.trim();
    if (!needle) return;
    const requestId = addMemberSearchRequest.current;
    const nextPage = addMemberSearchPage.current + 1;
    setAddMemberSearchLoading(true);
    setAddMemberSearchError(null);
    try {
      const result = await chat.searchUsers(needle, nextPage);
      if (requestId !== addMemberSearchRequest.current) return;
      setAddMemberSearchResults((current) => {
        const known = new Set(current.map((c) => c.id));
        return [...current, ...result.items.filter((c) => !known.has(c.id))];
      });
      addMemberSearchPage.current = nextPage;
      setAddMemberSearchHasMore(result.hasMore);
    } catch (err) {
      if (requestId !== addMemberSearchRequest.current) return;
      setAddMemberSearchError(
        err instanceof Error ? err.message : "More Eventis users could not be loaded.",
      );
    } finally {
      if (requestId === addMemberSearchRequest.current) setAddMemberSearchLoading(false);
    }
  };

  // Known/synced contacts by default; once the admin searches, show every matching Eventis account.
  const addMembersPickerContacts = useMemo(() => {
    const currentMemberIds = new Set(conversation?.memberIds ?? []);
    const needle = addMemberSearchQuery.trim();
    if (!needle) return nonMemberContacts;
    const known = new Set(nonMemberContacts.map((c) => c.id));
    return [
      ...nonMemberContacts.filter((c) => c.name.toLowerCase().includes(needle.toLowerCase())),
      ...addMemberSearchResults.filter(
        (c) => !c.blocked && !known.has(c.id) && !currentMemberIds.has(c.id),
      ),
    ];
  }, [addMemberSearchResults, addMemberSearchQuery, conversation?.memberIds, nonMemberContacts]);

  const resetAddMembersForm = () => {
    addMemberSearchRequest.current += 1;
    selectedMemberContacts.current.clear();
    setAddMembersOpen(false);
    setSelectedNewMembers([]);
    setAddMembersError(null);
    setAddMemberSearchQuery("");
    setAddMemberSearchResults([]);
    setAddMemberSearchError(null);
    setAddMemberSearchHasMore(false);
    addMemberSearchPage.current = 1;
  };

  // Keeps the chosen contact's display details around even after it scrolls
  // out of addMembersPickerContacts (e.g. the search query changes), so the
  // "selected members" chips can still render a name/avatar.
  const selectedMemberContacts = useRef<Map<string, ChatContact>>(new Map());

  const toggleNewMember = (contact: ChatContact) => {
    selectedMemberContacts.current.set(contact.id, contact);
    setSelectedNewMembers((prev) =>
      prev.includes(contact.id)
        ? prev.filter((item) => item !== contact.id)
        : [...prev, contact.id],
    );
  };

  const handleAddMembersSubmit = async () => {
    if (selectedNewMembers.length === 0) {
      setAddMembersError("Select at least one contact to add.");
      return;
    }
    setAddMembersBusy(true);
    setAddMembersError(null);
    try {
      await chat.addMembersToGroup(id, selectedNewMembers);
      resetAddMembersForm();
      setNotice(
        `Added ${selectedNewMembers.length} member${selectedNewMembers.length > 1 ? "s" : ""} to the group`,
      );
    } catch (err) {
      setAddMembersError(
        err instanceof Error ? err.message : "Could not add members.",
      );
    } finally {
      setAddMembersBusy(false);
    }
  };
  const allMessages = chat.messagesByConversation[id] ?? [];
  const list = useRef<FlatList<ChatMessage>>(null);
  const menuButton = useRef<ComponentRef<typeof View>>(null);
  const jumpRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpAttempts = useRef(0);
  const nearBottom = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [composer, setComposer] = useState("");
  const [composerSelection, setComposerSelection] = useState({
    start: 0,
    end: 0,
  });
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recordingActive, setRecordingActive] = useState(false);
  const [recorderState, setRecorderState] = useState(() => audioRecorder.getStatus());
  useEffect(() => {
    if (!recordingActive) return;
    const timer = setInterval(() => setRecorderState(audioRecorder.getStatus()), 100);
    return () => clearInterval(timer);
  }, [audioRecorder, recordingActive]);
  const recordingSessionActive = useRef(false);
  const [draftReady, setDraftReady] = useState(false);
  const [reply, setReply] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [media, setMedia] = useState<ComposerMedia | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  const [menu, setMenu] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<ChatMenuAnchor>();
  const [confirm, setConfirm] = useState<{
    title: string;
    description: string;
    action: () => Promise<void>;
  } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const [focusedMessageId, setFocusedMessageId] = useState(messageId);
  const messages = useMemo(() => [...allMessages].reverse(), [allMessages]);
  const matches = useMemo(
    () =>
      query.trim()
        ? messages.filter((message) =>
            message.text.toLowerCase().includes(query.trim().toLowerCase()),
          )
        : [],
    [messages, query],
  );
  const highlightedId = query.trim()
    ? matches[Math.min(matchIndex, Math.max(0, matches.length - 1))]?.id
    : focusedMessageId;
  const targetIndex = messages.findIndex(
    (message) => message.id === highlightedId,
  );
  const jumpToTarget = useCallback(() => {
    if (targetIndex >= 0) {
      nearBottom.current = false;
      list.current?.scrollToIndex({
        index: targetIndex,
        viewPosition: 0.5,
        animated: false,
      });
    }
  }, [targetIndex]);
  useEffect(() => setFocusedMessageId(messageId), [id, messageId]);
  useEffect(() => {
    jumpAttempts.current = 0;
    const timer = setTimeout(jumpToTarget, 100);
    return () => {
      clearTimeout(timer);
      if (jumpRetry.current) clearTimeout(jumpRetry.current);
    };
  }, [jumpToTarget, highlightedId]);
  const showNewest = () => {
    setFocusedMessageId(undefined);
    nearBottom.current = true;
    setShowLatest(false);
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };
  const { loadMessages, markConversationRead, setActiveConversation } = chat;
  const back = () =>
    router.canGoBack() ? router.back() : router.replace("/chat");
  const openMenu = () => {
    if (!menuButton.current) {
      setMenu(true);
      return;
    }
    menuButton.current.measureInWindow((x, y, width, height) => {
      setMenuAnchor({ x, y, width, height });
      setMenu(true);
    });
  };

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Something went wrong. Please try again.",
      );
    }
  };

  useFocusEffect(
    useCallback(() => {
      let focused = true;
      setActiveConversation(id);
      setLoadingHistory(true);
      if (id) {
        void loadMessages(id).then(() => {
          if (focused) {
            setLoadingHistory(false);
            return markConversationRead(id);
          }
        }).catch(() => { if (focused) setError("Could not load this conversation. Try again."); })
          .finally(() => { if (focused) setLoadingHistory(false); });
      }
      return () => { focused = false; setActiveConversation(null); };
    }, [
      id,
      loadMessages,
      markConversationRead,
      setActiveConversation,
    ]),
  );

  useEffect(() => {
    let active = true;
    setDraftReady(false);
    AsyncStorage.getItem(`@eventis_chat_draft_${id}`)
      .then((value) => {
        if (active) setComposer(value ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (active) setDraftReady(true);
      });
    return () => {
      active = false;
    };
  }, [id]);
  useEffect(() => {
    if (!draftReady || editing) return;
    const timer = setTimeout(() => {
      void AsyncStorage.setItem(`@eventis_chat_draft_${id}`, composer).catch(
        () => {},
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      void AsyncStorage.setItem(`@eventis_chat_draft_${id}`, composer).catch(
        () => {},
      );
    };
  }, [composer, draftReady, editing, id]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(
    () => () => {
      // expo-audio releases the recorder itself. Only reset the audio mode;
      // reading a released native recorder here crashes Android.
      if (recordingSessionActive.current) {
        void setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        }).catch(() => {});
      }
    },
    [],
  );

  async function send() {
    if ((!composer.trim() && !media) || busy || !contact || contact.blocked)
      return;
    const text = composer.trim();
    setBusy(true);
    setError(null);
    setComposer("");
    setReply(null);
    setEditing(null);
    setMedia(null);
    setEmojiOpen(false);
    showNewest();
    try {
      if (editing) await chat.editMessage(id, editing.id, text);
      else
        await chat.sendMessage(id, text, {
          imageUri: media?.kind === "image" ? media.uri : undefined,
          videoUri: media?.kind === "video" ? media.uri : undefined,
          videoDurationMs:
            media?.kind === "video" && media.durationMs !== undefined
              ? Math.round(media.durationMs)
              : undefined,
          attachmentName: media?.fileName,
          attachmentMimeType: media?.mimeType,
          attachmentWidth: media?.width,
          attachmentHeight: media?.height,
          replyTo: reply
            ? { id: reply.id, text: reply.text, direction: reply.direction }
            : undefined,
        });
    } catch (cause) {
      setComposer(current => current || composer);
      setMedia(current => current ?? media);
      setEditing(editing);
      setReply(reply);
      setError(
        cause instanceof Error
          ? cause.message
          : "Message could not be saved. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const applyImageAsset = (
    asset: ImagePicker.ImagePickerAsset,
    demo: boolean,
    actionLabel: string,
  ) => {
    if (demo) {
      if (!asset.base64) throw new Error("This photo could not be opened.");
      if (asset.base64.length > 700000)
        throw new Error(
          `${actionLabel} a smaller photo (under 500 KB after compression).`,
        );
      setMedia({
        kind: "image",
        uri: `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}`,
        mimeType: asset.mimeType ?? "image/jpeg",
        fileName: asset.fileName ?? `photo-${Date.now()}.jpg`,
        width: asset.width,
        height: asset.height,
      });
      return;
    }
    setMedia({
      kind: "image",
      uri: asset.uri,
      mimeType: asset.mimeType ?? "image/jpeg",
      fileName: asset.fileName ?? `photo-${Date.now()}.jpg`,
      width: asset.width,
      height: asset.height,
    });
  };

  async function pickPhoto() {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const demo = chat.isDemoMode;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        quality: demo ? 0.3 : 0.7,
        base64: demo,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled) return;
      applyImageAsset(result.assets[0], demo, "Choose");
    });
  }

  async function pickDocumentImage() {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: "image/*",
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      setMedia({
        kind: "image",
        uri: asset.uri,
        mimeType: asset.mimeType ?? "image/jpeg",
        fileName: asset.name || `image-${Date.now()}.jpg`,
      });
    });
  }

  async function pickVideo() {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["videos"],
        videoMaxDuration: 60,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
        quality: 0.7,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset.uri) throw new Error("This video could not be opened.");
      setMedia({
        kind: "video",
        uri: asset.uri,
        mimeType: asset.mimeType ?? "video/mp4",
        fileName: asset.fileName ?? `video-${Date.now()}.mp4`,
        durationMs: asset.duration ?? undefined,
        width: asset.width,
        height: asset.height,
      });
    });
  }

  async function takePhoto() {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Allow camera access to take a photo.");
      }
      const demo = chat.isDemoMode;
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        quality: demo ? 0.3 : 0.7,
        base64: demo,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled) return;
      applyImageAsset(result.assets[0], demo, "Take");
    });
  }

  const openAttachments = () => {
    if (busy || editing) return;
    if (attachOpen) {
      setAttachOpen(false);
      return;
    }
    Keyboard.dismiss();
    setEmojiOpen(false);
    setQuickReplyOpen(false);
    setAttachOpen(true);
  };

  const toggleQuickReplies = () => {
    if (quickReplyOpen) {
      setQuickReplyOpen(false);
      return;
    }
    Keyboard.dismiss();
    setEmojiOpen(false);
    setAttachOpen(false);
    setQuickReplyOpen(true);
  };

  const insertQuickReply = (text: string) => {
    setComposer((current) => (current.trim() ? `${current.trim()} ${text}` : text));
    setQuickReplyOpen(false);
    setTimeout(() => input.current?.focus(), 50);
  };

  const startCall = (type: "VOICE" | "VIDEO") => {
    if (!conversation || !contact) return;
    if (chat.isDemoMode) {
      setNotice("Sign in with an Eventis account to call people in the app.");
      return;
    }
    if (!contact.isEventisUser) {
      setNotice("In-app calls are available with Eventis members only.");
      return;
    }
    if (contact.blocked) {
      setNotice("Unblock this contact before calling.");
      return;
    }
    void callActions.startCall(conversation.id, type, contactDisplayName || contact.name, {
      avatarUrl: contact.avatarUrl,
      service: "EVENTIS",
    }).catch((error) => {
      setNotice(error instanceof Error ? error.message : "The call could not be started.");
    });
  };

  const toggleEmojiPicker = () => {
    if (emojiOpen) {
      setEmojiOpen(false);
      setTimeout(() => input.current?.focus(), 50);
      return;
    }
    Keyboard.dismiss();
    setAttachOpen(false);
    setQuickReplyOpen(false);
    setEmojiOpen(true);
  };

  const insertEmoji = (emoji: string) => {
    const start = Math.min(composerSelection.start, composer.length);
    const end = Math.min(composerSelection.end, composer.length);
    const next = `${composer.slice(0, start)}${emoji}${composer.slice(end)}`;
    const cursor = start + emoji.length;
    setComposer(next);
    setComposerSelection({ start: cursor, end: cursor });
  };

  async function startVoiceRecording() {
    if (busy || editing || composer.trim() || media || recordingActive) return;
    setError(null);
    setEmojiOpen(false);
    Keyboard.dismiss();
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        throw new Error(
          "Allow microphone access in your phone settings to record a voice message.",
        );
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordingSessionActive.current = true;
      setRecordingActive(true);
    } catch (cause) {
      void setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => {});
      setError(
        cause instanceof Error
          ? cause.message
          : "Voice recording could not start.",
      );
    }
  }

  async function finishVoiceRecording(shouldSend: boolean) {
    if (!recordingActive) return;
    const durationMs = audioRecorder.getStatus().durationMillis;
    setBusy(shouldSend);
    setError(null);
    try {
      await audioRecorder.stop();
      setRecordingActive(false);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });
      if (!shouldSend) {
        setNotice("Voice recording cancelled");
        return;
      }
      const uri = audioRecorder.uri ?? recorderState.url;
      if (!uri) throw new Error("The voice recording could not be saved.");
      if (durationMs < 500) {
        setNotice("Hold on a little longer to record a voice message.");
        return;
      }
      await chat.sendMessage(id, "", {
        audioUri: uri,
        audioDurationMs: Math.round(durationMs),
        replyTo: reply
          ? {
              id: reply.id,
              text: chatMessagePreview(reply),
              direction: reply.direction,
            }
          : undefined,
      });
      setReply(null);
      nearBottom.current = true;
      showNewest();
    } catch (cause) {
      setRecordingActive(false);
      setError(
        cause instanceof Error
          ? cause.message
          : "The voice message could not be saved.",
      );
    } finally {
      recordingSessionActive.current = false;
      void setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => {});
      setBusy(false);
    }
  }

  const messageActions: ChatAction[] = selected
    ? [
        {
          label: "Reply",
          icon: "arrow-undo-outline",
          onPress: () => {
            setReply(selected);
            setEditing(null);
            input.current?.focus();
          },
        },
        ...(selected.text
          ? [
              {
                label: "Copy text",
                icon: "copy-outline" as const,
                onPress: () =>
                  void run(async () => {
                    await Clipboard.setStringAsync(selected.text);
                    setNotice("Message copied");
                  }),
              },
            ]
          : []),
        {
          label: "Forward",
          icon: "arrow-redo-outline",
          onPress: () =>
            router.push({
              pathname: "/chat/forward",
              params: { conversationId: id, messageId: selected.id },
            } as never),
        },
        ...(selected.text
          ? [
              {
                label: "Share text",
                icon: "share-outline" as const,
                onPress: () =>
                  void run(() => Share.share({ message: selected.text })),
              },
            ]
          : []),
        ...(selected.direction === "outgoing" && selected.text
          ? [
              {
                label: "Edit message",
                icon: "pencil-outline" as const,
                onPress: () => {
                  setEditing(selected);
                  setReply(null);
                  setComposer(selected.text);
                  input.current?.focus();
                },
              },
            ]
          : []),
        ...(chat.isDemoMode || selected.direction === "outgoing"
          ? [
              {
                label: chat.isDemoMode ? "Delete for me" : "Delete message",
                icon: "trash-outline" as const,
                destructive: true,
                onPress: () =>
                  setConfirm({
                    title: "Delete this message?",
                    description: chat.isDemoMode
                      ? "This removes it from your local conversation only."
                      : "This deletes the message for everyone in the chat.",
                    action: () => chat.deleteMessage(id, selected.id),
                  }),
              },
            ]
          : []),
        {
          label: "Report message",
          icon: "flag-outline",
          onPress: () =>
            setConfirm({
              title: chat.isDemoMode
                ? "Save a report?"
                : "Report this message?",
              description: chat.isDemoMode
                ? "The report stays on this device. It will not reach a moderation team until a backend is connected."
                : "This message and its details are sent to Eventis moderation.",
              action: async () => {
                await chat.reportContact(
                  contact!.id,
                  "Inappropriate message",
                  selected.id,
                );
                setNotice(
                  chat.isDemoMode
                    ? "Report saved locally — not submitted"
                    : "Report submitted to Eventis moderation",
                );
              },
            }),
        },
      ]
    : [];

  if (chat.isLoading && (!contact || !conversation))
    return (
      <View style={[styles.root, { backgroundColor: colors.wallpaper }]}>
        <View style={[styles.header, { paddingTop: insets.top + 4, backgroundColor: colors.glass, borderBottomColor: colors.border }]}>
          <Pressable onPress={back} accessibilityRole="button" accessibilityLabel="Back to conversations" style={styles.iconButton}>
            <Ionicons name="chevron-back" size={26} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.title, { color: colors.foreground }]}>Conversation</Text>
        </View>
        <ActivityIndicator accessibilityLabel="Loading conversation" color={colors.primary} style={{ marginTop: 16 }} />
      </View>
    );
  if (!contact || !conversation)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Ionicons name="chatbubble-outline" size={38} color={colors.primary} />
        <Text style={[styles.title, { color: colors.foreground }]}>
          Conversation unavailable
        </Text>
        <Pressable onPress={back} accessibilityRole="button">
          <Text style={{ color: colors.primary }}>Back to chats</Text>
        </Pressable>
      </View>
    );

  return (
    <View
      ref={viewport}
      onLayout={measureViewport}
      style={[styles.root, { backgroundColor: colors.background }]}
    >
      <View style={[styles.workspace, { backgroundColor: colors.wallpaper }]}>
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 4,
              borderBottomColor: colors.border,
              backgroundColor: colors.glass,
            },
          ]}
        >
          <Pressable
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel="Back to conversations"
            style={styles.iconButton}
          >
            <Ionicons name="chevron-back" size={26} color={colors.foreground} />
          </Pressable>
          <Pressable
            onPress={() =>
              router.push({
                pathname: "/chat/contact/[id]",
                params: { id: contact.id },
              })
            }
            accessibilityRole="button"
            accessibilityLabel={`View ${contact.name}'s contact details`}
            style={styles.profile}
          >
            <View style={styles.avatarWrap}>
              {(conversation?.avatarUrl || contact.avatarUrl) ? (
                <Image source={{ uri: conversation?.avatarUrl || contact.avatarUrl }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Ionicons
                    name={isGroupChat ? "people" : "person"}
                    size={20}
                    color={colors.mutedForeground}
                  />
                </View>
              )}
              {!isGroupChat && contact.isOnline !== undefined ? (
                <View
                  style={[
                    styles.presenceDot,
                    {
                      backgroundColor: contact.isOnline
                        ? colors.success
                        : colors.mutedForeground,
                      borderColor: colors.background,
                    },
                  ]}
                />
              ) : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.title, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {contactDisplayName}
              </Text>
              <Text
                style={[styles.smallText, { color: colors.mutedForeground }]}
              >
                {isGroupChat
                  ? `${conversation.memberCount ?? contact.memberCount ?? 2} members`
                  : contact.blocked
                    ? chat.isDemoMode
                      ? "Blocked on this device"
                      : "Blocked"
                    : chat.isDemoMode
                      ? chat.typingConversationId === id
                        ? "Typing… · demo"
                        : contact.isOnline
                          ? "Online · demo"
                          : "Offline · demo"
                      : contact.isOnline === undefined
                        ? "On Eventis"
                        : contact.isOnline
                          ? "Online"
                          : "Offline"}
              </Text>
            </View>
          </Pressable>
          {isGroupChat ? (
            <Pressable
              onPress={() => {
                setSelectedNewMembers([]);
                setAddMembersError(null);
                setAddMembersOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Add members to group"
              style={styles.iconButton}
            >
              <Ionicons
                name="person-add-outline"
                size={21}
                color={colors.foreground}
              />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => startCall("VOICE")}
            accessibilityRole="button"
            accessibilityLabel={`${isGroupChat ? "Group voice call" : "Voice call"} with ${contactDisplayName}`}
            style={styles.iconButton}
          >
            <Ionicons
              name="call-outline"
              size={21}
              color={colors.foreground}
            />
          </Pressable>
          <Pressable
            onPress={() => startCall("VIDEO")}
            accessibilityRole="button"
            accessibilityLabel={`${isGroupChat ? "Group video call" : "Video call"} with ${contactDisplayName}`}
            style={styles.iconButton}
          >
            <Ionicons name="videocam-outline" size={21} color={colors.foreground} />
          </Pressable>
          <Pressable
            ref={menuButton}
            onPress={openMenu}
            accessibilityRole="button"
            accessibilityLabel="Conversation options"
            style={styles.iconButton}
          >
            <Ionicons
              name="ellipsis-vertical"
              size={21}
              color={colors.foreground}
            />
          </Pressable>
        </View>
        {searchOpen ? (
          <View style={[styles.searchRow, { backgroundColor: colors.input }]}>
            <TextInput
              autoFocus
              value={query}
              onChangeText={(value) => {
                setQuery(value);
                setMatchIndex(0);
              }}
              placeholder="Search this conversation"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
              accessibilityLabel="Search messages"
            />
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: colors.mutedForeground, fontSize: 11 }}
            >
              {query.trim()
                ? matches.length
                  ? `${Math.min(matchIndex + 1, matches.length)}/${matches.length}`
                  : "No results"
                : ""}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Older match"
              disabled={!matches.length || matchIndex >= matches.length - 1}
              onPress={() => setMatchIndex((index) => index + 1)}
              style={styles.searchArrow}
            >
              <Ionicons
                name="chevron-up"
                size={21}
                color={
                  matchIndex >= matches.length - 1
                    ? colors.disabled
                    : colors.foreground
                }
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Newer match"
              disabled={!matches.length || matchIndex === 0}
              onPress={() => setMatchIndex((index) => index - 1)}
              style={styles.searchArrow}
            >
              <Ionicons
                name="chevron-down"
                size={21}
                color={matchIndex === 0 ? colors.disabled : colors.foreground}
              />
            </Pressable>
            <Pressable
              onPress={() => {
                setQuery("");
                setSearchOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Close message search"
            >
              <Ionicons name="close" size={23} color={colors.foreground} />
            </Pressable>
          </View>
        ) : null}
        {error ? (
          <Pressable
            onPress={() => void run(() => loadMessages(id))}
            accessibilityRole="button"
            style={[styles.notice, { backgroundColor: colors.secondary }]}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: colors.destructive }}
            >
              {error} Tap to reload.
            </Text>
          </Pressable>
        ) : null}
        {notice ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              styles.notice,
              { backgroundColor: colors.secondary, color: colors.foreground },
            ]}
          >
            {notice}
          </Text>
        ) : null}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
        >
          <View style={{ flex: 1 }}>
            <FlatList
              ref={list}
              style={{ flex: 1 }}
              inverted
              initialNumToRender={12}
              maxToRenderPerBatch={8}
              windowSize={5}
              data={messages}
              keyExtractor={(message) => message.id}
              renderItem={({ item, index }) => (
                <MessageBubble
                  message={item}
                  contactName={contactDisplayName || "Chat"}
                  isGroupChat={isGroupChat}
                  resolveSender={(userId) => chat.getContact(userId)}
                  previous={messages[index + 1]}
                  highlighted={item.id === highlightedId}
                  replyEnabled={!contact.blocked && item.status !== "pending"}
                  onReply={message => {
                    setReply(message);
                    setEditing(null);
                    input.current?.focus();
                  }}
                  onActions={message => {
                    if (message.status !== "pending") setSelected(message);
                  }}
                  onImage={setImagePreview}
                  loadAttachment={chat.loadAttachment}
                  onCallBack={startCall}
                  yourUserId={yourUserId}
                  resolveVoterName={resolveVoterName}
                  onVotePoll={votePollOption}
                  onRetractPollVote={retractPollVote}
                />
              )}
              ListFooterComponent={
                <View style={styles.encryptionHeaderWrap}>
                  <View
                    style={[
                      styles.encryptionCard,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
                    <Ionicons
                      name="lock-closed"
                      size={12}
                      color={colors.primary}
                      style={{ marginTop: 1 }}
                    />
                    <Text
                      style={[
                        styles.encryptionCardText,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      Messages and calls are end-to-end encrypted. No one outside of this chat, not even Eventis, can read or listen to them.
                    </Text>
                  </View>
                </View>
              }
              contentContainerStyle={[
                styles.messages,
                !messages.length ? { justifyContent: "center" } : null,
              ]}
              automaticallyAdjustContentInsets={false}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onScroll={(event) => {
                nearBottom.current = event.nativeEvent.contentOffset.y < 120;
                setShowLatest(!nearBottom.current);
              }}
              scrollEventThrottle={100}
              onContentSizeChange={() => {
                if (nearBottom.current && !highlightedId)
                  list.current?.scrollToOffset({ offset: 0, animated: false });
              }}
              onLayout={() => {
                if (nearBottom.current && !highlightedId)
                  list.current?.scrollToOffset({ offset: 0, animated: false });
              }}
              onScrollToIndexFailed={({ index, averageItemLength }) => {
                list.current?.scrollToOffset({
                  offset: averageItemLength * index,
                  animated: false,
                });
                // Variable-height rows are measured in batches. Give the list
                // time to mount earlier history before requesting an exact jump.
                if (jumpAttempts.current++ < 20) {
                  jumpRetry.current = setTimeout(jumpToTarget, 250);
                }
              }}
              ListEmptyComponent={loadingHistory && !error ? <ActivityIndicator accessibilityLabel="Loading messages" color={colors.primary} /> :
                <View style={styles.center}>
                  <Ionicons
                    name="chatbubbles-outline"
                    size={36}
                    color={colors.primary}
                  />
                  <Text style={[styles.title, { color: colors.foreground }]}>
                    {query
                      ? "No matching messages"
                      : `Say hello to ${contact.name.split(" ")[0]}`}
                  </Text>
                  <Text
                    style={[
                      styles.smallText,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {query
                      ? "Try a different word or phrase."
                      : "Start a conversation about your next shared experience."}
                  </Text>
                </View>
              }
            />
            {showLatest && !searchOpen ? (
              <Pressable
                onPress={showNewest}
                accessibilityRole="button"
                accessibilityLabel="Jump to latest message"
                style={[styles.latest, { backgroundColor: colors.card }]}
              >
                <Ionicons
                  name="chevron-down"
                  size={24}
                  color={colors.mutedForeground}
                />
              </Pressable>
            ) : null}
          </View>
          {chat.typingConversationId === id ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.typing, { color: colors.mutedForeground }]}
            >
              ••• {contact.name.split(" ")[0]} is typing
              {chat.isDemoMode ? " · demo" : ""}
            </Text>
          ) : null}
          {reply || editing ? (
            <View
              style={[
                styles.composerContext,
                {
                  backgroundColor: colors.secondary,
                  borderLeftColor: colors.primary,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.quoteAuthor, { color: colors.primary }]}>
                  {editing
                    ? "Editing your message"
                    : `Replying to ${reply?.direction === "outgoing" ? "yourself" : contact.name}`}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[styles.smallText, { color: colors.foreground }]}
                >
                  {editing ?? reply
                    ? chatMessagePreview(editing ?? reply!)
                    : "Message"}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setReply(null);
                  if (editing) setComposer("");
                  setEditing(null);
                }}
                accessibilityRole="button"
                accessibilityLabel="Cancel reply or edit"
              >
                <Ionicons name="close" size={22} color={colors.foreground} />
              </Pressable>
            </View>
          ) : null}
          {media ? (
            <View style={styles.photoPreview}>
              {media.kind === "image" ? (
                <Image source={{ uri: media.uri }} style={styles.thumbnail} />
              ) : (
                <View style={[styles.thumbnail, styles.videoThumbnail]}>
                  <Ionicons name="videocam" size={26} color="#FFFFFF" />
                  <Text style={styles.videoLabel}>Video</Text>
                </View>
              )}
              <Pressable
                onPress={() => setMedia(null)}
                accessibilityRole="button"
                accessibilityLabel={`Remove selected ${media.kind}`}
              >
                <Ionicons
                  name="close-circle"
                  size={25}
                  color={colors.primary}
                />
              </Pressable>
            </View>
          ) : null}
          <ChatEmojiPicker
            visible={emojiOpen && !recordingActive && !contact.blocked}
            onSelect={insertEmoji}
            onClose={() => {
              setEmojiOpen(false);
              setTimeout(() => input.current?.focus(), 50);
            }}
          />
          {contact.blocked ? (
            <Pressable
              onPress={() => void run(() => chat.setBlocked(contact.id, false))}
              accessibilityRole="button"
              style={[
                styles.blocked,
                {
                  backgroundColor: colors.secondary,
                  paddingBottom: bottomInset + 12,
                },
              ]}
            >
              <Text style={{ color: colors.primary }}>
                This contact is blocked. Tap to unblock.
              </Text>
            </Pressable>
          ) : recordingActive ? (
            <View
              style={[
                styles.recordingComposer,
                {
                  paddingBottom: bottomInset + 8,
                  backgroundColor: colors.background,
                  borderTopColor: colors.border,
                },
              ]}
            >
              <Pressable
                onPress={() => void finishVoiceRecording(false)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Cancel voice recording"
                style={styles.recordingAction}
              >
                <Ionicons
                  name="trash-outline"
                  size={24}
                  color={colors.destructive}
                />
              </Pressable>
              <View style={styles.recordingStatus}>
                <View
                  style={[
                    styles.recordingDot,
                    {
                      backgroundColor: colors.destructive,
                      opacity:
                        Math.floor(recorderState.durationMillis / 500) % 2
                          ? 0.35
                          : 1,
                    },
                  ]}
                />
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.recordingTime, { color: colors.foreground }]}
                >
                  {formatRecordingTime(recorderState.durationMillis)}
                </Text>
                <View style={styles.recordingWave}>
                  {Array.from({ length: 13 }, (_, index) => (
                    <View
                      key={index}
                      style={[
                        styles.recordingBar,
                        {
                          height:
                            7 +
                            ((Math.floor(recorderState.durationMillis / 100) +
                              index * 3) %
                              5) *
                              4,
                          backgroundColor: colors.primary,
                        },
                      ]}
                    />
                  ))}
                </View>
              </View>
              <Pressable
                onPress={() => void finishVoiceRecording(true)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Send voice message"
                style={[styles.send, { backgroundColor: colors.primary }]}
              >
                {(
                  <Ionicons name="send" size={23} color="#FFFFFF" />
                )}
              </Pressable>
            </View>
          ) : (
            <View
              style={[
                styles.composer,
                {
                  paddingBottom: bottomInset + 8,
                  backgroundColor: colors.background,
                  borderTopColor: colors.border,
                },
              ]}
            >
              <Pressable
                onPress={openAttachments}
                disabled={busy || Boolean(editing)}
                accessibilityRole="button"
                accessibilityLabel={attachOpen ? "Close attachments" : "Add an attachment"}
                style={styles.composerPlusButton}
              >
                <View
                  style={[
                    styles.composerPlusCircle,
                    {
                      backgroundColor: colors.secondary,
                    },
                  ]}
                >
                  <Ionicons
                    name="add"
                    size={24}
                    color={busy || editing ? colors.disabled : colors.primary}
                  />
                </View>
              </Pressable>

              <View style={[styles.inputPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <TextInput
                  ref={input}
                  value={composer}
                  editable={!busy}
                  onChangeText={(value) => {
                    setComposer(value);
                    if (emojiOpen) setEmojiOpen(false);
                  }}
                  onFocus={() => {
                    if (attachOpen) setAttachOpen(false);
                    if (quickReplyOpen) setQuickReplyOpen(false);
                  }}
                  onSelectionChange={(event) =>
                    setComposerSelection(event.nativeEvent.selection)
                  }
                  placeholder={editing ? "Edit message" : "Message"}
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.input, { color: colors.foreground }]}
                  multiline
                  numberOfLines={1}
                  maxLength={4000}
                  accessibilityLabel="Message composer"
                />

                <Pressable
                  onPress={toggleEmojiPicker}
                  accessibilityRole="button"
                  accessibilityLabel={
                    emojiOpen ? "Close emoji picker" : "Open emoji picker"
                  }
                  style={styles.inputAction}
                >
                  <Ionicons
                    name="happy-outline"
                    size={24}
                    color={colors.mutedForeground}
                  />
                </Pressable>

                {!composer.trim() && !media && (
                  <Pressable
                    onPress={() => void takePhoto()}
                    disabled={busy || Boolean(editing)}
                    accessibilityRole="button"
                    accessibilityLabel="Take a photo"
                    style={styles.inputAction}
                  >
                    <Ionicons
                      name="camera-outline"
                      size={24}
                      color={
                        busy || editing
                          ? colors.disabled
                          : colors.mutedForeground
                      }
                    />
                  </Pressable>
                )}
              </View>

              <Pressable
                onPress={
                  composer.trim() || media || editing
                    ? () => void send()
                    : () => void startVoiceRecording()
                }
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={
                  editing
                    ? "Save edited message"
                    : composer.trim() || media
                      ? "Send message"
                      : "Record a voice note"
                }
                style={[
                  styles.send,
                  {
                    backgroundColor: colors.primary,
                  },
                ]}
              >
                <Ionicons
                  name={
                    editing
                      ? "checkmark"
                      : busy || composer.trim() || media
                        ? "send"
                        : "mic"
                  }
                  size={22}
                  color="#FFFFFF"
                />
              </Pressable>
            </View>
          )}
          <ChatActionSheet
            visible={attachOpen}
            layout="grid"
            inline
            actions={[
              {
                label: "Gallery",
                icon: "images" as const,
                iconColor: "#FFFFFF",
                iconBg: "#7C3AED",
                onPress: () => void pickPhoto(),
              },
              {
                label: "Upload Image",
                icon: "folder-open" as const,
                iconColor: "#FFFFFF",
                iconBg: "#6366F1",
                onPress: () => void pickDocumentImage(),
              },
              {
                label: "Event",
                icon: "calendar" as const,
                iconColor: "#FFFFFF",
                iconBg: "#F59E0B",
                onPress: () =>
                  router.push({
                    pathname: "/chat/share-event",
                    params: { conversationId: id },
                  } as never),
              },
              {
                label: "Quick Reply",
                icon: "flash" as const,
                iconColor: "#FFFFFF",
                iconBg: "#FACC15",
                onPress: () => toggleQuickReplies(),
              },
              {
                label: "Poll",
                icon: "bar-chart" as const,
                iconColor: "#FFFFFF",
                iconBg: "#22C55E",
                onPress: () =>
                  router.push({
                    pathname: "/chat/create-poll",
                    params: { conversationId: id },
                  } as never),
              },
              {
                label: "Camera",
                icon: "camera" as const,
                iconColor: "#FFFFFF",
                iconBg: "#EC4899",
                onPress: () => void takePhoto(),
              },
              {
                label: "Video",
                icon: "videocam" as const,
                iconColor: "#FFFFFF",
                iconBg: "#E11D48",
                onPress: () => void pickVideo(),
              },
              {
                label: "Audio",
                icon: "mic" as const,
                iconColor: "#FFFFFF",
                iconBg: "#F97316",
                onPress: () => void startVoiceRecording(),
              },
              ...(isGroupChat
                ? [
                    {
                      label: "Invite",
                      icon: "people" as const,
                      iconColor: "#FFFFFF",
                      iconBg: "#3B82F6",
                      onPress: () => {
                        if (conversation?.inviteCode) {
                          void Share.share({
                            message: `Join our group "${contactDisplayName}" on Eventis using invite code: ${conversation.inviteCode}`,
                          });
                        }
                      },
                    },
                  ]
                : [
                    {
                      label: "Voice Call",
                      icon: "call" as const,
                      iconColor: "#FFFFFF",
                      iconBg: "#10B981",
                      onPress: () => startCall("VOICE"),
                    },
                    {
                      label: "Video Call",
                      icon: "videocam" as const,
                      iconColor: "#FFFFFF",
                      iconBg: "#06B6D4",
                      onPress: () => startCall("VIDEO"),
                    },
                  ]),
            ]}
            onClose={() => setAttachOpen(false)}
          />
          <ChatQuickReplyPanel
            visible={quickReplyOpen}
            onSelect={insertQuickReply}
            onClose={() => setQuickReplyOpen(false)}
          />
        </KeyboardAvoidingView>
      </View>
      <ChatActionSheet
        visible={Boolean(selected)}
        layout="list"
        title="Message"
        header={selected && selected.status !== "pending" && !selected.deleted ? <ReactionPicker
          reactions={allMessages.find(item => item.id === selected.id)?.reactions}
          viewerId={yourUserId}
          onReact={emoji => {
            const messageId = selected.id;
            setSelected(null);
            void chat.reactToMessage(id, messageId, emoji).catch(cause => setNotice(cause instanceof Error ? cause.message : "Could not react. Try again."));
          }} /> : undefined}
        actions={messageActions}
        onClose={() => setSelected(null)}
      />
      <ChatPopupMenu
        visible={menu}
        anchor={menuAnchor}
        align="right"
        actions={[
          ...(isGroupChat
            ? [
                {
                  label: "Group info & members",
                  icon: "information-circle-outline" as const,
                  onPress: () =>
                    router.push({
                      pathname: "/chat/group-info",
                      params: { id },
                    }),
                },
                {
                  label: "Add members",
                  icon: "person-add-outline" as const,
                  onPress: () => {
                    setSelectedNewMembers([]);
                    setAddMembersError(null);
                    setAddMembersOpen(true);
                  },
                },
                ...(conversation.inviteCode
                  ? [
                      {
                        label: "Copy invite code",
                        icon: "copy-outline" as const,
                        onPress: async () => {
                          await Clipboard.setStringAsync(conversation.inviteCode!);
                          setNotice(`Invite code copied: ${conversation.inviteCode}`);
                        },
                      },
                      {
                        label: "Share invite code",
                        icon: "share-social-outline" as const,
                        onPress: async () => {
                          await Share.share({
                            message: `Join our group "${contactDisplayName}" on Eventis using invite code: ${conversation.inviteCode}`,
                          });
                        },
                      },
                    ]
                  : []),
              ]
            : [
                {
                  label: "Contact details",
                  icon: "person-outline" as const,
                  onPress: () =>
                    router.push({
                      pathname: "/chat/contact/[id]",
                      params: { id: contact.id },
                    }),
                },
              ]),
          {
            label: "Search",
            icon: "search-outline",
            onPress: () => {
              setSearchOpen(true);
              setQuery("");
              setMatchIndex(0);
            },
          },
          {
            label: conversation.muted
              ? "Unmute conversation"
              : "Mute conversation",
            icon: conversation.muted
              ? "notifications-outline"
              : "notifications-off-outline",
            onPress: () =>
              void run(() => chat.setMuted(id, !conversation.muted)),
          },
          ...(chat.isDemoMode
            ? [
                {
                  label: "Receive a demo reply",
                  icon: "flask-outline" as const,
                  onPress: () => void run(() => chat.simulateIncoming(id)),
                },
                {
                  label: "Simulate missed voice call",
                  icon: "call-outline" as const,
                  onPress: () => void run(() => chat.logCall(id, "VOICE", "MISSED")),
                },
                {
                  label: "Simulate missed video call",
                  icon: "videocam-outline" as const,
                  onPress: () => void run(() => chat.logCall(id, "VIDEO", "MISSED")),
                },
              ]
            : []),
          {
            label: "Clear chat",
            icon: "trash-outline",
            destructive: true,
            onPress: () =>
              setConfirm({
                title: "Clear this conversation?",
                description:
                  "All messages will be removed from this device. The contact stays in your chats.",
                action: () => chat.clearConversation(id),
              }),
          },
          {
            label: "Delete chat",
            icon: "close-circle-outline",
            destructive: true,
            onPress: () =>
              setConfirm({
                title: "Delete this conversation?",
                description:
                  "This removes the chat and its messages from this device. You can start a new chat with this contact later.",
                action: async () => {
                  await chat.clearConversation(id, true);
                  router.dismissTo("/chat");
                },
              }),
          },
        ]}
        onClose={() => setMenu(false)}
      />
      <ChatConfirmDialog
        visible={Boolean(confirm)}
        title={confirm?.title ?? "Confirm"}
        description={confirm?.description}
        confirmLabel={
          confirm?.title.startsWith("Save")
            ? "Save"
            : confirm?.title.startsWith("Clear")
              ? "Clear"
              : "Delete"
        }
        destructive={!confirm?.title.startsWith("Save")}
        onConfirm={() => {
          const action = confirm?.action;
          setConfirm(null);
          if (action) void run(action);
        }}
        onClose={() => setConfirm(null)}
      />
      <Modal
        visible={Boolean(imagePreview)}
        animationType="fade"
        onRequestClose={() => setImagePreview(null)}
      >
        <View style={[styles.center, { backgroundColor: "#000000" }]}>
          {imagePreview ? <Image
            source={{ uri: imagePreview }}
            style={styles.fullImage}
            resizeMode="contain"
          /> : null}
          <Pressable
            onPress={() => setImagePreview(null)}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            style={[styles.imageClose, { top: insets.top + 12 }]}
          >
            <Ionicons name="close" size={30} color="#FFFFFF" />
          </Pressable>
        </View>
      </Modal>

      {/* Add Members to Group Modal */}
      <Modal
        visible={addMembersOpen}
        animationType="slide"
        transparent
        onRequestClose={resetAddMembersForm}
      >
        <KeyboardAvoidingView
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.card, maxHeight: "90%" }]}>
            <View style={styles.sheetHandle} />
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
              Add Members
            </Text>
            <Text style={[styles.modalSubDesc, { color: colors.mutedForeground }]}>
              Select contacts to invite to {contactDisplayName}.
            </Text>

            {selectedNewMembers.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.selectedMembersRow}
                contentContainerStyle={styles.selectedMembersRowContent}
              >
                {selectedNewMembers.map((memberId) => {
                  const contact = selectedMemberContacts.current.get(memberId);
                  return (
                    <Pressable
                      key={memberId}
                      onPress={() => contact && toggleNewMember(contact)}
                      style={[
                        styles.selectedChip,
                        { backgroundColor: colors.input, borderColor: colors.border },
                      ]}
                    >
                      <Text
                        style={[styles.selectedChipText, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {contact?.name ?? "Member"}
                      </Text>
                      <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <View
              style={[
                styles.addMemberSearchBox,
                { backgroundColor: colors.input, borderColor: colors.border },
              ]}
            >
              <Ionicons name="search" size={16} color={colors.mutedForeground} />
              <TextInput
                value={addMemberSearchQuery}
                onChangeText={setAddMemberSearchQuery}
                placeholder="Search all Eventis users by name or username"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.addMemberSearchInput, { color: colors.foreground }]}
              />
              {addMemberSearchLoading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : null}
            </View>

            {addMemberSearchError ? (
              <Text style={[styles.modalErrorText, { color: colors.destructive }]}>
                {addMemberSearchError}
              </Text>
            ) : null}

            <ScrollView
              style={{ maxHeight: 260, marginVertical: 6 }}
              showsVerticalScrollIndicator={false}
            >
              {addMembersPickerContacts.length === 0 ? (
                <Text style={[styles.emptyPrompt, { color: colors.mutedForeground }]}>
                  {addMemberSearchQuery.trim()
                    ? `No Eventis users matching "${addMemberSearchQuery.trim()}"`
                    : "All your contacts are already in this group — search above to find any Eventis user."}
                </Text>
              ) : (
                addMembersPickerContacts.map((c) => {
                  const isSelected = selectedNewMembers.includes(c.id);
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => toggleNewMember(c)}
                      style={[
                        styles.contactRowSelect,
                        { borderBottomColor: colors.border },
                      ]}
                    >
                      <View style={styles.contactSelectAvatarBox}>
                        {c.avatarUrl ? (
                          <Image
                            source={{ uri: c.avatarUrl }}
                            style={styles.contactSelectAvatar}
                          />
                        ) : (
                          <View
                            style={[
                              styles.contactSelectAvatar,
                              { backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" },
                            ]}
                          >
                            <Ionicons name="person" size={16} color={colors.mutedForeground} />
                          </View>
                        )}
                      </View>
                      <Text
                        style={[
                          styles.contactSelectName,
                          { color: colors.foreground, flex: 1 },
                        ]}
                      >
                        {c.name}
                      </Text>
                      <View
                        style={[
                          styles.checkbox,
                          {
                            borderColor: isSelected ? colors.primary : colors.mutedForeground,
                            backgroundColor: isSelected ? colors.primary : "transparent",
                          },
                        ]}
                      >
                        {isSelected ? (
                          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })
              )}
              {addMemberSearchHasMore && addMemberSearchQuery.trim() ? (
                <Pressable
                  disabled={addMemberSearchLoading}
                  onPress={() => void loadMoreAddMemberResults()}
                  style={[styles.loadMoreBtn, { borderColor: colors.border }]}
                >
                  {addMemberSearchLoading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", fontSize: 13 }}>
                      Load more
                    </Text>
                  )}
                </Pressable>
              ) : null}
            </ScrollView>

            {addMembersError ? (
              <Text style={[styles.modalErrorText, { color: colors.destructive }]}>
                {addMembersError}
              </Text>
            ) : null}

            <View style={styles.modalBtnRow}>
              <Pressable
                onPress={resetAddMembersForm}
                disabled={addMembersBusy}
                style={[styles.modalActionBtn, { backgroundColor: colors.secondary }]}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                onPress={handleAddMembersSubmit}
                disabled={addMembersBusy || selectedNewMembers.length === 0}
                style={[
                  styles.modalActionBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: selectedNewMembers.length === 0 ? 0.6 : 1,
                  },
                ]}
              >
                {addMembersBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: "#FFFFFF", fontFamily: "Inter_600SemiBold" }}>
                    Add ({selectedNewMembers.length})
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center" },
  workspace: { flex: 1, width: "100%", maxWidth: 820 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  profile: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: { width: 42, height: 42, borderRadius: 21 },
  avatarFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#25283A" },
  avatarWrap: { position: "relative" },
  presenceDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  title: { fontFamily: "Inter_600SemiBold", fontSize: 16 },
  smallText: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 17 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    margin: 10,
    borderRadius: 13,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, fontSize: 14 },
  searchArrow: {
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  notice: { fontSize: 12, padding: 12 },
  messages: { flexGrow: 1, paddingHorizontal: 10, paddingVertical: 6 },
  latest: {
    position: "absolute",
    right: 12,
    bottom: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
    boxShadow: "0 1px 6px rgba(0,0,0,0.15)",
  },
  messageRow: { flexDirection: "row", width: "100%" },
  swipeReply: { width: 48, alignItems: "center", justifyContent: "center" },
  bubbleAvatarWrap: {
    marginRight: 6,
    alignSelf: "flex-end",
    marginBottom: 4,
  },
  bubbleAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  bubbleSenderName: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    marginBottom: 3,
  },
  bubble: {
    maxWidth: "84%",
    minWidth: 75,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingTop: 7,
    paddingBottom: 4,
    boxShadow: "0 1px 1px rgba(0,0,0,0.10)",
  },
  messageText: {
    fontFamily: "Inter_400Regular",
    fontSize: 15,
    lineHeight: 22,
    flexShrink: 1,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
    marginTop: 2,
  },
  timestamp: { fontSize: 10 },
  day: { alignItems: "center", marginTop: 12, marginBottom: 5 },
  dayText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 7,
    overflow: "hidden",
  },
  quote: {
    borderLeftWidth: 3,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
    marginBottom: 7,
    minWidth: 112,
  },
  quoteAuthor: { fontFamily: "Inter_700Bold", fontSize: 12, lineHeight: 17 },
  quoteText: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 18 },
  messageImage: {
    width: 210,
    height: 180,
    borderRadius: 11,
    maxWidth: "100%",
    marginBottom: 5,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  typing: { paddingHorizontal: 20, paddingVertical: 8, fontSize: 12 },
  composerContext: {
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 2,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderLeftWidth: 3,
    borderRadius: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 8,
    paddingHorizontal: 10,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  recordingComposer: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 7,
    paddingHorizontal: 9,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  recordingAction: {
    width: 42,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  recordingStatus: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  recordingDot: { width: 9, height: 9, borderRadius: 5 },
  recordingTime: {
    minWidth: 38,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
  },
  recordingWave: {
    flex: 1,
    minWidth: 0,
    height: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
  },
  recordingBar: { width: 3, borderRadius: 2 },
  inputPill: {
    flex: 1,
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 27,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 3,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 140,
    borderRadius: 22,
    paddingHorizontal: Platform.OS === "android" ? 10 : 13,
    paddingTop: Platform.OS === "android" ? 10 : 12,
    paddingBottom: Platform.OS === "android" ? 10 : 11,
    fontSize: 16,
    textAlignVertical: "center",
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  composerSideButton: {
    width: 42,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  composerPlusButton: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 2,
  },
  composerPlusCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  inputAction: {
    width: 36,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  photoPreview: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    gap: 12,
  },
  thumbnail: { width: 75, height: 65, borderRadius: 10 },
  videoThumbnail: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#111827",
    gap: 3,
  },
  videoLabel: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 10,
  },
  blocked: { padding: 20, alignItems: "center" },
  fullImage: { width: "100%", height: "100%" },
  imageClose: { position: "absolute", right: 20, padding: 8 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === "ios" ? 36 : 24,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(150,150,150,0.4)",
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    marginBottom: 6,
  },
  modalSubDesc: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginBottom: 12,
  },
  emptyPrompt: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    paddingVertical: 16,
    textAlign: "center",
  },
  addMemberSearchBox: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    marginBottom: 6,
  },
  addMemberSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    minHeight: 40,
  },
  selectedMembersRow: {
    marginTop: 8,
    maxHeight: 36,
  },
  selectedMembersRowContent: {
    gap: 6,
    paddingRight: 4,
  },
  selectedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  selectedChipText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    maxWidth: 120,
  },
  loadMoreBtn: {
    alignItems: "center",
    justifyContent: "center",
    height: 40,
    marginTop: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  contactRowSelect: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  contactSelectAvatarBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: "hidden",
  },
  contactSelectAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  contactSelectName: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  modalErrorText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    marginTop: 6,
    marginBottom: 2,
  },
  modalBtnRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 16,
  },
  modalActionBtn: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  callMessageContent: {
    paddingVertical: 4,
    gap: 8,
    minWidth: 200,
  },
  callMessageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  callMessageIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  callMessageTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  callBackPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 32,
    borderRadius: 16,
    paddingHorizontal: 12,
    marginTop: 2,
    alignSelf: "flex-start",
  },
  callBackPillText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  storyReplyCard: {
    borderRadius: 10,
    borderLeftWidth: 3,
    padding: 8,
    marginBottom: 6,
    gap: 6,
  },
  storyReplyHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  storyReplyTag: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.2,
  },
  storyReplyThumb: {
    width: 70,
    height: 100,
    borderRadius: 8,
  },
  encryptionHeaderWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  encryptionCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    maxWidth: 380,
  },
  encryptionCardText: {
    flex: 1,
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    lineHeight: 16,
    textAlign: "center",
  },
});
