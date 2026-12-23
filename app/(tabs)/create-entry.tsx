import { useRouter } from "expo-router";
import React, { useEffect } from "react";
import { View } from "react-native";

import { GuestAuthGateScreen } from "@/components/GuestAuthGateScreen";
import { useAuth } from "@/context/AuthContext";
import { useOrganiserAccess } from "@/hooks/useOrganiserAccess";

export default function CreateEntryScreen() {
  const { user, isLoading, isRestoringOrganiser } = useAuth();
  const { hasOrganiserAccess } = useOrganiserAccess();
  const router = useRouter();

  // Safety net: if a signed-in user ever lands directly on create-entry without
  // the tabPress listener intercepting, route them cleanly instead of a blank screen.
  useEffect(() => {
    if (isLoading || isRestoringOrganiser || !user) return;
    if (user.isBusinessAccount || hasOrganiserAccess) {
      router.replace("/business/create-event" as any);
    } else {
      router.replace("/organiser" as any);
    }
  }, [isLoading, isRestoringOrganiser, user, hasOrganiserAccess, router]);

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
