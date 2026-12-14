import { File } from "expo-file-system";
import { Platform } from "react-native";

// Extensions the API accepts for each image mime type (storage.service.ts's expectedExt map).
const ACCEPTABLE_IMAGE_EXTENSIONS: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "image/avif": ["avif"],
  "image/heic": ["heic"],
  "image/heif": ["heif"],
  "image/bmp": ["bmp"],
  "image/x-ms-bmp": ["bmp"],
  "image/tiff": ["tiff", "tif"],
  "image/x-tiff": ["tiff", "tif"],
};
const PRIMARY_IMAGE_EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/bmp": "bmp",
  "image/x-ms-bmp": "bmp",
  "image/tiff": "tiff",
  "image/x-tiff": "tiff",
};

const MAX_SAFE_IMAGE_BYTES = 3.8 * 1024 * 1024; // Comfortably under API's 5 MB MAX_IMAGE_SIZE
const TRANSCODE_TO_JPEG_MIMES = new Set([
  "image/heic",
  "image/heif",
  "image/avif",
  "image/bmp",
  "image/x-ms-bmp",
  "image/tiff",
  "image/x-tiff",
]);

/**
 * Ensures the filename extension matches the actual MIME type being sent so the
 * backend's strict MIME-to-extension validator never rejects screenshots or gallery files.
 */
export function withMimeMatchingExtension(name: string, mimeType: string): string {
  const type = mimeType.toLowerCase();
  const acceptable = ACCEPTABLE_IMAGE_EXTENSIONS[type];
  if (!acceptable) return name;
  const currentExt = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (currentExt && acceptable.includes(currentExt)) return name;
  return `${name.replace(/\.[a-z0-9]+$/i, "")}.${PRIMARY_IMAGE_EXTENSION[type]}`;
}

/** Detects the true image MIME type from raw file magic bytes. */
export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  // GIF: GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "image/gif";
  }
  // BMP: BM
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return "image/bmp";
  }
  // ISO BMFF (HEIC / HEIF / AVIF): ....ftyp<brand>
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!).toLowerCase();
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (
      brand === "heic" ||
      brand === "heix" ||
      brand === "hevc" ||
      brand === "hevx" ||
      brand === "mif1" ||
      brand === "msf1"
    ) {
      return "image/heic";
    }
  }
  return null;
}

async function readNativeBytes(uri: string): Promise<Uint8Array | null> {
  try {
    const file = new File(uri);
    const bytes = await file.bytes();
    if (bytes && bytes.length > 0) return bytes;
  } catch {
    // Some Android content:// picker URIs cannot be opened via Expo File directly.
  }
  try {
    const response = await fetch(uri);
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 0) return new Uint8Array(buffer);
  } catch {
    // Fall through to manipulator normalization for images.
  }
  return null;
}

async function normalizeImageToJpeg(
  uri: string,
  maxWidth = 1600,
  compress = 0.84,
): Promise<{ uri: string; bytes: Uint8Array } | null> {
  try {
    const mod = await import("expo-image-manipulator");
    const context = mod.ImageManipulator.manipulate(uri);
    try {
      context.resize({ width: maxWidth });
      const rendered = await context.renderAsync();
      try {
        const saved = await rendered.saveAsync({
          format: mod.SaveFormat.JPEG,
          compress,
        });
        const bytes = await readNativeBytes(saved.uri);
        if (bytes && bytes.length > 0) {
          return { uri: saved.uri, bytes };
        }
      } finally {
        rendered.release?.();
      }
    } finally {
      context.release?.();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Appends a local file (camera / image picker URI) to a FormData body.
 *
 * - On native, reads real bytes eagerly (supporting Android `content://` URIs),
 *   auto-converts HEIC/oversized camera photos into crisp JPEGs under the API's
 *   5 MB limit, and aligns both MIME type and filename extension to the file's
 *   actual magic bytes so screenshots and gallery images never fail validation.
 */
export async function appendLocalFile(
  form: FormData,
  field: string,
  uri: string,
  name: string,
  type: string,
  options?: { maxImageBytes?: number },
): Promise<void> {
  const maxImageBytes = options?.maxImageBytes ?? MAX_SAFE_IMAGE_BYTES;

  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    const actualType = blob.type || type;
    form.append(field, blob, withMimeMatchingExtension(name, actualType));
    return;
  }

  const isImage =
    type.toLowerCase().startsWith("image/") ||
    /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i.test(name);

  let bytes = await readNativeBytes(uri);
  let resolvedType = type.toLowerCase() === "image/jpg" ? "image/jpeg" : type;

  if (isImage) {
    const detected = bytes ? detectImageMimeFromBytes(bytes) : null;
    if (detected) resolvedType = detected;

    const needsNormalization =
      !bytes ||
      bytes.length > maxImageBytes ||
      TRANSCODE_TO_JPEG_MIMES.has(resolvedType.toLowerCase());

    if (needsNormalization) {
      let normalized = await normalizeImageToJpeg(uri, 1600, 0.84);
      if (normalized && normalized.bytes.length > maxImageBytes) {
        normalized = await normalizeImageToJpeg(normalized.uri, 1200, 0.72);
      }
      if (normalized) {
        bytes = normalized.bytes;
        resolvedType = "image/jpeg";
      }
    }
  }

  if (bytes) {
    const finalName = isImage
      ? withMimeMatchingExtension(name, resolvedType)
      : name;
    const finalBytes = bytes;
    form.append(field, {
      name: finalName,
      type: resolvedType,
      bytes: () => finalBytes,
    } as unknown as Blob);
    return;
  }

  // Last-resort fallback if a test stub provides File.bytes() without real bytes.
  const file = new File(uri);
  form.append(field, {
    name: isImage ? withMimeMatchingExtension(name, resolvedType) : name,
    type: resolvedType,
    bytes: () => file.bytes(),
  } as unknown as Blob);
}
