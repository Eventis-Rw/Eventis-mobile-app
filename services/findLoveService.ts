import { validateLovePhotos } from "@/utils/findLovePhotos";
import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  DEMO_LAST_ACTIVE_MINUTES,
  MOCK_LOVE_PROFILES,
  type LoveConnectionStatus,
  type LoveGender,
  type LoveInterestedIn,
  type LoveProfile,
  type MyLoveProfile,
  type MyLoveProfileInput,
} from "@/constants/loveProfiles";
import {
  apiCancelConnection,
  apiConnections,
  apiDiscover,
  apiFetchAgeVerification,
  apiFetchMyProfile,
  apiRemoveConnection,
  apiRequestConnection,
  apiRequestPasscodeReset,
  apiRespondToConnection,
  apiSaveMyProfile,
  apiSubmitAgeVerification,
  apiVerifyPasscodeReset,
} from "@/services/findLoveApi";
import { api, ApiError } from "@/utils/apiClient";
import {
  ageInRange,
  isAnyAgeRange,
  normalizeLoveAgeRange,
  validateLoveAgeRange,
  type LoveAgeRange,
} from "@/utils/findLoveAgeRange";
import {
  afterFailedRead,
  AGE_VERIFICATION_NOT_STARTED,
  canSubmitAgeVerification,
  missingSides,
  normalizeAgeVerification,
  type AgeVerification,
  type IdDocumentType,
  type IdSide,
} from "@/utils/findLoveAgeVerification";
import {
  activeAccountType,
  canConnect,
  membershipPlan,
  normalizeMembership,
  type LoveAccountType,
  type LoveMembership,
  type MembershipInterval,
} from "@/utils/findLoveMembership";
import {
  FREE_LOVE_PHOTO_LIMIT,
  isAdult,
  MIN_LOVE_AGE,
  normalizeLoveRelationshipGoal,
  normalizeLoveUsername,
  validateLoveBio,
  validateLoveCountry,
  validateLoveGender,
  validateLoveInterestedIn,
  validateLoveInterests,
  validateLoveLookingFor,
  validateLoveNeighborhood,
  validateLoveRelationshipGoal,
  validateLoveUsername,
} from "@/utils/findLoveProfile";

/**
 * FindLove data: member profiles and connection requests.
 *
 * BACKEND STATUS: wired to Eventis-api /api/v1/findlove/* (services/findLoveApi.ts)
 * for age verification, profile, discover and connections. Membership is bought
 * through the manual-payment flow (services/manualPaymentsService.ts, driven from
 * app/love/membership.tsx) rather than through buyMembership() below once
 * EXPO_PUBLIC_USE_FINDLOVE_API=true. Without that flag this service runs a local
 * demo; with it, API errors are surfaced, never replaced by demo data.
 *
 * Screens and contexts never call `api` for FindLove directly, so the endpoint
 * paths and response mapping here are the single integration point.
 */

/** Master switch. Off: no FindLove tab, screens, providers or network calls. */
export const FIND_LOVE_ENABLED = process.env.EXPO_PUBLIC_FINDLOVE_ENABLED === "true";
export const USE_FINDLOVE_API = process.env.EXPO_PUBLIC_USE_FINDLOVE_API === "true";

export { MIN_LOVE_AGE };

const PROFILES_TIMEOUT_MS = 5000;
/** v1 stored only the ids of sent requests; read once so they survive the move to v2. */
const LEGACY_DEMO_REQUESTS_KEY = "@eventis_love_demo_requests_v1";
const DEMO_CONNECTIONS_KEY = "@eventis_love_demo_connections_v2";
/** Demo members who accept a request on their own, so "Sent" can be seen turning into a chat. */
const DEMO_AUTO_ACCEPT_IDS = new Set(["love-ineza"]);
const DEMO_AUTO_ACCEPT_AFTER_MS = 20_000;
const DEMO_MY_PROFILE_KEY = "@eventis_love_demo_my_profile_v1";
const DEMO_AGE_VERIFICATION_KEY = "@eventis_love_demo_age_verification_v1";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(request: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("FindLove is taking too long to respond.")), timeoutMs);
    request.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function normalizeGender(value: unknown): LoveGender | null {
  const gender = String(value ?? "").toLowerCase();
  if (["man", "men", "male", "m", "he"].includes(gender)) return "Man";
  if (["woman", "women", "female", "f", "she"].includes(gender)) return "Woman";
  if (["prefer not to say", "prefer_not_to_say", "prefer-not-to-say", "undisclosed", "other"].includes(gender)) return "Prefer not to say";
  return null;
}

function normalizeConnectionStatus(value: unknown): LoveConnectionStatus {
  if (value === "requested" || value === "sent") return "pending";
  if (value === "incoming") return "received";
  return value === "pending" || value === "received" || value === "connected" ? value : "none";
}

/**
 * Another member's account type. A membership object wins (checked for status
 * and expiry); otherwise the server's accountType. Unknown means Public.
 */
function readAccountType(source: Record<string, unknown>): LoveAccountType {
  if (source.membership && typeof source.membership === "object") {
    return activeAccountType(normalizeMembership(source.membership));
  }
  const candidates = [
    source.accountType,
    source.account_type,
    source.visibility,
    source.privacy,
    source.membershipTier,
    source.membership_tier,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().toLowerCase() === "private") {
      return "private";
    }
  }
  if (source.isPrivate === true || source.is_private === true) return "private";
  return "public";
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Two-letter country code, uppercased; anything else is treated as unknown. */
function optionalCountry(value: unknown): string | undefined {
  const code = optionalString(value)?.toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) ? code : undefined;
}

/**
 * Maps one API row to a profile. FindLove is 18+ only and gender is required,
 * so a row with an age under 18 (or not a whole number) or without a known
 * gender is dropped rather than given a default.
 */
export function normalizeLoveProfile(value: unknown): LoveProfile | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const id = String(source.id ?? source.profileId ?? "");
  if (!id) return null;

  // Age is optional: the server should stop sending it, since age search runs
  // there. When it is sent, anything below 18 or not a whole number drops the row.
  let age: number | undefined;
  if (source.age !== undefined) {
    age = typeof source.age === "number" ? source.age : Number(source.age ?? Number.NaN);
    if (!Number.isInteger(age) || age < MIN_LOVE_AGE) return null;
  }

  const gender = normalizeGender(source.gender);
  if (!gender) return null;

  const name = String(source.name ?? source.displayName ?? source.username ?? "Eventis member");
  return {
    id,
    userId: String(source.userId ?? source.user_id ?? id),
    username: String(source.username ?? source.handle ?? name),
    name,
    gender,
    age,
    city: String(source.city ?? "Kigali"),
    country: optionalCountry(source.country ?? source.countryCode),
    occupation: String(source.occupation ?? source.jobTitle ?? "Eventis member"),
    bio: String(source.bio ?? source.about ?? ""),
    interests: Array.isArray(source.interests) ? source.interests.map(String) : [],
    relationshipGoal: normalizeLoveRelationshipGoal(source.relationshipGoal ?? source.relationship_goal),
    lookingFor: optionalString(source.lookingFor ?? source.looking_for),
    imageUrl: String(source.imageUrl ?? source.profileImage ?? source.avatarUrl ?? ""),
    backgroundImageUrl: String(source.backgroundImageUrl ?? source.coverImageUrl ?? ""),
    postImageUrls: readPostImages(source.postImageUrls ?? source.posts),
    accountType: readAccountType(source),
    isOnline: Boolean(source.isOnline ?? source.online ?? false),
    lastActiveAt: optionalString(source.lastActiveAt),
    neighborhood: optionalString(source.neighborhood ?? source.neighbourhood),
    active: Boolean(source.active ?? source.isActive ?? true),
    eligible: Boolean(source.eligible ?? source.isEligible ?? true),
    verified: Boolean(source.verified ?? source.isVerified ?? false),
    connectionStatus: normalizeConnectionStatus(source.connectionStatus),
    requestMessage: optionalString(source.requestMessage ?? source.request_message),
  };
}

/** Accepts plain URLs or post objects ({ imageUrl } / { url }). */
function readPostImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((post) => (typeof post === "string" ? post : post && typeof post === "object" ? (post as Record<string, unknown>).imageUrl ?? (post as Record<string, unknown>).url : ""))
    .filter((url): url is string => typeof url === "string" && url.length > 0);
}

export function readLoveProfilesResponse(value: unknown): LoveProfile[] {
  const source = value as { profiles?: unknown[] } | unknown[];
  const rows = Array.isArray(source) ? source : Array.isArray(source?.profiles) ? source.profiles : [];
  return rows.map(normalizeLoveProfile).filter((profile): profile is LoveProfile => profile !== null);
}

type DemoConnections = Record<string, { status: LoveConnectionStatus; at: number }>;

async function readDemoConnections(): Promise<DemoConnections> {
  try {
    const stored = await AsyncStorage.getItem(DEMO_CONNECTIONS_KEY);
    if (stored) {
      const parsed: unknown = JSON.parse(stored);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as DemoConnections) : {};
    }
    const legacy = await AsyncStorage.getItem(LEGACY_DEMO_REQUESTS_KEY);
    const ids: unknown = legacy ? JSON.parse(legacy) : [];
    return Array.isArray(ids) ? Object.fromEntries(ids.map((id) => [String(id), { status: "pending" as const, at: 0 }])) : {};
  } catch {
    return {};
  }
}

async function setDemoConnection(profileId: string, status: LoveConnectionStatus): Promise<void> {
  const all = await readDemoConnections();
  await AsyncStorage.setItem(DEMO_CONNECTIONS_KEY, JSON.stringify({ ...all, [profileId]: { status, at: Date.now() } }));
}

/** The demo member's status with the viewer: their seeded one unless the viewer changed it. */
function demoStatusOf(profile: LoveProfile, saved: DemoConnections, now: number): LoveConnectionStatus {
  const entry = saved[profile.id];
  if (!entry) return profile.connectionStatus ?? "none";
  if (entry.status === "pending" && DEMO_AUTO_ACCEPT_IDS.has(profile.id) && entry.at && now - entry.at >= DEMO_AUTO_ACCEPT_AFTER_MS) {
    return "connected";
  }
  return entry.status;
}

// API: GET /api/v1/findlove/discover + GET /api/v1/findlove/connections (see services/findLoveApi.ts).
// The server must only return members from the requested country (the caller's
// own); LoveProfilesContext filters again so a missed filter can't leak others.
// connectionStatus on each row is the caller's status with that member.
// lastActiveAt drives presence (utils/findLoveDiscovery.ts). accountType is the
// member's ACTUAL type (active membership), so badges never show an unpaid Private.
export async function fetchLoveProfiles(country?: string, includeConnections = true): Promise<LoveProfile[]> {
  if (!USE_FINDLOVE_API) {
    await wait(400);
    const saved = await readDemoConnections();
    const now = Date.now();
    const rows = country ? MOCK_LOVE_PROFILES.filter((profile) => profile.country === country) : MOCK_LOVE_PROFILES;
    return rows.map(({ age: _age, ...profile }) => {
      const minutes = DEMO_LAST_ACTIVE_MINUTES[profile.id];
      // Like the real API, the list carries no ages.
      return {
        ...profile,
        lastActiveAt: minutes === undefined ? profile.lastActiveAt : new Date(now - minutes * 60000).toISOString(),
        connectionStatus: demoStatusOf(profile, saved, now),
      };
    });
  }
  // Discover lists people to meet; connections carry each one's status with the
  // viewer (and people already connected, who may not be in discover any more).
  const [discovered, connections] = await withTimeout(Promise.all([apiDiscover(country), includeConnections ? apiConnections() : Promise.resolve([])]), PROFILES_TIMEOUT_MS);
  const byId = new Map<string, LoveProfile>();
  for (const profile of readLoveProfilesResponse(discovered)) byId.set(profile.id, profile);
  for (const profile of readLoveProfilesResponse(connections)) {
    const seen = byId.get(profile.id);
    byId.set(profile.id, seen ? { ...seen, connectionStatus: profile.connectionStatus, requestMessage: profile.requestMessage } : profile);
  }
  return [...byId.values()].filter(profile => !country || profile.country === country);
}

// API: GET /api/v1/findlove/discover?country=RW&minAge=25&maxAge=32
// Same endpoint and reply as fetchLoveProfiles, plus age filters. The server
// matches them against each member's date of birth from the ID check and must
// NOT include ages in the reply. No ageMax means "and older". It should refuse
// (400) a range narrower than LOVE_AGE_RANGE_MIN_SPAN years, so exact ages can't
// be worked out by searching one year at a time.
/**
 * Ids of the members whose age is in `range`, or null for any age (no request
 * made). Home shows only these; the full list stays as it is for chats and requests.
 */
export async function fetchLoveProfileIdsInAgeRange(country: string | undefined, range: LoveAgeRange | undefined): Promise<Set<string> | null> {
  if (isAnyAgeRange(range)) return null;
  const rangeError = validateLoveAgeRange(range);
  if (rangeError) throw new Error(rangeError);
  if (!USE_FINDLOVE_API) {
    await wait(250);
    return new Set(
      MOCK_LOVE_PROFILES.filter((profile) => (!country || profile.country === country) && profile.age !== undefined && ageInRange(profile.age, range)).map(
        (profile) => profile.id,
      ),
    );
  }
  const rows = await withTimeout(apiDiscover(country, range), PROFILES_TIMEOUT_MS);
  return new Set(readLoveProfilesResponse(rows).map((profile) => profile.id));
}

/** The interaction needs a paid membership or a permitted membership tier. */
export class MembershipRequiredError extends Error {
  constructor(message = "An active membership is required to connect.") {
    super(message);
    this.name = "MembershipRequiredError";
  }
}

// API: POST /api/v1/findlove/connections { profileId, message? } (accepts instead when they asked first).
// Returns the status the server recorded. Throws if the request was not saved.
// `message` is the one note allowed with a request (utils/findLoveConnections.ts);
// the server must reject a second message before the request is accepted.
// The server MUST check membership (canConnect in utils/findLoveMembership.ts)
// and answer 403 when the caller needs Private; that becomes MembershipRequiredError.
// It must also refuse callers with no active (paid) Public or Private plan
// (hasActiveMembership); verified members may browse freely.
export async function requestLoveConnection(profileId: string, userId?: string, message?: string): Promise<LoveConnectionStatus> {
  if (!USE_FINDLOVE_API) {
    await wait(300);
    const target = MOCK_LOVE_PROFILES.find((profile) => profile.id === profileId);
    const saved = await readDemoConnections();
    const current = target ? demoStatusOf(target, saved, Date.now()) : saved[profileId]?.status ?? "none";
    // They already asked: connecting back is accepting, which any member may do.
    if (current === "received" || current === "connected") {
      await setDemoConnection(profileId, "connected");
      return "connected";
    }
    // Play the server's part: check membership before saving the request.
    const me = userId ? normalizeMyLoveProfile((await readDemoMyProfiles())[userId]) : null;
    if (target && !canConnect(activeAccountType(me?.membership), target.accountType).allowed) {
      throw new MembershipRequiredError();
    }
    if (current !== "pending") await setDemoConnection(profileId, "pending");
    return "pending";
  }
  try {
    const status = await apiRequestConnection(profileId, message);
    return status === "none" ? "pending" : status;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) throw new MembershipRequiredError(err.message || undefined);
    throw err;
  }
}

// API: PATCH /api/v1/findlove/connections/:id { status: ACCEPTED | DECLINED }
//                    POST /api/v1/love-profiles/:id/connections/decline -> { connectionStatus: "none" }
// Answers a request the member received. The server must only accept these for
// a request that is really waiting for this member.
export async function respondToLoveConnection(profileId: string, accept: boolean): Promise<LoveConnectionStatus> {
  if (!USE_FINDLOVE_API) {
    await wait(300);
    const status = accept ? "connected" : "none";
    await setDemoConnection(profileId, status);
    return status;
  }
  return apiRespondToConnection(profileId, accept);
}

// API: not available yet; the backend can't withdraw a pending request.
// Withdraws a request the member sent. Throws if it could not be withdrawn
// (for example because it was accepted in the meantime); callers reload then.
export async function cancelLoveConnection(profileId: string): Promise<void> {
  if (!USE_FINDLOVE_API) {
    await wait(300);
    await setDemoConnection(profileId, "none");
    return;
  }
  await apiCancelConnection(profileId);
}

/** Disconnect / unconnect from an already connected FindLove member. */
export async function removeLoveConnection(profileId: string): Promise<void> {
  if (!USE_FINDLOVE_API) {
    await wait(300);
    await setDemoConnection(profileId, "none");
    return;
  }
  await apiRemoveConnection(profileId);
}

// ---- The member's own profile ------------------------------------------------

/** Thrown when the input breaks a FindLove rule; `field` names the form field. */
export class LoveProfileInputError extends Error {
  constructor(
    public readonly field:
      | "username"
      | "gender"
      | "interestedIn"
      | "dateOfBirth"
      | "photoUrls"
      | "phone"
      | "country"
      | "confirmedAdult"
      | "bio"
      | "interests"
      | "relationshipGoal"
      | "lookingFor"
      | "neighborhood"
      | "ageRange",
    message: string,
  ) {
    super(message);
    this.name = "LoveProfileInputError";
  }
}

/** Same checks the server is expected to run; the form calls them first. */
export function checkMyLoveProfileInput(input: MyLoveProfileInput, isNew: boolean, today: Date = new Date()): void {
  const usernameError = validateLoveUsername(input.username);
  if (usernameError) throw new LoveProfileInputError("username", usernameError);
  const genderError = validateLoveGender(input.gender);
  if (genderError) throw new LoveProfileInputError("gender", genderError);
  const interestedInError = validateLoveInterestedIn(input.interestedIn);
  if (interestedInError) throw new LoveProfileInputError("interestedIn", interestedInError);
  if (!isAdult(input.dateOfBirth, today)) {
    throw new LoveProfileInputError("dateOfBirth", `FindLove is only for people aged ${MIN_LOVE_AGE} and over.`);
  }
  if (isNew && !input.confirmedAdult) {
    throw new LoveProfileInputError("confirmedAdult", `Confirm that you are ${MIN_LOVE_AGE} or older.`);
  }
  const countryError = validateLoveCountry(input.country);
  if (countryError) throw new LoveProfileInputError("country", countryError);
  const photoError = validateLovePhotos(input.photoUrls);
  if (photoError) throw new LoveProfileInputError("photoUrls", photoError);
  const bioError = validateLoveBio(input.bio);
  if (bioError) throw new LoveProfileInputError("bio", bioError);
  const interestsError = validateLoveInterests(input.interests ?? []);
  if (interestsError) throw new LoveProfileInputError("interests", interestsError);
  const goalError = validateLoveRelationshipGoal(input.relationshipGoal);
  if (goalError) throw new LoveProfileInputError("relationshipGoal", goalError);
  const lookingForError = validateLoveLookingFor(input.lookingFor);
  if (lookingForError) throw new LoveProfileInputError("lookingFor", lookingForError);
  const neighborhoodError = validateLoveNeighborhood(input.neighborhood, input.country);
  if (neighborhoodError) throw new LoveProfileInputError("neighborhood", neighborhoodError);
  const ageRangeError = validateLoveAgeRange(input.ageRange);
  if (ageRangeError) throw new LoveProfileInputError("ageRange", ageRangeError);
}

/** Trims the optional extras and drops empty ones so storage and the API see one shape. */
function cleanExtras(input: Pick<MyLoveProfileInput, "bio" | "interests" | "relationshipGoal" | "lookingFor" | "neighborhood" | "ageRange">) {
  return {
    bio: input.bio?.trim() || undefined,
    interests: [...new Set(input.interests ?? [])],
    relationshipGoal: input.relationshipGoal || undefined,
    lookingFor: input.lookingFor?.trim() || undefined,
    neighborhood: input.neighborhood || undefined,
    // 18–70+ is the same as no preference.
    ageRange: isAnyAgeRange(input.ageRange) ? undefined : { min: input.ageRange!.min, max: input.ageRange!.max },
  };
}

/** "woman"/"female", "man"/"male", or "all"/"everyone"; anything else is unknown. */
function normalizeInterestedIn(value: unknown): LoveInterestedIn | undefined {
  const gender = normalizeGender(value);
  if (gender === "Man" || gender === "Woman") return gender;
  return ["all", "everyone", "both", "any"].includes(String(value ?? "").toLowerCase()) ? "All" : undefined;
}

/** Maps the API's own-profile response; returns null when it is unusable. */
export function normalizeMyLoveProfile(value: unknown): MyLoveProfile | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const username = normalizeLoveUsername(String(source.username ?? ""));
  const gender = normalizeGender(source.gender);
  const dateOfBirth = String(source.dateOfBirth ?? source.date_of_birth ?? "");
  if (!username || !gender || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return null;
  const photos = Array.isArray(source.photoUrls) ? source.photoUrls : Array.isArray(source.photos) ? source.photos : [];
  const now = new Date().toISOString();
  return {
    username,
    gender,
    interestedIn: normalizeInterestedIn(source.interestedIn ?? source.interested_in),
    dateOfBirth,
    membership: normalizeMembership(source.membership),
    photoUrls: photos.map((photo) => typeof photo === "string" ? photo : "").slice(0, FREE_LOVE_PHOTO_LIMIT),
    country: optionalCountry(source.country ?? source.countryCode),
    bio: optionalString(source.bio),
    interests: Array.isArray(source.interests) ? source.interests.map(String).filter(Boolean) : [],
    relationshipGoal: normalizeLoveRelationshipGoal(source.relationshipGoal ?? source.relationship_goal),
    lookingFor: optionalString(source.lookingFor ?? source.looking_for),
    neighborhood: optionalString(source.neighborhood ?? source.neighbourhood),
    ageRange: normalizeLoveAgeRange(source),
    createdAt: optionalString(source.createdAt) ?? now,
    updatedAt: optionalString(source.updatedAt) ?? now,
  };
}

async function readDemoMyProfiles(): Promise<Record<string, MyLoveProfile>> {
  try {
    const stored = await AsyncStorage.getItem(DEMO_MY_PROFILE_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const all = parsed as Record<string, MyLoveProfile>;
    // Demo profiles saved while Public was free ({ public, active } with no end
    // date) were never paid for, so they must choose a plan like everyone else.
    for (const profile of Object.values(all)) {
      const m = profile?.membership;
      if (m && m.type !== "private" && m.status === "active" && !m.expiresAt) profile.membership = { type: "public", status: "pending_payment" };
    }
    return all;
  } catch {
    return {};
  }
}

// API: GET /api/v1/findlove/profile -> profile, or null when none exists yet.
export async function fetchMyLoveProfile(userId: string): Promise<MyLoveProfile | null> {
  if (!USE_FINDLOVE_API) {
    await wait(200);
    return normalizeMyLoveProfile((await readDemoMyProfiles())[userId]);
  }
  // The API answers null (not 404) when no profile exists yet.
  return normalizeMyLoveProfile(await withTimeout(apiFetchMyProfile(userId), PROFILES_TIMEOUT_MS));
}

// API: POST /api/v1/findlove/profile (create); PATCH /api/v1/findlove/profile + PUT /profile/photos (update).
// The server must check username format and uniqueness (409 when taken), refuse
// members whose ID isn't verified, and store the date of birth read from the ID
// rather than the one sent here.
// Photos are local URIs until the presigned upload endpoint exists (Q-B1).
export async function saveMyLoveProfile(
  userId: string,
  input: MyLoveProfileInput,
  isNew: boolean,
): Promise<MyLoveProfile> {
  checkMyLoveProfileInput(input, isNew);
  const username = normalizeLoveUsername(input.username);

  if (!USE_FINDLOVE_API) {
    await wait(400);
    const taken = MOCK_LOVE_PROFILES.some((profile) => profile.username.toLowerCase() === username);
    if (taken) throw new LoveProfileInputError("username", "That username is taken. Try another one.");
    const all = await readDemoMyProfiles();
    const now = new Date().toISOString();
    // The profile form never changes membership. A new profile starts as
    // "pending_payment" for the chosen type until a plan is paid for.
    const existing = all[userId] ? normalizeMembership(all[userId].membership) : null;
    const membership: LoveMembership = existing ?? { type: input.accountType ?? "public", status: "pending_payment" };
    const saved: MyLoveProfile = {
      username,
      gender: input.gender,
      interestedIn: input.interestedIn,
      dateOfBirth: input.dateOfBirth,
      membership,
      photoUrls: input.photoUrls,
      country: input.country,
      ...cleanExtras(input),
      createdAt: all[userId]?.createdAt ?? now,
      updatedAt: now,
    };
    await AsyncStorage.setItem(DEMO_MY_PROFILE_KEY, JSON.stringify({ ...all, [userId]: saved }));
    return saved;
  }

  try {
    const saved = normalizeMyLoveProfile(await apiSaveMyProfile(userId, { ...input, username }, isNew));
    if (!saved) throw new Error("FindLove saved your profile but sent back an unexpected reply. Pull to refresh.");
    return saved;
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      throw new LoveProfileInputError("username", "That username is taken. Try another one.");
    }
    throw err;
  }
}
// ---- Membership checkout (Public and Private plans) ---------------------------

export type LovePaymentMethod = "mtn_momo" | "airtel_money";

/** Only used by the local demo so failure and cancel screens can be reviewed. */
export type LoveDemoOutcome = "succeeded" | "failed" | "cancelled";

export type LoveCheckoutResult =
  | { status: "succeeded" }
  /** Not confirmed yet; the membership turns on once the server confirms the payment. */
  | { status: "pending" }
  | { status: "failed"; message: string }
  | { status: "cancelled" };

const PAYMENT_POLL_MS = 3000;
const PAYMENT_POLL_LIMIT_MS = 2 * 60 * 1000;

function readPayment(value: unknown): { paymentId: string; status: string; message?: string } {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    paymentId: String(source.paymentId ?? source.id ?? ""),
    status: String(source.status ?? "pending"),
    message: optionalString(source.message),
  };
}

// Superseded by the manual-payment flow (services/manualPaymentsService.ts,
// driven from app/love/membership.tsx) once EXPO_PUBLIC_USE_FINDLOVE_API=true:
// the member picks a payment method, uploads a receipt and an admin approves
// it out of band, so there is no single "pay now" call to make any more. This
// function keeps the OLD mocked, instant-result checkout for the local demo
// (flag off) only; membership.tsx never calls it when the flag is on.
export async function buyMembership(
  userId: string,
  input: { type: LoveAccountType; interval: MembershipInterval; paymentMethod: LovePaymentMethod; payerPhone: string },
  demoOutcome: LoveDemoOutcome = "succeeded",
): Promise<LoveCheckoutResult> {
  const { type, interval, ...payer } = input;
  const plan = membershipPlan(type, interval);
  if (USE_FINDLOVE_API) {
    void payer;
    throw new Error("Use the manual payment flow (app/love/membership.tsx) to buy a FindLove membership.");
  }
  {
    // Local demo (EXPO_PUBLIC_USE_FINDLOVE_API off).
    await wait(2200);
    if (demoOutcome === "failed") {
      return { status: "failed", message: "The payment was declined. Check your balance and try again." };
    }
    if (demoOutcome === "cancelled") return { status: "cancelled" };
    const all = await readDemoMyProfiles();
    if (!all[userId]) return { status: "failed", message: "Create your FindLove profile first." };
    const expiresAt = new Date(Date.now() + plan.periodDays * 24 * 60 * 60 * 1000).toISOString();
    const updated: MyLoveProfile = { ...all[userId], membership: { type: plan.type, status: "active", expiresAt } };
    await AsyncStorage.setItem(DEMO_MY_PROFILE_KEY, JSON.stringify({ ...all, [userId]: updated }));
    return { status: "succeeded" };
  }
}

/**
 * NOT USED YET: the real mobile-money checkout, kept for when payments are
 * integrated. Endpoint paths are the app's guess; the backend's may differ.
 */
export async function realMembershipCheckout(planId: string, payer: { paymentMethod: LovePaymentMethod; payerPhone: string }): Promise<LoveCheckoutResult> {
  let payment = readPayment(
    await api.post<unknown>("/api/v1/love-profiles/me/membership/checkout", { planId, ...payer }),
  );
  const { paymentId } = payment;
  const startedAt = Date.now();
  // The checkout reply may already be final; otherwise poll until it is.
  while (payment.status === "pending" && paymentId) {
    if (Date.now() - startedAt >= PAYMENT_POLL_LIMIT_MS) return { status: "pending" };
    await wait(PAYMENT_POLL_MS);
    payment = readPayment(
      await api.get<unknown>(`/api/v1/love-profiles/me/membership/payments/${encodeURIComponent(paymentId)}`),
    );
  }
  if (payment.status === "succeeded") return { status: "succeeded" };
  if (payment.status === "cancelled") return { status: "cancelled" };
  if (payment.status === "pending") return { status: "pending" };
  return { status: "failed", message: payment.message ?? "The payment did not go through. Please try again." };
}

// ---- ID age check --------------------------------------------------------------

/** Only used by the local demo so every result screen can be reviewed. */
export type LoveDemoVerificationOutcome = "verified" | "unreadable" | "manual_review" | "rejected";

export interface AgeVerificationInput {
  documentType: IdDocumentType;
  /** Local photo URIs, one per side the document needs. */
  photos: Partial<Record<IdSide, string>>;
  /** The member ticked "I'm 18 or older and this is my own ID". */
  confirmedAdult: boolean;
  /**
   * YYYY-MM-DD as printed on the ID. Typed by the member until the server reads
   * IDs automatically; the server rejects anyone under 18.
   */
  dateOfBirth?: string;
}

/** Demo date of birth "read" from the ID: 25 years ago today. */
function demoDateOfBirth(now: Date): string {
  const dob = new Date(now);
  dob.setFullYear(now.getFullYear() - 25);
  return dob.toISOString().slice(0, 10);
}

async function readDemoVerifications(): Promise<Record<string, AgeVerification>> {
  try {
    const stored = await AsyncStorage.getItem(DEMO_AGE_VERIFICATION_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, AgeVerification>) : {};
  } catch {
    return {};
  }
}

async function writeDemoVerification(userId: string, verification: AgeVerification): Promise<void> {
  const all = await readDemoVerifications();
  await AsyncStorage.setItem(DEMO_AGE_VERIFICATION_KEY, JSON.stringify({ ...all, [userId]: verification }));
}

// API: GET /api/v1/findlove/age-verification -> latest row, or null when nothing was sent yet.
//   -> { status, attemptsLeft, reason?, dateOfBirth?, updatedAt? }; 404 when nothing was sent yet.
// Belongs to the Eventis account: it's checked before a FindLove profile exists.
export async function fetchAgeVerification(userId: string): Promise<AgeVerification> {
  if (!USE_FINDLOVE_API) {
    await wait(150);
    const stored = (await readDemoVerifications())[userId];
    return stored ? normalizeAgeVerification(stored) : AGE_VERIFICATION_NOT_STARTED;
  }
  return (await withTimeout(apiFetchAgeVerification(), PROFILES_TIMEOUT_MS)) ?? AGE_VERIFICATION_NOT_STARTED;
}

// API: each ID photo -> POST /api/v1/uploads (purpose AGE_ID, private), then
//   POST /api/v1/findlove/age-verification { documentType, frontKey, backKey, dateOfBirth, adultConfirmed }
// The server has no OCR yet: an admin approves it (or FINDLOVE_AGE_AUTO_APPROVE in
// dev). The date of birth is typed by the member and checked against 18+; once
// verified it is the one the profile uses. The server permits onboarding submissions
// during review and requires approval before interactions.
// Pending review returns immediately so the member can finish onboarding.
export async function submitAgeVerification(
  userId: string,
  input: AgeVerificationInput,
  demoOutcome: LoveDemoVerificationOutcome = "verified",
): Promise<AgeVerification> {
  if (missingSides(input.documentType, input.photos).length) {
    throw new Error("Add a photo of every side of your ID first.");
  }
  if (!input.confirmedAdult) throw new Error("Confirm that you are 18 or older and that this is your own ID.");

  if (!USE_FINDLOVE_API) {
    const current = await fetchAgeVerification(userId);
    if (!canSubmitAgeVerification(current)) return current;
    const now = new Date();
    const next: AgeVerification =
      demoOutcome === "verified"
        ? { status: "verified", attemptsLeft: current.attemptsLeft, dateOfBirth: demoDateOfBirth(now), updatedAt: now.toISOString() }
        : demoOutcome === "rejected"
          ? {
              status: "rejected",
              attemptsLeft: current.attemptsLeft,
              reason: "The date of birth on your ID shows you are under 18.",
              updatedAt: now.toISOString(),
            }
          : demoOutcome === "manual_review"
            ? { status: "manual_review", attemptsLeft: current.attemptsLeft, dateOfBirth: demoDateOfBirth(now), updatedAt: now.toISOString() }
            : afterFailedRead(current, "We couldn't read your ID. Make sure the whole card is in the photo, in focus and without glare.", now);
    await writeDemoVerification(userId, next);
    return next;
  }

  if (!input.dateOfBirth || !isAdult(input.dateOfBirth)) {
    throw new Error(`Enter the date of birth on your ID. FindLove is only for people aged ${MIN_LOVE_AGE} and over.`);
  }
  const verification = await apiSubmitAgeVerification({
    documentType: input.documentType,
    photos: input.photos,
    dateOfBirth: input.dateOfBirth,
  });
  return verification;
}

/** Demo only: forget this account's ID check so every step can be tried again. */
export async function resetDemoAgeVerification(userId: string): Promise<void> {
  if (USE_FINDLOVE_API) return;
  const all = await readDemoVerifications();
  delete all[userId];
  await AsyncStorage.setItem(DEMO_AGE_VERIFICATION_KEY, JSON.stringify(all));
}

// ---- Privacy passcode reset (email OTP identity check) -----------------------------

function maskResetEmail(email: string | undefined): string {
  if (!email) return "your Eventis email";
  const [name, domain] = email.split("@");
  if (!domain) return email;
  return `${name.slice(0, 2)}${"•".repeat(Math.max(2, name.length - 2))}@${domain}`;
}

export async function requestFindLovePasscodeReset(email?: string): Promise<{
  destination: string;
  resendAfterSeconds: number;
  expiresInSeconds: number;
}> {
  if (!USE_FINDLOVE_API) {
    await wait(350);
    return {
      destination: maskResetEmail(email),
      resendAfterSeconds: 60,
      expiresInSeconds: 300,
    };
  }
  return apiRequestPasscodeReset();
}

export async function verifyFindLovePasscodeReset(code: string): Promise<void> {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) {
    throw new Error("Enter the 6-digit verification code from your email.");
  }
  if (!USE_FINDLOVE_API) {
    await wait(300);
    if (clean === "000000") {
      throw new Error("That code isn't right. Check your email and try again.");
    }
    return;
  }
  await apiVerifyPasscodeReset(clean);
}
