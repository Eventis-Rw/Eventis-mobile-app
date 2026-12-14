import { NativeModule, requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

export type CallKitActionEvent = {
  uuid: string;
};

type NativeCallRingEvents = {
  onAnswer: (event: CallKitActionEvent) => void;
  onDecline: (event: CallKitActionEvent) => void;
};

declare class NativeCallRingNativeModule extends NativeModule<NativeCallRingEvents> {
  reportIncomingCall(
    uuid: string,
    callerName: string,
    isVideo: boolean,
  ): Promise<boolean>;
  reportCallConnected(uuid?: string | null): Promise<void>;
  endCall(uuid?: string | null): Promise<void>;
  startSystemRingtone(): Promise<boolean>;
  stopSystemRingtone(): Promise<void>;
  startOngoingCallService(peerName: string, isVideo: boolean): Promise<boolean>;
  stopOngoingCallService(): Promise<void>;
}

const nativeModule: NativeCallRingNativeModule | null =
  Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<NativeCallRingNativeModule>("NativeCallRing");

/**
 * True when running inside a native build (TestFlight / App Store / APK / dev client)
 * that linked the local `native-call-ring` Expo module. False in Expo Go and Web.
 */
export const isNativeCallRingAvailable = nativeModule !== null;

/** iOS CallKit: reports an incoming call using the phone's exact default ringtone & settings. */
export async function reportIncomingCall(
  uuid: string,
  callerName: string,
  isVideo: boolean,
): Promise<boolean> {
  if (!nativeModule || Platform.OS !== "ios") return false;
  try {
    return await nativeModule.reportIncomingCall(uuid, callerName, isVideo);
  } catch {
    return false;
  }
}

/** iOS CallKit: marks an active incoming call as answered from in-app UI so ringing stops cleanly. */
export async function reportCallConnected(uuid?: string | null): Promise<void> {
  if (!nativeModule || Platform.OS !== "ios") return;
  try {
    await nativeModule.reportCallConnected(uuid ?? null);
  } catch {
    // Ignore native cleanup errors.
  }
}

/** iOS CallKit / Android: ends the native CallKit session or stops any ringing sound. */
export async function endNativeCall(uuid?: string | null): Promise<void> {
  if (!nativeModule) return;
  try {
    await nativeModule.endCall(uuid ?? null);
  } catch {
    // Ignore native cleanup errors.
  }
}

/** Android: plays the device's system default ringtone respecting Ring/Vibrate/Silent and volume. */
export async function startSystemRingtone(): Promise<boolean> {
  if (!nativeModule || Platform.OS !== "android") return false;
  try {
    return await nativeModule.startSystemRingtone();
  } catch {
    return false;
  }
}

/** Android: stops the system default ringtone and vibration immediately. */
export async function stopSystemRingtone(): Promise<void> {
  if (!nativeModule || Platform.OS !== "android") return;
  try {
    await nativeModule.stopSystemRingtone();
  } catch {
    // Ignore native cleanup errors.
  }
}

/**
 * Android: starts the microphone foreground service so voice/video calls keep
 * capturing audio cleanly while backgrounded or on the lock screen.
 */
export async function startOngoingCallService(
  peerName: string,
  isVideo: boolean,
): Promise<boolean> {
  if (!nativeModule || Platform.OS !== "android") return false;
  try {
    return await nativeModule.startOngoingCallService(peerName, isVideo);
  } catch {
    return false;
  }
}

/** Android: stops the ongoing call foreground service and removes its status-bar notification. */
export async function stopOngoingCallService(): Promise<void> {
  if (!nativeModule || Platform.OS !== "android") return;
  try {
    await nativeModule.stopOngoingCallService();
  } catch {
    // Ignore native cleanup errors.
  }
}

/** Subscribe to iOS CallKit Answer/Decline actions initiated from the native iOS call banner. */
export function addCallKitListener(
  event: "onAnswer" | "onDecline",
  listener: (payload: CallKitActionEvent) => void,
): { remove: () => void } {
  if (!nativeModule || Platform.OS !== "ios") {
    return { remove: () => {} };
  }
  try {
    const subscription = nativeModule.addListener(event, listener);
    return {
      remove: () => {
        try {
          subscription.remove();
        } catch {
          // Ignore teardown errors.
        }
      },
    };
  } catch {
    return { remove: () => {} };
  }
}
