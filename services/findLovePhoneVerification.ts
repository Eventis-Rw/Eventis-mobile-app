import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Temporarily disabled while the OTP SMS provider is unavailable.
 * Flip to `true` once OTP delivery is ready to re-enable phone verification
 * across FindLove profile creation & editing.
 */
export const FINDLOVE_PHONE_VERIFICATION_ENABLED = false;

/** Local preview only. This is never proof of phone ownership for the backend. */
export interface FindLovePhoneConfirmation {
  phoneNumber: string;
  mode: "frontend_preview";
  confirmedAt: string;
}

const KEY = "@eventis_findlove_phone_preview_v1:";

export function normalizeFindLovePhone(value: string): string {
  const phone = value.trim().replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error("Enter a valid phone number with its country code.");
  return phone;
}

export async function readFindLovePhoneConfirmation(userId: string): Promise<FindLovePhoneConfirmation | null> {
  const value = await AsyncStorage.getItem(KEY + userId);
  if (!value) return null;
  try {
    const record = JSON.parse(value) as Partial<FindLovePhoneConfirmation>;
    if (record.mode !== "frontend_preview" || typeof record.phoneNumber !== "string" ||
      typeof record.confirmedAt !== "string" || !Number.isFinite(Date.parse(record.confirmedAt))) return null;
    return { phoneNumber: normalizeFindLovePhone(record.phoneNumber), mode: "frontend_preview", confirmedAt: record.confirmedAt };
  } catch { return null; }
}

/** SMS is not connected: any complete six-digit code is accepted in this preview. */
export async function confirmFindLovePhonePreview(userId: string, number: string, code: string): Promise<FindLovePhoneConfirmation> {
  const phoneNumber = normalizeFindLovePhone(number);
  if (!/^\d{6}$/.test(code)) throw new Error("Enter any six-digit code to complete this preview.");
  const confirmation: FindLovePhoneConfirmation = { phoneNumber, mode: "frontend_preview", confirmedAt: new Date().toISOString() };
  await AsyncStorage.setItem(KEY + userId, JSON.stringify(confirmation));
  return confirmation;
}
