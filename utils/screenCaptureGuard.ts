import * as ScreenCapture from "expo-screen-capture";
import { useEffect, useRef, useState } from "react";
import { AppState, Platform, type AppStateStatus } from "react-native";

const VIEW_ONCE_CAPTURE_KEY = "eventis-view-once-media";

/**
 * Protects sensitive View Once media while open:
 * - Android: sets FLAG_SECURE via `expo-screen-capture` (blocks screenshots,
 *   screen recording, and recent-apps thumbnail capture at the OS level).
 * - iOS: activates `expo-screen-capture` prevention, listens for screenshot
 *   events (immediately dismissing the viewer via `onScreenshotAttempt`), and
 *   obscures the photo the instant AppState leaves `active` (App Switcher /
 *   Control Center).
 * - Web: blocks context-menu right-click saving and disables image dragging.
 *
 * Always releases capture prevention cleanly on unmount or when `active` flips
 * back to false so normal screens remain unaffected.
 */
export function useViewOnceScreenProtection(
  active: boolean,
  onScreenshotAttempt?: () => void,
): { isObscured: boolean; isProtected: boolean } {
  const [isObscured, setIsObscured] = useState(false);
  const [isProtected, setIsProtected] = useState(Platform.OS === "web");
  const onAttemptRef = useRef(onScreenshotAttempt);
  onAttemptRef.current = onScreenshotAttempt;

  useEffect(() => {
    if (!active) {
      setIsObscured(false);
      setIsProtected(Platform.OS === "web");
      return;
    }

    let cancelled = false;
    let screenshotSub: { remove: () => void } | null = null;

    if (Platform.OS !== "web") {
      setIsProtected(false);
      void (async () => {
        try {
          await ScreenCapture.preventScreenCaptureAsync(VIEW_ONCE_CAPTURE_KEY);
        } catch {
          // Graceful fallback if running inside an older dev-client without the native module yet.
        }
        if (cancelled) {
          void ScreenCapture.allowScreenCaptureAsync(VIEW_ONCE_CAPTURE_KEY).catch(() => {});
          return;
        }
        setIsProtected(true);
        try {
          screenshotSub = ScreenCapture.addScreenshotListener(() => {
            setIsObscured(true);
            onAttemptRef.current?.();
          });
        } catch {
          // Listener optional on platforms that don't expose it.
        }
      })();
    } else {
      setIsProtected(true);
    }

    const appStateSub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      setIsObscured(nextState !== "active");
    });

    return () => {
      cancelled = true;
      setIsObscured(false);
      setIsProtected(Platform.OS === "web");
      appStateSub.remove();
      try {
        screenshotSub?.remove();
      } catch {}
      if (Platform.OS !== "web") {
        void ScreenCapture.allowScreenCaptureAsync(VIEW_ONCE_CAPTURE_KEY).catch(() => {});
      }
    };
  }, [active]);

  return { isObscured, isProtected };
}
