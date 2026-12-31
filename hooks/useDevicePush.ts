import { useEffect } from "react";
import { AppState } from "react-native";
import { useRouter } from "expo-router";
import type { NotificationResponse } from "expo-notifications";

import { supportsPush, syncDevicePush } from "@/services/devicePush";
import {
  configureNotificationEngine,
  dismissNotificationsForConversation,
  NOTIFICATION_ACTIONS,
  notifyForegroundPushReceived,
} from "@/services/notificationEngine";
import { api } from "@/utils/apiClient";

type PushPayloadData = {
  userId?: string;
  service?: string;
  type?: string;
  conversationId?: string;
  callId?: string;
  eventId?: string;
  roomName?: string;
};

/**
 * Coordinates native push token registration, lock-screen / tray interactive actions
 * (Reply, Mark as read, Decline call), reliable deep-link routing on cold start or
 * lock-screen tap, and immediate foreground feed refresh.
 */
export function useDevicePush(userId?: string) {
  const router = useRouter();
  useEffect(() => {
    if (!supportsPush || !userId) return;
    let active = true;
    const subscriptions: { remove(): void }[] = [];
    const report = () =>
      console.warn("Device notifications could not be registered.");

    const routeFromData = (data: PushPayloadData) => {
      if (data.service === "FINDLOVE") {
        router.push(
          data.conversationId ? "/love/(tabs)/messages" : "/love/notifications",
        );
      } else if (data.type === "live_host_request") {
        router.push("/(tabs)/live");
      } else if (
        data.type === "live_session_started" &&
        typeof data.roomName === "string" &&
        data.roomName
      ) {
        router.push({
          pathname: "/live/[id]",
          params: { id: data.roomName },
        });
      } else if (typeof data.conversationId === "string" && data.conversationId) {
        void dismissNotificationsForConversation(data.conversationId);
        router.navigate({
          pathname: "/chat/[id]",
          params: { id: data.conversationId },
        });
      } else if (typeof data.eventId === "string" && data.eventId) {
        router.push({
          pathname: "/event/[id]",
          params: { id: data.eventId },
        });
      } else {
        router.push("/notifications");
      }
    };

    const handleActionOrOpen = async (
      response: NotificationResponse | null,
      n: typeof import("expo-notifications"),
    ) => {
      if (!active || !response) return;
      const data = (response.notification.request.content.data ??
        {}) as PushPayloadData;

      // Only reject when userId is explicitly present and belongs to a different signed-in account.
      if (data.userId && data.userId !== userId) return;

      const actionId = response.actionIdentifier;
      const notifId = response.notification.request.identifier;

      // 1. Lock-screen / tray Inline Reply (without needing to unlock or open chat)
      if (
        actionId === NOTIFICATION_ACTIONS.REPLY &&
        typeof data.conversationId === "string" &&
        data.conversationId
      ) {
        const replyText = (
          (response as { userText?: string }).userText ?? ""
        ).trim();
        if (replyText) {
          try {
            await api.post(
              `/api/v1/chat/conversations/${data.conversationId}/messages`,
              { content: replyText },
            );
            await api
              .post(`/api/v1/chat/conversations/${data.conversationId}/read`, {})
              .catch(() => {});
          } catch {
            // Best-effort background send
          }
        }
        await n.dismissNotificationAsync(notifId).catch(() => {});
        await dismissNotificationsForConversation(data.conversationId);
        return;
      }

      // 2. Lock-screen / tray Mark as Read
      if (
        actionId === NOTIFICATION_ACTIONS.MARK_READ &&
        typeof data.conversationId === "string" &&
        data.conversationId
      ) {
        await api
          .post(`/api/v1/chat/conversations/${data.conversationId}/read`, {})
          .catch(() => {});
        await n.dismissNotificationAsync(notifId).catch(() => {});
        await dismissNotificationsForConversation(data.conversationId);
        return;
      }

      // 3. Lock-screen / tray Decline Call
      if (
        actionId === NOTIFICATION_ACTIONS.DECLINE_CALL &&
        typeof data.callId === "string" &&
        data.callId
      ) {
        if (!data.callId.startsWith("group-")) {
          await api
            .patch(`/api/v1/chat/calls/${data.callId}`, { status: "REJECTED" })
            .catch(() => {});
        }
        await n.dismissNotificationAsync(notifId).catch(() => {});
        return;
      }

      // Incoming call answer / tap is handled by CallContext's dedicated listener.
      if (data.type === "incoming_call") return;

      // 4. Standard notification tap -> deep link
      routeFromData(data);
    };

    void import("expo-notifications")
      .then(async (n) => {
        if (!active) return;
        await configureNotificationEngine();

        let lastKey: string | undefined;
        const handle = (response: NotificationResponse | null) => {
          if (!response) return;
          const key = `${response.notification.request.identifier}:${response.actionIdentifier}`;
          if (lastKey === key) return;
          const data = response.notification.request.content.data as
            | PushPayloadData
            | undefined;
          if (
            data?.type === "incoming_call" &&
            response.actionIdentifier !== NOTIFICATION_ACTIONS.DECLINE_CALL
          ) {
            return;
          }
          lastKey = key;
          void handleActionOrOpen(response, n);
          n.clearLastNotificationResponse();
        };

        // Trigger immediate foreground feed refresh when any push lands while unlocked
        subscriptions.push(
          n.addNotificationReceivedListener((notification) => {
            if (!active) return;
            notifyForegroundPushReceived(notification);
          }),
        );

        subscriptions.push(n.addNotificationResponseReceivedListener(handle));
        handle(n.getLastNotificationResponse());

        const sync = (
          ask: boolean,
          token?: import("expo-notifications").DevicePushToken,
        ) => void syncDevicePush(() => active, ask, token).catch(report);

        subscriptions.push(
          n.addPushTokenListener((token) => sync(false, token)),
        );
        subscriptions.push(
          AppState.addEventListener("change", (state) => {
            if (state === "active") sync(false);
          }),
        );
        sync(true);
      })
      .catch(report);

    return () => {
      active = false;
      subscriptions.forEach((s) => s.remove());
    };
  }, [userId, router]);
}
