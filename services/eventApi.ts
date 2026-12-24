import { CATEGORIES, type Event, type EventCategory } from "@/constants/events";
import { File as ExpoFile } from "expo-file-system";
import { Platform } from "react-native";
import { API_BASE, api } from "@/utils/apiClient";

export const USE_EVENTS_API = process.env.EXPO_PUBLIC_USE_EVENTS_API !== "false";

export interface ApiEvent {
  id: string;
  event_id: string;
  title: string;
  description: string | null;
  cover_image: string | null;
  category: string | null;
  location: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_meters: number | null;
  start_date: string;
  time: string;
  end_date: string | null;
  end_time: string | null;
  status: "draft" | "published" | "paused" | "cancelled";
  capacity: number | null;
  is_paid: boolean;
  price_minor: string | null;
  currency: string;
  booking_url: string | null;
  instructions: string | null;
  tags: string[];
  organisation_id: string | null;
  views_count: number;
  saves_count: number;
  rating_avg: number;
  review_count: number;
  poster_id: string;
  interactions?: Event["interactions"];
  organizer_avatar_url?: string | null;
  organizerAvatarUrl?: string | null;
  organiser_avatar_url?: string | null;
  organiserAvatarUrl?: string | null;
  organisation_logo_url?: string | null;
  poster_avatar_url?: string | null;
  organisation?: {
    logo_url?: string | null;
    logoUrl?: string | null;
    logo_key?: string | null;
    logoKey?: string | null;
    name?: string | null;
  } | null;
  organization?: {
    logo_url?: string | null;
    logoUrl?: string | null;
    logo_key?: string | null;
    logoKey?: string | null;
    name?: string | null;
  } | null;
  poster?: {
    avatar_url?: string | null;
    avatarUrl?: string | null;
    avatar_key?: string | null;
    avatarKey?: string | null;
    username?: string | null;
  } | null;
  owner?: {
    avatar_url?: string | null;
    avatarUrl?: string | null;
    avatar_key?: string | null;
    avatarKey?: string | null;
    username?: string | null;
  } | null;
  organizer_name?: string | null;
  created_at: string;
  updated_at: string;
}

function normalizeMediaUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (/^(https?:|file:|content:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  const base = typeof API_BASE === "string" ? API_BASE.replace(/\/$/, "") : "";
  if (value.startsWith("/")) return base ? `${base}${value}` : value;
  if (base) return `${base}/${value.replace(/^\/+/, "")}`;
  return value;
}

function resolveOrganizerAvatar(record: ApiEvent): string | undefined {
  const candidates = [
    record.organizer_avatar_url,
    record.organizerAvatarUrl,
    record.organiser_avatar_url,
    record.organiserAvatarUrl,
    record.organisation_logo_url,
    record.organisation?.logo_url,
    record.organisation?.logoUrl,
    record.organisation?.logo_key,
    record.organisation?.logoKey,
    record.organization?.logo_url,
    record.organization?.logoUrl,
    record.organization?.logo_key,
    record.organization?.logoKey,
    record.poster_avatar_url,
    record.poster?.avatar_url,
    record.poster?.avatarUrl,
    record.poster?.avatar_key,
    record.poster?.avatarKey,
    record.owner?.avatar_url,
    record.owner?.avatarUrl,
    record.owner?.avatar_key,
    record.owner?.avatarKey,
  ];
  for (const candidate of candidates) {
    const resolved = normalizeMediaUrl(candidate);
    if (resolved) return resolved;
  }
  return undefined;
}

interface ApiEventPage {
  items: ApiEvent[];
  page: number;
  limit: number;
  total: number;
}

export interface EventWriteInput {
  organisationId?: string;
  image: string;
  imageMimeType?: string;
  imageFileName?: string;
  title: string;
  description: string;
  category: Exclude<EventCategory, "All">;
  location: string;
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  date: string;
  time: string;
  endDate?: string;
  endTime?: string;
  capacity: number;
  isPaid: boolean;
  price: number;
  websiteUrl?: string;
  instructions?: string;
}

const IMAGE_EXTENSIONS: Record<string, string> = {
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

// Extensions the API accepts for each mime type (storage.service.ts's own expectedExt map).
// The picker's reported fileName and mimeType can disagree (e.g. an iOS asset named
// "IMG_1234.HEIC" whose mimeType comes back "image/jpeg" after OS-level transcoding),
// so the extension actually sent must be reconciled to the mime type, not trusted as is.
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

function inferImageMimeType(uri: string, name?: string) {
  const extension = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(name ?? uri)?.[1]?.toLowerCase();
  const byExtension: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", jpe: "image/jpeg", png: "image/png",
    webp: "image/webp", gif: "image/gif", avif: "image/avif", heic: "image/heic",
    heif: "image/heif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff",
  };
  return (extension && byExtension[extension]) || "image/jpeg";
}

function imageFileName(input: EventWriteInput, mimeType: string) {
  const fallbackExt = IMAGE_EXTENSIONS[mimeType] ?? "jpg";
  const acceptableExts = ACCEPTABLE_IMAGE_EXTENSIONS[mimeType] ?? [fallbackExt];
  const withMimeMatchingExtension = (name: string) => {
    const currentExt = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
    if (currentExt && acceptableExts.includes(currentExt)) return name;
    return `${name.replace(/\.[a-z0-9]+$/i, "")}.${fallbackExt}`;
  };

  const suppliedName = input.imageFileName?.trim();
  if (suppliedName) return withMimeMatchingExtension(suppliedName.replace(/[\\/]/g, "_"));
  const leaf = input.image.split(/[\\/]/).pop()?.split(/[?#]/)[0];
  if (leaf && /\.[a-z0-9]{2,5}$/i.test(leaf)) return withMimeMatchingExtension(leaf);
  return `cover.${fallbackExt}`;
}

async function appendCoverImage(form: FormData, input: EventWriteInput) {
  if (!/^(file|content|blob):/i.test(input.image)) {
    throw new Error("Choose an event image from your device before publishing.");
  }
  let mimeType = input.imageMimeType?.toLowerCase() || inferImageMimeType(input.image, input.imageFileName);
  if (!mimeType.startsWith("image/")) mimeType = inferImageMimeType(input.image, input.imageFileName);
  if (mimeType === "image/jpg" || mimeType === "image/pjpeg") mimeType = "image/jpeg";

  if (Platform.OS === "web") {
    const response = await fetch(input.image);
    if (!response.ok) throw new Error("We couldn't read the selected event image.");
    const blob = await response.blob();
    if (!input.imageMimeType && blob.type.startsWith("image/")) mimeType = blob.type;
    form.append("cover_image", blob, imageFileName(input, mimeType));
    return;
  }

  let bytes: Uint8Array | null = null;
  try {
    const file = new ExpoFile(input.image);
    const read = await file.bytes();
    if (read && read.length > 0) bytes = read;
  } catch {
    try {
      const response = await fetch(input.image);
      if (response.ok) {
        const buf = await response.arrayBuffer();
        if (buf.byteLength > 0) bytes = new Uint8Array(buf);
      }
    } catch {
      // Fall through to manipulator normalization.
    }
  }

  // Detect real format from magic bytes so Android screenshots/WebP/HEIC never fail validation
  if (bytes && bytes.length >= 12) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      mimeType = "image/jpeg";
    } else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      mimeType = "image/png";
    } else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) {
      mimeType = "image/webp";
    } else if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      mimeType = "image/heic";
    }
  }

  // Normalize unreadable content:// URIs, HEIC photos, or >8 MB banners into crisp JPEG
  const needsNormalization =
    !bytes ||
    bytes.length > 8 * 1024 * 1024 ||
    mimeType === "image/heic" ||
    mimeType === "image/heif";
  if (needsNormalization) {
    try {
      const mod = await import("expo-image-manipulator");
      const ctx = mod.ImageManipulator.manipulate(input.image);
      try {
        ctx.resize({ width: 1800 });
        const rendered = await ctx.renderAsync();
        try {
          const saved = await rendered.saveAsync({
            format: mod.SaveFormat.JPEG,
            compress: 0.86,
          });
          const savedBytes = await new ExpoFile(saved.uri).bytes();
          if (savedBytes && savedBytes.length > 0) {
            bytes = savedBytes;
            mimeType = "image/jpeg";
          }
        } finally {
          rendered.release?.();
        }
      } finally {
        ctx.release?.();
      }
    } catch {
      // Keep original bytes if available.
    }
  }

  if (!bytes || bytes.length === 0) {
    throw new Error("We couldn't read this image from your device. Choose it again from your gallery.");
  }

  const finalBytes = bytes;
  form.append("cover_image", {
    name: imageFileName(input, mimeType),
    type: mimeType,
    bytes: () => finalBytes,
  } as unknown as Blob);
}

export function mapApiEvent(record: ApiEvent, organizer?: string): Event {
  const rawCategory = (record.category ?? "").trim();
  const matchedPreset = CATEGORIES.find(
    (candidate): candidate is Exclude<EventCategory, "All"> =>
      candidate !== "All" &&
      candidate.toLowerCase() === rawCategory.toLowerCase(),
  );
  const category = matchedPreset ?? (rawCategory || "Community");

  return {
    id: record.id || record.event_id,
    ownerId: record.poster_id,
    organisationId: record.organisation_id ?? undefined,
    title: record.title,
    category,
    description: record.description ?? "",
    location: record.location,
    latitude: record.latitude ?? undefined,
    longitude: record.longitude ?? undefined,
    radiusMeters: record.radius_meters ?? undefined,
    city: record.city ?? record.location.split(",").pop()?.trim() ?? record.location,
    date: record.start_date.slice(0, 10),
    time: record.time,
    endTime: record.end_time ?? "",
    endDate: record.end_date?.slice(0, 10),
    price: record.price_minor === null ? 0 : Number(record.price_minor),
    currency: record.currency,
    organizerAvatarUrl: resolveOrganizerAvatar(record),
    organizer:
      record.organizer_name?.trim() ||
      record.organisation?.name?.trim() ||
      record.organization?.name?.trim() ||
      organizer ||
      "Event organiser",
    organizerWebsite: record.booking_url ?? undefined,
    attendees: 0,
    capacity: record.capacity ?? 0,
    image: record.cover_image ?? "",
    tags: record.tags,
    isFeatured: false,
    isSponsored: false,
    isPaid: record.is_paid,
    distance: 0,
    rating: record.rating_avg,
    reviewCount: record.review_count,
    viewCount: record.views_count,
    savesCount: record.saves_count,
    interactions: record.interactions,
    instructions: record.instructions?.split(/\r?\n/).filter(Boolean),
  };
}

export async function fetchHomeEventPage(page: number, category: string, activeSince: string) {
  const query = new URLSearchParams({ page: String(page), limit: "12", activeSince });
  if (category === "Community") {
    // Uncategorised and older custom categories also map to Community.
    query.set("excludeCategories", CATEGORIES.filter(name => name !== "All" && name !== "Community").join(","));
  } else if (category !== "All") {
    query.set("category", category);
  }
  const result = await api.get<ApiEventPage>(`/api/v1/events?${query}`);
  return {
    items: result.items.map(record => mapApiEvent(record)),
    nextPage: result.items.length > 0 && page * result.limit < result.total ? page + 1 : undefined,
  };
}

export async function listApiEvents(): Promise<ApiEvent[]> {
  return listApiEventsAt("/api/v1/events");
}

export async function listApiPublisherEvents(): Promise<ApiEvent[]> {
  return listApiEventsAt("/api/v1/events/me/events");
}

async function listApiEventsAt(path: string): Promise<ApiEvent[]> {
  const limit = 100;
  const records: ApiEvent[] = [];
  let page = 1;
  let total = Number.POSITIVE_INFINITY;

  while (records.length < total) {
    const result = await api.get<ApiEventPage>(
      `${path}?page=${page}&limit=${limit}`,
    );
    records.push(...result.items);
    total = result.total;
    if (result.items.length === 0 || page * result.limit >= result.total) break;
    page += 1;
  }

  return records;
}

export async function updateApiEventStatus(
  id: string,
  status: "published" | "paused",
): Promise<ApiEvent> {
  return api.patch<ApiEvent>(`/api/v1/events/${encodeURIComponent(id)}`, {
    status,
  });
}

export async function getApiEvent(id: string): Promise<ApiEvent> {
  return api.get<ApiEvent>(`/api/v1/events/${encodeURIComponent(id)}`);
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeClockTime(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^([01]\d|2[0-3]):([0-5]\d)/);
  return match ? `${match[1]}:${match[2]}` : trimmed;
}

function toApiPayload(
  input: EventWriteInput,
  status?: "published",
) {
  const endDate = input.endDate?.trim() || "";
  const endTime = input.endTime?.trim() ? normalizeClockTime(input.endTime) : "";
  const normalizedEndDate = endDate && endDate !== input.date ? endDate : "";
  const cityTail = input.location.includes(",")
    ? input.location.split(",").pop()?.trim().slice(0, 120) || ""
    : "";
  const orgId = input.organisationId?.trim();
  const hasValidRadius =
    input.radiusMeters !== undefined &&
    Number.isInteger(input.radiusMeters) &&
    input.radiusMeters >= 50 &&
    input.radiusMeters <= 100_000;
  return {
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category.trim(),
    location: input.location.trim(),
    ...(cityTail ? { city: cityTail } : {}),
    ...(orgId && UUID_PATTERN.test(orgId) ? { organisation_id: orgId } : {}),
    ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
    ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
    ...(hasValidRadius ? { radius_meters: input.radiusMeters } : {}),
    start_date: input.date,
    time: normalizeClockTime(input.time),
    ...(status
      ? {
          ...(normalizedEndDate ? { end_date: normalizedEndDate } : {}),
          ...(endTime ? { end_time: endTime } : {}),
        }
      : {
          ...(input.endDate !== undefined ? { end_date: normalizedEndDate || null } : {}),
          ...(input.endTime !== undefined ? { end_time: endTime || null } : {}),
        }),
    timezone: "Africa/Kigali",
    ...(status ? { status } : {}),
    capacity: input.capacity > 0 ? input.capacity : null,
    is_paid: input.isPaid,
    // Paid entry: send price_minor (and booking_url if external).
    // Free entry (or switching to in-app paid): explicitly clear stale price/booking_url on updates.
    ...(input.isPaid
      ? {
          price_minor: input.price > 0 ? String(Math.round(input.price)) : null,
          ...(input.websiteUrl?.trim()
            ? { booking_url: input.websiteUrl.trim() }
            : !status
              ? { booking_url: null }
              : {}),
        }
      : !status
        ? { price_minor: null, booking_url: null }
        : {}),
    currency: "RWF",
    ...(input.instructions !== undefined
      ? {
          instructions: input.instructions.trim()
            ? input.instructions.trim()
            : status
              ? undefined
              : null,
        }
      : {}),
    tags: [input.category.trim().toLowerCase()],
  };
}

async function createEventForm(input: EventWriteInput): Promise<FormData> {
  const form = new FormData();
  for (const [key, value] of Object.entries(toApiPayload(input, "published"))) {
    if (value === undefined || value === null) continue;
    form.append(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  await appendCoverImage(form, input);
  return form;
}

export async function createApiEvent(input: EventWriteInput): Promise<ApiEvent> {
  const form = await createEventForm(input);
  return api.postForm<ApiEvent>("/api/v1/events", form);
}

export async function updateApiEvent(
  id: string,
  input: EventWriteInput,
): Promise<ApiEvent> {
  const payload = toApiPayload(input);
  if (/^(file|content|blob):/i.test(input.image)) {
    const form = new FormData();
    for (const [key, value] of Object.entries(payload)) {
      if (value === undefined) continue;
      if (value === null) {
        // Backend multipart parsers treat "" as null for date/url fields, and "null" for nullable ints/bigints;
        // end_time regex rejects both "" and "null", so omit it when clearing on multipart updates.
        if (key === "end_date" || key === "booking_url") {
          form.append(key, "");
        } else if (key === "capacity" || key === "price_minor") {
          form.append(key, "null");
        }
        continue;
      }
      form.append(key, Array.isArray(value) ? value.join(",") : String(value));
    }
    await appendCoverImage(form, input);
    return api.patchForm<ApiEvent>(
      `/api/v1/events/${encodeURIComponent(id)}`,
      form,
    );
  }
  return api.patch<ApiEvent>(`/api/v1/events/${encodeURIComponent(id)}`, payload);
}
