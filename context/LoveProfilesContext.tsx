import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { LoveConnectionStatus, LoveProfile } from "@/constants/loveProfiles";
import { useAuth } from "@/context/AuthContext";
import { useMyLoveProfileState } from "@/context/MyLoveProfileContext";
import { describeError } from "@/services/organiserService";
import {
  cancelLoveConnection,
  fetchLoveProfiles,
  MembershipRequiredError,
  removeLoveConnection,
  requestLoveConnection,
  respondToLoveConnection,
} from "@/services/findLoveService";

/** "upgrade_required": the server says this connection needs a Private membership. */
export type LoveConnectResult = "sent" | "upgrade_required" | "failed";

interface LoveProfilesContextValue {
  profiles: LoveProfile[];
  isLoading: boolean;
  error: string | null;
  /** Starts the first load. Safe to call repeatedly. */
  ensureLoaded: () => void;
  refreshProfiles: () => Promise<void>;
  getProfileById: (id: string) => LoveProfile | undefined;
  getConnectionStatus: (id: string) => LoveConnectionStatus;
  /** `message` is the one note allowed with a request. To someone who asked first, this accepts. */
  sendConnectionRequest: (id: string, message?: string) => Promise<LoveConnectResult>;
  /** Accept or decline a request this member received. False if it failed (error is set). */
  respondToRequest: (id: string, accept: boolean) => Promise<boolean>;
  /** Withdraw a request this member sent. False if it failed (error is set). */
  cancelRequest: (id: string) => Promise<boolean>;
  /** Disconnect from an already connected member. False if it failed (error is set). */
  unconnect: (id: string) => Promise<boolean>;
}

const LoveProfilesContext = createContext<LoveProfilesContextValue | null>(null);

export function LoveProfilesProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  // Discovery starts after onboarding submissions; interactions need approval.
  const { canInteract, onboardingStep, status, sessionStatus } = useMyLoveProfileState();
  const readyToBrowse = sessionStatus === "active" && !!user && status === "ready" && onboardingStep === "complete";
  const [profiles, setProfiles] = useState<LoveProfile[]>([]);
  // True until the first load finishes, so screens show loading, not "unavailable".
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const scope = `${user?.id ?? ""}:${onboardingStep}:${canInteract}`;
  const loadedScope = useRef<string | null>(null);
  const loadStarted = useRef(false);
  const loadRevision = useRef(0);

  const refreshProfiles = useCallback(async () => {
    const revision = ++loadRevision.current;
    if (!readyToBrowse) {
      loadStarted.current = false;
      loadedScope.current = null;
      setProfiles([]);
      setError(null);
      setIsLoading(true);
      return;
    }
    loadStarted.current = true;
    setIsLoading(true);
    setError(null);
    try {
      const next = await fetchLoveProfiles(undefined, canInteract);
      if (revision === loadRevision.current) { loadedScope.current = scope; setProfiles(next); }
    } catch (err) {
      if (revision === loadRevision.current) setError(describeError(err, "FindLove could not be reached. Pull to try again."));
    } finally {
      if (revision === loadRevision.current) setIsLoading(false);
    }
  }, [canInteract, scope, readyToBrowse]);

  // Reload when the account or its interaction access changes.
  useEffect(() => {
    if (loadStarted.current) void refreshProfiles();
  }, [refreshProfiles]);

  // Nothing loads at app start; the first FindLove screen to open triggers it.
  const ensureLoaded = useCallback(() => {
    if (readyToBrowse && !loadStarted.current) void refreshProfiles();
  }, [refreshProfiles, readyToBrowse]);

  const visibleProfiles = useMemo(
    () =>
      loadedScope.current === scope ? profiles.filter(
        (profile) =>
          // Public and Private members are both discoverable; membership only limits connecting.
          profile.active &&
          profile.eligible &&
          profile.userId !== user?.id,
      ) : [],
    [profiles, user?.id, scope],
  );

  const getProfileById = useCallback(
    (id: string) => visibleProfiles.find((profile) => profile.id === id),
    [visibleProfiles],
  );

  const getConnectionStatus = useCallback(
    (id: string): LoveConnectionStatus => getProfileById(id)?.connectionStatus ?? "none",
    [getProfileById],
  );

  const setStatus = useCallback((id: string, status: LoveConnectionStatus) => {
    setProfiles((current) =>
      current.map((profile) => (profile.id === id ? { ...profile, connectionStatus: status } : profile)),
    );
  }, []);

  const sendConnectionRequest = useCallback(async (id: string, message?: string): Promise<LoveConnectResult> => {
    if (!canInteract) return "upgrade_required";
    setError(null);
    const before = profiles.find((profile) => profile.id === id)?.connectionStatus ?? "none";
    setStatus(id, before === "received" ? "connected" : "pending");
    try {
      setStatus(id, await requestLoveConnection(id, user?.id, message));
      return "sent";
    } catch (err) {
      setStatus(id, before);
      if (err instanceof MembershipRequiredError) return "upgrade_required";
      setError(describeError(err, "Your request was not sent. Please try again."));
      return "failed";
    }
  }, [profiles, setStatus, user?.id, canInteract]);

  // Not optimistic: the request leaves its list only once the server agrees.
  const respondToRequest = useCallback(async (id: string, accept: boolean) => {
    if (!canInteract) return false;
    setError(null);
    try {
      setStatus(id, await respondToLoveConnection(id, accept));
      return true;
    } catch (err) {
      setError(describeError(err, accept ? "We couldn't accept this request. Please try again." : "We couldn't decline this request. Please try again."));
      return false;
    }
  }, [setStatus, canInteract]);

  const cancelRequest = useCallback(async (id: string) => {
    if (!canInteract) return false;
    setError(null);
    try {
      await cancelLoveConnection(id);
      setStatus(id, "none");
      return true;
    } catch (err) {
      setError(describeError(err, "We couldn't cancel this request. Please try again."));
      // It may have been accepted meanwhile; show what the server has now.
      void refreshProfiles();
      return false;
    }
  }, [refreshProfiles, setStatus, canInteract]);

  const unconnect = useCallback(async (id: string) => {
    if (!canInteract) return false;
    setError(null);
    try {
      await removeLoveConnection(id);
      setStatus(id, "none");
      return true;
    } catch (err) {
      setError(describeError(err, "We couldn't unconnect right now. Please try again."));
      void refreshProfiles();
      return false;
    }
  }, [refreshProfiles, setStatus, canInteract]);

  const value = useMemo(
    () => ({
      profiles: visibleProfiles,
      isLoading,
      error,
      ensureLoaded,
      refreshProfiles,
      getProfileById,
      getConnectionStatus,
      sendConnectionRequest,
      respondToRequest,
      cancelRequest,
      unconnect,
    }),
    [
      visibleProfiles,
      isLoading,
      error,
      ensureLoaded,
      refreshProfiles,
      getProfileById,
      getConnectionStatus,
      sendConnectionRequest,
      respondToRequest,
      cancelRequest,
      unconnect,
    ],
  );

  return <LoveProfilesContext.Provider value={value}>{children}</LoveProfilesContext.Provider>;
}

/** Profile state without triggering a load, for providers that derive from it. */
export function useLoveProfilesState() {
  const context = useContext(LoveProfilesContext);
  if (!context) throw new Error("useLoveProfiles must be used within LoveProfilesProvider");
  return context;
}

/** For FindLove screens: loads profiles the first time one of them opens. */
export function useLoveProfiles() {
  const context = useLoveProfilesState();
  const { ensureLoaded } = context;
  useEffect(() => {
    ensureLoaded();
  }, [ensureLoaded]);
  return context;
}
