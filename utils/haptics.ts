import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ExpoHaptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

export { ImpactFeedbackStyle, NotificationFeedbackType } from "expo-haptics";

const STORAGE_KEY = "@eventis_haptics_enabled_v1";

let hapticsEnabled = true;
let loaded = false;
const listeners = new Set<(enabled: boolean) => void>();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener(hapticsEnabled);
    } catch {
      // Ignore subscriber errors.
    }
  }
}

export function getHapticsEnabled(): boolean {
  return hapticsEnabled;
}

export async function loadHapticsEnabled(): Promise<boolean> {
  if (loaded) return hapticsEnabled;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw === "false") {
      hapticsEnabled = false;
      notifyListeners();
    } else if (raw === "true") {
      hapticsEnabled = true;
      notifyListeners();
    }
  } catch {
    // Keep default enabled state if storage is unavailable.
  }
  return hapticsEnabled;
}

export async function setHapticsEnabled(enabled: boolean): Promise<boolean> {
  hapticsEnabled = Boolean(enabled);
  loaded = true;
  notifyListeners();
  try {
    await AsyncStorage.setItem(STORAGE_KEY, hapticsEnabled ? "true" : "false");
  } catch {
    // Best-effort persistence.
  }
  return hapticsEnabled;
}

export function subscribeHapticsEnabled(listener: (enabled: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHapticsEnabled(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(getHapticsEnabled);

  useEffect(() => {
    void loadHapticsEnabled().then(setEnabled);
    return subscribeHapticsEnabled(setEnabled);
  }, []);

  const update = (next: boolean) => {
    void setHapticsEnabled(next);
  };

  return [enabled, update];
}

function runHaptic(fn: () => Promise<void>) {
  if (Platform.OS === "web" || !hapticsEnabled) return;
  void fn().catch(() => {});
}

export async function selectionAsync(): Promise<void> {
  if (Platform.OS === "web" || !hapticsEnabled) return;
  await ExpoHaptics.selectionAsync().catch(() => {});
}

export async function impactAsync(
  style: ExpoHaptics.ImpactFeedbackStyle = ExpoHaptics.ImpactFeedbackStyle.Medium,
): Promise<void> {
  if (Platform.OS === "web" || !hapticsEnabled) return;
  await ExpoHaptics.impactAsync(style).catch(() => {});
}

export async function notificationAsync(
  type: ExpoHaptics.NotificationFeedbackType = ExpoHaptics.NotificationFeedbackType.Success,
): Promise<void> {
  if (Platform.OS === "web" || !hapticsEnabled) return;
  await ExpoHaptics.notificationAsync(type).catch(() => {});
}

/** Crisp micro-detent for pull thresholds, filter pills, and tab switches. */
export function hapticTick() {
  runHaptic(() => ExpoHaptics.selectionAsync());
}

/** Light tactile tap for secondary buttons and navigation cues. */
export function hapticLight() {
  runHaptic(() => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light));
}

/** Satisfying medium tactile latch right as pull-to-refresh engages. */
export function hapticRefreshStart() {
  runHaptic(() => ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium));
}

/** Subtle confirmation pulse when a refresh completes with updated content. */
export function hapticRefreshDone() {
  runHaptic(() => ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success));
}

/** Gentle caution pulse for destructive dialogs and irreversible confirmations. */
export function hapticWarning() {
  runHaptic(() => ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Warning));
}
