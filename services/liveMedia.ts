import { Camera } from "expo-camera";
import Constants, { ExecutionEnvironment } from "expo-constants";
import {
  NativeModules,
  PermissionsAndroid,
  Platform,
  type Permission,
} from "react-native";
import type { Room } from "livekit-client";

let registered = false;

export function mediaUnavailableReason(): string | null {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return "Live streaming isn't available on this version of the app.";
  }
  if (Platform.OS !== "web" && NativeModules.WebRTCModule == null) {
    return "Live streaming isn't available on this version of the app.";
  }
  return null;
}

export async function requestLiveMediaPermissions(
  mode: "video" | "voice" = "video",
): Promise<{ microphone: boolean; camera: boolean; canAskAgain: boolean }> {
  if (Platform.OS === "android") {
    const perms: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
    if (mode === "video") {
      perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
    }
    const results = await PermissionsAndroid.requestMultiple(perms);
    const micRes = results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
    const camRes =
      mode === "video"
        ? results[PermissionsAndroid.PERMISSIONS.CAMERA]
        : PermissionsAndroid.RESULTS.GRANTED;
    const microphone = micRes === PermissionsAndroid.RESULTS.GRANTED;
    const camera = camRes === PermissionsAndroid.RESULTS.GRANTED;
    const canAskAgain =
      micRes !== PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN &&
      camRes !== PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
    return { microphone, camera, canAskAgain };
  }

  if (Platform.OS === "ios") {
    const micRes = await Camera.requestMicrophonePermissionsAsync();
    const camRes =
      mode === "video"
        ? await Camera.requestCameraPermissionsAsync()
        : { granted: true, canAskAgain: true };
    return {
      microphone: micRes.granted,
      camera: camRes.granted,
      canAskAgain: micRes.canAskAgain && camRes.canAskAgain,
    };
  }

  return { microphone: true, camera: true, canAskAgain: true };
}

export async function prepareLiveMedia(mode: "video" | "voice" = "video") {
  const unavailable = mediaUnavailableReason();
  if (unavailable) throw new Error(unavailable);
  if (Platform.OS === "android" || Platform.OS === "ios") {
    await requestLiveMediaPermissions(mode).catch(() => {});
  }
  const sdk =
    require("@livekit/react-native") as typeof import("@livekit/react-native");
  if (!registered) {
    sdk.registerGlobals();
    registered = true;
  }
  await sdk.AudioSession.configureAudio({
    android: {
      preferredOutputList: ["speaker", "bluetooth", "headset", "earpiece"],
      audioTypeOptions: sdk.AndroidAudioTypePresets.communication,
    },
    ios: {
      defaultOutput: "speaker",
    },
  }).catch(() => {});
  await sdk.AudioSession.startAudioSession();
  await setLiveSpeakerOutput(true).catch(() => {});
}

export async function setLiveSpeakerOutput(speakerOn: boolean) {
  if (Platform.OS === "web") return;
  try {
    const { AudioSession } =
      require("@livekit/react-native") as typeof import("@livekit/react-native");
    if (Platform.OS === "ios") {
      await AudioSession.selectAudioOutput(
        speakerOn ? "force_speaker" : "default",
      );
      return;
    }
    if (Platform.OS === "android") {
      const outputs: string[] = await AudioSession.getAudioOutputs().catch(
        (): string[] => [],
      );
      if (speakerOn) {
        await AudioSession.selectAudioOutput("speaker");
      } else if (outputs.includes("bluetooth")) {
        await AudioSession.selectAudioOutput("bluetooth");
      } else if (outputs.includes("headset")) {
        await AudioSession.selectAudioOutput("headset");
      } else if (outputs.includes("earpiece")) {
        await AudioSession.selectAudioOutput("earpiece");
      } else {
        await AudioSession.selectAudioOutput("earpiece");
      }
    }
  } catch {
    // Ignore when native audio routing is unavailable (e.g. Expo Go).
  }
}

export async function stopLiveMedia() {
  if (Platform.OS === "web") return;
  try {
    const { AudioSession } =
      require("@livekit/react-native") as typeof import("@livekit/react-native");
    await AudioSession.stopAudioSession();
  } catch {
    // Ignore when LiveKit native module is unavailable (e.g. Expo Go).
  }
}

export function attachRoomAudio(_room: Room) {
  return () => {};
}
