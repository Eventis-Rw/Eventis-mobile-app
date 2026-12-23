import { useRouter } from "expo-router";
import React from "react";

import { SettingsGroup, SettingsRow, SettingsToggleRow } from "@/components/settings/SettingsPrimitives";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { updateDeviceNotificationPrefs } from "@/services/notificationEngine";
import type { AccountCapabilities } from "@/utils/accountCapabilities";
import { hapticTick, useHapticsEnabled } from "@/utils/haptics";

function summarise(categories: string[], location?: string) {
  const parts = [
    categories.length
      ? categories.length <= 2
        ? categories.join(", ")
        : `${categories.slice(0, 2).join(", ")} +${categories.length - 2}`
      : "No categories yet",
    location,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** App-wide preferences: haptics and discovery preferences. */
export function PreferenceSettings({ capabilities }: { capabilities?: AccountCapabilities }) {
  const router = useRouter();
  const discovery = useDiscoveryPreferences();
  const [hapticsEnabled, setHapticsEnabled] = useHapticsEnabled();
  const showDiscovery = !!capabilities?.settings.discoveryPreferences && discovery.enabled;

  const sublabel = discovery.isLoading
    ? "Loading…"
    : discovery.error
      ? "Couldn't load. Tap to retry"
      : summarise(discovery.preferences?.categories ?? [], discovery.preferences?.location);

  return (
    <SettingsGroup title="Preferences">
      <SettingsToggleRow
        icon="phone-portrait-outline"
        label="Haptic feedback"
        sublabel="Vibration on taps, switches and refreshes"
        value={hapticsEnabled}
        onChange={(next) => {
          setHapticsEnabled(next);
          void updateDeviceNotificationPrefs({ inAppHaptics: next });
          if (next) hapticTick();
        }}
      />
      {showDiscovery ? (
        <SettingsRow
          icon="compass-outline"
          label="Categories & location"
          sublabel={sublabel}
          onPress={discovery.error ? () => void discovery.reload() : () => router.push("/preferences" as any)}
        />
      ) : null}
    </SettingsGroup>
  );
}
