import { useEffect } from "react";

import {
  isLocationEventNotificationsEnabled,
  LOCATION_EVENT_NOTIFICATIONS_ENABLED,
  startLocationEventNotifications,
  stopLocationEventNotifications,
} from "@/services/locationEventNotifications";

/**
 * Keeps the native task in sync with the signed-in account. Permission prompts
 * are deliberately opt-in; call requestLocationEventNotifications from the
 * location-notifications setting or onboarding action.
 */
export function useLocationEventNotifications(isAuthenticated: boolean) {
  useEffect(() => {
    if (!LOCATION_EVENT_NOTIFICATIONS_ENABLED || !isAuthenticated) {
      void stopLocationEventNotifications().catch(() => {});
      return;
    }
    void isLocationEventNotificationsEnabled().then((enabled) => {
      if (enabled) void startLocationEventNotifications().catch(() => {});
    });
  }, [isAuthenticated]);
}
