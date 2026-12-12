import { useRouter } from "expo-router";
import React from "react";

import { EventisHeader } from "@/components/EventisHeader";

/** Back + title bar for screens opened from the profile (ticket, organiser profile, saved events). */
export function ProfileSubHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <EventisHeader
      title={title}
      align="center"
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile" as any))}
      right={right}
    />
  );
}
