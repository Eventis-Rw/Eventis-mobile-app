import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { Animated, Easing, Platform } from "react-native";

interface ChromeVisibilityContextValue {
  /** 0 = fully visible, 1 = hidden (scroll-collapsed chrome). */
  progress: Animated.Value;
  /** Reactive mirror of whether scroll-collapsed chrome is currently active. */
  isChromeHidden: boolean;
  setChromeHidden: (hidden: boolean) => void;
  showChrome: () => void;
}

const fallbackProgress = new Animated.Value(0);
const FALLBACK_VALUE: ChromeVisibilityContextValue = {
  progress: fallbackProgress,
  isChromeHidden: false,
  setChromeHidden: () => {},
  showChrome: () => {},
};

const ChromeVisibilityContext = createContext<ChromeVisibilityContextValue>(FALLBACK_VALUE);

export function ChromeVisibilityProvider({ children }: { children: React.ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  const hiddenRef = useRef(false);
  const [isChromeHidden, setIsChromeHidden] = useState(false);

  const setChromeHidden = useCallback(
    (hidden: boolean) => {
      if (hiddenRef.current === hidden) return;
      hiddenRef.current = hidden;
      setIsChromeHidden(hidden);
      Animated.timing(progress, {
        toValue: hidden ? 1 : 0,
        duration: 220,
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
    () => ({ progress, isChromeHidden, setChromeHidden, showChrome }),
    [progress, isChromeHidden, setChromeHidden, showChrome],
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
