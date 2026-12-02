import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { useEffect, useRef } from "react";
import { Platform, Vibration } from "react-native";

import {
  isNativeCallRingAvailable,
  reportIncomingCall,
  startSystemRingtone,
  stopSystemRingtone,
} from "@/modules/native-call-ring";

export type CallToneMode = "none" | "incoming" | "calling" | "ringing";

export type IncomingCallRingMeta = {
  /** RFC-4122 UUID identifying this incoming call in Apple CallKit. */
  uuid: string;
  callerName: string;
  isVideo: boolean;
  /** Skip native CallKit when rendering the local Expo Go preview UI. */
  isPreview?: boolean;
};

const INCOMING_RINGTONE = require("@/assets/sounds/call-ringtone.wav");
const OUTGOING_RINGBACK = require("@/assets/sounds/call-ringback.wav");

/**
 * Plays the appropriate looped call audio tone and vibration pattern:
 * - "incoming":
 *     - Native iOS build: Apple CallKit (`ringtoneSound = nil`) -> exact iPhone system default ringtone,
 *       respecting Silent switch, Focus/DND, Haptics, and Ringer volume.
 *     - Native Android build: `RingtoneManager.TYPE_RINGTONE` -> exact Android system default ringtone,
 *       respecting Ring/Vibrate/Silent mode, Ringtone volume slider, and "Vibrate for calls".
 *     - Expo Go / Web / Preview fallback: bundled `call-ringtone.wav` (with `playsInSilentMode: false`).
 * - "calling": softer ringback tone while waiting for an offline/unreachable peer
 * - "ringing": full ringback tone once the peer's device confirms it is ringing
 * - "none": stops playback and vibration immediately (when connected or ended)
 */
export function useCallTones(
  mode: CallToneMode,
  speakerEnabled: boolean,
  incomingMeta?: IncomingCallRingMeta | null,
) {
  const playerRef = useRef<AudioPlayer | null>(null);
  const currentAssetRef = useRef<"incoming" | "outgoing" | null>(null);
  const androidNativeRingingRef = useRef(false);
  const reportedCallKitUuidRef = useRef<string | null>(null);

  const incomingUuid = incomingMeta?.uuid ?? null;
  const incomingCallerName = incomingMeta?.callerName ?? "Eventis";
  const incomingIsVideo = Boolean(incomingMeta?.isVideo);
  const incomingIsPreview = Boolean(incomingMeta?.isPreview);

  useEffect(() => {
    let cancelled = false;

    const stopJsAudio = () => {
      if (Platform.OS !== "web") {
        try {
          Vibration.cancel();
        } catch {
          // Ignore vibration teardown errors.
        }
      }
      if (playerRef.current) {
        try {
          playerRef.current.pause();
          playerRef.current.remove();
        } catch {
          // Player may already be released.
        }
        playerRef.current = null;
        currentAssetRef.current = null;
      }
    };

    const stopAndroidRingtone = () => {
      if (androidNativeRingingRef.current) {
        androidNativeRingingRef.current = false;
        void stopSystemRingtone();
      }
    };

    if (mode === "none") {
      stopJsAudio();
      stopAndroidRingtone();
      reportedCallKitUuidRef.current = null;
      return;
    }

    const desiredAsset: "incoming" | "outgoing" =
      mode === "incoming" ? "incoming" : "outgoing";
    const desiredVolume =
      mode === "incoming" ? 1 : mode === "ringing" ? 0.85 : 0.45;
    const routeToEarpiece = mode !== "incoming" && !speakerEnabled;

    const start = async () => {
      try {
        if (mode === "incoming" && isNativeCallRingAvailable && !incomingIsPreview) {
          // iOS native build: delegate ringing to Apple CallKit so iOS plays the exact system default ringtone.
          if (Platform.OS === "ios" && incomingUuid) {
            stopJsAudio();
            if (reportedCallKitUuidRef.current === incomingUuid) {
              return;
            }
            const handled = await reportIncomingCall(
              incomingUuid,
              incomingCallerName,
              incomingIsVideo,
            );
            if (cancelled) return;
            if (handled) {
              reportedCallKitUuidRef.current = incomingUuid;
              return;
            }
          }

          // Android native build: play exact Android system default ringtone via RingtoneManager.
          if (Platform.OS === "android") {
            stopJsAudio();
            if (androidNativeRingingRef.current) {
              return;
            }
            const handled = await startSystemRingtone();
            if (cancelled) {
              if (handled) void stopSystemRingtone();
              return;
            }
            if (handled) {
              androidNativeRingingRef.current = true;
              return;
            }
          }
        } else {
          stopAndroidRingtone();
        }

        if (Platform.OS !== "web") {
          await setAudioModeAsync({
            // Keep recording enabled on outgoing calls so WebRTC mic capture isn't interrupted.
            allowsRecording: mode !== "incoming",
            // Incoming fallback respects the hardware Silent/Ring switch; outgoing ringback stays audible.
            playsInSilentMode: mode !== "incoming",
            shouldRouteThroughEarpiece: routeToEarpiece,
          });
        }
        if (cancelled) return;

        // Reuse the existing player if switching between "calling" and "ringing" (same ringback asset)
        // so the tone transitions seamlessly without a click or restart.
        if (playerRef.current && currentAssetRef.current === desiredAsset) {
          playerRef.current.volume = desiredVolume;
          if (!playerRef.current.playing) playerRef.current.play();
        } else {
          stopJsAudio();
          const source =
            desiredAsset === "incoming" ? INCOMING_RINGTONE : OUTGOING_RINGBACK;
          const player = createAudioPlayer(source);
          player.loop = true;
          player.volume = desiredVolume;
          playerRef.current = player;
          currentAssetRef.current = desiredAsset;
          player.play();
        }

        if (Platform.OS !== "web") {
          if (mode === "incoming") {
            // Repeating vibrate pattern: 650ms pulse, 850ms pause.
            Vibration.vibrate([0, 650, 850], true);
          } else {
            Vibration.cancel();
          }
        }
      } catch (err) {
        console.warn("Call tone playback error:", err);
      }
    };

    void start();

    return () => {
      cancelled = true;
    };
  }, [
    mode,
    speakerEnabled,
    incomingUuid,
    incomingCallerName,
    incomingIsVideo,
    incomingIsPreview,
  ]);

  // Always clean up audio, native ringtone, and vibration on unmount.
  useEffect(() => {
    return () => {
      if (androidNativeRingingRef.current) {
        androidNativeRingingRef.current = false;
        void stopSystemRingtone();
      }
      if (Platform.OS !== "web") {
        try {
          Vibration.cancel();
        } catch {
          // Ignore.
        }
      }
      if (playerRef.current) {
        try {
          playerRef.current.pause();
          playerRef.current.remove();
        } catch {
          // Ignore.
        }
        playerRef.current = null;
        currentAssetRef.current = null;
      }
    };
  }, []);
}
