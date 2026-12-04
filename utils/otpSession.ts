import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "@eventis:pending_email_otp:v1";
const OTP_SESSION_TTL_MS = 15 * 60 * 1000;

export type PendingOtpSession = {
  route: "otp" | "email";
  challengeId: string;
  email: string;
  purpose: "login" | "register" | "payment" | "chat";
  username?: string;
  fullName?: string;
  phone?: string;
  resendAt: number;
  savedAt: number;
};

export async function savePendingOtpSession(
  session: Omit<PendingOtpSession, "savedAt">,
): Promise<void> {
  if (!session.challengeId || !session.email) return;
  try {
    const payload: PendingOtpSession = {
      ...session,
      savedAt: Date.now(),
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage unavailable; non-fatal.
  }
}

export async function readPendingOtpSession(): Promise<PendingOtpSession | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOtpSession>;
    if (
      !parsed ||
      typeof parsed.challengeId !== "string" ||
      !parsed.challengeId ||
      typeof parsed.email !== "string" ||
      !parsed.email ||
      typeof parsed.savedAt !== "number"
    ) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > OTP_SESSION_TTL_MS) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      route: parsed.route === "email" ? "email" : "otp",
      challengeId: parsed.challengeId,
      email: parsed.email,
      purpose:
        parsed.purpose === "register" ||
        parsed.purpose === "payment" ||
        parsed.purpose === "chat"
          ? parsed.purpose
          : "login",
      username: typeof parsed.username === "string" ? parsed.username : undefined,
      fullName: typeof parsed.fullName === "string" ? parsed.fullName : undefined,
      phone: typeof parsed.phone === "string" ? parsed.phone : undefined,
      resendAt: typeof parsed.resendAt === "number" ? parsed.resendAt : 0,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export async function clearPendingOtpSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // Non-fatal.
  }
}

/**
 * Extracts a standalone N-digit OTP code from clipboard text (e.g. copied from an email or SMS).
 */
export function extractOtpCodeFromText(text: string | null | undefined, length = 6): string | null {
  if (!text) return null;
  const trimmed = text.trim();
  const exactRegex = new RegExp(`^\\d{${length}}$`);
  if (exactRegex.test(trimmed)) return trimmed;
  // Also match an OTP inside a short pasted email snippet like "Your Eventis verification code is 482910"
  if (trimmed.length <= 240) {
    const wordRegex = new RegExp(`(?:^|\\D)(\\d{${length}})(?:\\D|$)`);
    const match = trimmed.match(wordRegex);
    if (match?.[1]) return match[1];
  }
  return null;
}
