import { useAuth } from "@/context/AuthContext";
import { useRequireAccount } from "@/context/AccountPromptContext";
import type { AccountAction } from "@/utils/guestAccess";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "@/utils/haptics";
import { useRouter } from "expo-router";
import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  BackHandler,
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAvoidingView } from "@/components/KeyboardCompat";
import { useListedEvent } from "@/context/EventsContext";
import { useChatOptional } from "@/context/ChatContext";
import { useFindLoveChatOptional } from "@/context/FindLoveChatContext";
import { useFindLoveDemoOptional } from "@/context/FindLoveDemoContext";
import { StoryCanvas } from "@/components/StoryCanvas";
import { StoryVideo } from "@/components/StoryVideo";
import { StoryAvatar } from "@/components/StoryAvatar";
import {
  getLikedStories,
  isStoryAvailable,
  isStoryLikedCached,
  persistStoryLike,
  storyKey,
  type PublishedStory,
  type StoryCollection,
} from "@/services/storyService";
import { describeStatusError, fetchStatusViewers, type StatusViewer } from "@/services/statusService";
import { resolveStoryIndex } from "@/utils/storyPlayback";
import { useAnalytics } from "@/context/AnalyticsContext";
import type { AnalyticsType } from "@/services/analyticsService";

type Props = {
  session: { ids: string[]; index: number }; collections: StoryCollection[]; ownId?: string;
  onViewed: (story: PublishedStory) => void; onClose: () => void;
  onDelete: (story: PublishedStory) => Promise<void>;
};
export function StoryViewer({ session, collections, ownId, onViewed, onClose, onDelete }: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(session.index);
  const [replay, setReplay] = useState(0);
  const closeRequest = useRef<(() => void) | null>(null);
  const items = useMemo(() => new Map(collections.flatMap((group) => group.items.map((item) => [storyKey(item), item] as const))), [collections]);
  const available = new Set(items.keys());
  const resolved = resolveStoryIndex(session.ids, available, index);
  const story = resolved < 0 ? undefined : items.get(session.ids[resolved]);
  const group = collections.find((item) => item.id === (story?.organisationId ?? story?.ownerId));
  const next = useCallback(() => {
    const nextIndex = resolveStoryIndex(session.ids, new Set(items.keys()), resolved + 1);
    if (nextIndex < 0) onClose(); else setIndex(nextIndex);
  }, [session.ids, items, resolved, onClose]);
  const previous = useCallback(() => {
    const previousIndex = resolveStoryIndex(session.ids, new Set(items.keys()), resolved - 1, -1);
    if (previousIndex < 0) setReplay((value) => value + 1); else setIndex(previousIndex);
  }, [session.ids, items, resolved]);
  useEffect(() => { if (!story) onClose(); }, [story, onClose]);
  if (!story || !group) return null;
  return (
    <Modal visible animationType="fade" presentationStyle="overFullScreen" statusBarTranslucent navigationBarTranslucent onRequestClose={() => { if (closeRequest.current) closeRequest.current(); else onClose(); }}>
      <SafeAreaProvider initialMetrics={{ insets, frame: { x: 0, y: 0, width, height } }}>
      <StoryPlayback key={`${storyKey(story)}:${replay}`} story={story} group={group} own={story.ownerId === ownId}
        onNext={next} onPrevious={previous} onClose={onClose} onViewed={onViewed} onDelete={onDelete} closeRequest={closeRequest} />
      </SafeAreaProvider>
    </Modal>
  );
}

const QUICK_EMOJIS = ["❤️", "🔥", "👏", "😂", "😍", "🎉"] as const;

function StoryPlayback({ story, group, own, onNext, onPrevious, onClose, onViewed, onDelete, closeRequest }: {
  story: PublishedStory; group: StoryCollection; own: boolean;
  onNext: () => void; onPrevious: () => void; onClose: () => void;
  onViewed: (story: PublishedStory) => void; onDelete: (story: PublishedStory) => Promise<void>;
  closeRequest: React.RefObject<(() => void) | null>;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const router = useRouter();
  const chat = useChatOptional();
  const findLoveChat = useFindLoveChatOptional();
  const findLoveDemo = useFindLoveDemoOptional();
  const { user } = useAuth();
  const requireAccount = useRequireAccount();
  const allowStoryAction = useCallback((action: AccountAction) => {
    if (user) return true;
    // Close the native story viewer before presenting the account sheet.
    onClose();
    setTimeout(() => requireAccount(action), 300);
    return false;
  }, [user, onClose, requireAccount]);
  const { track } = useAnalytics();
  const trackStory = useCallback((type: AnalyticsType) => {
    track({ type, entityType: "story", entityId: story.id, ownerId: story.ownerId, organisationId: story.organisationId, source: "stories" });
  }, [track, story.id, story.ownerId, story.organisationId]);
  const { event: linkedEvent, isLoading: eventsLoading } = useListedEvent(story.eventId);
  const [viewport, setViewport] = useState({ width, height });
  const video = story.mediaType === "video";
  const image = story.storyImage ?? (story.mediaUrl && !video ? { uri: story.mediaUrl } : undefined);
  const [ready, setReady] = useState(!image && !video);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [holding, setHolding] = useState(false);
  const [manualPause, setManualPause] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active" || AppState.currentState == null);
  const [muted, setMuted] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [ended, setEnded] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StatusViewer[]>([]);
  const [viewsCount, setViewsCount] = useState(story.viewsCount ?? 0);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewersError, setViewersError] = useState("");

  // Viewer interaction states (hydrated & persisted per user + story)
  const viewerId = user?.id ?? "guest";
  const [isLiked, setIsLiked] = useState(() => isStoryLikedCached(viewerId, story));
  const [isReplying, setIsReplying] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareSearch, setShareSearch] = useState("");
  const [sentTargets, setSentTargets] = useState<Record<string, boolean>>({});
  const [sendingTarget, setSendingTarget] = useState<string | null>(null);
  const [shareError, setShareError] = useState("");

  useEffect(() => {
    let active = true;
    const key = storyKey(story);
    void getLikedStories(viewerId).then((map) => {
      if (!active) return;
      setIsLiked(Boolean(map[key] && map[key] > Date.now()));
    });
    return () => {
      active = false;
    };
  }, [viewerId, story]);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [floatingReaction, setFloatingReaction] = useState<string | null>(null);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const replyInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const toastAnim = useRef(new Animated.Value(0)).current;
  const reactionFloat = useRef(new Animated.Value(0)).current;
  const reactionOpacity = useRef(new Animated.Value(1)).current;
  const reactionScale = useRef(new Animated.Value(0.5)).current;
  const heartBurstScale = useRef(new Animated.Value(0)).current;
  const heartBurstOpacity = useRef(new Animated.Value(1)).current;
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<number>(0);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const elapsed = useRef(0);
  const longPress = useRef(false);
  const swiping = useRef(false);
  const advanced = useRef(false);
  const exitSent = useRef(false);

  // When user is typing a reply or sharing in-app, story playback is paused!
  const paused = holding || manualPause || isReplying || shareOpen || !foreground || confirmDelete || viewersOpen || failed;
  const duration = Math.max(1000, Math.min(15000, story.durationMs ?? 5000));

  const showToast = useCallback((msg: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    toastAnim.setValue(0);
    Animated.timing(toastAnim, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== "web" }).start();
    toastTimeoutRef.current = setTimeout(() => {
      Animated.timing(toastAnim, { toValue: 0, duration: 220, useNativeDriver: Platform.OS !== "web" }).start(() => {
        setToastMessage(null);
      });
    }, 2000);
  }, [toastAnim]);

  const triggerFloatingReaction = useCallback((reaction: string) => {
    setFloatingReaction(reaction);
    reactionFloat.setValue(0);
    reactionOpacity.setValue(1);
    reactionScale.setValue(0.6);
    Animated.parallel([
      Animated.spring(reactionScale, { toValue: 1.3, useNativeDriver: Platform.OS !== "web", bounciness: 12 }),
      Animated.timing(reactionFloat, { toValue: -140, duration: 900, useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(reactionOpacity, { toValue: 0, duration: 900, delay: 200, useNativeDriver: Platform.OS !== "web" }),
    ]).start(() => {
      setFloatingReaction(null);
    });
  }, [reactionFloat, reactionOpacity, reactionScale]);

  const storyPreviewText =
    story.caption?.trim() ||
    story.overlays?.find((o) => typeof o?.text === "string" && o.text.trim())?.text?.trim() ||
    story.eventTitle?.trim() ||
    undefined;
  const storyPreviewUrl =
    story.mediaUrl ||
    (story.storyImage && typeof story.storyImage === "object" && "uri" in story.storyImage
      ? (story.storyImage as { uri?: string }).uri
      : undefined);

  const likingStory = useRef(false);
  const sendLike = useCallback(async () => {
    if (likingStory.current) return;
    likingStory.current = true;
    setIsLiked(true);
    triggerFloatingReaction("❤️");
    void persistStoryLike(viewerId, story, true).catch(() => {});
    try {
      if (chat && story.ownerId && story.ownerId !== user?.id) {
        const convo = await chat.startConversation(story.ownerId);
        await chat.sendMessage(convo.id, "Liked your story ❤️", {
          storyReply: {
            storyId: story.id,
            mediaUrl: storyPreviewUrl,
            mediaType: story.mediaType ?? (storyPreviewUrl ? "image" : "text"),
            ownerName: story.organizerName,
            storyText: storyPreviewText,
            reaction: "❤️",
            expiresAt: story.expiresAt,
          },
        });
      }
      showToast("Liked story");
    } catch {
      // Keep the saved heart even if chat notification fails (e.g. demo host or offline).
      showToast("Liked story");
    } finally {
      likingStory.current = false;
    }
  }, [viewerId, user?.id, chat, story, storyPreviewUrl, storyPreviewText, triggerFloatingReaction, showToast]);

  const toggleLike = useCallback(() => {
    if (!allowStoryAction("like") || likingStory.current) return;
    if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
    if (isLiked) {
      setIsLiked(false);
      void persistStoryLike(viewerId, story, false).catch(() => {});
    } else {
      void sendLike();
    }
  }, [allowStoryAction, isLiked, sendLike, viewerId, story]);

  const triggerHeartBurst = useCallback(() => {
    if (!allowStoryAction("like")) return;
    setShowHeartBurst(true);
    heartBurstScale.setValue(0);
    heartBurstOpacity.setValue(1);

    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    }

    if (!isLiked) void sendLike();

    Animated.sequence([
      Animated.spring(heartBurstScale, {
        toValue: 1.25,
        friction: 4,
        tension: 90,
        useNativeDriver: Platform.OS !== "web",
      }),
      Animated.delay(450),
      Animated.parallel([
        Animated.timing(heartBurstScale, {
          toValue: 1.45,
          duration: 220,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(heartBurstOpacity, {
          toValue: 0,
          duration: 220,
          useNativeDriver: Platform.OS !== "web",
        }),
      ]),
    ]).start(() => {
      setShowHeartBurst(false);
    });
  }, [allowStoryAction, heartBurstScale, heartBurstOpacity, isLiked, sendLike]);

  const handleZonePress = useCallback((direction: "previous" | "next") => {
    if (longPress.current || swiping.current || advanced.current) return;
    const now = Date.now();
    const timeSinceLastTap = now - lastTapRef.current;
    if (timeSinceLastTap < 300) {
      if (tapTimerRef.current) {
        clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      triggerHeartBurst();
    } else {
      lastTapRef.current = now;
      tapTimerRef.current = setTimeout(() => {
        tapTimerRef.current = null;
        if (advanced.current) return;
        advanced.current = true;
        if (direction === "previous") onPrevious(); else onNext();
      }, 220);
    }
  }, [triggerHeartBurst, onPrevious, onNext]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    };
  }, []);

  const startReplying = useCallback(() => {
    if (!allowStoryAction("chat")) return;
    setIsReplying(true);
    setTimeout(() => {
      replyInputRef.current?.focus();
    }, 60);
  }, [allowStoryAction]);

  const cancelReplying = useCallback(() => {
    Keyboard.dismiss();
    setIsReplying(false);
    setReplyText("");
  }, []);

  const handleSendReply = useCallback(async () => {
    if (!allowStoryAction("chat")) return;
    const text = replyText.trim();
    if (!text || sendingReply) return;
    setSendingReply(true);
    Keyboard.dismiss();

    try {
      if (!chat) throw new Error("Chat is unavailable. Please try again.");
      const convo = await chat.startConversation(story.ownerId);
      await chat.sendMessage(convo.id, text, {
        storyReply: {
          storyId: story.id,
          mediaUrl: storyPreviewUrl,
          mediaType: story.mediaType ?? (storyPreviewUrl ? "image" : "text"),
          ownerName: story.organizerName,
          storyText: storyPreviewText,
          expiresAt: story.expiresAt,
        },
      });
      if (Platform.OS !== "web") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      showToast(`Reply sent to ${story.organizerName}`);
      setReplyText("");
      setIsReplying(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Couldn't send reply. Please try again.");
    } finally {
      setSendingReply(false);
    }
  }, [allowStoryAction, replyText, sendingReply, chat, story, storyPreviewUrl, storyPreviewText, showToast]);

  const handleSendReaction = useCallback(async (emoji: string) => {
    if (!allowStoryAction("chat") || sendingReply) return;
    setSendingReply(true);
    try {
      if (!chat) throw new Error("Chat is unavailable. Please try again.");
      const convo = await chat.startConversation(story.ownerId);
      await chat.sendMessage(convo.id, emoji, {
        storyReply: {
          storyId: story.id,
          mediaUrl: storyPreviewUrl,
          mediaType: story.mediaType ?? (storyPreviewUrl ? "image" : "text"),
          ownerName: story.organizerName,
          storyText: storyPreviewText,
          reaction: emoji,
          expiresAt: story.expiresAt,
        },
      });
      triggerFloatingReaction(emoji);
      showToast(`Sent ${emoji} to ${story.organizerName}`);
      cancelReplying();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Couldn't send reaction. Please try again.");
    } finally {
      setSendingReply(false);
    }
  }, [allowStoryAction, sendingReply, triggerFloatingReaction, showToast, chat, story, storyPreviewUrl, storyPreviewText, cancelReplying]);

  const handleShareStory = useCallback(() => {
    if (!allowStoryAction("share")) return;
    if (Platform.OS !== "web") {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    setShareError("");
    setShareOpen(true);
  }, [allowStoryAction]);

  const closeShareSheet = useCallback(() => {
    Keyboard.dismiss();
    setShareOpen(false);
    setShareSearch("");
    setShareError("");
  }, []);

  const storyShareMessage = useMemo(() => {
    const snippet = storyPreviewText ? ` — "${storyPreviewText.slice(0, 90)}"` : "";
    return `Shared ${story.organizerName}'s story on Eventis${snippet}`;
  }, [story.organizerName, storyPreviewText]);

  const shareConversations = useMemo(() => {
    const list = chat?.conversations ?? [];
    const q = shareSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((conv) => {
      const contact = chat?.getContact(conv.contactId);
      return (
        contact?.name?.toLowerCase().includes(q) ||
        contact?.headline?.toLowerCase().includes(q) ||
        conv.lastMessage?.toLowerCase().includes(q)
      );
    });
  }, [chat, shareSearch]);

  const shareLoveConnections = useMemo(() => {
    const list = findLoveDemo?.connections ?? [];
    const q = shareSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (profile) =>
        profile.username.toLowerCase().includes(q) ||
        (profile.city ?? "").toLowerCase().includes(q) ||
        (profile.neighborhood ?? "").toLowerCase().includes(q),
    );
  }, [findLoveDemo?.connections, shareSearch]);

  const handleSendStoryToEventis = useCallback(
    async (convId: string) => {
      const targetKey = `eventis:${convId}`;
      if (!chat || sentTargets[targetKey] || sendingTarget) return;
      setSendingTarget(targetKey);
      setShareError("");
      try {
        await chat.sendMessage(convId, storyShareMessage, {
          storyReply: {
            storyId: story.id,
            mediaUrl: storyPreviewUrl,
            mediaType: story.mediaType ?? (storyPreviewUrl ? "image" : "text"),
            ownerName: story.organizerName,
            storyText: storyPreviewText,
            expiresAt: story.expiresAt,
          },
        });
        setSentTargets((prev) => ({ ...prev, [targetKey]: true }));
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      } catch (err) {
        setShareError(err instanceof Error ? err.message : "Couldn't share to Eventis chat.");
      } finally {
        setSendingTarget(null);
      }
    },
    [chat, sentTargets, sendingTarget, storyShareMessage, story, storyPreviewUrl, storyPreviewText],
  );

  const handleSendStoryToFindLove = useCallback(
    async (profileId: string) => {
      const targetKey = `love:${profileId}`;
      if (!findLoveChat || sentTargets[targetKey] || sendingTarget) return;
      setSendingTarget(targetKey);
      setShareError("");
      try {
        await findLoveChat.sendMessage(profileId, {
          kind: "text",
          text: storyShareMessage,
        });
        setSentTargets((prev) => ({ ...prev, [targetKey]: true }));
        if (Platform.OS !== "web") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      } catch (err) {
        setShareError(err instanceof Error ? err.message : "Couldn't share to FindLove.");
      } finally {
        setSendingTarget(null);
      }
    },
    [findLoveChat, sentTargets, sendingTarget, storyShareMessage],
  );

  // Handle hardware back on Android and Escape key on physical keyboard
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (shareOpen) {
        closeShareSheet();
        return true;
      }
      if (isReplying) {
        cancelReplying();
        return true;
      }
      if (viewersOpen) {
        setViewersOpen(false);
        return true;
      }
      if (confirmDelete) {
        setConfirmDelete(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [shareOpen, closeShareSheet, isReplying, viewersOpen, confirmDelete, cancelReplying]);

  const closeViewer = useCallback(() => {
    if (ready && !failed && !advanced.current && !exitSent.current) { exitSent.current = true; trackStory("story_exit"); }
    onClose();
  }, [ready, failed, trackStory, onClose]);

  useEffect(() => { closeRequest.current = closeViewer; return () => { closeRequest.current = null; }; }, [closeViewer, closeRequest]);
  const latest = useRef({ onNext, onClose: closeViewer, trackStory });
  latest.current = { onNext, onClose: closeViewer, trackStory };

  // Physical keyboard controls for web/desktop/tablets with keyboard attached
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isReplying) {
          cancelReplying();
        } else {
          closeViewer();
        }
      } else if (!isReplying) {
        if (e.key === "ArrowRight") {
          onNext();
        } else if (e.key === "ArrowLeft") {
          onPrevious();
        } else if (e.key === " ") {
          setManualPause((p) => !p);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isReplying, cancelReplying, closeViewer, onNext, onPrevious]);

  const openViewers = useCallback(async () => {
    setViewersOpen(true);
    setViewersError("");
    setViewersLoading(true);
    try {
      const response = await fetchStatusViewers(story.id);
      setViewers(response.viewers);
      setViewsCount(response.views_count);
    } catch (error) {
      setViewersError(describeStatusError(error, "We couldn't load this story's viewers."));
    } finally {
      setViewersLoading(false);
    }
  }, [story.id]);

  const finish = useCallback(() => {
    if (advanced.current) return;
    advanced.current = true;
    latest.current.trackStory("story_complete");
    latest.current.onNext();
  }, []);

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== "web" }).start();
    const app = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    const visibility = () => setForeground(document.visibilityState === "visible");
    const browser = Platform.OS === "web" && typeof document !== "undefined" && typeof document.addEventListener === "function";
    if (browser) {
      visibility();
      document.addEventListener("visibilitychange", visibility);
    }
    return () => {
      app.remove(); fade.stopAnimation();
      if (browser) document.removeEventListener("visibilitychange", visibility);
    };
  }, [fade]);

  useEffect(() => {
    if (!paused && !failed && isStoryAvailable(story)) onViewed(story);
  }, [paused, failed, story, onViewed]);

  useEffect(() => {
    if (ready && !paused && !failed && isStoryAvailable(story)) trackStory("story_view");
  }, [ready, paused, failed, story, trackStory]);

  useEffect(() => {
    if (ready || failed || !foreground) return;
    const timeout = setTimeout(() => setFailed(true), 15000);
    return () => clearTimeout(timeout);
  }, [ready, failed, attempt, foreground]);

  useEffect(() => { if (ended && !paused) finish(); }, [ended, paused, finish]);

  useEffect(() => {
    if (video || !ready || paused) return;
    let frame: number;
    let previous = performance.now();
    const tick = (now: number) => {
      elapsed.current += now - previous;
      previous = now;
      progress.setValue(Math.min(1, elapsed.current / duration));
      if (elapsed.current >= duration) finish();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [video, ready, paused, duration, progress, finish]);

  // Swipe gesture: disabled during active replying or share sheet so drags don't dismiss
  const gesture = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (_, state) => !isReplying && !shareOpen && Math.abs(state.dy) > 12 && Math.abs(state.dy) > Math.abs(state.dx),
    onPanResponderGrant: () => { swiping.current = true; setHolding(true); },
    onPanResponderMove: (_, state) => drag.setValue(Math.max(0, state.dy)),
    onPanResponderRelease: (_, state) => {
      setHolding(false);
      if (state.dy > 90 || (state.dy > 30 && state.vy > 0.65)) { latest.current.onClose(); return; }
      Animated.spring(drag, { toValue: 0, useNativeDriver: Platform.OS !== "web", bounciness: 0 }).start();
    },
    onPanResponderTerminate: () => { setHolding(false); drag.setValue(0); },
    onPanResponderTerminationRequest: () => false,
  }), [drag, isReplying]);

  const activeIndex = group.items.findIndex((item) => item.id === story.id);
  const isWideDesktop = Platform.OS === "web" && viewport.width > 540;
  const desktopFrameWidth = isWideDesktop ? Math.min(viewport.width, viewport.height * (9 / 16)) : undefined;
  const mediaFit: "cover" | "contain" = "cover";
  const age = Math.max(0, Date.now() - story.createdAt);
  const timestamp = age < 60000 ? "Just now" : age < 3600000 ? `${Math.floor(age / 60000)}m` : `${Math.floor(age / 3600000)}h`;
  const retry = () => { setFailed(false); setEnded(false); setReady(!image && !video); setAttempt((value) => value + 1); elapsed.current = 0; progress.setValue(0); };

  return (
    <View style={styles.root} testID="story-viewer" onLayout={({ nativeEvent }) => {
      const { width: w, height: h } = nativeEvent.layout;
      setViewport((previous) => previous.width === w && previous.height === h ? previous : { width: w, height: h });
    }}>
      <Animated.View style={[styles.screen, { opacity: fade, transform: [{ translateY: drag }] }]}>
        {/* True edge-to-edge Instagram full-screen media layer */}
        <View style={styles.media} pointerEvents="none">
          <View style={isWideDesktop ? { width: desktopFrameWidth, height: "100%" } : styles.fullBleedMedia}>
            <StoryCanvas
              key={attempt}
              image={image}
              background={story.background}
              fit={mediaFit}
              fullScreen
              overlays={story.overlays ?? []}
              onImageLoad={() => setReady(true)}
              onImageError={() => setFailed(true)}
              media={
                video && story.mediaUrl ? (
                  <StoryVideo
                    uri={story.mediaUrl}
                    paused={paused}
                    muted={muted}
                    fit={mediaFit}
                    onReady={setReady}
                    onError={() => setFailed(true)}
                    onProgress={(value) => progress.setValue(value)}
                    onEnd={() => setEnded(true)}
                  />
                ) : undefined
              }
            />
          </View>
        </View>

        {/* Soft Instagram-style top & bottom gradient scrims for crisp UI legibility */}
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0, 0, 0, 0.62)", "rgba(0, 0, 0, 0.22)", "rgba(0, 0, 0, 0)"]}
          locations={[0, 0.55, 1]}
          style={[styles.topScrim, { height: insets.top + 112 }]}
        />
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.34)", "rgba(0, 0, 0, 0.72)"]}
          locations={[0, 0.45, 1]}
          style={[styles.bottomScrim, { height: Math.max(insets.bottom, 16) + 150 }]}
        />

        {/* Side Tap Zones for Previous / Next (disabled when replying or sharing) */}
        <View
          pointerEvents={isReplying || shareOpen ? "none" : "auto"}
          style={[styles.gesture, { top: insets.top + 85, bottom: insets.bottom + 92 }]}
          {...gesture.panHandlers}
        >
          {(["previous", "next"] as const).map((direction) => <Pressable key={direction}
            style={{ flex: direction === "previous" ? 0.35 : 0.65 }} testID={`story-${direction}`}
            accessibilityRole="button" accessibilityLabel={direction === "previous" ? "Previous story" : "Next story"}
            accessibilityHint="Hold to pause. Swipe down to close."
            delayLongPress={400}
            onPressIn={() => { longPress.current = false; swiping.current = false; setHolding(true); }}
            onLongPress={() => { longPress.current = true; }}
            onPressOut={() => { if (!swiping.current) setHolding(false); }}
            onPress={() => handleZonePress(direction)} />)}
        </View>

        {/* Progress Bar & Header */}
        <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <View style={styles.tracks}>{group.items.map((item, index) => (
            <View key={item.id} style={styles.track} testID={index === activeIndex ? "story-progress-active" : "story-progress"}>
              {index === activeIndex ? <Animated.View style={[styles.fill, { width: progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} />
                : <View style={[styles.fill, { width: index < activeIndex ? "100%" : "0%" }]} />}
            </View>
          ))}</View>
          <View style={styles.header}>
            <StoryAvatar name={story.organizerName} uri={story.organizerAvatar} size={36} />
            <View style={styles.identity}>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>{story.organizerName}</Text>
                <MaterialIcons name="verified" size={14} color="#F5B82E" />
              </View>
              <Text style={styles.time}>{timestamp} · {activeIndex + 1}/{group.items.length}</Text>
            </View>
            {video ? <Pressable style={styles.control} onPress={() => setMuted((value) => !value)} accessibilityRole="button" accessibilityLabel={muted ? "Unmute story" : "Mute story"}><Ionicons name={muted ? "volume-mute-outline" : "volume-high-outline"} size={21} color="white" /></Pressable> : null}
            <Pressable style={styles.control} onPress={() => setManualPause((value) => !value)} accessibilityRole="button" accessibilityLabel={manualPause ? "Resume story" : "Pause story"}><Ionicons name={manualPause ? "play" : "pause"} size={20} color="white" /></Pressable>
            <Pressable style={styles.control} onPress={closeViewer} accessibilityRole="button" accessibilityLabel="Close story"><Ionicons name="close" size={28} color="white" /></Pressable>
          </View>
        </View>

        {/* Floating Toast Notification */}
        {toastMessage ? (
          <Animated.View style={[styles.toastBubble, { top: insets.top + 62, opacity: toastAnim }]}>
            <Ionicons name="checkmark-circle" size={17} color="#F5B82E" />
            <Text style={styles.toastText}>{toastMessage}</Text>
          </Animated.View>
        ) : null}

        {/* Floating Reaction Animation */}
        {floatingReaction ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.floatingReaction,
              {
                opacity: reactionOpacity,
                transform: [
                  { translateY: reactionFloat },
                  { scale: reactionScale },
                ],
              },
            ]}
          >
            <Text style={styles.floatingReactionText}>{floatingReaction}</Text>
          </Animated.View>
        ) : null}

        {/* Instagram Center Heart Burst on Double-Tap */}
        {showHeartBurst ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.centerHeartBurst,
              {
                opacity: heartBurstOpacity,
                transform: [
                  { scale: heartBurstScale },
                  {
                    rotate: heartBurstScale.interpolate({
                      inputRange: [0, 1.25],
                      outputRange: ["-15deg", "0deg"],
                    }),
                  },
                ],
              },
            ]}
          >
            <Ionicons name="heart" size={96} color="#FF2D55" style={styles.heartShadow} />
          </Animated.View>
        ) : null}

        {!ready && !failed ? <View pointerEvents="none" style={styles.loading}><ActivityIndicator color="white" accessibilityLabel="Loading story" /></View> : null}
        {failed ? <View style={styles.failure}><Ionicons name="image-outline" color="white" size={32} /><Text style={styles.name}>This story couldn't load</Text><Text style={styles.time}>Retry or continue to the next story.</Text><View style={styles.actions}><Pressable style={styles.button} onPress={retry} accessibilityRole="button"><Text style={styles.name}>Retry</Text></Pressable><Pressable style={styles.button} onPress={onNext} accessibilityRole="button"><Text style={styles.name}>Skip story</Text></Pressable></View></View> : null}

        {/* Bottom Interactive Area */}
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          {story.caption ? <Text style={styles.caption} numberOfLines={4} testID="story-caption">{story.caption}</Text> : null}

          {own ? (
            /* Story Owner Actions */
            <View style={styles.actions}>
              <Pressable style={styles.button} onPress={() => { onClose(); router.push("/business/create-story"); }} accessibilityRole="button"><Ionicons name="add" color="white" size={20} /><Text style={styles.name}>Add to story</Text></Pressable>
              <Pressable style={styles.button} onPress={() => void openViewers()} accessibilityRole="button" accessibilityLabel={`${viewsCount} story views`}><Ionicons name="eye-outline" color="white" size={20} /><Text style={styles.name}>{viewsCount}</Text></Pressable>
              <Pressable style={styles.control} onPress={handleShareStory} accessibilityRole="button" accessibilityLabel="Share story"><Ionicons name="paper-plane-outline" color="white" size={22} /></Pressable>
              <Pressable style={styles.control} onPress={() => setConfirmDelete(true)} accessibilityRole="button" accessibilityLabel="Delete story"><Ionicons name="trash-outline" color="white" size={22} /></Pressable>
            </View>
          ) : (
            /* Viewer Interactive Bar */
            <View style={styles.viewerContainer}>
              {/* Linked Event Pill */}
              {linkedEvent ? (
                <Pressable
                  style={styles.eventPill}
                  accessibilityRole="button"
                  onPress={() => {
                    trackStory("story_event_click");
                    onClose();
                    router.push({ pathname: "/event/[id]", params: { id: linkedEvent.id, source: "stories" } });
                  }}
                >
                  <Ionicons name="calendar-outline" size={15} color="white" />
                  <Text style={styles.eventPillText} numberOfLines={1}>{linkedEvent.title || "View Event"}</Text>
                  <Ionicons name="chevron-forward" size={15} color="rgba(255,255,255,0.7)" />
                </Pressable>
              ) : null}

              {isReplying ? (
                /* Reply Mode with Keyboard & Emoji Quick Bar */
                <KeyboardAvoidingView
                  behavior={Platform.OS === "ios" ? "padding" : undefined}
                  automaticOffset={Platform.OS === "ios"}
                  style={styles.replyComposer}
                >
                  {/* Quick Reaction Emojis */}
                  <View style={styles.quickEmojisRow}>
                    {QUICK_EMOJIS.map((emoji) => (
                      <Pressable
                        key={emoji}
                        style={({ pressed }) => [styles.emojiPill, pressed && { transform: [{ scale: 1.25 }] }]}
                        onPress={() => handleSendReaction(emoji)}
                        accessibilityRole="button"
                        accessibilityLabel={`React ${emoji}`}
                      >
                        <Text style={styles.emojiText}>{emoji}</Text>
                      </Pressable>
                    ))}
                  </View>

                  {/* Input + Action Row */}
                  <View style={styles.replyInputRow}>
                    <Pressable
                      style={styles.replyCloseBtn}
                      onPress={cancelReplying}
                      accessibilityRole="button"
                      accessibilityLabel="Close reply"
                      hitSlop={8}
                    >
                      <Ionicons name="close" size={22} color="white" />
                    </Pressable>
                    <TextInput
                      ref={replyInputRef}
                      style={styles.replyInput}
                      placeholder={`Reply to ${story.organizerName}...`}
                      placeholderTextColor="rgba(255,255,255,0.6)"
                      value={replyText}
                      onChangeText={setReplyText}
                      autoFocus
                      returnKeyType="send"
                      blurOnSubmit={false}
                      onSubmitEditing={handleSendReply}
                      onKeyPress={(e) => {
                        if (e.nativeEvent.key === "Enter") {
                          e.preventDefault?.();
                          void handleSendReply();
                        } else if (e.nativeEvent.key === "Escape") {
                          cancelReplying();
                        }
                      }}
                    />
                    <Pressable
                      style={[
                        styles.replySendBtn,
                        { opacity: replyText.trim() ? 1 : 0.4 },
                      ]}
                      onPress={() => void handleSendReply()}
                      disabled={!replyText.trim() || sendingReply}
                      accessibilityRole="button"
                      accessibilityLabel="Send reply"
                    >
                      {sendingReply ? (
                        <ActivityIndicator size="small" color="white" />
                      ) : (
                        <Ionicons name="send" size={17} color="white" />
                      )}
                    </Pressable>
                  </View>
                </KeyboardAvoidingView>
              ) : (
                /* Default Viewer Bottom Bar: Input pill + Heart + Share */
                <View style={styles.interactiveBar}>
                  <Pressable
                    style={styles.messagePill}
                    onPress={startReplying}
                    accessibilityRole="button"
                    accessibilityLabel="Send message to story owner"
                  >
                    <Text style={styles.messagePillText}>Send message</Text>
                  </Pressable>

                  {/* Like Button */}
                  <Pressable
                    style={styles.actionIconBtn}
                    onPress={toggleLike}
                    accessibilityRole="button"
                    accessibilityLabel={isLiked ? "Unlike story" : "Like story"}
                    hitSlop={6}
                  >
                    <Ionicons
                      name={isLiked ? "heart" : "heart-outline"}
                      size={28}
                      color={isLiked ? "#FF2D55" : "white"}
                    />
                  </Pressable>

                  {/* Share Button (Eventis & FindLove in-app only) */}
                  <Pressable
                    style={styles.actionIconBtn}
                    onPress={handleShareStory}
                    accessibilityRole="button"
                    accessibilityLabel="Share story in Eventis or FindLove"
                    hitSlop={6}
                  >
                    <Ionicons name="paper-plane-outline" size={26} color="white" />
                  </Pressable>
                </View>
              )}
            </View>
          )}
        </View>

        {/* In-App Story Share Sheet (Eventis Chat & FindLove only) */}
        {shareOpen ? (
          <View style={styles.shareOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={closeShareSheet} accessibilityLabel="Close share sheet" />
            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : undefined}
              automaticOffset={Platform.OS === "ios"}
              style={[styles.shareSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
            >
              <View style={styles.shareHandle} />
              <View style={styles.shareHeader}>
                <Text style={styles.shareTitle}>Share</Text>
                <Pressable onPress={closeShareSheet} style={styles.shareCloseBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
                  <Ionicons name="close" size={18} color="#FFFFFF" />
                </Pressable>
              </View>

              <View style={styles.shareSearchBox}>
                <Ionicons name="search" size={16} color="rgba(255,255,255,0.45)" />
                <TextInput
                  value={shareSearch}
                  onChangeText={setShareSearch}
                  placeholder="Search Eventis or FindLove"
                  placeholderTextColor="rgba(255,255,255,0.4)"
                  style={styles.shareSearchInput}
                />
                {shareSearch ? (
                  <Pressable onPress={() => setShareSearch("")} hitSlop={8}>
                    <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.45)" />
                  </Pressable>
                ) : null}
              </View>

              {shareError ? <Text style={styles.shareErrorText}>{shareError}</Text> : null}

              <ScrollView
                style={styles.shareList}
                contentContainerStyle={styles.shareListContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {shareLoveConnections.length > 0 && findLoveChat ? (
                  <View style={styles.shareGroup}>
                    <View style={styles.shareGroupHeader}>
                      <Ionicons name="heart" size={12} color="#DB2777" />
                      <Text style={[styles.shareGroupTitle, { color: "#DB2777" }]}>FINDLOVE</Text>
                    </View>
                    {shareLoveConnections.map((profile) => {
                      const targetKey = `love:${profile.id}`;
                      const sent = Boolean(sentTargets[targetKey]);
                      const busy = sendingTarget === targetKey;
                      return (
                        <View key={targetKey} style={styles.shareRow}>
                          {profile.imageUrl ? (
                            <Image source={{ uri: profile.imageUrl }} style={styles.shareAvatar} />
                          ) : (
                            <View style={[styles.shareAvatarFallback, { backgroundColor: "#DB2777" }]}>
                              <Text style={styles.shareAvatarLetter}>
                                {(profile.username || "F").charAt(0).toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <View style={styles.flex}>
                            <Text style={styles.shareName} numberOfLines={1}>{profile.username}</Text>
                            <Text style={styles.shareSub} numberOfLines={1}>
                              {profile.neighborhood || profile.city || "FindLove"}
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => void handleSendStoryToFindLove(profile.id)}
                            disabled={sent || Boolean(sendingTarget)}
                            style={[
                              styles.shareSendBtn,
                              sent ? styles.shareSentBtn : { backgroundColor: "#DB2777" },
                            ]}
                            accessibilityRole="button"
                          >
                            {busy ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <Text style={[styles.shareSendText, { color: sent ? "rgba(255,255,255,0.72)" : "#FFFFFF" }]}>
                                {sent ? "Sent" : "Send"}
                              </Text>
                            )}
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {shareConversations.length > 0 && chat ? (
                  <View style={styles.shareGroup}>
                    <Text style={styles.shareGroupTitle}>EVENTIS</Text>
                    {shareConversations.map((conv) => {
                      const contact = chat.getContact(conv.contactId);
                      const targetKey = `eventis:${conv.id}`;
                      const sent = Boolean(sentTargets[targetKey]);
                      const busy = sendingTarget === targetKey;
                      return (
                        <View key={targetKey} style={styles.shareRow}>
                          {contact?.avatarUrl ? (
                            <Image source={{ uri: contact.avatarUrl }} style={styles.shareAvatar} />
                          ) : (
                            <View style={[styles.shareAvatarFallback, { backgroundColor: "#F5B82E" }]}>
                              <Text style={[styles.shareAvatarLetter, { color: "#141108" }]}>
                                {(contact?.name || "E").charAt(0).toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <View style={styles.flex}>
                            <Text style={styles.shareName} numberOfLines={1}>
                              {contact?.name || "Eventis user"}
                            </Text>
                            <Text style={styles.shareSub} numberOfLines={1}>
                              {contact?.headline || conv.lastMessage || "Eventis chat"}
                            </Text>
                          </View>
                          <Pressable
                            onPress={() => void handleSendStoryToEventis(conv.id)}
                            disabled={sent || Boolean(sendingTarget)}
                            style={[
                              styles.shareSendBtn,
                              sent ? styles.shareSentBtn : { backgroundColor: "#F5B82E" },
                            ]}
                            accessibilityRole="button"
                          >
                            {busy ? (
                              <ActivityIndicator size="small" color="#141108" />
                            ) : (
                              <Text style={[styles.shareSendText, { color: sent ? "rgba(255,255,255,0.72)" : "#141108" }]}>
                                {sent ? "Sent" : "Send"}
                              </Text>
                            )}
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {shareConversations.length === 0 && shareLoveConnections.length === 0 ? (
                  <View style={styles.shareEmpty}>
                    <Text style={styles.shareEmptyText}>
                      {shareSearch.trim()
                        ? "No matching chats found."
                        : "No Eventis or FindLove chats yet."}
                    </Text>
                  </View>
                ) : null}
              </ScrollView>
            </KeyboardAvoidingView>
          </View>
        ) : null}

        {/* Viewers Bottom Sheet (Own Story Only) */}
        {viewersOpen ? (
          <View style={styles.confirm}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setViewersOpen(false)} accessibilityLabel="Close viewers" />
            <View style={[styles.confirmSheet, styles.viewersCard, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
              <View style={styles.shareHandle} />
              <View style={styles.viewersHeader}>
                <View style={styles.flex}>
                  <Text style={styles.shareTitle}>Story viewers</Text>
                  <Text style={styles.time}>{viewsCount} {viewsCount === 1 ? "view" : "views"}</Text>
                </View>
                <Pressable style={styles.shareCloseBtn} onPress={() => setViewersOpen(false)} accessibilityRole="button" accessibilityLabel="Close viewers">
                  <Ionicons name="close" color="white" size={18} />
                </Pressable>
              </View>
              {viewersLoading ? <View style={styles.viewersState}><ActivityIndicator color="white" /><Text style={styles.time}>Loading viewers…</Text></View> : null}
              {!viewersLoading && viewersError ? <View style={styles.viewersState}><Text style={styles.time}>{viewersError}</Text><Pressable style={styles.button} onPress={() => void openViewers()} accessibilityRole="button"><Text style={styles.name}>Retry</Text></Pressable></View> : null}
              {!viewersLoading && !viewersError && !viewers.length ? <View style={styles.viewersState}><Text style={styles.time}>No viewers yet.</Text></View> : null}
              {!viewersLoading && !viewersError && viewers.length ? (
                <ScrollView style={styles.viewerList} contentContainerStyle={styles.viewerListContent} showsVerticalScrollIndicator={false}>
                  {viewers.map((viewer) => (
                    <View key={viewer.id} style={styles.viewerRow}>
                      <StoryAvatar name={viewer.name} uri={viewer.avatar_url ?? ""} size={38} />
                      <View style={styles.flex}>
                        <Text style={styles.name} numberOfLines={1}>{viewer.name}</Text>
                        <Text style={styles.time}>{viewedAtLabel(viewer.viewed_at)}</Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* Delete Confirmation Bottom Sheet */}
        {confirmDelete ? (
          <View style={styles.confirm}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => !deleting && setConfirmDelete(false)} accessibilityLabel="Cancel delete" />
            <View style={[styles.confirmSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
              <View style={styles.shareHandle} />
              <Text style={styles.confirmTitle}>Delete story?</Text>
              <Text style={styles.confirmSub}>It will be removed from your active stories.</Text>
              {deleteError ? <Text style={styles.shareErrorText}>{deleteError}</Text> : null}
              <View style={styles.confirmActionsCol}>
                <Pressable
                  disabled={deleting}
                  style={({ pressed }) => [styles.confirmDeleteBtn, pressed && { opacity: 0.85 }]}
                  onPress={async () => {
                    setDeleting(true);
                    try { await onDelete(story); } catch (error) { setDeleteError(describeStatusError(error, "Couldn't delete. Try again.")); setDeleting(false); }
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.confirmDeleteText}>{deleting ? "Deleting…" : "Delete"}</Text>
                </Pressable>
                <Pressable
                  disabled={deleting}
                  style={({ pressed }) => [styles.confirmCancelBtn, pressed && { opacity: 0.8 }]}
                  onPress={() => setConfirmDelete(false)}
                  accessibilityRole="button"
                >
                  <Text style={styles.confirmCancelText}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

function viewedAtLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Viewed recently";
  const age = Math.max(0, Date.now() - date.getTime());
  if (age < 60000) return "Viewed just now";
  if (age < 3600000) return `Viewed ${Math.floor(age / 60000)}m ago`;
  if (age < 86400000) return `Viewed ${Math.floor(age / 3600000)}h ago`;
  return `Viewed ${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  screen: { flex: 1, backgroundColor: "#080B10" },
  flex: { flex: 1, minWidth: 0 },
  media: { ...StyleSheet.absoluteFill, justifyContent: "center", alignItems: "center" },
  fullBleedMedia: { width: "100%", height: "100%" },
  topScrim: { position: "absolute", top: 0, left: 0, right: 0 },
  bottomScrim: { position: "absolute", bottom: 0, left: 0, right: 0 },
  gesture: { position: "absolute", left: 0, right: 0, flexDirection: "row" },
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 12 },
  tracks: { flexDirection: "row", gap: 4 },
  track: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.34)", overflow: "hidden" },
  fill: { height: "100%", backgroundColor: "#FFFFFF", borderRadius: 2 },
  header: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 10 },
  identity: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { color: "white", fontSize: 14, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
  time: { color: "#C7CED9", fontSize: 12, marginTop: 4, lineHeight: 18 },
  control: { width: 42, height: 44, alignItems: "center", justifyContent: "center" },
  bottom: { position: "absolute", bottom: 0, left: 0, right: 0, alignItems: "center", paddingHorizontal: 16, gap: 12 },
  caption: { color: "white", fontSize: 15, lineHeight: 21, textAlign: "center", fontFamily: "Inter_500Medium", backgroundColor: "rgba(0,0,0,0.45)", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, overflow: "hidden" },
  actions: { flexDirection: "row", alignItems: "center", gap: 12 },
  button: { minHeight: 44, borderRadius: 24, backgroundColor: "#FFFFFF22", paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  loading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  failure: { position: "absolute", top: "35%", left: 20, right: 20, backgroundColor: "#111827", borderRadius: 20, padding: 22, alignItems: "center", gap: 14 },
  confirm: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0, 0, 0, 0.58)", justifyContent: "flex-end", zIndex: 110 },
  confirmSheet: {
    width: "100%",
    backgroundColor: "#121216",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 10,
  },
  confirmTitle: { color: "#FFFFFF", fontSize: 18, fontFamily: "Inter_700Bold", textAlign: "center", marginTop: 6 },
  confirmSub: { color: "rgba(255, 255, 255, 0.56)", fontSize: 13.5, lineHeight: 19, fontFamily: "Inter_400Regular", textAlign: "center", marginBottom: 6 },
  confirmActionsCol: { gap: 10 },
  confirmDeleteBtn: {
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255, 59, 48, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(255, 59, 48, 0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmDeleteText: { color: "#FF453A", fontSize: 15, fontFamily: "Inter_700Bold" },
  confirmCancelBtn: { height: 48, borderRadius: 24, backgroundColor: "rgba(255, 255, 255, 0.08)", alignItems: "center", justifyContent: "center" },
  confirmCancelText: { color: "#FFFFFF", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  viewersCard: { maxHeight: "72%" },
  viewersHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  viewersState: { alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 26 },
  viewerList: { flexGrow: 0 },
  viewerListContent: { gap: 4 },
  viewerRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 9 },

  // Viewer interactive bottom bar styles
  viewerContainer: { width: "100%", alignItems: "center", gap: 10 },
  eventPill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(245, 184, 46, 0.28)", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderColor: "rgba(245, 184, 46, 0.62)" },
  eventPillText: { color: "white", fontSize: 13, fontFamily: "Inter_600SemiBold", maxWidth: 200 },
  interactiveBar: { flexDirection: "row", alignItems: "center", width: "100%", gap: 12 },
  messagePill: { flex: 1, height: 46, borderRadius: 24, borderWidth: 1.2, borderColor: "rgba(255,255,255,0.4)", backgroundColor: "rgba(0,0,0,0.35)", flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  messagePillText: { color: "rgba(255,255,255,0.75)", fontSize: 14, fontFamily: "Inter_500Medium" },
  actionIconBtn: { width: 44, height: 46, alignItems: "center", justifyContent: "center" },

  // Reply Composer with keyboard avoidance
  replyComposer: { width: "100%", backgroundColor: "rgba(10, 14, 23, 0.95)", borderRadius: 24, padding: 10, gap: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.15)" },
  quickEmojisRow: { flexDirection: "row", justifyContent: "space-around", alignItems: "center", paddingVertical: 4 },
  emojiPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.08)" },
  emojiText: { fontSize: 24 },
  replyInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  replyCloseBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" },
  replyInput: { flex: 1, minHeight: 40, maxHeight: 90, color: "white", fontSize: 14, fontFamily: "Inter_500Medium", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.1)", textAlignVertical: "center" },
  replySendBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#F5B82E", alignItems: "center", justifyContent: "center" },

  // Toast feedback bubble
  toastBubble: { position: "absolute", alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: "rgba(15, 23, 42, 0.92)", paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", zIndex: 99 },
  toastText: { color: "white", fontSize: 13, fontFamily: "Inter_600SemiBold" },

  // Floating reaction animation
  floatingReaction: { position: "absolute", bottom: 90, right: 30, zIndex: 90 },
  floatingReactionText: { fontSize: 48 },

  // Instagram Center Heart Burst
  centerHeartBurst: {
    position: "absolute",
    top: "40%",
    alignSelf: "center",
    zIndex: 95,
  },
  heartShadow: {
    shadowColor: "#FF2D55",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.7,
    shadowRadius: 18,
  },

  // In-App Story Share Sheet (Eventis & FindLove only)
  shareOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0, 0, 0, 0.58)",
    justifyContent: "flex-end",
    zIndex: 110,
  },
  shareSheet: {
    backgroundColor: "#121216",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: "72%",
    gap: 12,
  },
  shareHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignSelf: "center",
  },
  shareHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shareTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  shareCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  shareSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 42,
  },
  shareSearchInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    paddingVertical: 0,
  },
  shareErrorText: {
    color: "#EF4444",
    fontSize: 12.5,
    fontFamily: "Inter_500Medium",
  },
  shareList: {
    flexGrow: 0,
  },
  shareListContent: {
    gap: 14,
    paddingBottom: 6,
  },
  shareGroup: {
    gap: 2,
  },
  shareGroupHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
  },
  shareGroupTitle: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 11.5,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
    paddingVertical: 4,
  },
  shareRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.07)",
  },
  shareAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  shareAvatarFallback: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  shareAvatarLetter: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  shareName: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontFamily: "Inter_600SemiBold",
  },
  shareSub: {
    color: "rgba(255, 255, 255, 0.48)",
    fontSize: 12.5,
    fontFamily: "Inter_400Regular",
  },
  shareSendBtn: {
    minWidth: 68,
    height: 34,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  shareSentBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  shareSendText: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  shareEmpty: {
    paddingVertical: 28,
    alignItems: "center",
  },
  shareEmptyText: {
    color: "rgba(255, 255, 255, 0.5)",
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
  },
});
