import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import {
  fetchPaymentMode,
  type AutomaticPaymentMode,
  type AutomaticPaymentPlatform,
} from "@/services/automaticPaymentsService";
import { ApiError } from "@/utils/apiClient";

export type PaymentModeState = AutomaticPaymentMode | "loading" | "error";

/**
 * The admin's live Manual/Automatic switch for one platform, kept fresh while the checkout
 * screen is open: re-read whenever the screen gains focus and whenever the app returns to
 * the foreground, so flipping the switch in the console reaches a screen that was already
 * open (e.g. the FindLove layout's membership redirect) without a restart.
 *
 * Failure handling matters here: silently defaulting to Manual showed the screenshot upload
 * even when the admin had chosen Automatic. Now:
 *  - 404 means the API predates the switch, which is manual-only, so Manual is correct;
 *  - any other failure on the first load becomes "error" (the screen offers a retry);
 *  - a failed background re-check keeps the mode we already know.
 */
export function usePaymentMode(platform: AutomaticPaymentPlatform, enabled: boolean) {
  const [mode, setMode] = useState<PaymentModeState>(enabled ? "loading" : "manual");
  const known = useRef<AutomaticPaymentMode | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const recheck = useCallback(async () => {
    if (!enabled) return;
    if (inFlight.current) return inFlight.current;
    const run = async () => {
      try {
        const next = await fetchPaymentMode(platform);
        known.current = next;
        if (mounted.current) setMode(next);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          known.current = "manual";
          if (mounted.current) setMode("manual");
          return;
        }
        console.warn(`Could not load the ${platform} payment mode:`, error);
        if (!known.current && mounted.current) setMode("error");
      }
    };
    const pending = run().finally(() => {
      inFlight.current = null;
    });
    inFlight.current = pending;
    return pending;
  }, [enabled, platform]);

  const retry = useCallback(() => {
    setMode("loading");
    void recheck();
  }, [recheck]);

  useFocusEffect(
    useCallback(() => {
      void recheck();
    }, [recheck]),
  );

  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void recheck();
    });
    return () => subscription.remove();
  }, [enabled, recheck]);

  return { mode, recheck, retry };
}
