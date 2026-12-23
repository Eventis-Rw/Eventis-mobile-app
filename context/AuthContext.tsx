import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";

import { unregisterDevicePush } from "@/services/devicePush";
import { signOutGoogleSession } from "@/services/socialAuth";
import { setActiveChatAppearanceUser } from "@/utils/chatThemes";
import { appendLocalFile } from "@/utils/formDataFile";
import { DEMO_AUTH, type LoginInput, type SignupInput } from "@/constants/auth";
import { getAppleCredential, getGoogleCredential } from "@/services/socialAuth";
import { fetchAccountWithCurrentRoles } from "@/services/accountRoleSync";
import { getMyOrganiserApplication, type OrganiserApplication } from "@/services/organiserApplicationService";
import { ONBOARDING_COMPLETE_KEY } from "@/constants/onboarding";
import {
  activeOrganiserSubscription,
  createOrganisation,
  deleteOrganisation as removeOrganisation,
  fetchMyOrganiserSubscriptions,
  fetchMyOrganisations,
  selectActiveOrganisation,
  USE_ORGANISER_API,
  startSubscription,
  updateOrganisation as saveOrganisation,
  type DemoOutcome,
  type Organisation,
  type OrganisationInput,
  type OrganiserSubscription,
  type PaymentMethod,
  type SubscriptionResult,
} from "@/services/organiserService";
import { clearLocalProfileData } from "@/services/profileService";
import { deleteAccountAnalytics } from "@/services/analyticsService";
import { requestAccountDeletion } from "@/services/securityService";
import {
  API_BASE,
  api,
  ApiError,
  clearToken,
  EMAIL_DISPATCH_TIMEOUT_MS,
  getRefreshToken,
  getSessionGeneration,
  getToken,
  refreshSession,
  setAuthTokens,
  setToken,
} from "@/utils/apiClient";

/**
 * customer   – books and attends events.
 * individual – a person who publishes their own events (no organisation).
 * business   – publishes events as an organisation.
 */
export type AccountType = "customer" | "individual" | "business";

export interface User {
  id: string;
  username: string;
  email: string;
  phone?: string;
  avatarUrl?: string;
  isPhoneVerified: boolean;
  isBusinessAccount: boolean;
  /** Not returned by the API yet; when absent it is derived by `getAccountType`. */
  accountType?: AccountType;
  /** City/area shown on the profile. Businesses fall back to their organisation's location. */
  location?: string;
  bio?: string;
  businessName?: string;
  businessType?: string;
  businessWebsite?: string;
  savedEvents: string[];
  joinedDate: string;
  isDemo?: boolean;
  /** Roles last received from the API, used to detect out-of-band changes. */
  serverRoles?: string[];
  organiserApplication?: OrganiserApplication | null;
  /** Paid organiser plan. Active but without an organisation means setup is still pending. */
  organiserSubscription?: OrganiserSubscription;
  /** Organisations owned by this account. */
  organisations?: Organisation[];
  /** The organisation currently used throughout the organiser portal. */
  activeOrganisationId?: string;
  /** Active organisation alias retained for existing screens and API compatibility. */
  organisation?: Organisation;
}

interface ApiUser {
  id: string;
  phone?: string | null;
  isPhoneVerified?: boolean;
  displayName?: string | null;
  firstName?: string | null;
  username?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  avatar?: string | null;
  avatarKey?: string | null;
  avatar_key?: string | null;
  photoUrl?: string | null;
  photo_url?: string | null;
  photo?: string | null;
  profileImageUrl?: string | null;
  profile_image_url?: string | null;
  imageUrl?: string | null;
  image_url?: string | null;
  profile?: {
    avatarUrl?: string | null;
    avatar_url?: string | null;
    photoUrl?: string | null;
    photo_url?: string | null;
  } | null;
  accountType?: string | null;
  roles?: string[];
  bio?: string | null;
  location?: string | null;
  createdAt?: string;
}

interface ApiAuthSession {
  user: ApiUser;
  tokens: { accessToken: string; refreshToken: string };
}

function resolveUserMediaUrl(raw?: string | null): string | undefined {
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

function readApiAvatarField(remote: ApiUser): { present: boolean; url?: string } {
  const fields: (string | null | undefined)[] = [
    remote.avatarUrl,
    remote.avatar_url,
    remote.avatar,
    remote.photoUrl,
    remote.photo_url,
    remote.photo,
    remote.profileImageUrl,
    remote.profile_image_url,
    remote.imageUrl,
    remote.image_url,
    remote.avatarKey,
    remote.avatar_key,
    remote.profile?.avatarUrl,
    remote.profile?.avatar_url,
    remote.profile?.photoUrl,
    remote.profile?.photo_url,
  ];
  let sawNull = false;
  for (const field of fields) {
    if (typeof field === "string") {
      const resolved = resolveUserMediaUrl(field);
      if (resolved) return { present: true, url: resolved };
      sawNull = true;
    } else if (field === null) {
      sawNull = true;
    }
  }
  return sawNull ? { present: true, url: undefined } : { present: false, url: undefined };
}

function mapApiUser(remote: ApiUser, cached?: User): User {
  const previous = cached?.id === remote.id ? cached : undefined;
  const hasPublisherRole = remote.roles?.includes("organizer_owner") ?? false;
  const isPublisher = remote.accountType === "POSTER" || hasPublisherRole;
  const createdAt = remote.createdAt ? new Date(remote.createdAt) : undefined;
  const accountType: AccountType = isPublisher
    ? previous?.accountType === "business"
      ? "business"
      : "individual"
    : "customer";
  const remoteAvatar = readApiAvatarField(remote);

  return {
    ...previous,
    id: remote.id,
    username:
      remote.displayName ??
      remote.firstName ??
      remote.username ??
      previous?.username ??
      remote.email ??
      remote.phone ??
      "Eventis Explorer",
    email: remote.email !== undefined ? remote.email ?? "" : previous?.email ?? "",
    phone: remote.phone || undefined,
    avatarUrl: remoteAvatar.present ? remoteAvatar.url : resolveUserMediaUrl(previous?.avatarUrl),
    isPhoneVerified: remote.isPhoneVerified ?? Boolean(remote.phone),
    isBusinessAccount: hasPublisherRole || previous?.isBusinessAccount === true,
    serverRoles: remote.roles ?? previous?.serverRoles,
    accountType,
    bio: remote.bio !== undefined ? remote.bio ?? undefined : previous?.bio,
    location: remote.location !== undefined ? remote.location ?? undefined : previous?.location,
    savedEvents: previous?.savedEvents ?? [],
    joinedDate:
      createdAt && !Number.isNaN(createdAt.getTime())
        ? createdAt.toLocaleDateString("en-US", { month: "long", year: "numeric" })
        : previous?.joinedDate ?? new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
  };
}

interface SavedEventsPage {
  items: { eventId: string }[];
  page: number;
  limit: number;
  total: number;
}

async function fetchSavedEventIds(): Promise<string[]> {
  const limit = 100;
  const ids: string[] = [];
  let page = 1;

  for (;;) {
    const result = await api.get<SavedEventsPage>(
      `/api/v1/me/saved-events?page=${page}&limit=${limit}`,
    );
    ids.push(...result.items.map((item) => item.eventId));
    if (result.items.length === 0 || page * result.limit >= result.total) break;
    page += 1;
  }

  return ids;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isRestoringOrganiser: boolean;
  isLoading: boolean;
  hasCompletedOnboarding: boolean;
  pendingOTPContext: { purpose: "register" | "payment" | "chat"; eventId?: string } | null;
  login: (input: LoginInput) => Promise<void>;
  register: (data: SignupInput) => Promise<void>;
  resendSignupOTP: () => Promise<void>;
  sendEmailCode: (input: { email: string; purpose: "login" | "register"; username?: string }) => Promise<{ challengeId: string; retryAfterSeconds: number }>;
  verifyEmailCode: (input: { email: string; challengeId: string; code: string }) => Promise<void>;
  signInWithSocial: (provider: "google" | "apple") => Promise<void>;
  completeOnboarding: () => Promise<void>;
  exploreDemo: () => Promise<void>;
  logout: () => Promise<void>;
  /**
   * Deletes the account after the identity check (`deletionToken`) and the
   * typed confirmation. Throws if the server refuses; nothing is cleared then.
   */
  deleteAccount: (
    challengeId: string,
    code: string,
    confirmation: string,
  ) => Promise<{ scheduledPurgeAt?: string }>;
  signInWithPhoneSession: (phone: string, fullName?: string) => Promise<void>;
  verifyOTP: (code: string, phone?: string, fullName?: string) => Promise<boolean>;
  requestOTP: (purpose: "register" | "payment" | "chat", eventId?: string) => void;
  clearOTPContext: () => void;
  toggleSaveEvent: (eventId: string) => Promise<boolean>;
  updateProfile: (data: Partial<User>) => Promise<void>;
  /** Mirrors a phone number the server just verified; keeps the current session. */
  markPhoneVerified: (phone: string) => Promise<void>;
  subscribeAsOrganiser: (
    input: { planId: string; paymentMethod: PaymentMethod; payerPhone: string; duration?: number },
    demoOutcome?: DemoOutcome,
  ) => Promise<SubscriptionResult>;
  /** Spends one post from a pay-per-post pack; does nothing for unlimited plans. */
  consumePost: () => Promise<void>;
  /**
   * Re-reads the organiser subscription from the server. Approving a manual
   * payment (services/manualPaymentsService.ts) activates the plan out of
   * band, so this is how the app picks that up (see app/organiser/payments.tsx).
   * A no-op for demo and offline phone sessions, which have no server account.
   */
  refreshOrganiserSubscription: () => Promise<void>;
  setupOrganisation: (input: OrganisationInput, demoShouldFail?: boolean) => Promise<void>;
  updateOrganisation: (input: OrganisationInput, demoShouldFail?: boolean) => Promise<void>;
  switchOrganisation: (organisationId: string) => Promise<void>;
  deleteOrganisation: (organisationId: string) => Promise<void>;
}

export function getAccountType(user: User | null): AccountType {
  if (user?.accountType) return user.accountType;
  return user?.isBusinessAccount ? "business" : "customer";
}

const AuthContext = createContext<AuthContextType | null>(null);
const USER_CACHE_KEY = "@eventis_user_cache";
const ONBOARDING_KEY = "@eventis_onboarding_complete";
/** BookingsContext's cache; removed on logout and account deletion. */
const BOOKINGS_CACHE_KEY = "@eventis_bookings_v2";

function getOrganisations(user: User): Organisation[] {
  if (user.organisations?.length) return user.organisations;
  return user.organisation ? [user.organisation] : [];
}

function normaliseOrganisationState(user: User): User {
  const organisations = getOrganisations(user).map((org) => ({
    ...org,
    logoUrl: resolveUserMediaUrl(org.logoUrl),
  }));
  const activeOrganisation =
    organisations.find((organisation) => organisation.id === user.activeOrganisationId)
    ?? organisations.find((organisation) => organisation.id === user.organisation?.id)
    ?? organisations[0];

  return {
    ...user,
    avatarUrl: resolveUserMediaUrl(user.avatarUrl),
    organisations,
    activeOrganisationId: activeOrganisation?.id,
    organisation: activeOrganisation,
    isBusinessAccount: organisations.length > 0 || user.isBusinessAccount,
    businessName: activeOrganisation?.name ?? user.businessName,
    businessWebsite: activeOrganisation?.website ?? user.businessWebsite,
  };
}

async function hydrateOrganiserState(user: User): Promise<User> {
  if (!USE_ORGANISER_API || user.isDemo) return user;
  const [orgsRes, subsRes, appRes] = await Promise.allSettled([
    fetchMyOrganisations(),
    fetchMyOrganiserSubscriptions(),
    getMyOrganiserApplication(),
  ]);

  if (
    orgsRes.status === "rejected" &&
    subsRes.status === "rejected" &&
    appRes.status === "rejected"
  ) {
    throw orgsRes.reason;
  }

  const organisations =
    orgsRes.status === "fulfilled" ? orgsRes.value.organisations : getOrganisations(user);
  const activeOrganisationId =
    orgsRes.status === "fulfilled"
      ? orgsRes.value.activeOrganisationId ?? user.activeOrganisationId
      : user.activeOrganisationId;
  const organiserSubscription =
    subsRes.status === "fulfilled"
      ? activeOrganiserSubscription(subsRes.value)
      : user.organiserSubscription;

  let organiserApplication =
    appRes.status === "fulfilled" ? appRes.value : user.organiserApplication;

  // If the application endpoint transiently failed, don't let a stale cached
  // IN_REVIEW / PENDING_PAYMENT keep blocking a user the server already promoted
  // to organizer_owner with a live organisation.
  if (
    appRes.status === "rejected" &&
    organisations.length > 0 &&
    user.serverRoles?.includes("organizer_owner") &&
    (organiserApplication?.status === "IN_REVIEW" ||
      organiserApplication?.status === "PENDING_PAYMENT")
  ) {
    organiserApplication = null;
  }

  return normaliseOrganisationState({
    ...user,
    organisations,
    organisation: undefined,
    activeOrganisationId,
    organiserSubscription,
    organiserApplication,
    isBusinessAccount: organisations.length > 0,
    accountType:
      organisations.length > 0
        ? "business"
        : organiserSubscription
        ? "individual"
        : user.accountType,
    businessName: undefined,
    businessWebsite: undefined,
  });
}

const DEFAULT_USER: User = {
  id: "usr_eventis_01",
  username: "Jean Luc",
  email: "jeanluc@eventis.app",
  phone: "+250 788 587 420",
  avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80",
  isPhoneVerified: true,
  isBusinessAccount: false,
  savedEvents: ["evt_1", "evt_2"],
  joinedDate: "October 2026",
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  const userRevision = useRef(0);
  const restoredAccount = useRef<ApiUser | null>(null);
  const restoredSavedFor = useRef<string | null>(null);
  const organiserSync = useRef<Promise<void> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [checkingOrganiserFor, setCheckingOrganiserFor] = useState<string | null>(null);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState(false);
  const [pendingOTPContext, setPendingOTPContext] = useState<{
    purpose: "register" | "payment" | "chat";
    eventId?: string;
  } | null>(null);
  const [pendingSignup, setPendingSignup] = useState<SignupInput | null>(null);

  useEffect(() => {
    (async () => {
      let cachedUser: User | null = null;
      try {
        const onboardingState =
          (await AsyncStorage.getItem(ONBOARDING_COMPLETE_KEY)) ??
          (await AsyncStorage.getItem(ONBOARDING_KEY));
        setHasCompletedOnboarding(onboardingState === "true");
        const cached = await AsyncStorage.getItem(USER_CACHE_KEY);
        if (cached) cachedUser = JSON.parse(cached) as User;
      } catch {
        cachedUser = null;
      }

      try {
        const token = await getToken();
        if (
          cachedUser &&
          !cachedUser.isDemo &&
          (!token || token.startsWith("demo_token_"))
        ) {
          await AsyncStorage.removeItem(USER_CACHE_KEY);
          cachedUser = null;
        }
        if (token && !token.startsWith("demo_token_")) {
          const remote = await fetchAccountWithCurrentRoles<ApiUser>(cachedUser?.serverRoles);
          cachedUser = mapApiUser(remote, cachedUser ?? undefined);
          restoredAccount.current = remote;
          restoredSavedFor.current = remote.id;
          if (USE_ORGANISER_API) setCheckingOrganiserFor(remote.id);
          await AsyncStorage.setItem(USER_CACHE_KEY, JSON.stringify(cachedUser));
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await clearToken();
          await AsyncStorage.removeItem(USER_CACHE_KEY);
          cachedUser = null;
        }
      } finally {
        userRef.current = cachedUser ? normaliseOrganisationState(cachedUser) : null;
        setUser(userRef.current);
        setIsLoading(false);
      }
    })();
  }, []);

  const persistUser = useCallback(async (u: User) => {
    const normalisedUser = normaliseOrganisationState(u);
    userRevision.current += 1;
    userRef.current = normalisedUser;
    await AsyncStorage.multiSet([
      [USER_CACHE_KEY, JSON.stringify(normalisedUser)],
      [ONBOARDING_KEY, "true"],
      [ONBOARDING_COMPLETE_KEY, "true"],
    ]);
    await AsyncStorage.removeItem("@eventis_logged_out");
    if (userRef.current !== normalisedUser) return;
    setHasCompletedOnboarding(true);
    setUser(normalisedUser);
  }, []);

  useEffect(() => {
    setActiveChatAppearanceUser(user?.id ?? null);
  }, [user?.id]);

  useEffect(() => {
    const current = userRef.current;
    if (!current || restoredSavedFor.current !== current.id) return;
    const generation = getSessionGeneration();
    let active = true;
    void fetchSavedEventIds().then(async saved => {
      const latest = userRef.current;
      if (!active || latest?.id !== current.id || generation !== getSessionGeneration()) return;
      // Keep bookmark changes made while later pages were loading.
      const initial = new Set(current.savedEvents);
      const local = new Set(latest.savedEvents);
      const merged = new Set(saved);
      for (const id of initial) if (!local.has(id)) merged.delete(id);
      for (const id of local) if (!initial.has(id)) merged.add(id);
      const same = merged.size === local.size && [...merged].every(id => local.has(id));
      if (!same) await persistUser({ ...latest, savedEvents: [...merged] });
      restoredSavedFor.current = null;
    }).catch(() => { /* Cached bookmarks remain available offline. */ });
    return () => { active = false; };
  }, [user?.id, persistUser]);

  const exploreDemo = useCallback(async () => {
    await clearToken();
    await persistUser({
      ...DEFAULT_USER,
      username: "Demo Explorer",
      email: "demo@example.invalid",
      phone: undefined,
      avatarUrl: undefined,
      isPhoneVerified: false,
      isDemo: true,
    });
  }, [persistUser]);

  const register = useCallback(
    async (regData: SignupInput) => {
      if (!/^\d{5}$/.test(regData.pin)) throw new Error("Enter a 5 digit PIN.");
      if (DEMO_AUTH) return;
      await api.post("/api/v1/auth/signup", {
        phone: regData.phone,
        username: regData.username,
        accountType: "CUSTOMER",
        pin: regData.pin,
      });
      setPendingSignup(regData);
    },
    []
  );
  const resendSignupOTP = useCallback(async () => {
    if (DEMO_AUTH) return;
    if (!pendingSignup) throw new Error("Start account creation again to request a new code.");
    await api.post("/api/v1/auth/signup/send-otp", {
      phone: pendingSignup.phone,
      username: pendingSignup.username,
      accountType: "CUSTOMER",
      pin: pendingSignup.pin,
    });
  }, [pendingSignup]);
  const completeOnboarding = useCallback(async () => {
    await AsyncStorage.setItem(ONBOARDING_KEY, 'true');
    await AsyncStorage.setItem(ONBOARDING_COMPLETE_KEY, 'true');
    setHasCompletedOnboarding(true);
  }, []);
  const logout = useCallback(async () => {
    userRevision.current += 1;
    userRef.current = null;
    restoredAccount.current = null;
    restoredSavedFor.current = null;
    try {
      if (organiserSync.current) {
        await organiserSync.current.catch((error) => console.warn("Could not finish organiser refresh:", error));
      }
      const token = await getToken().catch(() => null);
      const refreshToken = await getRefreshToken().catch(() => null);
      if (user && !user.isDemo && token && !token.startsWith("demo_token_") && refreshToken) {
        await unregisterDevicePush().catch(() => {});
        await api.post<void>("/api/v1/auth/logout", { refreshToken }).catch(() => {});
      }
      await signOutGoogleSession().catch(() => {});
    } catch {
      // Best-effort remote cleanup; always finish local sign-out cleanly.
    }
    await clearToken().catch(() => {});
    await AsyncStorage.multiRemove([USER_CACHE_KEY, BOOKINGS_CACHE_KEY]).catch(() => {});
    await AsyncStorage.multiSet([[ONBOARDING_KEY, "true"], [ONBOARDING_COMPLETE_KEY, "true"]]).catch(() => {});
    setHasCompletedOnboarding(true);
    setPendingSignup(null);
    setUser(null);
    userRef.current = null;
  }, [user]);

  const deleteAccount = useCallback(
    async (challengeId: string, code: string, confirmation: string) => {
      const token = await getToken();
      const localOnly = !user || user.isDemo || !token || token.startsWith("demo_token_");
      // Real accounts: the server must confirm first (schedules a 30-day
      // recovery window rather than deleting immediately). If it fails, the
      // error reaches the screen and the user stays signed in.
      let scheduledPurgeAt: string | undefined;
      if (!localOnly) {
        scheduledPurgeAt = (
          await requestAccountDeletion(challengeId, code, confirmation)
        ).scheduledPurgeAt;
      }

      const userId = user?.id;
      userRevision.current += 1;
      userRef.current = null;
      setUser(null);
      setHasCompletedOnboarding(false);
      if (!localOnly) await unregisterDevicePush().catch(() => undefined);
      await clearToken();
      await AsyncStorage.multiRemove([USER_CACHE_KEY, ONBOARDING_KEY, ONBOARDING_COMPLETE_KEY, BOOKINGS_CACHE_KEY]);
      if (userId) await clearLocalProfileData(userId).catch(() => undefined);
      if (userId) await deleteAccountAnalytics(userId).catch(() => undefined);
      return { scheduledPurgeAt };
    },
    [user],
  );

  const signInWithPhoneSession = useCallback(
    async (phone: string, fullName?: string) => {
      const cleanPhone = phone.trim();
      const displayName =
        fullName && fullName.trim()
          ? fullName.trim()
          : "Eventis Explorer";

      const newUser: User = {
        id: "usr_" + Date.now().toString(36),
        username: displayName,
        email: `${cleanPhone.replace(/\D/g, "") || "user"}@eventis.app`,
        phone: cleanPhone,
        avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80",
        isPhoneVerified: true,
        isBusinessAccount: false,
        savedEvents: [],
        joinedDate: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
      };

      await clearToken();
      await setToken("demo_token_" + Date.now());
      await persistUser(newUser);
    },
    [persistUser]
  );

  const login = useCallback(async (input: LoginInput) => {
    if (!/^\d{5}$/.test(input.pin)) throw new Error("Enter a 5 digit PIN.");
    if (DEMO_AUTH) {
      await signInWithPhoneSession(input.phone);
      return;
    }
    const data = await api.post<ApiAuthSession>("/api/v1/auth/login", input);
    await setAuthTokens(data.tokens.accessToken, data.tokens.refreshToken);
    try {
      const nextUser = mapApiUser(data.user, user ?? undefined);
      const savedEvents = await fetchSavedEventIds().catch(() => nextUser.savedEvents);
      await persistUser(await hydrateOrganiserState({ ...nextUser, savedEvents }));
    } catch (error) {
      await clearToken();
      throw error;
    }
  }, [persistUser, signInWithPhoneSession, user]);

  const acceptSession = useCallback(async (data: ApiAuthSession) => {
    if (!data.tokens?.accessToken || !data.tokens?.refreshToken || !data.user?.id) {
      throw new Error("Invalid sign-in response. Please try again.");
    }
    await setAuthTokens(data.tokens.accessToken, data.tokens.refreshToken);
    try {
      const nextUser = mapApiUser(data.user);
      const savedEvents = await fetchSavedEventIds().catch(() => nextUser.savedEvents);
      await persistUser(await hydrateOrganiserState({ ...nextUser, savedEvents }));
      setPendingSignup(null);
      setPendingOTPContext(null);
    } catch (error) {
      await clearToken();
      throw error;
    }
  }, [persistUser]);

  const sendEmailCode = useCallback(async (input: { email: string; purpose: "login" | "register"; username?: string }) => {
    if (DEMO_AUTH) {
      return { challengeId: "demo_email_challenge_" + Date.now(), retryAfterSeconds: 30 };
    }
    return api.post<{ challengeId: string; retryAfterSeconds: number }>("/api/v1/auth/email/send-code", {
      ...input, email: input.email.trim().toLowerCase(),
    }, EMAIL_DISPATCH_TIMEOUT_MS);
  }, []);

  const verifyEmailCode = useCallback(async (input: { email: string; challengeId: string; code: string }) => {
    if (DEMO_AUTH || input.challengeId.startsWith("demo_email_challenge")) {
      const cleanEmail = input.email.trim().toLowerCase();
      const newUser: User = {
        id: "usr_" + Date.now().toString(36),
        username: cleanEmail.split("@")[0] || "Eventis Explorer",
        email: cleanEmail,
        avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80",
        isPhoneVerified: false,
        isBusinessAccount: false,
        savedEvents: [],
        joinedDate: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
      };
      await clearToken();
      await setToken("demo_token_" + Date.now());
      await persistUser(newUser);
      return;
    }
    const session = await api.post<ApiAuthSession>("/api/v1/auth/email/verify-code", input);
    await acceptSession(session);
  }, [acceptSession, persistUser]);

  const signInWithSocial = useCallback(async (provider: "google" | "apple") => {
    const credential = await (provider === "google" ? getGoogleCredential() : getAppleCredential());
    if (!credential) return;
    const session = await api.post<ApiAuthSession>("/api/v1/auth/social", credential);
    await acceptSession(session);
  }, [acceptSession]);

  const verifyOTP = useCallback(
    async (code: string, phone?: string, fullName?: string): Promise<boolean> => {
      if (code.length !== 6 || !/^\d{6}$/.test(code)) return false;
      if (DEMO_AUTH) {
        await signInWithPhoneSession(phone ?? "", fullName);
        setPendingSignup(null);
        return true;
      }
      if (!phone) throw new Error("Phone number is required to verify this account.");
      const data = await api.post<ApiAuthSession>("/api/v1/auth/signup/verify-otp", { phone, code });
      await setAuthTokens(data.tokens.accessToken, data.tokens.refreshToken);
      try {
        const nextUser = mapApiUser(data.user, user ?? undefined);
        const savedEvents = await fetchSavedEventIds().catch(() => nextUser.savedEvents);
        await persistUser(await hydrateOrganiserState({ ...nextUser, savedEvents }));
      } catch (error) {
        await clearToken();
        throw error;
      }
      setPendingSignup(null);
      setPendingOTPContext(null);
      return true;
    },
    [persistUser, signInWithPhoneSession, user]
  );

  const requestOTP = useCallback(
    (purpose: "register" | "payment" | "chat", eventId?: string) => {
      setPendingOTPContext({ purpose, eventId });
      api.post("/auth/request-otp").catch(() => {});
    },
    []
  );

  const clearOTPContext = useCallback(() => {
    setPendingOTPContext(null);
  }, []);

  const toggleSaveEvent = useCallback(
    async (eventId: string) => {
      const current = userRef.current;
      if (!current || current.id !== user?.id) return false;
      const isSaved = current.savedEvents.includes(eventId);
      const optimistic = isSaved
        ? current.savedEvents.filter((id) => id !== eventId)
        : [...current.savedEvents, eventId];
      const updated = { ...current, savedEvents: optimistic };
      await persistUser(updated);
      if (user.isDemo) return true;
      try {
        const path = `/api/v1/events/${encodeURIComponent(eventId)}/save`;
        if (isSaved) {
          await api.delete<{ eventId: string; saved: boolean }>(path);
        } else {
          await api.post<{ eventId: string; saved: boolean }>(path);
        }
      } catch {
        const latest = userRef.current;
        if (latest?.id === current.id) {
          const restored = new Set(latest.savedEvents);
          if (isSaved) restored.add(eventId); else restored.delete(eventId);
          await persistUser({ ...latest, savedEvents: [...restored] });
        }
        return false;
      }
      return true;
    },
    [user, persistUser]
  );

  const updateProfile = useCallback(
    async (data: Partial<User>) => {
      if (!user) return;
      // Demo and offline phone sessions have no server account, so they save on
      // the device. Real sessions surface API errors instead of faking success.
      const token = await getToken();
      if (user.isDemo || token?.startsWith("demo_token_") || (!token && user.id.startsWith("usr_"))) {
        await persistUser({ ...user, ...data });
        return;
      }
      if (!token) throw new Error("Sign in again to save your profile.");
      const fields: Record<string, string> = {};
      if (data.username !== undefined) fields.displayName = data.username;
      if ("email" in data) fields.email = data.email ?? "null";
      if ("bio" in data) fields.bio = data.bio ?? "null";
      if ("location" in data) fields.location = data.location ?? "null";
      if ("phone" in data && data.phone !== undefined) fields.phone = data.phone ?? "null";

      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.append(key, value);

      const avatarUri = data.avatarUrl;
      let uploadingAvatar = false;
      let removingAvatar = false;
      if (avatarUri !== undefined && avatarUri !== user.avatarUrl) {
        if (!/^(file|content|blob):/i.test(avatarUri)) {
          throw new Error("Choose a profile photo from this device to upload it.");
        }
        await appendLocalFile(form, "avatar_image", avatarUri, "avatar.jpg", "image/jpeg");
        uploadingAvatar = true;
      } else if ("avatarUrl" in data && !avatarUri && user.avatarUrl) {
        form.append("removeAvatar", "true");
        removingAvatar = true;
      }

      if (Object.keys(fields).length === 0 && !uploadingAvatar && !removingAvatar) {
        await persistUser({ ...user, ...data });
        return;
      }

      const resp = await api.patchForm<ApiUser>("/api/v1/users/me", form);
      const current = userRef.current;
      if (current?.id !== user.id) return;
      const mapped = mapApiUser(resp, current);
      const serverAvatar = readApiAvatarField(resp);
      const removedAvatar = "avatarUrl" in data && !data.avatarUrl;
      const nextAvatarUrl = removedAvatar
        ? undefined
        : serverAvatar.present
        ? serverAvatar.url
        : mapped.avatarUrl ?? resolveUserMediaUrl(data.avatarUrl ?? current.avatarUrl);
      await persistUser({ ...mapped, ...data, avatarUrl: nextAvatarUrl });
    },
    [user, persistUser]
  );

  const markPhoneVerified = useCallback(
    async (phone: string) => {
      if (!user) return;
      await persistUser({ ...user, phone, isPhoneVerified: true });
    },
    [user, persistUser]
  );

  const subscribeAsOrganiser = useCallback(
    async (
      input: { planId: string; paymentMethod: PaymentMethod; payerPhone: string; duration?: number },
      demoOutcome?: DemoOutcome,
    ) => {
      const result = await startSubscription(input, demoOutcome);
      if (result.status === "succeeded" && user) {
        // Buying another post pack tops up the posts left instead of replacing them.
        const bought = result.subscription;
        const left = user.organiserSubscription?.postsRemaining;
        const organiserSubscription =
          bought.postsRemaining !== undefined && left
            ? { ...bought, postsRemaining: bought.postsRemaining + left }
            : bought;

        const token = await getToken();
        const serverBacked = !user.isDemo && !!token && !token.startsWith("demo_token_");
        if (serverBacked) {
          await api.patch("/api/v1/users/me", { accountType: "POSTER" });
          await refreshSession();
        }

        await persistUser({
          ...user,
          organiserSubscription,
          isBusinessAccount: true,
          accountType: user.accountType === "business" ? "business" : "individual",
        });
      }
      return result;
    },
    [user, persistUser]
  );

  const consumePost = useCallback(async () => {
    const subscription = user?.organiserSubscription;
    if (!user || !subscription || subscription.postsRemaining === undefined) return;
    await persistUser({
      ...user,
      organiserSubscription: { ...subscription, postsRemaining: Math.max(0, subscription.postsRemaining - 1) },
    });
  }, [user, persistUser]);

  const refreshOrganiserSubscription = useCallback(async () => {
    if (organiserSync.current) return organiserSync.current;
    const sync = async () => {
      const current = userRef.current;
      if (!current || current.isDemo || !USE_ORGANISER_API) return;
      const generation = getSessionGeneration();
      const token = await getToken();
      if (!token || token.startsWith("demo_token_")) return;
      const restored = restoredAccount.current;
      restoredAccount.current = null;
      const remote = restored?.id === current.id ? restored : await fetchAccountWithCurrentRoles<ApiUser>(current.serverRoles, current.id);
      const next = await hydrateOrganiserState(mapApiUser(remote, current));
      const latest = userRef.current;
      if (generation !== getSessionGeneration() || latest?.id !== current.id) return;
      // Always merge authoritative server organiser/role fields onto latest so
      // concurrent profile/bookmark updates never discard a fresh approval.
      const updated = normaliseOrganisationState({
        ...latest,
        organisations: next.organisations,
        organisation: next.organisation,
        activeOrganisationId: next.activeOrganisationId,
        organiserSubscription: next.organiserSubscription,
        organiserApplication: next.organiserApplication,
        isBusinessAccount: next.isBusinessAccount,
        accountType: next.accountType,
        serverRoles: next.serverRoles,
        businessName: next.businessName,
        businessWebsite: next.businessWebsite,
      });
      if (JSON.stringify(updated) !== JSON.stringify(latest)) await persistUser(updated);
    };
    const checking = userRef.current?.id;
    const pending = sync().finally(() => {
      organiserSync.current = null;
      setCheckingOrganiserFor(id => id === checking ? null : id);
    });
    organiserSync.current = pending;
    return pending;
  }, [persistUser]);

  useEffect(() => {
    if (!user || user.isDemo || !USE_ORGANISER_API) return;
    const check = () => {
      void refreshOrganiserSubscription().catch((error) => {
        console.warn("Could not refresh organiser access:", error);
      });
    };
    check();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") check();
    }, 30_000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [user?.id, user?.isDemo, refreshOrganiserSubscription]);

  // The active organisation alias keeps existing organiser screens compatible
  // while the collection supports owning and switching between organisations.
  const setupOrganisation = useCallback(
    async (input: OrganisationInput, demoShouldFail?: boolean) => {
      if (!user) throw new Error("Sign in to set up an organisation.");
      const organisation = await createOrganisation(input, demoShouldFail);
      await selectActiveOrganisation(organisation.id);
      const organisations = [...getOrganisations(user), organisation];
      await persistUser({
        ...user,
        organisations,
        activeOrganisationId: organisation.id,
        organisation,
        isBusinessAccount: true,
        businessName: organisation.name,
        businessWebsite: organisation.website,
      });
    },
    [user, persistUser]
  );

  const updateOrganisation = useCallback(
    async (input: OrganisationInput, demoShouldFail?: boolean) => {
      if (!user?.isBusinessAccount) throw new Error("Only organisers can edit an organisation.");
      const organisation = await saveOrganisation(user.organisation, input, demoShouldFail);
      const current = userRef.current;
      if (current?.id !== user.id) return;
      const organisations = getOrganisations(current).map((candidate) =>
        candidate.id === organisation.id ? organisation : candidate
      );
      await persistUser({
        ...current,
        organisations,
        activeOrganisationId: organisation.id,
        organisation,
        businessName: organisation.name,
        businessWebsite: organisation.website,
      });
    },
    [user, persistUser]
  );

  const switchOrganisation = useCallback(async (organisationId: string) => {
    if (!user) return;
    const organisation = getOrganisations(user).find((candidate) => candidate.id === organisationId);
    if (!organisation) throw new Error("That organisation is no longer available.");
    await selectActiveOrganisation(organisation.id);
    await persistUser({
      ...user,
      activeOrganisationId: organisation.id,
      organisation,
      businessName: organisation.name,
      businessWebsite: organisation.website,
    });
  }, [user, persistUser]);

  const deleteOrganisation = useCallback(async (organisationId: string) => {
    if (!user) return;
    await removeOrganisation(organisationId);
    const organisations = getOrganisations(user).filter((candidate) => candidate.id !== organisationId);
    const activeOrganisation =
      organisations.find((candidate) => candidate.id === user.activeOrganisationId)
      ?? organisations[0];
    await persistUser({
      ...user,
      organisations,
      activeOrganisationId: activeOrganisation?.id,
      organisation: activeOrganisation,
      isBusinessAccount: organisations.length > 0,
      businessName: activeOrganisation?.name,
      businessType: activeOrganisation ? user.businessType : undefined,
      businessWebsite: activeOrganisation?.website,
    });
  }, [user, persistUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isRestoringOrganiser: !!user && checkingOrganiserFor === user.id,
        isLoading,
        hasCompletedOnboarding,
        pendingOTPContext,
        login,
        register,
        resendSignupOTP,
        sendEmailCode,
        verifyEmailCode,
        signInWithSocial,
        completeOnboarding,
        exploreDemo,
        logout,
        deleteAccount,
        signInWithPhoneSession,
        verifyOTP,
        requestOTP,
        clearOTPContext,
        toggleSaveEvent,
        updateProfile,
        markPhoneVerified,
        subscribeAsOrganiser,
        consumePost,
        refreshOrganiserSubscription,
        setupOrganisation,
        updateOrganisation,
        switchOrganisation,
        deleteOrganisation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
