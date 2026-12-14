import type { Event } from "@/constants/events";
import { API_BASE, api } from "@/utils/apiClient";

export interface EventCommentUser {
  id: string;
  username: string | null;
  displayName: string | null;
  firstName?: string | null;
  lastName?: string | null;
  avatarUrl: string | null;
  avatar_url?: string | null;
  avatar?: string | null;
  photoUrl?: string | null;
  photo_url?: string | null;
  photo?: string | null;
  profileImageUrl?: string | null;
  profile_image_url?: string | null;
  imageUrl?: string | null;
  image_url?: string | null;
  avatarKey?: string | null;
  avatar_key?: string | null;
  logoUrl?: string | null;
  logo_url?: string | null;
  profile?: {
    avatarUrl?: string | null;
    avatar_url?: string | null;
    photoUrl?: string | null;
    photo_url?: string | null;
    imageUrl?: string | null;
    image_url?: string | null;
  } | null;
  organisation?: {
    logoUrl?: string | null;
    logo_url?: string | null;
  } | null;
  organization?: {
    logoUrl?: string | null;
    logo_url?: string | null;
  } | null;
}

export interface EventComment {
  id: string;
  eventId: string;
  userId: string;
  body: string;
  createdAt: string;
  user: EventCommentUser;
  author?: Partial<EventCommentUser> | null;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  userAvatarUrl?: string | null;
  user_avatar_url?: string | null;
  likeCount?: number;
  liked?: boolean;
  parentId?: string | null;
  /** Client-only optimistic state while posting or retrying a failed comment. */
  optimistic?: "sending" | "failed";
}

export function resolveCommentAvatarUrl(raw?: string | null): string | undefined {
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

function readAvatarFromObject(obj?: Partial<EventCommentUser> | null): string | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  const candidates = [
    obj.avatarUrl,
    obj.avatar_url,
    obj.avatar,
    obj.photoUrl,
    obj.photo_url,
    obj.photo,
    obj.profileImageUrl,
    obj.profile_image_url,
    obj.imageUrl,
    obj.image_url,
    obj.avatarKey,
    obj.avatar_key,
    obj.logoUrl,
    obj.logo_url,
    obj.profile?.avatarUrl,
    obj.profile?.avatar_url,
    obj.profile?.photoUrl,
    obj.profile?.photo_url,
    obj.profile?.imageUrl,
    obj.profile?.image_url,
    obj.organisation?.logoUrl,
    obj.organisation?.logo_url,
    obj.organization?.logoUrl,
    obj.organization?.logo_url,
  ];
  for (const candidate of candidates) {
    const resolved = resolveCommentAvatarUrl(candidate);
    if (resolved) return resolved;
  }
  return undefined;
}

function extractCommentAvatar(comment: EventComment): string | undefined {
  return (
    readAvatarFromObject(comment.user) ??
    readAvatarFromObject(comment.author) ??
    resolveCommentAvatarUrl(
      comment.avatarUrl ??
        comment.avatar_url ??
        comment.userAvatarUrl ??
        comment.user_avatar_url,
    )
  );
}

function readDisplayNameFromObject(obj?: Partial<EventCommentUser> | null): string | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  const direct = obj.username?.trim() || obj.displayName?.trim();
  if (direct) return direct;
  const full = [obj.firstName, obj.lastName]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .trim();
  return full || undefined;
}

function normalizeComment(raw: EventComment & Record<string, any>): EventComment {
  if (!raw || typeof raw !== "object") return raw;
  const rawUser = (raw.user ?? raw.author ?? {}) as Partial<EventCommentUser> & Record<string, any>;
  const userId = raw.userId ?? raw.user_id ?? rawUser.id ?? "";
  const resolvedAvatar =
    readAvatarFromObject(rawUser) ??
    readAvatarFromObject(raw.author) ??
    resolveCommentAvatarUrl(
      raw.avatarUrl ?? raw.avatar_url ?? raw.userAvatarUrl ?? raw.user_avatar_url,
    ) ??
    null;

  return {
    ...raw,
    id: raw.id,
    eventId: raw.eventId ?? raw.event_id ?? "",
    userId,
    body: raw.body ?? raw.content ?? "",
    createdAt: raw.createdAt ?? raw.created_at ?? new Date().toISOString(),
    parentId: raw.parentId ?? raw.parent_id ?? null,
    likeCount: typeof raw.likeCount === "number" ? raw.likeCount : typeof raw.like_count === "number" ? raw.like_count : undefined,
    liked: typeof raw.liked === "boolean" ? raw.liked : undefined,
    user: {
      ...rawUser,
      id: rawUser.id ?? userId,
      username: rawUser.username ?? rawUser.user_name ?? null,
      displayName: rawUser.displayName ?? rawUser.display_name ?? null,
      avatarUrl: resolvedAvatar,
    },
  };
}

export interface CommentViewerIdentity {
  id: string;
  avatarUrl?: string;
  username?: string;
  organisation?: {
    logoUrl?: string;
  } | null;
}

export function commentAuthor(
  comment: EventComment,
  event: Pick<Event, "ownerId" | "organizer" | "organizerAvatarUrl">,
  viewer?: CommentViewerIdentity | null,
  resolveFallbackPhoto?: (userId: string, authorName?: string) => string | undefined,
) {
  const isViewer = Boolean(viewer && comment.userId === viewer.id);
  const isHost = Boolean(event.ownerId && comment.userId === event.ownerId);
  const commentPhoto = extractCommentAvatar(comment);
  const viewerPersonalPhoto = resolveCommentAvatarUrl(viewer?.avatarUrl);
  const viewerOrgPhoto = resolveCommentAvatarUrl(viewer?.organisation?.logoUrl);

  const name =
    (isHost && event.organizer) ||
    readDisplayNameFromObject(comment.user) ||
    readDisplayNameFromObject(comment.author) ||
    (isViewer ? viewer?.username?.trim() : undefined) ||
    "Eventis member";

  const personalPhoto = isViewer
    ? viewerPersonalPhoto || viewerOrgPhoto
    : commentPhoto || resolveCommentAvatarUrl(resolveFallbackPhoto?.(comment.userId, name));

  const hostPhoto = isHost
    ? resolveCommentAvatarUrl(event.organizerAvatarUrl) ||
      (isViewer ? viewerOrgPhoto || viewerPersonalPhoto : undefined) ||
      resolveCommentAvatarUrl(resolveFallbackPhoto?.(comment.userId, event.organizer))
    : undefined;

  return {
    name,
    photo: hostPhoto || personalPhoto,
  };
}

export interface EventInteractionSummary {
  eventId: string;
  likeCount: number;
  commentCount: number;
  liked: boolean;
}

export interface EventCommentPage {
  items: EventComment[];
  page: number;
  limit: number;
  total: number;
}

export const COMMENTS_PAGE_SIZE = 25;

export const getEventInteractions = (id: string) =>
  api.get<EventInteractionSummary>(`/api/v1/events/${encodeURIComponent(id)}/interactions`);

export const setEventLike = (id: string, shouldLike: boolean) =>
  shouldLike
    ? api.post<{ eventId: string; liked: boolean; likeCount: number }>(`/api/v1/events/${encodeURIComponent(id)}/like`)
    : api.delete<{ eventId: string; liked: boolean; likeCount: number }>(`/api/v1/events/${encodeURIComponent(id)}/like`);

export const listEventComments = async (id: string, page = 1, limit = 100): Promise<EventCommentPage> => {
  const response = await api.get<EventCommentPage>(
    `/api/v1/events/${encodeURIComponent(id)}/comments?page=${page}&limit=${limit}`,
  );
  if (!response) return response;
  return {
    ...response,
    items: Array.isArray(response.items) ? response.items.map(normalizeComment) : [],
  };
};

export const createEventComment = async (id: string, body: string, parentId?: string): Promise<EventComment> => {
  const created = await api.post<EventComment>(
    `/api/v1/events/${encodeURIComponent(id)}/comments`,
    parentId ? { body, parentId } : { body },
  );
  return created ? normalizeComment(created) : created;
};

export const updateEventComment = async (id: string, body: string): Promise<EventComment> => {
  const updated = await api.patch<EventComment>(`/api/v1/comments/${encodeURIComponent(id)}`, { body });
  return updated ? normalizeComment(updated) : updated;
};

export const deleteEventComment = (id: string) =>
  api.delete<{ id: string; deleted: boolean }>(`/api/v1/comments/${encodeURIComponent(id)}`);

export const setCommentLike = (id: string, shouldLike: boolean) =>
  shouldLike
    ? api.post<{ commentId: string; liked: boolean; likeCount: number }>(`/api/v1/comments/${encodeURIComponent(id)}/like`).catch(() => null)
    : api.delete<{ commentId: string; liked: boolean; likeCount: number }>(`/api/v1/comments/${encodeURIComponent(id)}/like`).catch(() => null);
