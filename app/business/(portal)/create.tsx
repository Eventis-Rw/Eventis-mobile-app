import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback } from "react";

// Keep existing links working after consolidating creation tools on Overview.
// Guard with useFocusEffect so eager tab mounting never hijacks another tab.
export default function CreateRedirect() {
  const router = useRouter();
  useFocusEffect(
    useCallback(() => {
      router.replace("/business/dashboard" as any);
    }, [router]),
  );
  return null;
}
