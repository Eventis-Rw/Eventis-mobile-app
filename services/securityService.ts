import { DEMO_WRONG_CODE, PHONE_CODE_RESEND_SECONDS, USE_PROFILE_API } from "@/services/profileService";
import { api, EMAIL_DISPATCH_TIMEOUT_MS } from "@/utils/apiClient";

/**
 * Sensitive account actions: re-checking identity before deleting the account,
 * and changing the password.
 *
 * BACKEND STATUS: account deletion is real, backed by the existing
 * me/deletion-challenges(/:id/confirm) endpoints — a 2-step challenge+confirm
 * API, not 3: there is no separate "verify code" call. The code the user
 * types is only actually checked at the final confirm step (alongside the
 * typed DELETE phrase), so app/delete-account.tsx's "verify" step just stores
 * the entered code locally before moving to "confirm". Deletion schedules a
 * 30-day recovery window rather than deleting immediately; signing back in
 * within that window cancels it automatically (see AuthContext).
 * EXPO_PUBLIC_USE_PROFILE_API=true calls the real endpoints below; the demo
 * (default) simulates them on-device. Password change has no demo because
 * demo and phone sessions have no password, so the UI only offers it against
 * the real API.
 */

/** What the user types on the last step of account deletion. Case-sensitive. */
export const DELETE_CONFIRM_PHRASE = "DELETE";
export const PASSWORD_MIN_LENGTH = 8;

export interface DeletionChallenge {
  id: string;
  channel: "sms" | "email";
  /** Where the code went, already masked for display, e.g. "+250 ••• ••• 456". */
  destination: string;
  resendAfterSeconds: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const DEMO_LATENCY_MS = process.env.NODE_ENV === "test" ? 0 : 350;

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6) return phone;
  return `+${digits.slice(0, 3)} ••• ••• ${digits.slice(-3)}`;
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 2)}${"•".repeat(Math.max(1, name.length - 2))}@${domain}`;
}

export function matchesDeletePhrase(value: string): boolean {
  return value.trim() === DELETE_CONFIRM_PHRASE;
}

export function validateNewPassword(current: string, next: string, repeat: string): string | null {
  if (!current) return "Enter your current password.";
  if (next.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) return "Use both letters and numbers.";
  if (next === current) return "Choose a password you haven't used here.";
  if (next !== repeat) return "The new passwords don't match.";
  return null;
}

// POST /api/v1/me/deletion-challenges { channel } -> { id, channel, expiresAt, message }
// Sends a one-time code to the verified phone, or to the email when the phone isn't verified.
export async function requestDeletionChallenge(contact: {
  phone?: string;
  phoneVerified: boolean;
  email: string;
}): Promise<DeletionChallenge> {
  const useSms = Boolean(contact.phoneVerified && contact.phone);
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return useSms
      ? { id: "demo_challenge_" + Date.now().toString(36), channel: "sms", destination: maskPhone(contact.phone!), resendAfterSeconds: PHONE_CODE_RESEND_SECONDS }
      : { id: "demo_challenge_" + Date.now().toString(36), channel: "email", destination: maskEmail(contact.email), resendAfterSeconds: PHONE_CODE_RESEND_SECONDS };
  }
  const resp = await api.post<{ id: string; channel: "SMS" | "EMAIL" }>(
    "/api/v1/me/deletion-challenges",
    { channel: useSms ? "SMS" : "EMAIL" },
    EMAIL_DISPATCH_TIMEOUT_MS,
  );
  return {
    id: resp.id,
    channel: resp.channel === "SMS" ? "sms" : "email",
    destination: useSms ? maskPhone(contact.phone!) : maskEmail(contact.email),
    resendAfterSeconds: PHONE_CODE_RESEND_SECONDS,
  };
}

// POST /api/v1/me/deletion-challenges/:id/confirm { code } -> { deleted: true, scheduledPurgeAt }
// The one call that actually schedules deletion: checks the code AND requires
// the typed DELETE phrase (checked here, client-side, before the request).
export async function requestAccountDeletion(
  challengeId: string,
  code: string,
  confirmation: string,
): Promise<{ scheduledPurgeAt: string }> {
  if (!matchesDeletePhrase(confirmation)) throw new Error(`Type ${DELETE_CONFIRM_PHRASE} to confirm.`);
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    if (code === DEMO_WRONG_CODE) throw new Error("That code isn't right. Check it and try again.");
    return { scheduledPurgeAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() };
  }
  const resp = await api.post<{ deleted: true; scheduledPurgeAt: string }>(
    `/api/v1/me/deletion-challenges/${challengeId}/confirm`,
    { code },
  );
  return { scheduledPurgeAt: resp.scheduledPurgeAt };
}

/** Password change needs a real account; demo and phone sessions have no password. */
export const PASSWORD_CHANGE_SUPPORTED = USE_PROFILE_API;

// INTEGRATION POINT: POST /api/v1/users/me/password { currentPassword, newPassword } -> { changed: true }
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  if (!PASSWORD_CHANGE_SUPPORTED) throw new Error("Password changes aren't available yet.");
  await api.post<{ changed: true }>("/api/v1/users/me/password", { currentPassword, newPassword });
}
