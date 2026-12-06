import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";

import { useAuth } from "@/context/AuthContext";
import {
  clearLovePasscode,
  markPasscodePrompted,
  readLovePasscodeRecord,
  readPasscodePrompted,
  saveLovePasscode,
  verifyLovePasscode,
} from "@/utils/findLovePasscode";

interface FindLovePasscodeContextValue {
  /** True while loading the user's stored passcode status from device storage. */
  isLoading: boolean;
  /** Whether a 6-digit privacy passcode is currently enabled for this user. */
  hasPasscode: boolean;
  /** Whether FindLove is currently locked and requires entering the 6-digit passcode. */
  isLocked: boolean;
  /** Whether the user has already seen the optional post-verification passcode setup prompt. */
  hasSeenSetupPrompt: boolean;
  /** Saves a new 6-digit passcode (hashed with salt) and unlocks the current session. */
  setPasscode: (pin: string) => Promise<void>;
  /** Verifies a 6-digit passcode against the stored hash. */
  verifyPin: (pin: string) => Promise<boolean>;
  /** Verifies the 6-digit passcode and unlocks FindLove if it matches. */
  unlockWithPin: (pin: string) => Promise<boolean>;
  /** Removes the stored passcode (e.g., after verifying current PIN or resetting on logout). */
  removePasscode: () => Promise<void>;
  /** Immediately locks FindLove if a passcode is enabled. */
  lockNow: () => void;
  /** Marks the post-verification passcode prompt as seen (when skipped). */
  dismissSetupPrompt: () => Promise<void>;
}

const FindLovePasscodeContext =
  createContext<FindLovePasscodeContextValue | null>(null);

export function FindLovePasscodeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [isLoading, setIsLoading] = useState(true);
  const [hasPasscode, setHasPasscode] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [hasSeenSetupPrompt, setHasSeenSetupPrompt] = useState(false);
  const appStateRef = useRef<string>(AppState.currentState ?? "active");

  useEffect(() => {
    let active = true;
    if (!userId) {
      setHasPasscode(false);
      setIsLocked(false);
      setHasSeenSetupPrompt(false);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    void Promise.all([
      readLovePasscodeRecord(userId),
      readPasscodePrompted(userId),
    ])
      .then(([record, prompted]) => {
        if (!active) return;
        const enabled = Boolean(record);
        setHasPasscode(enabled);
        // Lock on fresh entry into FindLove whenever a passcode is configured.
        setIsLocked(enabled);
        setHasSeenSetupPrompt(prompted || enabled);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  // Re-lock FindLove whenever the app returns from background so private info stays protected.
  useEffect(() => {
    if (!hasPasscode) return;
    const sub = AppState.addEventListener("change", (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;
      if (prev === "background" && nextState === "active") {
        setIsLocked(true);
      }
    });
    return () => sub.remove();
  }, [hasPasscode]);

  const setPasscode = useCallback(
    async (pin: string) => {
      if (!userId) throw new Error("Sign in to set a FindLove passcode.");
      await saveLovePasscode(userId, pin);
      setHasPasscode(true);
      setHasSeenSetupPrompt(true);
      setIsLocked(false);
    },
    [userId],
  );

  const verifyPin = useCallback(
    async (pin: string) => {
      if (!userId) return false;
      return verifyLovePasscode(userId, pin);
    },
    [userId],
  );

  const unlockWithPin = useCallback(
    async (pin: string) => {
      const ok = await verifyPin(pin);
      if (ok) setIsLocked(false);
      return ok;
    },
    [verifyPin],
  );

  const removePasscode = useCallback(async () => {
    if (!userId) return;
    await clearLovePasscode(userId);
    setHasPasscode(false);
    setIsLocked(false);
  }, [userId]);

  const lockNow = useCallback(() => {
    if (hasPasscode) setIsLocked(true);
  }, [hasPasscode]);

  const dismissSetupPrompt = useCallback(async () => {
    setHasSeenSetupPrompt(true);
    if (userId) await markPasscodePrompted(userId);
  }, [userId]);

  const value = useMemo<FindLovePasscodeContextValue>(
    () => ({
      isLoading,
      hasPasscode,
      isLocked,
      hasSeenSetupPrompt,
      setPasscode,
      verifyPin,
      unlockWithPin,
      removePasscode,
      lockNow,
      dismissSetupPrompt,
    }),
    [
      isLoading,
      hasPasscode,
      isLocked,
      hasSeenSetupPrompt,
      setPasscode,
      verifyPin,
      unlockWithPin,
      removePasscode,
      lockNow,
      dismissSetupPrompt,
    ],
  );

  return (
    <FindLovePasscodeContext.Provider value={value}>
      {children}
    </FindLovePasscodeContext.Provider>
  );
}

export function useFindLovePasscode() {
  const ctx = useContext(FindLovePasscodeContext);
  if (!ctx) {
    throw new Error(
      "useFindLovePasscode must be used inside FindLovePasscodeProvider",
    );
  }
  return ctx;
}
