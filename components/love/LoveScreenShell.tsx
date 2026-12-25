import React, { type ComponentRef, useRef } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import {
  FloatingGlassHeader,
  floatingHeaderClearance,
} from "@/components/FloatingGlassHeader";
import { LoveAtmosphere } from "@/components/love/LoveAtmosphere";
import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import { useColors } from "@/hooks/useColors";

/** Floating liquid-glass header + scrolling body for FindLove sub-screens. */
export function LoveScreenShell({
  title,
  onBack,
  stepLabel,
  right,
  children,
}: {
  title: string;
  onBack: () => void;
  stepLabel?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const insets = useAppSafeAreaInsets();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const headerClearance = floatingHeaderClearance(insets.top, stepLabel ? 16 : 12);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <LoveAtmosphere />

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.content,
          { paddingTop: headerClearance, paddingBottom: insets.bottom + 40 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>

      <FloatingGlassHeader
        title={title}
        subtitle={stepLabel}
        topInset={insets.top}
        onBack={onBack}
        onTitlePress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
        right={right}
        maxWidth={680}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, gap: 18 },
});
