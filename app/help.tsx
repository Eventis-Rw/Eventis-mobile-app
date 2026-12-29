import { useRouter } from "expo-router";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { ProfileSubHeader } from "@/components/profile/ProfileSubHeader";
import { SectionState } from "@/components/profile/ProfileSection";
import { useColors } from "@/hooks/useColors";
import { EVENTIS_WEB_URLS, openEventisWebPage } from "@/utils/openEventisWeb";

/** Deep-link fallback: opens the official Eventis Help Center on eventis.today/help. */
export default function HelpScreen() {
  const colors = useColors();
  const router = useRouter();

  useEffect(() => {
    void openEventisWebPage("help").finally(() => {
      if (router.canGoBack()) {
        router.back();
      }
    });
  }, [router]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ProfileSubHeader title="Help center" />
      <View style={styles.content}>
        <SectionState
          kind="empty"
          icon="help-circle-outline"
          title="Opening Help Center"
          message={`Viewing ${EVENTIS_WEB_URLS.help} in your browser.`}
          actionLabel="Open Help Center"
          onAction={() => void openEventisWebPage("help")}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1, padding: 16, justifyContent: "center" },
});
