import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect } from "react";

import { LoveScreenShell } from "@/components/love/LoveScreenShell";
import { SectionState } from "@/components/profile/ProfileSection";
import {
  EVENTIS_WEB_URLS,
  openEventisWebPage,
  type EventisWebPageKey,
} from "@/utils/openEventisWeb";

function resolveFindLoveKey(doc: string | undefined): EventisWebPageKey {
  if (doc === "guidelines") return "findloveGuidelines";
  if (doc === "privacy") return "findlovePrivacy";
  return "findloveTerms";
}

/**
 * Deep-link fallback: opens Find Love policies directly on https://eventis.today/legal/findlove*.
 */
export default function LovePoliciesScreen() {
  const router = useRouter();
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  const key = resolveFindLoveKey(doc);

  useEffect(() => {
    void openEventisWebPage(key).finally(() => {
      if (router.canGoBack()) {
        router.back();
      }
    });
  }, [key, router]);

  return (
    <LoveScreenShell
      title="Find Love policies"
      onBack={() =>
        router.canGoBack() ? router.back() : router.replace("/love/(tabs)/me" as any)
      }
    >
      <SectionState
        kind="empty"
        icon="document-text-outline"
        title="Opening Find Love policies"
        message={`Viewing ${EVENTIS_WEB_URLS[key]} in your browser.`}
        actionLabel="Open in browser"
        onAction={() => void openEventisWebPage(key)}
      />
    </LoveScreenShell>
  );
}
