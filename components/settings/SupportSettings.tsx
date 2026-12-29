import Constants from "expo-constants";
import { useRouter } from "expo-router";
import React, { useState } from "react";

import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { openEventisWebPage } from "@/utils/openEventisWeb";

export const APP_VERSION = Constants.expoConfig?.version ?? "1.0.0";

/** Help, problem reports, expandable legal documents and about. */
export function SupportSettings() {
  const router = useRouter();
  const [legalOpen, setLegalOpen] = useState(false);

  return (
    <SettingsGroup title="Support">
      <SettingsRow
        icon="help-circle-outline"
        label="Help center"
        external
        onPress={() => void openEventisWebPage("help")}
      />
      <SettingsRow
        icon="mail-outline"
        label="Contact us"
        external
        onPress={() => void openEventisWebPage("contact")}
      />
      <SettingsRow
        icon="flag-outline"
        label="Report a problem"
        onPress={() => router.push("/report-problem" as any)}
      />
      <SettingsRow
        icon="document-text-outline"
        label="Policies & legal"
        trailingIcon={legalOpen ? "chevron-up" : "chevron-down"}
        onPress={() => setLegalOpen((open) => !open)}
      />
      {legalOpen ? (
        <>
          <SettingsRow
            icon="reader-outline"
            label="Terms & Conditions"
            external
            onPress={() => void openEventisWebPage("terms")}
          />
          <SettingsRow
            icon="shield-outline"
            label="Privacy Policy"
            external
            onPress={() => void openEventisWebPage("privacy")}
          />
          <SettingsRow
            icon="people-outline"
            label="Community Guidelines"
            external
            onPress={() => void openEventisWebPage("guidelines")}
          />
          <SettingsRow
            icon="receipt-outline"
            label="Cancellation & Refund Policy"
            external
            onPress={() => void openEventisWebPage("refunds")}
          />
          <SettingsRow
            icon="ellipse-outline"
            label="Cookies Policy"
            external
            onPress={() => void openEventisWebPage("cookies")}
          />
          <SettingsRow
            icon="briefcase-outline"
            label="Organiser Agreement"
            external
            onPress={() => void openEventisWebPage("organiser")}
          />
        </>
      ) : null}
      <SettingsRow
        icon="information-circle-outline"
        label="About Eventis"
        sublabel={`Version ${APP_VERSION}`}
        onPress={() => router.push("/about" as any)}
      />
    </SettingsGroup>
  );
}
