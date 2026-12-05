import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";

export const LOVE_PASSCODE_LENGTH = 6;

const PASSCODE_KEY_PREFIX = "@findlove_passcode_v1:";
const PROMPTED_KEY_PREFIX = "@findlove_passcode_prompted_v1:";

export interface StoredLovePasscode {
  version: 1;
  salt: string;
  hash: string;
  updatedAt: string;
}

export function isValidLovePasscode(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}

async function createSalt(): Promise<string> {
  try {
    const bytes = await Crypto.getRandomBytesAsync(16);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export async function hashLovePasscode(
  userId: string,
  salt: string,
  pin: string,
): Promise<string> {
  const material = `eventis:findlove:pin:v1:${userId}:${salt}:${pin}`;
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, material);
}

export async function readLovePasscodeRecord(
  userId: string,
): Promise<StoredLovePasscode | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(`${PASSCODE_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLovePasscode>;
    if (
      parsed &&
      parsed.version === 1 &&
      typeof parsed.salt === "string" &&
      typeof parsed.hash === "string" &&
      parsed.salt.length > 0 &&
      parsed.hash.length > 0
    ) {
      return {
        version: 1,
        salt: parsed.salt,
        hash: parsed.hash,
        updatedAt:
          typeof parsed.updatedAt === "string"
            ? parsed.updatedAt
            : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveLovePasscode(
  userId: string,
  pin: string,
): Promise<StoredLovePasscode> {
  if (!userId) throw new Error("Sign in to set a FindLove passcode.");
  if (!isValidLovePasscode(pin)) {
    throw new Error("Passcode must be exactly 6 digits.");
  }
  const salt = await createSalt();
  const hash = await hashLovePasscode(userId, salt, pin);
  const record: StoredLovePasscode = {
    version: 1,
    salt,
    hash,
    updatedAt: new Date().toISOString(),
  };
  await AsyncStorage.setItem(
    `${PASSCODE_KEY_PREFIX}${userId}`,
    JSON.stringify(record),
  );
  await AsyncStorage.setItem(`${PROMPTED_KEY_PREFIX}${userId}`, "true");
  return record;
}

export async function verifyLovePasscode(
  userId: string,
  pin: string,
): Promise<boolean> {
  if (!userId || !isValidLovePasscode(pin)) return false;
  const record = await readLovePasscodeRecord(userId);
  if (!record) return false;
  const candidate = await hashLovePasscode(userId, record.salt, pin);
  return candidate === record.hash;
}

export async function clearLovePasscode(userId: string): Promise<void> {
  if (!userId) return;
  await AsyncStorage.removeItem(`${PASSCODE_KEY_PREFIX}${userId}`);
}

export async function readPasscodePrompted(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const val = await AsyncStorage.getItem(`${PROMPTED_KEY_PREFIX}${userId}`);
    return val === "true";
  } catch {
    return false;
  }
}

export async function markPasscodePrompted(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await AsyncStorage.setItem(`${PROMPTED_KEY_PREFIX}${userId}`, "true");
  } catch {
    // Non-blocking storage failure.
  }
}
