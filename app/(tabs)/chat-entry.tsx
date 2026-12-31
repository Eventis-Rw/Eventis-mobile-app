import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback } from "react";
import { View } from "react-native";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import { useAuth } from "@/context/AuthContext";

// The tab is an entry point; signed-in users open /chat via tabPress, guests see a clean sign-in gate.
// Guard fallback redirect with useFocusEffect because NativeTabs mounts all tab screens eagerly.
export default function ChatEntry() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      if (isLoading || !user) return;
      router.replace("/chat");
    }, [isLoading, user, router]),
  );

  if (isLoading) return null;
  if (!user) {
    return (
      <GuestAuthGateScreen
        icon="chatbubble-ellipses-outline"
        title="Chats & Calls"
        caption="Sign in to message friends, join group chats, and start voice or video calls."
      />
    );
  }
  return <View style={{ flex: 1 }} />;
}
