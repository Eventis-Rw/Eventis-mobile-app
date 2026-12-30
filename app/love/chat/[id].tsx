import { ChatActionSheet } from "@/components/ChatActionSheet";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatEmojiPicker } from "@/components/ChatEmojiPicker";
import { ChatEventCard } from "@/components/ChatEventCard";
import { ChatLiveCard } from "@/components/ChatLiveCard";
import { ChatPopupMenu, type ChatMenuAnchor } from "@/components/ChatPopupMenu";
import { ChatQuickReplyPanel } from "@/components/ChatQuickReplyPanel";
import { ChatVideoBubble } from "@/components/ChatVideoBubble";
import { ChatBlurBackdrop, ChatBlurTarget } from "@/components/ChatWallpaper";
import { MediaPreviewModal, type PreviewMediaItem } from "@/components/MediaPreviewModal";
import { MessageInfoModal, type MessageInfoPayload } from "@/components/MessageInfoModal";
import { MessageReactions, ReactionPicker } from "@/components/MessageReactions";
import { SwipeToReplyRow } from "@/components/SwipeToReplyRow";
import { VoiceNoteBubble } from "@/components/VoiceNoteBubble";
import { WhatsAppAttachmentDrawer } from "@/components/WhatsAppAttachmentDrawer";
import { useConnectionActions } from "@/components/love/ConnectionRequests";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { LoveVerifiedBadge } from "@/components/love/MembershipBadge";
import { PrivateFeaturePrompt, useLoveConnect } from "@/components/love/UpgradePrompt";
import { useAuth } from "@/context/AuthContext";
import { useCall } from "@/context/CallContext";
import { useChat } from "@/context/ChatContext";
import { useFindLoveChat } from "@/context/FindLoveChatContext";
import { useFindLoveDemo } from "@/context/FindLoveDemoContext";
import { useLoveProfiles } from "@/context/LoveProfilesContext";
import { useMyLoveProfile } from "@/context/MyLoveProfileContext";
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
import { lastSeenLabel } from "@/utils/findLoveDiscovery";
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
import {
  parseLiveChatMessage,
  stripLiveChatBoilerplate,
} from "@/utils/liveShareLink";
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

const LoveMessageBubble = React.memo(function LoveMessageBubble({
  item,
  previous,
  peerUsername,
  loveProfileId,
  viewerId,
  highlighted,
  replyEnabled,
  onReply,
  onInfo,
  onLongPress,
  onImagePress,
  onCallBack,
}: {
  item: LoveChatMessage;
  previous?: LoveChatMessage;
  peerUsername: string;
  loveProfileId?: string;
  viewerId?: string;
  highlighted: boolean;
  replyEnabled: boolean;
  onReply: (message: LoveChatMessage) => void;
  onInfo?: (message: LoveChatMessage) => void;
  onLongPress: (message: LoveChatMessage) => void;
  onImagePress: (uri: string) => void;
  onCallBack?: (type: "VOICE" | "VIDEO") => void;
}) {
  const colors = useFindLoveChatColors();
  const parsed = item.kind === "text" ? parseRichMessageContent(item.text) : null;
  const callInfo = parsed?.callInfo;
  const rawDisplayText = parsed ? parsed.text : "";
  const sharedEventId = useMemo(
    () => (item.kind === "text" && !callInfo ? extractSharedEventId(rawDisplayText) : null),
    [item.kind, callInfo, rawDisplayText],
  );
  const sharedLive = useMemo(
    () => (item.kind === "text" && !callInfo ? parseLiveChatMessage(rawDisplayText) : null),
    [item.kind, callInfo, rawDisplayText],
  );
  const displayText = useMemo(() => {
    const afterEvent = sharedEventId
      ? stripSharedEventBoilerplate(rawDisplayText)
      : rawDisplayText;
    return sharedLive ? stripLiveChatBoilerplate(afterEvent) : afterEvent;
  }, [sharedEventId, sharedLive, rawDisplayText]);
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

  const openActions = useCallback(() => {
    if (!item.id.startsWith("local-")) {
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onLongPress(item);
    }
  }, [item, onLongPress]);

  const handleSwipeReply = useCallback(() => {
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onReply(item);
  }, [item, onReply]);

  const handleSwipeInfo = useCallback(() => {
    if (!onInfo) return;
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onInfo(item);
  }, [item, onInfo]);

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

      <SwipeToReplyRow
        enabled={replyEnabled && !item.id.startsWith("local-")}
        accentColor={colors.primary}
        onReply={handleSwipeReply}
        infoEnabled={item.own && !item.id.startsWith("local-") && item.status !== "pending" && Boolean(onInfo)}
        onInfo={handleSwipeInfo}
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
              accessibilityRole={Platform.OS === "web" ? undefined : "button"}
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
                  {sharedLive ? (
                    <ChatLiveCard
                      live={sharedLive}
                      loveProfileId={loveProfileId}
                      onPrimary={ownOnDark}
                    />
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
      </SwipeToReplyRow>
    </View>
  );
});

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
  const { accountType } = useMyLoveProfile();
  const isPrivateMember = accountType === "private";
  const [lockedFeature, setLockedFeature] = useState<{ title: string; description: string } | null>(null);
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
  const [infoMessage, setInfoMessage] = useState<LoveChatMessage | null>(null);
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
  const chatBlurTarget = useRef<ComponentRef<typeof View> | null>(null);
  const [topOverlayHeight, setTopOverlayHeight] = useState(() => insets.top + 60);
  const [bottomDockHeight, setBottomDockHeight] = useState(() => bottomInset + 60);

  const recordingSession = useRef(false);
  const nearBottom = useRef(true);
  const showScrollBottomRef = useRef(false);
  const showStickyDateRef = useRef(false);
  const stickyDateLabelRef = useRef<string | null>(null);
  const startCallRef = useRef<((type: "VOICE" | "VIDEO") => void) | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stickyDateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 15 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: any; index?: number | null }> }) => {
      if (!viewableItems.length) return;
      // In an inverted FlatList, the highest visible index is the topmost message on screen.
      let topToken = viewableItems[0];
      for (const token of viewableItems) {
        if ((token.index ?? -1) > (topToken.index ?? -1)) topToken = token;
      }
      const topItem = topToken?.item as LoveChatMessage | undefined;
      if (topItem?.sentAt) {
        const nextLabel = formatChatDayLabel(topItem.sentAt);
        if (nextLabel !== stickyDateLabelRef.current) {
          stickyDateLabelRef.current = nextLabel;
          setStickyDateLabel(nextLabel);
        }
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

  // Inverted data (newest first at index 0) so the chat opens instantly at the latest message
  // and scales smoothly to thousands of messages without measuring the full list height.
  const reversedMessages = useMemo(
    () => (messages.length > 1 ? [...messages].reverse() : messages),
    [messages],
  );
  const messageCountRef = useRef(messages.length);
  messageCountRef.current = messages.length;

  // Keep the newest messages visible above the composer whenever the keyboard opens.
  useEffect(() => {
    if (!keyboardVisible || searchOpen || !nearBottom.current) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [keyboardVisible, searchOpen]);

  const canSend = composer.trim().length > 0 || Boolean(pendingMedia);
  const subtitle = useMemo(() => {
    if (!profile) return "Connection";
    if (status === "pending") return "Request sent · waiting for an answer";
    if (status === "received") return "Wants to connect with you";
    if (status === "none") return "Not connected yet";
    return lastSeenLabel(profile)?.label ?? `${profile.city} · Connected`;
  }, [profile, status]);

  // Search matches (newest first — index matches `reversedMessages` directly in inverted FlatList)
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matched: { id: string; index: number }[] = [];
    for (let i = 0; i < reversedMessages.length; i++) {
      if (searchableText(reversedMessages[i]).toLowerCase().includes(q)) {
        matched.push({ id: reversedMessages[i].id, index: i });
      }
    }
    return matched;
  }, [reversedMessages, searchQuery]);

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
    listRef.current?.scrollToOffset({ offset: 0, animated });
    showScrollBottomRef.current = false;
    setShowScrollBottom(false);
    nearBottom.current = true;
  }, []);

  const keyExtractorMessage = useCallback((item: LoveChatMessage) => item.id, []);

  const handleBubbleReply = useCallback((msg: LoveChatMessage) => {
    setEditing(null);
    setReply(msg);
    setTimeout(() => inputRef.current?.focus(), 40);
  }, []);

  const handleBubbleInfo = useCallback((msg: LoveChatMessage) => {
    if (msg.own && !msg.id.startsWith("local-") && msg.status !== "pending") {
      setInfoMessage(msg);
    }
  }, []);

  const handleBubbleCallBack = useCallback((type: "VOICE" | "VIDEO") => {
    startCallRef.current?.(type);
  }, []);

  const handleListScroll = useCallback(
    (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      const y = event.nativeEvent.contentOffset.y;
      const atBottom = y < 120;
      nearBottom.current = atBottom;
      const count = messageCountRef.current;
      const nextShowBottom = !atBottom && count > 4;
      if (nextShowBottom !== showScrollBottomRef.current) {
        showScrollBottomRef.current = nextShowBottom;
        setShowScrollBottom(nextShowBottom);
      }
      if (y > 24 && count > 4) {
        if (!showStickyDateRef.current) {
          showStickyDateRef.current = true;
          setShowStickyDate(true);
        }
        if (stickyDateTimerRef.current) clearTimeout(stickyDateTimerRef.current);
        stickyDateTimerRef.current = setTimeout(() => {
          showStickyDateRef.current = false;
          setShowStickyDate(false);
        }, 1200);
      }
    },
    [],
  );

  const handleContentSizeChange = useCallback(() => {
    if (nearBottom.current && !searchOpen) {
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [searchOpen]);

  const handleScrollToIndexFailed = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({
        offset: averageItemLength * index,
        animated: false,
      });
    },
    [],
  );

  const listContentContainerStyle = useMemo(
    () => [
      styles.messages,
      {
        paddingTop: bottomDockHeight + 12,
        paddingBottom: topOverlayHeight + 10,
      },
      !reversedMessages.length && { flexGrow: 1, justifyContent: "center" as const },
    ],
    [bottomDockHeight, topOverlayHeight, reversedMessages.length],
  );

  const listFooterComponent = useMemo(
    () =>
      reversedMessages.length > 0 ? (
        <View style={styles.encryptionWrap}>
          <View style={[styles.encryptionPill, { backgroundColor: colors.encryptionBg }]}>
            <Ionicons name="lock-closed" size={11} color={colors.encryptionIcon} />
            <Text style={[styles.encryptionText, { color: colors.encryptionText }]}>
              Private FindLove chat · Swipe to reply, hold to react
            </Text>
          </View>
        </View>
      ) : undefined,
    [colors.encryptionBg, colors.encryptionIcon, colors.encryptionText, reversedMessages.length],
  );

  const peerUsername = profile?.username ?? "";

  const listEmptyComponent = useMemo(
    () => (
      <View style={styles.emptyChat}>
        <Ionicons name="chatbubbles-outline" size={34} color={colors.primary} />
        <Text style={[styles.emptyChatText, { color: colors.mutedForeground }]}>
          {connected
            ? `Say hello to ${peerUsername} 👋`
            : `Introduce yourself to ${peerUsername}. Your message goes with your connection request.`}
        </Text>
      </View>
    ),
    [colors.mutedForeground, colors.primary, connected, peerUsername],
  );

  const renderMessageItem = useCallback(
    ({ item, index }: { item: LoveChatMessage; index: number }) => (
      <LoveMessageBubble
        item={item}
        previous={reversedMessages[index + 1]}
        peerUsername={peerUsername}
        loveProfileId={profile?.id}
        viewerId={user?.id}
        highlighted={item.id === highlightedId}
        replyEnabled={connected}
        onReply={handleBubbleReply}
        onInfo={handleBubbleInfo}
        onLongPress={setSelectedMessage}
        onImagePress={setImagePreview}
        onCallBack={connected ? handleBubbleCallBack : undefined}
      />
    ),
    [
      connected,
      handleBubbleCallBack,
      handleBubbleInfo,
      handleBubbleReply,
      highlightedId,
      peerUsername,
      reversedMessages,
      user?.id,
    ],
  );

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
    if (!isPrivateMember) {
      setLockedFeature({
        title: "Voice notes are Private VIP",
        description:
          "Upgrade to Private VIP to send voice notes and make Voice & Video calls inside FindLove chat.",
      });
      return;
    }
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
    if (!isPrivateMember) {
      setLockedFeature({
        title: `${type === "VIDEO" ? "Video" : "Voice"} calls are Private VIP`,
        description:
          "Upgrade to Private VIP to make Voice & Video calls, send voice notes, and unlock full FindLove privacy.",
      });
      return;
    }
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

    if (target.own && !target.id.startsWith("local-") && target.status !== "pending") {
      actions.push({
        label: "Message info",
        icon: "information-circle-outline",
        onPress: () => {
          setSelectedMessage(null);
          setInfoMessage(target);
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

  const isPeerOnline = subtitle.toLowerCase().includes("online");
  startCallRef.current = (type) => {
    void startCall(type);
  };

  return (
    <View
      ref={viewport}
      onLayout={measureViewport}
      style={[styles.root, { backgroundColor: colors.wallpaper }]}
    >
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior="padding"
        automaticOffset={Platform.OS !== "web"}
      >
        <View style={styles.chatStage}>
          <ChatBlurTarget targetRef={chatBlurTarget} style={styles.canvasFill}>
            <LoveAtmosphere variant="chat" />
            <FlatList
              ref={listRef}
              style={{ flex: 1 }}
              inverted
              data={reversedMessages}
              keyExtractor={keyExtractorMessage}
              initialNumToRender={16}
              maxToRenderPerBatch={14}
              updateCellsBatchingPeriod={16}
              windowSize={11}
              removeClippedSubviews={Platform.OS === "android"}
              contentContainerStyle={listContentContainerStyle}
              showsVerticalScrollIndicator={false}
              automaticallyAdjustContentInsets={false}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onContentSizeChange={handleContentSizeChange}
              onScroll={handleListScroll}
              scrollEventThrottle={100}
              viewabilityConfig={viewabilityConfig}
              onViewableItemsChanged={onViewableItemsChanged}
              onScrollToIndexFailed={handleScrollToIndexFailed}
              ListFooterComponent={listFooterComponent}
              ListEmptyComponent={listEmptyComponent}
              renderItem={renderMessageItem}
            />

          </ChatBlurTarget>

          {/* Floating Liquid-Glass Top Header Overlay (matching Eventis chat) */}
          <View
            pointerEvents="box-none"
            style={styles.topOverlay}
            onLayout={(event) => {
              const nextHeight = Math.round(event.nativeEvent.layout.height);
              if (nextHeight > 0 && Math.abs(nextHeight - topOverlayHeight) > 1) {
                setTopOverlayHeight(nextHeight);
              }
            }}
          >
            <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
              {/* Floating Liquid-Glass Back Circle */}
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/love/(tabs)" as any))}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                hitSlop={6}
                style={({ pressed }) => [
                  styles.composerGlassCircle,
                  {
                    borderColor: "rgba(255, 255, 255, 0.22)",
                    backgroundColor: "rgba(28, 32, 42, 0.62)",
                    opacity: pressed ? 0.78 : 1,
                    transform: [{ scale: pressed ? 0.94 : 1 }],
                  },
                ]}
              >
                <ChatBlurBackdrop
                  targetRef={chatBlurTarget}
                  intensity={68}
                  tintColor="rgba(22, 26, 36, 0.45)"
                  borderRadiusStyle={styles.composerGlassRadius}
                />
                <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
              </Pressable>

              {/* Adaptive-Width Floating Liquid-Glass Profile Pill */}
              <View style={styles.headerProfileSlot}>
                <Pressable
                  onPress={() =>
                    connected
                      ? setHeaderMenuOpen(true)
                      : router.push({ pathname: "/love/[id]", params: { id: profile.id } } as any)
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`View ${profile.username}'s options and profile`}
                  style={({ pressed }) => [
                    styles.profileGlassPill,
                    {
                      borderColor: "rgba(255, 255, 255, 0.22)",
                      backgroundColor: "rgba(28, 32, 42, 0.62)",
                      opacity: pressed ? 0.84 : 1,
                      transform: [{ scale: pressed ? 0.98 : 1 }],
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={68}
                    tintColor="rgba(22, 26, 36, 0.45)"
                    borderRadiusStyle={styles.composerGlassRadius}
                  />
                  <View style={styles.avatarWrap}>
                    <Image
                      source={{ uri: profile.imageUrl }}
                      style={styles.avatar}
                      resizeMode="cover"
                      accessibilityLabel={`Profile photo of ${profile.username}`}
                    />
                    <View
                      style={[
                        styles.headerPresenceDot,
                        {
                          backgroundColor: isPeerOnline ? "#22C55E" : "#EF4444",
                          borderColor: "#0B0C11",
                        },
                      ]}
                    />
                  </View>
                  <View style={styles.profileTextCol}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name} numberOfLines={1}>
                        {profile.username}
                      </Text>
                      {profile.verified ? (
                        <LoveVerifiedBadge type={profile.accountType} size="sm" />
                      ) : null}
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
                          style={[styles.subtitle, { color: colors.primary, fontFamily: "Inter_600SemiBold" }]}
                          numberOfLines={1}
                        >
                          {peerActivity === "recording" ? "recording audio…" : "typing…"}
                        </Text>
                      </View>
                    ) : (
                      <Text
                        style={[
                          styles.subtitle,
                          {
                            color: isPeerOnline ? "#22C55E" : "rgba(226, 232, 240, 0.65)",
                            fontFamily: isPeerOnline ? "Inter_600SemiBold" : "Inter_400Regular",
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {subtitle}
                      </Text>
                    )}
                  </View>
                </Pressable>
              </View>

              {/* Floating Liquid-Glass Call Pill */}
              {connected ? (
                <View
                  style={[
                    styles.headerCallPill,
                    {
                      borderColor: "rgba(255, 255, 255, 0.22)",
                      backgroundColor: "rgba(28, 32, 42, 0.62)",
                      opacity: calling ? 0.5 : 1,
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={68}
                    tintColor="rgba(22, 26, 36, 0.45)"
                    borderRadiusStyle={styles.composerGlassRadius}
                  />
                  <Pressable
                    onPress={() => void startCall("VIDEO")}
                    disabled={calling}
                    hitSlop={4}
                    style={({ pressed }) => [styles.headerActionBtn, pressed && { opacity: 0.65 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Video call ${profile.username}`}
                  >
                    <Ionicons name="videocam-outline" size={21} color="#FFFFFF" />
                  </Pressable>
                  <Pressable
                    onPress={() => void startCall("VOICE")}
                    disabled={calling}
                    hitSlop={4}
                    style={({ pressed }) => [styles.headerActionBtn, pressed && { opacity: 0.65 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Audio call ${profile.username}`}
                  >
                    <Ionicons name="call-outline" size={19} color="#FFFFFF" />
                  </Pressable>
                </View>
              ) : null}
            </View>

            {/* In-Conversation Search Bar */}
            {searchOpen ? (
              <View style={[styles.searchRow, { backgroundColor: "rgba(18, 20, 26, 0.90)", borderColor: "rgba(255,255,255,0.14)" }]}>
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
              <View style={styles.verificationNoteWrap}>
                <View style={styles.verificationNote}>
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={60}
                    tintColor="rgba(18, 20, 26, 0.72)"
                    borderRadiusStyle={{ borderRadius: 999 }}
                  />
                  <Ionicons
                    name={notice ? "information-circle-outline" : "shield-checkmark-outline"}
                    size={14}
                    color={notice ? colors.primary : colors.success}
                  />
                  <Text
                    style={[styles.verificationText, { color: notice ? "#FFFFFF" : "rgba(255,255,255,0.78)" }]}
                    accessibilityLiveRegion="polite"
                  >
                    {notice ?? "You can send one message before you connect"}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>

          {/* Floating Sticky Date Pill while scrolling */}
          {showStickyDate && stickyDateLabel ? (
            <View pointerEvents="none" style={[styles.floatingDateWrap, { top: topOverlayHeight + 8 }]}>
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
              style={[
                styles.latestFab,
                {
                  bottom: bottomDockHeight + 12,
                  backgroundColor: "rgba(28, 32, 42, 0.72)",
                  borderColor: "rgba(255, 255, 255, 0.20)",
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Scroll to latest messages"
            >
              <ChatBlurBackdrop
                targetRef={chatBlurTarget}
                intensity={64}
                tintColor="rgba(22, 26, 36, 0.48)"
                borderRadiusStyle={{ borderRadius: 20 }}
              />
              <Ionicons name="chevron-down" size={20} color="#FFFFFF" />
            </Pressable>
          ) : null}

          {/* Floating Liquid-Glass Bottom Dock (matching Eventis chat) */}
          <View
            pointerEvents="box-none"
            style={styles.bottomDock}
            onLayout={(event) => {
              const nextHeight = Math.round(event.nativeEvent.layout.height);
              if (nextHeight > 0 && Math.abs(nextHeight - bottomDockHeight) > 1) {
                setBottomDockHeight(nextHeight);
              }
            }}
          >
            {/* Live Typing / Recording Pill */}
            {peerActivity ? (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.liveActivityPill,
                  {
                    backgroundColor: "rgba(28, 32, 42, 0.72)",
                    borderColor: "rgba(255, 255, 255, 0.16)",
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
                  { borderColor: "rgba(255, 255, 255, 0.16)" },
                ]}
              >
                <ChatBlurBackdrop
                  targetRef={chatBlurTarget}
                  intensity={64}
                  tintColor="rgba(18, 20, 26, 0.74)"
                  borderRadiusStyle={{ borderRadius: 14 }}
                />
                <View style={[styles.composerContextIcon, { backgroundColor: `${colors.primary}24`, borderColor: `${colors.primary}44` }]}>
                  <MaterialCommunityIcons
                    name={editing ? "pencil-outline" : "reply"}
                    size={16}
                    color={colors.primary}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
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
                  style={styles.composerContextClose}
                  accessibilityRole="button"
                  accessibilityLabel={editing ? "Cancel editing" : "Cancel reply"}
                >
                  <Ionicons name="close" size={16} color="#FFFFFF" />
                </Pressable>
              </View>
            ) : null}

            {/* Pending Photo / Video Preview */}
            {connected && pendingMedia ? (
              <View style={[styles.pendingMediaBar, { borderColor: "rgba(255, 255, 255, 0.16)" }]}>
                <ChatBlurBackdrop
                  targetRef={chatBlurTarget}
                  intensity={64}
                  tintColor="rgba(18, 20, 26, 0.76)"
                  borderRadiusStyle={{ borderRadius: 14 }}
                />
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
                  { paddingBottom: bottomInset + 8 },
                ]}
              >
                {left > 0 ? (
                  <View style={styles.requestRow}>
                    <View
                      style={[
                        styles.inputPill,
                        {
                          backgroundColor: "rgba(28, 32, 42, 0.62)",
                          borderColor: composer.trim()
                            ? "rgba(255, 31, 107, 0.45)"
                            : "rgba(255, 255, 255, 0.22)",
                        },
                      ]}
                    >
                      <ChatBlurBackdrop
                        targetRef={chatBlurTarget}
                        intensity={68}
                        tintColor="rgba(22, 26, 36, 0.45)"
                        borderRadiusStyle={styles.composerGlassRadius}
                      />
                      <TextInput
                        value={composer}
                        onChangeText={setComposer}
                        placeholder={status === "received" ? `Reply to ${profile.username}` : `Write a message to ${profile.username}`}
                        placeholderTextColor="rgba(226, 232, 240, 0.56)"
                        style={[styles.pillInput, { color: "#FFFFFF" }]}
                        multiline
                        maxLength={LOVE_REQUEST_MESSAGE_MAX}
                        accessibilityLabel={`Message ${profile.username}`}
                      />
                    </View>
                    <Pressable
                      onPress={() => void sendMessage()}
                      disabled={!canSend || sending}
                      style={({ pressed }) => [
                        styles.sendButton,
                        {
                          backgroundColor: colors.primary,
                          shadowColor: colors.primary,
                          opacity: canSend && !sending ? (pressed ? 0.85 : 1) : 0.45,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={status === "none" ? "Send message and connection request" : "Send message"}
                    >
                      {sending ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="send" size={18} color="#FFFFFF" style={{ marginLeft: 2 }} />}
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.requestCard}>
                    <ChatBlurBackdrop
                      targetRef={chatBlurTarget}
                      intensity={68}
                      tintColor="rgba(18, 20, 26, 0.76)"
                      borderRadiusStyle={{ borderRadius: 16 }}
                    />
                    <Text style={[styles.requestText, { color: colors.mutedForeground }]}>
                      {status === "received"
                        ? `Accept ${profile.username}'s request to keep chatting.`
                        : `Message sent. You can keep chatting once ${profile.username} accepts.`}
                    </Text>
                  </View>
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
                    {composer.length}/{LOVE_REQUEST_MESSAGE_MAX} · one message until you&apos;re connected
                  </Text>
                ) : null}
              </View>
            ) : recording ? (
              <View
                style={[
                  styles.composer,
                  { paddingBottom: bottomInset + 8 },
                ]}
              >
                <Pressable
                  onPress={() => void finishRecording(false)}
                  style={({ pressed }) => [
                    styles.composerGlassCircle,
                    {
                      borderColor: "rgba(239, 68, 68, 0.35)",
                      backgroundColor: "rgba(239, 68, 68, 0.18)",
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel voice note"
                >
                  <Ionicons name="trash-outline" size={20} color={colors.destructive} />
                </Pressable>
                <View
                  style={[
                    styles.recordingStatus,
                    {
                      backgroundColor: "rgba(28, 32, 42, 0.72)",
                      borderColor: "rgba(255, 255, 255, 0.20)",
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={68}
                    tintColor="rgba(22, 26, 36, 0.45)"
                    borderRadiusStyle={styles.composerGlassRadius}
                  />
                  <View
                    style={[
                      styles.recordingDot,
                      { backgroundColor: colors.destructive, opacity: Math.floor(recorderState.durationMillis / 500) % 2 ? 0.35 : 1 },
                    ]}
                  />
                  <Text style={[styles.recordingTime, { color: "#FFFFFF" }]} accessibilityLiveRegion="polite">
                    {formatRecordingTime(recorderState.durationMillis)}
                  </Text>
                  <Text style={[styles.recordingHint, { color: "rgba(226, 232, 240, 0.65)" }]}>Recording…</Text>
                </View>
                <Pressable
                  onPress={() => void finishRecording(true)}
                  style={({ pressed }) => [
                    styles.sendButton,
                    { backgroundColor: colors.primary, shadowColor: colors.primary, opacity: pressed ? 0.85 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Send voice note"
                >
                  <Ionicons name="send" size={18} color="#FFFFFF" style={{ marginLeft: 2 }} />
                </Pressable>
              </View>
            ) : (
              <View
                style={[
                  styles.composer,
                  {
                    paddingBottom: attachOpen || emojiOpen || quickReplyOpen ? 8 : bottomInset + 8,
                  },
                ]}
              >
                {/* Floating Liquid-Glass "+" Circle */}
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
                  style={({ pressed }) => [
                    styles.composerGlassCircle,
                    {
                      borderColor: "rgba(255, 255, 255, 0.22)",
                      backgroundColor:
                        Platform.OS === "android"
                          ? "rgba(28, 32, 42, 0.92)"
                          : "rgba(28, 32, 42, 0.62)",
                      opacity: sending || editing ? 0.5 : pressed ? 0.78 : 1,
                      transform: [{ scale: pressed ? 0.94 : 1 }],
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={attachOpen ? "Switch to keyboard" : "Add attachment"}
                >
                  {Platform.OS !== "android" ? (
                    <ChatBlurBackdrop
                      targetRef={chatBlurTarget}
                      intensity={68}
                      tintColor="rgba(22, 26, 36, 0.45)"
                      borderRadiusStyle={styles.composerGlassRadius}
                    />
                  ) : null}
                  {attachOpen ? (
                    <MaterialCommunityIcons name="keyboard-outline" size={23} color="#FFFFFF" />
                  ) : (
                    <Ionicons name="add" size={27} color="#FFFFFF" />
                  )}
                </Pressable>

                {/* Floating Liquid-Glass Message Capsule (matching Eventis chat) */}
                <View
                  style={[
                    styles.inputPill,
                    {
                      backgroundColor: "rgba(28, 32, 42, 0.62)",
                      borderColor: composer.trim()
                        ? "rgba(255, 31, 107, 0.45)"
                        : "rgba(255, 255, 255, 0.22)",
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={68}
                    tintColor="rgba(22, 26, 36, 0.45)"
                    borderRadiusStyle={styles.composerGlassRadius}
                  />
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
                          : "Message"
                    }
                    placeholderTextColor="rgba(226, 232, 240, 0.56)"
                    style={[styles.pillInput, { color: "#FFFFFF" }]}
                    multiline
                    numberOfLines={1}
                    maxLength={2000}
                    accessibilityLabel={`Message ${profile.username}`}
                  />
                </View>

                {canSend || editing ? (
                  <Pressable
                    onPress={() => void sendMessage()}
                    disabled={sending}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.sendButton,
                      {
                        backgroundColor: colors.primary,
                        shadowColor: colors.primary,
                        opacity: sending ? 0.6 : pressed ? 0.85 : 1,
                        transform: [{ scale: pressed ? 0.94 : 1 }],
                      },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={editing ? "Save edit" : "Send message"}
                  >
                    {sending ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons
                        name={editing ? "checkmark" : "send"}
                        size={editing ? 21 : 18}
                        color="#FFFFFF"
                        style={editing ? undefined : { marginLeft: 2 }}
                      />
                    )}
                  </Pressable>
                ) : (
                  <View style={styles.composerRightActions}>
                    {/* Floating Liquid-Glass Camera Circle */}
                    <Pressable
                      onPress={() => void takePhoto()}
                      disabled={sending}
                      hitSlop={8}
                      style={({ pressed }) => [
                        styles.composerGlassCircle,
                        {
                          borderColor: "rgba(255, 255, 255, 0.22)",
                          backgroundColor:
                            Platform.OS === "android"
                              ? "rgba(28, 32, 42, 0.92)"
                              : "rgba(28, 32, 42, 0.62)",
                          opacity: sending ? 0.5 : pressed ? 0.78 : 1,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Take a photo"
                    >
                      {Platform.OS !== "android" ? (
                        <ChatBlurBackdrop
                          targetRef={chatBlurTarget}
                          intensity={68}
                          tintColor="rgba(22, 26, 36, 0.45)"
                          borderRadiusStyle={styles.composerGlassRadius}
                        />
                      ) : null}
                      <Ionicons name="camera-outline" size={22} color="#FFFFFF" />
                    </Pressable>

                    {/* Floating Solid Rose Microphone Circle */}
                    <Pressable
                      onPress={() => void startRecording()}
                      disabled={sending}
                      hitSlop={4}
                      style={({ pressed }) => [
                        styles.sendButton,
                        {
                          backgroundColor: colors.primary,
                          shadowColor: colors.primary,
                          opacity: sending ? 0.5 : pressed ? 0.85 : 1,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Record a voice note"
                    >
                      <Ionicons name="mic" size={20} color="#FFFFFF" />
                    </Pressable>
                  </View>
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
          </View>
        </View>
      </KeyboardAvoidingView>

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

      {/* Message Info Modal (Read / Delivered / Sent dates & times) */}
      <MessageInfoModal
        visible={Boolean(infoMessage)}
        info={
          infoMessage
            ? {
                text: loveMessagePreview(infoMessage).replace(/^You:\s*/, ""),
                sentAt: infoMessage.sentAt,
                deliveredAt:
                  infoMessage.deliveredAt ??
                  (infoMessage.status !== "pending" ? infoMessage.sentAt : null),
                readAt:
                  infoMessage.readAt ??
                  (infoMessage.status === "read"
                    ? threads[profile.id]?.otherReadAt ?? null
                    : null),
                editedAt: infoMessage.editedAt ?? null,
                status:
                  infoMessage.status === "pending"
                    ? "pending"
                    : infoMessage.status === "read"
                      ? "read"
                      : "delivered",
                recipientLabel: profile.username,
              }
            : null
        }
        accentColor={colors.primary}
        readTickColor={colors.outgoingReceipt}
        outgoingBubbleColor={colors.outgoing}
        outgoingTextColor={colors.outgoingText}
        onClose={() => setInfoMessage(null)}
      />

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
      <PrivateFeaturePrompt
        feature={lockedFeature}
        onClose={() => setLockedFeature(null)}
        onUpgrade={() => {
          setLockedFeature(null);
          router.push({ pathname: "/love/membership", params: { from: "upgrade", accountType: "private" } } as any);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  chatStage: { flex: 1, position: "relative", minHeight: 0, overflow: "hidden" },
  canvasFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  topOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  bottomDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
    elevation: 20,
  },
  header: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingBottom: 10,
    backgroundColor: "transparent",
  },
  headerProfileSlot: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
  },
  profileGlassPill: {
    flexShrink: 1,
    maxWidth: "100%",
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingLeft: 4,
    paddingRight: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 3,
  },
  profileTextCol: {
    flexShrink: 1,
    minWidth: 0,
  },
  avatarWrap: {
    position: "relative",
    width: 36,
    height: 36,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  headerPresenceDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 2,
  },
  headerCallPill: {
    flexDirection: "row",
    alignItems: "center",
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 5,
    gap: 2,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  headerActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { flexShrink: 1, fontSize: 15, color: "#FFFFFF", fontFamily: "Inter_700Bold" },
  demoBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  demoText: { fontSize: 9, letterSpacing: 0.6, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 11.5, fontFamily: "Inter_400Regular", marginTop: 0 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    marginHorizontal: 10,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 42, fontSize: 14, fontFamily: "Inter_400Regular" },
  searchArrow: { width: 32, height: 40, alignItems: "center", justifyContent: "center" },
  verificationNoteWrap: {
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  verificationNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    overflow: "hidden",
  },
  verificationText: { flexShrink: 1, fontSize: 12, fontFamily: "Inter_500Medium" },
  keyboardView: { flex: 1 },
  messages: { paddingHorizontal: 14, gap: 6 },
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
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    zIndex: 18,
    elevation: 4,
  },
  composerContext: {
    marginHorizontal: 10,
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    overflow: "hidden",
  },
  composerContextIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  composerContextClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  contextTitle: { fontSize: 11.5, fontFamily: "Inter_700Bold" },
  contextBody: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  pendingMediaBar: {
    marginHorizontal: 10,
    marginBottom: 6,
    padding: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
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
    backgroundColor: "transparent",
  },
  composerGlassRadius: {
    borderRadius: 22,
  },
  composerGlassCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 3,
  },
  composerRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inputPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 3,
  },
  pillInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    maxHeight: 128,
    paddingHorizontal: Platform.OS === "android" ? 10 : 12,
    paddingTop: Platform.OS === "android" ? 9 : 11,
    paddingBottom: Platform.OS === "android" ? 9 : 10,
    fontSize: 15.5,
    fontFamily: "Inter_400Regular",
    textAlignVertical: "center",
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
    overflow: "hidden",
  },
  recordingDot: { width: 9, height: 9, borderRadius: 5 },
  recordingTime: { fontSize: 14, fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] },
  recordingHint: { fontSize: 13, fontFamily: "Inter_400Regular" },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 4,
  },
  requestComposer: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  requestRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  requestCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    paddingHorizontal: 14,
    paddingVertical: 10,
    overflow: "hidden",
  },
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
