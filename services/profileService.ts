import AsyncStorage from "@react-native-async-storage/async-storage";

import { api, ApiError } from "@/utils/apiClient";
import { appendLocalFile } from "@/utils/formDataFile";

/**
 * Profile and settings API adapters. With EXPO_PUBLIC_USE_PROFILE_API disabled,
 * the demonstration uses per-user device storage.
 */
export const USE_PROFILE_API = process.env.EXPO_PUBLIC_USE_PROFILE_API === "true";

/**
 * Which profile/settings features have a working data source. The UI hides
 * anything set to false instead of rendering a dead control. When the real API
 * is enabled, switch off any feature whose endpoint hasn't shipped yet.
 */
export const PROFILE_FEATURES = {
  notificationPreferences: true,
  discoveryPreferences: true,
  savedOrganisers: true,
  reviews: true,
  businessVerification: true,
  /** No visibility model exists in the API or the app yet. */
  accountVisibility: false,
  /** Chat has no blocking in the approved scope. */
  blockedUsers: false,
  /** The app ships English only; there is no i18n layer. */
  languagePreference: false,
} as const;

export type ProfileFeature = keyof typeof PROFILE_FEATURES;

export interface NotificationPreferences {
  eventRecommendations: boolean;
  categoryUpdates: boolean;
  eventUpdates: boolean;
  savedOrganiserUpdates: boolean;
  promotional: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  eventRecommendations: true,
  categoryUpdates: true,
  eventUpdates: true,
  savedOrganiserUpdates: true,
  promotional: false,
};

type ApiNotificationPreferences = {
  eventRecommendations?: boolean;
  categoryUpdates?: boolean;
  eventUpdates?: boolean;
  bookingUpdates?: boolean;
  savedOrganiserUpdates?: boolean;
  promotional?: boolean;
};

function normalizeNotificationPreferences(
  prefs: ApiNotificationPreferences | null | undefined,
): NotificationPreferences {
  const merged = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...(prefs ?? {}) };
  if (prefs?.eventUpdates === undefined && typeof prefs?.bookingUpdates === "boolean") {
    merged.eventUpdates = prefs.bookingUpdates;
  }
  return {
    eventRecommendations: !!merged.eventRecommendations,
    categoryUpdates: !!merged.categoryUpdates,
    eventUpdates: !!merged.eventUpdates,
    savedOrganiserUpdates: !!merged.savedOrganiserUpdates,
    promotional: !!merged.promotional,
  };
}

function toApiNotificationPreferences(
  patch: Partial<NotificationPreferences>,
): Record<string, boolean> {
  const body: Record<string, boolean> = {};
  if (patch.eventRecommendations !== undefined) body.eventRecommendations = patch.eventRecommendations;
  if (patch.categoryUpdates !== undefined) body.categoryUpdates = patch.categoryUpdates;
  if (patch.eventUpdates !== undefined) body.eventUpdates = patch.eventUpdates;
  if (patch.savedOrganiserUpdates !== undefined) body.savedOrganiserUpdates = patch.savedOrganiserUpdates;
  if (patch.promotional !== undefined) body.promotional = patch.promotional;
  return body;
}

export interface DiscoveryPreferences {
  /** Event category names, matching `Event.category`. */
  categories: string[];
  location?: string;
}

export const DEFAULT_DISCOVERY_PREFERENCES: DiscoveryPreferences = { categories: [] };

export type SocialPlatform = "instagram" | "facebook" | "x" | "tiktok" | "youtube" | "linkedin";

/**
 * Public details a publisher shows on their profile, beyond what the user and
 * organisation records hold. Individuals use the contact, website, category
 * and social fields; the legal fields apply to businesses only.
 */
export interface PublisherProfile {
  /** Event category names the publisher runs, matching `Event.category`. */
  categories: string[];
  contactEmail?: string;
  contactPhone?: string;
  website?: string;
  /** Full URLs keyed by platform. */
  socialLinks: Partial<Record<SocialPlatform, string>>;
  legalName?: string;
  registrationNumber?: string;
  /** Only the last digits are shown on the profile. */
  taxId?: string;
}

export const DEFAULT_PUBLISHER_PROFILE: PublisherProfile = { categories: [], socialLinks: {} };

/**
 * An organiser the user bookmarked. This is a private bookmark list, not a
 * social follow: it has no counts and the organiser is never notified.
 */
export interface SavedOrganiser {
  id: string;
  name: string;
  type?: "business" | "individual";
  logoUrl?: string;
  location?: string;
  savedAt: string;
}

export interface Review {
  id: string;
  eventId: string;
  eventTitle: string;
  /** Whole stars, 1–5. */
  rating: number;
  comment?: string;
  createdAt: string;
}

export interface ReviewInput {
  eventId: string;
  eventTitle: string;
  rating: number;
  comment?: string;
}

/** `unverified` = nothing submitted yet. */
export type BusinessVerificationStatus = "unverified" | "pending" | "verified" | "rejected";

export interface VerificationRequirement {
  id: "phone" | "registration" | "tax_id" | "representative_id" | "payment_website";
  label: string;
  description: string;
  completed: boolean;
}

export interface BusinessVerification {
  status: BusinessVerificationStatus;
  requirements: VerificationRequirement[];
  /** Shown when status is `rejected`. */
  rejectionReason?: string;
  submittedAt?: string;
}

export interface BusinessVerificationInput {
  legalName: string;
  registrationNumber: string;
  taxId: string;
  representativeName: string;
  /** Where customers pay for tickets (journey: paid events redirect there). */
  paymentWebsite: string;
  /** Photo or scan of the RDB registration certificate (local URI until uploads exist). */
  registrationDocumentUri: string;
}

/** Codes are 6 digits; the demo treats this one as wrong so the error state can be reviewed. */
export const DEMO_WRONG_CODE = "000000";
export const PHONE_CODE_RESEND_SECONDS = 60;
export const PHONE_CODE_MAX_ATTEMPTS = 5;

export type PhoneVerificationPurpose = "SETTINGS" | "PAYMENT" | "CHAT";

export interface PhoneVerificationRequest {
  id: string;
  phone: string;
  expiresAt: string;
  /** Seconds before another code can be requested. */
  resendAfterSeconds: number;
}

export const REVIEW_COMMENT_MAX = 500;

/** Stable id for an organiser while events only carry a display name. */
export function organiserIdFromName(name: string): string {
  return (
    "org_" +
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

export function validateReview(input: Pick<ReviewInput, "rating" | "comment">): string | null {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    return "Choose a rating from 1 to 5 stars.";
  }
  if ((input.comment?.trim().length ?? 0) > REVIEW_COMMENT_MAX) {
    return `Keep your review under ${REVIEW_COMMENT_MAX} characters.`;
  }
  return null;
}

export function validateBusinessVerification(input: BusinessVerificationInput): string | null {
  if (input.legalName.trim().length < 2) return "Enter your legal business name.";
  if (!input.registrationNumber.trim()) return "Enter your business registration number.";
  if (!/^\d{9}$/.test(input.taxId.replace(/\s/g, ""))) return "Enter your 9-digit TIN.";
  if (input.representativeName.trim().length < 2) return "Enter the name of the authorised representative.";
  const website = input.paymentWebsite.trim();
  if (website && !/^https?:\/\/([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(website)) {
    return "Enter a valid business website, starting with https://";
  }
  if (!input.registrationDocumentUri) return "Add a photo or scan of your registration certificate.";
  return null;
}

export function validatePhoneCode(code: string): string | null {
  return /^\d{6}$/.test(code) ? null : "Enter the 6-digit code.";
}

function isInternalApiMessage(message?: string): boolean {
  if (!message) return false;
  return (
    /\/api\/v\d+\//i.test(message) ||
    /^cannot\s+(get|post|put|patch|delete|head|options)\s+\//i.test(message) ||
    /not\s*found\s*:\s*\//i.test(message) ||
    /^request failed(\s+\(\d+\))?$/i.test(message.trim()) ||
    message.trim() === "This service is temporarily unavailable. Please try again later."
  );
}

export function describeProfileError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 404 || error.status >= 500 || isInternalApiMessage(error.message)) {
      return fallback;
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) {
    if (isInternalApiMessage(error.message)) return fallback;
    return error.message;
  }
  return fallback;
}

// ---------------------------------------------------------------------------
// Local demo storage
// ---------------------------------------------------------------------------

const STORAGE_PREFIX = "@eventis_profile";
const storageKey = (userId: string, slice: string) => `${STORAGE_PREFIX}:${userId}:${slice}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Keeps demo loading states visible without slowing tests down. */
const DEMO_LATENCY_MS = process.env.NODE_ENV === "test" ? 0 : 350;

async function readLocal<T>(userId: string, slice: string, fallback: T): Promise<T> {
  const raw = await AsyncStorage.getItem(storageKey(userId, slice));
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeLocal<T>(userId: string, slice: string, value: T): Promise<T> {
  await AsyncStorage.setItem(storageKey(userId, slice), JSON.stringify(value));
  return value;
}

function baseRequirements(phoneVerified: boolean): VerificationRequirement[] {
  return [
    {
      id: "phone",
      label: "Verified phone number",
      description: "Confirm the account phone number with a one-time code.",
      completed: phoneVerified,
    },
    {
      id: "registration",
      label: "Business registration",
      description: "Legal name, RDB registration number and certificate.",
      completed: false,
    },
    {
      id: "tax_id",
      label: "Tax identification (TIN)",
      description: "Your 9-digit tax number to confirm business registration.",
      completed: false,
    },
    {
      id: "representative_id",
      label: "Authorised representative",
      description: "The person allowed to act for the business.",
      completed: false,
    },
  ];
}

// ---------------------------------------------------------------------------
// Notification preferences
// ---------------------------------------------------------------------------

export async function fetchNotificationPreferences(userId: string): Promise<NotificationPreferences> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const stored = await readLocal<ApiNotificationPreferences>(userId, "notifications", {});
    return normalizeNotificationPreferences(stored);
  }
  const data = await api.get<ApiNotificationPreferences>("/api/v1/me/notification-preferences");
  return normalizeNotificationPreferences(data);
}

export async function updateNotificationPreferences(
  userId: string,
  patch: Partial<NotificationPreferences>,
): Promise<NotificationPreferences> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const current = await fetchNotificationPreferences(userId);
    return writeLocal(userId, "notifications", normalizeNotificationPreferences({ ...current, ...patch }));
  }
  const data = await api.patch<ApiNotificationPreferences>(
    "/api/v1/me/notification-preferences",
    toApiNotificationPreferences(patch),
  );
  return normalizeNotificationPreferences(data);
}

// ---------------------------------------------------------------------------
// Discovery preferences
// ---------------------------------------------------------------------------

interface ApiCategory { id: string; name: string; slug: string }
interface ApiDiscoveryPreferences { preferredLocation: string | null; categoryIds: string[] }

async function fetchCategoryCatalog(): Promise<ApiCategory[]> {
  const reply = await api.get<{ items: ApiCategory[] }>("/api/v1/events/categories");
  return reply.items;
}

function categoryName(category: ApiCategory): string {
  return ({ arts: "Art", food: "Food" } as Record<string, string>)[category.slug] ?? category.name;
}

function categoryIds(names: string[], catalog: ApiCategory[]): string[] {
  return [...new Set(names.map((name) => {
    const key = name.trim().toLowerCase();
    const category = catalog.find((row) =>
      categoryName(row).toLowerCase() === key || row.name.toLowerCase() === key || row.slug === key,
    );
    if (!category) throw new Error(`The category "${name}" is no longer available. Choose another category.`);
    return category.id;
  }))];
}

function categoryNames(ids: string[], catalog: ApiCategory[]): string[] {
  const selected = new Set(ids);
  return catalog.filter((row) => selected.has(row.id)).map(categoryName);
}

function mapDiscovery(value: ApiDiscoveryPreferences, catalog: ApiCategory[]): DiscoveryPreferences {
  return { categories: categoryNames(value.categoryIds, catalog), location: value.preferredLocation ?? undefined };
}

export async function fetchDiscoveryPreferences(userId: string): Promise<DiscoveryPreferences> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return readLocal(userId, "preferences", DEFAULT_DISCOVERY_PREFERENCES);
  }
  const [value, catalog] = await Promise.all([
    api.get<ApiDiscoveryPreferences>("/api/v1/me/preferences"), fetchCategoryCatalog(),
  ]);
  return mapDiscovery(value, catalog);
}

// The API stores category UUIDs and uses PATCH for preference updates.
export async function updateDiscoveryPreferences(
  userId: string,
  preferences: DiscoveryPreferences,
): Promise<DiscoveryPreferences> {
  const clean: DiscoveryPreferences = {
    categories: Array.from(new Set(preferences.categories.filter((c) => c && c !== "All"))),
    location: preferences.location?.trim() || undefined,
  };
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return writeLocal(userId, "preferences", clean);
  }
  const catalog = await fetchCategoryCatalog();
  const value = await api.patch<ApiDiscoveryPreferences>("/api/v1/me/preferences", {
    categoryIds: categoryIds(clean.categories, catalog), preferredLocation: clean.location ?? null,
  });
  return mapDiscovery(value, catalog);
}

// ---------------------------------------------------------------------------
// Publisher profile
// ---------------------------------------------------------------------------

type ApiPublisherProfile = Omit<PublisherProfile, "categories" | "taxId"> & { categoryIds: string[] };

function mapPublisher(value: ApiPublisherProfile | null, catalog: ApiCategory[]): PublisherProfile {
  return { ...DEFAULT_PUBLISHER_PROFILE, ...value, categories: categoryNames(value?.categoryIds ?? [], catalog), socialLinks: value?.socialLinks ?? {} };
}

export async function fetchPublisherProfile(userId: string): Promise<PublisherProfile> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const stored = await readLocal<Partial<PublisherProfile>>(userId, "publisher-profile", {});
    return { ...DEFAULT_PUBLISHER_PROFILE, ...stored, socialLinks: { ...stored.socialLinks } };
  }
  const [value, catalog] = await Promise.all([
    api.get<ApiPublisherProfile | null>("/api/v1/me/publisher-profile"), fetchCategoryCatalog(),
  ]);
  return mapPublisher(value, catalog);
}

// API profile fields use category IDs; a new publisher can have no profile yet.
export async function updatePublisherProfile(
  userId: string,
  patch: Partial<PublisherProfile>,
): Promise<PublisherProfile> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const current = await fetchPublisherProfile(userId);
    return writeLocal(userId, "publisher-profile", { ...current, ...patch });
  }
  const catalog = await fetchCategoryCatalog();
  const { categories, ...fields } = patch;
  const value = await api.patch<ApiPublisherProfile>("/api/v1/me/publisher-profile", {
    ...Object.fromEntries(Object.entries(fields)
      // The API never returns the full TIN. A blank replacement keeps it intact.
      .filter(([key, value]) => key !== "taxId" || value !== undefined)
      .map(([key, value]) => [key, value ?? null])),
    ...(categories ? { categoryIds: categoryIds(categories, catalog) } : {}),
  });
  return mapPublisher(value, catalog);
}

// ---------------------------------------------------------------------------
// Saved organisers
// ---------------------------------------------------------------------------

function isUnsupportedEndpointError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 404 || err.status === 405 || err.status === 501);
}

// INTEGRATION POINT: GET /api/v1/users/me/saved-organisers -> { organisers: SavedOrganiser[] }
export async function fetchSavedOrganisers(userId: string): Promise<SavedOrganiser[]> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return readLocal<SavedOrganiser[]>(userId, "saved-organisers", []);
  }
  try {
    const resp = await api.get<{ organisers: SavedOrganiser[] }>("/api/v1/users/me/saved-organisers");
    return Array.isArray(resp?.organisers) ? resp.organisers : [];
  } catch (err) {
    if (isUnsupportedEndpointError(err)) {
      return readLocal<SavedOrganiser[]>(userId, "saved-organisers", []);
    }
    throw err;
  }
}

// INTEGRATION POINT: PUT /api/v1/users/me/saved-organisers/:id -> { organiser: SavedOrganiser }
export async function saveOrganiser(
  userId: string,
  organiser: Omit<SavedOrganiser, "savedAt">,
): Promise<SavedOrganiser> {
  const saveLocally = async () => {
    const current = await readLocal<SavedOrganiser[]>(userId, "saved-organisers", []);
    const existing = current.find((o) => o.id === organiser.id);
    if (existing) return existing;
    const saved: SavedOrganiser = { ...organiser, savedAt: new Date().toISOString() };
    await writeLocal(userId, "saved-organisers", [saved, ...current]);
    return saved;
  };
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return saveLocally();
  }
  try {
    const resp = await api.put<{ organiser: SavedOrganiser }>(
      `/api/v1/users/me/saved-organisers/${encodeURIComponent(organiser.id)}`,
      organiser,
    );
    return resp.organiser;
  } catch (err) {
    if (isUnsupportedEndpointError(err)) {
      return saveLocally();
    }
    throw err;
  }
}

// INTEGRATION POINT: DELETE /api/v1/users/me/saved-organisers/:id
export async function removeSavedOrganiser(userId: string, organiserId: string): Promise<void> {
  const removeLocally = async () => {
    const current = await readLocal<SavedOrganiser[]>(userId, "saved-organisers", []);
    await writeLocal(
      userId,
      "saved-organisers",
      current.filter((o) => o.id !== organiserId),
    );
  };
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    await removeLocally();
    return;
  }
  try {
    await api.delete(`/api/v1/users/me/saved-organisers/${encodeURIComponent(organiserId)}`);
  } catch (err) {
    if (isUnsupportedEndpointError(err)) {
      await removeLocally();
      return;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

// INTEGRATION POINT: GET /api/v1/users/me/reviews -> { reviews: Review[] }
export async function fetchMyReviews(userId: string): Promise<Review[]> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return readLocal<Review[]>(userId, "reviews", []);
  }
  const resp = await api.get<{ reviews: Review[] }>("/api/v1/users/me/reviews");
  return resp.reviews;
}

// INTEGRATION POINT: POST /api/v1/events/:eventId/reviews -> { review: Review }
// One review per user per event: the demo replaces an earlier review of the same event.
export async function submitReview(userId: string, input: ReviewInput): Promise<Review> {
  const problem = validateReview(input);
  if (problem) throw new Error(problem);
  const body = { ...input, comment: input.comment?.trim() || undefined };
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const current = await readLocal<Review[]>(userId, "reviews", []);
    const review: Review = {
      id: current.find((r) => r.eventId === input.eventId)?.id ?? "rev_" + Date.now().toString(36),
      ...body,
      createdAt: new Date().toISOString(),
    };
    await writeLocal(userId, "reviews", [review, ...current.filter((r) => r.eventId !== input.eventId)]);
    return review;
  }
  const resp = await api.post<{ review: Review }>(
    `/api/v1/events/${encodeURIComponent(input.eventId)}/reviews`,
    body,
  );
  return resp.review;
}

// INTEGRATION POINT: DELETE /api/v1/reviews/:id
export async function deleteReview(userId: string, reviewId: string): Promise<void> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const current = await readLocal<Review[]>(userId, "reviews", []);
    await writeLocal(
      userId,
      "reviews",
      current.filter((r) => r.id !== reviewId),
    );
    return;
  }
  await api.delete(`/api/v1/reviews/${encodeURIComponent(reviewId)}`);
}

// ---------------------------------------------------------------------------
// Phone verification (for an account that is already signed in)
// ---------------------------------------------------------------------------

// POST /api/v1/phone-verifications { phone, purpose } -> PhoneVerificationRequest
// Sends an SMS code. Unlike /auth/otp this never creates or replaces a session.
export async function requestPhoneVerification(
  phone: string,
  purpose: PhoneVerificationPurpose = "SETTINGS",
): Promise<PhoneVerificationRequest> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return {
      id: "demo",
      phone,
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAfterSeconds: PHONE_CODE_RESEND_SECONDS,
    };
  }
  return api.post<PhoneVerificationRequest>("/api/v1/phone-verifications", { phone, purpose });
}

// POST /api/v1/phone-verifications/:id/confirm { code } -> { verified, phone }
// The server marks the number verified; the client only mirrors the result.
export async function confirmPhoneVerification(
  id: string,
  phone: string,
  code: string,
): Promise<{ phone: string; isPhoneVerified: true }> {
  const problem = validatePhoneCode(code);
  if (problem) throw new Error(problem);
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    return { phone, isPhoneVerified: true };
  }
  await api.post<{ verified: true; phone: string }>(`/api/v1/phone-verifications/${id}/confirm`, { code });
  return { phone, isPhoneVerified: true };
}

// ---------------------------------------------------------------------------
// Business verification
// ---------------------------------------------------------------------------

// INTEGRATION POINT: GET /api/v1/organisations/:id/verification -> BusinessVerification
export async function fetchBusinessVerification(
  userId: string,
  organisationId: string,
  phoneVerified: boolean,
): Promise<BusinessVerification> {
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const stored = await readLocal<BusinessVerification | null>(userId, `verification:${organisationId}`, null);
    const storedCompleted = new Map((stored?.requirements ?? []).map((r) => [r.id, r.completed]));
    const requirements = baseRequirements(phoneVerified).map((r) => ({
      ...r,
      completed: r.id === "phone" ? phoneVerified : (storedCompleted.get(r.id) ?? r.completed),
    }));
    return { status: "unverified", ...stored, requirements };
  }
  const value = await api.get<ApiBusinessVerification | null>(`/api/v1/organisations/${encodeURIComponent(organisationId)}/business-verification`);
  return mapBusinessVerification(value, phoneVerified);
}

// INTEGRATION POINT: POST /api/v1/organisations/:id/verification -> BusinessVerification
// Document uploads will go through the presigned upload endpoint once it exists.
export async function submitBusinessVerification(
  userId: string,
  organisationId: string,
  phoneVerified: boolean,
  input: BusinessVerificationInput,
): Promise<BusinessVerification> {
  const problem = validateBusinessVerification(input);
  if (problem) throw new Error(problem);
  if (!phoneVerified) throw new Error("Verify your phone number before submitting business verification.");
  if (!USE_PROFILE_API) {
    await wait(DEMO_LATENCY_MS);
    const verification: BusinessVerification = {
      status: "pending",
      submittedAt: new Date().toISOString(),
      requirements: baseRequirements(true).map((r) => ({ ...r, completed: true })),
    };
    return writeLocal(userId, `verification:${organisationId}`, verification);
  }
  const form = new FormData();
  form.append("purpose", "VERIFICATION_DOC");
  await appendLocalFile(form, "file", input.registrationDocumentUri, "registration.jpg", "image/jpeg");
  const upload = await api.postForm<{ key: string }>("/api/v1/uploads", form);
  const { registrationDocumentUri: _localDocument, paymentWebsite, ...body } = input;
  const trimmedWebsite = paymentWebsite.trim();
  const value = await api.post<ApiBusinessVerification>(
    `/api/v1/organisations/${encodeURIComponent(organisationId)}/business-verification`,
    {
      ...body,
      ...(trimmedWebsite ? { paymentWebsite: trimmedWebsite } : {}),
      taxId: body.taxId.replace(/\s/g, ""),
      documentKey: upload.key,
    },
  );
  return mapBusinessVerification(value, true);
}

interface ApiBusinessVerification {
  status: "PENDING" | "VERIFIED" | "REJECTED";
  rejectionReason: string | null;
  submittedAt: string;
}

function mapBusinessVerification(value: ApiBusinessVerification | null, phoneVerified: boolean): BusinessVerification {
  return {
    status: value?.status.toLowerCase() as BusinessVerificationStatus ?? "unverified",
    requirements: baseRequirements(phoneVerified).map((requirement) => ({ ...requirement, completed: requirement.id === "phone" ? phoneVerified : !!value })),
    submittedAt: value?.submittedAt,
    rejectionReason: value?.rejectionReason ?? undefined,
  };
}

/**
 * Demo only: stands in for the Eventis review team so the approved and
 * declined states can be reviewed without a backend.
 */
export async function demoReviewBusinessVerification(
  userId: string,
  organisationId: string,
  outcome: "verified" | "rejected",
): Promise<BusinessVerification> {
  if (USE_PROFILE_API) throw new Error("Verification is reviewed by the Eventis team.");
  await wait(DEMO_LATENCY_MS);
  const current = await fetchBusinessVerification(userId, organisationId, true);
  const reviewed: BusinessVerification = {
    ...current,
    status: outcome,
    rejectionReason:
      outcome === "rejected"
        ? "The registration certificate was unreadable. Upload a clearer photo and submit again."
        : undefined,
  };
  return writeLocal(userId, `verification:${organisationId}`, reviewed);
}

/** Removes every locally stored profile slice for a user, e.g. after account deletion. */
export async function clearLocalProfileData(userId: string): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const prefix = `${STORAGE_PREFIX}:${userId}:`;
  await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(prefix)));
}
