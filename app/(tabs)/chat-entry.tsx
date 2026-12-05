import { Redirect } from "expo-router";
import React from "react";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import { useAuth } from "@/context/AuthContext";

// The tab is an entry point; signed-in users open /chat, guests see a clean sign-in gate.
export default function ChatEntry() {
  const { user, isLoading } = useAuth();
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
  return <Redirect href="/chat" />;
}
