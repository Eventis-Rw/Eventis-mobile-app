import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { ProfileSubHeader } from "@/components/profile/ProfileSubHeader";
import { SectionState } from "@/components/profile/ProfileSection";
import { useColors } from "@/hooks/useColors";
import {
  EVENTIS_WEB_URLS,
  openEventisWebPage,
  type EventisWebPageKey,
} from "@/utils/openEventisWeb";

const LEGAL_WEB_KEYS: ReadonlySet<EventisWebPageKey> = new Set([
  "terms",
  "privacy",
  "cookies",
  "refunds",
  "guidelines",
  "organiser",
  "findloveTerms",
  "findlovePrivacy",
  "findloveGuidelines",
]);

function resolveWebKey(doc: string | undefined): EventisWebPageKey | null {
  if (!doc) return null;
  if (LEGAL_WEB_KEYS.has(doc as EventisWebPageKey)) {
    return doc as EventisWebPageKey;
  }
  return null;
}

/** Deep-link fallback: opens `/legal/<doc>` on https://eventis.today/legal/<doc>. */
export default function LegalScreen() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const colors = useColors();
  const router = useRouter();
  const key = resolveWebKey(doc);

  useEffect(() => {
    if (!key) return;
    void openEventisWebPage(key).finally(() => {
      if (router.canGoBack()) {
        router.back();
      }
    });
  }, [key, router]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ProfileSubHeader title="Legal" />
      <View style={styles.content}>
        {key ? (
          <SectionState
            kind="empty"
            icon="document-text-outline"
            title="Opening policy on eventis.today"
            message={`Viewing ${EVENTIS_WEB_URLS[key]} in your browser.`}
            actionLabel="Open in browser"
            onAction={() => void openEventisWebPage(key)}
          />
        ) : (
          <SectionState
            kind="empty"
            icon="document-text-outline"
            title="Page not found"
            message="This document doesn't exist."
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, padding: 16, justifyContent: "center" },
});
