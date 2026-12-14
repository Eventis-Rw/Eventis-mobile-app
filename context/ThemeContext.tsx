import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useColorScheme } from "react-native";

export type ColorScheme = "light" | "dark";
export type ThemePreference = "system" | ColorScheme;

const STORAGE_KEY = "@eventis_color_scheme";

interface ThemeContextValue {
  preference: ThemePreference;
  scheme: ColorScheme;
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Eventis uses one unified Obsidian + Amber-Gold theme (default: locked to "dark").
 * Pass `followSystem` inside FindLove's layout so FindLove remains completely untouched
 * and continues adopting the device's light/dark theme independently.
 */
export function ThemeProvider({
  children,
  followSystem = false,
}: {
  children: React.ReactNode;
  followSystem?: boolean;
}) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>("system");

  useEffect(() => {
    if (!followSystem) return;
    AsyncStorage.getItem(STORAGE_KEY).then((stored) => {
      if (stored === "system" || stored === "light" || stored === "dark") {
        setPreferenceState(stored);
      }
    });
  }, [followSystem]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      if (!followSystem) return;
      setPreferenceState(next);
      void AsyncStorage.setItem(STORAGE_KEY, next);
    },
    [followSystem],
  );

  const scheme: ColorScheme = followSystem
    ? preference === "system"
      ? systemScheme === "dark"
        ? "dark"
        : "light"
      : preference
    : "dark";

  return (
    <ThemeContext.Provider
      value={{
        preference: followSystem ? preference : "dark",
        scheme,
        setPreference,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
