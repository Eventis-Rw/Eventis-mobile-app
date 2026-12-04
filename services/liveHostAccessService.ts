import { api } from "@/utils/apiClient";

export type LiveHostRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";

export type LiveHostRequest = {
  id: string;
  status: LiveHostRequestStatus;
  reason: string;
  adminNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type LiveHostAccess = {
  eligible: boolean;
  via: "automatic" | "admin_approved" | null;
  request: LiveHostRequest | null;
  canRequest: boolean;
  cooldownUntil: string | null;
};

export function getHostAccess(): Promise<LiveHostAccess> {
  return api.get<LiveHostAccess>("/api/v1/live/host-access/me");
}

export function submitHostRequest(reason: string): Promise<{ id: string; status: "PENDING"; createdAt: string }> {
  return api.post<{ id: string; status: "PENDING"; createdAt: string }>("/api/v1/live/host-requests", { reason });
}
