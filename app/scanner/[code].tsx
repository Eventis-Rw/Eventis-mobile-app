import { Redirect, useLocalSearchParams } from "expo-router";
import React from "react";

/** Deep-link entry: `mobile://scanner/GT7K-2M9P` forwards straight into Door Scanner with code pre-filled. */
export default function ScannerDeepLinkScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const clean = typeof code === "string" ? code.trim() : "";
  return (
    <Redirect
      href={
        clean
          ? (`/scanner?code=${encodeURIComponent(clean)}` as any)
          : ("/scanner" as any)
      }
    />
  );
}
