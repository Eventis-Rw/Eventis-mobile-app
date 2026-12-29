import * as WebBrowser from "expo-web-browser";
import { Linking, Platform } from "react-native";

export const EVENTIS_WEB_ORIGIN = "https://eventis.today";

export const EVENTIS_WEB_URLS = {
  home: `${EVENTIS_WEB_ORIGIN}/`,
  help: `${EVENTIS_WEB_ORIGIN}/help`,
  contact: `${EVENTIS_WEB_ORIGIN}/contact`,
  terms: `${EVENTIS_WEB_ORIGIN}/legal/terms`,
  privacy: `${EVENTIS_WEB_ORIGIN}/legal/privacy`,
  cookies: `${EVENTIS_WEB_ORIGIN}/legal/cookies`,
  refunds: `${EVENTIS_WEB_ORIGIN}/legal/refunds`,
  guidelines: `${EVENTIS_WEB_ORIGIN}/legal/guidelines`,
  organiser: `${EVENTIS_WEB_ORIGIN}/legal/organiser`,
  findloveTerms: `${EVENTIS_WEB_ORIGIN}/legal/findloveTerms`,
  findlovePrivacy: `${EVENTIS_WEB_ORIGIN}/legal/findlovePrivacy`,
  findloveGuidelines: `${EVENTIS_WEB_ORIGIN}/legal/findloveGuidelines`,
} as const;

export type EventisWebPageKey = keyof typeof EVENTIS_WEB_URLS;

export async function openExternalWebUrl(url: string): Promise<void> {
  if (Platform.OS === "web") {
    await Linking.openURL(url).catch(() => {});
    return;
  }
  try {
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      controlsColor: "#F5B82E",
      toolbarColor: "#08080A",
      enableBarCollapsing: true,
    });
  } catch {
    await Linking.openURL(url).catch(() => {});
  }
}

export function openEventisWebPage(page: EventisWebPageKey): Promise<void> {
  return openExternalWebUrl(EVENTIS_WEB_URLS[page]);
}
