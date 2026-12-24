import { useRequireAccount } from "@/context/AccountPromptContext";
import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import type { fetchHomeEventPage } from "@/services/eventApi";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "@/utils/haptics";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Event } from "@/constants/events";
import { BlurredSheetModal, BlurredSheetSurface } from "@/components/BlurredSheet";
import { EventisCommentIcon } from "@/components/icons/EventisActionIcons";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useChatOptional } from "@/context/ChatContext";
import { useStoriesOptional } from "@/context/StoriesContext";
import { useColors } from "@/hooks/useColors";
import { hapticRefreshDone, hapticRefreshStart } from "@/utils/haptics";
import {
  COMMENTS_PAGE_SIZE,
  commentAuthor,
  createEventComment,
  deleteEventComment,
  getEventInteractions,
  listEventComments,
  resolveCommentAvatarUrl,
  setCommentLike,
  setEventLike,
  updateEventComment,
  type CommentViewerIdentity,
  type EventComment,
} from "@/services/eventInteractionService";

const COMMENT_LIKES_STORAGE_KEY = "@eventis_liked_comment_ids";
const QUICK_EMOJIS = ["🔥", "👏", "😍", "🙌", "🎉", "❤️"] as const;
const MAX_COMMENT_LENGTH = 2000;

interface CachedCommentsState {
  items: EventComment[];
  page: number;
  total: number;
}

interface CommentThread {
  root: EventComment;
  replies: EventComment[];
}

const memoize: <T>(component: T) => T =
  typeof React.memo === "function" ? (React.memo as <T>(component: T) => T) : (component) => component;

function CommentPhoto({
  name,
  photo,
  size = 36,
}: {
  name: string;
  photo?: string | null;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const colors = useColors();

  useEffect(() => {
    setFailed(false);
  }, [photo]);

  const radius = size / 2;
  if (photo && !failed) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          overflow: "hidden",
          backgroundColor: colors.secondary,
        }}
      >
        <Image
          source={{ uri: photo }}
          style={{ width: size, height: size, borderRadius: radius }}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </View>
    );
  }
  return (
    <View
      style={[
        styles.avatarFallback,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: "rgba(245, 184, 46, 0.16)",
          borderColor: "rgba(245, 184, 46, 0.30)",
        },
      ]}
    >
      <Text style={[styles.avatarInitial, { fontSize: Math.max(12, Math.round(size * 0.4)), color: colors.primary }]}>
        {(name.trim().slice(0, 1) || "E").toUpperCase()}
      </Text>
    </View>
  );
}

function formatCommentDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = Date.now();
  const diffSec = Math.floor((now - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function renderFormattedBody(body: string, textColor: string, accentColor: string) {
  const parts = body.split(/(@[A-Za-z0-9_.-]+)/g);
  return (
    <Text style={[styles.commentText, { color: textColor }]}>
      {parts.map((part, index) =>
        part.startsWith("@") && part.length > 1 ? (
          <Text key={index} style={[styles.mentionText, { color: accentColor }]}>
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}

function CommentSkeletonList() {
  return (
    <View style={styles.skeletonWrap}>
      {[0, 1, 2, 3].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <View style={styles.skeletonAvatar} />
          <View style={styles.skeletonCopy}>
            <View style={[styles.skeletonBar, { width: row % 2 === 0 ? "38%" : "46%" }]} />
            <View style={[styles.skeletonBar, { width: row % 2 === 0 ? "90%" : "76%", height: 11 }]} />
            <View style={[styles.skeletonBar, { width: "30%", height: 9 }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

interface CommentItemRowProps {
  comment: EventComment;
  event: Pick<Event, "ownerId" | "organizer" | "organizerAvatarUrl">;
  viewer?: CommentViewerIdentity | null;
  resolveFallbackPhoto?: (userId: string, authorName?: string) => string | undefined;
  userId?: string;
  isReply?: boolean;
  isLiked: boolean;
  likeCount: number;
  confirmingDelete: boolean;
  disabledActions: boolean;
  onReply: (comment: EventComment, authorName: string, rootId: string) => void;
  onEdit: (comment: EventComment) => void;
  onRequestDelete: (commentId: string | null) => void;
  onConfirmDelete: (comment: EventComment) => void;
  onToggleLike: (comment: EventComment) => void;
  onRetryFailed: (comment: EventComment) => void;
  onDismissFailed: (commentId: string) => void;
  rootId: string;
}

const CommentItemRow = memoize(function CommentItemRow({
  comment,
  event,
  viewer,
  resolveFallbackPhoto,
  userId,
  isReply = false,
  isLiked,
  likeCount,
  confirmingDelete,
  disabledActions,
  onReply,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onToggleLike,
  onRetryFailed,
  onDismissFailed,
  rootId,
}: CommentItemRowProps) {
  const colors = useColors();
  const { name, photo } = commentAuthor(comment, event, viewer, resolveFallbackPhoto);
  const isHost = comment.userId === event.ownerId;
  const isAuthor = Boolean(userId && userId === comment.userId);
  const canDelete = Boolean(userId && (userId === comment.userId || userId === event.ownerId));
  const isSending = comment.optimistic === "sending";
  const isFailed = comment.optimistic === "failed";

  return (
    <View style={[styles.commentRow, isReply && styles.replyRow, isSending && styles.sendingRow]}>
      <CommentPhoto name={name} photo={photo} size={isReply ? 28 : 36} />

      <View style={styles.commentContent}>
        <View style={styles.authorLine}>
          <Text numberOfLines={1} style={[styles.username, { color: colors.foreground }]}>
            {name}
          </Text>
          {isHost ? (
            <View style={[styles.hostBadge, { backgroundColor: "rgba(245, 184, 46, 0.16)", borderColor: "rgba(245, 184, 46, 0.35)" }]}>
              <Text style={[styles.hostBadgeText, { color: colors.primary }]}>Host</Text>
            </View>
          ) : null}
          <Text style={[styles.timestamp, { color: colors.mutedForeground }]}>
            {isSending ? "Sending…" : isFailed ? "Failed" : formatCommentDate(comment.createdAt)}
          </Text>
        </View>

        {renderFormattedBody(comment.body, colors.foreground, colors.primary)}

        {isFailed ? (
          <View style={styles.failedActionsRow}>
            <Pressable
              onPress={() => onRetryFailed(comment)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Retry posting comment"
              style={[styles.failedChip, { backgroundColor: "rgba(245, 184, 46, 0.16)" }]}
            >
              <Ionicons name="refresh" size={12} color={colors.primary} />
              <Text style={[styles.failedChipText, { color: colors.primary }]}>Tap to retry</Text>
            </Pressable>
            <Pressable
              onPress={() => onDismissFailed(comment.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Dismiss failed comment"
            >
              <Text style={[styles.metaActionText, { color: colors.mutedForeground }]}>Dismiss</Text>
            </Pressable>
          </View>
        ) : !isSending ? (
          <View style={styles.commentMetaRow}>
            <Pressable
              onPress={() => onReply(comment, name, rootId)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Reply to ${name}`}
            >
              <Text style={[styles.metaActionText, { color: colors.mutedForeground }]}>Reply</Text>
            </Pressable>

            {isAuthor ? (
              <Pressable
                disabled={disabledActions}
                onPress={() => onEdit(comment)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Edit comment"
              >
                <Text style={[styles.metaActionText, { color: colors.mutedForeground }]}>Edit</Text>
              </Pressable>
            ) : null}

            {canDelete ? (
              confirmingDelete ? (
                <View style={styles.confirmDeleteRow}>
                  <Pressable
                    disabled={disabledActions}
                    onPress={() => onConfirmDelete(comment)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Confirm delete comment"
                    style={styles.confirmDeletePill}
                  >
                    <Text style={styles.confirmDeleteText}>Delete</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onRequestDelete(null)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel delete comment"
                  >
                    <Text style={[styles.metaActionText, { color: colors.mutedForeground }]}>Cancel</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  disabled={disabledActions}
                  onPress={() => onRequestDelete(comment.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Delete comment"
                >
                  <Ionicons name="trash-outline" size={13.5} color={colors.mutedForeground} />
                </Pressable>
              )
            ) : null}
          </View>
        ) : null}
      </View>

      {!isSending && !isFailed ? (
        <Pressable
          onPress={() => onToggleLike(comment)}
          hitSlop={10}
          style={styles.commentLikeBtn}
          accessibilityRole="button"
          accessibilityLabel={isLiked ? "Unlike comment" : "Like comment"}
          accessibilityState={{ selected: isLiked }}
        >
          <Ionicons
            name={isLiked ? "heart" : "heart-outline"}
            size={16}
            color={isLiked ? colors.primary : colors.mutedForeground}
          />
          {likeCount > 0 ? (
            <Text
              style={[
                styles.commentLikeCount,
                { color: isLiked ? colors.primary : colors.mutedForeground },
              ]}
            >
              {likeCount}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
});

export function EventInteractions({
  event,
  viewer,
  onCommentCount,
  doubleTapLikeSignal = 0,
}: {
  event: Event;
  viewer?: CommentViewerIdentity | null;
  onCommentCount?: (count: number) => void;
  doubleTapLikeSignal?: number;
}) {
  const { id: eventId, ownerId } = event;
  const userId = viewer?.id;
  const requireAccount = useRequireAccount();
  const queryClient = useQueryClient();
  const chat = useChatOptional();
  const stories = useStoriesOptional();

  const resolveFallbackPhoto = useCallback(
    (targetUserId: string, authorName?: string): string | undefined => {
      if (targetUserId) {
        const contactAvatar = chat?.getContact(targetUserId)?.avatarUrl;
        if (contactAvatar?.trim()) return resolveCommentAvatarUrl(contactAvatar);
        const byStoryId = stories?.collections.find((c) => c.id === targetUserId)?.organizerAvatar;
        if (byStoryId?.trim()) return resolveCommentAvatarUrl(byStoryId);
      }
      const normalized = authorName?.trim().toLowerCase();
      if (normalized && stories?.collections.length) {
        const byStoryName = stories.collections.find(
          (c) => c.organizerName.trim().toLowerCase() === normalized,
        )?.organizerAvatar;
        if (byStoryName?.trim()) return resolveCommentAvatarUrl(byStoryName);
      }
      return undefined;
    },
    [chat, stories?.collections],
  );

  const effectiveEvent = useMemo(() => {
    const direct = resolveCommentAvatarUrl(event.organizerAvatarUrl);
    if (direct) {
      return direct === event.organizerAvatarUrl
        ? event
        : { ...event, organizerAvatarUrl: direct };
    }
    const ownHostPhoto =
      viewer && ownerId && viewer.id === ownerId
        ? resolveCommentAvatarUrl(viewer.organisation?.logoUrl || viewer.avatarUrl)
        : undefined;
    const storyMatch = stories?.collections.find(
      (c) =>
        (event.organisationId && c.id === event.organisationId) ||
        (ownerId && c.id === ownerId) ||
        c.organizerName.trim().toLowerCase() === event.organizer.trim().toLowerCase(),
    )?.organizerAvatar;
    const contactMatch = ownerId ? chat?.getContact(ownerId)?.avatarUrl : undefined;
    const resolved =
      ownHostPhoto ||
      resolveCommentAvatarUrl(storyMatch) ||
      resolveCommentAvatarUrl(contactMatch);
    return resolved ? { ...event, organizerAvatarUrl: resolved } : event;
  }, [chat, event, ownerId, stories?.collections, viewer]);

  const composerPhoto = useMemo(() => {
    const isHostViewer = Boolean(viewer?.id && ownerId && viewer.id === ownerId);
    return resolveCommentAvatarUrl(
      (isHostViewer ? effectiveEvent.organizerAvatarUrl : undefined) ||
        viewer?.avatarUrl ||
        viewer?.organisation?.logoUrl,
    );
  }, [effectiveEvent.organizerAvatarUrl, ownerId, viewer]);

  const commentsCacheKey = useMemo(() => ["event-comments", eventId] as const, [eventId]);

  const updateFeedCounts = useCallback(
    (changes: Partial<NonNullable<Event["interactions"]>>) => {
      queryClient.setQueriesData<InfiniteData<Awaited<ReturnType<typeof fetchHomeEventPage>>>>(
        { queryKey: ["home-events", userId] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((item) =>
                item.id === eventId && item.interactions
                  ? { ...item, interactions: { ...item.interactions, ...changes } }
                  : item,
              ),
            })),
          },
      );
    },
    [queryClient, userId, eventId],
  );

  const writeCommentsCache = useCallback(
    (next: CachedCommentsState) => {
      queryClient.setQueryData?.(commentsCacheKey, next);
    },
    [queryClient, commentsCacheKey],
  );

  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [liked, setLiked] = useState(event.interactions?.liked ?? false);
  const [likes, setLikes] = useState(event.interactions?.likeCount ?? 0);
  const [commentsCount, setCommentsCount] = useState(event.interactions?.commentCount ?? 0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
  }, [userId]);

  const [comments, setComments] = useState<EventComment[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [commentPage, setCommentPage] = useState(0);
  const [editing, setEditing] = useState<EventComment | null>(null);
  const [replyingTo, setReplyingTo] = useState<{ id: string; rootId: string; name: string } | null>(null);
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [likedCommentIds, setLikedCommentIds] = useState<Record<string, boolean>>({});
  const [commentLikeCounts, setCommentLikeCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState("");

  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const listRef = useRef<React.ComponentRef<typeof FlatList<CommentThread>>>(null);
  const sentOnPressInAtRef = useRef(0);
  const likeRevision = useRef(0);
  const commentRevision = useRef(0);
  const commentLoadRevision = useRef(0);
  const commentsCountRef = useRef(commentsCount);
  commentsCountRef.current = commentsCount;

  // Load persisted comment likes from AsyncStorage
  useEffect(() => {
    void AsyncStorage.getItem(COMMENT_LIKES_STORAGE_KEY).then((raw) => {
      if (raw) {
        try {
          setLikedCommentIds(JSON.parse(raw));
        } catch {}
      }
    });
  }, []);

  useEffect(() => {
    let alive = true;
    const likesAtRequest = likeRevision.current;
    const commentsAtRequest = commentRevision.current;
    const result = event.interactions ? Promise.resolve(event.interactions) : getEventInteractions(eventId);
    result
      .then((summary) => {
        if (!alive) return;
        if (likesAtRequest === likeRevision.current) {
          setLiked(summary.liked);
          setLikes(summary.likeCount);
        }
        if (commentsAtRequest === commentRevision.current) {
          setCommentsCount(summary.commentCount);
          onCommentCount?.(summary.commentCount);
        }
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : "Could not load post interactions.");
      });
    return () => {
      alive = false;
    };
  }, [eventId, userId, event.interactions, onCommentCount]);

  // Group flat comments into top-level threads + replies
  const threads = useMemo<CommentThread[]>(() => {
    const byId = new Map<string, EventComment>();
    for (const item of comments) byId.set(item.id, item);

    const repliesByParent = new Map<string, EventComment[]>();
    const roots: EventComment[] = [];

    for (const item of comments) {
      const parentId = item.parentId ?? undefined;
      if (parentId && byId.has(parentId)) {
        const list = repliesByParent.get(parentId) ?? [];
        list.push(item);
        repliesByParent.set(parentId, list);
      } else {
        roots.push(item);
      }
    }

    return roots.map((root) => ({
      root,
      replies: repliesByParent.get(root.id) ?? [],
    }));
  }, [comments]);

  const hasMore = commentPage > 0 && comments.filter((c) => !c.optimistic).length < commentsCount;

  const syncServerLikesFromItems = useCallback((items: EventComment[]) => {
    setCommentLikeCounts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of items) {
        if (typeof item.likeCount === "number" && next[item.id] !== item.likeCount) {
          next[item.id] = item.likeCount;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setLikedCommentIds((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of items) {
        if (typeof item.liked === "boolean" && next[item.id] !== item.liked) {
          next[item.id] = item.liked;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const triggerLike = useCallback(
    async (forceLikeOnly = false) => {
      if (!requireAccount("like")) return;
      if (busy) return;
      if (forceLikeOnly && liked) return;
      likeRevision.current += 1;
      const wasLiked = liked;
      const nextLiked = forceLikeOnly ? true : !wasLiked;
      setLiked(nextLiked);
      setLikes((count) => Math.max(0, count + (nextLiked ? 1 : -1)));
      setBusy(true);
      setError("");
      if (Platform.OS !== "web") {
        void Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle?.Light)?.catch(() => {});
      }
      try {
        const result = await setEventLike(eventId, nextLiked);
        setLiked(result.liked);
        setLikes(result.likeCount);
        updateFeedCounts({ liked: result.liked, likeCount: result.likeCount });
      } catch (cause) {
        setLiked(wasLiked);
        setLikes((count) => Math.max(0, count + (nextLiked ? -1 : 1)));
        setError(cause instanceof Error ? `Like failed: ${cause.message}` : "Could not update your like. Try again.");
      } finally {
        setBusy(false);
      }
    },
    [busy, eventId, liked, requireAccount, updateFeedCounts],
  );

  const onLike = async (pressEvent: GestureResponderEvent) => {
    pressEvent.stopPropagation();
    await triggerLike(false);
  };

  const lastDoubleTapSignalRef = useRef(doubleTapLikeSignal);
  useEffect(() => {
    if (doubleTapLikeSignal > lastDoubleTapSignalRef.current) {
      lastDoubleTapSignalRef.current = doubleTapLikeSignal;
      void triggerLike(true);
    }
  }, [doubleTapLikeSignal, triggerLike]);

  const loadComments = useCallback(
    async (pageNumber: number, options?: { silent?: boolean; isRefresh?: boolean }) => {
      commentRevision.current += 1;
      const revision = ++commentLoadRevision.current;
      setError("");
      if (options?.isRefresh) {
        setRefreshing(true);
      } else if (pageNumber > 1) {
        setLoadingMore(true);
      } else if (!options?.silent) {
        setLoadingComments(true);
      }

      try {
        const page = await listEventComments(eventId, pageNumber, COMMENTS_PAGE_SIZE);
        if (revision !== commentLoadRevision.current) return;

        syncServerLikesFromItems(page.items);
        setComments((existing) => {
          const pendingLocal = existing.filter((item) => item.optimistic);
          let merged: EventComment[];
          if (pageNumber === 1) {
            const serverIds = new Set(page.items.map((item) => item.id));
            merged = [...page.items, ...pendingLocal.filter((item) => !serverIds.has(item.id))];
          } else {
            const ids = new Set(existing.map((item) => item.id));
            merged = [...existing, ...page.items.filter((item) => !ids.has(item.id))];
          }
          writeCommentsCache({ items: merged, page: pageNumber, total: page.total });
          return merged;
        });

        updateFeedCounts({ commentCount: page.total });
        setCommentPage(pageNumber);
        setCommentsCount(page.total);
        onCommentCount?.(page.total);
      } catch (cause) {
        if (revision === commentLoadRevision.current) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Comments could not be loaded. Check your connection and try again.",
          );
        }
      } finally {
        if (revision === commentLoadRevision.current) {
          setLoadingComments(false);
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [eventId, onCommentCount, syncServerLikesFromItems, updateFeedCounts, writeCommentsCache],
  );

  const showComments = (pressEvent: GestureResponderEvent) => {
    pressEvent.stopPropagation();
    if (!requireAccount("comment")) return;
    setOpen(true);
    setReplyingTo(null);
    setEditing(null);
    setConfirmDeleteId(null);
    setError("");

    const cached = queryClient.getQueryData?.<CachedCommentsState>(commentsCacheKey);
    if (cached && cached.items.length > 0) {
      setComments(cached.items);
      setCommentPage(Math.max(1, cached.page));
      setCommentsCount(cached.total);
      void loadComments(1, { silent: true });
    } else {
      setComments([]);
      setCommentPage(0);
      void loadComments(1);
    }
  };

  const closeComments = () => {
    if (busy) return;
    commentLoadRevision.current += 1;
    setLoadingComments(false);
    setLoadingMore(false);
    setRefreshing(false);
    setOpen(false);
    setEditing(null);
    setReplyingTo(null);
    setConfirmDeleteId(null);
    setText("");
    setError("");
    Keyboard.dismiss?.();
  };

  const handleCommentLike = useCallback(
    async (comment: EventComment) => {
      if (!requireAccount("like")) return;
      const commentId = comment.id;
      const wasLiked = likedCommentIds[commentId] ?? Boolean(comment.liked);
      const prevCount = commentLikeCounts[commentId] ?? (comment.likeCount ?? 0);
      const nextLiked = !wasLiked;
      const optimisticCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

      const updatedLikes = { ...likedCommentIds, [commentId]: nextLiked };
      setLikedCommentIds(updatedLikes);
      setCommentLikeCounts((prev) => ({ ...prev, [commentId]: optimisticCount }));

      if (Platform.OS !== "web") {
        void Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle?.Light)?.catch(() => {});
      }

      void AsyncStorage.setItem(COMMENT_LIKES_STORAGE_KEY, JSON.stringify(updatedLikes));

      const serverResult = await setCommentLike(commentId, nextLiked);
      if (serverResult) {
        setLikedCommentIds((prev) => {
          const synced = { ...prev, [commentId]: serverResult.liked };
          void AsyncStorage.setItem(COMMENT_LIKES_STORAGE_KEY, JSON.stringify(synced));
          return synced;
        });
        setCommentLikeCounts((prev) => ({ ...prev, [commentId]: serverResult.likeCount }));
      }
    },
    [commentLikeCounts, likedCommentIds, requireAccount],
  );

  const handleReply = useCallback((comment: EventComment, authorName: string, rootId: string) => {
    setEditing(null);
    setConfirmDeleteId(null);
    setReplyingTo({ id: comment.id, rootId, name: authorName });
    setText((prev) => (prev.startsWith(`@${authorName}`) ? prev : `@${authorName} `));
    inputRef.current?.focus();
  }, []);

  const handleEdit = useCallback((comment: EventComment) => {
    setReplyingTo(null);
    setConfirmDeleteId(null);
    setEditing(comment);
    setText(comment.body);
    setError("");
    inputRef.current?.focus();
  }, []);

  const postOptimisticComment = useCallback(
    async (body: string, parentId?: string, retryId?: string) => {
      const tempId = retryId ?? `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const optimisticComment: EventComment = {
        id: tempId,
        eventId,
        userId: userId ?? "me",
        body,
        createdAt: new Date().toISOString(),
        parentId: parentId ?? null,
        likeCount: 0,
        liked: false,
        optimistic: "sending",
        user: {
          id: userId ?? "me",
          username: viewer?.username ?? null,
          displayName: viewer?.username ?? null,
          avatarUrl: composerPhoto ?? viewer?.avatarUrl ?? viewer?.organisation?.logoUrl ?? null,
        },
      };

      if (parentId) {
        setExpandedThreads((prev) => ({ ...prev, [parentId]: true }));
      }

      setComments((items) => {
        const next = retryId
          ? items.map((item) => (item.id === retryId ? optimisticComment : item))
          : [...items, optimisticComment];
        return next;
      });

      if (!retryId) {
        const nextTotal = commentsCountRef.current + 1;
        setCommentsCount(nextTotal);
        updateFeedCounts({ commentCount: nextTotal });
        onCommentCount?.(nextTotal);
      }

      if (Platform.OS !== "web") {
        void Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle?.Light)?.catch(() => {});
      }

      try {
        const created = await createEventComment(eventId, body, parentId);
        const reconciled: EventComment = {
          ...created,
          parentId: created.parentId ?? parentId ?? null,
          user: {
            ...created.user,
            avatarUrl:
              created.user?.avatarUrl ??
              created.user?.avatar_url ??
              optimisticComment.user.avatarUrl ??
              null,
          },
        };
        setComments((items) => {
          const next = items.map((item) => (item.id === tempId ? reconciled : item));
          writeCommentsCache({ items: next, page: Math.max(1, commentPage), total: commentsCountRef.current });
          return next;
        });
      } catch (cause) {
        setComments((items) =>
          items.map((item) => (item.id === tempId ? { ...item, optimistic: "failed" } : item)),
        );
        setError(cause instanceof Error ? cause.message : "Your comment could not be posted. Tap retry.");
      }
    },
    [commentPage, composerPhoto, eventId, onCommentCount, updateFeedCounts, userId, viewer, writeCommentsCache],
  );

  const submit = async () => {
    if (!requireAccount("comment")) return;
    const body = text.trim();
    if (!body || busy) return;
    commentRevision.current += 1;
    commentLoadRevision.current += 1;
    setLoadingComments(false);
    setError("");
    setConfirmDeleteId(null);

    if (editing) {
      setBusy(true);
      try {
        const updated = await updateEventComment(editing.id, body);
        setComments((items) => {
          const next = items.map((item) => (item.id === updated.id ? { ...item, ...updated } : item));
          writeCommentsCache({ items: next, page: Math.max(1, commentPage), total: commentsCountRef.current });
          return next;
        });
        setEditing(null);
        setText("");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Your comment could not be saved. Try again.");
      } finally {
        setBusy(false);
      }
      return;
    }

    const parentId = replyingTo?.rootId;
    setText("");
    setReplyingTo(null);
    await postOptimisticComment(body, parentId);
  };

  const handleRetryFailed = useCallback(
    (failedComment: EventComment) => {
      setError("");
      void postOptimisticComment(failedComment.body, failedComment.parentId ?? undefined, failedComment.id);
    },
    [postOptimisticComment],
  );

  const handleDismissFailed = useCallback(
    (tempId: string) => {
      setComments((items) => items.filter((item) => item.id !== tempId));
      const nextTotal = Math.max(0, commentsCountRef.current - 1);
      setCommentsCount(nextTotal);
      updateFeedCounts({ commentCount: nextTotal });
      onCommentCount?.(nextTotal);
    },
    [onCommentCount, updateFeedCounts],
  );

  const confirmRemoveComment = useCallback(
    async (comment: EventComment) => {
      if (busy) return;
      commentRevision.current += 1;
      commentLoadRevision.current += 1;
      setConfirmDeleteId(null);
      setError("");

      const previousItems = comments;
      const previousCount = commentsCountRef.current;
      const removedIds = new Set<string>([comment.id]);
      for (const item of previousItems) {
        if (item.parentId === comment.id) removedIds.add(item.id);
      }

      const remaining = previousItems.filter((item) => !removedIds.has(item.id));
      const nextTotal = Math.max(0, previousCount - removedIds.size);

      setComments(remaining);
      setCommentsCount(nextTotal);
      updateFeedCounts({ commentCount: nextTotal });
      onCommentCount?.(nextTotal);
      writeCommentsCache({ items: remaining, page: Math.max(1, commentPage), total: nextTotal });

      if (editing?.id === comment.id) {
        setEditing(null);
        setText("");
      }

      try {
        await deleteEventComment(comment.id);
      } catch (cause) {
        // Rollback on failure
        setComments(previousItems);
        setCommentsCount(previousCount);
        updateFeedCounts({ commentCount: previousCount });
        onCommentCount?.(previousCount);
        writeCommentsCache({ items: previousItems, page: Math.max(1, commentPage), total: previousCount });
        setError(cause instanceof Error ? cause.message : "Could not delete this comment.");
      }
    },
    [busy, commentPage, comments, editing?.id, onCommentCount, updateFeedCounts, writeCommentsCache],
  );

  const appendEmoji = (emoji: string) => {
    setText((prev) => (prev.length + emoji.length <= MAX_COMMENT_LENGTH ? `${prev}${emoji}` : prev));
    if (Platform.OS !== "web") {
      void Haptics.selectionAsync?.()?.catch(() => {});
    }
    inputRef.current?.focus();
  };

  const triggerSubmitFromPressIn = () => {
    if (!canSend) return;
    sentOnPressInAtRef.current = Date.now();
    void submit();
  };

  const triggerSubmitFromPress = () => {
    if (Date.now() - sentOnPressInAtRef.current < 500) return;
    void submit();
  };

  const handleEndReached = useCallback(() => {
    if (!hasMore || loadingMore || loadingComments || refreshing) return;
    void loadComments(commentPage + 1);
  }, [commentPage, hasMore, loadComments, loadingComments, loadingMore, refreshing]);

  const renderThread = useCallback(
    ({ item: thread }: { item: CommentThread }) => {
      const root = thread.root;
      const isExpanded = Boolean(expandedThreads[root.id]);
      const replyCount = thread.replies.length;

      return (
        <View style={styles.threadBlock}>
          <CommentItemRow
            comment={root}
            event={effectiveEvent}
            viewer={viewer}
            resolveFallbackPhoto={resolveFallbackPhoto}
            userId={userId}
            rootId={root.id}
            isLiked={likedCommentIds[root.id] ?? Boolean(root.liked)}
            likeCount={commentLikeCounts[root.id] ?? (root.likeCount ?? 0)}
            confirmingDelete={confirmDeleteId === root.id}
            disabledActions={busy}
            onReply={handleReply}
            onEdit={handleEdit}
            onRequestDelete={setConfirmDeleteId}
            onConfirmDelete={(target) => void confirmRemoveComment(target)}
            onToggleLike={(target) => void handleCommentLike(target)}
            onRetryFailed={handleRetryFailed}
            onDismissFailed={handleDismissFailed}
          />

          {replyCount > 0 ? (
            <View style={styles.repliesSection}>
              {isExpanded ? (
                <View style={styles.repliesRail}>
                  {thread.replies.map((reply) => (
                    <CommentItemRow
                      key={reply.id}
                      comment={reply}
                      event={effectiveEvent}
                      viewer={viewer}
                      resolveFallbackPhoto={resolveFallbackPhoto}
                      userId={userId}
                      rootId={root.id}
                      isReply
                      isLiked={likedCommentIds[reply.id] ?? Boolean(reply.liked)}
                      likeCount={commentLikeCounts[reply.id] ?? (reply.likeCount ?? 0)}
                      confirmingDelete={confirmDeleteId === reply.id}
                      disabledActions={busy}
                      onReply={handleReply}
                      onEdit={handleEdit}
                      onRequestDelete={setConfirmDeleteId}
                      onConfirmDelete={(target) => void confirmRemoveComment(target)}
                      onToggleLike={(target) => void handleCommentLike(target)}
                      onRetryFailed={handleRetryFailed}
                      onDismissFailed={handleDismissFailed}
                    />
                  ))}
                </View>
              ) : null}

              <Pressable
                onPress={() =>
                  setExpandedThreads((prev) => ({ ...prev, [root.id]: !prev[root.id] }))
                }
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={isExpanded ? "Hide replies" : `View ${replyCount} ${replyCount === 1 ? "reply" : "replies"}`}
                style={styles.toggleRepliesBtn}
              >
                <View style={[styles.toggleRepliesLine, { backgroundColor: colors.border }]} />
                <Text style={[styles.toggleRepliesText, { color: colors.mutedForeground }]}>
                  {isExpanded
                    ? "Hide replies"
                    : `View ${replyCount} ${replyCount === 1 ? "reply" : "replies"}`}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      );
    },
    [
      busy,
      colors.border,
      colors.mutedForeground,
      commentLikeCounts,
      confirmDeleteId,
      confirmRemoveComment,
      effectiveEvent,
      expandedThreads,
      handleCommentLike,
      handleDismissFailed,
      handleEdit,
      handleReply,
      handleRetryFailed,
      likedCommentIds,
      resolveFallbackPhoto,
      userId,
      viewer,
    ],
  );

  const canSend = Boolean(text.trim()) && !busy;

  return (
    <>
      <View style={styles.wrapper}>
        <View style={styles.row}>
          <Pressable
            onPress={onLike}
            disabled={busy}
            style={({ pressed }) => [styles.action, pressed && styles.pressed, busy && styles.disabled]}
            accessibilityRole="button"
            accessibilityLabel={`${liked ? "Unlike" : "Like"} post`}
            accessibilityState={{ selected: liked, disabled: busy }}
          >
            <Ionicons name={liked ? "heart" : "heart-outline"} size={21} color={liked ? colors.primary : colors.foreground} />
            <Text style={[styles.count, { color: liked ? colors.primary : colors.foreground }]}>{likes}</Text>
          </Pressable>
          <Pressable
            onPress={showComments}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${commentsCount} comments`}
          >
            <EventisCommentIcon size={20} color={colors.foreground} />
            <Text style={[styles.count, { color: colors.foreground }]}>{commentsCount}</Text>
          </Pressable>
        </View>
        {error && !open ? <Text style={[styles.error, { color: colors.destructive ?? "#EF4444" }]}>{error}</Text> : null}

        <BlurredSheetModal visible={open} animationType="slide" transparent statusBarTranslucent onRequestClose={closeComments}>
          <KeyboardAvoidingView style={styles.backdrop} behavior="padding" automaticOffset={Platform.OS !== "web"}>
            <Pressable style={StyleSheet.absoluteFill} onPress={closeComments} accessibilityRole="button" accessibilityLabel="Close comments" />
            <BlurredSheetSurface style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]}>
              <View style={[styles.grabber, { backgroundColor: "rgba(255, 255, 255, 0.22)" }]} />

              {/* Flagship Header */}
              <View style={styles.heading}>
                <View style={styles.headingLeft}>
                  <Text style={[styles.title, { color: colors.foreground }]}>Comments</Text>
                  {commentsCount > 0 ? (
                    <View style={[styles.countBadge, { backgroundColor: "rgba(245, 184, 46, 0.16)" }]}>
                      <Text style={[styles.countBadgeText, { color: colors.primary }]}>{commentsCount}</Text>
                    </View>
                  ) : null}
                </View>
                <Pressable
                  onPress={closeComments}
                  accessibilityRole="button"
                  accessibilityLabel="Close comments"
                  style={({ pressed }) => [styles.closeBtn, { opacity: pressed ? 0.72 : 1 }]}
                >
                  <Ionicons name="close" size={20} color={colors.foreground} />
                </Pressable>
              </View>

              {/* Inline error banner */}
              {error ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle-outline" size={16} color="#F87171" />
                  <Text style={styles.errorBannerText}>{error}</Text>
                  {commentPage === 0 && !loadingComments ? (
                    <Pressable onPress={() => void loadComments(1)} accessibilityRole="button">
                      <Text style={[styles.errorRetryText, { color: colors.primary }]}>Retry</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {/* Virtualized Comment List */}
              {loadingComments && comments.length === 0 ? (
                <View style={styles.list}>
                  <CommentSkeletonList />
                </View>
              ) : (
                <FlatList
                  ref={listRef}
                  data={threads}
                  keyExtractor={(item) => item.root.id}
                  renderItem={renderThread}
                  style={styles.list}
                  contentContainerStyle={[
                    styles.listContent,
                    threads.length === 0 && styles.listEmptyContainer,
                  ]}
                  keyboardShouldPersistTaps="always"
                  showsVerticalScrollIndicator={false}
                  initialNumToRender={12}
                  maxToRenderPerBatch={12}
                  windowSize={7}
                  removeClippedSubviews={Platform.OS === "android"}
                  onEndReached={handleEndReached}
                  onEndReachedThreshold={0.4}
                  refreshControl={
                    <RefreshControl
                      refreshing={refreshing}
                      onRefresh={async () => {
                        hapticRefreshStart();
                        await loadComments(1, { isRefresh: true });
                        hapticRefreshDone();
                      }}
                      tintColor={colors.primary}
                      colors={[colors.primary]}
                      progressBackgroundColor="#151519"
                    />
                  }
                  ListEmptyComponent={
                    !loadingComments && !error ? (
                      <View style={styles.emptyState}>
                        <View style={styles.emptyIconWrap}>
                          <EventisCommentIcon size={26} color={colors.primary} />
                        </View>
                        <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No comments yet</Text>
                        <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                          Be the first to share your thoughts or ask the host a question.
                        </Text>
                      </View>
                    ) : undefined
                  }
                  ListFooterComponent={
                    loadingMore ? (
                      <ActivityIndicator color={colors.primary} style={styles.footerLoader} />
                    ) : hasMore ? (
                      <Pressable
                        disabled={busy || loadingMore}
                        onPress={() => void loadComments(commentPage + 1)}
                        accessibilityRole="button"
                        style={styles.loadMore}
                      >
                        <Text style={[styles.loadMoreText, { color: colors.primary }]}>Load more comments</Text>
                      </Pressable>
                    ) : undefined
                  }
                />
              )}

              {/* Replying Banner */}
              {replyingTo ? (
                <View style={styles.contextBanner}>
                  <Ionicons name="return-down-forward" size={14} color={colors.primary} />
                  <Text numberOfLines={1} style={[styles.contextBannerText, { color: colors.foreground }]}>
                    Replying to <Text style={[styles.contextAccent, { color: colors.primary }]}>@{replyingTo.name}</Text>
                  </Text>
                  <Pressable
                    onPress={() => {
                      setReplyingTo(null);
                      setText("");
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel reply"
                  >
                    <Ionicons name="close-circle" size={17} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              ) : null}

              {/* Editing Banner */}
              {editing ? (
                <View style={styles.contextBanner}>
                  <Ionicons name="create-outline" size={14} color={colors.primary} />
                  <Text style={[styles.contextBannerText, { color: colors.foreground }]}>Editing comment</Text>
                  <Pressable
                    onPress={() => {
                      setEditing(null);
                      setText("");
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel editing"
                  >
                    <Text style={[styles.contextAccent, { color: colors.primary }]}>Cancel</Text>
                  </Pressable>
                </View>
              ) : null}

              {/* Quick Emoji Bar */}
              <View style={styles.emojiBar}>
                {QUICK_EMOJIS.map((emoji) => (
                  <Pressable
                    key={emoji}
                    onPressIn={() => appendEmoji(emoji)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Insert ${emoji}`}
                    style={({ pressed }) => [styles.emojiBtn, pressed && styles.emojiBtnPressed]}
                  >
                    <Text style={styles.emojiGlyph}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>

              {/* Modern Pill Composer */}
              <View style={styles.composerRow}>
                <CommentPhoto
                  name={
                    viewer?.id && ownerId && viewer.id === ownerId && effectiveEvent.organizer
                      ? effectiveEvent.organizer
                      : viewer?.username || "You"
                  }
                  photo={composerPhoto}
                  size={34}
                />
                <View
                  style={[
                    styles.composerPill,
                    {
                      borderColor: canSend ? "rgba(245, 184, 46, 0.55)" : "rgba(255, 255, 255, 0.12)",
                    },
                  ]}
                >
                  <TextInput
                    ref={inputRef}
                    value={text}
                    onChangeText={setText}
                    placeholder={replyingTo ? `Reply to @${replyingTo.name}…` : "Add a comment…"}
                    placeholderTextColor={colors.mutedForeground}
                    multiline
                    maxLength={MAX_COMMENT_LENGTH}
                    textAlignVertical="center"
                    editable={!busy}
                    accessibilityLabel={editing ? "Edit comment text" : replyingTo ? "Reply to comment" : "Add a comment"}
                    style={[styles.input, { color: colors.foreground }]}
                  />
                  {text.length > MAX_COMMENT_LENGTH - 200 ? (
                    <Text style={styles.charCount}>{MAX_COMMENT_LENGTH - text.length}</Text>
                  ) : null}
                  <Pressable
                    onPressIn={triggerSubmitFromPressIn}
                    onPress={triggerSubmitFromPress}
                    disabled={!canSend}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel={editing ? "Save comment" : "Post comment"}
                    style={({ pressed }) => [
                      styles.sendBtn,
                      {
                        backgroundColor: canSend ? colors.primary : "rgba(255, 255, 255, 0.08)",
                        opacity: pressed && canSend ? 0.84 : 1,
                      },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={canSend ? "#141108" : colors.mutedForeground} />
                    ) : (
                      <Ionicons
                        name={editing ? "checkmark" : "arrow-up"}
                        size={19}
                        color={canSend ? "#141108" : colors.mutedForeground}
                      />
                    )}
                  </Pressable>
                </View>
              </View>
            </BlurredSheetSurface>
          </KeyboardAvoidingView>
        </BlurredSheetModal>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: "flex-start" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  action: {
    minWidth: 42,
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 5,
    paddingVertical: 6,
    borderRadius: 18,
  },
  pressed: { backgroundColor: "rgba(127,127,127,0.12)" },
  disabled: { opacity: 0.65 },
  count: { fontSize: 13, fontFamily: "Inter_600SemiBold" },

  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.52)" },
  sheet: {
    height: "84%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 999,
    marginBottom: 12,
  },
  heading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  headingLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: { fontSize: 18, fontFamily: "Inter_700Bold", letterSpacing: -0.2 },
  countBadge: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  countBadgeText: { fontSize: 12, fontFamily: "Inter_700Bold" },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    alignItems: "center",
    justifyContent: "center",
  },

  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: "rgba(239, 68, 68, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.30)",
  },
  errorBannerText: {
    flex: 1,
    color: "#FCA5A5",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  errorRetryText: {
    fontSize: 12.5,
    fontFamily: "Inter_700Bold",
  },

  list: { flex: 1 },
  listContent: { paddingTop: 8, paddingBottom: 14 },
  listEmptyContainer: { flexGrow: 1, justifyContent: "center" },

  threadBlock: { paddingVertical: 4 },
  commentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    paddingVertical: 9,
  },
  replyRow: {
    paddingVertical: 7,
    gap: 9,
  },
  sendingRow: { opacity: 0.65 },
  avatarFallback: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  avatarInitial: { fontFamily: "Inter_700Bold" },
  commentContent: { flex: 1, minWidth: 0, gap: 3 },
  authorLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  username: { fontSize: 13.5, fontFamily: "Inter_700Bold", flexShrink: 1 },
  hostBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hostBadgeText: { fontSize: 10, fontFamily: "Inter_700Bold", letterSpacing: 0.2 },
  timestamp: { fontSize: 11.5, fontFamily: "Inter_500Medium" },
  commentText: { fontSize: 14, lineHeight: 20, fontFamily: "Inter_400Regular" },
  mentionText: { fontFamily: "Inter_600SemiBold" },
  commentMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 3,
  },
  metaActionText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  confirmDeleteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  confirmDeletePill: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: "rgba(239, 68, 68, 0.18)",
  },
  confirmDeleteText: {
    color: "#F87171",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
  },
  failedActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 4,
  },
  failedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  failedChipText: { fontSize: 11.5, fontFamily: "Inter_600SemiBold" },

  commentLikeBtn: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingTop: 4,
    minWidth: 28,
    gap: 2,
  },
  commentLikeCount: { fontSize: 11, fontFamily: "Inter_600SemiBold" },

  repliesSection: {
    marginLeft: 46,
    gap: 2,
  },
  repliesRail: {
    borderLeftWidth: 1.5,
    borderLeftColor: "rgba(255, 255, 255, 0.10)",
    paddingLeft: 12,
  },
  toggleRepliesBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 5,
  },
  toggleRepliesLine: {
    width: 22,
    height: 1,
    opacity: 0.65,
  },
  toggleRepliesText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },

  skeletonWrap: { paddingTop: 12, gap: 18 },
  skeletonRow: { flexDirection: "row", alignItems: "flex-start", gap: 11 },
  skeletonAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  skeletonCopy: { flex: 1, gap: 7, paddingTop: 3 },
  skeletonBar: {
    height: 12,
    borderRadius: 6,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },

  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingVertical: 32,
    gap: 8,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(245, 184, 46, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(245, 184, 46, 0.28)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  emptyBody: {
    fontSize: 13.5,
    lineHeight: 19,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },

  footerLoader: { paddingVertical: 14 },
  loadMore: { alignItems: "center", paddingVertical: 12 },
  loadMoreText: { fontSize: 13.5, fontFamily: "Inter_600SemiBold" },

  contextBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.10)",
    marginTop: 6,
  },
  contextBannerText: { flex: 1, fontSize: 12.5, fontFamily: "Inter_500Medium" },
  contextAccent: { fontFamily: "Inter_700Bold" },

  emojiBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255, 255, 255, 0.08)",
  },
  emojiBtn: {
    flex: 1,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
  },
  emojiBtnPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  emojiGlyph: { fontSize: 20 },

  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingTop: 4,
  },
  composerPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    minHeight: 46,
    maxHeight: 112,
    paddingLeft: 14,
    paddingRight: 5,
    paddingVertical: 5,
    borderRadius: 24,
    backgroundColor: "#151519",
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 34,
    maxHeight: 96,
    fontSize: 14.5,
    fontFamily: "Inter_400Regular",
    paddingTop: Platform.OS === "ios" ? 7 : 5,
    paddingBottom: Platform.OS === "ios" ? 7 : 5,
  },
  charCount: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: "#F87171",
    paddingBottom: 9,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  error: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 4 },
});
