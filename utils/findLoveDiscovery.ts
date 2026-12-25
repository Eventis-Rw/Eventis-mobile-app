/**
 * Discovery rules: visibility, presence, priority ordering, and filtering.
 *
 * Public members can ONLY discover Public profiles (Private profiles are hidden).
 * Private members can discover BOTH Private and Public profiles, with Private
 * profiles receiving priority placement.
 */

import { isAnyAgeRange, sameAgeRange, type LoveAgeRange } from "@/utils/findLoveAgeRange";

export type DiscoveryAccountType = "public" | "private";

/** Active within this window = "Online". */
export const ONLINE_WINDOW_MS = 5 * 60 * 1000;
/** Active within this window = "Recently active". */
export const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type Presence = "online" | "recent" | "away";

/** The few profile fields these rules read; keeps the module free of app types. */
export interface DiscoverableProfile {
  accountType?: DiscoveryAccountType;
  gender: string;
  lastActiveAt?: string;
  isOnline: boolean;
  country?: string;
  city?: string;
  neighborhood?: string;
  username: string;
  bio: string;
  interests: string[];
  relationshipGoal?: string;
  verified?: boolean;
}

/**
 * Presence from the last-active time. A server `isOnline` flag is only used
 * when no timestamp is sent, so stale flags can't keep someone "online".
 */
export function presenceOf(profile: Pick<DiscoverableProfile, "lastActiveAt" | "isOnline">, now: number = Date.now()): Presence {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (Number.isNaN(at)) return profile.isOnline ? "online" : "away";
  const age = now - at;
  if (age <= ONLINE_WINDOW_MS) return "online";
  if (age <= RECENT_WINDOW_MS) return "recent";
  return "away";
}

/** "Online now", "Active 12m ago", "Active 3h ago", or null when not recent. */
export function presenceLabel(profile: Pick<DiscoverableProfile, "lastActiveAt" | "isOnline">, now: number = Date.now()): string | null {
  const presence = presenceOf(profile, now);
  if (presence === "online") return "Online now";
  if (presence === "away") return null;
  const minutes = Math.floor((now - Date.parse(profile.lastActiveAt as string)) / 60000);
  return minutes < 60 ? `Active ${minutes}m ago` : `Active ${Math.floor(minutes / 60)}h ago`;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Full human-readable last-seen status for Inbox rows and chat headers:
 * - <= 5 min -> "Online"
 * - < 1h     -> "Last seen 12m ago"
 * - < 24h    -> "Last seen 3h ago"
 * - Yesterday -> "Last seen yesterday"
 * - < 7d     -> "Last seen 3d ago"
 * - Older    -> "Last seen Dec 21"
 */
export function lastSeenLabel(
  profile: Pick<DiscoverableProfile, "lastActiveAt" | "isOnline">,
  now: number = Date.now(),
): { online: boolean; label: string } | null {
  const at = profile.lastActiveAt ? Date.parse(profile.lastActiveAt) : Number.NaN;
  if (Number.isNaN(at)) {
    return profile.isOnline ? { online: true, label: "Online" } : null;
  }
  const ageMs = Math.max(0, now - at);
  if (ageMs <= ONLINE_WINDOW_MS) {
    return { online: true, label: "Online" };
  }
  const minutes = Math.floor(ageMs / 60000);
  if (minutes < 1) return { online: false, label: "Last seen just now" };
  if (minutes < 60) return { online: false, label: `Last seen ${minutes}m ago` };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { online: false, label: `Last seen ${hours}h ago` };

  const nowDate = new Date(now);
  const atDate = new Date(at);
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfAt = new Date(atDate.getFullYear(), atDate.getMonth(), atDate.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfAt) / (24 * 60 * 60 * 1000));
  if (dayDiff === 1) return { online: false, label: "Last seen yesterday" };
  if (dayDiff > 1 && dayDiff < 7) return { online: false, label: `Last seen ${dayDiff}d ago` };

  return {
    online: false,
    label: `Last seen ${SHORT_MONTHS[atDate.getMonth()]} ${atDate.getDate()}`,
  };
}

/**
 * Members only see people from their own country. Before a member has picked
 * one (profiles made before country was asked) nobody is hidden.
 */
export function inCountry(profile: { country?: string }, country: string | undefined): boolean {
  return !country || profile.country === country;
}

export type GenderFilter = "All" | "Woman" | "Man";
export type PresenceFilter = "any" | "online" | "recent";

export interface DiscoveryFilters {
  gender: GenderFilter;
  presence: PresenceFilter;
  /** ISO country code (e.g. "RW"), or undefined for anywhere. */
  country?: string;
  /** One of LOVE_NEIGHBORHOODS (or a member's city/area), or undefined for anywhere. */
  neighborhood?: string;
  /** Selected relationship goal (e.g. "Long-term relationship"), or undefined for any. */
  relationshipGoal?: string;
  /** Selected interest tag (e.g. "Concerts"), or undefined for any. */
  interest?: string;
  /** When true, only show verified members. */
  verifiedOnly?: boolean;
  /**
   * Undefined for any age. Profiles carry no ages, so filterProfiles ignores
   * this; the server does the age search (fetchLoveProfileIdsInAgeRange).
   */
  ageRange?: LoveAgeRange;
  query: string;
}

export const DEFAULT_DISCOVERY_FILTERS: DiscoveryFilters = { gender: "All", presence: "any", query: "" };

/** The member's starting filters: their "Interested in" and saved age range, everything else open. */
export function defaultFiltersFor(interestedIn: GenderFilter | undefined, ageRange?: LoveAgeRange): DiscoveryFilters {
  return { ...DEFAULT_DISCOVERY_FILTERS, gender: interestedIn ?? "All", ageRange: isAnyAgeRange(ageRange) ? undefined : ageRange };
}

/** Filters changed from `defaults`; the member's own "Interested in" and saved age range don't count. */
export function activeFilterCount(filters: DiscoveryFilters, defaults: DiscoveryFilters = DEFAULT_DISCOVERY_FILTERS): number {
  return (
    (filters.gender !== defaults.gender ? 1 : 0) +
    (filters.presence !== "any" ? 1 : 0) +
    (filters.country ? 1 : 0) +
    (filters.neighborhood ? 1 : 0) +
    (filters.relationshipGoal ? 1 : 0) +
    (filters.interest ? 1 : 0) +
    (filters.verifiedOnly ? 1 : 0) +
    (sameAgeRange(filters.ageRange, defaults.ageRange) ? 0 : 1)
  );
}

/**
 * Applies the filters, then orders by presence (online, recent, away) so the
 * people most likely to reply come first. "Recently active" includes online.
 */
export function filterProfiles<T extends DiscoverableProfile>(
  profiles: T[],
  filters: DiscoveryFilters,
  now: number = Date.now(),
  viewerAccountType?: DiscoveryAccountType,
): T[] {
  const query = filters.query.trim().toLowerCase().replace(/^@/, "");
  const rank: Record<Presence, number> = { online: 0, recent: 1, away: 2 };
  return profiles
    .filter((profile) => {
      if (viewerAccountType && profile.accountType === "private" && viewerAccountType !== "private") {
        return false;
      }
      if (filters.gender !== "All" && profile.gender !== filters.gender) return false;
      const presence = presenceOf(profile, now);
      if (filters.presence === "online" && presence !== "online") return false;
      if (filters.presence === "recent" && presence === "away") return false;
      if (filters.country && profile.country !== filters.country) return false;
      if (filters.neighborhood && profile.neighborhood !== filters.neighborhood && profile.city !== filters.neighborhood) {
        return false;
      }
      if (
        filters.relationshipGoal &&
        (profile.relationshipGoal ?? "").trim().toLowerCase() !== filters.relationshipGoal.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        filters.interest &&
        !profile.interests.some(
          (item) => item.trim().toLowerCase() === filters.interest!.trim().toLowerCase(),
        )
      ) {
        return false;
      }
      if (filters.verifiedOnly && !profile.verified) {
        return false;
      }
      if (!query) return true;
      // Gender is left out on purpose: the Women/Men filter handles it, and
      // text matching would let "man" match "Woman".
      return [profile.username, profile.neighborhood ?? "", profile.city ?? "", profile.bio, ...profile.interests]
        .join(" ")
        .toLowerCase()
        .includes(query);
    })
    .map((profile, index) => ({
      profile,
      index,
      tierRank: viewerAccountType === "private" && profile.accountType === "private" ? 0 : 1,
      rank: rank[presenceOf(profile, now)],
    }))
    .sort((a, b) => a.tierRank - b.tierRank || a.rank - b.rank || a.index - b.index)
    .map(({ profile }) => profile);
}
