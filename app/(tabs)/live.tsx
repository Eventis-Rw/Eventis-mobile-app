import React from "react";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import LiveExperience from "@/components/live/LiveExperience";
import { useAuth } from "@/context/AuthContext";

export default function LiveTabScreen() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) {
    return (
      <GuestAuthGateScreen
        icon="videocam-outline"
        title="Eventis Live"
        caption="Sign in to watch live streams, join live chat, or broadcast your own event."
      />
    );
  }
  return <LiveExperience />;
}
