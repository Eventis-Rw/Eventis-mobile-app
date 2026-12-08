import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { configureNotificationEngine } from "@/services/notificationEngine";
import { api } from "@/utils/apiClient";

/**
 * Registers this device for "incoming call" push alerts and sends the token
 * to the backend. Uses the unified notificationEngine so channels and
 * foreground handlers never conflict across modules.
 */
export async function registerForCallPushToken(): Promise<void> {
  try {
    await configureNotificationEngine();
    let settings = await Notifications.getPermissionsAsync();
    if (!settings.granted) {
      settings = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
    }
    if (!settings.granted) return;
    const projectId =
      Constants.easConfig?.projectId ??
      (Constants.expoConfig?.extra?.eas?.projectId as string | undefined);
    const { data: token } = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    if (!token) return;
    await api.post("/api/v1/me/push-tokens", {
      token,
      platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
    });
  } catch {
    // Best-effort — calls still ring live while the app is foregrounded.
  }
}
