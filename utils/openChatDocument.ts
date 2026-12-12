import { File, Paths } from "expo-file-system";
import { requireOptionalNativeModule } from "expo-modules-core";
import * as WebBrowser from "expo-web-browser";
import { Linking, Platform, Share } from "react-native";

type ExpoSharingNative = {
  share?: (
    url: string,
    options?: {
      mimeType?: string;
      UTI?: string;
      dialogTitle?: string;
    },
  ) => Promise<unknown>;
  shareAsync?: (
    url: string,
    options?: {
      mimeType?: string;
      UTI?: string;
      dialogTitle?: string;
    },
  ) => Promise<unknown>;
};

type ExpoIntentLauncherNative = {
  startActivity?: (
    activityAction: string,
    params?: {
      type?: string;
      flags?: number;
      data?: string;
    },
  ) => Promise<unknown>;
};

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  xml: "application/xml",
  zip: "application/zip",
  rtf: "application/rtf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

const UTI_BY_EXT: Record<string, string> = {
  pdf: "com.adobe.pdf",
  doc: "com.microsoft.word.doc",
  docx: "org.openxmlformats.wordprocessingml.document",
  xls: "com.microsoft.excel.xls",
  xlsx: "org.openxmlformats.spreadsheetml.sheet",
  ppt: "com.microsoft.powerpoint.ppt",
  pptx: "org.openxmlformats.presentationml.presentation",
  txt: "public.plain-text",
  md: "net.daringfireball.markdown",
  csv: "public.comma-separated-values-text",
  json: "public.json",
  xml: "public.xml",
  zip: "public.zip-archive",
  rtf: "public.rtf",
};

function extensionOf(name?: string): string {
  if (!name) return "";
  const clean = name.split("?")[0].split("#")[0];
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return "";
  return clean.slice(dot + 1).toLowerCase();
}

export function inferDocumentMimeType(name?: string, mimeType?: string): string {
  if (mimeType && mimeType !== "application/octet-stream") return mimeType;
  const ext = extensionOf(name);
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export function isPlainTextDocument(name?: string, mimeType?: string): boolean {
  const mime = (mimeType ?? "").toLowerCase();
  return (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    /\.(txt|md|csv|json|xml|log|ya?ml)$/i.test(name ?? "")
  );
}

/**
 * Checks whether a local file:// URI currently exists on disk and is non-empty.
 */
export function localFileExists(uri?: string | null): boolean {
  if (!uri || Platform.OS === "web") return Boolean(uri);
  if (/^https?:\/\//i.test(uri)) return true;
  try {
    const file = new File(uri);
    return file.exists && file.size > 0;
  } catch {
    return false;
  }
}

/**
 * Ensures a local document file has a clean cache path with its proper file
 * extension so iOS Quick Look / UIDocumentInteractionController and Android
 * viewer apps recognize its document type reliably.
 */
export function ensureNamedLocalFile(uri: string, name: string): string {
  if (Platform.OS === "web" || /^https?:\/\//i.test(uri)) return uri;
  const desiredExt = extensionOf(name);
  const currentExt = extensionOf(uri);
  const hasEncodedOrSpaces = /%20|\s/.test(uri);
  if (desiredExt && currentExt === desiredExt && !hasEncodedOrSpaces) return uri;
  try {
    const src = new File(uri);
    if (!src.exists) return uri;
    const rawBase = name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 64);
    const hasExt = Boolean(extensionOf(rawBase));
    const safeBase =
      rawBase && hasExt
        ? rawBase
        : `${rawBase || "document"}${desiredExt ? `.${desiredExt}` : ""}`;
    const dest = new File(Paths.cache, `open-${Date.now()}-${safeBase}`);
    if (dest.exists) dest.delete();
    src.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

/**
 * Opens a chat document natively across iOS, Android, and Web:
 * - Remote http(s) URLs: SFSafariViewController / Chrome Custom Tabs (`WebBrowser`)
 * - Android local files: `ACTION_VIEW` with `FLAG_GRANT_READ_URI_PERMISSION` + MIME type via `ExpoIntentLauncher`,
 *   falling back to `ExpoSharing` (`FileProvider`) and `Linking`.
 * - iOS local files: `ExpoSharing` (`UIDocumentInteractionController` — native Quick Look & Open In),
 *   falling back to React Native `Share.share({ url })`.
 */
export async function openDocumentExternally(
  rawUri: string,
  name: string,
  rawMimeType?: string,
): Promise<void> {
  const mimeType = inferDocumentMimeType(name, rawMimeType);

  if (Platform.OS === "web") {
    if (typeof document !== "undefined") {
      const link = document.createElement("a");
      link.href = rawUri;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.download = name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }
    await Linking.openURL(rawUri);
    return;
  }

  if (/^https?:\/\//i.test(rawUri)) {
    await WebBrowser.openBrowserAsync(rawUri);
    return;
  }

  const uri = ensureNamedLocalFile(rawUri, name);

  if (Platform.OS === "android") {
    const intentLauncher = requireOptionalNativeModule<ExpoIntentLauncherNative>(
      "ExpoIntentLauncher",
    );
    const contentUri = (() => {
      try {
        return new File(uri).contentUri;
      } catch {
        return "";
      }
    })();

    if (intentLauncher?.startActivity && contentUri) {
      try {
        // FLAG_GRANT_READ_URI_PERMISSION (1) | FLAG_ACTIVITY_NEW_TASK (0x10000000)
        await intentLauncher.startActivity("android.intent.action.VIEW", {
          data: contentUri,
          type: mimeType,
          flags: 1,
        });
        return;
      } catch {
        // No dedicated viewer for this exact MIME type — fall through to ExpoSharing chooser.
      }
    }

    const sharing = requireOptionalNativeModule<ExpoSharingNative>("ExpoSharing");
    const nativeShare = sharing?.share ?? sharing?.shareAsync;
    if (nativeShare) {
      await nativeShare(uri, {
        mimeType,
        dialogTitle: name,
      });
      return;
    }

    if (contentUri) {
      await Linking.openURL(contentUri);
      return;
    }

    throw new Error("No app found on this device to open this document.");
  }

  // iOS: ExpoSharing invokes UIDocumentInteractionController (Quick Look + Open In + Save to Files)
  const sharing = requireOptionalNativeModule<ExpoSharingNative>("ExpoSharing");
  const nativeShare = sharing?.share ?? sharing?.shareAsync;
  if (nativeShare) {
    const ext = extensionOf(name) || extensionOf(uri);
    await nativeShare(uri, {
      UTI: UTI_BY_EXT[ext] ?? "public.data",
      mimeType,
      dialogTitle: name,
    });
    return;
  }

  // Fallback to native iOS share sheet with file URL only (no `message` string)
  await Share.share({ url: uri });
}
