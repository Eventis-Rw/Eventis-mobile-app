import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

function runHaptic(fn: () => Promise<void>) {
  if (Platform.OS === "web") return;
  void fn().catch(() => {});
}

/** Crisp micro-detent for pull thresholds, filter pills, and tab switches. */
export function hapticTick() {
  runHaptic(() => Haptics.selectionAsync());
}

/** Light tactile tap for secondary buttons and navigation cues. */
export function hapticLight() {
  runHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

/** Satisfying medium tactile latch right as pull-to-refresh engages. */
export function hapticRefreshStart() {
  runHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
}

/** Subtle confirmation pulse when a refresh completes with updated content. */
export function hapticRefreshDone() {
  runHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** Gentle caution pulse for destructive dialogs and irreversible confirmations. */
export function hapticWarning() {
  runHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
}
