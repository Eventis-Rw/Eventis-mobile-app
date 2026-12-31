import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback } from "react";
import { View } from "react-native";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import { useAuth } from "@/context/AuthContext";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";

// The tab is an entry point; signed-in users open /love via tabPress, guests see a clean sign-in gate.
// Guard fallback redirect with useFocusEffect because NativeTabs mounts all tab screens eagerly.
export default function FindLoveEntry() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      if (isLoading || !user) return;
      router.replace((FIND_LOVE_ENABLED ? "/love" : "/(tabs)") as any);
    }, [isLoading, user, router]),
  );

  if (isLoading) return null;
  if (!user) {
    return (
      <GuestAuthGateScreen
        icon="heart-outline"
        title="FindLove"
        caption="Sign in to meet verified people and start meaningful conversations."
      />
    );
  }
  return <View style={{ flex: 1 }} />;
}
