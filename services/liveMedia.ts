import Constants, { ExecutionEnvironment } from "expo-constants";
import { NativeModules, PermissionsAndroid, Platform, type Permission } from "react-native";
import type { Room } from "livekit-client";

let registered = false;
export function mediaUnavailableReason(): string | null {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return "Expo Go does not include Eventis's native WebRTC calling module. Install the Eventis development build to make voice and video calls.";
  }
  if (Platform.OS !== "web" && NativeModules.WebRTCModule == null) {
    return "This Eventis build is missing its native WebRTC module. Install the Eventis development or release APK; Expo Go cannot make in-app calls.";
  }
  return null;
}

export async function requestLiveMediaPermissions(
  mode: "video" | "voice" = "video",
): Promise<{ microphone: boolean; camera: boolean }> {
  if (Platform.OS !== "android") {
    return { microphone: true, camera: true };
  }
  const perms: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
  if (mode === "video") {
    perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
  }
  const results = await PermissionsAndroid.requestMultiple(perms);
  const microphone =
    results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] ===
    PermissionsAndroid.RESULTS.GRANTED;
  const camera =
    mode === "voice" ||
    results[PermissionsAndroid.PERMISSIONS.CAMERA] ===
      PermissionsAndroid.RESULTS.GRANTED;
  return { microphone, camera };
}

export async function prepareLiveMedia(mode: "video" | "voice" = "video") {
  const unavailable = mediaUnavailableReason();
  if (unavailable) throw new Error(unavailable);
  if (Platform.OS === "android") {
    await requestLiveMediaPermissions(mode).catch(() => {});
  }
  const sdk = require("@livekit/react-native") as typeof import("@livekit/react-native");
  if (!registered) { sdk.registerGlobals(); registered = true; }
  await sdk.AudioSession.startAudioSession();
}
export async function stopLiveMedia() {
  if (Platform.OS === "web") return;
  try {
    const { AudioSession } = require("@livekit/react-native") as typeof import("@livekit/react-native");
    await AudioSession.stopAudioSession();
  } catch {
    // Ignore when LiveKit native module is unavailable (e.g. Expo Go).
  }
}
export function attachRoomAudio(_room: Room) { return () => {}; }
