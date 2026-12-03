import { Linking, Platform, Share } from "react-native";

export const EVENTIS_SHARE_URL = "https://eventis.today";

export function buildEventisInviteMessage(extra?: string): string {
  if (extra) {
    return `${extra}\n\nGet Eventis: ${EVENTIS_SHARE_URL}`;
  }
  return `Join me on Eventis to discover live events, chat, and connect with people nearby!\n${EVENTIS_SHARE_URL}`;
}

export function buildGroupInviteMessage(groupTitle: string, inviteCode: string): string {
  const cleanTitle = groupTitle.trim() || "Group Chat";
  return `Join our group "${cleanTitle}" on Eventis!\nInvite code: ${inviteCode}\n${EVENTIS_SHARE_URL}`;
}

/**
 * Shares text via WhatsApp (`whatsapp://send` -> `https://wa.me`), falling back cleanly to the native Share Sheet.
 */
export async function shareViaWhatsApp(
  message: string,
  options?: { phone?: string; url?: string },
): Promise<void> {
  const encoded = encodeURIComponent(message);
  const digits = options?.phone ? options.phone.replace(/\D/g, "") : "";
  const waAppUrl = digits
    ? `whatsapp://send?phone=${digits}&text=${encoded}`
    : `whatsapp://send?text=${encoded}`;
  const waWebUrl = digits
    ? `https://wa.me/${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;

  try {
    const canOpenApp =
      Platform.OS !== "web" &&
      (await Linking.canOpenURL(waAppUrl).catch(() => false));
    if (canOpenApp) {
      await Linking.openURL(waAppUrl);
      return;
    }
    const canOpenWeb = await Linking.canOpenURL(waWebUrl).catch(() => false);
    if (canOpenWeb) {
      await Linking.openURL(waWebUrl);
      return;
    }
  } catch {
    // Fall through to native share sheet below.
  }

  await Share.share({
    message,
    url: options?.url ?? EVENTIS_SHARE_URL,
  }).catch(() => undefined);
}

/**
 * Shares the Eventis app link using the native Share Sheet (includes WhatsApp, SMS, copy link, etc.).
 */
export async function shareEventisAppLink(customMessage?: string): Promise<void> {
  const message = buildEventisInviteMessage(customMessage);
  await Share.share({
    title: "Invite to Eventis",
    message,
    url: EVENTIS_SHARE_URL,
  }).catch(() => undefined);
}
