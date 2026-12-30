import { File } from "expo-file-system";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Path, Rect, Text as SvgText } from "react-native-svg";

import { isPlainTextDocument } from "@/utils/openChatDocument";

interface FileVisualSpec {
  badge: string;
  color: string;
  foldColor: string;
  textColor: string;
  extLabel: string;
  kind: "pdf" | "doc" | "sheet" | "slide" | "text" | "other";
}

function getExtension(name?: string, mimeType?: string): string {
  if (name) {
    const clean = name.split("?")[0].split("#")[0];
    const dot = clean.lastIndexOf(".");
    if (dot > 0 && dot < clean.length - 1) {
      return clean.slice(dot + 1).toLowerCase();
    }
  }
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.includes("pdf")) return "pdf";
  if (mime.includes("wordprocessingml") || mime.includes("msword")) return "docx";
  if (mime.includes("spreadsheetml") || mime.includes("ms-excel")) return "xlsx";
  if (mime.includes("presentationml") || mime.includes("powerpoint")) return "pptx";
  if (mime.includes("csv")) return "csv";
  if (mime.startsWith("text/")) return "txt";
  return "file";
}

function getFileSpec(ext: string): FileVisualSpec {
  switch (ext) {
    case "pdf":
      return {
        badge: "PDF",
        color: "#DC2626",
        foldColor: "#991B1B",
        textColor: "#FFFFFF",
        extLabel: "pdf",
        kind: "pdf",
      };
    case "doc":
    case "docx":
    case "rtf":
      return {
        badge: "DOC",
        color: "#2563EB",
        foldColor: "#1E40AF",
        textColor: "#FFFFFF",
        extLabel: ext,
        kind: "doc",
      };
    case "xls":
    case "xlsx":
    case "csv":
      return {
        badge: ext === "csv" ? "CSV" : "XLS",
        color: "#16A34A",
        foldColor: "#166534",
        textColor: "#FFFFFF",
        extLabel: ext,
        kind: "sheet",
      };
    case "ppt":
    case "pptx":
      return {
        badge: "PPT",
        color: "#EA580C",
        foldColor: "#9A3412",
        textColor: "#FFFFFF",
        extLabel: ext,
        kind: "slide",
      };
    case "txt":
    case "md":
    case "json":
    case "xml":
    case "log":
      return {
        badge: ext.toUpperCase().slice(0, 4),
        color: "#0A84FF",
        foldColor: "#0055B8",
        textColor: "#FFFFFF",
        extLabel: ext,
        kind: "text",
      };
    default:
      return {
        badge: ext.toUpperCase().slice(0, 4) || "FILE",
        color: "#0A84FF",
        foldColor: "#0055B8",
        textColor: "#FFFFFF",
        extLabel: ext || "file",
        kind: "other",
      };
  }
}

function formatFileSize(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Lightweight best-effort page counter for local PDF files (counts `/Type /Page` entries). */
async function inspectLocalDocument(
  uri: string,
  name: string,
  mimeType?: string,
): Promise<{ pages?: number; textSnippet?: string }> {
  if (Platform.OS === "web" || /^https?:\/\//i.test(uri)) return {};
  try {
    const file = new File(uri);
    if (!file.exists || file.size <= 0) return {};

    if (isPlainTextDocument(name, mimeType)) {
      const content = await file.text();
      return { textSnippet: content.trim().slice(0, 420) };
    }

    const ext = getExtension(name, mimeType);
    if (ext === "pdf" && file.size <= 8 * 1024 * 1024) {
      const bytes = await file.bytes();
      // Decode ASCII/Latin-1 safely to match PDF object markers without blowing up on binary streams.
      const limit = Math.min(bytes.length, 650_000);
      let chunk = "";
      for (let i = 0; i < limit; i += 4096) {
        const end = Math.min(i + 4096, limit);
        let sub = "";
        for (let j = i; j < end; j += 1) {
          sub += String.fromCharCode(bytes[j]);
        }
        chunk += sub;
      }
      const matches = chunk.match(/\/Type\s*\/Page\b(?!s)/g);
      if (matches && matches.length > 0) {
        return { pages: matches.length };
      }
      const countMatch = /\/Count\s+(\d+)/.exec(chunk);
      if (countMatch) {
        const parsed = parseInt(countMatch[1], 10);
        if (parsed > 0 && parsed < 5000) return { pages: parsed };
      }
      return { pages: 1 };
    }
  } catch {
    // Non-fatal; render clean fallback sheet preview.
  }
  return {};
}

function FoldedFileBadge({ spec }: { spec: FileVisualSpec }) {
  return (
    <Svg width={36} height={42} viewBox="0 0 36 42">
      {/* Main folded document body */}
      <Path
        d="M4 0 H24 L36 12 V38 C36 40.2 34.2 42 32 42 H4 C1.8 42 0 40.2 0 38 V4 C0 1.8 1.8 0 4 0 Z"
        fill={spec.color}
      />
      {/* Top-right folded corner */}
      <Path d="M24 0 L36 12 H27 C25.3 12 24 10.7 24 9 V0 Z" fill={spec.foldColor} />
      {/* Bold type text */}
      <SvgText
        x="18"
        y="31"
        fill={spec.textColor}
        fontSize={spec.badge.length > 3 ? "9.5" : "11"}
        fontWeight="700"
        textAnchor="middle"
      >
        {spec.badge}
      </SvgText>
    </Svg>
  );
}

export const ChatDocumentCard = React.memo(function ChatDocumentCard({
  fileUri,
  fileName,
  mimeType,
  sizeBytes,
  opening = false,
  onPress,
  onLongPress,
}: {
  fileUri?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  opening?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const displayName = fileName || "Document";
  const ext = getExtension(fileName, mimeType);
  const spec = getFileSpec(ext);
  const [inspection, setInspection] = useState<{
    pages?: number;
    textSnippet?: string;
  }>({});

  useEffect(() => {
    if (!fileUri) {
      setInspection({});
      return;
    }
    let active = true;
    void inspectLocalDocument(fileUri, displayName, mimeType).then((info) => {
      if (active) setInspection(info);
    });
    return () => {
      active = false;
    };
  }, [displayName, fileUri, mimeType]);

  const sizeLabel = formatFileSize(sizeBytes);
  const pageLabel =
    inspection.pages !== undefined
      ? `${inspection.pages} ${inspection.pages === 1 ? "page" : "pages"}`
      : null;
  const metaParts = [pageLabel, sizeLabel, spec.extLabel].filter(Boolean);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={opening}
      accessibilityRole="button"
      accessibilityLabel={`Open ${displayName}${metaParts.length ? `, ${metaParts.join(", ")}` : ""}`}
      style={({ pressed }) => [
        styles.card,
        { opacity: pressed ? 0.84 : 1 },
      ]}
    >
      {/* Top Document Sheet Preview (WhatsApp-style crisp paper header) */}
      <View style={styles.previewPane}>
        {inspection.textSnippet ? (
          <View style={styles.textPreviewSheet}>
            <Text style={styles.textPreviewBody} numberOfLines={7}>
              {inspection.textSnippet}
            </Text>
          </View>
        ) : (
          <View style={styles.paperMock}>
            <Svg width="100%" height="100%" viewBox="0 0 240 110" preserveAspectRatio="xMidYMin slice">
              {/* Crisp header block */}
              <Rect x="14" y="12" width="66" height="5" rx="2.5" fill="#1F2937" opacity="0.72" />
              <Rect x="14" y="21" width="52" height="3.5" rx="1.75" fill="#4B5563" opacity="0.45" />
              <Rect x="14" y="28" width="44" height="3.5" rx="1.75" fill="#4B5563" opacity="0.35" />

              {/* Centered title box */}
              <Rect
                x="104"
                y="11"
                width="120"
                height="20"
                rx="3"
                fill="none"
                stroke="#1F2937"
                strokeWidth="1.2"
                opacity="0.65"
              />
              <Rect x="118" y="16.5" width="92" height="4" rx="2" fill="#1F2937" opacity="0.7" />
              <Rect x="132" y="23.5" width="64" height="3" rx="1.5" fill="#4B5563" opacity="0.48" />

              {/* Body info box */}
              <Rect
                x="14"
                y="41"
                width="210"
                height="22"
                rx="2.5"
                fill="#F3F4F6"
                stroke="#9CA3AF"
                strokeWidth="0.8"
              />
              <Rect x="22" y="47" width="84" height="3.5" rx="1.75" fill="#374151" opacity="0.6" />
              <Rect x="22" y="54" width="62" height="3" rx="1.5" fill="#6B7280" opacity="0.45" />
              <Rect x="146" y="47" width="66" height="3.5" rx="1.75" fill="#374151" opacity="0.52" />
              <Rect x="146" y="54" width="48" height="3" rx="1.5" fill="#6B7280" opacity="0.4" />

              {/* Table / structured content lines */}
              <Rect
                x="14"
                y="70"
                width="210"
                height="34"
                rx="2.5"
                fill="none"
                stroke="#9CA3AF"
                strokeWidth="0.9"
              />
              <Rect x="14" y="70" width="210" height="11" fill="#E5E7EB" opacity="0.75" />
              <Rect x="22" y="74" width="42" height="3" rx="1.5" fill="#374151" opacity="0.7" />
              <Rect x="84" y="74" width="32" height="3" rx="1.5" fill="#374151" opacity="0.55" />
              <Rect x="136" y="74" width="32" height="3" rx="1.5" fill="#374151" opacity="0.55" />
              <Rect x="186" y="74" width="28" height="3" rx="1.5" fill="#374151" opacity="0.55" />

              <Rect x="22" y="87" width="52" height="3" rx="1.5" fill="#6B7280" opacity="0.55" />
              <Rect x="84" y="87" width="24" height="3" rx="1.5" fill="#6B7280" opacity="0.45" />
              <Rect x="136" y="87" width="24" height="3" rx="1.5" fill="#6B7280" opacity="0.45" />
              <Rect x="186" y="87" width="24" height="3" rx="1.5" fill="#6B7280" opacity="0.45" />

              <Rect x="22" y="96" width="46" height="3" rx="1.5" fill="#6B7280" opacity="0.45" />
              <Rect x="84" y="96" width="26" height="3" rx="1.5" fill="#6B7280" opacity="0.38" />
              <Rect x="136" y="96" width="22" height="3" rx="1.5" fill="#6B7280" opacity="0.38" />
              <Rect x="186" y="96" width="26" height="3" rx="1.5" fill="#6B7280" opacity="0.38" />
            </Svg>
          </View>
        )}

        {opening ? (
          <View style={styles.openingOverlay}>
            <ActivityIndicator size="small" color="#0A84FF" />
            <Text style={styles.openingText}>Opening…</Text>
          </View>
        ) : null}
      </View>

      {/* Bottom File Identity Footer (Folded Badge + Filename + Page · Size · Ext) */}
      <View style={styles.footer}>
        <View style={styles.badgeWrap}>
          <FoldedFileBadge spec={spec} />
        </View>
        <View style={styles.metaCol}>
          <Text numberOfLines={1} style={styles.fileName}>
            {displayName}
          </Text>
          <Text numberOfLines={1} style={styles.fileMeta}>
            {opening
              ? "Opening document…"
              : metaParts.length > 0
                ? metaParts.join(" · ")
                : "Tap to open"}
          </Text>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    width: 244,
    maxWidth: "100%",
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "rgba(0, 0, 0, 0.22)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  previewPane: {
    width: "100%",
    height: 112,
    backgroundColor: "#FAFAFC",
    overflow: "hidden",
    position: "relative",
  },
  paperMock: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  textPreviewSheet: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
  },
  textPreviewBody: {
    color: "#1F2937",
    fontFamily: "Inter_400Regular",
    fontSize: 10.5,
    lineHeight: 14.5,
  },
  openingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(8, 9, 13, 0.62)",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  openingText: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: "rgba(12, 13, 18, 0.42)",
  },
  badgeWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  metaCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  fileName: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
    lineHeight: 19,
  },
  fileMeta: {
    color: "rgba(255, 255, 255, 0.66)",
    fontFamily: "Inter_400Regular",
    fontSize: 12.5,
    lineHeight: 16,
  },
});
