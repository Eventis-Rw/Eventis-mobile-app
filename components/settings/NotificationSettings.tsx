import React from "react";

import { SettingsGroup, SettingsRow, SettingsToggleRow } from "@/components/settings/SettingsPrimitives";
import { useNotificationPreferences, type NotificationKey } from "@/hooks/useNotificationPreferences";
import type { AccountCapabilities } from "@/utils/accountCapabilities";

type IconName = React.ComponentProps<typeof SettingsToggleRow>["icon"];

interface ToggleDef {
  key: NotificationKey;
  icon: IconName;
  label: string;
  sublabel: string;
}

/**
 * Eventis notification topics. Device-level lock screen, banner and sound
 * controls are managed by the phone's own notification settings.
 */
export function NotificationSettings({ capabilities }: { capabilities: AccountCapabilities }) {
  const notifications = useNotificationPreferences();

  if (!capabilities.settings.notifications || !notifications.enabled) return null;

  const toggles: ToggleDef[] = [
    {
      key: "eventUpdates",
      icon: "ticket-outline",
      label: "Bookings & tickets",
      sublabel: "Confirmations and event reminders",
    },
    {
      key: "eventRecommendations",
      icon: "location-outline",
      label: "Events near you",
      sublabel: "Nearby picks based on your location",
    },
    {
      key: "categoryUpdates",
      icon: "pricetags-outline",
      label: "Category updates",
      sublabel: "New events in your favourite categories",
    },
    ...(capabilities.settings.savedOrganiserNotifications
      ? [
          {
            key: "savedOrganiserUpdates" as const,
            icon: "bookmark-outline" as const,
            label: "Saved organisers",
            sublabel: "New drops from organisers you follow",
          },
        ]
      : []),
    {
      key: "promotional",
      icon: "megaphone-outline",
      label: "Featured & news",
      sublabel: "Highlights and product updates",
    },
  ];

  if (notifications.isLoading) {
    return (
      <SettingsGroup title="Notifications">
        <SettingsRow icon="notifications-outline" label="Notifications" sublabel="Loading…" />
      </SettingsGroup>
    );
  }

  if (notifications.loadError || !notifications.preferences) {
    return (
      <SettingsGroup title="Notifications" footer={notifications.loadError ?? undefined} footerTone="error">
        <SettingsRow
          icon="refresh-outline"
          label="Couldn't load notification settings"
          sublabel="Tap to retry"
          onPress={() => void notifications.reload()}
        />
      </SettingsGroup>
    );
  }

  const prefs = notifications.preferences;
  return (
    <SettingsGroup
      title="Notifications"
      footer={notifications.saveError ?? undefined}
      footerTone={notifications.saveError ? "error" : "muted"}
    >
      {toggles.map((t) => (
        <SettingsToggleRow
          key={t.key}
          icon={t.icon}
          label={t.label}
          sublabel={t.sublabel}
          value={prefs[t.key]}
          pending={notifications.isPending(t.key)}
          onChange={(value) => void notifications.toggle(t.key, value)}
        />
      ))}
    </SettingsGroup>
  );
}
