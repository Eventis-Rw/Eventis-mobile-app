import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { AppState, Platform } from "react-native";

import { isChatListMessage, stripChatListTags } from "@/utils/chatLists";

export const NOTIFICATION_CHANNELS = {
  MESSAGES: "messages",
  LISTS: "lists",
  CALLS: "calls",
  INCOMING_CALLS: "incoming_calls",
  GENERAL: "eventis",
} as const;

export const NOTIFICATION_CATEGORIES = {
  CHAT_MESSAGE: "chat_message",
  INCOMING_CALL: "incoming_call",
} as const;

export const NOTIFICATION_ACTIONS = {
  REPLY: "reply",
  MARK_READ: "mark_read",
  ANSWER_CALL: "answer_call",
  DECLINE_CALL: "decline_call",
} as const;

/** Bundled native notification ringtone resource for both Android (res/raw) and iOS (App Bundle). */
export const INCOMING_CALL_SOUND = "eventis_ringtone.wav";

export interface DeviceNotificationPrefs {
  /** Show sender & message body on the lock screen. When false, previews are hidden while locked. */
  lockScreenPreviews: boolean;
  /** Show rich in-app heads-up banners while the phone is unlocked and Eventis is open. */
  inAppBanners: boolean;
  /** Play subtle haptic feedback when a foreground heads-up banner appears. */
  inAppHaptics: boolean;
  /** Play notification sound on Android/iOS alerts. */
  soundEnabled: boolean;
}

const DEFAULT_PREFS: DeviceNotificationPrefs = {
  lockScreenPreviews: true,
  inAppBanners: true,
  inAppHaptics: true,
  soundEnabled: true,
};

const PREFS_STORAGE_KEY = "eventis_device_notification_prefs_v1";

export const supportsNativeNotifications =
  (Platform.OS === "ios" || Platform.OS === "android") &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

let cachedPrefs: DeviceNotificationPrefs = { ...DEFAULT_PREFS };
let prefsLoaded = false;
let activeConversationId: string | null = null;
let engineConfigured = false;
let lastBadgeCount = -1;

const prefListeners = new Set<(prefs: DeviceNotificationPrefs) => void>();
const foregroundPushListeners = new Set<
  (notification: import("expo-notifications").Notification) => void
>();

export function getCachedDeviceNotificationPrefs(): DeviceNotificationPrefs {
  return cachedPrefs;
}

export async function loadDeviceNotificationPrefs(): Promise<DeviceNotificationPrefs> {
  if (prefsLoaded) return cachedPrefs;
  try {
    const raw = await AsyncStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeviceNotificationPrefs>;
      cachedPrefs = {
        lockScreenPreviews:
          typeof parsed.lockScreenPreviews === "boolean"
            ? parsed.lockScreenPreviews
            : DEFAULT_PREFS.lockScreenPreviews,
        inAppBanners:
          typeof parsed.inAppBanners === "boolean"
            ? parsed.inAppBanners
            : DEFAULT_PREFS.inAppBanners,
        inAppHaptics:
          typeof parsed.inAppHaptics === "boolean"
            ? parsed.inAppHaptics
            : DEFAULT_PREFS.inAppHaptics,
        soundEnabled:
          typeof parsed.soundEnabled === "boolean"
            ? parsed.soundEnabled
            : DEFAULT_PREFS.soundEnabled,
      };
    }
  } catch {
    // Keep defaults if storage cannot be read
  } finally {
    prefsLoaded = true;
  }
  return cachedPrefs;
}

export async function updateDeviceNotificationPrefs(
  patch: Partial<DeviceNotificationPrefs>,
): Promise<DeviceNotificationPrefs> {
  const current = await loadDeviceNotificationPrefs();
  cachedPrefs = { ...current, ...patch };
  try {
    await AsyncStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(cachedPrefs));
  } catch {
    // Best-effort persistence
  }
  prefListeners.forEach((listener) => {
    try {
      listener(cachedPrefs);
    } catch {
      // ignore listener errors
    }
  });
  if (
    patch.lockScreenPreviews !== undefined ||
    patch.soundEnabled !== undefined
  ) {
    void configureAndroidChannels().catch(() => {});
  }
  return cachedPrefs;
}

export function subscribeDeviceNotificationPrefs(
  listener: (prefs: DeviceNotificationPrefs) => void,
): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

export function subscribeForegroundPush(
  listener: (notification: import("expo-notifications").Notification) => void,
): () => void {
  foregroundPushListeners.add(listener);
  return () => {
    foregroundPushListeners.delete(listener);
  };
}

export function notifyForegroundPushReceived(
  notification: import("expo-notifications").Notification,
): void {
  foregroundPushListeners.forEach((listener) => {
    try {
      listener(notification);
    } catch {
      // ignore
    }
  });
}

/**
 * Tracks the currently open conversation so the OS notification handler
 * never interrupts the user for the chat they are actively viewing,
 * and automatically clears delivered tray notifications for that chat.
 */
export function setActiveNotificationConversation(id: string | null): void {
  activeConversationId = id;
  if (id) {
    void dismissNotificationsForConversation(id).catch(() => {});
  }
}

export function getActiveNotificationConversation(): string | null {
  return activeConversationId;
}

/**
 * Configures all Android notification channels with proper priority,
 * vibration patterns, lock-screen visibility, and badge support.
 */
export async function configureAndroidChannels(): Promise<void> {
  if (!supportsNativeNotifications || Platform.OS !== "android") return;
  const Notifications = await import("expo-notifications");
  const prefs = await loadDeviceNotificationPrefs();
  const contentVisibility = prefs.lockScreenPreviews
    ? Notifications.AndroidNotificationVisibility.PUBLIC
    : Notifications.AndroidNotificationVisibility.PRIVATE;
  const sound = prefs.soundEnabled ? "default" : null;

  await Promise.all([
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.MESSAGES, {
      name: "Messages",
      description: "Direct and group chat messages",
      importance: Notifications.AndroidImportance.HIGH,
      sound,
      enableVibrate: true,
      vibrationPattern: [0, 180, 120, 180],
      lightColor: "#F5B82E",
      showBadge: true,
      lockscreenVisibility: contentVisibility,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.LISTS, {
      name: "Group Lists & Payments",
      description: "Contributions, Group Savings, and Attendance updates",
      importance: Notifications.AndroidImportance.HIGH,
      sound,
      enableVibrate: true,
      vibrationPattern: [0, 160, 100, 160],
      lightColor: "#16A34A",
      showBadge: true,
      lockscreenVisibility: contentVisibility,
    }),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.GENERAL, {
      name: "Events & Updates",
      description: "Bookings, tickets, live rooms, and announcements",
      importance: Notifications.AndroidImportance.HIGH,
      sound,
      enableVibrate: true,
      lightColor: "#F5B82E",
      showBadge: true,
      lockscreenVisibility: contentVisibility,
    }),
    Notifications.setNotificationChannelAsync(
      NOTIFICATION_CHANNELS.INCOMING_CALLS,
      {
        name: "Incoming Calls",
        description: "Voice and video calls",
        importance: Notifications.AndroidImportance.MAX,
        sound: INCOMING_CALL_SOUND,
        enableVibrate: true,
        vibrationPattern: [0, 650, 850, 650],
        lightColor: "#16A34A",
        lockscreenVisibility:
          Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: true,
      },
    ),
    Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.CALLS, {
      name: "Calls",
      description: "Ongoing and incoming calls",
      importance: Notifications.AndroidImportance.MAX,
      sound: INCOMING_CALL_SOUND,
      enableVibrate: true,
      vibrationPattern: [0, 650, 850, 650],
      lightColor: "#16A34A",
      lockscreenVisibility:
        Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: true,
    }),
  ]);
}

/**
 * Registers interactive lock-screen & notification-tray actions:
 * - Messages: Inline Reply (without unlocking/opening) + Mark as Read
 * - Calls: Answer + Decline
 */
export async function configureNotificationCategories(): Promise<void> {
  if (!supportsNativeNotifications) return;
  const Notifications = await import("expo-notifications");
  await Promise.all([
    Notifications.setNotificationCategoryAsync(
      NOTIFICATION_CATEGORIES.CHAT_MESSAGE,
      [
        {
          identifier: NOTIFICATION_ACTIONS.REPLY,
          buttonTitle: "Reply",
          textInput: {
            submitButtonTitle: "Send",
            placeholder: "Write a reply…",
          },
          options: {
            opensAppToForeground: false,
          },
        },
        {
          identifier: NOTIFICATION_ACTIONS.MARK_READ,
          buttonTitle: "Mark as read",
          options: {
            opensAppToForeground: false,
          },
        },
      ],
    ),
    Notifications.setNotificationCategoryAsync(
      NOTIFICATION_CATEGORIES.INCOMING_CALL,
      [
        {
          identifier: NOTIFICATION_ACTIONS.ANSWER_CALL,
          buttonTitle: "Answer",
          options: {
            opensAppToForeground: true,
          },
        },
        {
          identifier: NOTIFICATION_ACTIONS.DECLINE_CALL,
          buttonTitle: "Decline",
          options: {
            isDestructive: true,
            opensAppToForeground: false,
          },
        },
      ],
    ),
  ]);
}

/**
 * Single authoritative notification setup for the entire app (replaces fragmented
 * `setNotificationHandler` calls across devicePush / callPushNotifications / CallContext).
 */
export async function configureNotificationEngine(): Promise<void> {
  if (!supportsNativeNotifications) return;
  await loadDeviceNotificationPrefs();
  const Notifications = await import("expo-notifications");

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as
        | { type?: string; conversationId?: string }
        | undefined;
      const isCall = data?.type === "incoming_call";
      if (isCall) {
        return {
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        };
      }

      const isForeground = AppState.currentState === "active";
      const inSameChat = Boolean(
        isForeground &&
          data?.conversationId &&
          data.conversationId === activeConversationId,
      );
      if (inSameChat) {
        return {
          shouldShowBanner: false,
          shouldShowList: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }

      const prefs = getCachedDeviceNotificationPrefs();
      // While the phone is unlocked & app is active, our rich custom NotificationPopupHost
      // handles heads-up display (with Quick Reply & avatars) unless the user disables it.
      if (isForeground && prefs.inAppBanners) {
        return {
          shouldShowBanner: false,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }

      // Phone is locked / backgrounded (or in-app banners disabled): show full OS notification.
      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: prefs.soundEnabled,
        shouldSetBadge: true,
      };
    },
  });

  if (!engineConfigured) {
    engineConfigured = true;
    await Promise.all([
      configureAndroidChannels().catch(() => {}),
      configureNotificationCategories().catch(() => {}),
    ]);
  }
}

/**
 * Fires a deduplicated lock-screen / tray OS notification if a real-time socket message
 * arrives while the phone is locked or app is backgrounded (closing the 10–30s socket
 * grace window where backend push may be skipped).
 */
export async function presentBackgroundChatNotification(input: {
  messageId?: string;
  conversationId: string;
  title: string;
  body: string;
  senderName?: string;
  isGroup?: boolean;
  userId?: string;
}): Promise<void> {
  if (!supportsNativeNotifications) return;
  if (AppState.currentState === "active") return;
  try {
    const Notifications = await import("expo-notifications");
    const prefs = await loadDeviceNotificationPrefs();
    const isList = isChatListMessage(input.body);
    const cleanBody = stripChatListTags(input.body) || "New message";
    const displayTitle =
      input.isGroup && input.senderName && input.senderName !== input.title
        ? `${input.title} · ${input.senderName}`
        : input.title || input.senderName || "New message";
    const displayBody = prefs.lockScreenPreviews
      ? cleanBody
      : "New message on Eventis";

    const identifier = input.messageId
      ? `chat_${input.conversationId}_${input.messageId}`
      : `chat_${input.conversationId}_${Date.now()}`;

    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: displayTitle,
        body: displayBody,
        sound: prefs.soundEnabled ? "default" : undefined,
        categoryIdentifier: NOTIFICATION_CATEGORIES.CHAT_MESSAGE,
        threadIdentifier: `chat_${input.conversationId}`,
        interruptionLevel: "active",
        data: {
          type: isList ? "chat_list" : "chat_message",
          conversationId: input.conversationId,
          messageId: input.messageId,
          ...(input.userId ? { userId: input.userId } : {}),
        },
      },
      trigger:
        Platform.OS === "android"
          ? {
              channelId: isList
                ? NOTIFICATION_CHANNELS.LISTS
                : NOTIFICATION_CHANNELS.MESSAGES,
            }
          : null,
    });
  } catch {
    // Best-effort — never crash background socket handlers
  }
}

/**
 * Fires a MAX-priority lock-screen Incoming Call notification (with Answer & Decline
 * buttons) when a 1-on-1 or group call arrives while the phone is locked/backgrounded.
 */
export async function presentIncomingCallNotification(input: {
  callId: string;
  conversationId: string;
  callerName: string;
  callType: "VOICE" | "VIDEO";
  isGroup?: boolean;
  roomName?: string;
  userId?: string;
}): Promise<void> {
  if (!supportsNativeNotifications) return;
  if (AppState.currentState === "active") return;
  try {
    const Notifications = await import("expo-notifications");
    const kindLabel = input.isGroup
      ? input.callType === "VIDEO"
        ? "Incoming group video call"
        : "Incoming group voice call"
      : input.callType === "VIDEO"
        ? "Incoming video call"
        : "Incoming voice call";
    await Notifications.scheduleNotificationAsync({
      identifier: `call_${input.callId}`,
      content: {
        title: input.callerName || "Incoming call",
        body: kindLabel,
        sound: INCOMING_CALL_SOUND,
        sticky: true,
        categoryIdentifier: NOTIFICATION_CATEGORIES.INCOMING_CALL,
        threadIdentifier: `call_${input.conversationId}`,
        interruptionLevel: "timeSensitive",
        data: {
          type: "incoming_call",
          callId: input.callId,
          conversationId: input.conversationId,
          callType: input.callType,
          isGroup: Boolean(input.isGroup),
          ...(input.roomName ? { roomName: input.roomName } : {}),
          ...(input.userId ? { userId: input.userId } : {}),
        },
      },
      trigger:
        Platform.OS === "android"
          ? { channelId: NOTIFICATION_CHANNELS.INCOMING_CALLS }
          : null,
    });
  } catch {
    // Best-effort
  }
}

/**
 * Dismisses the lock-screen Incoming Call notification as soon as the call
 * is answered, declined, cancelled, or ended.
 */
export async function dismissIncomingCallNotification(
  callId: string,
): Promise<void> {
  if (!supportsNativeNotifications || !callId) return;
  try {
    const Notifications = await import("expo-notifications");
    await Notifications.dismissNotificationAsync(`call_${callId}`).catch(
      () => {},
    );
  } catch {
    // ignore
  }
}

/**
 * Dismisses all delivered OS lock-screen / tray notifications belonging to a conversation
 * as soon as the user opens or marks that conversation read.
 */
export async function dismissNotificationsForConversation(
  conversationId: string,
): Promise<void> {
  if (!supportsNativeNotifications || !conversationId) return;
  try {
    const Notifications = await import("expo-notifications");
    const presented = await Notifications.getPresentedNotificationsAsync();
    const matching = presented.filter((item) => {
      const data = item.request.content.data as
        | { conversationId?: string }
        | undefined;
      return data?.conversationId === conversationId;
    });
    await Promise.all(
      matching.map((item) =>
        Notifications.dismissNotificationAsync(item.request.identifier).catch(
          () => {},
        ),
      ),
    );
  } catch {
    // ignore on platforms without presented-notifications support
  }
}

/**
 * Keeps the OS launcher app icon badge in sync with total unread messages + notifications.
 */
export async function syncAppBadgeCount(totalUnread: number): Promise<void> {
  if (!supportsNativeNotifications) return;
  const safe = Math.max(0, Math.min(999, Math.round(totalUnread)));
  if (safe === lastBadgeCount) return;
  lastBadgeCount = safe;
  try {
    const Notifications = await import("expo-notifications");
    await Notifications.setBadgeCountAsync(safe);
  } catch {
    // Some Android OEM launchers ignore setBadgeCountAsync; safe no-op
  }
}
