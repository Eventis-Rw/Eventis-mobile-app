import Constants from "expo-constants";
import { useRouter } from "expo-router";
import React, { useState } from "react";

import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";

export const APP_VERSION = Constants.expoConfig?.version ?? "1.0.0";

/** Help, problem reports, expandable legal documents and about. */
export function SupportSettings() {
  const router = useRouter();
  const [legalOpen, setLegalOpen] = useState(false);

  return (
    <SettingsGroup title="Support">
      <SettingsRow icon="help-circle-outline" label="Help center" onPress={() => router.push("/help" as any)} />
      <SettingsRow icon="flag-outline" label="Report a problem" onPress={() => router.push("/report-problem" as any)} />
      <SettingsRow
        icon="document-text-outline"
        label="Policies & legal"
        trailingIcon={legalOpen ? "chevron-up" : "chevron-down"}
        onPress={() => setLegalOpen((open) => !open)}
      />
      {legalOpen ? (
        <>
          <SettingsRow icon="reader-outline" label="Terms & Conditions" onPress={() => router.push("/legal/terms" as any)} />
          <SettingsRow icon="shield-outline" label="Privacy Policy" onPress={() => router.push("/legal/privacy" as any)} />
          <SettingsRow icon="people-outline" label="Community Guidelines" onPress={() => router.push("/legal/guidelines" as any)} />
          <SettingsRow icon="receipt-outline" label="Cancellation & Refund Policy" onPress={() => router.push("/legal/refunds" as any)} />
          <SettingsRow icon="ellipse-outline" label="Cookies Policy" onPress={() => router.push("/legal/cookies" as any)} />
          <SettingsRow icon="briefcase-outline" label="Organiser Agreement" onPress={() => router.push("/legal/organiser" as any)} />
        </>
      ) : null}
      <SettingsRow icon="information-circle-outline" label="About Eventis" sublabel={`Version ${APP_VERSION}`} onPress={() => router.push("/about" as any)} />
    </SettingsGroup>
  );
}
