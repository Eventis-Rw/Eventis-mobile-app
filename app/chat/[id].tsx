import { MessageReactions, ReactionPicker } from "@/components/MessageReactions";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { mediaUnavailableReason } from "@/services/liveMedia";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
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
  AppState,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  Linking,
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
import {
  MessageInfoModal,
  type MessageInfoPayload,
} from "@/components/MessageInfoModal";
import { SwipeToReplyRow } from "@/components/SwipeToReplyRow";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { BlurredSheetBackdrop } from "@/components/BlurredSheet";
import { hapticLight, hapticTick, hapticWarning } from "@/utils/haptics";
import { ChatActionSheet, type ChatAction } from "@/components/ChatActionSheet";
import { ChatActivityBubble, type ActivityActor } from "@/components/ChatActivityBubble";
import {
  ChatBlurBackdrop,
  ChatBlurTarget,
  ChatWallpaper,
} from "@/components/ChatWallpaper";
import { useChatAppearance, type ChatTheme } from "@/utils/chatThemes";
import {
  encodeViewOnceContent,
  isViewOnceContent,
  markViewOnceOpened,
  readOpenedViewOnceIds,
  stripViewOnceTag,
} from "@/utils/viewOnce";
import { useViewOnceScreenProtection } from "@/utils/screenCaptureGuard";
import { localFileExists } from "@/utils/openChatDocument";
import {
  canDeleteForEveryone,
  canEditMessage,
  DELETE_FOR_EVERYONE_WINDOW_MS,
  EDIT_MESSAGE_WINDOW_MS,
  formatRemainingTimeWindow,
} from "@/utils/messageActions";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatDocumentCard } from "@/components/ChatDocumentCard";
import {
  ChatDocumentViewerModal,
  type ViewingChatDocument,
} from "@/components/ChatDocumentViewerModal";
import { ChatEmojiPicker } from "@/components/ChatEmojiPicker";
import { ChatEventCard } from "@/components/ChatEventCard";
import { ChatLiveCard } from "@/components/ChatLiveCard";
import { ChatListCard } from "@/components/ChatListCard";
import { ChatListSheetModal } from "@/components/ChatListSheetModal";
import { CreateChatListModal } from "@/components/CreateChatListModal";
import { ChatPollBubble } from "@/components/ChatPollBubble";
import { GroupToolsFab } from "@/components/GroupToolsFab";
import {
  formatChatListSummaryText,
  formatListAmount,
  isChatListMessage,
  nextToggleStatus,
  resolveChatLists,
  statusLabelForMode,
  stripChatListTags,
  type ChatListEntry,
  type ChatListEntryStatus,
  type GroupRoleHint,
  type ResolvedChatList,
} from "@/utils/chatLists";
import { ChatQuickReplyPanel } from "@/components/ChatQuickReplyPanel";
import {
  ChatPopupMenu,
  type ChatMenuAnchor,
} from "@/components/ChatPopupMenu";
import { ChatVideoBubble } from "@/components/ChatVideoBubble";
import {
  MediaPreviewModal,
  type PreviewMediaItem,
} from "@/components/MediaPreviewModal";
import { VoiceNoteBubble } from "@/components/VoiceNoteBubble";
import { WhatsAppAttachmentDrawer } from "@/components/WhatsAppAttachmentDrawer";
import { WhatsAppCameraModal } from "@/components/WhatsAppCameraModal";
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useCall } from "@/context/CallContext";
import { useStoriesOptional } from "@/context/StoriesContext";
import { useChatColors } from "@/hooks/useChatColors";
import {
  consumePendingPrivateReply,
  encodePrivateReplyContent,
  formatCallDurationLabel,
  formatGroupEventText,
  formatTargetList,
  parseRichMessageContent,
  setPendingPrivateReply,
  stripRichMessageTags,
  type RichPrivateReply,
} from "@/utils/chatRichMessages";
import {
  findRecentGroupCallInvite,
  formatGroupCallDuration,
  getEndedGroupCallRooms,
  parseGroupCallEnded,
  parseGroupCallInvite,
  type GroupCallEnded,
  type GroupCallInvite,
} from "@/utils/groupCallInvite";
import { useChatBottomInset } from "@/hooks/useChatBottomInset";
import {
  chatMessagePreview,
  DEMO_SELF_ID,
  type ChatContact,
  type ChatGroupMember,
  type ChatMessage,
} from "@/services/chatService";
import {
  extractSharedEventId,
  stripSharedEventBoilerplate,
} from "@/utils/shareEvent";
import {
  parseLiveChatMessage,
  stripLiveChatBoilerplate,
} from "@/utils/liveShareLink";
import {
  formatChatDayLabel,
  formatChatTime,
  formatShortMonthDay,
  groupSenderColor,
} from "@/utils/chatDates";

function dayLabel(value: string) {
  return formatChatDayLabel(value);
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

function formatLastActive(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return "Offline";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Offline";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "Active just now";
  const mins = Math.floor(diffSec / 60);
  if (mins === 1) return "Active 1 minute ago";
  if (mins < 60) return `Active ${mins} minutes ago`;
  const hours = Math.floor(mins / 60);
  if (hours === 1) return "Active 1 hour ago";
  if (hours < 24) return `Active ${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Active yesterday";
  if (days < 7) return `Active ${days} days ago`;
  return `Active ${formatShortMonthDay(new Date(ts))}`;
}

function nameInitials(name?: string | null): string {
  const parts = (name ?? "")
    .replace(/^@+/, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  return parts[0]?.charAt(0).toUpperCase() || "?";
}

const MessageBubble = React.memo(function MessageBubble({
  message: summary,
  previous,
  next,
  isGroupChat = false,
  resolveSender,
  onActions,
  onImage,
  loadAttachment,
  highlighted,
  onReply,
  onInfo,
  onOpenGroupQuote,
  onJumpToReply,
  replyEnabled,
  contactName,
  onCallBack,
  onJoinGroupCall,
  groupCallEndedInfo,
  groupCallIsEnded = false,
  inThisGroupCall = false,
  yourUserId,
  yourDisplayName,
  yourAvatarUrl,
  resolveVoterName,
  onVotePoll,
  onRetractPollVote,
  resolvedList,
  groupRole,
  listBusy,
  onQuickToggleListStatus,
  onInlineSaveListEntry,
  onOpenListSheet,
  onOpenDocument,
  openingDoc = false,
  viewOnceOpened = false,
  viewOnceLoading = false,
  onOpenViewOnce,
  storyAvailable = false,
  storiesLoading = false,
  onOpenStory,
  chatTheme,
  messageFontSize = 15,
  messageLineHeight = 21,
}: {
  message: ChatMessage;
  previous?: ChatMessage;
  next?: ChatMessage;
  isGroupChat?: boolean;
  resolveSender?: (userId: string) => ChatContact | undefined;
  onActions: (message: ChatMessage) => void;
  onImage: (uri: string) => void;
  loadAttachment: (id: string) => Promise<Partial<ChatMessage>>;
  highlighted: boolean;
  onReply: (message: ChatMessage) => void;
  onInfo?: (message: ChatMessage) => void;
  onOpenGroupQuote?: (groupId: string, messageId?: string) => void;
  onJumpToReply?: (messageId: string) => void;
  replyEnabled: boolean;
  contactName: string;
  onCallBack?: (type: "VOICE" | "VIDEO") => void;
  onJoinGroupCall?: (invite: GroupCallInvite) => void;
  groupCallEndedInfo?: GroupCallEnded;
  groupCallIsEnded?: boolean;
  inThisGroupCall?: boolean;
  yourUserId: string | undefined;
  yourDisplayName?: string;
  yourAvatarUrl?: string;
  resolveVoterName: (userId: string) => string;
  onVotePoll: (messageId: string, pollOptionId: string) => void;
  onRetractPollVote: (messageId: string) => void;
  resolvedList?: ResolvedChatList;
  groupRole?: GroupRoleHint;
  listBusy?: boolean;
  onQuickToggleListStatus?: (list: ResolvedChatList, entry: ChatListEntry) => void;
  onInlineSaveListEntry?: (
    list: ResolvedChatList,
    payload: {
      entryId: string;
      name: string;
      avatarUrl?: string;
      amount?: number;
      shares?: number;
      status: ChatListEntryStatus;
    },
  ) => Promise<void>;
  onOpenListSheet?: (
    list: ResolvedChatList,
    action?: {
      mode: "view" | "add" | "edit" | "pay" | "verify";
      entry?: ChatListEntry;
    },
  ) => void;
  onOpenDocument?: (message: ChatMessage) => void;
  openingDoc?: boolean;
  viewOnceOpened?: boolean;
  viewOnceLoading?: boolean;
  onOpenViewOnce?: (message: ChatMessage) => void;
  storyAvailable?: boolean;
  storiesLoading?: boolean;
  onOpenStory?: (storyId: string) => void;
  chatTheme: ChatTheme;
  messageFontSize?: number;
  messageLineHeight?: number;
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
  const sharedLive = useMemo(() => parseLiveChatMessage(message.text), [message.text]);
  const effectiveList = useMemo(() => {
    if (resolvedList) return resolvedList;
    if (message.list) return message.list;
    if (isChatListMessage(message.text)) {
      return resolveChatLists([message]).listsByMessageId[message.id];
    }
    return undefined;
  }, [message, resolvedList]);
  const isViewOncePhoto = useMemo(
    () =>
      !message.deleted &&
      isViewOnceContent(message.text) &&
      Boolean(
        message.imageUri ||
          message.attachmentMimeType?.startsWith("image/") ||
          summary.attachmentDeferred,
      ),
    [
      message.attachmentMimeType,
      message.deleted,
      message.imageUri,
      message.text,
      summary.attachmentDeferred,
    ],
  );
  const parsedRich = useMemo(
    () => parseRichMessageContent(message.text),
    [message.text],
  );
  const resolvedPrivateReply = message.privateReply ?? parsedRich.privateReply;
  const displayMessageText = useMemo(() => {
    const cleanText = parsedRich.privateReply ? parsedRich.text : message.text;
    const afterEvent = sharedEventId ? stripSharedEventBoilerplate(cleanText) : cleanText;
    const base = sharedLive ? stripLiveChatBoilerplate(afterEvent) : afterEvent;
    return stripViewOnceTag(stripChatListTags(base));
  }, [message.text, parsedRich.privateReply, parsedRich.text, sharedEventId, sharedLive]);
  const groupCallInvite = useMemo(
    () => (isGroupChat ? parseGroupCallInvite(message.text) : null),
    [isGroupChat, message.text],
  );
  const groupCallEndedEvent = useMemo(
    () => (isGroupChat ? parseGroupCallEnded(message.text) : null),
    [isGroupChat, message.text],
  );
  const showActions = useCallback(() => {
    hapticLight();
    onActions(message);
  }, [message, onActions]);
  const handleSwipeReply = useCallback(() => {
    hapticLight();
    onReply(message);
  }, [message, onReply]);
  const handleSwipeInfo = useCallback(() => {
    if (!onInfo) return;
    hapticLight();
    onInfo(message);
  }, [message, onInfo]);
  const own = message.direction === "outgoing";
  const sameDay =
    previous && dayLabel(previous.sentAt) === dayLabel(message.sentAt);
  const grouped =
    sameDay &&
    previous.direction === message.direction &&
    (!isGroupChat || previous.senderId === message.senderId) &&
    Date.parse(message.sentAt) - Date.parse(previous.sentAt) < 300000;
  const sameDayNext =
    next && dayLabel(next.sentAt) === dayLabel(message.sentAt);
  const groupedWithNext =
    sameDayNext &&
    next.direction === message.direction &&
    (!isGroupChat || next.senderId === message.senderId) &&
    Date.parse(next.sentAt) - Date.parse(message.sentAt) < 300000;
  const showTail = !groupedWithNext;
  const senderContact = !own && isGroupChat && message.senderId && resolveSender ? resolveSender(message.senderId) : undefined;
  const senderName = message.senderName || senderContact?.name || contactName;
  const senderAvatar = message.senderAvatarUrl || senderContact?.avatarUrl;
  const showSenderInfo = isGroupChat && !own && (!sameDay || !previous || previous.direction === "outgoing" || previous.senderId !== message.senderId);
  const bubbleTextColor = own ? chatTheme.outgoingText : chatTheme.incomingText;
  const bubbleMetaColor = own ? chatTheme.outgoingMeta : chatTheme.incomingMeta;
  const receiptColor = own ? chatTheme.outgoingReceipt : colors.receipt;
  const senderColor = groupSenderColor(message.senderId || senderName, colors.isDark);
  const formattedTime = formatChatTime(message.sentAt);
  const isPureSharedEvent =
    Boolean(sharedEventId) &&
    !displayMessageText &&
    !message.replyTo &&
    !message.forwarded;
  const isPureImage =
    !message.deleted &&
    !isViewOncePhoto &&
    Boolean(message.imageUri) &&
    !displayMessageText &&
    !message.replyTo &&
    !message.storyReply &&
    !message.forwarded &&
    !showSenderInfo &&
    !sharedEventId &&
    !message.poll &&
    !effectiveList;
  const hasLink = Boolean(
    displayMessageText && /(https?:\/\/\S+|www\.\S+)/i.test(displayMessageText),
  );
  const isDocumentAttachment = Boolean(
    message.fileUri ||
      (message.attachmentMimeType &&
        !message.attachmentMimeType.startsWith("image/") &&
        !message.attachmentMimeType.startsWith("audio/") &&
        !message.attachmentMimeType.startsWith("video/")),
  );
  const isPureDocument =
    !message.deleted &&
    isDocumentAttachment &&
    !displayMessageText &&
    !message.replyTo &&
    !message.storyReply &&
    !message.forwarded;
  const showMediaReplyButton =
    replyEnabled &&
    !message.deleted &&
    !isViewOncePhoto &&
    Boolean(
      message.imageUri ||
        message.videoUri ||
        isDocumentAttachment ||
        sharedEventId ||
        hasLink,
    );
  const isInlineMetaEligible =
    !message.deleted &&
    !isViewOncePhoto &&
    Boolean(displayMessageText) &&
    !message.callInfo &&
    !message.imageUri &&
    !message.audioUri &&
    !message.videoUri &&
    !message.fileUri &&
    !message.poll &&
    !sharedEventId &&
    !sharedLive &&
    !groupCallInvite &&
    !effectiveList &&
    !(summary.attachmentDeferred && !resolved) &&
    !message.attachmentError;

  const metaRow = (
    <View
      pointerEvents="none"
      style={
        isInlineMetaEligible || message.deleted
          ? styles.metaInlineFlow
          : styles.meta
      }
    >
      {!message.deleted && message.editedAt ? (
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
          style={[styles.timestamp, { color: bubbleMetaColor }]}
        >
          Edited
        </Text>
      ) : null}
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        style={[styles.timestamp, { color: bubbleMetaColor }]}
      >
        {formattedTime}
      </Text>
      {own && !message.deleted ? (
        <MaterialCommunityIcons
          accessibilityLabel={`Message status: ${message.status}`}
          name={
            message.status === "pending"
              ? "clock-outline"
              : ["delivered", "read"].includes(message.status)
                ? "check-all"
                : "check"
          }
          size={14}
          color={message.status === "read" ? receiptColor : bubbleMetaColor}
          style={styles.receiptIcon}
        />
      ) : null}
    </View>
  );

  if (!message.deleted && groupCallEndedEvent) {
    const dur = formatGroupCallDuration(groupCallEndedEvent.durationSec);
    const endedLabel =
      groupCallEndedEvent.type === "VIDEO"
        ? dur
          ? `Group video call ended · ${dur}`
          : "Group video call ended"
        : dur
          ? `Group voice call ended · ${dur}`
          : "Group voice call ended";
    return (
      <View>
        {!sameDay ? (
          <View style={styles.day}>
            <View
              style={[
                styles.dayPill,
                {
                  backgroundColor: chatTheme.datePillBg,
                  borderColor: chatTheme.datePillBorder,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                maxFontSizeMultiplier={1.25}
                style={[styles.dayText, { color: chatTheme.datePillText }]}
              >
                {dayLabel(message.sentAt)}
              </Text>
            </View>
          </View>
        ) : null}
        <View style={styles.groupEventRow} accessibilityLabel={endedLabel}>
          <View
            style={[
              styles.groupEventPill,
              {
                backgroundColor: chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.08)"
                  : "rgba(255, 255, 255, 0.08)",
                borderColor: chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.1)"
                  : "rgba(255, 255, 255, 0.1)",
              },
            ]}
          >
            <Ionicons
              name={
                groupCallEndedEvent.type === "VIDEO"
                  ? "videocam-off-outline"
                  : "call-outline"
              }
              size={13}
              color={
                chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.62)"
                  : "rgba(255, 255, 255, 0.65)"
              }
            />
            <Text
              style={[
                styles.groupEventText,
                {
                  color: chatTheme.isLight
                    ? "rgba(15, 23, 42, 0.72)"
                    : "rgba(255, 255, 255, 0.76)",
                },
              ]}
            >
              {endedLabel}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  if (!message.deleted && message.groupEvent) {
    const ev = message.groupEvent;
    const evIcon: React.ComponentProps<typeof Ionicons>["name"] =
      ev.action === "member_added"
        ? "person-add-outline"
        : ev.action === "joined_by_code"
          ? "key-outline"
          : ev.action === "joined_group"
            ? "enter-outline"
            : ev.action === "member_removed" || ev.action === "member_left"
              ? "person-remove-outline"
              : ev.action === "member_banned"
                ? "ban-outline"
                : ev.action === "role_promoted" ||
                    ev.action === "role_demoted" ||
                    ev.action === "ownership_transferred"
                  ? "shield-checkmark-outline"
                  : "information-circle-outline";
    const evText = formatGroupEventText(ev, {
      currentUserId: yourUserId,
      isOutgoing: message.direction === "outgoing",
    });
    return (
      <View>
        {!sameDay ? (
          <View style={styles.day}>
            <View
              style={[
                styles.dayPill,
                {
                  backgroundColor: chatTheme.datePillBg,
                  borderColor: chatTheme.datePillBorder,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                maxFontSizeMultiplier={1.25}
                style={[styles.dayText, { color: chatTheme.datePillText }]}
              >
                {dayLabel(message.sentAt)}
              </Text>
            </View>
          </View>
        ) : null}
        <View style={styles.groupEventRow} accessibilityLabel={evText}>
          <View
            style={[
              styles.groupEventPill,
              {
                backgroundColor: chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.08)"
                  : "rgba(255, 255, 255, 0.08)",
                borderColor: chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.1)"
                  : "rgba(255, 255, 255, 0.1)",
              },
            ]}
          >
            <Ionicons
              name={evIcon}
              size={13}
              color={
                chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.62)"
                  : "rgba(255, 255, 255, 0.65)"
              }
            />
            <Text
              style={[
                styles.groupEventText,
                {
                  color: chatTheme.isLight
                    ? "rgba(15, 23, 42, 0.72)"
                    : "rgba(255, 255, 255, 0.76)",
                },
              ]}
            >
              {evText}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View>
      {!sameDay ? (
        <View style={styles.day}>
          <View
            style={[
              styles.dayPill,
              {
                backgroundColor: chatTheme.datePillBg,
                borderColor: chatTheme.datePillBorder,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.25}
              style={[styles.dayText, { color: chatTheme.datePillText }]}
            >
              {dayLabel(message.sentAt)}
            </Text>
          </View>
        </View>
      ) : null}
      <SwipeToReplyRow
        enabled={replyEnabled && !message.deleted}
        accentColor={chatTheme.accent}
        onReply={handleSwipeReply}
        infoEnabled={own && !message.deleted && message.status !== "pending" && Boolean(onInfo)}
        onInfo={handleSwipeInfo}
      >
        <View
          style={[
            styles.messageRow,
            {
              justifyContent: own ? "flex-end" : "flex-start",
              alignItems: "center",
              marginTop: grouped ? 2 : 9,
            },
          ]}
        >
          {showMediaReplyButton && own ? (
            <Pressable
              onPress={() => onReply(message)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Reply to this message"
              style={({ pressed }) => [
                styles.mediaReplyBtn,
                styles.mediaReplyBtnLeft,
                { opacity: pressed ? 0.68 : 1 },
              ]}
            >
              <MaterialCommunityIcons
                name="reply"
                size={16}
                color={chatTheme.accent}
              />
            </Pressable>
          ) : null}
          {!own && isGroupChat ? (
            <View style={styles.bubbleAvatarWrap}>
              {showSenderInfo ? (
                senderAvatar ? (
                  <Image source={{ uri: senderAvatar }} style={styles.bubbleAvatar} resizeMode="cover" />
                ) : (
                  <View style={[styles.bubbleAvatar, { backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }]}>
                    <Text style={{ fontSize: 10, fontFamily: "Inter_700Bold", color: senderColor }}>
                      {nameInitials(senderName)}
                    </Text>
                  </View>
                )
              ) : (
                <View style={styles.bubbleAvatarSpacer} />
              )}
            </View>
          ) : null}
          <View
            style={[
              styles.bubbleColumn,
              showMediaReplyButton && styles.bubbleColumnWithAction,
              {
                alignItems: own ? "flex-end" : "flex-start",
              },
            ]}
          >
            <Pressable
              onLongPress={showActions}
              onPress={
                isViewOncePhoto
                  ? () => {
                      if (!own && viewOnceOpened) return;
                      onOpenViewOnce?.(message);
                    }
                  : isDocumentAttachment
                    ? () => onOpenDocument?.(message)
                    : message.imageUri
                      ? () => onImage(message.imageUri!)
                      : Platform.OS === "web"
                        ? showActions
                        : undefined
              }
              delayLongPress={300}
              accessibilityRole={Platform.OS === "web" ? undefined : "button"}
              accessibilityLabel={`${own ? "You" : contactName}: ${chatMessagePreview(message)}`}
              accessibilityHint="Long press for message actions"
              onAccessibilityTap={showActions}
              accessibilityActions={[
                { name: "activate", label: "Message actions" },
              ]}
              onAccessibilityAction={showActions}
              style={[
                styles.bubbleOuter,
                isPureImage && styles.bubbleOuterStandaloneMedia,
                {
                  borderColor: highlighted
                    ? chatTheme.accent
                    : isPureImage
                      ? "transparent"
                      : own
                        ? chatTheme.outgoingBorder
                        : chatTheme.incomingBorder,
                  borderWidth: highlighted
                    ? 1.5
                    : isPureImage
                      ? 0
                      : StyleSheet.hairlineWidth,
                  borderBottomRightRadius: own && showTail && !isPureImage ? 6 : 20,
                  borderBottomLeftRadius: !own && showTail && !isPureImage ? 6 : 20,
                },
              ]}
            >
              {isPureImage ? (
                <View style={styles.standaloneImageWrap}>
                  <Image
                    source={{ uri: message.imageUri! }}
                    style={styles.standaloneImage}
                    resizeMode="cover"
                  />
                  <LinearGradient
                    pointerEvents="none"
                    colors={["transparent", "rgba(0, 0, 0, 0.48)"]}
                    style={styles.standaloneImageScrim}
                  />
                  <View pointerEvents="none" style={styles.standaloneImageMeta}>
                    <Text
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.2}
                      style={styles.standaloneImageTime}
                    >
                      {formattedTime}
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
                        size={14}
                        color={
                          message.status === "read"
                            ? chatTheme.outgoingReceipt
                            : "rgba(255, 255, 255, 0.9)"
                        }
                        style={styles.receiptIcon}
                      />
                    ) : null}
                  </View>
                </View>
              ) : (
              <View style={[styles.storyOuterCol, own ? styles.storyOuterOwn : styles.storyOuterIn]}>
              {!message.deleted && message.storyReply ? (() => {
                const sr = message.storyReply;
                const isShared = !sr.reaction && /^Shared\b/i.test((message.text ?? "").trim());
                const labelText = sr.reaction
                  ? own
                    ? "You reacted to their story"
                    : "Reacted to your story"
                  : isShared
                    ? own
                      ? "You shared a story"
                      : "Shared a story"
                    : own
                      ? `You replied to ${sr.ownerName || contactName}'s story`
                      : "Replied to your story";
                const expiredByTime =
                  typeof sr.expiresAt === "number" &&
                  Number.isFinite(sr.expiresAt) &&
                  sr.expiresAt <= Date.now();
                const isStoryExpired =
                  expiredByTime || (!storiesLoading && !storyAvailable);
                const canOpenStory =
                  storyAvailable &&
                  !expiredByTime &&
                  Boolean(sr.storyId && sr.storyId !== "story" && onOpenStory);
                return (
                  <View style={[styles.igStoryBlock, own ? styles.igStoryBlockOwn : styles.igStoryBlockIn]}>
                    <Text style={styles.igStoryLabel} numberOfLines={1}>
                      {labelText}
                    </Text>
                    <View style={[styles.igStoryRow, own && styles.igStoryRowOwn]}>
                      <View style={styles.igStoryDivider} />
                      {isStoryExpired ? (
                        <View
                          style={styles.igStoryUnavailableCard}
                          accessibilityLabel="Story unavailable"
                        >
                          <Text style={styles.igStoryUnavailableText}>
                            Story unavailable
                          </Text>
                        </View>
                      ) : (
                        <Pressable
                          onPress={() => {
                            if (canOpenStory && sr.storyId) {
                              onOpenStory?.(sr.storyId);
                            }
                          }}
                          disabled={!canOpenStory}
                          accessibilityRole={canOpenStory ? "button" : undefined}
                          accessibilityLabel="View story"
                          style={({ pressed }) => [
                            styles.igStoryPreviewCard,
                            pressed && canOpenStory && { opacity: 0.86 },
                          ]}
                        >
                          {sr.mediaUrl ? (
                            <>
                              <Image
                                source={{ uri: sr.mediaUrl }}
                                style={styles.igStoryPreviewImg}
                                resizeMode="cover"
                              />
                              {sr.mediaType === "video" ? (
                                <View style={styles.igStoryPlayBadge}>
                                  <Ionicons name="play" size={14} color="#FFFFFF" />
                                </View>
                              ) : null}
                            </>
                          ) : (
                            <View style={styles.igStoryTextOnlyCard}>
                              <Text numberOfLines={4} style={styles.igStoryTextOnlyCopy}>
                                {sr.storyText || sr.ownerName || "Story"}
                              </Text>
                            </View>
                          )}
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })() : null}
              <LinearGradient
                colors={
                  highlighted
                    ? [colors.highlight, colors.highlight]
                    : own
                      ? chatTheme.outgoingGradient
                      : chatTheme.incomingGradient
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                  styles.bubble,
                  (isPureSharedEvent || isPureDocument) &&
                    styles.bubbleMediaCompact,
                ]}
              >
            {showSenderInfo ? (
              <Text style={[styles.bubbleSenderName, { color: senderColor }]}>
                {senderName}
              </Text>
            ) : null}
            {message.deleted ? (
              <View style={styles.deletedMessageRow}>
                <Ionicons
                  name="ban-outline"
                  size={15}
                  color={bubbleMetaColor}
                />
                <Text style={[styles.deletedMessageText, { color: bubbleMetaColor }]}>
                  {own ? "You deleted this message" : "This message was deleted"}
                </Text>
                {metaRow}
              </View>
            ) : isViewOncePhoto ? (
              <View style={styles.viewOnceBubbleRow}>
                <View
                  style={[
                    styles.viewOnceCircle,
                    !own && viewOnceOpened
                      ? styles.viewOnceCircleOpened
                      : {
                          borderColor: own ? "#FFFFFF" : chatTheme.accent,
                          backgroundColor: own
                            ? "rgba(255, 255, 255, 0.22)"
                            : `${chatTheme.accent}1F`,
                        },
                  ]}
                >
                  {viewOnceLoading ? (
                    <ActivityIndicator size="small" color={own ? "#FFFFFF" : chatTheme.accent} />
                  ) : (
                    <Text
                      style={[
                        styles.viewOnceCircleText,
                        {
                          color:
                            !own && viewOnceOpened
                              ? bubbleMetaColor
                              : own
                                ? "#FFFFFF"
                                : chatTheme.accent,
                        },
                      ]}
                    >
                      1
                    </Text>
                  )}
                </View>
                <Text
                  style={[
                    styles.viewOnceLabel,
                    !own && viewOnceOpened && styles.viewOnceLabelOpened,
                    {
                      color:
                        !own && viewOnceOpened
                          ? bubbleMetaColor
                          : bubbleTextColor,
                    },
                  ]}
                >
                  {!own && viewOnceOpened ? "Opened" : "Photo"}
                </Text>
                {metaRow}
              </View>
            ) : (
            <>
            {message.forwarded ? (
              <Text
                style={[styles.smallText, { color: bubbleMetaColor }]}
              >
                ↪ Forwarded
              </Text>
            ) : null}
            {message.callInfo ? (() => {
              const ci = message.callInfo;
              const isMissed = ci.status === "MISSED";
              const isEnded = ci.status === "ENDED";
              const isCancelled = ci.status === "CANCELLED";
              const isVideoCall = ci.type === "VIDEO";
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
                  ? formatCallDurationLabel(ci.durationSec) || "Answered"
                  : isCancelled
                    ? "No answer"
                    : "Declined";
              const iconBg = isMissed
                ? own
                  ? "rgba(254, 202, 202, 0.22)"
                  : "rgba(239, 68, 68, 0.14)"
                : own
                  ? "rgba(255, 255, 255, 0.2)"
                  : `${colors.primary}18`;
              const iconColor = isMissed
                ? own
                  ? "#FECACA"
                  : "#EF4444"
                : own
                  ? "#FFFFFF"
                  : colors.primary;

              return (
                <Pressable
                  disabled={!onCallBack}
                  onPress={() => onCallBack?.(ci.type)}
                  onLongPress={showActions}
                  accessibilityRole="button"
                  accessibilityLabel={`${callTitle}, ${callSubtitle}`}
                  style={({ pressed }) => [
                    styles.callCard,
                    { opacity: pressed ? 0.78 : 1 },
                  ]}
                >
                  <View style={[styles.callMessageIconWrap, { backgroundColor: iconBg }]}>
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
                        styles.callMessageTitle,
                        {
                          color: isMissed
                            ? own
                              ? "#FECACA"
                              : "#EF4444"
                            : bubbleTextColor,
                        },
                      ]}
                    >
                      {callTitle}
                    </Text>
                    <View style={styles.callSubRow}>
                      <Text
                        numberOfLines={1}
                        style={[styles.callDurationText, { color: bubbleMetaColor }]}
                      >
                        {callSubtitle}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })() : null}
            {resolvedPrivateReply ? (
              <Pressable
                disabled={!resolvedPrivateReply.groupId || !onOpenGroupQuote}
                onPress={() => {
                  if (resolvedPrivateReply.groupId && onOpenGroupQuote) {
                    onOpenGroupQuote(
                      resolvedPrivateReply.groupId,
                      resolvedPrivateReply.messageId,
                    );
                  }
                }}
                accessibilityRole={resolvedPrivateReply.groupId ? "button" : undefined}
                accessibilityLabel={`Private reply from ${resolvedPrivateReply.groupName}`}
                style={({ pressed }) => [
                  styles.quote,
                  pressed && resolvedPrivateReply.groupId ? { opacity: 0.78 } : null,
                ]}
              >
                <View style={styles.quoteAuthorRow}>
                  <Ionicons
                    name="people-outline"
                    size={12}
                    color={own ? "#FFFFFF" : colors.primary}
                    style={{ marginRight: 4 }}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.quoteAuthor,
                      { color: own ? "#FFFFFF" : colors.primary, flexShrink: 1 },
                    ]}
                  >
                    {resolvedPrivateReply.senderName} · {resolvedPrivateReply.groupName}
                  </Text>
                </View>
                <Text
                  numberOfLines={3}
                  style={[
                    styles.quoteText,
                    { color: own ? "rgba(255, 255, 255, 0.88)" : bubbleMetaColor },
                  ]}
                >
                  {stripChatListTags(resolvedPrivateReply.quotedText) || "Message"}
                </Text>
              </Pressable>
            ) : null}
            {message.replyTo ? (
              <Pressable
                disabled={!onJumpToReply}
                onPress={() => {
                  if (message.replyTo?.id) onJumpToReply?.(message.replyTo.id);
                }}
                onLongPress={showActions}
                style={({ pressed }) => [
                  styles.quote,
                  pressed && onJumpToReply ? { opacity: 0.78 } : null,
                ]}
              >
                <View style={styles.quoteAuthorRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.quoteAuthor,
                      { color: own ? "#FFFFFF" : colors.primary },
                    ]}
                  >
                    {message.replyTo.direction === "outgoing"
                      ? "You"
                      : contactName}
                  </Text>
                </View>
                <Text
                  numberOfLines={3}
                  style={[
                    styles.quoteText,
                    { color: own ? "rgba(255, 255, 255, 0.88)" : bubbleMetaColor },
                  ]}
                >
                  {stripChatListTags(message.replyTo.text) || "Attachment"}
                </Text>
              </Pressable>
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
                onPrimary={own}
              />
            ) : null}
            {summary.attachmentDeferred && !resolved && !isDocumentAttachment ? <Text style={[styles.smallText, { color: colors.mutedForeground }]}>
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
            {isDocumentAttachment ? (
              <ChatDocumentCard
                fileUri={message.fileUri}
                fileName={message.attachmentName}
                mimeType={message.attachmentMimeType}
                sizeBytes={message.attachmentSizeBytes}
                opening={openingDoc}
                onPress={() => onOpenDocument?.(message)}
                onLongPress={showActions}
              />
            ) : null}
            {groupCallInvite ? (() => {
              const isEnded = groupCallIsEnded || Boolean(groupCallEndedInfo);
              const endedDur = formatGroupCallDuration(groupCallEndedInfo?.durationSec);
              return (
                <View style={styles.groupCallCard}>
                  <View style={styles.groupCallCardTop}>
                    <View
                      style={[
                        styles.groupCallCardIcon,
                        {
                          backgroundColor: isEnded
                            ? "rgba(255, 255, 255, 0.14)"
                            : "#16A34A",
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          isEnded
                            ? groupCallInvite.type === "VIDEO"
                              ? "videocam-off-outline"
                              : "call-outline"
                            : groupCallInvite.type === "VIDEO"
                              ? "videocam"
                              : "call"
                        }
                        size={18}
                        color={isEnded ? "rgba(255, 255, 255, 0.65)" : "#FFFFFF"}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.groupCallCardTitle, { color: bubbleTextColor }]}>
                        {groupCallInvite.type === "VIDEO" ? "Group video call" : "Group voice call"}
                      </Text>
                      <Text style={[styles.smallText, { color: bubbleMetaColor }]}>
                        {isEnded
                          ? endedDur
                            ? `Call ended · ${endedDur}`
                            : "Call ended"
                          : inThisGroupCall
                            ? "You're in this call"
                            : "Tap Join to enter the live call"}
                      </Text>
                    </View>
                  </View>
                  {!isEnded && onJoinGroupCall ? (
                    <Pressable
                      onPress={() => onJoinGroupCall(groupCallInvite)}
                      disabled={inThisGroupCall}
                      accessibilityRole="button"
                      accessibilityLabel={
                        inThisGroupCall
                          ? "Already in this call"
                          : `Join ${groupCallInvite.type === "VIDEO" ? "video" : "voice"} call`
                      }
                      style={({ pressed }) => [
                        styles.groupCallJoinBtn,
                        inThisGroupCall && { backgroundColor: "rgba(22, 163, 74, 0.35)" },
                        { opacity: pressed && !inThisGroupCall ? 0.8 : 1 },
                      ]}
                    >
                      <Ionicons
                        name={groupCallInvite.type === "VIDEO" ? "videocam" : "call"}
                        size={15}
                        color="#FFFFFF"
                      />
                      <Text style={styles.groupCallJoinText}>
                        {inThisGroupCall ? "In call" : "Join call"}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })() : effectiveList ? (
              <ChatListCard
                list={effectiveList}
                currentUserId={yourUserId}
                currentUserName={yourDisplayName}
                currentUserAvatarUrl={yourAvatarUrl}
                groupRole={groupRole}
                resolveAvatar={(uid) =>
                  uid ? resolveSender?.(uid)?.avatarUrl || undefined : undefined
                }
                onPrimary={own}
                chatTheme={chatTheme}
                busy={listBusy}
                onQuickToggleStatus={(entry) =>
                  onQuickToggleListStatus?.(effectiveList, entry)
                }
                onInlineSave={async (payload) => {
                  await onInlineSaveListEntry?.(effectiveList, payload);
                }}
                onOpenSheet={(action) => onOpenListSheet?.(effectiveList, action)}
              />
            ) : displayMessageText && !message.callInfo ? (
              isInlineMetaEligible ? (
                <View style={styles.inlineTextRow}>
                  <Text
                    style={[
                      styles.messageText,
                      {
                        color: bubbleTextColor,
                        fontSize: messageFontSize,
                        lineHeight: messageLineHeight,
                      },
                    ]}
                  >
                    {displayMessageText}
                  </Text>
                  {metaRow}
                </View>
              ) : (
                <Text
                  style={[
                    styles.messageText,
                    {
                      color: bubbleTextColor,
                      fontSize: messageFontSize,
                      lineHeight: messageLineHeight,
                    },
                  ]}
                >
                  {displayMessageText}
                </Text>
              )
            ) : null}
            {sharedEventId ? (
              <ChatEventCard
                eventId={sharedEventId}
                onPrimary={own}
                onLongPress={showActions}
              />
            ) : null}
            {sharedLive ? (
              <ChatLiveCard
                live={sharedLive}
                conversationId={message.conversationId}
                onPrimary={own}
              />
            ) : null}
            {message.poll ? (
              <ChatPollBubble
                poll={message.poll}
                yourUserId={yourUserId}
                resolveName={resolveVoterName}
                onVote={(pollOptionId) => onVotePoll(message.id, pollOptionId)}
                onRetract={() => onRetractPollVote(message.id)}
                onPrimary={own}
              />
            ) : null}
            {!isInlineMetaEligible ? metaRow : null}
            </>
            )}
            </LinearGradient>
              </View>
              )}
            </Pressable>
            <MessageReactions
              reactions={message.deleted ? [] : message.reactions}
              viewerId={yourUserId}
              align={own ? "right" : "left"}
              onPress={showActions}
            />
          </View>
          {showMediaReplyButton && !own ? (
            <Pressable
              onPress={() => onReply(message)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Reply to this message"
              style={({ pressed }) => [
                styles.mediaReplyBtn,
                styles.mediaReplyBtnRight,
                { opacity: pressed ? 0.68 : 1 },
              ]}
            >
              <MaterialCommunityIcons
                name="reply"
                size={16}
                color={chatTheme.accent}
              />
            </Pressable>
          ) : null}
        </View>
      </SwipeToReplyRow>
    </View>
  );
});

export default function ConversationScreen() {
  const {
    id,
    messageId,
    openSearch,
    openAddMembers,
    openCreateList,
    privateReplyNonce,
    privateReplyGroup,
    privateReplySender,
    privateReplyText,
    privateReplyGroupId,
    privateReplyMessageId,
  } = useLocalSearchParams<{
    id: string;
    messageId?: string;
    openSearch?: string;
    openAddMembers?: string;
    openCreateList?: string;
    privateReplyNonce?: string;
    privateReplyGroup?: string;
    privateReplySender?: string;
    privateReplyText?: string;
    privateReplyGroupId?: string;
    privateReplyMessageId?: string;
  }>();
  const router = useRouter();
  const colors = useChatColors();
  const insets = useAppSafeAreaInsets();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const { viewport, measureViewport, bottomInset } =
    useChatBottomInset(keyboardVisible);
  const chat = useChat();
  const stories = useStoriesOptional();
  const refreshStories = stories?.refresh;
  const openStoryById = stories?.openStoryById;
  const { user } = useAuth();
  const activeStoryIds = useMemo(() => {
    const ids = new Set<string>();
    const nowMs = Date.now();
    for (const group of stories?.collections ?? []) {
      for (const item of group.items) {
        if (item.expiresAt > nowMs) ids.add(item.id);
      }
    }
    return ids;
  }, [stories?.collections]);
  const handleOpenStory = useCallback(
    (storyId: string) => {
      if (!storyId || storyId === "story") return;
      Keyboard.dismiss();
      hapticLight();
      openStoryById?.(storyId);
    },
    [openStoryById],
  );
  const [headerAvatarFailed, setHeaderAvatarFailed] = useState(false);
  const { appearance, theme: chatTheme, textMetrics } = useChatAppearance();
  const chatBlurTarget = useRef<ComponentRef<typeof View> | null>(null);
  const [topOverlayHeight, setTopOverlayHeight] = useState(() => insets.top + 56);
  const [bottomDockHeight, setBottomDockHeight] = useState(() => bottomInset + 56);
  const sendPressInAtRef = useRef(0);
  const yourUserId = chat.isDemoMode ? DEMO_SELF_ID : user?.id;
  const { getContact: chatGetContact, votePoll: chatVotePoll, retractPollVote: chatRetractPollVote } = chat;
  const resolveVoterName = useCallback(
    (userId: string) => chatGetContact(userId)?.name ?? "Someone",
    [chatGetContact],
  );
  const votePollOption = useCallback(
    (messageId: string, pollOptionId: string) => {
      void chatVotePoll(id, messageId, pollOptionId).catch((error) => {
        setNotice(
          error instanceof Error ? error.message : "Could not vote on this poll.",
        );
      });
    },
    [chatVotePoll, id],
  );
  const retractPollVote = useCallback(
    (messageId: string) => {
      void chatRetractPollVote(id, messageId).catch((error) => {
        setNotice(
          error instanceof Error ? error.message : "Could not update your vote.",
        );
      });
    },
    [chatRetractPollVote, id],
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
  const headerAvatarUri = conversation?.avatarUrl || contact?.avatarUrl;
  useEffect(() => {
    setHeaderAvatarFailed(false);
  }, [headerAvatarUri]);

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
        !c.id.startsWith("phone:") &&
        (chat.isDemoMode || c.isEventisUser) &&
        !currentMemberIds.has(c.id),
    );
  }, [chat.contacts, chat.isDemoMode, conversation?.memberIds]);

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

  const { searchUsers } = chat;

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
      void searchUsers(needle, 1)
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
    }, 180);
    return () => clearTimeout(timeout);
  }, [addMembersOpen, addMemberSearchQuery, searchUsers]);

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
    const targetNames = selectedNewMembers.map(
      (cid) =>
        selectedMemberContacts.current.get(cid)?.name?.trim() ||
        addMemberSearchResults.find((c) => c.id === cid)?.name?.trim() ||
        nonMemberContacts.find((c) => c.id === cid)?.name?.trim() ||
        chat.getContact(cid)?.name?.trim() ||
        "a member",
    );
    try {
      await chat.addMembersToGroup(id, selectedNewMembers, targetNames);
      resetAddMembersForm();
      void chat.refreshGroup(id).then((res) => {
        if (Array.isArray(res?.members)) setGroupMembers(res.members);
      }).catch(() => {});
      const displayTargetNames = selectedNewMembers.map((cid, idx) => {
        const picked = targetNames[idx];
        if (picked && picked !== "a member") return picked;
        return chat.getContact(cid)?.name?.trim() || picked || "a member";
      });
      setNotice(`You added ${formatTargetList(displayTargetNames)} to the group`);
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
  const groupCallButton = useRef<ComponentRef<typeof View>>(null);
  const jumpRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpAttempts = useRef(0);
  const nearBottom = useRef(true);
  const showLatestRef = useRef(false);
  const isScrollingListRef = useRef(false);
  const floatingDateRef = useRef<string | null>(null);
  const floatingDateVisibleRef = useRef(false);
  const [showLatest, setShowLatest] = useState(false);
  const [floatingDate, setFloatingDate] = useState<string | null>(null);
  const [floatingDateVisible, setFloatingDateVisible] = useState(false);
  const floatingDateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 20 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: any; index?: number | null }> }) => {
      if (!viewableItems.length) return;
      // In an inverted FlatList, the highest index visible is the topmost message on screen.
      let topItem = viewableItems[0];
      for (const token of viewableItems) {
        if ((token.index ?? -1) > (topItem.index ?? -1)) topItem = token;
      }
      const sentAt = topItem?.item?.sentAt;
      if (sentAt) {
        const nextLabel = dayLabel(sentAt);
        if (nextLabel !== floatingDateRef.current) {
          floatingDateRef.current = nextLabel;
          setFloatingDate(nextLabel);
        }
      }
    },
  ).current;
  const showFloatingDateBriefly = useCallback(() => {
    if (!floatingDateVisibleRef.current) {
      floatingDateVisibleRef.current = true;
      setFloatingDateVisible(true);
    }
    if (floatingDateTimer.current) clearTimeout(floatingDateTimer.current);
    floatingDateTimer.current = setTimeout(() => {
      floatingDateVisibleRef.current = false;
      setFloatingDateVisible(false);
    }, 1200);
  }, []);
  useEffect(() => {
    return () => {
      if (floatingDateTimer.current) clearTimeout(floatingDateTimer.current);
    };
  }, []);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [composer, setComposer] = useState("");
  const [composerSelection, setComposerSelection] = useState({
    start: 0,
    end: 0,
  });
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recordingActive, setRecordingActive] = useState(false);
  const [recordingVideoActive, setRecordingVideoActive] = useState(false);
  const [recorderState, setRecorderState] = useState(() => audioRecorder.getStatus());
  useEffect(() => {
    if (!recordingActive) return;
    const timer = setInterval(() => setRecorderState(audioRecorder.getStatus()), 100);
    return () => clearInterval(timer);
  }, [audioRecorder, recordingActive]);
  const recordingSessionActive = useRef(false);
  const [draftReady, setDraftReady] = useState(false);
  const [reply, setReply] = useState<ChatMessage | null>(null);
  const [privateReply, setPrivateReply] = useState<RichPrivateReply | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);

  useEffect(() => {
    const queued = id ? consumePendingPrivateReply(id) : null;
    const resolved =
      queued ??
      (privateReplyText && privateReplyGroup
        ? {
            groupName: privateReplyGroup,
            senderName: privateReplySender || "Member",
            quotedText: privateReplyText,
            groupId: privateReplyGroupId || undefined,
            messageId: privateReplyMessageId || undefined,
          }
        : null);
    if (!resolved) return;
    setPrivateReply(resolved);
    setReply(null);
    setEditing(null);
    const timer = setTimeout(() => input.current?.focus(), 140);
    return () => clearTimeout(timer);
  }, [
    id,
    privateReplyNonce,
    privateReplyGroup,
    privateReplyGroupId,
    privateReplyMessageId,
    privateReplySender,
    privateReplyText,
  ]);
  const [media, setMedia] = useState<ComposerMedia | null>(null);
  const [pendingMediaItems, setPendingMediaItems] = useState<PreviewMediaItem[]>([]);
  const [sendingPreviewMedia, setSendingPreviewMedia] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [openedViewOnceIds, setOpenedViewOnceIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [viewOnceViewer, setViewOnceViewer] = useState<{
    messageId: string;
    uri: string;
    senderName: string;
    caption?: string;
  } | null>(null);
  const { isObscured: viewOnceObscured, isProtected: viewOnceProtected } = useViewOnceScreenProtection(
    Boolean(viewOnceViewer),
    () => {
      setViewOnceViewer(null);
      hapticWarning();
      setNotice("Screenshots are blocked for View Once photos.");
    },
  );

  // Close the in-window View Once overlay cleanly on Android hardware Back
  useEffect(() => {
    if (!viewOnceViewer || Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setViewOnceViewer(null);
      return true;
    });
    return () => sub.remove();
  }, [viewOnceViewer]);
  const [loadingViewOnceId, setLoadingViewOnceId] = useState<string | null>(
    null,
  );
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [docViewer, setDocViewer] = useState<ViewingChatDocument | null>(null);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  const [infoMessage, setInfoMessage] = useState<ChatMessage | null>(null);
  const [reactionPickerExpanded, setReactionPickerExpanded] = useState(false);
  const [deleteStepActive, setDeleteStepActive] = useState(false);
  const [menu, setMenu] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<ChatMenuAnchor>();
  const [groupCallMenu, setGroupCallMenu] = useState(false);
  const [groupCallAnchor, setGroupCallAnchor] = useState<ChatMenuAnchor>();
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
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setPresenceNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const [focusedMessageId, setFocusedMessageId] = useState(messageId);
  const [listSheetState, setListSheetState] = useState<{
    listId: string;
    mode: "view" | "add" | "edit" | "pay" | "verify";
    entry?: ChatListEntry | null;
  } | null>(null);
  const [createListOpen, setCreateListOpen] = useState(false);
  const [groupHubOpen, setGroupHubOpen] = useState(false);
  const [groupHubTab, setGroupHubTab] = useState<"lists" | "polls">("lists");
  const [groupFabHidden, setGroupFabHidden] = useState(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem("@eventis_group_tools_fab_hidden_v1")
      .then((raw) => {
        if (active && raw === "1") setGroupFabHidden(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setGroupFabHiddenPersisted = useCallback((hidden: boolean) => {
    setGroupFabHidden(hidden);
    if (hidden) {
      void AsyncStorage.setItem("@eventis_group_tools_fab_hidden_v1", "1").catch(() => {});
      setNotice("Tools button hidden · Turn back on in Group info or +");
    } else {
      void AsyncStorage.removeItem("@eventis_group_tools_fab_hidden_v1").catch(() => {});
    }
  }, []);
  const [editingListSettings, setEditingListSettings] =
    useState<ResolvedChatList | null>(null);
  const [editingListFocus, setEditingListFocus] = useState<
    "general" | "payment"
  >("general");
  const [groupMembers, setGroupMembers] = useState<ChatGroupMember[]>([]);
  const [listBannerDismissedId, setListBannerDismissedId] = useState<string | null>(null);
  const [listBusy, setListBusy] = useState(false);

  const refreshGroupFn = chat.refreshGroup;
  const isGroupAdmin = useMemo(() => {
    if (!isGroupChat) return false;
    if (conversation?.myRole === "OWNER" || conversation?.myRole === "ADMIN") return true;
    const selfMember = groupMembers.find((m) => m.userId === yourUserId);
    return selfMember?.role === "OWNER" || selfMember?.role === "ADMIN";
  }, [conversation?.myRole, groupMembers, isGroupChat, yourUserId]);

  useEffect(() => {
    if (!id || !isGroupChat) return;
    let active = true;
    void refreshGroupFn(id)
      .then((res) => {
        if (active && Array.isArray(res?.members)) {
          setGroupMembers(res.members);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshGroupFn, id, isGroupChat, listSheetState, createListOpen, conversation?.memberCount]);

  const onlineGroupMembers = useMemo(() => {
    if (!isGroupChat) return [];
    return groupMembers.filter((m) => {
      if (m.userId === yourUserId) return false;
      if (m.status !== "ACTIVE") return false;
      const livePresence = chat.presenceByUserId[m.userId];
      if (livePresence !== undefined) return livePresence.isOnline;
      const peerContact = chat.getContact(m.userId);
      if (peerContact?.isOnline !== undefined) return peerContact.isOnline;
      return Boolean(m.isOnline);
    });
  }, [chat, groupMembers, isGroupChat, yourUserId]);

  const groupPresenceSubtitle = useMemo(() => {
    const totalCount =
      groupMembers.filter((m) => m.status === "ACTIVE").length ||
      conversation?.memberCount ||
      contact?.memberCount ||
      2;
    const onlineCount = onlineGroupMembers.length;
    if (onlineCount === 0) {
      return `${totalCount} member${totalCount === 1 ? "" : "s"}`;
    }
    return `${onlineCount} online · ${totalCount} members`;
  }, [contact?.memberCount, conversation?.memberCount, groupMembers, onlineGroupMembers]);

  const {
    listsByMessageId,
    listsById,
    latestActiveList,
    visibleMessages,
  } = useMemo(() => resolveChatLists(allMessages), [allMessages]);

  const groupLists = useMemo(
    () =>
      Object.values(listsById).sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      ),
    [listsById],
  );

  const groupPollMessages = useMemo(
    () =>
      allMessages
        .filter((m) => !m.deleted && Boolean(m.poll))
        .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)),
    [allMessages],
  );

  const openCreatePollScreen = useCallback(() => {
    if (!id) return;
    setAttachOpen(false);
    setGroupHubOpen(false);
    router.push({
      pathname: "/chat/create-poll",
      params: { conversationId: id },
    } as never);
  }, [id, router]);

  const openCreateListSheet = useCallback(() => {
    setAttachOpen(false);
    setGroupHubOpen(false);
    setCreateListOpen(true);
  }, []);

  const activeSheetList = listSheetState
    ? listsById[listSheetState.listId] ?? null
    : null;
  const yourDisplayName = user?.username?.trim() || "You";
  const yourAvatarUrl = user?.avatarUrl || undefined;
  const resolveMemberAvatar = useCallback(
    (uid?: string) => {
      if (!uid) return undefined;
      if (yourUserId && uid === yourUserId) return yourAvatarUrl;
      return chat.getContact(uid)?.avatarUrl || undefined;
    },
    [chat, yourAvatarUrl, yourUserId],
  );

  const runListAction = useCallback(
    async (task: () => Promise<void>) => {
      if (!id || listBusy) return;
      setListBusy(true);
      try {
        await task();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not update the list. Please try again.",
        );
      } finally {
        setListBusy(false);
      }
    },
    [id, listBusy],
  );

  const handleQuickToggleListStatus = useCallback(
    (targetList: ResolvedChatList, entry: ChatListEntry) => {
      const nextStatus = nextToggleStatus(entry.status, targetList.mode);
      void runListAction(() =>
        chat.updateListEntry(id, targetList, entry, {
          status: nextStatus,
          actorName: yourDisplayName,
        }),
      );
    },
    [chat, id, runListAction, yourDisplayName],
  );

  const handleInlineSaveListEntry = useCallback(
    async (
      targetList: ResolvedChatList,
      payload: {
        entryId: string;
        name: string;
        avatarUrl?: string;
        amount?: number;
        shares?: number;
        status: ChatListEntryStatus;
      },
    ) => {
      await runListAction(() =>
        chat.upsertMyListEntry(id, targetList, {
          entryId: payload.entryId,
          name: payload.name,
          avatarUrl: payload.avatarUrl || yourAvatarUrl,
          amount: payload.amount,
          shares: payload.shares,
          status: payload.status,
          userId: yourUserId,
          actorName: yourDisplayName,
        }),
      );
    },
    [chat, id, runListAction, yourAvatarUrl, yourDisplayName, yourUserId],
  );

  const handleOpenListSheet = useCallback(
    (
      targetList: ResolvedChatList,
      action?: {
        mode: "view" | "add" | "edit" | "pay" | "verify";
        entry?: ChatListEntry;
      },
    ) => {
      setListSheetState({
        listId: targetList.id,
        mode: action?.mode ?? "view",
        entry: action?.entry ?? null,
      });
    },
    [],
  );

  const messages = useMemo(() => [...visibleMessages].reverse(), [visibleMessages]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return messages.filter((message) => {
      const clean = stripChatListTags(message.text).toLowerCase();
      if (clean.includes(q)) return true;
      const listData = listsByMessageId[message.id];
      if (!listData) return false;
      return (
        listData.title.toLowerCase().includes(q) ||
        listData.entries.some((e) => e.name.toLowerCase().includes(q))
      );
    });
  }, [listsByMessageId, messages, query]);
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
    if (openSearch) {
      setSearchOpen(true);
      setQuery("");
      setMatchIndex(0);
    }
  }, [openSearch]);
  useEffect(() => {
    if (openAddMembers && isGroupChat && isGroupAdmin) {
      setSelectedNewMembers([]);
      setAddMembersError(null);
      setAddMembersOpen(true);
    }
  }, [openAddMembers, isGroupChat, isGroupAdmin]);
  useEffect(() => {
    if (openCreateList && isGroupChat) {
      setCreateListOpen(true);
    }
  }, [openCreateList, isGroupChat]);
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
  const { loadMessages, markConversationRead, setActiveConversation, setChatActivity } = chat;
  const resolveGroupActorName = useCallback(
    (actorId: string, fallback?: string) => {
      const member = groupMembers.find((m) => m.userId === actorId);
      if (member?.name) return member.name;
      const peer = chat.getContact(actorId);
      if (peer?.name) return peer.name;
      return fallback || "Someone";
    },
    [chat, groupMembers],
  );
  const activityHint = id
    ? chat.getActivityHint(id, isGroupChat, isGroupChat ? resolveGroupActorName : undefined)
    : null;
  const activityActors = useMemo<ActivityActor[]>(() => {
    if (!id) return [];
    const entries = chat.getActivityEntries(id);
    if (entries.length > 0) {
      return entries.map((entry) => {
        const member = isGroupChat
          ? groupMembers.find((m) => m.userId === entry.userId)
          : undefined;
        const peer = chat.getContact(entry.userId);
        return {
          id: entry.userId,
          name:
            member?.name ||
            peer?.name ||
            entry.userName ||
            (!isGroupChat ? contactDisplayName : undefined) ||
            "Someone",
          avatarUrl:
            member?.avatarUrl ||
            peer?.avatarUrl ||
            (!isGroupChat ? headerAvatarUri : undefined),
        };
      });
    }
    if (chat.typingConversationId === id && contact) {
      return [
        {
          id: contact.id,
          name: contactDisplayName || contact.name,
          avatarUrl: headerAvatarUri,
        },
      ];
    }
    return [];
  }, [chat, contact, contactDisplayName, groupMembers, headerAvatarUri, id, isGroupChat]);
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Emit live "typing" activity when typing in 1-on-1 or group chats, auto-stopping after idle.
  useEffect(() => {
    if (!id || recordingActive || recordingVideoActive || contact?.blocked) return;
    if (typingStopTimer.current) {
      clearTimeout(typingStopTimer.current);
      typingStopTimer.current = null;
    }
    if (composer.trim().length > 0 && !editing) {
      setChatActivity(id, "typing");
      typingStopTimer.current = setTimeout(() => {
        setChatActivity(id, null);
      }, 3200);
    } else {
      setChatActivity(id, null);
    }
    return () => {
      if (typingStopTimer.current) {
        clearTimeout(typingStopTimer.current);
        typingStopTimer.current = null;
      }
    };
  }, [composer, contact?.blocked, editing, id, recordingActive, recordingVideoActive, setChatActivity]);

  // Emit live "recording" activity with a periodic heartbeat while recording a voice note.
  useEffect(() => {
    if (!id || !recordingActive || contact?.blocked) return;
    setChatActivity(id, "recording");
    const heartbeat = setInterval(() => {
      setChatActivity(id, "recording");
    }, 2200);
    return () => {
      clearInterval(heartbeat);
      setChatActivity(id, null);
    };
  }, [contact?.blocked, id, recordingActive, setChatActivity]);

  // Emit live "recording_video" activity with a periodic heartbeat while capturing a video.
  useEffect(() => {
    if (!id || !recordingVideoActive || contact?.blocked) return;
    setChatActivity(id, "recording_video");
    const heartbeat = setInterval(() => {
      setChatActivity(id, "recording_video");
    }, 2200);
    return () => {
      clearInterval(heartbeat);
      setChatActivity(id, null);
    };
  }, [contact?.blocked, id, recordingVideoActive, setChatActivity]);

  // Always clear our typing/recording activity when leaving the conversation screen.
  useEffect(() => {
    return () => {
      if (id) setChatActivity(id, null);
    };
  }, [id, setChatActivity]);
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
  const openGroupCallMenu = () => {
    if (!groupCallButton.current) {
      setGroupCallMenu(true);
      return;
    }
    groupCallButton.current.measureInWindow((x, y, width, height) => {
      setGroupCallAnchor({ x, y, width, height });
      setGroupCallMenu(true);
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
      void refreshStories?.();
      void AsyncStorage.getItem("@eventis_group_tools_fab_hidden_v1")
        .then((raw) => {
          if (focused) setGroupFabHidden(raw === "1");
        })
        .catch(() => {});
      if (id) {
        void loadMessages(id).then(() => {
          if (focused) {
            setLoadingHistory(false);
            return markConversationRead(id);
          }
        }).catch(() => { if (focused) setError("Could not load this conversation. Try again."); })
          .finally(() => { if (focused) setLoadingHistory(false); });
      }
      return () => { focused = false; setActiveConversation(null, id); };
    }, [
      id,
      loadMessages,
      markConversationRead,
      refreshStories,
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
    hapticLight();
    const text = composer.trim();
    const outgoingPrivateReply = privateReply;
    if (id) setChatActivity(id, null);
    setBusy(true);
    setError(null);
    setComposer("");
    setReply(null);
    setPrivateReply(null);
    setEditing(null);
    setMedia(null);
    setEmojiOpen(false);
    showNewest();
    try {
      const outboundText =
        !editing && outgoingPrivateReply
          ? encodePrivateReplyContent(text, outgoingPrivateReply)
          : text;
      if (editing) await chat.editMessage(id, editing.id, text);
      else
        await chat.sendMessage(id, outboundText, {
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
            ? {
                id: reply.id,
                text: chatMessagePreview(reply),
                direction: reply.direction,
              }
            : undefined,
          privateReply: outgoingPrivateReply ?? undefined,
        });
    } catch (cause) {
      setComposer(current => current || composer);
      setMedia(current => current ?? media);
      setEditing(editing);
      setReply(reply);
      setPrivateReply(outgoingPrivateReply);
      setError(
        cause instanceof Error
          ? cause.message
          : "Message could not be saved. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const assetToPreviewItem = (
    asset: ImagePicker.ImagePickerAsset,
    demo: boolean,
    actionLabel: string,
  ): PreviewMediaItem => {
    const isVideo =
      asset.type === "video" ||
      (asset.mimeType ?? "").toLowerCase().startsWith("video/");
    if (isVideo) {
      if (!asset.uri) throw new Error("This video could not be opened.");
      return {
        kind: "video",
        uri: asset.uri,
        mimeType: asset.mimeType ?? "video/mp4",
        fileName: asset.fileName ?? `video-${Date.now()}.mp4`,
        durationMs: asset.duration ?? undefined,
        width: asset.width,
        height: asset.height,
      };
    }
    if (demo) {
      if (!asset.base64) throw new Error("This photo could not be opened.");
      if (asset.base64.length > 700000)
        throw new Error(
          `${actionLabel} a smaller photo (under 500 KB after compression).`,
        );
      return {
        kind: "image",
        uri: `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}`,
        mimeType: asset.mimeType ?? "image/jpeg",
        fileName: asset.fileName ?? `photo-${Date.now()}.jpg`,
        width: asset.width,
        height: asset.height,
      };
    }
    return {
      kind: "image",
      uri: asset.uri,
      mimeType: asset.mimeType ?? "image/jpeg",
      fileName: asset.fileName ?? `photo-${Date.now()}.jpg`,
      width: asset.width,
      height: asset.height,
    };
  };

  async function pickPhoto(appendToPreview = false) {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const demo = chat.isDemoMode;
      const remainingSlots = appendToPreview
        ? Math.max(1, 8 - pendingMediaItems.length)
        : 8;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: demo ? ["images"] : ["images", "videos"],
        allowsEditing: false,
        allowsMultipleSelection: !demo,
        selectionLimit: demo ? 1 : remainingSlots,
        videoMaxDuration: 60,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
        quality: demo ? 0.3 : 0.75,
        base64: demo,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled || !result.assets?.length) return;
      const mapped = result.assets.map((asset) =>
        assetToPreviewItem(asset, demo, "Choose"),
      );
      setPendingMediaItems((current) =>
        appendToPreview ? [...current, ...mapped].slice(0, 8) : mapped,
      );
    });
  }

  async function pickDocumentFile() {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      const mime = asset.mimeType || "application/octet-stream";
      if (mime.startsWith("image/")) {
        setPendingMediaItems([
          {
            kind: "image",
            uri: asset.uri,
            mimeType: mime,
            fileName: asset.name || `image-${Date.now()}.jpg`,
          },
        ]);
        return;
      }
      if (mime.startsWith("video/")) {
        setPendingMediaItems([
          {
            kind: "video",
            uri: asset.uri,
            mimeType: mime,
            fileName: asset.name || `video-${Date.now()}.mp4`,
          },
        ]);
        return;
      }
      await chat.sendMessage(id, "", {
        fileUri: asset.uri,
        attachmentName: asset.name || `document-${Date.now()}.pdf`,
        attachmentMimeType: mime,
        attachmentSizeBytes: asset.size,
        replyTo: reply
          ? {
              id: reply.id,
              text: chatMessagePreview(reply),
              direction: reply.direction,
            }
          : undefined,
      });
      setReply(null);
      setNotice(`Sent ${asset.name || "document"}`);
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
        quality: 0.75,
      });
      if (result.canceled || !result.assets?.length) return;
      const mapped = assetToPreviewItem(result.assets[0], false, "Choose");
      setPendingMediaItems([mapped]);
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
        allowsEditing: false,
        quality: demo ? 0.3 : 0.75,
        base64: demo,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled || !result.assets?.length) return;
      const mapped = assetToPreviewItem(result.assets[0], demo, "Take");
      setPendingMediaItems([mapped]);
    });
  }

  async function recordVideo() {
    setEmojiOpen(false);
    setAttachOpen(false);
    await run(async () => {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Allow camera access to record a video.");
      }
      setRecordingVideoActive(true);
      if (id && !contact?.blocked) {
        setChatActivity(id, "recording_video");
      }
      try {
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ["videos"],
          videoMaxDuration: 60,
          videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
          quality: 0.75,
        });
        if (result.canceled || !result.assets?.length) return;
        const mapped = assetToPreviewItem(result.assets[0], false, "Record");
        setPendingMediaItems([mapped]);
      } finally {
        setRecordingVideoActive(false);
        if (id) {
          setChatActivity(id, null);
        }
      }
    });
  }

  useEffect(() => {
    let active = true;
    void readOpenedViewOnceIds(yourUserId).then((ids) => {
      if (active) setOpenedViewOnceIds(ids);
    });
    return () => {
      active = false;
    };
  }, [yourUserId]);

  const handleOpenViewOnce = useCallback(
    async (msg: ChatMessage) => {
      if (msg.direction === "outgoing") {
        setNotice("Only the recipient can open a view once photo.");
        return;
      }
      if (openedViewOnceIds.has(msg.id) || loadingViewOnceId === msg.id) return;
      setLoadingViewOnceId(msg.id);
      try {
        let uri = msg.imageUri;
        if (!uri) {
          const loaded = await chat.loadAttachment(msg.id);
          uri = loaded.imageUri;
        }
        if (!uri) {
          setNotice("This photo could not be loaded. Please try again.");
          return;
        }
        const nextOpened = await markViewOnceOpened(yourUserId, msg.id);
        setOpenedViewOnceIds(nextOpened);
        const sender = msg.senderName || contactDisplayName || "Photo";
        const caption = stripViewOnceTag(stripChatListTags(msg.text));
        setViewOnceViewer({
          messageId: msg.id,
          uri,
          senderName: sender,
          caption: caption || undefined,
        });
      } catch {
        setNotice("Couldn't open this photo. Please try again.");
      } finally {
        setLoadingViewOnceId(null);
      }
    },
    [chat, contactDisplayName, loadingViewOnceId, openedViewOnceIds, yourUserId],
  );

  const openDocument = useCallback(
    async (msg: ChatMessage) => {
      if (openingDocId === msg.id) return;
      setOpeningDocId(msg.id);
      try {
        let uri = msg.fileUri;
        if (!uri || !localFileExists(uri)) {
          const loaded = await chat.loadAttachment(msg.id);
          uri = loaded.fileUri ?? loaded.imageUri ?? loaded.videoUri;
        }
        if (!uri) {
          setNotice("Couldn't download this document. Please try again.");
          return;
        }
        setDocViewer({
          name: msg.attachmentName || "Document",
          uri,
          mimeType: msg.attachmentMimeType,
          sizeBytes: msg.attachmentSizeBytes,
        });
      } catch (cause) {
        setNotice(
          cause instanceof Error && cause.message
            ? cause.message
            : "Couldn't open this document.",
        );
      } finally {
        setOpeningDocId(null);
      }
    },
    [chat, openingDocId],
  );

  async function sendPendingMedia(
    caption: string,
    options?: { viewOnce?: boolean },
  ) {
    if (!pendingMediaItems.length || sendingPreviewMedia || !contact || contact.blocked) {
      return;
    }
    const itemsToSend = [...pendingMediaItems];
    const replySnapshot = reply;
    setSendingPreviewMedia(true);
    setError(null);
    setComposer("");
    setReply(null);
    setMedia(null);
    setEmojiOpen(false);
    showNewest();
    try {
      for (let i = 0; i < itemsToSend.length; i += 1) {
        const item = itemsToSend[i];
        const rawCaption = i === 0 ? caption : "";
        const itemText =
          options?.viewOnce && item.kind === "image"
            ? encodeViewOnceContent(rawCaption)
            : rawCaption;
        await chat.sendMessage(id, itemText, {
          imageUri: item.kind === "image" ? item.uri : undefined,
          videoUri: item.kind === "video" ? item.uri : undefined,
          videoDurationMs:
            item.kind === "video" && item.durationMs !== undefined
              ? Math.round(item.durationMs)
              : undefined,
          attachmentName: item.fileName,
          attachmentMimeType: item.mimeType,
          attachmentWidth: item.width,
          attachmentHeight: item.height,
          replyTo:
            i === 0 && replySnapshot
              ? {
                  id: replySnapshot.id,
                  text: replySnapshot.text,
                  direction: replySnapshot.direction,
                }
              : undefined,
        });
      }
      setPendingMediaItems([]);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Media could not be sent. Please try again.",
      );
    } finally {
      setSendingPreviewMedia(false);
    }
  }

  const openCameraGallery = () => {
    if (busy || editing) return;
    Keyboard.dismiss();
    setEmojiOpen(false);
    setAttachOpen(false);
    setQuickReplyOpen(false);
    setCameraModalOpen(true);
  };

  const attachPressInAtRef = useRef(0);
  const openAttachments = () => {
    if (busy || editing) return;
    if (attachOpen) {
      setAttachOpen(false);
      setTimeout(() => input.current?.focus(), 60);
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
    const isExpoGo =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (chat.isDemoMode && !isExpoGo) {
      setNotice("Sign in with an Eventis account to call people in the app.");
      return;
    }
    if (isGroupChat) {
      void callActions
        .startGroupCall(
          conversation.id,
          type,
          contactDisplayName || contact.name,
          { avatarUrl: contact.avatarUrl, service: "EVENTIS" },
        )
        .catch((error) => {
          setNotice(
            error instanceof Error
              ? error.message
              : "The group call could not be started.",
          );
        });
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

  const joinGroupCallInvite = (invite: GroupCallInvite) => {
    if (!conversation || !contact) return;
    const isExpoGo =
      __DEV__ &&
      (Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
        Constants.appOwnership === "expo" ||
        Boolean(mediaUnavailableReason()));
    if (chat.isDemoMode && !isExpoGo) {
      setNotice("Sign in with an Eventis account to join calls.");
      return;
    }
    void callActions
      .joinGroupCall(
        invite.roomName,
        invite.type,
        contactDisplayName || contact.name,
        conversation.id,
        { avatarUrl: contact.avatarUrl, service: "EVENTIS" },
      )
      .catch((error) => {
        setNotice(
          error instanceof Error
            ? error.message
            : "Could not join the call.",
        );
      });
  };

  const endedGroupCallRooms = useMemo(
    () =>
      getEndedGroupCallRooms(
        allMessages.map((m) => ({
          text: m.text,
          deleted: m.deleted,
        })),
      ),
    [allMessages],
  );

  const latestLiveCallInvite = useMemo(() => {
    if (!allMessages.length) return null;
    const recent = findRecentGroupCallInvite(
      allMessages.map((m) => ({
        id: m.id,
        text: m.text,
        createdAt: m.sentAt,
        deleted: m.deleted,
        senderName: m.senderName,
      })),
    );
    if (!recent) return null;
    if (callActions.endedRoomNames.has(recent.roomName)) return null;
    return recent;
  }, [allMessages, callActions.endedRoomNames]);

  const activeGroupCallInvite = useMemo(() => {
    if (!latestLiveCallInvite) return null;
    if (callActions.call?.roomName === latestLiveCallInvite.roomName) return null;
    return latestLiveCallInvite;
  }, [latestLiveCallInvite, callActions.call?.roomName]);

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

  async function startVoiceRecording(allowWithDraft = false) {
    if (busy || editing || (!allowWithDraft && composer.trim()) || media || recordingActive) return;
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

  // Release the microphone immediately if the user backgrounds Eventis mid-voice-note.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" && recordingSessionActive.current) {
        recordingSessionActive.current = false;
        setRecordingActive(false);
        void Promise.resolve(audioRecorder.stop()).catch(() => {});
        void setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        }).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [audioRecorder]);

  const selectedList = selected
    ? listsByMessageId[selected.id] ?? selected.list
    : undefined;
  const selectedIsViewOnce = Boolean(selected && isViewOnceContent(selected.text));
  const selectedCopyableText = selected && !selectedIsViewOnce
    ? selectedList
      ? formatChatListSummaryText(selectedList)
      : stripViewOnceTag(stripChatListTags(selected.text))
    : "";
  const messageActions: ChatAction[] = selected
    ? selected.deleted
      ? [
          {
            label: "Delete",
            icon: "trash-outline" as const,
            destructive: true,
            keepOpen: true,
            onPress: () => {
              setReactionPickerExpanded(false);
              setDeleteStepActive(true);
            },
          },
        ]
      : [
        ...(selectedList
          ? [
              {
                label: "Open list",
                icon: "list-outline" as const,
                onPress: () => handleOpenListSheet(selectedList, { mode: "view" }),
              },
            ]
          : []),
        {
          label: "Reply",
          icon: "arrow-undo-outline",
          onPress: () => {
            setEmojiOpen(false);
            setAttachOpen(false);
            setQuickReplyOpen(false);
            setReply(selected);
            setPrivateReply(null);
            setEditing(null);
            setTimeout(() => input.current?.focus(), 60);
          },
        },
        ...(isGroupChat &&
        selected.direction === "incoming" &&
        selected.senderId &&
        !selected.deleted &&
        selected.status !== "pending"
          ? [
              {
                label: "Reply privately",
                icon: "chatbubble-ellipses-outline" as const,
                onPress: () => {
                  const targetUserId = selected.senderId!;
                  const senderDisplay =
                    selected.senderName ||
                    chat.getContact(targetUserId)?.name ||
                    "Member";
                  const quotedPreview = chatMessagePreview(selected, yourUserId);
                  const groupTitle = contactDisplayName || "Group";
                  const targetGroupId = id;
                  const targetMessageId = selected.id;
                  const startedAt = Date.now();
                  void run(async () => {
                    const dm = await chat.startConversation(targetUserId);
                    // Wait for the action-sheet modal to finish closing before pushing
                    // so iOS/Android modal dismissal never collides with Stack navigation.
                    const minDismissMs = Platform.OS === "ios" ? 220 : 80;
                    const remainingMs = Math.max(0, minDismissMs - (Date.now() - startedAt));
                    if (remainingMs > 0) {
                      await new Promise((resolve) => setTimeout(resolve, remainingMs));
                    }
                    setPendingPrivateReply(dm.id, {
                      groupName: groupTitle,
                      senderName: senderDisplay,
                      quotedText: quotedPreview,
                      groupId: targetGroupId,
                      messageId: targetMessageId,
                    });
                    router.push({
                      pathname: "/chat/[id]",
                      params: {
                        id: dm.id,
                        privateReplyNonce: String(Date.now()),
                      },
                    });
                  });
                },
              },
            ]
          : []),
        ...(selectedCopyableText
          ? [
              {
                label: selectedList ? "Copy list summary" : "Copy text",
                icon: "copy-outline" as const,
                onPress: () =>
                  void run(async () => {
                    await Clipboard.setStringAsync(selectedCopyableText);
                    hapticTick();
                    setNotice(selectedList ? "List summary copied" : "Message copied");
                  }),
              },
            ]
          : []),
        ...(!selectedIsViewOnce
          ? [
              {
                label: "Forward",
                icon: "arrow-redo-outline" as const,
                onPress: () =>
                  router.push({
                    pathname: "/chat/forward",
                    params: { conversationId: id, messageId: selected.id },
                  } as never),
              },
            ]
          : []),
        ...(selectedCopyableText
          ? [
              {
                label: selectedList ? "Share list summary" : "Share text",
                icon: "share-outline" as const,
                onPress: () =>
                  void run(() => Share.share({ message: selectedCopyableText })),
              },
            ]
          : []),
        ...(selected.direction === "outgoing" &&
        !selected.deleted &&
        selected.status !== "pending"
          ? [
              {
                label: "Message info",
                icon: "information-circle-outline" as const,
                onPress: () => {
                  const target = selected;
                  setTimeout(() => setInfoMessage(target), Platform.OS === "ios" ? 160 : 0);
                },
              },
            ]
          : []),
        ...(selected.direction === "outgoing" &&
        selected.text &&
        !selectedIsViewOnce &&
        !selectedList &&
        !isChatListMessage(selected.text) &&
        canEditMessage(selected.sentAt)
          ? [
              {
                label: (() => {
                  const left = formatRemainingTimeWindow(
                    selected.sentAt,
                    EDIT_MESSAGE_WINDOW_MS,
                  );
                  return left ? `Edit message (${left})` : "Edit message";
                })(),
                icon: "pencil-outline" as const,
                onPress: () => {
                  setEmojiOpen(false);
                  setAttachOpen(false);
                  setQuickReplyOpen(false);
                  setEditing(selected);
                  setReply(null);
                  setPrivateReply(null);
                  setComposer(stripRichMessageTags(selected.text));
                  setTimeout(() => input.current?.focus(), 60);
                },
              },
            ]
          : []),
        {
          label: "Delete",
          icon: "trash-outline" as const,
          destructive: true,
          keepOpen: true,
          onPress: () => {
            setReactionPickerExpanded(false);
            setDeleteStepActive(true);
          },
        },
        {
          label: "Report message",
          icon: "flag-outline",
          onPress: () => {
            const target = selected;
            setTimeout(() => {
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
                    target.id,
                  );
                  setNotice(
                    chat.isDemoMode
                      ? "Report saved locally — not submitted"
                      : "Report submitted to Eventis moderation",
                  );
                },
              });
            }, Platform.OS === "ios" ? 160 : 0);
          },
        },
      ]
    : [];

  const startCallRef = useRef(startCall);
  startCallRef.current = startCall;
  const stableStartCall = useCallback((type: "VOICE" | "VIDEO") => {
    startCallRef.current(type);
  }, []);

  const joinGroupCallInviteRef = useRef(joinGroupCallInvite);
  joinGroupCallInviteRef.current = joinGroupCallInvite;
  const stableJoinGroupCallInvite = useCallback((invite: GroupCallInvite) => {
    joinGroupCallInviteRef.current(invite);
  }, []);

  const resolveBubbleSender = useCallback(
    (userId: string) => chat.getContact(userId),
    [chat.getContact],
  );

  const handleBubbleReply = useCallback((message: ChatMessage) => {
    if (isScrollingListRef.current) return;
    setEmojiOpen(false);
    setAttachOpen(false);
    setQuickReplyOpen(false);
    setReply(message);
    setPrivateReply(null);
    setEditing(null);
    setTimeout(() => input.current?.focus(), 60);
  }, []);

  const handleBubbleActions = useCallback((message: ChatMessage) => {
    if (message.status !== "pending") setSelected(message);
  }, []);

  const handleBubbleInfo = useCallback((message: ChatMessage) => {
    if (isScrollingListRef.current) return;
    if (message.direction === "outgoing" && !message.deleted && message.status !== "pending") {
      setInfoMessage(message);
    }
  }, []);

  const handleBubbleOpenDocument = useCallback(
    (msg: ChatMessage) => {
      void openDocument(msg);
    },
    [openDocument],
  );

  const handleBubbleOpenViewOnce = useCallback(
    (msg: ChatMessage) => {
      void handleOpenViewOnce(msg);
    },
    [handleOpenViewOnce],
  );

  const handleOpenGroupQuote = useCallback(
    (groupId: string, quotedMessageId?: string) => {
      router.navigate({
        pathname: "/chat/[id]",
        params: {
          id: groupId,
          ...(quotedMessageId ? { messageId: quotedMessageId } : {}),
        },
      });
    },
    [router],
  );

  const keyExtractorMessage = useCallback((message: ChatMessage) => message.id, []);

  const handleListScrollBeginDrag = useCallback(() => {
    isScrollingListRef.current = true;
    showFloatingDateBriefly();
  }, [showFloatingDateBriefly]);

  const handleListScrollEnd = useCallback(() => {
    setTimeout(() => {
      isScrollingListRef.current = false;
    }, 120);
  }, []);

  const handleListScroll = useCallback(
    (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      const y = event.nativeEvent.contentOffset.y;
      const isNear = y < 120;
      nearBottom.current = isNear;
      const nextShowLatest = !isNear;
      if (nextShowLatest !== showLatestRef.current) {
        showLatestRef.current = nextShowLatest;
        setShowLatest(nextShowLatest);
      }
      if (y > 24) {
        showFloatingDateBriefly();
      }
    },
    [showFloatingDateBriefly],
  );

  const storyCheckNow = useMemo(() => Date.now(), [activeStoryIds]);

  const renderMessageItem = useCallback(
    ({ item, index }: { item: ChatMessage; index: number }) => {
      const invite = isGroupChat ? parseGroupCallInvite(item.text) : null;
      const endedInfo = invite ? endedGroupCallRooms.get(invite.roomName) : undefined;
      const inThisCall = Boolean(
        invite && callActions.call?.roomName === invite.roomName,
      );
      const isCallEnded = Boolean(
        invite &&
          !inThisCall &&
          (Boolean(endedInfo) ||
            callActions.endedRoomNames.has(invite.roomName) ||
            latestLiveCallInvite?.message.id !== item.id),
      );
      return (
      <MessageBubble
        message={item}
        contactName={contactDisplayName || "Chat"}
        isGroupChat={isGroupChat}
        resolveSender={resolveBubbleSender}
        previous={messages[index + 1]}
        next={messages[index - 1]}
        highlighted={item.id === highlightedId}
        replyEnabled={!contact?.blocked && item.status !== "pending"}
        onReply={handleBubbleReply}
        onInfo={handleBubbleInfo}
        onOpenGroupQuote={handleOpenGroupQuote}
        onJumpToReply={(targetMsgId) => {
          setFocusedMessageId(undefined);
          setTimeout(() => setFocusedMessageId(targetMsgId), 20);
        }}
        onActions={handleBubbleActions}
        onImage={setImagePreview}
        loadAttachment={chat.loadAttachment}
        onCallBack={stableStartCall}
        onJoinGroupCall={stableJoinGroupCallInvite}
        groupCallEndedInfo={endedInfo}
        groupCallIsEnded={isCallEnded}
        inThisGroupCall={inThisCall}
        yourUserId={yourUserId}
        yourDisplayName={yourDisplayName}
        yourAvatarUrl={yourAvatarUrl}
        resolveVoterName={resolveVoterName}
        onVotePoll={votePollOption}
        onRetractPollVote={retractPollVote}
        resolvedList={listsByMessageId[item.id]}
        groupRole={conversation?.myRole}
        listBusy={listBusy}
        onQuickToggleListStatus={handleQuickToggleListStatus}
        onInlineSaveListEntry={handleInlineSaveListEntry}
        onOpenListSheet={handleOpenListSheet}
        onOpenDocument={handleBubbleOpenDocument}
        openingDoc={openingDocId === item.id}
        viewOnceOpened={openedViewOnceIds.has(item.id)}
        viewOnceLoading={loadingViewOnceId === item.id}
        onOpenViewOnce={handleBubbleOpenViewOnce}
        storyAvailable={Boolean(
          item.storyReply?.storyId &&
            item.storyReply.storyId !== "story" &&
            activeStoryIds.has(item.storyReply.storyId) &&
            !(
              typeof item.storyReply.expiresAt === "number" &&
              Number.isFinite(item.storyReply.expiresAt) &&
              item.storyReply.expiresAt <= storyCheckNow
            ),
        )}
        storiesLoading={Boolean(item.storyReply && stories?.loading)}
        onOpenStory={item.storyReply ? handleOpenStory : undefined}
        chatTheme={chatTheme}
        messageFontSize={textMetrics.fontSize}
        messageLineHeight={textMetrics.lineHeight}
      />
      );
    },
    [
      activeStoryIds,
      callActions.call?.roomName,
      callActions.endedRoomNames,
      chat.loadAttachment,
      chatTheme,
      contact?.blocked,
      contactDisplayName,
      conversation?.myRole,
      endedGroupCallRooms,
      handleBubbleActions,
      handleBubbleInfo,
      handleBubbleOpenDocument,
      handleBubbleOpenViewOnce,
      handleBubbleReply,
      handleInlineSaveListEntry,
      handleOpenGroupQuote,
      handleOpenListSheet,
      handleOpenStory,
      handleQuickToggleListStatus,
      highlightedId,
      isGroupChat,
      latestLiveCallInvite?.message.id,
      listBusy,
      listsByMessageId,
      loadingViewOnceId,
      messages,
      openedViewOnceIds,
      openingDocId,
      resolveBubbleSender,
      resolveVoterName,
      retractPollVote,
      stableJoinGroupCallInvite,
      stableStartCall,
      stories?.loading,
      storyCheckNow,
      textMetrics.fontSize,
      textMetrics.lineHeight,
      votePollOption,
      yourAvatarUrl,
      yourDisplayName,
      yourUserId,
    ],
  );

  const listContentContainerStyle = useMemo(
    () => [
      styles.messages,
      {
        justifyContent: "flex-end" as const,
        paddingTop: bottomDockHeight + 8,
        paddingBottom: topOverlayHeight + 10,
      },
    ],
    [bottomDockHeight, topOverlayHeight],
  );

  const listHeaderComponent = useMemo(
    () =>
      activityHint && !contact?.blocked ? (
        <ChatActivityBubble
          kind={activityHint.kind}
          label={activityHint.label}
          actors={activityActors}
        />
      ) : undefined,
    [activityActors, activityHint, contact?.blocked],
  );

  const listFooterComponent = useMemo(
    () => (
      <View style={styles.encryptionHeaderWrap}>
        <View style={styles.encryptionCard}>
          <View style={styles.encryptionTitleRow}>
            <Ionicons name="lock-closed" size={11} color={chatTheme.accent} />
            <Text style={styles.encryptionCardTitle}>Private chat</Text>
          </View>
          <Text style={styles.encryptionCardText}>
            Messages are private between you and this chat. Eventis only reviews messages if reported.
          </Text>
        </View>
      </View>
    ),
    [chatTheme.accent],
  );

  const handleListContentSizeChange = useCallback(() => {
    if (nearBottom.current && !highlightedId) {
      list.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [highlightedId]);

  const handleListLayout = useCallback(() => {
    if (nearBottom.current && !highlightedId) {
      list.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [highlightedId]);

  const handleScrollToIndexFailed = useCallback(
    ({ index, averageItemLength }: { index: number; averageItemLength: number }) => {
      list.current?.scrollToOffset({
        offset: averageItemLength * index,
        animated: false,
      });
      // Variable-height rows are measured in batches. Give the list
      // time to mount earlier history before requesting an exact jump.
      if (jumpAttempts.current++ < 20) {
        jumpRetry.current = setTimeout(jumpToTarget, 250);
      }
    },
    [jumpToTarget],
  );

  const liveInfoMessage = useMemo(
    () =>
      infoMessage
        ? (allMessages.find((m) => m.id === infoMessage.id) ?? infoMessage)
        : null,
    [allMessages, infoMessage],
  );

  useEffect(() => {
    if (!infoMessage || !id) return;
    void loadMessages(id).catch(() => {});
  }, [id, infoMessage, loadMessages]);

  const messageInfoPayload = useMemo<MessageInfoPayload | null>(() => {
    if (!liveInfoMessage) return null;
    const receipts = liveInfoMessage.receipts ?? [];
    const readReceipts = receipts.filter((r) => r.status === "READ");
    const deliveredReceipts = receipts.filter(
      (r) => r.status === "DELIVERED" || r.status === "READ",
    );
    const resolveReceiptPerson = (
      r: NonNullable<ChatMessage["receipts"]>[number],
      timestamp: string | null | undefined,
    ) => {
      const member = r.userId
        ? groupMembers.find((m) => m.userId === r.userId)
        : undefined;
      const peerContact = r.userId ? chatGetContact(r.userId) : undefined;
      const resolvedName =
        r.name ||
        member?.name ||
        peerContact?.name ||
        (!isGroupChat ? contactDisplayName || contact?.name : undefined) ||
        "Member";
      const resolvedAvatar =
        r.avatarUrl || member?.avatarUrl || peerContact?.avatarUrl || null;
      return {
        id: r.userId || r.participantId,
        name: resolvedName,
        avatarUrl: resolvedAvatar,
        timestamp: timestamp ?? null,
      };
    };
    const readBy = [...readReceipts]
      .sort((a, b) => Date.parse(b.readAt ?? "") - Date.parse(a.readAt ?? ""))
      .map((r) => resolveReceiptPerson(r, r.readAt));
    // "Delivered to" shows everyone who received it (sorted newest first), matching WhatsApp.
    const deliveredTo = [...deliveredReceipts]
      .sort(
        (a, b) =>
          Date.parse(b.deliveredAt ?? b.readAt ?? "") -
          Date.parse(a.deliveredAt ?? a.readAt ?? ""),
      )
      .map((r) => resolveReceiptPerson(r, r.deliveredAt ?? r.readAt));

    const latestReadAt = readReceipts
      .map((r) => r.readAt)
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1);
    const latestDeliveredAt = deliveredReceipts
      .map((r) => r.deliveredAt ?? r.readAt)
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1);
    const totalRecipients = Math.max(
      receipts.length,
      isGroupChat ? Math.max(1, (conversation?.memberIds?.length ?? 2) - 1) : 1,
    );
    return {
      text: liveInfoMessage.deleted
        ? "This message was deleted"
        : chatMessagePreview(liveInfoMessage),
      sentAt: liveInfoMessage.sentAt,
      deliveredAt: liveInfoMessage.deliveredAt ?? latestDeliveredAt ?? null,
      readAt: liveInfoMessage.readAt ?? latestReadAt ?? null,
      editedAt: liveInfoMessage.editedAt ?? null,
      status: liveInfoMessage.status,
      recipientLabel: contactDisplayName || contact?.name || "Chat",
      recipientAvatarUrl: headerAvatarUri || null,
      isGroup: isGroupChat,
      groupReceipts: isGroupChat
        ? {
            readCount: readReceipts.length,
            deliveredCount: deliveredReceipts.length,
            totalRecipients,
            latestReadAt: latestReadAt ?? null,
            latestDeliveredAt: latestDeliveredAt ?? null,
            readBy,
            deliveredTo,
          }
        : undefined,
    };
  }, [
    chatGetContact,
    contact?.name,
    contactDisplayName,
    conversation?.memberIds?.length,
    groupMembers,
    headerAvatarUri,
    isGroupChat,
    liveInfoMessage,
  ]);

  if (chat.isLoading && (!contact || !conversation))
    return (
      <View style={[styles.root, { backgroundColor: chatTheme.wallpaperBase }]}>
        <View style={[styles.workspace, { backgroundColor: chatTheme.wallpaperBase }]}>
          <ChatWallpaper theme={chatTheme} showPattern={appearance.showWallpaperPattern} customWallpaperUri={appearance.customWallpaperUri} wallpaperDim={appearance.wallpaperDim} wallpaperOpacity={appearance.wallpaperOpacity} />
          <View
            style={[
              styles.header,
              { paddingTop: insets.top + 8 },
            ]}
          >
            <ChatBlurBackdrop
              intensity={42}
              tintColor="rgba(10, 11, 16, 0.18)"
            />
            <Pressable
              onPress={back}
              accessibilityRole="button"
              accessibilityLabel="Back to conversations"
              style={({ pressed }) => [
                styles.headerBackBtn,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            </Pressable>
            <Text style={[styles.title, { color: colors.foreground }]}>Conversation</Text>
          </View>
          <ActivityIndicator accessibilityLabel="Loading conversation" color={chatTheme.accent} style={{ marginTop: 20 }} />
        </View>
      </View>
    );
  if (!contact || !conversation)
    return (
      <View style={[styles.center, { backgroundColor: chatTheme.wallpaperBase }]}>
        <ChatWallpaper theme={chatTheme} showPattern={appearance.showWallpaperPattern} customWallpaperUri={appearance.customWallpaperUri} wallpaperDim={appearance.wallpaperDim} wallpaperOpacity={appearance.wallpaperOpacity} />
        <Ionicons name="chatbubble-outline" size={38} color={chatTheme.accent} />
        <Text style={[styles.title, { color: colors.foreground }]}>
          Conversation unavailable
        </Text>
        <Pressable onPress={back} accessibilityRole="button">
          <Text style={{ color: chatTheme.accent }}>Back to chats</Text>
        </Pressable>
      </View>
    );

  return (
    <View
      ref={viewport}
      onLayout={measureViewport}
      style={[styles.root, { backgroundColor: chatTheme.wallpaperBase }]}
    >
      <View style={[styles.workspace, { backgroundColor: chatTheme.wallpaperBase }]}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
          automaticOffset={Platform.OS !== "web"}
        >
          <View style={styles.chatStage}>
            <ChatBlurTarget targetRef={chatBlurTarget} style={styles.canvasFill}>
              <ChatWallpaper theme={chatTheme} showPattern={appearance.showWallpaperPattern} customWallpaperUri={appearance.customWallpaperUri} wallpaperDim={appearance.wallpaperDim} wallpaperOpacity={appearance.wallpaperOpacity} />
              <FlatList
                ref={list}
                style={{ flex: 1 }}
                inverted
                initialNumToRender={18}
                maxToRenderPerBatch={16}
                updateCellsBatchingPeriod={16}
                windowSize={13}
                removeClippedSubviews={Platform.OS === "android"}
                data={messages}
                keyExtractor={keyExtractorMessage}
                renderItem={renderMessageItem}
                ListHeaderComponent={listHeaderComponent}
                ListFooterComponent={listFooterComponent}
                contentContainerStyle={listContentContainerStyle}
                automaticallyAdjustContentInsets={false}
                contentInsetAdjustmentBehavior="never"
                keyboardShouldPersistTaps="always"
                keyboardDismissMode="interactive"
                viewabilityConfig={viewabilityConfig}
                onViewableItemsChanged={onViewableItemsChanged}
                onScrollBeginDrag={handleListScrollBeginDrag}
                onScrollEndDrag={handleListScrollEnd}
                onMomentumScrollBegin={handleListScrollBeginDrag}
                onMomentumScrollEnd={handleListScrollEnd}
                onScroll={handleListScroll}
                scrollEventThrottle={100}
                onContentSizeChange={handleListContentSizeChange}
                onLayout={handleListLayout}
                onScrollToIndexFailed={handleScrollToIndexFailed}
                ListEmptyComponent={loadingHistory && !error ? <ActivityIndicator accessibilityLabel="Loading messages" color={chatTheme.accent} /> :
                  <View style={styles.center}>
                    <Ionicons
                      name={isGroupChat ? "people-outline" : "chatbubbles-outline"}
                      size={36}
                      color={chatTheme.accent}
                    />
                    <Text style={[styles.title, { color: colors.foreground }]}>
                      {query
                        ? "No matching messages"
                        : isGroupChat
                          ? contactDisplayName
                          : `Say hello to ${contact.name.split(" ")[0]}`}
                    </Text>
                    <Text
                      style={[
                        styles.smallText,
                        { color: colors.mutedForeground, textAlign: "center", paddingHorizontal: 28 },
                      ]}
                    >
                      {query
                        ? "Try a different word or phrase."
                        : isGroupChat
                          ? "Chat with the group, run a poll, or track contributions and attendance with a list."
                          : "Start a conversation about your next shared experience."}
                    </Text>
                    {!query && isGroupChat ? (
                      <View style={styles.emptyGroupActions}>
                        <Pressable
                          onPress={openCreatePollScreen}
                          accessibilityRole="button"
                          style={({ pressed }) => [
                            styles.emptyGroupActionBtn,
                            {
                              backgroundColor: "rgba(34, 197, 94, 0.14)",
                              borderColor: "rgba(34, 197, 94, 0.34)",
                              opacity: pressed ? 0.78 : 1,
                            },
                          ]}
                        >
                          <Ionicons name="bar-chart-outline" size={16} color="#22C55E" />
                          <Text style={[styles.emptyGroupActionText, { color: colors.foreground }]}>
                            New poll
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={openCreateListSheet}
                          accessibilityRole="button"
                          style={({ pressed }) => [
                            styles.emptyGroupActionBtn,
                            {
                              backgroundColor: "rgba(10, 132, 255, 0.14)",
                              borderColor: "rgba(10, 132, 255, 0.36)",
                              opacity: pressed ? 0.78 : 1,
                            },
                          ]}
                        >
                          <Ionicons name="checkbox-outline" size={16} color={chatTheme.accent} />
                          <Text style={[styles.emptyGroupActionText, { color: colors.foreground }]}>
                            New list
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                }
              />
            </ChatBlurTarget>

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
              <View
                style={[
                  styles.header,
                  { paddingTop: insets.top + 8 },
                ]}
              >
                {/* Floating Liquid-Glass Back Circle */}
                <Pressable
                  onPress={back}
                  accessibilityRole="button"
                  accessibilityLabel="Back to conversations"
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.composerGlassCircle,
                    {
                      borderColor: chatTheme.isLight
                        ? "rgba(255, 255, 255, 0.92)"
                        : "rgba(255, 255, 255, 0.22)",
                      backgroundColor: chatTheme.isLight
                        ? "rgba(255, 255, 255, 0.72)"
                        : "rgba(28, 32, 42, 0.62)",
                      opacity: pressed ? 0.78 : 1,
                      transform: [{ scale: pressed ? 0.94 : 1 }],
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={68}
                    tintColor={
                      chatTheme.isLight
                        ? "rgba(255, 255, 255, 0.55)"
                        : "rgba(22, 26, 36, 0.45)"
                    }
                    isLight={chatTheme.isLight}
                    borderRadiusStyle={styles.composerGlassRadius}
                  />
                  <Ionicons name="chevron-back" size={22} color={chatTheme.headerFg} />
                </Pressable>

                {/* Adaptive-Width Floating Liquid-Glass Profile Pill (short for short names, expands for long names) */}
                <View style={styles.headerProfileSlot}>
                  <Pressable
                    onPress={() =>
                      isGroupChat
                        ? router.push({
                            pathname: "/chat/group-info",
                            params: { id },
                          })
                        : router.push({
                            pathname: "/chat/contact/[id]",
                            params: { id: contact.id, conversationId: id },
                          })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={
                      isGroupChat
                        ? `View ${contactDisplayName} group info`
                        : `View ${contact.name}'s contact details`
                    }
                    style={({ pressed }) => [
                      styles.profileGlassPill,
                      {
                        borderColor: chatTheme.isLight
                          ? "rgba(255, 255, 255, 0.92)"
                          : "rgba(255, 255, 255, 0.22)",
                        backgroundColor: chatTheme.isLight
                          ? "rgba(255, 255, 255, 0.72)"
                          : "rgba(28, 32, 42, 0.62)",
                        opacity: pressed ? 0.84 : 1,
                        transform: [{ scale: pressed ? 0.98 : 1 }],
                      },
                    ]}
                  >
                    <ChatBlurBackdrop
                      targetRef={chatBlurTarget}
                      intensity={68}
                      tintColor={
                        chatTheme.isLight
                          ? "rgba(255, 255, 255, 0.55)"
                          : "rgba(22, 26, 36, 0.45)"
                      }
                      isLight={chatTheme.isLight}
                      borderRadiusStyle={styles.composerGlassRadius}
                    />
                    <View style={styles.avatarWrap}>
                      {headerAvatarUri && !headerAvatarFailed ? (
                        <View style={styles.avatar}>
                          <Image
                            source={{ uri: headerAvatarUri }}
                            style={styles.avatarImg}
                            resizeMode="cover"
                            onError={() => setHeaderAvatarFailed(true)}
                          />
                        </View>
                      ) : (
                        <View
                          style={[
                            styles.avatar,
                            styles.avatarFallback,
                            {
                              backgroundColor: isGroupChat
                                ? "rgba(10, 132, 255, 0.16)"
                                : chatTheme.isLight
                                  ? "rgba(15, 23, 42, 0.08)"
                                  : "rgba(255, 255, 255, 0.10)",
                              borderColor: isGroupChat
                                ? "rgba(10, 132, 255, 0.36)"
                                : chatTheme.isLight
                                  ? "rgba(15, 23, 42, 0.12)"
                                  : "rgba(255, 255, 255, 0.16)",
                            },
                          ]}
                        >
                          {isGroupChat ? (
                            <Ionicons
                              name="people"
                              size={17}
                              color={chatTheme.accent}
                            />
                          ) : (
                            <Text
                              style={[
                                styles.avatarInitialsText,
                                { color: chatTheme.headerFg },
                              ]}
                            >
                              {nameInitials(contactDisplayName)}
                            </Text>
                          )}
                        </View>
                      )}
                      {!isGroupChat && !contact.blocked ? (
                        <View
                          style={[
                            styles.headerPresenceDot,
                            {
                              backgroundColor: contact.isOnline ? "#22C55E" : "#EF4444",
                              borderColor: chatTheme.isLight ? "#FFFFFF" : "#0B0C11",
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                    <View style={styles.profileTextCol}>
                      <Text
                        style={[styles.title, { color: chatTheme.headerFg }]}
                        numberOfLines={1}
                      >
                        {contactDisplayName}
                      </Text>
                      {activityHint && !contact.blocked ? (
                        <View style={styles.headerActivityRow}>
                          <Ionicons
                            name={
                              activityHint.kind === "recording_video"
                                ? "videocam"
                                : activityHint.kind === "recording"
                                  ? "mic"
                                  : "ellipsis-horizontal"
                            }
                            size={12}
                            color={chatTheme.accent}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.headerSubtitle,
                              { color: chatTheme.accent, fontFamily: "Inter_600SemiBold" },
                            ]}
                          >
                            {activityHint.label}
                          </Text>
                        </View>
                      ) : isGroupChat && onlineGroupMembers.length > 0 ? (
                        <View style={styles.headerActivityRow}>
                          <View style={styles.headerOnlineMiniDot} />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.headerSubtitle,
                              { color: "#22C55E", fontFamily: "Inter_600SemiBold" },
                            ]}
                          >
                            {groupPresenceSubtitle}
                          </Text>
                        </View>
                      ) : (
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.headerSubtitle,
                            {
                              color:
                                !isGroupChat && !contact.blocked && contact.isOnline
                                  ? "#22C55E"
                                  : chatTheme.isLight
                                    ? "rgba(15, 23, 42, 0.62)"
                                    : "rgba(226, 232, 240, 0.65)",
                              fontFamily:
                                !isGroupChat && !contact.blocked && contact.isOnline
                                  ? "Inter_600SemiBold"
                                  : "Inter_400Regular",
                            },
                          ]}
                        >
                          {isGroupChat
                            ? groupPresenceSubtitle
                            : contact.blocked
                              ? chat.isDemoMode
                                ? "Blocked on this device"
                                : "Blocked"
                              : chat.isDemoMode
                                ? contact.isOnline
                                  ? "Online · demo"
                                  : formatLastActive(
                                      contact.lastSeenAt ?? conversation.lastMessageAt,
                                      presenceNow,
                                    )
                                : contact.isOnline
                                  ? "Online"
                                  : formatLastActive(
                                      contact.lastSeenAt ??
                                        messages.find((m) => m.direction === "incoming")?.sentAt ??
                                        null,
                                      presenceNow,
                                    )}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                </View>

                {/* Floating Liquid-Glass Call Pill */}
                <View
                  style={[
                    styles.headerCallPill,
                    {
                      borderColor: chatTheme.isLight
                        ? "rgba(255, 255, 255, 0.92)"
                        : "rgba(255, 255, 255, 0.22)",
                      backgroundColor: chatTheme.isLight
                        ? "rgba(255, 255, 255, 0.72)"
                        : "rgba(28, 32, 42, 0.62)",
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={68}
                    tintColor={
                      chatTheme.isLight
                        ? "rgba(255, 255, 255, 0.55)"
                        : "rgba(22, 26, 36, 0.45)"
                    }
                    isLight={chatTheme.isLight}
                    borderRadiusStyle={styles.composerGlassRadius}
                  />
                  <Pressable
                    onPress={() => startCall("VIDEO")}
                    accessibilityRole="button"
                    accessibilityLabel={`Video call ${contactDisplayName}`}
                    hitSlop={4}
                    style={({ pressed }) => [
                      styles.headerActionBtn,
                      pressed && { opacity: 0.65 },
                    ]}
                  >
                    <Ionicons
                      name="videocam-outline"
                      size={21}
                      color={chatTheme.headerFg}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => startCall("VOICE")}
                    accessibilityRole="button"
                    accessibilityLabel={`Audio call ${contactDisplayName}`}
                    hitSlop={4}
                    style={({ pressed }) => [
                      styles.headerActionBtn,
                      pressed && { opacity: 0.65 },
                    ]}
                  >
                    <Ionicons
                      name="call-outline"
                      size={19}
                      color={chatTheme.headerFg}
                    />
                  </Pressable>
                  <Pressable
                    ref={menuButton}
                    onPress={openMenu}
                    accessibilityRole="button"
                    accessibilityLabel="Chat options"
                    hitSlop={4}
                    style={({ pressed }) => [
                      styles.headerActionBtn,
                      pressed && { opacity: 0.65 },
                    ]}
                  >
                    <Ionicons
                      name="ellipsis-vertical"
                      size={18}
                      color={chatTheme.headerFg}
                    />
                  </Pressable>
                </View>
              </View>
              {searchOpen ? (
                <View style={[styles.searchRow, { backgroundColor: "rgba(18, 20, 26, 0.88)", borderColor: chatTheme.barBorder }]}>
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
                  style={[styles.notice, { backgroundColor: "rgba(18, 20, 26, 0.88)" }]}
                >
                  <Text
                    accessibilityLiveRegion="polite"
                    style={{ color: colors.destructive }}
                  >
                    {error} Tap to reload.
                  </Text>
                </Pressable>
              ) : null}
              {activeGroupCallInvite ? (
                <View style={styles.ongoingCallBanner}>
                  <View style={styles.ongoingCallLeft}>
                    <View style={styles.ongoingCallDot} />
                    <Ionicons
                      name={activeGroupCallInvite.type === "VIDEO" ? "videocam" : "call"}
                      size={16}
                      color="#FFFFFF"
                    />
                    <Text numberOfLines={1} style={styles.ongoingCallText}>
                      {activeGroupCallInvite.type === "VIDEO"
                        ? "Ongoing group video call"
                        : "Ongoing group voice call"}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => joinGroupCallInvite(activeGroupCallInvite)}
                    accessibilityRole="button"
                    accessibilityLabel="Join ongoing call"
                    style={({ pressed }) => [
                      styles.ongoingCallJoinPill,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Text style={styles.ongoingCallJoinText}>Join</Text>
                  </Pressable>
                </View>
              ) : null}
              {latestActiveList && listBannerDismissedId !== latestActiveList.id ? (() => {
                const mode = latestActiveList.mode;
                const accentBarColor =
                  mode === "ikibina"
                    ? "#3B82F6"
                    : mode === "attendance"
                      ? "#22C55E"
                      : chatTheme.accent;
                const dash = latestActiveList.ikibinaDashboard;
                const modeMeta =
                  mode === "ikibina"
                    ? dash?.currentPeriodLabel
                      ? `Ikibina · ${dash.currentPeriodLabel}`
                      : "Ikibina"
                    : mode === "attendance"
                      ? "Attendance"
                      : "Contribution";
                const subtitle =
                  mode === "ikibina" && dash
                    ? `${formatListAmount(dash.totalConfirmedCollected, latestActiveList.currency) || `0 ${latestActiveList.currency}`} · ${dash.paidMembersCount}/${dash.totalMembersCount} paid`
                    : mode === "contribution"
                      ? `${formatListAmount(latestActiveList.totalCollected, latestActiveList.currency) || `0 ${latestActiveList.currency}`}${latestActiveList.targetAmount ? ` / ${formatListAmount(latestActiveList.targetAmount, latestActiveList.currency)}` : ""} · ${latestActiveList.paidCount} paid`
                      : `${latestActiveList.paidCount} ${statusLabelForMode(mode, "paid").toLowerCase()} · ${latestActiveList.pendingCount} ${statusLabelForMode(mode, "pending").toLowerCase()}`;
                const progressPct = Math.min(
                  100,
                  Math.max(
                    0,
                    mode === "ikibina" && dash && dash.totalExpected > 0
                      ? Math.round((dash.totalConfirmedCollected / dash.totalExpected) * 100)
                      : latestActiveList.progressPercent || 0,
                  ),
                );
                const extraListsCount = Math.max(0, groupLists.length - 1);
                const bannerFg = chatTheme.isLight ? "#0F172A" : "#FFFFFF";
                const bannerMuted = chatTheme.isLight
                  ? "rgba(15, 23, 42, 0.56)"
                  : "rgba(255, 255, 255, 0.56)";
                return (
                  <View
                    style={[
                      styles.activeListBanner,
                      {
                        backgroundColor: chatTheme.isLight
                          ? Platform.OS === "android"
                            ? "rgba(255, 255, 255, 0.94)"
                            : "rgba(255, 255, 255, 0.78)"
                          : Platform.OS === "android"
                            ? "rgba(24, 27, 36, 0.94)"
                            : "rgba(24, 27, 36, 0.72)",
                        borderColor: chatTheme.isLight
                          ? "rgba(15, 23, 42, 0.10)"
                          : "rgba(255, 255, 255, 0.14)",
                      },
                    ]}
                  >
                    {Platform.OS !== "android" ? (
                      <ChatBlurBackdrop
                        targetRef={chatBlurTarget}
                        intensity={64}
                        tintColor={
                          chatTheme.isLight
                            ? "rgba(255, 255, 255, 0.55)"
                            : "rgba(20, 23, 32, 0.48)"
                        }
                        isLight={chatTheme.isLight}
                        borderRadiusStyle={{ borderRadius: 16 }}
                      />
                    ) : null}
                    <View style={styles.activeListBannerInner}>
                      <Pressable
                        onPress={() => handleOpenListSheet(latestActiveList, { mode: "view" })}
                        style={({ pressed }) => [
                          styles.activeListBannerMain,
                          pressed && { opacity: 0.76 },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Open pinned list ${latestActiveList.title}`}
                      >
                        <View
                          style={[
                            styles.activeListAccentBar,
                            { backgroundColor: accentBarColor },
                          ]}
                        />
                        <View style={styles.activeListBannerCopy}>
                          <View style={styles.activeListTitleRow}>
                            <Text
                              numberOfLines={1}
                              style={[styles.activeListBannerTitle, { color: bannerFg }]}
                            >
                              {latestActiveList.title}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={[styles.activeListModeLabel, { color: accentBarColor }]}
                            >
                              {modeMeta}
                            </Text>
                          </View>
                          <Text
                            numberOfLines={1}
                            style={[styles.activeListBannerSub, { color: bannerMuted }]}
                          >
                            {subtitle}
                          </Text>
                        </View>
                      </Pressable>

                      {extraListsCount > 0 ? (
                        <Pressable
                          onPress={() => {
                            setGroupHubTab("lists");
                            setGroupHubOpen(true);
                          }}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`View all ${groupLists.length} lists`}
                          style={({ pressed }) => [
                            styles.activeListMoreChip,
                            {
                              backgroundColor: chatTheme.isLight
                                ? "rgba(15, 23, 42, 0.07)"
                                : "rgba(255, 255, 255, 0.09)",
                              opacity: pressed ? 0.72 : 1,
                            },
                          ]}
                        >
                          <Text style={[styles.activeListMoreText, { color: bannerFg }]}>
                            +{extraListsCount}
                          </Text>
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => setListBannerDismissedId(latestActiveList.id)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Hide pinned list"
                        style={({ pressed }) => [
                          styles.activeListBannerClose,
                          pressed && { opacity: 0.65 },
                        ]}
                      >
                        <Ionicons name="close" size={15} color={bannerMuted} />
                      </Pressable>
                    </View>

                    {progressPct > 0 ? (
                      <View
                        style={[
                          styles.activeListProgressTrack,
                          {
                            backgroundColor: chatTheme.isLight
                              ? "rgba(15, 23, 42, 0.06)"
                              : "rgba(255, 255, 255, 0.07)",
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.activeListProgressFill,
                            {
                              width: `${progressPct}%` as `${number}%`,
                              backgroundColor: accentBarColor,
                            },
                          ]}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })() : null}
              {notice ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.notice,
                    { backgroundColor: "rgba(18, 20, 26, 0.88)", color: colors.foreground },
                  ]}
                >
                  {notice}
                </Text>
              ) : null}
            </View>

            {floatingDateVisible && floatingDate && messages.length > 0 ? (
              <View
                pointerEvents="none"
                style={[styles.floatingDateWrap, { top: topOverlayHeight + 8 }]}
              >
                <View
                  style={[
                    styles.dayPill,
                    styles.floatingDatePill,
                    {
                      borderColor: chatTheme.datePillBorder,
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={58}
                    tintColor={chatTheme.datePillBg}
                    borderRadiusStyle={{ borderRadius: 999 }}
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    maxFontSizeMultiplier={1.25}
                    style={[styles.dayText, { color: chatTheme.datePillText }]}
                  >
                    {floatingDate}
                  </Text>
                </View>
              </View>
            ) : null}

            {showLatest && !searchOpen ? (
              <Pressable
                onPress={showNewest}
                accessibilityRole="button"
                accessibilityLabel="Jump to latest message"
                style={({ pressed }) => [
                  styles.latest,
                  {
                    bottom: bottomDockHeight + 12,
                    borderColor: chatTheme.barBorder,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <ChatBlurBackdrop
                  targetRef={chatBlurTarget}
                  intensity={64}
                  tintColor={chatTheme.barTint}
                  borderRadiusStyle={{ borderRadius: 21 }}
                />
                <Ionicons
                  name="chevron-down"
                  size={22}
                  color={chatTheme.iconAccent}
                />
              </Pressable>
            ) : null}

            {isGroupChat ? (
              <GroupToolsFab
                visible={
                  !groupFabHidden &&
                  !contact.blocked &&
                  !keyboardVisible &&
                  !recordingActive &&
                  !recordingVideoActive &&
                  !attachOpen &&
                  !emojiOpen &&
                  !quickReplyOpen &&
                  !editing &&
                  !groupHubOpen
                }
                topOffset={topOverlayHeight + 12}
                bottomOffset={bottomDockHeight + 14}
                activeCount={groupLists.length + groupPollMessages.length}
                accentColor={chatTheme.accent}
                onHide={() => setGroupFabHiddenPersisted(true)}
                onPress={() => {
                  setGroupHubTab(groupLists.length > 0 ? "lists" : "polls");
                  setGroupHubOpen(true);
                }}
              />
            ) : null}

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
              {reply || privateReply || editing ? (
                <View
                  style={[
                    styles.composerContext,
                    {
                      borderColor: chatTheme.barBorder,
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={64}
                    tintColor="rgba(18, 20, 26, 0.72)"
                    borderRadiusStyle={{ borderRadius: 14 }}
                  />
                  <View style={styles.composerContextIcon}>
                    <MaterialCommunityIcons
                      name={editing ? "pencil-outline" : "reply"}
                      size={16}
                      color={chatTheme.accent}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.quoteAuthor, { color: chatTheme.accent }]} numberOfLines={1}>
                      {editing
                        ? "Editing your message"
                        : privateReply
                          ? `Replying privately · ${privateReply.groupName}`
                          : `Replying to ${
                              reply?.direction === "outgoing"
                                ? "yourself"
                                : isGroupChat
                                  ? reply?.senderName ||
                                    (reply?.senderId
                                      ? chat.getContact(reply.senderId)?.name
                                      : undefined) ||
                                    contact.name
                                  : contact.name
                            }`}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.smallText, { color: colors.mutedForeground }]}
                    >
                      {privateReply
                        ? privateReply.quotedText
                        : editing ?? reply
                          ? chatMessagePreview(editing ?? reply!)
                          : "Message"}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setReply(null);
                      setPrivateReply(null);
                      if (editing) setComposer("");
                      setEditing(null);
                    }}
                    hitSlop={8}
                    style={styles.composerContextClose}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel reply or edit"
                  >
                    <Ionicons name="close" size={16} color={colors.foreground} />
                  </Pressable>
                </View>
              ) : null}
              {media ? (
                <View style={[styles.photoPreview, { borderTopColor: chatTheme.barBorder }]}>
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={64}
                    tintColor={chatTheme.barTint}
                  />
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
                      color={chatTheme.accent}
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
                      borderTopColor: chatTheme.barBorder,
                      paddingBottom: bottomInset + 12,
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={72}
                    tintColor={chatTheme.barTint}
                    showTopSheen
                  />
                  <Text style={{ color: chatTheme.accent }}>
                    This contact is blocked. Tap to unblock.
                  </Text>
                </Pressable>
              ) : recordingActive ? (
                <View
                  style={[
                    styles.recordingComposer,
                    {
                      paddingBottom: bottomInset + 10,
                      borderTopColor: chatTheme.barBorder,
                    },
                  ]}
                >
                  <ChatBlurBackdrop
                    targetRef={chatBlurTarget}
                    intensity={76}
                    tintColor={chatTheme.barTint}
                    isLight={chatTheme.isLight}
                    showTopSheen={!chatTheme.isLight}
                  />
                  <Pressable
                    onPress={() => void finishVoiceRecording(false)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel voice recording"
                    style={({ pressed }) => [
                      styles.recordingCancelBtn,
                      { opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={20}
                      color={colors.destructive}
                    />
                  </Pressable>
                  <View
                    style={[
                      styles.recordingPill,
                      {
                        backgroundColor: chatTheme.composerPillBg,
                        borderColor: "rgba(10, 132, 255, 0.35)",
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.recordingDot,
                        {
                          backgroundColor: colors.destructive,
                          opacity:
                            Math.floor(recorderState.durationMillis / 450) % 2
                              ? 0.35
                              : 1,
                        },
                      ]}
                    />
                    <View style={styles.recordingTimerCol}>
                      <Text
                        accessibilityLiveRegion="polite"
                        style={[styles.recordingTime, { color: colors.foreground }]}
                      >
                        {formatRecordingTime(recorderState.durationMillis)}
                      </Text>
                      <Text style={[styles.recordingSubLabel, { color: chatTheme.accent }]}>
                        Recording voice note
                      </Text>
                    </View>
                    <View style={styles.recordingWave}>
                      {Array.from({ length: 12 }, (_, index) => (
                        <View
                          key={index}
                          style={[
                            styles.recordingBar,
                            {
                              height:
                                6 +
                                ((Math.floor(recorderState.durationMillis / 90) +
                                  index * 3) %
                                  5) *
                                  4,
                              backgroundColor: chatTheme.accent,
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
                    style={({ pressed }) => [
                      styles.send,
                      { backgroundColor: chatTheme.accent, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Ionicons name="send" size={18} color={colors.primaryForeground} />
                  </Pressable>
                </View>
              ) : (
                <View
                  style={[
                    styles.composer,
                    {
                      paddingBottom:
                        attachOpen || emojiOpen || quickReplyOpen
                          ? 8
                          : bottomInset + 8,
                    },
                  ]}
                >
                  {/* Floating Liquid-Glass "+" Circle */}
                  <Pressable
                    onPress={() => {
                      if (busy || editing) return;
                      openAttachments();
                    }}
                    disabled={busy || Boolean(editing)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      attachOpen ? "Switch to keyboard" : "Add an attachment"
                    }
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.composerGlassCircle,
                      {
                        borderColor: chatTheme.isLight
                          ? "rgba(255, 255, 255, 0.92)"
                          : "rgba(255, 255, 255, 0.22)",
                        backgroundColor: chatTheme.isLight
                          ? Platform.OS === "android"
                            ? "rgba(255, 255, 255, 0.92)"
                            : "rgba(255, 255, 255, 0.72)"
                          : Platform.OS === "android"
                            ? "rgba(28, 32, 42, 0.92)"
                            : "rgba(28, 32, 42, 0.62)",
                        opacity: pressed ? 0.78 : 1,
                        transform: [{ scale: pressed ? 0.94 : 1 }],
                      },
                    ]}
                  >
                    {Platform.OS !== "android" ? (
                      <ChatBlurBackdrop
                        targetRef={chatBlurTarget}
                        intensity={68}
                        tintColor={
                          chatTheme.isLight
                            ? "rgba(255, 255, 255, 0.55)"
                            : "rgba(22, 26, 36, 0.45)"
                        }
                        isLight={chatTheme.isLight}
                        borderRadiusStyle={styles.composerGlassRadius}
                      />
                    ) : null}
                    {attachOpen ? (
                      <MaterialCommunityIcons
                        name="keyboard-outline"
                        size={23}
                        color={busy || editing ? colors.disabled : chatTheme.headerFg}
                      />
                    ) : (
                      <Ionicons
                        name="add"
                        size={27}
                        color={busy || editing ? colors.disabled : chatTheme.headerFg}
                      />
                    )}
                  </Pressable>

                  {/* Floating Liquid-Glass Message Capsule (clean, no sticker button) */}
                  <View
                    style={[
                      styles.inputPill,
                      {
                        backgroundColor: chatTheme.isLight
                          ? "rgba(255, 255, 255, 0.72)"
                          : "rgba(28, 32, 42, 0.62)",
                        borderColor: composer.trim()
                          ? chatTheme.composerPillFocusedBorder
                          : chatTheme.isLight
                            ? "rgba(255, 255, 255, 0.92)"
                            : "rgba(255, 255, 255, 0.22)",
                      },
                    ]}
                  >
                    <ChatBlurBackdrop
                      targetRef={chatBlurTarget}
                      intensity={68}
                      tintColor={
                        chatTheme.isLight
                          ? "rgba(255, 255, 255, 0.55)"
                          : "rgba(22, 26, 36, 0.45)"
                      }
                      isLight={chatTheme.isLight}
                      borderRadiusStyle={styles.composerGlassRadius}
                    />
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
                        if (emojiOpen) setEmojiOpen(false);
                      }}
                      onSelectionChange={(event) =>
                        setComposerSelection(event.nativeEvent.selection)
                      }
                      placeholder={editing ? "Edit message" : "Message"}
                      placeholderTextColor={chatTheme.composerPlaceholder}
                      style={[styles.input, { color: chatTheme.composerText }]}
                      multiline
                      numberOfLines={1}
                      maxLength={4000}
                      accessibilityLabel="Message composer"
                    />
                  </View>

                  {composer.trim() || media || editing ? (
                    <Pressable
                      onPress={() => {
                        if (busy) return;
                        void send();
                      }}
                      disabled={busy}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={editing ? "Save edited message" : "Send message"}
                      style={({ pressed }) => [
                        styles.send,
                        {
                          backgroundColor: chatTheme.accent,
                          shadowColor: chatTheme.accent,
                          opacity: pressed ? 0.85 : 1,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}
                    >
                      <Ionicons
                        name={editing ? "checkmark" : "send"}
                        size={editing ? 21 : 18}
                        color={chatTheme.sendInk}
                        style={editing ? undefined : { marginLeft: 2 }}
                      />
                    </Pressable>
                  ) : (
                    <View style={styles.composerRightActions}>
                      {/* Floating Liquid-Glass Camera Circle */}
                      <Pressable
                        onPress={openCameraGallery}
                        onLongPress={() => void recordVideo()}
                        delayLongPress={320}
                        disabled={busy || Boolean(editing)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Open camera or choose from gallery"
                        style={({ pressed }) => [
                          styles.composerGlassCircle,
                          {
                            borderColor: chatTheme.isLight
                              ? "rgba(255, 255, 255, 0.92)"
                              : "rgba(255, 255, 255, 0.22)",
                            backgroundColor: chatTheme.isLight
                              ? Platform.OS === "android"
                                ? "rgba(255, 255, 255, 0.92)"
                                : "rgba(255, 255, 255, 0.72)"
                              : Platform.OS === "android"
                                ? "rgba(28, 32, 42, 0.92)"
                                : "rgba(28, 32, 42, 0.62)",
                            opacity: pressed ? 0.78 : 1,
                            transform: [{ scale: pressed ? 0.94 : 1 }],
                          },
                        ]}
                      >
                        {Platform.OS !== "android" ? (
                          <ChatBlurBackdrop
                            targetRef={chatBlurTarget}
                            intensity={68}
                            tintColor={
                              chatTheme.isLight
                                ? "rgba(255, 255, 255, 0.55)"
                                : "rgba(22, 26, 36, 0.45)"
                            }
                            isLight={chatTheme.isLight}
                            borderRadiusStyle={styles.composerGlassRadius}
                          />
                        ) : null}
                        <Ionicons
                          name="camera-outline"
                          size={22}
                          color={busy || editing ? colors.disabled : chatTheme.headerFg}
                        />
                      </Pressable>

                      {/* Floating Solid Accent Microphone Circle */}
                      <Pressable
                        onPress={() => void startVoiceRecording()}
                        disabled={busy}
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel="Record a voice note"
                        style={({ pressed }) => [
                          styles.send,
                          {
                            backgroundColor: busy ? colors.disabled : chatTheme.accent,
                            shadowColor: chatTheme.accent,
                            opacity: pressed ? 0.85 : 1,
                            transform: [{ scale: pressed ? 0.94 : 1 }],
                          },
                        ]}
                      >
                        <Ionicons
                          name="mic"
                          size={21}
                          color={chatTheme.sendInk}
                        />
                      </Pressable>
                    </View>
                  )}
                </View>
              )}
              <WhatsAppAttachmentDrawer
                visible={attachOpen}
                allowVideos={!chat.isDemoMode}
                maxSelection={chat.isDemoMode ? 1 : 8}
                onOpenCamera={openCameraGallery}
                onOpenFullGallery={() => void pickPhoto(false)}
                onSwitchToKeyboard={() => {
                  setAttachOpen(false);
                  setTimeout(() => input.current?.focus(), 60);
                }}
                onConfirmAssets={(items) => setPendingMediaItems(items)}
                onClose={() => setAttachOpen(false)}
                actions={[
                  {
                    label: "Gallery",
                    icon: "images" as const,
                    iconColor: colors.primaryForeground,
                    iconBg: colors.primary,
                    onPress: () => void pickPhoto(false),
                  },
                  {
                    label: "Camera",
                    icon: "camera" as const,
                    iconColor: "#FFFFFF",
                    iconBg: "#EC4899",
                    onPress: openCameraGallery,
                  },
                  {
                    label: "Document",
                    icon: "document-text" as const,
                    iconColor: "#FFFFFF",
                    iconBg: "#6366F1",
                    onPress: () => void pickDocumentFile(),
                  },
                  {
                    label: "Event",
                    icon: "calendar" as const,
                    iconColor: "#FFFFFF",
                    iconBg: "#0A84FF",
                    onPress: () => {
                      setAttachOpen(false);
                      if (!conversation?.id) return;
                      router.push({
                        pathname: "/chat/share-event",
                        params: { conversationId: conversation.id },
                      } as never);
                    },
                  },
                  {
                    label: "Poll",
                    icon: "bar-chart" as const,
                    iconColor: "#FFFFFF",
                    iconBg: "#22C55E",
                    onPress: openCreatePollScreen,
                  },
                  {
                    label: "List",
                    icon: "checkbox" as const,
                    iconColor: "#FFFFFF",
                    iconBg: "#14B8A6",
                    onPress: openCreateListSheet,
                  },
                  {
                    label: "Audio",
                    icon: "mic" as const,
                    iconColor: "#FFFFFF",
                    iconBg: "#F97316",
                    onPress: () => void startVoiceRecording(true),
                  },
                  ...(isGroupChat && groupFabHidden
                    ? [
                        {
                          label: "Show button",
                          icon: "grid" as const,
                          iconColor: "#FFFFFF",
                          iconBg: colors.primary,
                          onPress: () => setGroupFabHiddenPersisted(false),
                        },
                      ]
                    : []),
                  ...(isGroupChat && conversation?.inviteCode
                    ? [
                        {
                          label: "Invite",
                          icon: "people" as const,
                          iconColor: "#FFFFFF",
                          iconBg: "#8B5CF6",
                          onPress: () => {
                            if (conversation?.inviteCode) {
                              void Share.share({
                                message: `Join our group "${contactDisplayName}" on Eventis using invite code: ${conversation.inviteCode}`,
                              });
                            }
                          },
                        },
                      ]
                    : []),
                ]}
              />
              <WhatsAppCameraModal
                visible={cameraModalOpen}
                allowVideos={!chat.isDemoMode}
                isDemoMode={chat.isDemoMode}
                maxSelection={chat.isDemoMode ? 1 : 8}
                accentColor={chatTheme.accent}
                onCaptureOrSelect={(items) => setPendingMediaItems(items)}
                onOpenFullGallery={() => void pickPhoto(false)}
                onFallbackSystemCamera={() => void takePhoto()}
                onRecordingStateChange={(isRecording) => {
                  setRecordingVideoActive(isRecording);
                  if (id && !contact?.blocked) {
                    setChatActivity(id, isRecording ? "recording_video" : null);
                  }
                }}
                onClose={() => setCameraModalOpen(false)}
              />
              <MediaPreviewModal
                visible={pendingMediaItems.length > 0}
                items={pendingMediaItems}
                recipientName={contactDisplayName || contact.name}
                initialCaption={composer}
                sending={sendingPreviewMedia}
                onAddMore={chat.isDemoMode ? undefined : () => void pickPhoto(true)}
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
                onSend={(captionText, opts) =>
                  void sendPendingMedia(captionText, opts)
                }
                onClose={() => {
                  if (!sendingPreviewMedia) setPendingMediaItems([]);
                }}
              />
              <ChatQuickReplyPanel
                visible={quickReplyOpen}
                onSelect={insertQuickReply}
                onClose={() => setQuickReplyOpen(false)}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
      <MessageInfoModal
        visible={Boolean(infoMessage)}
        info={messageInfoPayload}
        accentColor={chatTheme.accent}
        readTickColor={chatTheme.outgoingReceipt}
        outgoingBubbleColor={chatTheme.outgoingGradient[0]}
        outgoingTextColor={chatTheme.outgoingText}
        onClose={() => setInfoMessage(null)}
      />
      <ChatActionSheet
        visible={Boolean(selected)}
        layout="list"
        presentation="centered"
        hideMenu={reactionPickerExpanded}
        customContent={
          selected && deleteStepActive ? (() => {
            const target = selected;
            const allowEveryone =
              target.direction === "outgoing" && !target.deleted;
            return (
              <View
                accessibilityViewIsModal
                style={styles.deleteModalCard}
              >
                <BlurredSheetBackdrop
                  intensity={88}
                  borderRadiusStyle={styles.deleteModalRadius}
                />
                <View style={styles.deleteModalVeil} pointerEvents="none" />
                <View style={styles.deleteModalHeader}>
                  <Text style={styles.deleteModalTitle}>Delete message?</Text>
                  <Text style={styles.deleteModalSub}>
                    {allowEveryone
                      ? "Choose who this message should be deleted for."
                      : "This removes the message from your chat only."}
                  </Text>
                </View>

                {allowEveryone ? (
                  <Pressable
                    onPress={() => {
                      setDeleteStepActive(false);
                      setReactionPickerExpanded(false);
                      setSelected(null);
                      void run(() => chat.deleteMessage(id, target.id));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Delete for everyone"
                    style={({ pressed }) => [
                      styles.deleteModalRow,
                      styles.deleteModalDivider,
                      pressed && styles.deleteModalRowPressed,
                    ]}
                  >
                    <Text style={styles.deleteModalDestructiveText}>
                      Delete for everyone
                    </Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => {
                    setDeleteStepActive(false);
                    setReactionPickerExpanded(false);
                    setSelected(null);
                    void run(() => chat.deleteMessageForMe(id, target.id));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Delete for me"
                  style={({ pressed }) => [
                    styles.deleteModalRow,
                    styles.deleteModalDivider,
                    pressed && styles.deleteModalRowPressed,
                  ]}
                >
                  <Text style={styles.deleteModalDestructiveText}>
                    Delete for me
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    setDeleteStepActive(false);
                    setReactionPickerExpanded(false);
                    setSelected(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                  style={({ pressed }) => [
                    styles.deleteModalRow,
                    styles.deleteModalDivider,
                    pressed && styles.deleteModalRowPressed,
                  ]}
                >
                  <Text style={styles.deleteModalCancelText}>Cancel</Text>
                </Pressable>
              </View>
            );
          })() : undefined
        }
        header={
          selected && selected.status !== "pending" && !selected.deleted ? (
            <ReactionPicker
              key={selected.id}
              reactions={allMessages.find(item => item.id === selected.id)?.reactions}
              viewerId={yourUserId}
              accentColor={chatTheme.accent}
              floating
              onExpandChange={setReactionPickerExpanded}
              onReact={emoji => {
                const messageId = selected.id;
                setReactionPickerExpanded(false);
                setSelected(null);
                void chat
                  .reactToMessage(id, messageId, emoji)
                  .catch(cause =>
                    setNotice(
                      cause instanceof Error
                        ? cause.message
                        : "Could not react. Try again.",
                    ),
                  );
              }}
            />
          ) : undefined
        }
        preview={
          selected ? (
            <View
              style={[
                styles.focusedPreviewRow,
                {
                  justifyContent:
                    selected.direction === "outgoing"
                      ? "flex-end"
                      : "flex-start",
                },
              ]}
            >
              <LinearGradient
                colors={
                  selected.direction === "outgoing"
                    ? chatTheme.outgoingGradient
                    : chatTheme.incomingGradient
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                  styles.focusedPreviewBubble,
                  {
                    borderColor:
                      selected.direction === "outgoing"
                        ? chatTheme.outgoingBorder
                        : chatTheme.incomingBorder,
                  },
                ]}
              >
                {selected.imageUri && !selectedIsViewOnce ? (
                  <Image
                    source={{ uri: selected.imageUri }}
                    style={styles.focusedPreviewImage}
                    resizeMode="cover"
                  />
                ) : null}
                <Text
                  numberOfLines={4}
                  style={[
                    styles.focusedPreviewText,
                    {
                      color:
                        selected.direction === "outgoing"
                          ? chatTheme.outgoingText
                          : chatTheme.incomingText,
                    },
                  ]}
                >
                  {selected.deleted
                    ? "This message was deleted"
                    : selectedIsViewOnce
                      ? "① Photo"
                      : stripViewOnceTag(stripChatListTags(selected.text)) ||
                        chatMessagePreview(selected)}
                </Text>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={[
                    styles.focusedPreviewTime,
                    {
                      color:
                        selected.direction === "outgoing"
                          ? chatTheme.outgoingMeta
                          : chatTheme.incomingMeta,
                    },
                  ]}
                >
                  {formatChatTime(selected.sentAt)}
                </Text>
              </LinearGradient>
            </View>
          ) : undefined
        }
        actions={messageActions}
        onClose={() => {
          setDeleteStepActive(false);
          setReactionPickerExpanded(false);
          setSelected(null);
        }}
      />
      <ChatPopupMenu
        visible={groupCallMenu}
        anchor={groupCallAnchor}
        align="right"
        actions={[
          {
            label: "Audio call",
            icon: "call-outline",
            onPress: () => {
              setTimeout(() => startCall("VOICE"), 120);
            },
          },
          {
            label: "Video call",
            icon: "videocam-outline",
            onPress: () => {
              setTimeout(() => startCall("VIDEO"), 120);
            },
          },
        ]}
        onClose={() => setGroupCallMenu(false)}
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
                  label: groupFabHidden ? "Show tools button" : "Hide tools button",
                  icon: groupFabHidden
                    ? ("grid-outline" as const)
                    : ("eye-off-outline" as const),
                  onPress: () => setGroupFabHiddenPersisted(!groupFabHidden),
                },
                ...(isGroupAdmin
                  ? [
                      {
                        label: "Add members",
                        icon: "person-add-outline" as const,
                        onPress: () => {
                          setTimeout(() => {
                            setSelectedNewMembers([]);
                            setAddMembersError(null);
                            setAddMembersOpen(true);
                          }, 120);
                        },
                      },
                    ]
                  : []),
                ...(conversation.inviteCode
                  ? [
                      {
                        label: "Copy invite code",
                        icon: "copy-outline" as const,
                        onPress: () =>
                          void run(async () => {
                            await Clipboard.setStringAsync(conversation.inviteCode!);
                            hapticTick();
                            setNotice(`Invite code copied: ${conversation.inviteCode}`);
                          }),
                      },
                      {
                        label: "Share invite code",
                        icon: "share-social-outline" as const,
                        onPress: () =>
                          void run(() =>
                            Share.share({
                              message: `Join our group "${contactDisplayName}" on Eventis using invite code: ${conversation.inviteCode}`,
                            }),
                          ),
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
            onPress: () => {
              setTimeout(() => {
                setConfirm({
                  title: "Clear this conversation?",
                  description:
                    "All messages will be removed from this device. The contact stays in your chats.",
                  action: () => chat.clearConversation(id),
                });
              }, 120);
            },
          },
          {
            label: "Delete chat",
            icon: "close-circle-outline",
            destructive: true,
            onPress: () => {
              setTimeout(() => {
                setConfirm({
                  title: "Delete this conversation?",
                  description:
                    "This removes the chat and its messages from this device. You can start a new chat with this contact later.",
                  action: async () => {
                    await chat.clearConversation(id, true);
                    router.dismissTo("/chat");
                  },
                });
              }, 120);
            },
          },
        ]}
        onClose={() => setMenu(false)}
      />
      <CreateChatListModal
        visible={createListOpen || Boolean(editingListSettings)}
        editingList={editingListSettings}
        focusSection={editingListFocus}
        currentUserId={yourUserId}
        currentUserName={yourDisplayName}
        currentUserAvatarUrl={yourAvatarUrl}
        groupMembers={groupMembers}
        onClose={() => {
          setCreateListOpen(false);
          setEditingListSettings(null);
          setEditingListFocus("general");
        }}
        onCreate={async (input) => {
          if (!id) return;
          if (
            input.mode === "attendance" &&
            isGroupChat &&
            (!input.initialMembers || input.initialMembers.length === 0)
          ) {
            let roster = groupMembers;
            if (!roster.length) {
              try {
                const res = await chat.refreshGroup(id);
                if (Array.isArray(res?.members)) {
                  roster = res.members;
                  setGroupMembers(res.members);
                }
              } catch {
                // fallback to creator-only if group roster fails to load
              }
            }
            const autoMembers = roster
              .filter((m) => m.userId && m.name?.trim() && m.userId !== yourUserId)
              .map((m) => ({
                userId: m.userId,
                name: m.name.trim(),
                avatarUrl: m.avatarUrl || undefined,
              }));
            await chat.createList(id, {
              ...input,
              initialMembers: autoMembers.length ? autoMembers : input.initialMembers,
            });
            return;
          }
          await chat.createList(id, input);
        }}
        onSaveSettings={async (targetList, patch) => {
          if (!id) return;
          await runListAction(() => chat.updateListSettings(id, targetList, patch));
        }}
      />
      {/* Group Hub Sheet — All Lists & Polls in one place */}
      <Modal
        visible={groupHubOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setGroupHubOpen(false)}
      >
        <View style={styles.groupHubOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setGroupHubOpen(false)}
            accessibilityLabel="Close group hub"
          />
          <View
            style={[
              styles.groupHubSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
          >
            <View style={styles.groupHubHandle} />
            <View style={styles.groupHubHeader}>
              <Text style={styles.groupHubTitle}>Group tools</Text>
              <Pressable
                onPress={() => setGroupHubOpen(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={20} color="rgba(255, 255, 255, 0.56)" />
              </Pressable>
            </View>

            {/* Featured 50/50 Poll & List creation cards */}
            <View style={styles.groupHubFeatureRow}>
              <Pressable
                onPress={openCreatePollScreen}
                accessibilityRole="button"
                accessibilityLabel="Create a poll"
                style={({ pressed }) => [
                  styles.groupHubFeatureCard,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.98 }] },
                ]}
              >
                <View style={[styles.groupHubFeatureIcon, { backgroundColor: "#22C55E" }]}>
                  <Ionicons name="bar-chart" size={20} color="#FFFFFF" />
                </View>
                <View style={styles.groupHubFeatureCopy}>
                  <Text style={styles.groupHubFeatureTitle}>Poll</Text>
                  <Text style={styles.groupHubFeatureSub} numberOfLines={1}>
                    Group vote
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={openCreateListSheet}
                accessibilityRole="button"
                accessibilityLabel="Create a list"
                style={({ pressed }) => [
                  styles.groupHubFeatureCard,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.98 }] },
                ]}
              >
                <View style={[styles.groupHubFeatureIcon, { backgroundColor: colors.primary }]}>
                  <Ionicons name="checkbox" size={20} color="#FFFFFF" />
                </View>
                <View style={styles.groupHubFeatureCopy}>
                  <Text style={styles.groupHubFeatureTitle}>List</Text>
                  <Text style={styles.groupHubFeatureSub} numberOfLines={1}>
                    Ikibina & tracker
                  </Text>
                </View>
              </Pressable>
            </View>

            {groupLists.length + groupPollMessages.length > 0 ? (
              <>
                <View style={styles.groupHubTabs}>
                  <Pressable
                    onPress={() => setGroupHubTab("lists")}
                    style={styles.groupHubTabBtn}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: groupHubTab === "lists" }}
                  >
                    <Text
                      style={[
                        styles.groupHubTabText,
                        groupHubTab === "lists" && styles.groupHubTabTextActive,
                      ]}
                    >
                      Lists ({groupLists.length})
                    </Text>
                    {groupHubTab === "lists" ? (
                      <View style={[styles.groupHubTabBar, { backgroundColor: colors.primary }]} />
                    ) : null}
                  </Pressable>
                  <Pressable
                    onPress={() => setGroupHubTab("polls")}
                    style={styles.groupHubTabBtn}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: groupHubTab === "polls" }}
                  >
                    <Text
                      style={[
                        styles.groupHubTabText,
                        groupHubTab === "polls" && styles.groupHubTabTextActive,
                      ]}
                    >
                      Polls ({groupPollMessages.length})
                    </Text>
                    {groupHubTab === "polls" ? (
                      <View style={[styles.groupHubTabBar, { backgroundColor: colors.primary }]} />
                    ) : null}
                  </Pressable>
                </View>

                <ScrollView
                  style={styles.groupHubList}
                  showsVerticalScrollIndicator={false}
                >
                  {groupHubTab === "lists" ? (
                    groupLists.length === 0 ? (
                      <View style={styles.groupHubEmpty}>
                        <Ionicons name="checkbox-outline" size={24} color="rgba(255,255,255,0.28)" />
                        <Text style={styles.groupHubEmptyTitle}>No lists yet</Text>
                        <Text style={styles.groupHubEmptySub}>
                          Tap List above for contributions, Ikibina savings, or attendance.
                        </Text>
                      </View>
                    ) : (
                      groupLists.map((item) => {
                        const paidEntries = item.entries.filter((e) => e.status === "paid");
                        const paidCount = paidEntries.length;
                        const collectedTotal = paidEntries.reduce(
                          (sum, entry) => sum + (entry.amount ?? 0),
                          0,
                        );
                        const modeLabel =
                          item.mode === "ikibina"
                            ? "Group Savings"
                            : item.mode === "attendance"
                              ? "Attendance"
                              : "Contribution";
                        return (
                          <Pressable
                            key={item.id}
                            onPress={() => {
                              setGroupHubOpen(false);
                              setTimeout(() => handleOpenListSheet(item, { mode: "view" }), 120);
                            }}
                            style={({ pressed }) => [
                              styles.groupHubRow,
                              pressed && { opacity: 0.76 },
                            ]}
                          >
                            <View style={styles.groupHubRowIcon}>
                              <Ionicons
                                name={
                                  item.mode === "ikibina"
                                    ? "repeat-outline"
                                    : item.mode === "attendance"
                                      ? "checkmark-done-outline"
                                      : "cash-outline"
                                }
                                size={18}
                                color={colors.primary}
                              />
                            </View>
                            <View style={styles.groupHubRowCopy}>
                              <Text style={styles.groupHubRowTitle} numberOfLines={1}>
                                {item.title}
                              </Text>
                              <Text style={styles.groupHubRowMeta} numberOfLines={1}>
                                {modeLabel} · {paidCount}/{item.entries.length}{" "}
                                {statusLabelForMode(item.mode, "paid").toLowerCase()}
                                {item.mode !== "attendance" && collectedTotal > 0
                                  ? ` · ${formatListAmount(collectedTotal, item.currency)}`
                                  : ""}
                              </Text>
                            </View>
                            <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.34)" />
                          </Pressable>
                        );
                      })
                    )
                  ) : groupPollMessages.length === 0 ? (
                    <View style={styles.groupHubEmpty}>
                      <Ionicons name="bar-chart-outline" size={24} color="rgba(255,255,255,0.28)" />
                      <Text style={styles.groupHubEmptyTitle}>No polls yet</Text>
                      <Text style={styles.groupHubEmptySub}>
                        Tap Poll above so the group can vote in one tap.
                      </Text>
                    </View>
                  ) : (
                    groupPollMessages.map((msg) => {
                      const poll = msg.poll!;
                      const voted = Boolean(
                        yourUserId &&
                          poll.options.some((opt) => opt.voterIds.includes(yourUserId)),
                      );
                      return (
                        <Pressable
                          key={msg.id}
                          onPress={() => {
                            setGroupHubOpen(false);
                            setFocusedMessageId(msg.id);
                          }}
                          style={({ pressed }) => [
                            styles.groupHubRow,
                            pressed && { opacity: 0.76 },
                          ]}
                        >
                          <View style={[styles.groupHubRowIcon, { backgroundColor: "rgba(34, 197, 94, 0.14)" }]}>
                            <Ionicons name="bar-chart-outline" size={18} color="#22C55E" />
                          </View>
                          <View style={styles.groupHubRowCopy}>
                            <Text style={styles.groupHubRowTitle} numberOfLines={1}>
                              {poll.question}
                            </Text>
                            <Text style={styles.groupHubRowMeta} numberOfLines={1}>
                              {poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"} · {poll.options.length} options
                              {voted ? " · Voted" : ""}
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.34)" />
                        </Pressable>
                      );
                    })
                  )}
                </ScrollView>
              </>
            ) : (
              <Text style={styles.groupHubHint}>
                Active lists and polls in this group will appear here for quick access.
              </Text>
            )}

            <Pressable
              onPress={() => {
                setGroupHubOpen(false);
                setGroupFabHiddenPersisted(true);
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.groupHubHideBtn,
                pressed && { opacity: 0.7 },
              ]}
            >
              <Ionicons
                name="eye-off-outline"
                size={15}
                color="rgba(255, 255, 255, 0.46)"
              />
              <Text style={styles.groupHubHideText}>Hide floating button</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <ChatListSheetModal
        visible={Boolean(activeSheetList)}
        list={activeSheetList}
        currentUserId={yourUserId}
        currentUserName={yourDisplayName}
        currentUserAvatarUrl={yourAvatarUrl}
        groupRole={conversation?.myRole}
        groupMembers={groupMembers}
        resolveAvatar={resolveMemberAvatar}
        initialMode={listSheetState?.mode ?? "view"}
        initialEntry={listSheetState?.entry ?? null}
        busy={listBusy}
        onClose={() => setListSheetState(null)}
        onOpenSettings={(target, section) => {
          setListSheetState(null);
          setEditingListFocus(section ?? "general");
          setTimeout(() => setEditingListSettings(target), 120);
        }}
        onUpsertEntry={async (payload) => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.upsertMyListEntry(id, activeSheetList, {
              entryId: payload.entryId,
              name: payload.name,
              avatarUrl: payload.avatarUrl,
              amount: payload.amount,
              shares: payload.shares,
              status: payload.status,
              note: payload.note,
              userId:
                payload.userId ??
                (payload.name.trim().toLowerCase() ===
                yourDisplayName.trim().toLowerCase()
                  ? yourUserId
                  : undefined),
              actorName: yourDisplayName,
            }),
          );
        }}
        onToggleStatus={async (entry, nextStatus: ChatListEntryStatus) => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.updateListEntry(id, activeSheetList, entry, {
              status: nextStatus,
              actorName: yourDisplayName,
            }),
          );
        }}
        onRemoveEntry={async (entry) => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.removeListEntry(id, activeSheetList, entry),
          );
        }}
        onSubmitPayment={async (input) => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.submitIkibinaPayment(id, activeSheetList, input),
          );
        }}
        onReviewPayment={async (input) => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.reviewIkibinaPayment(id, activeSheetList, input),
          );
        }}
        onOpenNextPeriod={async () => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.openNextIkibinaPeriod(id, activeSheetList, yourDisplayName),
          );
        }}
        onSetTreasurer={async (userId, isTreasurer) => {
          if (!activeSheetList) return;
          await runListAction(() =>
            chat.setListTreasurer(
              id,
              activeSheetList,
              userId,
              isTreasurer,
              yourDisplayName,
            ),
          );
        }}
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
              : confirm?.title.startsWith("Report")
                ? "Report"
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

      {/* Secure In-Window Full-Screen View Once Overlay (stays inside main Activity window so Android FLAG_SECURE blocks all screenshots & screen recordings) */}
      {viewOnceViewer ? (
        <View style={styles.viewOnceOverlay}>
          <View
            style={styles.viewOnceStage}
            {...(Platform.OS === "web"
              ? ({
                  onContextMenu: (e: { preventDefault: () => void }) =>
                    e.preventDefault(),
                } as object)
              : {})}
          >
            {viewOnceObscured || !viewOnceProtected ? (
              <View style={styles.viewOncePrivacyShield}>
                {!viewOnceProtected ? (
                  <ActivityIndicator color="#0A84FF" />
                ) : (
                  <>
                    <Ionicons name="lock-closed-outline" size={32} color="#0A84FF" />
                    <Text style={styles.viewOnceShieldTitle}>Protected photo</Text>
                  </>
                )}
              </View>
            ) : viewOnceViewer.uri ? (
              <Image
                source={{ uri: viewOnceViewer.uri }}
                style={[
                  styles.fullImage,
                  Platform.OS === "web" ? ({ userSelect: "none" } as object) : null,
                ]}
                resizeMode="contain"
              />
            ) : null}
          </View>

          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0, 0, 0, 0.65)", "rgba(0, 0, 0, 0)"]}
            style={[styles.viewOnceTopScrim, { height: insets.top + 82 }]}
          />

          <View style={[styles.viewOnceTopBar, { paddingTop: insets.top + 10 }]}>
            <View style={styles.viewOnceHeaderInfo}>
              <View style={styles.viewOnceOneBadge}>
                <Text style={styles.viewOnceOneBadgeText}>1</Text>
              </View>
              <Text style={styles.viewOnceSender} numberOfLines={1}>
                {viewOnceViewer.senderName}
              </Text>
            </View>
            <Pressable
              onPress={() => setViewOnceViewer(null)}
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              hitSlop={10}
              style={({ pressed }) => [
                styles.viewOnceCloseBtn,
                { opacity: pressed ? 0.68 : 1 },
              ]}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </Pressable>
          </View>

          {viewOnceViewer.caption ? (
            <LinearGradient
              colors={["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.78)"]}
              style={[
                styles.viewOnceCaptionBar,
                { paddingBottom: Math.max(insets.bottom, 16) + 14 },
              ]}
            >
              <Text style={styles.viewOnceCaptionText}>
                {viewOnceViewer.caption}
              </Text>
            </LinearGradient>
          ) : null}
        </View>
      ) : null}

      {/* In-App Eventis Document Viewer (PDF, Word, Excel, PowerPoint, Text, etc.) */}
      <ChatDocumentViewerModal
        document={docViewer}
        onClose={() => setDocViewer(null)}
        onError={(msg) => setNotice(msg)}
      />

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

            <FlatList
              data={addMembersPickerContacts}
              keyExtractor={(c) => c.id}
              style={{ maxHeight: 260, marginVertical: 6 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
              initialNumToRender={12}
              maxToRenderPerBatch={12}
              windowSize={5}
              ListEmptyComponent={
                <Text style={[styles.emptyPrompt, { color: colors.mutedForeground }]}>
                  {addMemberSearchQuery.trim()
                    ? `No Eventis users matching "${addMemberSearchQuery.trim()}"`
                    : "All your contacts are already in this group — search above to find any Eventis user."}
                </Text>
              }
              renderItem={({ item: c }) => {
                const isSelected = selectedNewMembers.includes(c.id);
                return (
                  <Pressable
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
                        <Ionicons name="checkmark" size={14} color={colors.primaryForeground} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              }}
              ListFooterComponent={
                addMemberSearchHasMore && addMemberSearchQuery.trim() ? (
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
                ) : undefined
              }
            />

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
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={{ color: colors.primaryForeground, fontFamily: "Inter_700Bold" }}>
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
  workspace: { flex: 1, width: "100%", maxWidth: 820, overflow: "hidden" },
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
  headerBackBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255, 255, 255, 0.11)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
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
  profile: { flex: 1, flexDirection: "row", alignItems: "center", gap: 11, minWidth: 0 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  avatarImg: { width: "100%", height: "100%", borderRadius: 18 },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitialsText: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 15,
    letterSpacing: 0.3,
  },
  avatarWrap: { position: "relative" },
  headerPresenceDot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: "#3DDC97",
    borderWidth: 2,
    borderColor: "#0B0C11",
  },
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 16,
    letterSpacing: -0.2,
    textShadowColor: "rgba(0, 0, 0, 0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  headerSubtitle: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 15,
    marginTop: 1,
    textShadowColor: "rgba(0, 0, 0, 0.4)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  smallText: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 17 },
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
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    margin: 10,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, minWidth: 0, minHeight: 44, fontSize: 14 },
  searchArrow: {
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  notice: { fontSize: 12, padding: 12 },
  activeListBanner: {
    marginHorizontal: 12,
    marginTop: 6,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  activeListBannerInner: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 9,
    gap: 8,
  },
  activeListBannerMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  activeListAccentBar: {
    width: 3,
    height: 30,
    borderRadius: 2,
    flexShrink: 0,
  },
  activeListBannerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  activeListTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 7,
  },
  activeListBannerTitle: {
    fontSize: 13.5,
    fontFamily: "Inter_700Bold",
    flexShrink: 1,
  },
  activeListModeLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    flexShrink: 0,
  },
  activeListBannerSub: {
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
  },
  activeListMoreChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  activeListMoreText: {
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  activeListBannerClose: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  activeListProgressTrack: {
    height: 2.5,
    width: "100%",
  },
  activeListProgressFill: {
    height: "100%",
  },
  messages: { flexGrow: 1, paddingHorizontal: 10, paddingVertical: 6 },
  latest: {
    position: "absolute",
    right: 14,
    bottom: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 18,
    elevation: 4,
    boxShadow: "0 2px 10px rgba(0,0,0,0.32)",
  },
  messageRow: { flexDirection: "row", width: "100%" },
  swipeReply: {
    width: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  swipeReplyBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleAvatarWrap: {
    marginRight: 6,
    alignSelf: "flex-start",
    marginTop: 2,
  },
  bubbleAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  bubbleAvatarSpacer: {
    width: 28,
    height: 1,
  },
  bubbleSenderName: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
    marginBottom: 2,
  },
  bubbleColumn: {
    maxWidth: "83%",
  },
  bubbleColumnWithAction: {
    maxWidth: "78%",
  },
  mediaReplyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  mediaReplyBtnLeft: {
    marginRight: 8,
  },
  mediaReplyBtnRight: {
    marginLeft: 8,
  },
  bubbleOuter: {
    maxWidth: "100%",
    minWidth: 74,
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1.5 },
    elevation: 2,
  },
  bubbleOuterStandaloneMedia: {
    backgroundColor: "transparent",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 4,
  },
  standaloneImageWrap: {
    position: "relative",
    width: 242,
    height: 242,
    maxWidth: "100%",
    borderRadius: 20,
    overflow: "hidden",
  },
  standaloneImage: {
    width: "100%",
    height: "100%",
  },
  standaloneImageScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 52,
  },
  standaloneImageMeta: {
    position: "absolute",
    right: 9,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(8, 9, 13, 0.50)",
  },
  standaloneImageTime: {
    color: "#FFFFFF",
    fontSize: 11,
    lineHeight: 14,
    fontFamily: "Inter_500Medium",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
    includeFontPadding: false,
  },
  bubble: {
    maxWidth: "100%",
    minWidth: 74,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 8,
  },
  bubbleMediaCompact: {
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 7,
  },
  focusedPreviewRow: {
    width: "100%",
    flexDirection: "row",
  },
  focusedPreviewBubble: {
    maxWidth: "88%",
    minWidth: 110,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 9,
    paddingBottom: 8,
    gap: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.34,
    shadowRadius: 14,
    elevation: 10,
  },
  focusedPreviewImage: {
    width: 196,
    height: 132,
    borderRadius: 12,
    marginBottom: 4,
  },
  focusedPreviewText: {
    fontFamily: "Inter_400Regular",
    fontSize: 15,
    lineHeight: 20,
  },
  focusedPreviewTime: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    alignSelf: "flex-end",
    fontVariant: ["tabular-nums"],
  },
  deleteModalOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  deleteModalScrim: {
    backgroundColor: "rgba(5, 6, 10, 0.36)",
  },
  deleteModalRadius: {
    borderRadius: 22,
  },
  deleteModalCard: {
    width: "100%",
    maxWidth: 300,
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.24)",
    borderTopColor: "rgba(255, 255, 255, 0.36)",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.42,
    shadowRadius: 24,
    elevation: 18,
  },
  deleteModalVeil: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(16, 18, 24, 0.30)",
  },
  deleteModalHeader: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 15,
    alignItems: "center",
    gap: 5,
  },
  deleteModalTitle: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 16.5,
    textAlign: "center",
  },
  deleteModalSub: {
    color: "rgba(226, 232, 240, 0.68)",
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  deleteModalRow: {
    minHeight: 50,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  deleteModalDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.12)",
  },
  deleteModalRowPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.10)",
  },
  deleteModalDestructiveText: {
    color: "#EF4444",
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  deleteModalCancelText: {
    color: "#F8FAFC",
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  inlineTextRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-end",
    columnGap: 10,
    rowGap: 3,
  },
  messageText: {
    fontFamily: "Inter_400Regular",
    fontSize: 16,
    lineHeight: 22,
    flexShrink: 1,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 3.5,
    marginTop: 4,
    flexShrink: 0,
  },
  metaInlineFlow: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: "auto",
    gap: 3.5,
    paddingTop: 2,
    marginBottom: 1,
    flexShrink: 0,
  },
  receiptIcon: {
    marginBottom: -1,
  },
  timestamp: {
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 0.1,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
    includeFontPadding: false,
  },
  day: {
    alignItems: "center",
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 8,
  },
  dayPill: {
    maxWidth: "85%",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  dayText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: "center",
    includeFontPadding: false,
  },
  floatingDateWrap: {
    position: "absolute",
    top: 8,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    alignItems: "center",
    zIndex: 19,
  },
  floatingDatePill: {
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 3,
  },
  quote: {
    backgroundColor: "transparent",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 0,
    paddingTop: 1,
    paddingBottom: 7,
    marginBottom: 6,
    minWidth: 112,
  },
  deletedMessageRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 2,
  },
  deletedMessageText: {
    fontFamily: "Inter_400Regular",
    fontSize: 14.5,
    lineHeight: 20,
    fontStyle: "italic",
    flexShrink: 1,
  },
  viewOnceBubbleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minWidth: 146,
    paddingVertical: 2,
  },
  viewOnceCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  viewOnceCircleOpened: {
    borderColor: "rgba(255, 255, 255, 0.34)",
    backgroundColor: "transparent",
  },
  viewOnceCircleText: {
    fontFamily: "Inter_700Bold",
    fontSize: 11.5,
  },
  viewOnceLabel: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
    marginRight: 4,
  },
  viewOnceLabelOpened: {
    fontFamily: "Inter_400Regular",
    fontStyle: "italic",
  },
  viewOnceOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000000",
    zIndex: 9999,
    elevation: 9999,
  },
  viewOnceTopScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  viewOnceTopBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    zIndex: 2,
  },
  viewOnceHeaderInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minWidth: 0,
  },
  viewOnceOneBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: "#0A84FF",
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  viewOnceOneBadgeText: {
    color: "#0A84FF",
    fontFamily: "Inter_700Bold",
    fontSize: 11,
  },
  viewOnceSender: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 15.5,
    flexShrink: 1,
  },
  viewOnceCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewOnceStage: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  viewOnceCaptionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 22,
    paddingTop: 28,
    zIndex: 2,
  },
  viewOnceCaptionText: {
    color: "#FFFFFF",
    fontFamily: "Inter_400Regular",
    fontSize: 15,
    lineHeight: 21,
    textAlign: "center",
  },
  docModalScreen: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  docModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.10)",
    backgroundColor: "#111217",
  },
  docModalIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  docModalTitle: {
    flex: 1,
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 15.5,
  },
  docModalScroll: {
    flex: 1,
  },
  docModalContent: {
    padding: 18,
  },
  docModalBody: {
    color: "rgba(248, 250, 252, 0.9)",
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    lineHeight: 21,
  },
  quoteAuthorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 2,
  },
  quoteAuthor: { fontFamily: "Inter_700Bold", fontSize: 13, lineHeight: 17, flexShrink: 1 },
  quoteText: { fontFamily: "Inter_400Regular", fontSize: 13.5, lineHeight: 19 },
  messageImage: {
    width: 236,
    height: 204,
    borderRadius: 14,
    maxWidth: "100%",
    marginBottom: 6,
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
    marginHorizontal: 10,
    marginTop: 6,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingTop: 8,
    paddingHorizontal: 10,
    gap: 8,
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
  composerContextIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 132, 255, 0.28)",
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
  recordingComposer: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 8,
    paddingHorizontal: 10,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  recordingCancelBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(239, 68, 68, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  recordingPill: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  recordingTimerCol: {
    gap: 1,
  },
  recordingSubLabel: {
    fontSize: 10.5,
    fontFamily: "Inter_600SemiBold",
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
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 6,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 3,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    maxHeight: 128,
    borderRadius: 20,
    paddingHorizontal: Platform.OS === "android" ? 10 : 12,
    paddingTop: Platform.OS === "android" ? 9 : 11,
    paddingBottom: Platform.OS === "android" ? 9 : 10,
    fontSize: 15.5,
    textAlignVertical: "center",
  },
  send: {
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
  composerSideButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  composerPlusButton: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  composerRightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  composerActionBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  inputAction: {
    width: 34,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  photoPreview: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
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
  blocked: {
    padding: 18,
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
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
  storyOuterCol: {
    gap: 6,
  },
  storyOuterOwn: {
    alignItems: "flex-end",
  },
  storyOuterIn: {
    alignItems: "flex-start",
  },
  igStoryBlock: {
    gap: 6,
  },
  igStoryBlockOwn: {
    alignItems: "flex-end",
  },
  igStoryBlockIn: {
    alignItems: "flex-start",
  },
  igStoryLabel: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
  },
  igStoryRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
  },
  igStoryRowOwn: {
    flexDirection: "row-reverse",
  },
  igStoryDivider: {
    width: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
  },
  igStoryPreviewCard: {
    width: 104,
    height: 156,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#141418",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  igStoryPreviewImg: {
    width: "100%",
    height: "100%",
  },
  igStoryPlayBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  igStoryTextOnlyCard: {
    flex: 1,
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#191922",
  },
  igStoryTextOnlyCopy: {
    color: "#FFFFFF",
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  igStoryUnavailableCard: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.09)",
    justifyContent: "center",
  },
  igStoryUnavailableText: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  headerOnlineMiniDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#22C55E",
  },
  groupEventRow: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 7,
    paddingHorizontal: 18,
  },
  groupEventPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: "88%",
  },
  groupEventText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_500Medium",
    textAlign: "center",
    flexShrink: 1,
  },
  groupToolsStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  groupToolChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  groupToolChipText: {
    fontSize: 12.5,
    fontFamily: "Inter_600SemiBold",
  },
  emptyGroupActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
  },
  emptyGroupActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
  },
  emptyGroupActionText: {
    fontSize: 13.5,
    fontFamily: "Inter_600SemiBold",
  },
  groupHubOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    justifyContent: "flex-end",
  },
  groupHubSheet: {
    backgroundColor: "#141418",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: "76%",
    gap: 12,
  },
  groupHubHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignSelf: "center",
  },
  groupHubHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  groupHubTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  groupHubFeatureRow: {
    flexDirection: "row",
    gap: 10,
  },
  groupHubFeatureCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: "#1D1D24",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
  },
  groupHubFeatureIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  groupHubFeatureCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  groupHubFeatureTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  groupHubFeatureSub: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  groupHubHint: {
    color: "rgba(255, 255, 255, 0.42)",
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: "center",
    paddingVertical: 6,
    fontFamily: "Inter_400Regular",
  },
  groupHubHideBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
  },
  groupHubHideText: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  groupHubTabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  groupHubTabBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    position: "relative",
  },
  groupHubTabText: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 13.5,
    fontFamily: "Inter_500Medium",
  },
  groupHubTabTextActive: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
  },
  groupHubTabBar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  groupHubList: {
    maxHeight: 320,
  },
  groupHubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.07)",
  },
  groupHubRowIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  groupHubRowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  groupHubRowTitle: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  groupHubRowMeta: {
    color: "rgba(255, 255, 255, 0.52)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  groupHubEmpty: {
    alignItems: "center",
    paddingVertical: 30,
    paddingHorizontal: 20,
    gap: 6,
  },
  groupHubEmptyTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    marginTop: 4,
  },
  groupHubEmptySub: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    fontFamily: "Inter_400Regular",
  },
  groupHubPrimaryBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 2,
  },
  groupHubPrimaryText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  callCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 2,
    paddingVertical: 2,
    minWidth: 184,
  },
  callCardCopy: {
    flex: 1,
    gap: 2,
  },
  callDurationText: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    lineHeight: 17,
  },
  callSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  encryptionHeaderWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 6,
    paddingBottom: 14,
    paddingHorizontal: 22,
  },
  encryptionCard: {
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: "rgba(20, 22, 28, 0.60)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    maxWidth: 312,
  },
  encryptionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  encryptionCardTitle: {
    color: "rgba(255, 255, 255, 0.90)",
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.1,
  },
  encryptionCardText: {
    color: "rgba(241, 245, 249, 0.66)",
    fontSize: 11.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 16.5,
    textAlign: "center",
  },
  ongoingCallBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#15803D",
    marginHorizontal: 12,
    marginTop: 6,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  ongoingCallLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ongoingCallDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#86EFAC",
  },
  ongoingCallText: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  ongoingCallJoinPill: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 99,
  },
  ongoingCallJoinText: {
    color: "#15803D",
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },
  groupCallCard: {
    gap: 10,
    minWidth: 205,
    paddingVertical: 2,
  },
  groupCallCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  groupCallCardIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  groupCallCardTitle: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  groupCallJoinBtn: {
    height: 36,
    borderRadius: 18,
    backgroundColor: "#16A34A",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  groupCallJoinText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  documentBubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minWidth: 196,
    maxWidth: 260,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 4,
  },
  documentBubbleIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  documentBubbleName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  documentBubbleMeta: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  viewOncePrivacyShield: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 32,
  },
  viewOnceShieldTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  viewOnceShieldSub: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
  },
});
