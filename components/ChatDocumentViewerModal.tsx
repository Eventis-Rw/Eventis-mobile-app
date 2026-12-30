import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { WebView } from "react-native-webview";

import { useAppSafeAreaInsets } from "@/hooks/useAppSafeAreaInsets";
import {
  ensureNamedLocalFile,
  inferDocumentMimeType,
  isPlainTextDocument,
  openDocumentExternally,
} from "@/utils/openChatDocument";

export interface ViewingChatDocument {
  name: string;
  uri: string;
  mimeType?: string;
  sizeBytes?: number;
}

function parentDirOf(fileUri: string): string {
  const slash = fileUri.lastIndexOf("/");
  return slash > 0 ? fileUri.slice(0, slash + 1) : fileUri;
}

function buildAndroidPdfHtml(base64Data: string): string {
  // Renders every page of a local PDF crisply inside Android WebView using PDF.js.
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: #0E0F14; color: #FFFFFF; font-family: -apple-system, Roboto, sans-serif; min-height: 100%; }
  #pages { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 12px 10px 32px; }
  canvas { width: 100% !important; height: auto !important; border-radius: 8px; background: #FFFFFF; box-shadow: 0 4px 16px rgba(0,0,0,0.45); }
  #status { padding: 48px 24px; text-align: center; color: rgba(255,255,255,0.7); font-size: 14px; }
</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
</head>
<body>
  <div id="status">Rendering document…</div>
  <div id="pages"></div>
  <script>
    (async function () {
      try {
        if (!window.pdfjsLib) throw new Error("PDF viewer unavailable offline");
        pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
        var raw = atob("${base64Data}");
        var bytes = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        var pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
        document.getElementById("status").style.display = "none";
        var container = document.getElementById("pages");
        var scale = Math.min(window.devicePixelRatio || 2, 2.5);
        for (var p = 1; p <= pdf.numPages; p++) {
          var page = await pdf.getPage(p);
          var viewport = page.getViewport({ scale: scale * 1.4 });
          var canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          container.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext("2d"), viewport: viewport }).promise;
        }
      } catch (err) {
        document.getElementById("status").innerText = "Unable to preview this PDF inline. Tap Open in App below.";
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage("PDF_RENDER_ERROR");
        }
      }
    })();
  </script>
</body>
</html>`;
}

/**
 * Full-screen in-app Eventis Document Viewer modal:
 * - Opens PDFs, Word, Excel, PowerPoint, RTF, HTML, and text documents directly inside Eventis Chat
 *   without forcing the OS share sheet.
 * - Includes an optional top-right Share / Open Externally button.
 */
export function ChatDocumentViewerModal({
  document,
  onClose,
  onError,
}: {
  document: ViewingChatDocument | null;
  onClose: () => void;
  onError?: (message: string) => void;
}) {
  const insets = useAppSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [androidPdfHtml, setAndroidPdfHtml] = useState<string | null>(null);
  const [safeUri, setSafeUri] = useState<string | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [sharing, setSharing] = useState(false);

  const mime = document
    ? inferDocumentMimeType(document.name, document.mimeType)
    : "application/octet-stream";
  const isPdf = mime === "application/pdf" || /\.pdf$/i.test(document?.name ?? "");
  const isText = document ? isPlainTextDocument(document.name, mime) : false;

  useEffect(() => {
    if (!document) {
      setTextContent(null);
      setAndroidPdfHtml(null);
      setSafeUri(null);
      setRenderFailed(false);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setRenderFailed(false);
    setTextContent(null);
    setAndroidPdfHtml(null);

    const prepared = ensureNamedLocalFile(document.uri, document.name);
    setSafeUri(prepared);

    (async () => {
      try {
        if (isText) {
          const content =
            Platform.OS === "web"
              ? await (await fetch(prepared)).text()
              : await new File(prepared).text();
          if (active) {
            setTextContent(content.slice(0, 120_000));
            setLoading(false);
          }
          return;
        }

        if (Platform.OS === "android" && isPdf) {
          if (!/^https?:\/\//i.test(prepared)) {
            const file = new File(prepared);
            if (file.size > 0 && file.size <= 12 * 1024 * 1024) {
              const b64 = await file.base64();
              if (active) {
                setAndroidPdfHtml(buildAndroidPdfHtml(b64));
                setLoading(false);
              }
              return;
            }
            if (active) {
              setRenderFailed(true);
              setLoading(false);
            }
            return;
          }
          // Remote https:// PDF on Android: download to cache first so PDF.js renders cleanly
          // (Android WebView cannot render raw PDF URLs natively).
          try {
            const cached = await File.downloadFileAsync(
              prepared,
              new File(Paths.cache, `pdf-view-${Date.now()}.pdf`),
              { idempotent: true },
            );
            if (cached.size > 0 && cached.size <= 12 * 1024 * 1024) {
              const b64 = await cached.base64();
              if (active) {
                setSafeUri(cached.uri);
                setAndroidPdfHtml(buildAndroidPdfHtml(b64));
                setLoading(false);
              }
              return;
            }
          } catch {
            // Fall through to clean external-app fallback screen.
          }
          if (active) {
            setRenderFailed(true);
            setLoading(false);
          }
          return;
        }

        if (Platform.OS === "android" && !isPdf && !mime.startsWith("image/") && mime !== "text/html") {
          if (active) {
            setRenderFailed(true);
            setLoading(false);
          }
          return;
        }

        if (active) setLoading(false);
      } catch {
        if (active) {
          setRenderFailed(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [document, isPdf, isText, mime]);

  const handleOpenExternal = async () => {
    if (!document || sharing) return;
    setSharing(true);
    try {
      await openDocumentExternally(safeUri ?? document.uri, document.name, mime);
    } catch (err) {
      onError?.(
        err instanceof Error && err.message
          ? err.message
          : "Couldn't open this document in another app.",
      );
    } finally {
      setSharing(false);
    }
  };

  const sizeLabel =
    document?.sizeBytes && document.sizeBytes > 0
      ? document.sizeBytes >= 1024 * 1024
        ? `${(document.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(document.sizeBytes / 1024))} KB`
      : null;

  return (
    <Modal
      visible={Boolean(document)}
      animationType="slide"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.screen}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close document"
            style={({ pressed }) => [
              styles.headerBtn,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </Pressable>

          <View style={styles.headerCopy}>
            <Text style={styles.title} numberOfLines={1}>
              {document?.name || "Document"}
            </Text>
            {sizeLabel ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {sizeLabel}
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={() => void handleOpenExternal()}
            disabled={sharing}
            accessibilityRole="button"
            accessibilityLabel="Share or open in another app"
            style={({ pressed }) => [
              styles.headerBtn,
              { opacity: pressed || sharing ? 0.72 : 1 },
            ]}
          >
            {sharing ? (
              <ActivityIndicator size="small" color="#0A84FF" />
            ) : (
              <Ionicons name="share-outline" size={20} color="#0A84FF" />
            )}
          </Pressable>
        </View>

        {/* Viewer Stage */}
        <View style={styles.stage}>
          {textContent !== null ? (
            <ScrollView
              style={styles.textScroll}
              contentContainerStyle={[
                styles.textContent,
                { paddingBottom: Math.max(insets.bottom, 20) + 24 },
              ]}
            >
              <Text selectable style={styles.textBody}>
                {textContent || "(Empty document)"}
              </Text>
            </ScrollView>
          ) : renderFailed || !safeUri ? (
            <View style={styles.fallbackCardWrap}>
              <View style={styles.fallbackCard}>
                <View style={styles.fallbackIconHalo}>
                  <Ionicons name="document-text-outline" size={30} color="#0A84FF" />
                </View>
                <Text style={styles.fallbackTitle} numberOfLines={2}>
                  {document?.name || "Document"}
                </Text>
                <Text style={styles.fallbackSub}>
                  Open this file with a compatible viewer app on your device.
                </Text>
                <Pressable
                  onPress={() => void handleOpenExternal()}
                  disabled={sharing}
                  style={({ pressed }) => [
                    styles.fallbackBtn,
                    { opacity: pressed || sharing ? 0.82 : 1 },
                  ]}
                  accessibilityRole="button"
                >
                  <Ionicons name="open-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.fallbackBtnText}>Open with App</Text>
                </Pressable>
              </View>
            </View>
          ) : loading ? (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#0A84FF" />
              <Text style={styles.loadingText}>Opening document…</Text>
            </View>
          ) : Platform.OS === "web" ? (
            <View style={styles.webFrameWrap}>
              {/* @ts-ignore web-only iframe for native browser PDF viewing */}
              <iframe
                src={safeUri}
                title={document?.name || "Document"}
                style={{ width: "100%", height: "100%", border: "none", backgroundColor: "#FFFFFF" }}
              />
            </View>
          ) : (
            <View style={styles.webViewWrap}>
              <WebView
                key={`${safeUri}-${androidPdfHtml ? "pdf" : "file"}`}
                source={
                  androidPdfHtml
                    ? { html: androidPdfHtml }
                    : { uri: safeUri }
                }
                originWhitelist={["*"]}
                allowFileAccess
                allowUniversalAccessFromFileURLs
                allowingReadAccessToURL={
                  Platform.OS === "ios" && !/^https?:\/\//i.test(safeUri)
                    ? parentDirOf(safeUri)
                    : undefined
                }
                scalesPageToFit
                javaScriptEnabled
                domStorageEnabled
                startInLoadingState
                onMessage={(event) => {
                  if (event.nativeEvent.data === "PDF_RENDER_ERROR") {
                    setRenderFailed(true);
                  }
                }}
                onError={() => setRenderFailed(true)}
                renderLoading={() => (
                  <View style={styles.loadingOverlay}>
                    <ActivityIndicator size="large" color="#0A84FF" />
                    <Text style={styles.loadingText}>Opening document…</Text>
                  </View>
                )}
                style={styles.webView}
              />
            </View>
          )}

          {loading ? (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator size="large" color="#0A84FF" />
              <Text style={styles.loadingText}>Loading document…</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#08080A",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: "#111217",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.10)",
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 15.5,
  },
  subtitle: {
    color: "rgba(255, 255, 255, 0.56)",
    fontFamily: "Inter_400Regular",
    fontSize: 12,
  },
  stage: {
    flex: 1,
    position: "relative",
    backgroundColor: "#0E0F14",
  },
  webViewWrap: {
    flex: 1,
    backgroundColor: "#0E0F14",
  },
  webView: {
    flex: 1,
    backgroundColor: "#0E0F14",
  },
  webFrameWrap: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  textScroll: {
    flex: 1,
  },
  textContent: {
    padding: 18,
  },
  textBody: {
    color: "rgba(248, 250, 252, 0.92)",
    fontFamily: "Inter_400Regular",
    fontSize: 14.5,
    lineHeight: 22,
  },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "#0E0F14",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    color: "rgba(255, 255, 255, 0.68)",
    fontFamily: "Inter_500Medium",
    fontSize: 13.5,
  },
  fallbackCardWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  fallbackCard: {
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
    padding: 24,
    borderRadius: 24,
    backgroundColor: "#151519",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.10)",
    gap: 10,
  },
  fallbackIconHalo: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "rgba(10, 132, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(10, 132, 255, 0.30)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  fallbackTitle: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 16,
    textAlign: "center",
  },
  fallbackSub: {
    color: "rgba(255, 255, 255, 0.6)",
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  fallbackBtn: {
    marginTop: 8,
    height: 46,
    paddingHorizontal: 24,
    borderRadius: 999,
    backgroundColor: "#0A84FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  fallbackBtnText: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 14.5,
  },
});
