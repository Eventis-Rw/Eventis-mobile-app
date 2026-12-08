import { MessageReactions, ReactionPicker } from "@/components/MessageReactions";
import Constants, { ExecutionEnvironment } from "expo-constants";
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
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";

import { ChatActionSheet, type ChatAction } from "@/components/ChatActionSheet";
import {
  canDeleteForEveryone,
  canEditMessage,
  DELETE_FOR_EVERYONE_WINDOW_MS,
  EDIT_MESSAGE_WINDOW_MS,
  formatRemainingTimeWindow,
} from "@/utils/messageActions";
import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { ChatEmojiPicker } from "@/components/ChatEmojiPicker";
import { ChatEventCard } from "@/components/ChatEventCard";
import { ChatListCard } from "@/components/ChatListCard";
import { ChatListSheetModal } from "@/components/ChatListSheetModal";
import { CreateChatListModal } from "@/components/CreateChatListModal";
import { ChatPollBubble } from "@/components/ChatPollBubble";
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
import { useAuth } from "@/context/AuthContext";
import { useChat } from "@/context/ChatContext";
import { useCall } from "@/context/CallContext";
import { useChatColors } from "@/hooks/useChatColors";
import {
  findRecentGroupCallInvite,
  parseGroupCallInvite,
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
import { formatChatDayLabel, groupSenderColor } from "@/utils/chatDates";
import { formatCallDurationLabel } from "@/utils/chatRichMessages";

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
  onJoinGroupCall,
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
  onJoinGroupCall?: (invite: GroupCallInvite) => void;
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
  const effectiveList = useMemo(() => {
    if (resolvedList) return resolvedList;
    if (message.list) return message.list;
    if (isChatListMessage(message.text)) {
      return resolveChatLists([message]).listsByMessageId[message.id];
    }
    return undefined;
  }, [message, resolvedList]);
  const displayMessageText = useMemo(() => {
    const base = sharedEventId ? stripSharedEventBoilerplate(message.text) : message.text;
    return stripChatListTags(base);
  }, [message.text, sharedEventId]);
  const groupCallInvite = useMemo(() => parseGroupCallInvite(message.text), [message.text]);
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
  const showSenderInfo = isGroupChat && !own && (!sameDay || !previous || previous.direction === "outgoing" || previous.senderId !== message.senderId);
  const bubbleTextColor = own ? colors.outgoingText : colors.incomingText;
  const bubbleMetaColor = own ? colors.outgoingMeta : colors.incomingMeta;
  const senderColor = groupSenderColor(message.senderId || senderName, colors.isDark);

  return (
    <View>
      {!sameDay ? (
        <View style={styles.day}>
          <View
            style={[
              styles.dayPill,
              {
                backgroundColor: colors.datePillBg,
                borderColor: colors.isDark ? colors.border : "rgba(0,0,0,0.06)",
              },
            ]}
          >
            <Text style={[styles.dayText, { color: colors.datePillText }]}>
              {dayLabel(message.sentAt)}
            </Text>
          </View>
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
              marginTop: grouped ? 2 : 9,
            },
          ]}
        >
          {!own && isGroupChat ? (
            <View style={styles.bubbleAvatarWrap}>
              {showSenderInfo ? (
                senderAvatar ? (
                  <Image source={{ uri: senderAvatar }} style={styles.bubbleAvatar} />
                ) : (
                  <View style={[styles.bubbleAvatar, { backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }]}>
                    <Text style={{ fontSize: 10, fontFamily: "Inter_700Bold", color: senderColor }}>
                      {senderName.charAt(0).toUpperCase()}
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
              { alignItems: own ? "flex-end" : "flex-start" },
            ]}
          >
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
                borderColor: !own && colors.isDark ? "rgba(255,255,255,0.06)" : "transparent",
                borderWidth: !own && colors.isDark ? StyleSheet.hairlineWidth : 0,
                borderTopRightRadius: own && !grouped ? 3 : 15,
                borderTopLeftRadius: !own && !grouped ? 3 : 15,
              },
            ]}
          >
            {showSenderInfo ? (
              <Text style={[styles.bubbleSenderName, { color: senderColor }]}>
                {senderName}
              </Text>
            ) : null}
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
                  accessibilityRole="button"
                  accessibilityLabel={`${callTitle}, ${callSubtitle}`}
                  style={({ pressed }) => [
                    styles.callCard,
                    {
                      backgroundColor: own
                        ? "rgba(0,0,0,0.16)"
                        : colors.isDark
                          ? "rgba(255,255,255,0.06)"
                          : "rgba(2,132,199,0.06)",
                      opacity: pressed ? 0.8 : 1,
                    },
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
                      <Ionicons
                        name={
                          isMissed
                            ? "arrow-down"
                            : own
                              ? "arrow-up"
                              : "arrow-down"
                        }
                        size={11}
                        color={isMissed ? (own ? "#FECACA" : "#EF4444") : bubbleMetaColor}
                        style={{
                          transform: [{ rotate: own ? "45deg" : "-45deg" }],
                        }}
                      />
                      <Text
                        numberOfLines={1}
                        style={[styles.smallText, { color: bubbleMetaColor }]}
                      >
                        {callSubtitle}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              );
            })() : null}
            {message.storyReply ? (() => {
              const sr = message.storyReply;
              const headerText = own
                ? `Replied to ${sr.ownerName || contactName}'s story`
                : "Replied to your story";
              return (
                <View
                  style={[
                    styles.storyReplyCard,
                    {
                      backgroundColor: own
                        ? "rgba(0,0,0,0.18)"
                        : colors.isDark
                          ? "rgba(255,255,255,0.06)"
                          : "rgba(2,132,199,0.07)",
                      borderLeftColor: own ? "#FFFFFF" : colors.primary,
                    },
                  ]}
                >
                  <View style={styles.storyReplyBody}>
                    <View style={styles.storyReplyHeader}>
                      <Ionicons
                        name="sparkles"
                        size={12}
                        color={own ? "#FFFFFF" : colors.primary}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.storyReplyTag,
                          { color: own ? "#FFFFFF" : colors.primary },
                        ]}
                      >
                        {headerText}
                      </Text>
                    </View>
                    {sr.storyText ? (
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.storyReplyExcerpt,
                          {
                            color: own
                              ? "rgba(255,255,255,0.88)"
                              : colors.mutedForeground,
                          },
                        ]}
                      >
                        “{sr.storyText}”
                      </Text>
                    ) : !sr.mediaUrl ? (
                      <Text
                        style={[
                          styles.storyReplyExcerpt,
                          {
                            color: own
                              ? "rgba(255,255,255,0.78)"
                              : colors.mutedForeground,
                          },
                        ]}
                      >
                        Story
                      </Text>
                    ) : null}
                  </View>
                  {sr.mediaUrl ? (
                    <Pressable
                      onPress={() => onImage(sr.mediaUrl!)}
                      accessibilityRole="button"
                      accessibilityLabel="View replied story"
                      style={styles.storyThumbPress}
                    >
                      <Image
                        source={{ uri: sr.mediaUrl }}
                        style={styles.storyReplyThumb}
                        resizeMode="cover"
                      />
                      {sr.mediaType === "video" ? (
                        <View style={styles.storyThumbPlay}>
                          <Ionicons name="play" size={14} color="#FFFFFF" />
                        </View>
                      ) : null}
                    </Pressable>
                  ) : null}
                </View>
              );
            })() : null}
            {message.replyTo ? (
              <View
                style={[
                  styles.quote,
                  {
                    backgroundColor: own ? "rgba(0,0,0,0.18)" : colors.secondary,
                    borderLeftColor: own ? "#FFFFFF" : colors.primary,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.quoteAuthor,
                    { color: own ? "#FFFFFF" : colors.primary },
                  ]}
                >
                  {message.replyTo.direction === "outgoing"
                    ? "You"
                    : contactName}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.quoteText,
                    { color: own ? "rgba(255,255,255,0.9)" : colors.foreground },
                  ]}
                >
                  {stripChatListTags(message.replyTo.text) || "Attachment"}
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
                onPrimary={own}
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
            {message.fileUri ||
            (message.attachmentMimeType &&
              !message.imageUri &&
              !message.audioUri &&
              !message.videoUri &&
              !message.attachmentMimeType.startsWith("image/") &&
              !message.attachmentMimeType.startsWith("audio/") &&
              !message.attachmentMimeType.startsWith("video/") &&
              !summary.attachmentDeferred) ? (
              <Pressable
                onPress={() => {
                  const uri = message.fileUri;
                  if (!uri) return;
                  if (Platform.OS === "web") {
                    void Linking.openURL(uri).catch(() => {});
                  } else {
                    void Share.share({
                      title: message.attachmentName || "Document",
                      message: message.attachmentName || "Document",
                      url: uri,
                    }).catch(() => {
                      void Linking.openURL(uri).catch(() => {});
                    });
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={`Open document ${message.attachmentName || "File"}`}
                style={({ pressed }) => [
                  styles.documentBubble,
                  {
                    backgroundColor: own
                      ? "rgba(255,255,255,0.14)"
                      : colors.secondary,
                    borderColor: own ? "rgba(255,255,255,0.22)" : colors.border,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.documentBubbleIcon,
                    {
                      backgroundColor: own
                        ? "rgba(255,255,255,0.2)"
                        : `${colors.primary}18`,
                    },
                  ]}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={20}
                    color={own ? "#FFFFFF" : colors.primary}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    style={[styles.documentBubbleName, { color: bubbleTextColor }]}
                  >
                    {message.attachmentName || "Document"}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.documentBubbleMeta, { color: bubbleMetaColor }]}
                  >
                    {message.attachmentSizeBytes
                      ? `${
                          message.attachmentSizeBytes >= 1024 * 1024
                            ? `${(message.attachmentSizeBytes / (1024 * 1024)).toFixed(1)} MB`
                            : `${Math.max(1, Math.round(message.attachmentSizeBytes / 1024))} KB`
                        } · Tap to open`
                      : "Tap to open"}
                  </Text>
                </View>
                <Ionicons
                  name="open-outline"
                  size={15}
                  color={bubbleMetaColor}
                />
              </Pressable>
            ) : null}
            {groupCallInvite ? (
              <View style={styles.groupCallCard}>
                <View style={styles.groupCallCardTop}>
                  <View style={[styles.groupCallCardIcon, { backgroundColor: "#16A34A" }]}>
                    <Ionicons
                      name={groupCallInvite.type === "VIDEO" ? "videocam" : "call"}
                      size={18}
                      color="#FFFFFF"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.groupCallCardTitle, { color: bubbleTextColor }]}>
                      {groupCallInvite.type === "VIDEO" ? "Group video call" : "Group voice call"}
                    </Text>
                    <Text style={[styles.smallText, { color: bubbleMetaColor }]}>
                      Tap Join to enter the live call
                    </Text>
                  </View>
                </View>
                {onJoinGroupCall ? (
                  <Pressable
                    onPress={() => onJoinGroupCall(groupCallInvite)}
                    accessibilityRole="button"
                    accessibilityLabel={`Join ${groupCallInvite.type === "VIDEO" ? "video" : "voice"} call`}
                    style={({ pressed }) => [
                      styles.groupCallJoinBtn,
                      { opacity: pressed ? 0.8 : 1 },
                    ]}
                  >
                    <Ionicons
                      name={groupCallInvite.type === "VIDEO" ? "videocam" : "call"}
                      size={15}
                      color="#FFFFFF"
                    />
                    <Text style={styles.groupCallJoinText}>Join call</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : effectiveList ? (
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
              <Text style={[styles.messageText, { color: bubbleTextColor }]}>
                {displayMessageText}
              </Text>
            ) : null}
            {sharedEventId ? (
              <ChatEventCard eventId={sharedEventId} onPrimary={own} />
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
            <View style={styles.meta}>
              {message.editedAt ? (
                <Text
                  style={[styles.timestamp, { color: bubbleMetaColor }]}
                >
                  edited
                </Text>
              ) : null}
              <Text
                style={[
                  styles.timestamp,
                  {
                    color: bubbleMetaColor,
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
                      ? colors.outgoingReceipt
                      : bubbleMetaColor
                  }
                />
              ) : null}
            </View>
            </Pressable>
            <MessageReactions
              reactions={message.deleted ? [] : message.reactions}
              viewerId={yourUserId}
              align={own ? "right" : "left"}
              onPress={showActions}
            />
          </View>
        </View>
      </ReanimatedSwipeable>
    </View>
  );
}

export default function ConversationScreen() {
  const { id, messageId, openSearch, openAddMembers } = useLocalSearchParams<{
    id: string;
    messageId?: string;
    openSearch?: string;
    openAddMembers?: string;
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
  const groupCallButton = useRef<ComponentRef<typeof View>>(null);
  const jumpRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpAttempts = useRef(0);
  const nearBottom = useRef(true);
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
      if (sentAt) setFloatingDate(dayLabel(sentAt));
    },
  ).current;
  const showFloatingDateBriefly = useCallback(() => {
    setFloatingDateVisible(true);
    if (floatingDateTimer.current) clearTimeout(floatingDateTimer.current);
    floatingDateTimer.current = setTimeout(() => {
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
  const [pendingMediaItems, setPendingMediaItems] = useState<PreviewMediaItem[]>([]);
  const [sendingPreviewMedia, setSendingPreviewMedia] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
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
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const [focusedMessageId, setFocusedMessageId] = useState(messageId);
  const [listSheetState, setListSheetState] = useState<{
    listId: string;
    mode: "view" | "add" | "edit" | "pay" | "verify";
    entry?: ChatListEntry | null;
  } | null>(null);
  const [createListOpen, setCreateListOpen] = useState(false);
  const [editingListSettings, setEditingListSettings] =
    useState<ResolvedChatList | null>(null);
  const [editingListFocus, setEditingListFocus] = useState<
    "general" | "payment"
  >("general");
  const [groupMembers, setGroupMembers] = useState<ChatGroupMember[]>([]);
  const [listBannerDismissedId, setListBannerDismissedId] = useState<string | null>(null);
  const [listBusy, setListBusy] = useState(false);

  useEffect(() => {
    if (!id || !isGroupChat) return;
    let active = true;
    void chat
      .refreshGroup(id)
      .then((res) => {
        if (active && Array.isArray(res?.members)) {
          setGroupMembers(res.members);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [chat, id, isGroupChat, listSheetState, createListOpen]);

  const {
    listsByMessageId,
    listsById,
    latestActiveList,
    visibleMessages,
  } = useMemo(() => resolveChatLists(allMessages), [allMessages]);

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
    if (openAddMembers && isGroupChat) {
      setSelectedNewMembers([]);
      setAddMembersError(null);
      setAddMembersOpen(true);
    }
  }, [openAddMembers, isGroupChat]);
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
  const activityHint = id ? chat.getActivityHint(id, isGroupChat) : null;
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Emit live "typing" activity when typing in 1-on-1 or group chats, auto-stopping after idle.
  useEffect(() => {
    if (!id || recordingActive || contact?.blocked) return;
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
  }, [composer, contact?.blocked, editing, id, recordingActive, setChatActivity]);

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
            ? {
                id: reply.id,
                text: chatMessagePreview(reply),
                direction: reply.direction,
              }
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

  async function sendPendingMedia(caption: string) {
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
        await chat.sendMessage(id, i === 0 ? caption : "", {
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

  const activeGroupCallInvite = useMemo(() => {
    if (!messages.length) return null;
    const recent = findRecentGroupCallInvite(
      messages.map((m) => ({
        id: m.id,
        text: m.text,
        createdAt: m.sentAt,
        deleted: m.deleted,
        senderName: m.senderName,
      })),
    );
    if (!recent) return null;
    if (callActions.call?.roomName === recent.roomName) return null;
    return recent;
  }, [messages, callActions.call?.roomName]);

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

  const selectedList = selected
    ? listsByMessageId[selected.id] ?? selected.list
    : undefined;
  const selectedCopyableText = selected
    ? selectedList
      ? formatChatListSummaryText(selectedList)
      : stripChatListTags(selected.text)
    : "";
  const messageActions: ChatAction[] = selected
    ? [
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
            setEditing(null);
            setTimeout(() => input.current?.focus(), 60);
          },
        },
        ...(selectedCopyableText
          ? [
              {
                label: selectedList ? "Copy list summary" : "Copy text",
                icon: "copy-outline" as const,
                onPress: () =>
                  void run(async () => {
                    await Clipboard.setStringAsync(selectedCopyableText);
                    setNotice(selectedList ? "List summary copied" : "Message copied");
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
        selected.text &&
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
                  setComposer(selected.text);
                  setTimeout(() => input.current?.focus(), 60);
                },
              },
            ]
          : []),
        ...(selected.direction === "outgoing" &&
        !chat.isDemoMode &&
        canDeleteForEveryone(selected.sentAt)
          ? [
              {
                label: (() => {
                  const left = formatRemainingTimeWindow(
                    selected.sentAt,
                    DELETE_FOR_EVERYONE_WINDOW_MS,
                  );
                  return left
                    ? `Delete for everyone (${left})`
                    : "Delete for everyone";
                })(),
                icon: "trash-outline" as const,
                destructive: true,
                onPress: () =>
                  setConfirm({
                    title: "Delete for everyone?",
                    description:
                      "This permanently deletes the message for everyone in the chat.",
                    action: () => chat.deleteMessage(id, selected.id),
                  }),
              },
            ]
          : []),
        {
          label: "Delete for me",
          icon: "eye-off-outline" as const,
          destructive: true,
          onPress: () =>
            setConfirm({
              title: "Delete for you?",
              description:
                "This removes the message from your chat on this device only.",
              action: () =>
                chat.isDemoMode
                  ? chat.deleteMessage(id, selected.id)
                  : chat.deleteMessageForMe(id, selected.id),
            }),
        },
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
              {activityHint && !contact.blocked ? (
                <View style={styles.headerActivityRow}>
                  {activityHint.kind === "recording" ? (
                    <Ionicons
                      name="mic"
                      size={12}
                      color={colors.primary}
                    />
                  ) : null}
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.smallText,
                      { color: colors.primary, fontFamily: "Inter_600SemiBold" },
                    ]}
                  >
                    {activityHint.label}
                  </Text>
                </View>
              ) : (
                <Text
                  numberOfLines={1}
                  style={[styles.smallText, { color: colors.mutedForeground }]}
                >
                  {isGroupChat
                    ? `${conversation.memberCount ?? contact.memberCount ?? 2} members`
                    : contact.blocked
                      ? chat.isDemoMode
                        ? "Blocked on this device"
                        : "Blocked"
                      : chat.isDemoMode
                        ? contact.isOnline
                          ? "Online · demo"
                          : "Offline · demo"
                        : contact.isOnline === undefined
                          ? "On Eventis"
                          : contact.isOnline
                            ? "Online"
                            : "Offline"}
                </Text>
              )}
            </View>
          </Pressable>
          <View
            style={[
              styles.callPillBar,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.border,
              },
            ]}
          >
            <Pressable
              onPress={() => startCall("VIDEO")}
              accessibilityRole="button"
              accessibilityLabel={`Video call ${contactDisplayName}`}
              style={({ pressed }) => [
                styles.callPillBtn,
                pressed && { opacity: 0.65 },
              ]}
            >
              <Ionicons
                name="videocam-outline"
                size={20}
                color={colors.foreground}
              />
            </Pressable>
            <View
              style={[
                styles.callPillDivider,
                { backgroundColor: colors.border },
              ]}
            />
            <Pressable
              onPress={() => startCall("VOICE")}
              accessibilityRole="button"
              accessibilityLabel={`Audio call ${contactDisplayName}`}
              style={({ pressed }) => [
                styles.callPillBtn,
                pressed && { opacity: 0.65 },
              ]}
            >
              <Ionicons
                name="call-outline"
                size={18}
                color={colors.foreground}
              />
            </Pressable>
          </View>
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
        {latestActiveList && listBannerDismissedId !== latestActiveList.id ? (
          <View
            style={[
              styles.activeListBanner,
              {
                backgroundColor: colors.card,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <Pressable
              onPress={() => handleOpenListSheet(latestActiveList, { mode: "view" })}
              style={styles.activeListBannerMain}
              accessibilityRole="button"
              accessibilityLabel={`Open active list ${latestActiveList.title}`}
            >
              <View
                style={[
                  styles.activeListBannerIcon,
                  { backgroundColor: `${colors.primary}18` },
                ]}
              >
                <Ionicons
                  name={
                    latestActiveList.mode === "contribution"
                      ? "wallet-outline"
                      : latestActiveList.mode === "attendance"
                        ? "people-outline"
                        : "checkbox-outline"
                  }
                  size={15}
                  color={colors.primary}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  style={[styles.activeListBannerTitle, { color: colors.foreground }]}
                >
                  {latestActiveList.title}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.activeListBannerSub, { color: colors.mutedForeground }]}
                >
                  {latestActiveList.mode === "contribution"
                    ? `${formatListAmount(latestActiveList.totalCollected, latestActiveList.currency) || `0 ${latestActiveList.currency}`} collected${latestActiveList.remainingBalance > 0 ? ` · ${formatListAmount(latestActiveList.remainingBalance, latestActiveList.currency)} left` : ""} · ${latestActiveList.paidCount} paid`
                    : `${latestActiveList.paidCount} ${statusLabelForMode(latestActiveList.mode, "paid").toLowerCase()} · ${latestActiveList.pendingCount} ${statusLabelForMode(latestActiveList.mode, "pending").toLowerCase()}`}
                </Text>
              </View>
              <View
                style={[
                  styles.activeListBannerPill,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text style={styles.activeListBannerPillText}>Open</Text>
              </View>
            </Pressable>
            <Pressable
              onPress={() => setListBannerDismissedId(latestActiveList.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Hide active list banner"
              style={styles.activeListBannerClose}
            >
              <Ionicons name="close" size={16} color={colors.mutedForeground} />
            </Pressable>
          </View>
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
          <View style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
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
                    setEmojiOpen(false);
                    setAttachOpen(false);
                    setQuickReplyOpen(false);
                    setReply(message);
                    setEditing(null);
                    setTimeout(() => input.current?.focus(), 60);
                  }}
                  onActions={message => {
                    if (message.status !== "pending") setSelected(message);
                  }}
                  onImage={setImagePreview}
                  loadAttachment={chat.loadAttachment}
                  onCallBack={startCall}
                  onJoinGroupCall={joinGroupCallInvite}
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
                />
              )}
              ListFooterComponent={
                <View style={styles.encryptionHeaderWrap}>
                  <View
                    style={[
                      styles.encryptionCard,
                      {
                        backgroundColor: colors.encryptionBg,
                        borderColor: colors.isDark
                          ? "rgba(0, 163, 255, 0.22)"
                          : "rgba(2, 132, 199, 0.20)",
                      },
                    ]}
                  >
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={12}
                      color={colors.encryptionIcon}
                      style={{ marginTop: 2 }}
                    />
                    <Text
                      style={[
                        styles.encryptionCardText,
                        { color: colors.encryptionText },
                      ]}
                    >
                      Messages are private between you and this chat. Eventis may review them if they are reported.
                    </Text>
                  </View>
                </View>
              }
              contentContainerStyle={[
                styles.messages,
                { justifyContent: "flex-end" },
              ]}
              automaticallyAdjustContentInsets={false}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              viewabilityConfig={viewabilityConfig}
              onViewableItemsChanged={onViewableItemsChanged}
              onScrollBeginDrag={showFloatingDateBriefly}
              onMomentumScrollBegin={showFloatingDateBriefly}
              onScroll={(event) => {
                nearBottom.current = event.nativeEvent.contentOffset.y < 120;
                setShowLatest(!nearBottom.current);
                if (event.nativeEvent.contentOffset.y > 24) {
                  showFloatingDateBriefly();
                }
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
            {floatingDateVisible && floatingDate && messages.length > 0 ? (
              <View pointerEvents="none" style={styles.floatingDateWrap}>
                <View
                  style={[
                    styles.dayPill,
                    styles.floatingDatePill,
                    {
                      backgroundColor: colors.datePillBg,
                      borderColor: colors.isDark ? colors.border : "rgba(0,0,0,0.08)",
                    },
                  ]}
                >
                  <Text style={[styles.dayText, { color: colors.datePillText }]}>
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
                  backgroundColor: colors.card,
                  borderColor: colors.border,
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
          {activityHint && !contact.blocked ? (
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
                name={
                  activityHint.kind === "recording"
                    ? "mic"
                    : "ellipsis-horizontal"
                }
                size={14}
                color={colors.primary}
              />
              <Text
                numberOfLines={1}
                style={[styles.liveActivityText, { color: colors.foreground }]}
              >
                {activityHint.label}
              </Text>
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
                accessibilityLabel={
                  attachOpen ? "Switch to keyboard" : "Add an attachment"
                }
                style={styles.composerPlusButton}
              >
                <View
                  style={[
                    styles.composerPlusCircle,
                    {
                      backgroundColor: attachOpen
                        ? colors.primary
                        : colors.secondary,
                    },
                  ]}
                >
                  {attachOpen ? (
                    <MaterialCommunityIcons
                      name="keyboard-outline"
                      size={22}
                      color={busy || editing ? colors.disabled : "#FFFFFF"}
                    />
                  ) : (
                    <Ionicons
                      name="add"
                      size={24}
                      color={busy || editing ? colors.disabled : colors.primary}
                    />
                  )}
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
                    if (emojiOpen) setEmojiOpen(false);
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
          <WhatsAppAttachmentDrawer
            visible={attachOpen}
            allowVideos={!chat.isDemoMode}
            maxSelection={chat.isDemoMode ? 1 : 8}
            onOpenCamera={() => void takePhoto()}
            onOpenFullGallery={() => void pickPhoto(false)}
            onSwitchToKeyboard={() => {
              setAttachOpen(false);
              setTimeout(() => input.current?.focus(), 60);
            }}
            onConfirmAssets={(items) => setPendingMediaItems(items)}
            onClose={() => setAttachOpen(false)}
            actions={[
              {
                label: "Photos",
                icon: "images" as const,
                iconColor: "#FFFFFF",
                iconBg: colors.primary,
                onPress: () => void pickPhoto(false),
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
                iconBg: "#F59E0B",
                onPress: () =>
                  router.push({
                    pathname: "/chat/share-event",
                    params: { conversationId: id },
                  } as never),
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
                label: "List",
                icon: "checkbox" as const,
                iconColor: "#FFFFFF",
                iconBg: "#14B8A6",
                onPress: () => {
                  setAttachOpen(false);
                  setCreateListOpen(true);
                },
              },
              {
                label: "Quick Reply",
                icon: "flash" as const,
                iconColor: "#FFFFFF",
                iconBg: "#0EA5E9",
                onPress: () => toggleQuickReplies(),
              },
              {
                label: "Audio",
                icon: "mic" as const,
                iconColor: "#FFFFFF",
                iconBg: "#F97316",
                onPress: () => void startVoiceRecording(),
              },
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
            onSend={(captionText) => void sendPendingMedia(captionText)}
            onClose={() => {
              if (!sendingPreviewMedia) setPendingMediaItems([]);
            }}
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
        title={
          selected && selected.status !== "pending" && !selected.deleted
            ? undefined
            : "Message"
        }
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
                ...(conversation.inviteCode
                  ? [
                      {
                        label: "Copy invite code",
                        icon: "copy-outline" as const,
                        onPress: () =>
                          void run(async () => {
                            await Clipboard.setStringAsync(conversation.inviteCode!);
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

            <FlatList
              data={addMembersPickerContacts}
              keyExtractor={(c) => c.id}
              style={{ maxHeight: 260, marginVertical: 6 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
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
                        <Ionicons name="checkmark" size={14} color="#FFFFFF" />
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
  callPillBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 3,
    height: 36,
    marginRight: 4,
  },
  callPillBtn: {
    width: 38,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  callPillDivider: {
    width: StyleSheet.hairlineWidth,
    height: 18,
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
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  activeListBannerMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  activeListBannerIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  activeListBannerTitle: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  activeListBannerSub: {
    fontSize: 11.5,
    fontFamily: "Inter_500Medium",
    marginTop: 1,
  },
  activeListBannerPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  activeListBannerPillText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  activeListBannerClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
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
    maxWidth: "82%",
  },
  bubble: {
    maxWidth: "100%",
    minWidth: 78,
    borderRadius: 15,
    paddingHorizontal: 11,
    paddingTop: 7,
    paddingBottom: 5,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  messageText: {
    fontFamily: "Inter_400Regular",
    fontSize: 15,
    lineHeight: 21,
    flexShrink: 1,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 3,
  },
  timestamp: { fontSize: 10.5, fontVariant: ["tabular-nums"] },
  day: { alignItems: "center", marginTop: 14, marginBottom: 8 },
  dayPill: {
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
  dayText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11.5,
  },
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
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: 10,
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
    minWidth: 196,
  },
  storyReplyBody: {
    flex: 1,
    gap: 3,
  },
  storyReplyHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  storyReplyTag: {
    flexShrink: 1,
    fontSize: 11.5,
    fontFamily: "Inter_600SemiBold",
  },
  storyReplyExcerpt: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Inter_400Regular",
  },
  storyThumbPress: {
    position: "relative",
    width: 48,
    height: 64,
    borderRadius: 8,
    overflow: "hidden",
  },
  storyReplyThumb: {
    width: 48,
    height: 64,
    borderRadius: 8,
  },
  storyThumbPlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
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
  callCardCopy: {
    flex: 1,
    gap: 2,
  },
  callSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  encryptionHeaderWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 4,
    paddingBottom: 10,
    paddingHorizontal: 18,
  },
  encryptionCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 360,
  },
  encryptionCardText: {
    flex: 1,
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    lineHeight: 16,
    textAlign: "center",
  },
  ongoingCallBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#15803D",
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
});
