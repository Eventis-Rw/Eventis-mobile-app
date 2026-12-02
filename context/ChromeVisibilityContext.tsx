import React, { createContext, useCallback, useContext, useMemo, useRef } from "react";
import { Animated, Easing, Platform } from "react-native";

interface ChromeVisibilityContextValue {
  /** 0 = fully visible, 1 = hidden (LinkedIn-style scroll hide). */
  progress: Animated.Value;
  setChromeHidden: (hidden: boolean) => void;
  showChrome: () => void;
}

const fallbackProgress = new Animated.Value(0);
const FALLBACK_VALUE: ChromeVisibilityContextValue = {
  progress: fallbackProgress,
  setChromeHidden: () => {},
  showChrome: () => {},
};

const ChromeVisibilityContext = createContext<ChromeVisibilityContextValue>(FALLBACK_VALUE);

export function ChromeVisibilityProvider({ children }: { children: React.ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  const hiddenRef = useRef(false);

  const setChromeHidden = useCallback(
    (hidden: boolean) => {
      if (hiddenRef.current === hidden) return;
      hiddenRef.current = hidden;
      Animated.timing(progress, {
        toValue: hidden ? 1 : 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== "web",
      }).start();
    },
    [progress],
  );

  const showChrome = useCallback(() => {
    setChromeHidden(false);
  }, [setChromeHidden]);

  const value = useMemo(
    () => ({ progress, setChromeHidden, showChrome }),
    [progress, setChromeHidden, showChrome],
  );

  return (
    <ChromeVisibilityContext.Provider value={value}>
      {children}
    </ChromeVisibilityContext.Provider>
  );
}

export function useChromeVisibility() {
  return useContext(ChromeVisibilityContext);
}
