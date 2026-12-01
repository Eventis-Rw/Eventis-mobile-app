import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { useEffect, useRef } from "react";
import { Platform, Vibration } from "react-native";

export type CallToneMode = "none" | "incoming" | "calling" | "ringing";

const INCOMING_RINGTONE = require("@/assets/sounds/call-ringtone.wav");
const OUTGOING_RINGBACK = require("@/assets/sounds/call-ringback.wav");

/**
 * Plays the appropriate looped call audio tone and vibration pattern:
 * - "incoming": Eventis/FindLove melodic ringtone through speaker + phone vibration
 * - "calling": softer ringback tone while waiting for an offline/unreachable peer
 * - "ringing": full ringback tone once the peer's device confirms it is ringing
 * - "none": stops playback and vibration immediately (when connected or ended)
 */
export function useCallTones(mode: CallToneMode, speakerEnabled: boolean) {
  const playerRef = useRef<AudioPlayer | null>(null);
  const currentAssetRef = useRef<"incoming" | "outgoing" | null>(null);

  useEffect(() => {
    let cancelled = false;

    const stopAll = () => {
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

    if (mode === "none") {
      stopAll();
      return;
    }

    const desiredAsset: "incoming" | "outgoing" = mode === "incoming" ? "incoming" : "outgoing";
    const desiredVolume = mode === "incoming" ? 1 : mode === "ringing" ? 0.85 : 0.45;
    const routeToEarpiece = mode !== "incoming" && !speakerEnabled;

    const start = async () => {
      try {
        if (Platform.OS !== "web") {
          await setAudioModeAsync({
            // Keep recording enabled on outgoing calls so WebRTC mic capture isn't interrupted.
            allowsRecording: mode !== "incoming",
            playsInSilentMode: true,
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
          stopAll();
          const source = desiredAsset === "incoming" ? INCOMING_RINGTONE : OUTGOING_RINGBACK;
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
  }, [mode, speakerEnabled]);

  // Always clean up audio and vibration on unmount.
  useEffect(() => {
    return () => {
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
