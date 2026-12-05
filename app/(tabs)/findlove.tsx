import { Redirect } from "expo-router";
import React from "react";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import { useAuth } from "@/context/AuthContext";
import { FIND_LOVE_ENABLED } from "@/services/findLoveService";

// The tab is an entry point; signed-in users open /love, guests see a clean sign-in gate.
export default function FindLoveEntry() {
  const { user, isLoading } = useAuth();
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
  return <Redirect href={(FIND_LOVE_ENABLED ? "/love" : "/(tabs)") as any} />;
}
