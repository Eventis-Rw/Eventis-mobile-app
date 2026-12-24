import { ChatActionSheet } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatEmojiPicker } from "@/components/ChatEmojiPicker";
import { ChatEventCard } from "@/components/ChatEventCard";
import { ChatPopupMenu, type ChatMenuAnchor } from "@/components/ChatPopupMenu";
import { ChatQuickReplyPanel } from "@/components/ChatQuickReplyPanel";
import { ChatVideoBubble } from "@/components/ChatVideoBubble";
import { MediaPreviewModal, type PreviewMediaItem } from "@/components/MediaPreviewModal";
import { MessageReactions, ReactionPicker } from "@/components/MessageReactions";
import { VoiceNoteBubble } from "@/components/VoiceNoteBubble";
import { WhatsAppAttachmentDrawer } from "@/components/WhatsAppAttachmentDrawer";
import { useConnectionActions } from "@/components/love/ConnectionRequests";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { MembershipBadge } from "@/components/love/MembershipBadge";
import { useLoveConnect } from "@/components/love/UpgradePrompt";
import { useAuth } from "@/context/AuthContext";
import { useCall } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { KeyboardAvoidingView, useKeyboardState } from "@/components/KeyboardCompat";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useChatBottomInset } from "@/hooks/useChatBottomInset";
import { useFindLoveChatColors } from "@/hooks/useChatColors";
import { mediaUnavailableReason } from "@/services/liveMedia";
import { USE_FINDLOVE_API } from "@/services/findLoveService";
import { api } from "@/utils/apiClient";
import { formatChatDayLabel } from "@/utils/chatDates";
import { formatCallDurationLabel, parseRichMessageContent } from "@/utils/chatRichMessages";
import {
  formatMessageTime,
  loveMessagePreview,
  startsNewDay,
  type LoveChatContent,
  type LoveChatMessage,
  type LoveChatReplyRef,
} from "@/utils/findLoveChat";
import { LOVE_REQUEST_MESSAGE_MAX, messagesLeft } from "@/utils/findLoveConnections";
import { presenceLabel } from "@/utils/findLoveDiscovery";
import {
  canDeleteForEveryone,
  canEditMessage,
  DELETE_FOR_EVERYONE_WINDOW_MS,
  EDIT_MESSAGE_WINDOW_MS,
  formatRemainingTimeWindow,
} from "@/utils/messageActions";
import {
  extractSharedEventId,
  stripSharedEventBoilerplate,
} from "@/utils/shareEvent";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "@/utils/haptics";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

const NO_MESSAGES: LoveChatMessage[] = [];
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

type PendingMedia = {
  kind: "image" | "video";
  uri: string;
  width?: number;
  height?: number;
  durationMs?: number;
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRecordingTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function searchableText(message: LoveChatMessage): string {
  if (message.kind === "text") return message.text;
  if (message.kind === "image" || message.kind === "video") return message.caption ?? "";
  if (message.kind === "document") return message.name;
  return "";
}

function LoveMessageBubble({
  item,
  previous,
  peerUsername,
  viewerId,
  highlighted,
  replyEnabled,
  onReply,
  onLongPress,
  onImagePress,
  onCallBack,
}: {
  item: LoveChatMessage;
  previous?: LoveChatMessage;
  peerUsername: string;
  viewerId?: string;
  highlighted: boolean;
  replyEnabled: boolean;
  onReply: (message: LoveChatMessage) => void;
  onLongPress: (message: LoveChatMessage) => void;
  onImagePress: (uri: string) => void;
  onCallBack?: (type: "VOICE" | "VIDEO") => void;
}) {
  const colors = useFindLoveChatColors();
  const swipeRef = useRef<SwipeableMethods>(null);
  const parsed = item.kind === "text" ? parseRichMessageContent(item.text) : null;
  const callInfo = parsed?.callInfo;
  const rawDisplayText = parsed ? parsed.text : "";
  const sharedEventId = useMemo(
    () => (item.kind === "text" && !callInfo ? extractSharedEventId(rawDisplayText) : null),
    [item.kind, callInfo, rawDisplayText],
  );
  const displayText = useMemo(
    () => (sharedEventId ? stripSharedEventBoilerplate(rawDisplayText) : rawDisplayText),
    [sharedEventId, rawDisplayText],
  );
  const plain = item.kind === "document";
  const isMedia = item.kind === "image" || item.kind === "video";
  const newDay = startsNewDay(item, previous);
  const grouped =
    !newDay &&
    Boolean(previous) &&
    previous!.own === item.own &&
    Date.parse(item.sentAt) - Date.parse(previous!.sentAt) < 300000;
  const textColor = item.own && !plain ? colors.outgoingText : colors.incomingText;
  const metaColor = item.own && !plain ? colors.outgoingMeta : colors.incomingMeta;
  const ownOnDark = item.own && !plain && colors.outgoingIsDark;

  const openActions = () => {
    if (!item.id.startsWith("local-")) {
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onLongPress(item);
    }
  };

  return (
    <View>
      {newDay ? (
        <View style={styles.dayWrap}>
          <View
            style={[
              styles.dayDivider,
              {
                backgroundColor: colors.datePillBg,
                borderColor: colors.isDark ? colors.border : "rgba(0,0,0,0.06)",
              },
            ]}
          >
            <Text style={[styles.dayText, { color: colors.datePillText }]}>
              {formatChatDayLabel(item.sentAt)}
            </Text>
          </View>
        </View>
      ) : null}

      <ReanimatedSwipeable
        ref={swipeRef}
        enabled={replyEnabled && !item.id.startsWith("local-")}
        friction={2.2}
        dragOffsetFromLeft={28}
        dragOffsetFromRight={-999}
        leftThreshold={56}
        overshootLeft={false}
        overshootRight={false}
        renderLeftActions={() => <View style={styles.swipeReply} />}
        onSwipeableOpen={(direction) => {
          swipeRef.current?.close();
          if (direction !== "left") return;
          if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onReply(item);
        }}
      >
        <View
          style={[
            styles.messageRow,
            item.own ? styles.ownRow : styles.otherRow,
            { marginTop: grouped ? 2 : 7 },
          ]}
        >
          <View style={[styles.bubbleColumn, { alignItems: item.own ? "flex-end" : "flex-start" }]}>
            <Pressable
              onLongPress={openActions}
              onPress={
                item.kind === "image"
                  ? () => onImagePress(item.uri)
                  : Platform.OS === "web"
                    ? openActions
                    : undefined
              }
              delayLongPress={280}
              onAccessibilityTap={openActions}
              accessibilityRole="button"
              accessibilityLabel={`${item.own ? "You" : peerUsername}: ${loveMessagePreview(item)}`}
              accessibilityHint="Long press for message actions"
              style={[
                styles.bubble,
                isMedia && styles.mediaBubble,
                {
                  borderTopRightRadius: item.own && !grouped ? 3 : 16,
                  borderTopLeftRadius: !item.own && !grouped ? 3 : 16,
                },
                highlighted
                  ? { backgroundColor: colors.highlight, borderColor: colors.primary, borderWidth: 1.5 }
                  : item.own && !plain
                    ? {
                        backgroundColor: colors.outgoing,
                        borderColor: colors.isDark ? "rgba(240,89,154,0.16)" : "rgba(219,39,119,0.10)",
                        borderWidth: StyleSheet.hairlineWidth,
                      }
                    : {
                        backgroundColor: colors.incoming,
                        borderColor: colors.isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)",
                        borderWidth: StyleSheet.hairlineWidth,
                      },
              ]}
            >
              {item.replyTo ? (
                <View
                  style={[
                    styles.quote,
                    {
                      borderLeftColor: ownOnDark ? "#F9A8D4" : colors.primary,
                      backgroundColor: ownOnDark
                        ? "rgba(0,0,0,0.22)"
                        : item.own
                          ? "rgba(219,39,119,0.08)"
                          : colors.secondary,
                    },
                  ]}
                >
                  <Text
                    style={[styles.quoteAuthor, { color: ownOnDark ? "#F9A8D4" : colors.primary }]}
                    numberOfLines={1}
                  >
                    {item.replyTo.own ? "You" : peerUsername}
                  </Text>
                  <Text
                    style={[styles.quoteText, { color: ownOnDark ? "rgba(255,255,255,0.88)" : colors.mutedForeground }]}
                    numberOfLines={2}
                  >
                    {item.replyTo.text}
                  </Text>
                </View>
              ) : null}

              {callInfo ? (() => {
                const isMissed = callInfo.status === "MISSED";
                const isEnded = callInfo.status === "ENDED";
                const isCancelled = callInfo.status === "CANCELLED";
                const isVideoCall = callInfo.type === "VIDEO";
                const callTitle = isMissed
                  ? isVideoCall
                    ? "Missed video call"
                    : "Missed voice call"
                  : isVideoCall
                    ? "Video call"
                    : "Voice call";
                const callSubtitle = isMissed
                  ? "Tap to call back"
                  : isEnded
                    ? formatCallDurationLabel(callInfo.durationSec) || "Answered"
                    : isCancelled
                      ? "No answer"
                      : "Declined";
                const iconBg = isMissed
                  ? ownOnDark
                    ? "rgba(254, 202, 202, 0.22)"
                    : "rgba(239, 68, 68, 0.14)"
                  : ownOnDark
                    ? "rgba(255, 255, 255, 0.18)"
                    : `${colors.primary}18`;
                const iconColor = isMissed
                  ? ownOnDark
                    ? "#FECACA"
                    : "#EF4444"
                  : ownOnDark
                    ? "#FFFFFF"
                    : colors.primary;
                return (
                  <Pressable
                    disabled={!onCallBack}
                    onPress={() => onCallBack?.(callInfo.type)}
                    accessibilityRole="button"
                    accessibilityLabel={`${callTitle}, ${callSubtitle}`}
                    style={({ pressed }) => [
                      styles.callCard,
                      {
                        backgroundColor: ownOnDark
                          ? "rgba(0,0,0,0.18)"
                          : colors.isDark
                            ? "rgba(255,255,255,0.06)"
                            : "rgba(219,39,119,0.06)",
                        opacity: pressed ? 0.8 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.callCardIcon, { backgroundColor: iconBg }]}>
                      <Ionicons
                        name={isVideoCall ? "videocam" : "call"}
                        size={19}
                        color={iconColor}
                      />
                    </View>
                    <View style={styles.callCardCopy}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.callCardTitle,
                          {
                            color: isMissed
                              ? ownOnDark
                                ? "#FECACA"
                                : "#EF4444"
                              : textColor,
                          },
                        ]}
                      >
                        {callTitle}
                      </Text>
                      <View style={styles.callSubRow}>
                        <Ionicons
                          name={isMissed ? "arrow-down" : item.own ? "arrow-up" : "arrow-down"}
                          size={11}
                          color={isMissed ? (ownOnDark ? "#FECACA" : "#EF4444") : metaColor}
                          style={{ transform: [{ rotate: item.own ? "45deg" : "-45deg" }] }}
                        />
                        <Text numberOfLines={1} style={[styles.callCardSub, { color: metaColor }]}>
                          {callSubtitle}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })() : item.kind === "text" ? (
                <>
                  {displayText ? (
                    <Text style={[styles.messageText, { color: textColor }]}>{displayText}</Text>
                  ) : null}
                  {sharedEventId ? (
                    <ChatEventCard eventId={sharedEventId} onPrimary={ownOnDark} />
                  ) : null}
                </>
              ) : item.kind === "image" ? (
                <View>
                  <Image source={{ uri: item.uri }} style={styles.messageImage} resizeMode="cover" />
                  {item.caption ? (
                    <Text style={[styles.messageText, styles.mediaCaption, { color: textColor }]}>{item.caption}</Text>
                  ) : null}
                </View>
              ) : item.kind === "video" ? (
                <View>
                  <ChatVideoBubble uri={item.uri} />
                  {item.caption ? (
                    <Text style={[styles.messageText, styles.mediaCaption, { color: textColor }]}>{item.caption}</Text>
                  ) : null}
                </View>
              ) : item.kind === "voice" ? (
                <VoiceNoteBubble
                  uri={item.uri}
                  durationMs={item.durationMs}
                  onPrimary={ownOnDark}
                  accentColor={colors.primary}
                />
              ) : (
                <View style={styles.documentRow} accessibilityLabel={`Document ${item.name}`}>
                  <View style={[styles.documentIcon, { backgroundColor: colors.primary }]}>
                    <Ionicons name="document-text-outline" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.documentCopy}>
                    <Text style={[styles.documentName, { color: colors.foreground }]} numberOfLines={2}>
                      {item.name}
                    </Text>
                    {item.size ? (
                      <Text style={[styles.documentSize, { color: colors.mutedForeground }]}>
                        {formatBytes(item.size)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              )}

              <View style={styles.metaRow}>
                {item.editedAt ? (
                  <Text style={[styles.editedTag, { color: metaColor }]}>edited</Text>
                ) : null}
                <Text style={[styles.messageTime, { color: metaColor }]}>{formatMessageTime(item.sentAt)}</Text>
                {item.own ? (
                  <MaterialCommunityIcons
                    name={
                      item.status === "pending" || item.id.startsWith("local-")
                        ? "clock-outline"
                        : item.status === "read"
                          ? "check-all"
                          : "check"
                    }
                    size={15}
                    color={
                      item.status === "read"
                        ? plain
                          ? colors.primary
                          : colors.outgoingReceipt
                        : metaColor
                    }
                  />
                ) : null}
              </View>
            </Pressable>
            <MessageReactions
              reactions={item.reactions}
              viewerId={viewerId}
              align={item.own ? "right" : "left"}
              accentColor={colors.primary}
              onPress={openActions}
            />
          </View>
        </View>
      </ReanimatedSwipeable>
    </View>
  );
}

export default function LoveChatScreen() {
  const { user } = useAuth();
  const callActions = useCall();
  const chat = useChat();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useFindLoveChatColors();
  const insets = useAppSafeAreaInsets();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const { viewport, measureViewport, bottomInset } = useChatBottomInset(keyboardVisible);
  const { isLoading, getProfileById, getConnectionStatus, unconnect } = useLoveProfiles();
  const { recordMessage, recordConnection } = useFindLoveDemo();
  const {
    threads,
    sendMessage: saveMessage,
    editMessage,
    deleteMessage,
    deleteMessageForMe,
    markRead,
    watchChat,
    reactToMessage,
    emitActivity,
    getPeerActivity,
  } = useFindLoveChat();
  const { connect, upgradePrompt } = useLoveConnect();
  const { accept } = useConnectionActions();

  const profile = getProfileById(id ?? "");
  const status = profile ? getConnectionStatus(profile.id) : "none";
  const connected = status === "connected";
  const messages = (profile && threads[profile.id]?.messages) || NO_MESSAGES;
  const left = messagesLeft(status, profile ? threads[profile.id] : undefined);
  const peerActivity = getPeerActivity(profile?.userId);

  const [sending, setSending] = useState(false);
  const [calling, setCalling] = useState(false);
  const [composer, setComposer] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [reply, setReply] = useState<LoveChatMessage | null>(null);
  const [editing, setEditing] = useState<LoveChatMessage | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<LoveChatMessage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    message: LoveChatMessage;
    scope: "everyone" | "me";
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [unconnectOpen, setUnconnectOpen] = useState(false);
  const [unconnectBusy, setUnconnectBusy] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<PendingMedia | null>(null);
  const [pendingMediaItems, setPendingMediaItems] = useState<PreviewMediaItem[]>([]);
  const [sendingPreviewMedia, setSendingPreviewMedia] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [callMenuAnchor, setCallMenuAnchor] = useState<ChatMenuAnchor>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [stickyDateLabel, setStickyDateLabel] = useState<string | null>(null);
  const [showStickyDate, setShowStickyDate] = useState(false);
  // The header, search bar and "connect first" banner all sit above the
  // KeyboardAvoidingView, and the banner is unique to this screen's
  // pre-connection composer. Measuring that stack and feeding it in as an
  // explicit offset keeps the composer above the keyboard even when the
  // automatic offset guess is unavailable (e.g. the native keyboard
  // controller isn't loaded, such as in Expo Go) — without it the extra
  // banner height above the composer was enough to let the keyboard cover it.
  const [aboveKeyboardHeight, setAboveKeyboardHeight] = useState(0);

  const recordingSession = useRef(false);
  const nearBottom = useRef(true);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stickyDateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 15 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: any; index?: number | null }> }) => {
      if (!viewableItems.length) return;
      const topItem = viewableItems[0]?.item as LoveChatMessage | undefined;
      if (topItem?.sentAt) {
        setStickyDateLabel(formatChatDayLabel(topItem.sentAt));
      }
    },
  ).current;
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const attachPressInAtRef = useRef(0);
  const listRef = useRef<FlatList<LoveChatMessage>>(null);
  const callButtonRef = useRef<ComponentRef<typeof View>>(null);
  const openCallMenu = () => {
    if (!callButtonRef.current) {
      setCallMenuOpen(true);
      return;
    }
    callButtonRef.current.measureInWindow((x, y, width, height) => {
      setCallMenuAnchor({ x, y, width, height });
      setCallMenuOpen(true);
    });
  };
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 200);

  // Keep the newest messages visible above the composer whenever the keyboard opens.
  useEffect(() => {
    if (!keyboardVisible || searchOpen || !nearBottom.current) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [keyboardVisible, searchOpen]);

  const canSend = composer.trim().length > 0 || Boolean(pendingMedia);
  const subtitle = useMemo(() => {
    if (!profile) return "Connection";
    if (status === "pending") return "Request sent · waiting for an answer";
    if (status === "received") return "Wants to connect with you";
    if (status === "none") return "Not connected yet";
    return presenceLabel(profile) ?? `${profile.city} · Connected`;
  }, [profile, status]);

  // Search matches (newest first)
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matched: { id: string; index: number }[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      if (searchableText(messages[i]).toLowerCase().includes(q)) {
        matched.push({ id: messages[i].id, index: i });
      }
    }
    return matched;
  }, [messages, searchQuery]);

  const highlightedId = searchMatches[matchIndex]?.id;

  useEffect(() => {
    if (!searchMatches.length) return;
    const clamped = Math.min(matchIndex, searchMatches.length - 1);
    const target = searchMatches[clamped];
    if (!target) return;
    try {
      listRef.current?.scrollToIndex({ index: target.index, animated: true, viewPosition: 0.5 });
    } catch {
      // Ignore if list hasn't measured that index yet.
    }
  }, [matchIndex, searchMatches]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!id) return;
    return watchChat(id);
  }, [id, status, watchChat]);

  useEffect(() => {
    if (id) markRead(id);
  }, [id, messages, markRead]);

  useEffect(
    () => () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (stickyDateTimerRef.current) clearTimeout(stickyDateTimerRef.current);
      if (profile?.id && connected) {
        emitActivity(profile.id, "typing", false, profile.userId);
        emitActivity(profile.id, "recording", false, profile.userId);
      }
      if (recordingSession.current) {
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      }
    },
    [connected, emitActivity, profile?.id, profile?.userId],
  );

  const scrollToLatest = useCallback((animated = true) => {
    listRef.current?.scrollToEnd({ animated });
    setShowScrollBottom(false);
    nearBottom.current = true;
  }, []);

  if (!profile && isLoading) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        <Ionicons name="chatbubble-outline" size={40} color={colors.mutedForeground} />
        <Text style={[styles.notFoundTitle, { color: colors.foreground }]}>Conversation unavailable</Text>
        <Pressable onPress={() => router.back()}>
          <Text style={[styles.goBack, { color: colors.primary }]}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  const chatProfile = profile;

  const buildReplyRef = (msg: LoveChatMessage): LoveChatReplyRef => ({
    id: msg.id,
    text: loveMessagePreview(msg).replace(/^You:\s*/, ""),
    own: msg.own,
  });

  async function append(content: LoveChatContent): Promise<boolean> {
    try {
      await saveMessage(chatProfile.id, content, {
        replyTo: reply ? buildReplyRef(reply) : undefined,
        peerUserId: chatProfile.userId,
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Your message wasn't sent. Please try again.");
      return false;
    }
    setReply(null);
    recordMessage(chatProfile);
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    return true;
  }

  async function sendMessage() {
    const text = composer.trim();
    if ((!text && !pendingMedia) || sending) return;

    // Editing an existing message
    if (editing) {
      if (!text) return;
      setSending(true);
      try {
        await editMessage(chatProfile.id, editing.id, text);
        setEditing(null);
        setComposer("");
        if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not edit message.");
      } finally {
        setSending(false);
      }
      return;
    }

    // Sending a photo or video (with optional caption)
    if (pendingMedia && connected) {
      const mediaToSend = pendingMedia;
      setPendingMedia(null);
      setComposer("");
      setSending(true);
      const ok = await append(
        mediaToSend.kind === "image"
          ? {
              kind: "image",
              uri: mediaToSend.uri,
              caption: text || undefined,
              width: mediaToSend.width,
              height: mediaToSend.height,
            }
          : {
              kind: "video",
              uri: mediaToSend.uri,
              caption: text || undefined,
              durationMs: mediaToSend.durationMs,
            },
      );
      setSending(false);
      if (!ok) {
        setPendingMedia(mediaToSend);
        setComposer(text);
      }
      return;
    }

    if (!text) return;

    if (connected || status !== "none") {
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      if (connected) {
        emitActivity(chatProfile.id, "typing", false, chatProfile.userId);
      }
      setComposer("");
      if (!(await append({ kind: "text", text }))) setComposer(text);
      return;
    }

    // No request yet: the message goes with a new connection request.
    setSending(true);
    const sent = await connect(chatProfile, text);
    setSending(false);
    if (!sent) return;
    if (!USE_FINDLOVE_API) await append({ kind: "text", text });
    recordConnection(
      "request",
      `Request sent to ${chatProfile.username}`,
      "Your message went with it. You'll be told when they answer.",
      "sent",
    );
    setComposer("");
  }

  async function pickPhotoOrVideo(appendToPreview = false) {
    setAttachOpen(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: true,
        selectionLimit: 8,
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.length) return;
      const mapped: PreviewMediaItem[] = result.assets.map((asset) => {
        const isVideo = asset.type === "video";
        return {
          kind: isVideo ? "video" : "image",
          uri: asset.uri,
          mimeType: asset.mimeType || (isVideo ? "video/mp4" : "image/jpeg"),
          fileName:
            asset.fileName ||
            `${isVideo ? "video" : "photo"}-${Date.now()}.${isVideo ? "mp4" : "jpg"}`,
          width: asset.width ?? undefined,
          height: asset.height ?? undefined,
          durationMs: asset.duration ?? undefined,
        };
      });
      setPendingMediaItems((current) =>
        appendToPreview ? [...current, ...mapped].slice(0, 8) : mapped,
      );
    } catch {
      setNotice("We couldn't open your photo library. Check permissions and try again.");
    }
  }

  async function pickVideoOnly() {
    setAttachOpen(false);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["videos"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setPendingMediaItems([
        {
          kind: "video",
          uri: asset.uri,
          mimeType: asset.mimeType || "video/mp4",
          fileName: asset.fileName || `video-${Date.now()}.mp4`,
          width: asset.width ?? undefined,
          height: asset.height ?? undefined,
          durationMs: asset.duration ?? undefined,
        },
      ]);
    } catch {
      setNotice("We couldn't open your video library. Check permissions and try again.");
    }
  }

  async function takePhoto() {
    setAttachOpen(false);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setNotice("Allow camera access to take a photo.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setPendingMediaItems([
        {
          kind: "image",
          uri: asset.uri,
          mimeType: asset.mimeType || "image/jpeg",
          fileName: asset.fileName || `photo-${Date.now()}.jpg`,
          width: asset.width ?? undefined,
          height: asset.height ?? undefined,
        },
      ]);
    } catch {
      setNotice("We couldn't open the camera. Try choosing from your library instead.");
    }
  }

  async function sendPendingMedia(captionText: string) {
    if (!pendingMediaItems.length || sendingPreviewMedia) return;
    const queue = [...pendingMediaItems];
    setSendingPreviewMedia(true);
    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        const caption = i === 0 ? captionText.trim() || undefined : undefined;
        const ok = await append(
          item.kind === "image"
            ? {
                kind: "image",
                uri: item.uri,
                caption,
                width: item.width,
                height: item.height,
              }
            : {
                kind: "video",
                uri: item.uri,
                caption,
                durationMs: item.durationMs,
              },
        );
        if (!ok) {
          setPendingMediaItems(queue.slice(i));
          return;
        }
      }
      setPendingMediaItems([]);
      if (captionText.trim()) setComposer("");
    } finally {
      setSendingPreviewMedia(false);
    }
  }

  async function attachDocument() {
    setAttachOpen(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
      if (result.canceled) return;
      const file = result.assets[0];
      if (file.size && file.size > MAX_DOCUMENT_BYTES) {
        setNotice(`Choose a file under ${formatBytes(MAX_DOCUMENT_BYTES)}.`);
        return;
      }
      await append({
        kind: "document",
        name: file.name,
        uri: file.uri,
        mimeType: file.mimeType ?? undefined,
        size: file.size,
      });
    } catch {
      setNotice("We couldn't open your files. Please try again.");
    }
  }

  async function startRecording() {
    setAttachOpen(false);
    setEmojiOpen(false);
    setQuickReplyOpen(false);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setNotice("Allow microphone access in your phone settings to record a voice note.");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingSession.current = true;
      setRecording(true);
      if (connected) {
        emitActivity(chatProfile.id, "typing", false, chatProfile.userId);
        emitActivity(chatProfile.id, "recording", true, chatProfile.userId);
      }
    } catch {
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      setNotice("Voice recording could not start.");
    }
  }

  async function finishRecording(send: boolean) {
    if (!recording) return;
    if (connected) {
      emitActivity(chatProfile.id, "recording", false, chatProfile.userId);
    }
    const durationMs = recorderState.durationMillis;
    try {
      await recorder.stop();
      const uri = recorder.uri ?? recorderState.url;
      if (!send) return;
      if (durationMs < 500) {
        setNotice("Hold on a little longer to record a voice note.");
        return;
      }
      if (!uri) throw new Error("missing recording");
      await append({ kind: "voice", uri, durationMs });
    } catch {
      setNotice("The voice note could not be saved.");
    } finally {
      setRecording(false);
      recordingSession.current = false;
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  }

  // Release the microphone immediately if the user backgrounds Eventis mid-voice-note.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" && recordingSession.current) {
        recordingSession.current = false;
        setRecording(false);
        void Promise.resolve(recorder.stop()).catch(() => {});
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [recorder]);

  const startCall = async (type: "VOICE" | "VIDEO") => {
    if (calling) return;
    const isExpoGoPreview =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (isExpoGoPreview) {
      await callActions
        .startCall(`love-preview-${chatProfile.id}`, type, chatProfile.username, {
          avatarUrl: chatProfile.imageUrl || undefined,
          service: "FINDLOVE",
        })
        .catch((error) => {
          setNotice(error instanceof Error ? error.message : "The call could not be started.");
        });
      return;
    }
    if (!USE_FINDLOVE_API || !user || user.isDemo) {
      setNotice("Sign in with an Eventis account to call in the app.");
      return;
    }
    if (!connected) {
      setNotice("Connect first before starting a call.");
      return;
    }
    if (!chatProfile.userId) {
      setNotice("This member cannot be called right now.");
      return;
    }
    setCalling(true);
    try {
      let conversationId: string | null = null;
      try {
        const created = await api.post<{ id?: string }>("/api/v1/chat/conversations", {
          userIds: [chatProfile.userId],
          service: "FINDLOVE",
        });
        if (created?.id) conversationId = created.id;
      } catch {
        // Fall back to standard direct conversation when the server only accepts service=EVENTIS.
      }
      if (!conversationId) {
        const convo = await chat.startConversation(chatProfile.userId);
        conversationId = convo.id;
      }
      await callActions.startCall(conversationId, type, chatProfile.username, {
        avatarUrl: chatProfile.imageUrl || undefined,
        service: "FINDLOVE",
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The call could not be started.");
    } finally {
      setCalling(false);
    }
  };

  const toggleEmojiPicker = () => {
    if (emojiOpen) {
      setEmojiOpen(false);
      setTimeout(() => inputRef.current?.focus(), 50);
      return;
    }
    Keyboard.dismiss();
    setAttachOpen(false);
    setQuickReplyOpen(false);
    setEmojiOpen(true);
  };

  const confirmDeleteMessage = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      if (deleteTarget.scope === "everyone") {
        await deleteMessage(chatProfile.id, deleteTarget.message.id);
      } else {
        await deleteMessageForMe(chatProfile.id, deleteTarget.message.id);
      }
      setDeleteTarget(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not delete message.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmUnconnect = async () => {
    if (unconnectBusy) return;
    setUnconnectBusy(true);
    try {
      const ok = await unconnect(chatProfile.id);
      setUnconnectOpen(false);
      if (ok) {
        setNotice(`Disconnected from ${chatProfile.username}`);
        router.back();
      }
    } finally {
      setUnconnectBusy(false);
    }
  };

  const messageActions = useMemo(() => {
    if (!selectedMessage) return [];
    const target = selectedMessage;
    const actions: {
      label: string;
      icon: keyof typeof Ionicons.glyphMap;
      destructive?: boolean;
      onPress: () => void;
    }[] = [];

    if (connected) {
      actions.push({
        label: "Reply",
        icon: "return-up-back-outline",
        onPress: () => {
          setSelectedMessage(null);
          setEditing(null);
          setEmojiOpen(false);
          setAttachOpen(false);
          setQuickReplyOpen(false);
          setReply(target);
          setTimeout(() => inputRef.current?.focus(), 60);
        },
      });
    }

    const copyable = searchableText(target);
    if (copyable) {
      actions.push({
        label: "Copy text",
        icon: "copy-outline",
        onPress: () => {
          setSelectedMessage(null);
          void Clipboard.setStringAsync(copyable).then(() => setNotice("Copied to clipboard")).catch(() => {});
        },
      });
    }

    if (target.own && target.kind === "text" && connected && canEditMessage(target.sentAt)) {
      const leftLabel = formatRemainingTimeWindow(target.sentAt, EDIT_MESSAGE_WINDOW_MS);
      actions.push({
        label: leftLabel ? `Edit message (${leftLabel})` : "Edit message",
        icon: "create-outline",
        onPress: () => {
          setSelectedMessage(null);
          setReply(null);
          setEmojiOpen(false);
          setAttachOpen(false);
          setQuickReplyOpen(false);
          setEditing(target);
          setComposer(target.text);
          setTimeout(() => inputRef.current?.focus(), 60);
        },
      });
    }

    if (target.own && canDeleteForEveryone(target.sentAt)) {
      const leftLabel = formatRemainingTimeWindow(target.sentAt, DELETE_FOR_EVERYONE_WINDOW_MS);
      actions.push({
        label: leftLabel ? `Delete for everyone (${leftLabel})` : "Delete for everyone",
        icon: "trash-outline",
        destructive: true,
        onPress: () => {
          setSelectedMessage(null);
          setDeleteTarget({ message: target, scope: "everyone" });
        },
      });
    }

    actions.push({
      label: "Delete for me",
      icon: "eye-off-outline",
      destructive: true,
      onPress: () => {
        setSelectedMessage(null);
        setDeleteTarget({ message: target, scope: "me" });
      },
    });

    return actions;
  }, [selectedMessage, connected]);

  return (
    <View
      ref={viewport}
      onLayout={measureViewport}
      style={[styles.root, { backgroundColor: colors.wallpaper }]}
    >
      <LoveAtmosphere variant="chat" />
      <View onLayout={(event) => setAboveKeyboardHeight(event.nativeEvent.layout.height)}>
      {/* Header (Behance Image 3: transparent atmospheric top bar + circular glass back & call buttons) */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 9,
            backgroundColor: "transparent",
            borderBottomColor: "rgba(255, 255, 255, 0.06)",
          },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.headerCircleBtn,
            { opacity: pressed ? 0.72 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={() =>
            connected
              ? setHeaderMenuOpen(true)
              : router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any)
          }
          style={styles.headerProfile}
          accessibilityRole="button"
          accessibilityLabel={`View ${profile.username}'s options and profile`}
        >
          <Image
            source={{ uri: profile.imageUrl }}
            style={styles.avatar}
            resizeMode="cover"
            accessibilityLabel={`Profile photo of ${profile.username}`}
          />
          <View style={styles.headerCopy}>
            <View style={styles.nameRow}>
              <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                {profile.username}
              </Text>
              <MembershipBadge type={profile.accountType} size="sm" iconOnly />
              {!USE_FINDLOVE_API ? (
                <View style={[styles.demoBadge, { backgroundColor: colors.glass }]}>
                  <Text style={[styles.demoText, { color: colors.primary }]}>DEMO</Text>
                </View>
              ) : null}
            </View>
            {peerActivity ? (
              <View style={styles.headerActivityRow}>
                <Ionicons
                  name={peerActivity === "recording" ? "mic" : "ellipsis-horizontal"}
                  size={12}
                  color={colors.primary}
                />
                <Text
                  style={[styles.subtitle, { color: colors.primary, fontFamily: "Inter_600SemiBold", marginTop: 0 }]}
                  numberOfLines={1}
                >
                  {peerActivity === "recording" ? "recording audio…" : "typing…"}
                </Text>
              </View>
            ) : (
              <View style={styles.headerActivityRow}>
                {subtitle.toLowerCase().includes("online") ? (
                  <View style={styles.headerOnlineDot} />
                ) : null}
                <Text style={[styles.subtitle, { color: colors.mutedForeground, marginTop: 0 }]} numberOfLines={1}>
                  {subtitle}
                </Text>
              </View>
            )}
          </View>
        </Pressable>

        {connected ? (
          <View style={[styles.headerCallRow, { opacity: calling ? 0.5 : 1 }]}>
            <Pressable
              onPress={() => void startCall("VOICE")}
              disabled={calling}
              style={({ pressed }) => [
                styles.headerCircleBtn,
                pressed && { opacity: 0.72 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Audio call ${profile.username}`}
            >
              <Ionicons name="call-outline" size={18} color="#FFFFFF" />
            </Pressable>
            <Pressable
              onPress={() => void startCall("VIDEO")}
              disabled={calling}
              style={({ pressed }) => [
                styles.headerCircleBtn,
                pressed && { opacity: 0.72 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Video call ${profile.username}`}
            >
              <Ionicons name="videocam-outline" size={19} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* In-Conversation Search Bar */}
      {searchOpen ? (
        <View style={[styles.searchRow, { backgroundColor: colors.input, borderColor: colors.border }]}>
          <Ionicons name="search-outline" size={18} color={colors.mutedForeground} style={{ marginRight: 6 }} />
          <TextInput
            autoFocus
            value={searchQuery}
            onChangeText={(value) => {
              setSearchQuery(value);
              setMatchIndex(0);
            }}
            placeholder="Search this conversation"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
            accessibilityLabel="Search messages"
          />
          <Text accessibilityLiveRegion="polite" style={{ color: colors.mutedForeground, fontSize: 11 }}>
            {searchQuery.trim()
              ? searchMatches.length
                ? `${Math.min(matchIndex + 1, searchMatches.length)}/${searchMatches.length}`
                : "No results"
              : ""}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Older match"
            disabled={!searchMatches.length || matchIndex >= searchMatches.length - 1}
            onPress={() => setMatchIndex((index) => index + 1)}
            style={styles.searchArrow}
          >
            <Ionicons
              name="chevron-up"
              size={20}
              color={matchIndex >= searchMatches.length - 1 ? colors.disabled : colors.foreground}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Newer match"
            disabled={!searchMatches.length || matchIndex === 0}
            onPress={() => setMatchIndex((index) => index - 1)}
            style={styles.searchArrow}
          >
            <Ionicons
              name="chevron-down"
              size={20}
              color={matchIndex === 0 ? colors.disabled : colors.foreground}
            />
          </Pressable>
          <Pressable
            onPress={() => {
              setSearchQuery("");
              setSearchOpen(false);
            }}
            accessibilityRole="button"
            accessibilityLabel="Close search"
            style={styles.searchArrow}
          >
            <Ionicons name="close" size={20} color={colors.foreground} />
          </Pressable>
        </View>
      ) : null}

      {/* Notice / Status Banner */}
      {notice || !connected ? (
        <View style={[styles.verificationNote, { backgroundColor: colors.secondary }]}>
          <Ionicons
            name={notice ? "information-circle-outline" : "shield-checkmark-outline"}
            size={15}
            color={notice ? colors.primary : colors.success}
          />
          <Text
            style={[styles.verificationText, { color: notice ? colors.foreground : colors.mutedForeground }]}
            accessibilityLiveRegion="polite"
          >
            {notice ?? "You can send one message before you connect"}
          </Text>
        </View>
      ) : null}
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
        keyboardVerticalOffset={aboveKeyboardHeight}
      >
        <View style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            initialNumToRender={12}
            maxToRenderPerBatch={6}
            updateCellsBatchingPeriod={50}
            windowSize={5}
            removeClippedSubviews={Platform.OS === "android"}
            contentContainerStyle={[styles.messages, !messages.length && { flexGrow: 1, justifyContent: "center" }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onContentSizeChange={() => {
              if (nearBottom.current && !searchOpen) {
                listRef.current?.scrollToEnd({ animated: false });
              }
            }}
            onScroll={(event) => {
              const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
              const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
              const atBottom = distanceFromBottom < 120;
              nearBottom.current = atBottom;
              const nextShowBottom = !atBottom && messages.length > 4;
              setShowScrollBottom((prev) => (prev === nextShowBottom ? prev : nextShowBottom));
              if (messages.length > 4) {
                setShowStickyDate((prev) => (prev ? prev : true));
                if (stickyDateTimerRef.current) clearTimeout(stickyDateTimerRef.current);
                stickyDateTimerRef.current = setTimeout(() => setShowStickyDate(false), 1200);
              }
            }}
            scrollEventThrottle={150}
            viewabilityConfig={viewabilityConfig}
            onViewableItemsChanged={onViewableItemsChanged}
            onScrollToIndexFailed={() => {}}
            ListHeaderComponent={
              messages.length > 0 ? (
                <View style={styles.encryptionWrap}>
                  <View style={[styles.encryptionPill, { backgroundColor: colors.encryptionBg }]}>
                    <Ionicons name="lock-closed" size={11} color={colors.encryptionIcon} />
                    <Text style={[styles.encryptionText, { color: colors.encryptionText }]}>
                      Private FindLove chat · Swipe to reply, hold to react
                    </Text>
                  </View>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              <View style={styles.emptyChat}>
                <Ionicons name="chatbubbles-outline" size={34} color={colors.primary} />
                <Text style={[styles.emptyChatText, { color: colors.mutedForeground }]}>
                  {connected
                    ? `Say hello to ${profile.username} 👋`
                    : `Introduce yourself to ${profile.username}. Your message goes with your connection request.`}
                </Text>
              </View>
            }
            renderItem={({ item, index }) => (
              <LoveMessageBubble
                item={item}
                previous={messages[index - 1]}
                peerUsername={profile.username}
                viewerId={user?.id}
                highlighted={item.id === highlightedId}
                replyEnabled={connected}
                onReply={(msg) => {
                  setEditing(null);
                  setReply(msg);
                  setTimeout(() => inputRef.current?.focus(), 40);
                }}
                onLongPress={setSelectedMessage}
                onImagePress={setImagePreview}
                onCallBack={connected ? (type) => void startCall(type) : undefined}
              />
            )}
          />

          {/* Floating Sticky Date Pill while scrolling */}
          {showStickyDate && stickyDateLabel ? (
            <View pointerEvents="none" style={styles.floatingDateWrap}>
              <View
                style={[
                  styles.dayDivider,
                  styles.floatingDatePill,
                  {
                    backgroundColor: colors.datePillBg,
                    borderColor: colors.isDark ? colors.border : "rgba(0,0,0,0.08)",
                  },
                ]}
              >
                <Text style={[styles.dayText, { color: colors.datePillText }]}>
                  {stickyDateLabel}
                </Text>
              </View>
            </View>
          ) : null}

          {/* Scroll to Latest FAB */}
          {showScrollBottom ? (
            <Pressable
              onPress={() => scrollToLatest(true)}
              style={[styles.latestFab, { backgroundColor: colors.card, borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel="Scroll to latest messages"
            >
              <Ionicons name="chevron-down" size={20} color={colors.foreground} />
            </Pressable>
          ) : null}
        </View>

        {/* Live Typing / Recording Pill */}
        {peerActivity ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.liveActivityPill,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <Ionicons
              name={peerActivity === "recording" ? "mic" : "ellipsis-horizontal"}
              size={14}
              color={colors.primary}
            />
            <Text style={[styles.liveActivityText, { color: colors.primary }]}>
              {peerActivity === "recording"
                ? `${profile.username} is recording audio…`
                : `${profile.username} is typing…`}
            </Text>
          </View>
        ) : null}

        {/* Reply / Edit Context Banner */}
        {connected && (reply || editing) ? (
          <View
            style={[
              styles.composerContext,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
              <Text style={[styles.contextTitle, { color: colors.primary }]}>
                {editing ? "Editing message" : `Replying to ${reply?.own ? "yourself" : profile.username}`}
              </Text>
              <Text style={[styles.contextBody, { color: colors.mutedForeground }]} numberOfLines={1}>
                {editing ? (editing.kind === "text" ? editing.text : "") : reply ? loveMessagePreview(reply) : ""}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                setReply(null);
                if (editing) {
                  setEditing(null);
                  setComposer("");
                }
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={editing ? "Cancel editing" : "Cancel reply"}
            >
              <Ionicons name="close" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>
        ) : null}

        {/* Pending Photo / Video Preview */}
        {connected && pendingMedia ? (
          <View style={[styles.pendingMediaBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Image source={{ uri: pendingMedia.uri }} style={styles.pendingThumb} resizeMode="cover" />
            <View style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
              <Text style={[styles.pendingTitle, { color: colors.foreground }]}>
                {pendingMedia.kind === "video" ? "Video ready to send" : "Photo ready to send"}
              </Text>
              <Text style={[styles.pendingSub, { color: colors.mutedForeground }]}>
                Add an optional caption below or tap send
              </Text>
            </View>
            <Pressable
              onPress={() => setPendingMedia(null)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Remove attachment"
            >
              <Ionicons name="close-circle" size={22} color={colors.destructive} />
            </Pressable>
          </View>
        ) : null}

        {/* Composer */}
        {!connected ? (
          <View
            style={[
              styles.composer,
              styles.requestComposer,
              {
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingBottom: bottomInset + 8,
              },
            ]}
          >
            {left > 0 ? (
              <View style={styles.requestRow}>
                <TextInput
                  value={composer}
                  onChangeText={setComposer}
                  placeholder={status === "received" ? `Reply to ${profile.username}` : `Write a message to ${profile.username}`}
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.requestInput, { backgroundColor: colors.input, color: colors.foreground, borderColor: colors.border }]}
                  multiline
                  maxLength={LOVE_REQUEST_MESSAGE_MAX}
                  accessibilityLabel={`Message ${profile.username}`}
                />
                <Pressable
                  onPress={() => void sendMessage()}
                  disabled={!canSend || sending}
                  style={[styles.sendButton, { backgroundColor: colors.primary, opacity: canSend && !sending ? 1 : 0.5 }]}
                  accessibilityRole="button"
                  accessibilityLabel={status === "none" ? "Send message and connection request" : "Send message"}
                >
                  {sending ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="arrow-up" size={21} color="#FFFFFF" />}
                </Pressable>
              </View>
            ) : (
              <Text style={[styles.requestText, { color: colors.mutedForeground }]}>
                {status === "received"
                  ? `Accept ${profile.username}'s request to keep chatting.`
                  : `Message sent. You can keep chatting once ${profile.username} accepts.`}
              </Text>
            )}
            {status === "received" ? (
              <Pressable
                onPress={() => void accept(chatProfile)}
                style={({ pressed }) => [styles.acceptButton, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
                accessibilityRole="button"
              >
                <Ionicons name="checkmark" size={18} color="#FFFFFF" />
                <Text style={styles.acceptText}>Accept request</Text>
              </Pressable>
            ) : null}
            {left > 0 ? (
              <Text style={[styles.requestHint, { color: colors.mutedForeground }]}>
                {composer.length}/{LOVE_REQUEST_MESSAGE_MAX} · one message until you're connected
              </Text>
            ) : null}
          </View>
        ) : recording ? (
          <View
            style={[
              styles.composer,
              {
                borderTopColor: colors.border,
                backgroundColor: colors.surface,
                paddingBottom: bottomInset + 8,
              },
            ]}
          >
            <Pressable
              onPress={() => void finishRecording(false)}
              style={[styles.composerSide, { backgroundColor: colors.secondary }]}
              accessibilityRole="button"
              accessibilityLabel="Cancel voice note"
            >
              <Ionicons name="trash-outline" size={20} color={colors.destructive} />
            </Pressable>
            <View style={[styles.recordingStatus, { backgroundColor: colors.input, borderColor: colors.border }]}>
              <View
                style={[
                  styles.recordingDot,
                  { backgroundColor: colors.destructive, opacity: Math.floor(recorderState.durationMillis / 500) % 2 ? 0.35 : 1 },
                ]}
              />
              <Text style={[styles.recordingTime, { color: colors.foreground }]} accessibilityLiveRegion="polite">
                {formatRecordingTime(recorderState.durationMillis)}
              </Text>
              <Text style={[styles.recordingHint, { color: colors.mutedForeground }]}>Recording…</Text>
            </View>
            <Pressable
              onPress={() => void finishRecording(true)}
              style={[styles.sendButton, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
              accessibilityLabel="Send voice note"
            >
              <Ionicons name="arrow-up" size={21} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          <View
            style={[
              styles.composer,
              {
                borderTopColor: "rgba(255, 255, 255, 0.06)",
                backgroundColor: "#07070B",
                paddingBottom: attachOpen || emojiOpen || quickReplyOpen ? 8 : bottomInset + 8,
              },
            ]}
          >
            <Pressable
              onPressIn={() => {
                if (sending || editing) return;
                attachPressInAtRef.current = Date.now();
                if (attachOpen) {
                  setAttachOpen(false);
                  setTimeout(() => inputRef.current?.focus(), 60);
                  return;
                }
                Keyboard.dismiss();
                setEmojiOpen(false);
                setQuickReplyOpen(false);
                setAttachOpen(true);
              }}
              onPress={() => {
                if (Date.now() - attachPressInAtRef.current < 500) return;
                if (attachOpen) {
                  setAttachOpen(false);
                  setTimeout(() => inputRef.current?.focus(), 60);
                  return;
                }
                Keyboard.dismiss();
                setEmojiOpen(false);
                setQuickReplyOpen(false);
                setAttachOpen(true);
              }}
              hitSlop={8}
              disabled={sending || Boolean(editing)}
              style={[
                styles.composerSide,
                {
                  backgroundColor: attachOpen ? colors.primary : colors.secondary,
                  opacity: sending || editing ? 0.5 : 1,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={attachOpen ? "Switch to keyboard" : "Add attachment"}
            >
              {attachOpen ? (
                <MaterialCommunityIcons name="keyboard-outline" size={21} color="#FFFFFF" />
              ) : (
                <Ionicons name="add" size={24} color={colors.primary} />
              )}
            </Pressable>

            <View style={[styles.inputPill, { backgroundColor: colors.input, borderColor: colors.border }]}>
              <TextInput
                ref={inputRef}
                value={composer}
                editable={!sending}
                onChangeText={(value) => {
                  setComposer(value);
                  if (emojiOpen) setEmojiOpen(false);
                  if (connected) {
                    const hasText = value.trim().length > 0;
                    emitActivity(chatProfile.id, "typing", hasText, chatProfile.userId);
                    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
                    if (hasText) {
                      typingTimerRef.current = setTimeout(() => {
                        emitActivity(chatProfile.id, "typing", false, chatProfile.userId);
                      }, 3200);
                    }
                  }
                }}
                onFocus={() => {
                  if (attachOpen) setAttachOpen(false);
                  if (emojiOpen) setEmojiOpen(false);
                  if (quickReplyOpen) setQuickReplyOpen(false);
                }}
                placeholder={
                  editing
                    ? "Edit message"
                    : pendingMedia
                      ? "Add a caption…"
                      : "Type your message..."
                }
                placeholderTextColor={colors.mutedForeground}
                style={[styles.pillInput, { color: colors.foreground }]}
                multiline
                maxLength={2000}
                accessibilityLabel={`Message ${profile.username}`}
              />
              <Pressable
                onPress={toggleEmojiPicker}
                accessibilityRole="button"
                accessibilityLabel={emojiOpen ? "Close emoji picker" : "Open emoji picker"}
                style={styles.pillIconBtn}
              >
                <Ionicons
                  name={emojiOpen ? "keypad-outline" : "happy-outline"}
                  size={22}
                  color={emojiOpen ? colors.primary : colors.mutedForeground}
                />
              </Pressable>
              {!composer.trim() && !pendingMedia && !editing ? (
                <Pressable
                  onPress={() => void takePhoto()}
                  disabled={sending}
                  accessibilityRole="button"
                  accessibilityLabel="Take a photo"
                  style={styles.pillIconBtn}
                >
                  <Ionicons name="camera-outline" size={22} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>

            {canSend || editing ? (
              <Pressable
                onPress={() => void sendMessage()}
                disabled={sending}
                style={[styles.sendButton, { backgroundColor: colors.primary, opacity: sending ? 0.6 : 1 }]}
                accessibilityRole="button"
                accessibilityLabel={editing ? "Save edit" : "Send message"}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name={editing ? "checkmark" : "send"} size={18} color="#FFFFFF" />
                )}
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void startRecording()}
                style={[
                  styles.sendButton,
                  {
                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                    borderWidth: 1,
                    borderColor: "rgba(255, 255, 255, 0.12)",
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Record a voice note"
              >
                <Ionicons name="mic-outline" size={20} color="#FFFFFF" />
              </Pressable>
            )}
          </View>
        )}

        {/* Inline WhatsApp-Style Attachment Drawer */}
        <WhatsAppAttachmentDrawer
          visible={attachOpen && connected}
          allowVideos
          maxSelection={8}
          accentColor={colors.primary}
          onOpenFullGallery={() => void pickPhotoOrVideo(false)}
          onConfirmAssets={(items) => setPendingMediaItems(items)}
          onClose={() => setAttachOpen(false)}
          actions={[
            {
              label: "Photos",
              icon: "images",
              iconColor: "#FFFFFF",
              iconBg: colors.primary,
              onPress: () => void pickPhotoOrVideo(false),
            },
            {
              label: "Camera",
              icon: "camera",
              iconColor: "#FFFFFF",
              iconBg: "#EC4899",
              onPress: () => void takePhoto(),
            },
            {
              label: "Video",
              icon: "videocam",
              iconColor: "#FFFFFF",
              iconBg: "#DB2777",
              onPress: () => void pickVideoOnly(),
            },
            {
              label: "Document",
              icon: "document-text",
              iconColor: "#FFFFFF",
              iconBg: "#8B5CF6",
              onPress: () => void attachDocument(),
            },
            {
              label: "Event",
              icon: "calendar",
              iconColor: "#FFFFFF",
              iconBg: "#F59E0B",
              onPress: () => {
                setAttachOpen(false);
                router.push({
                  pathname: "/chat/share-event",
                  params: { loveProfileId: profile.id },
                } as never);
              },
            },
            {
              label: "Quick Reply",
              icon: "flash",
              iconColor: "#FFFFFF",
              iconBg: "#0EA5E9",
              onPress: () => {
                setAttachOpen(false);
                setEmojiOpen(false);
                setQuickReplyOpen(true);
              },
            },
            {
              label: "Audio",
              icon: "mic",
              iconColor: "#FFFFFF",
              iconBg: "#F97316",
              onPress: () => void startRecording(),
            },
          ]}
        />

        {/* Full-Screen Multi-Select Media Preview Modal */}
        <MediaPreviewModal
          visible={pendingMediaItems.length > 0}
          items={pendingMediaItems}
          recipientName={profile.username}
          initialCaption={composer}
          sending={sendingPreviewMedia}
          accentColor={colors.primary}
          onAddMore={() => void pickPhotoOrVideo(true)}
          onRemoveItem={(removeIndex) => {
            setPendingMediaItems((current) =>
              current.filter((_, idx) => idx !== removeIndex),
            );
          }}
          onUpdateItem={(itemIndex, nextItem) => {
            setPendingMediaItems((current) =>
              current.map((item, idx) => (idx === itemIndex ? nextItem : item)),
            );
          }}
          onSend={(captionText) => void sendPendingMedia(captionText)}
          onClose={() => {
            if (!sendingPreviewMedia) setPendingMediaItems([]);
          }}
        />

        {/* Emoji Picker Panel */}
        <ChatEmojiPicker
          visible={emojiOpen}
          onSelect={(emoji) => setComposer((current) => `${current}${emoji}`)}
          onClose={() => setEmojiOpen(false)}
        />

        {/* Quick Replies Panel */}
        <ChatQuickReplyPanel
          visible={quickReplyOpen}
          onSelect={(text) => {
            setComposer((current) => (current.trim() ? `${current.trim()} ${text}` : text));
            setQuickReplyOpen(false);
            setTimeout(() => inputRef.current?.focus(), 50);
          }}
          onClose={() => setQuickReplyOpen(false)}
        />
      </KeyboardAvoidingView>

      {/* Call Type Menu (Audio / Video) */}
      <ChatPopupMenu
        visible={callMenuOpen}
        anchor={callMenuAnchor}
        align="right"
        actions={[
          {
            label: "Audio call",
            icon: "call-outline",
            onPress: () => {
              setTimeout(() => void startCall("VOICE"), 120);
            },
          },
          {
            label: "Video call",
            icon: "videocam-outline",
            onPress: () => {
              setTimeout(() => void startCall("VIDEO"), 120);
            },
          },
        ]}
        onClose={() => setCallMenuOpen(false)}
      />

      {/* Conversation Options Sheet */}
      <ChatActionSheet
        visible={headerMenuOpen}
        layout="list"
        title={profile.username}
        actions={[
          {
            label: "Search messages",
            icon: "search-outline",
            onPress: () => {
              setHeaderMenuOpen(false);
              setSearchOpen(true);
            },
          },
          {
            label: "View profile",
            icon: "person-outline",
            onPress: () => {
              setHeaderMenuOpen(false);
              router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any);
            },
          },
          {
            label: "Audio call",
            icon: "call-outline",
            onPress: () => {
              setHeaderMenuOpen(false);
              setTimeout(() => void startCall("VOICE"), 120);
            },
          },
          {
            label: "Video call",
            icon: "videocam-outline",
            onPress: () => {
              setHeaderMenuOpen(false);
              setTimeout(() => void startCall("VIDEO"), 120);
            },
          },
          ...(connected
            ? [
                {
                  label: "Unconnect",
                  icon: "person-remove-outline" as const,
                  destructive: true,
                  onPress: () => {
                    setHeaderMenuOpen(false);
                    setUnconnectOpen(true);
                  },
                },
              ]
            : []),
        ]}
        onClose={() => setHeaderMenuOpen(false)}
      />

      {/* Message Long-Press Sheet (Reactions + Reply / Copy / Edit / Delete) */}
      <ChatActionSheet
        visible={!!selectedMessage}
        layout="list"
        actions={messageActions}
        header={
          selectedMessage ? (
            <ReactionPicker
              reactions={messages.find((message) => message.id === selectedMessage.id)?.reactions}
              viewerId={user?.id}
              accentColor={colors.primary}
              onReact={(emoji) => {
                if (!selectedMessage || !id) return;
                const messageId = selectedMessage.id;
                setSelectedMessage(null);
                void reactToMessage(id, messageId, emoji).catch((cause) =>
                  setNotice(cause instanceof Error ? cause.message : "Could not react. Try again."),
                );
              }}
            />
          ) : undefined
        }
        onClose={() => setSelectedMessage(null)}
      />

      {/* Delete Confirmation Dialog */}
      <ChatConfirmDialog
        visible={!!deleteTarget}
        title={deleteTarget?.scope === "everyone" ? "Delete for everyone?" : "Delete for you?"}
        description={
          deleteTarget?.scope === "everyone"
            ? "This permanently deletes the message for everyone in this chat."
            : "This hides the message from your chat on this device only."
        }
        confirmLabel={
          deleteBusy
            ? "Deleting…"
            : deleteTarget?.scope === "everyone"
            ? "Delete for everyone"
            : "Delete for me"
        }
        destructive
        busy={deleteBusy}
        onConfirm={() => void confirmDeleteMessage()}
        onClose={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
      />

      {/* Unconnect Confirmation Dialog */}
      <ChatConfirmDialog
        visible={unconnectOpen}
        title={`Unconnect from ${profile.username}?`}
        description={`You and ${profile.username} will no longer be connected on FindLove.`}
        confirmLabel={unconnectBusy ? "Unconnecting…" : "Unconnect"}
        destructive
        busy={unconnectBusy}
        onConfirm={() => void confirmUnconnect()}
        onClose={() => {
          if (!unconnectBusy) setUnconnectOpen(false);
        }}
      />

      {/* Fullscreen Image Preview Modal */}
      <Modal
        visible={!!imagePreview}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setImagePreview(null)}
      >
        <Pressable
          style={styles.imageModalOverlay}
          onPress={() => setImagePreview(null)}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
        >
          {imagePreview ? (
            <Image source={{ uri: imagePreview }} style={styles.imageModalFull} resizeMode="contain" />
          ) : null}
          <View style={[styles.imageModalClose, { top: insets.top + 12 }]}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </View>
        </Pressable>
      </Modal>

      {upgradePrompt}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCallRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerOnlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#22C55E",
  },
  headerButton: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  headerProfile: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minWidth: 0 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  headerCopy: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { flexShrink: 1, fontSize: 16, fontFamily: "Inter_700Bold" },
  demoBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  demoText: { fontSize: 9, letterSpacing: 0.6, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  headerAction: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  callPillBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 3,
    height: 36,
  },
  callPillBtn: {
    width: 36,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  callPillDivider: {
    width: StyleSheet.hairlineWidth,
    height: 18,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 42, fontSize: 14, fontFamily: "Inter_400Regular" },
  searchArrow: { width: 32, height: 40, alignItems: "center", justifyContent: "center" },
  verificationNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  verificationText: { flexShrink: 1, fontSize: 12, fontFamily: "Inter_500Medium" },
  keyboardView: { flex: 1 },
  messages: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 14, gap: 6 },
  encryptionWrap: { alignItems: "center", marginBottom: 8 },
  encryptionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  encryptionText: { fontSize: 11, fontFamily: "Inter_500Medium" },
  emptyChat: { alignItems: "center", justifyContent: "center", paddingVertical: 64, paddingHorizontal: 28, gap: 10 },
  emptyChatText: { fontSize: 14, lineHeight: 21, textAlign: "center", fontFamily: "Inter_400Regular" },
  dayWrap: { alignItems: "center", marginTop: 12, marginBottom: 6 },
  dayDivider: {
    alignSelf: "center",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  dayText: { fontSize: 11.5, fontFamily: "Inter_600SemiBold" },
  floatingDateWrap: {
    position: "absolute",
    top: 8,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  floatingDatePill: {
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 3,
  },
  headerActivityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 1,
  },
  liveActivityPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  liveActivityText: {
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  callCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 11,
    minWidth: 196,
  },
  callCardIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  callCardCopy: {
    flex: 1,
    gap: 2,
  },
  callCardTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  callSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  callCardSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 11.5,
  },
  swipeReply: { width: 28 },
  messageRow: { flexDirection: "row" },
  ownRow: { justifyContent: "flex-end" },
  otherRow: { justifyContent: "flex-start" },
  bubbleColumn: { maxWidth: "82%" },
  bubble: { maxWidth: "100%", borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9 },
  mediaBubble: { paddingHorizontal: 7, paddingTop: 7, paddingBottom: 8 },
  quote: {
    borderLeftWidth: 2.5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: 4,
  },
  quoteAuthor: { fontSize: 11, fontFamily: "Inter_700Bold" },
  quoteText: { fontSize: 11.5, lineHeight: 15, fontFamily: "Inter_400Regular", marginTop: 1 },
  messageText: { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular" },
  mediaCaption: { marginTop: 6, paddingHorizontal: 4 },
  messageImage: { width: 220, height: 185, borderRadius: 12, maxWidth: "100%" },
  documentRow: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 170 },
  documentIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  documentCopy: { flex: 1 },
  documentName: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  documentSize: { fontSize: 11, marginTop: 2, fontFamily: "Inter_400Regular" },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 4 },
  editedTag: { fontSize: 10, fontStyle: "italic", fontFamily: "Inter_400Regular" },
  messageTime: { fontSize: 10, fontFamily: "Inter_500Medium" },
  latestFab: {
    position: "absolute",
    right: 14,
    bottom: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
  },
  composerContext: {
    marginHorizontal: 12,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  contextTitle: { fontSize: 11, fontFamily: "Inter_700Bold" },
  contextBody: { fontSize: 11.5, fontFamily: "Inter_400Regular", marginTop: 0 },
  pendingMediaBar: {
    marginHorizontal: 12,
    marginBottom: 6,
    padding: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pendingThumb: { width: 46, height: 46, borderRadius: 10 },
  pendingTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  pendingSub: { fontSize: 11.5, fontFamily: "Inter_400Regular", marginTop: 1 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composerSide: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  inputPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "flex-end",
    paddingLeft: 14,
    paddingRight: 6,
  },
  pillInput: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "center",
  },
  pillIconBtn: { width: 34, height: 42, alignItems: "center", justifyContent: "center" },
  requestInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 112,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  recordingStatus: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  recordingDot: { width: 9, height: 9, borderRadius: 5 },
  recordingTime: { fontSize: 14, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  recordingHint: { fontSize: 13, fontFamily: "Inter_400Regular" },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  requestComposer: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  requestRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  requestText: { fontSize: 13, textAlign: "center", paddingVertical: 4, fontFamily: "Inter_500Medium" },
  requestHint: { fontSize: 11, textAlign: "center", fontFamily: "Inter_400Regular" },
  acceptButton: {
    minHeight: 44,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  acceptText: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_600SemiBold" },
  imageModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.95)",
    alignItems: "center",
    justifyContent: "center",
  },
  imageModalFull: { width: "100%", height: "85%" },
  imageModalClose: {
    position: "absolute",
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  notFound: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  notFoundTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  goBack: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
