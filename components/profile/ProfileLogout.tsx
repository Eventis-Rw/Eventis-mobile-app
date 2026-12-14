import React, { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";

import { ChatConfirmDialog } from "@/components/ChatConfirmDialog";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsPrimitives";
import { useAuth } from "@/context/AuthContext";

export function ProfileLogout() {
  const { logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const doLogout = async () => {
    if (busy) return;
    // Close the confirmation modal BEFORE clearing auth state so Android never
    // unmounts an open native Dialog window mid-navigation transition.
    setConfirming(false);
    setBusy(true);
    setError(null);
    if (Platform.OS !== "web") {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    try {
      await logout();
    } catch {
      if (mountedRef.current) {
        setError("We couldn't log you out. Please try again.");
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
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
