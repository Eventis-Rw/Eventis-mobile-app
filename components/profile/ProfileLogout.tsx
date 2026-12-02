import React, { useState } from "react";
import { View } from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { useAuth } from "@/context/AuthContext";

export function ProfileLogout() {
  const { logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doLogout = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await logout();
      setConfirming(false);
    } catch {
      setConfirming(false);
      setError("We couldn't log you out. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <SettingsGroup title="Account" footer={error ?? undefined} footerTone="error">
        <SettingsRow icon="log-out-outline" label="Log out" destructive busy={busy}
          onPress={busy ? undefined : () => setConfirming(true)} />
      </SettingsGroup>
      <ChatConfirmDialog visible={confirming} title="Log out of Eventis?"
        description="You can keep exploring events after logging out."
        confirmLabel="Log out" destructive busy={busy}
        onConfirm={() => void doLogout()} onClose={() => { if (!busy) setConfirming(false); }} />
    </View>
  );
}
