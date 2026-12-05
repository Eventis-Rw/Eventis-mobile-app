import React from "react";
import { View } from "react-native";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import { useAuth } from "@/context/AuthContext";

export default function CreateEntryScreen() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) {
    return (
      <GuestAuthGateScreen
        icon="add-circle-outline"
        title="Create on Eventis"
        caption="Sign in to publish events, share stories, and reach people near you."
      />
    );
  }
  return <View style={{ flex: 1 }} />;
}
