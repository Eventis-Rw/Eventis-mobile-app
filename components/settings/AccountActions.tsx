import { useRouter } from "expo-router";
import React from "react";

import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";

export function AccountActions() {
  const router = useRouter();

  return (
      <SettingsGroup title="Account actions">
        <SettingsRow
          icon="trash-outline"
          label="Delete account"
          sublabel="Permanently remove your account and data"
          destructive
          onPress={() => router.push("/delete-account" as any)}
        />
      </SettingsGroup>
  );
}
