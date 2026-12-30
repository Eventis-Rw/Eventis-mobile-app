import { useRouter } from "expo-router";
import React from "react";

import { GroupToolsFab } from "@/components/GroupToolsFab";
import { mainTabBarHeight } from "@/constants/tabLayout";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";
import type { AssistantPlatform } from "@/services/assistantService";

/** Floating button that opens Evie. Draggable, so it never has to cover what's underneath. */
export function EvieFab({ platform, visible }: { platform: AssistantPlatform; visible: boolean }) {
  const router = useRouter();
  const colors = useColors();
  const insets = useAppSafeAreaInsets();

  return (
    <GroupToolsFab
      visible={visible}
      icon="chatbubble-ellipses"
      label="Chat with Evie, the support assistant"
      hint="Tap to ask a question, or drag to move the button"
      accentColor={colors.primary}
      topOffset={insets.top + 64}
      bottomOffset={mainTabBarHeight(insets.bottom)}
      onPress={() => router.push(`/assistant?platform=${platform}` as any)}
    />
  );
}
