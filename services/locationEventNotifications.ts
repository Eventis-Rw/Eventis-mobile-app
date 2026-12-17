import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";

import { api } from "@/utils/apiClient";

export const LOCATION_EVENT_TASK = "eventis-location-event-notifications";
export const LOCATION_EVENT_NOTIFICATIONS_ENABLED =
  process.env.EXPO_PUBLIC_LOCATION_EVENT_NOTIFICATIONS === "true";

const ENABLED_KEY = "@eventis_location_event_notifications_enabled";
const MIN_UPDATE_DISTANCE_METRES = 100;
const MIN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

async function postLocation(location: Location.LocationObject): Promise<void> {
  // apiClient adds the current access token and refreshes it when necessary.
  // Do not persist coordinates locally or put credentials in the task payload.
  await api.post("/api/v1/me/location", {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: location.coords.accuracy,
    timestamp: new Date(location.timestamp).toISOString(),
  });
}

if (!TaskManager.isTaskDefined(LOCATION_EVENT_TASK)) {
  TaskManager.defineTask(LOCATION_EVENT_TASK, async ({ data, error }) => {
    if (error || !data) return;
    if (!(await isLocationEventNotificationsEnabled())) return;
    const locations = (data as { locations?: Location.LocationObject[] }).locations;
    const location = locations?.[locations.length - 1];
    if (!location) return;

    try {
      await postLocation(location);
    } catch {
      // Background tasks must finish quickly and are retried by the next update.
    }
  });
}

export async function isLocationEventNotificationsEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(ENABLED_KEY)) === "true";
}

export async function setLocationEventNotificationsEnabled(enabled: boolean) {
  await AsyncStorage.setItem(ENABLED_KEY, String(enabled));
  if (enabled) return startLocationEventNotifications();
  await stopLocationEventNotifications();
}

export async function startLocationEventNotifications(): Promise<boolean> {
  if (!LOCATION_EVENT_NOTIFICATIONS_ENABLED || Platform.OS === "web") return false;
  const foreground = await Location.getForegroundPermissionsAsync();
  if (!foreground.granted) return false;
  const background = await Location.getBackgroundPermissionsAsync();
  if (!background.granted) return false;

  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_EVENT_TASK);
  if (!running) {
    await Location.startLocationUpdatesAsync(LOCATION_EVENT_TASK, {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: MIN_UPDATE_DISTANCE_METRES,
      deferredUpdatesDistance: MIN_UPDATE_DISTANCE_METRES,
      deferredUpdatesInterval: MIN_UPDATE_INTERVAL_MS,
      pausesUpdatesAutomatically: true,
      activityType: Location.ActivityType.OtherNavigation,
      showsBackgroundLocationIndicator: false,
      ...(Platform.OS === "android"
        ? {
            foregroundService: {
              notificationTitle: "Eventis nearby events",
              notificationBody: "Eventis checks for events near you.",
              notificationColor: "#F5B82E",
            },
          }
        : {}),
    });
  }

  // A newly enabled task does not necessarily receive a native update while
  // the user is stationary. Post one immediately so nearby events are checked
  // without waiting for movement or the deferred update interval.
  try {
    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    await postLocation(current);
  } catch {
    // The next native background update will retry the location check.
  }
  return true;
}

export async function stopLocationEventNotifications(): Promise<void> {
  if (Platform.OS === "web") return;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_EVENT_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_EVENT_TASK);
  }
}

export async function requestLocationEventNotifications(): Promise<boolean> {
  if (!LOCATION_EVENT_NOTIFICATIONS_ENABLED || Platform.OS === "web") return false;
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) return false;
  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted) return false;
  await AsyncStorage.setItem(ENABLED_KEY, "true");
  return startLocationEventNotifications();
}
