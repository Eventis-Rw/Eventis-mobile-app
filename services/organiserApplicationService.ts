import { api } from "@/utils/apiClient";

export type OrganiserApplicationStatus = "PENDING_PAYMENT" | "IN_REVIEW" | "APPROVED" | "REJECTED";
export type OrganiserPosterKind = "INDIVIDUAL" | "BUSINESS";
export interface OrganiserApplication {
  id: string;
  status: OrganiserApplicationStatus;
  posterKind?: OrganiserPosterKind;
  name: string;
  description: string;
  activities: string;
  location: string;
  website: string | null;
  manualPaymentId: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
}
export type OrganiserApplicationInput = Pick<OrganiserApplication, "name" | "description" | "activities" | "location"> & {
  website?: string;
  posterKind?: OrganiserPosterKind;
};

const VALID_STATUSES: ReadonlySet<OrganiserApplicationStatus> = new Set([
  "PENDING_PAYMENT",
  "IN_REVIEW",
  "APPROVED",
  "REJECTED",
]);

export function normalizeOrganiserApplication(raw: unknown): OrganiserApplication | null {
  if (!raw || typeof raw !== "object") return null;
  const container = raw as Record<string, unknown>;
  const record =
    "application" in container && container.application !== undefined
      ? (container.application as Record<string, unknown> | null)
      : container;
  if (!record || typeof record !== "object") return null;

  const id = typeof record.id === "string" ? record.id : "";
  const statusRaw = typeof record.status === "string" ? record.status.trim().toUpperCase() : "";
  if (!id || !VALID_STATUSES.has(statusRaw as OrganiserApplicationStatus)) return null;

  const posterKindRaw = typeof record.posterKind === "string" ? record.posterKind.trim().toUpperCase() : "";
  const posterKind: OrganiserPosterKind = posterKindRaw === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL";

  return {
    id,
    status: statusRaw as OrganiserApplicationStatus,
    posterKind,
    name: typeof record.name === "string" ? record.name : "",
    description: typeof record.description === "string" ? record.description : "",
    activities: typeof record.activities === "string" ? record.activities : "",
    location: typeof record.location === "string" ? record.location : "",
    website: typeof record.website === "string" ? record.website : null,
    manualPaymentId: typeof record.manualPaymentId === "string" ? record.manualPaymentId : null,
    submittedAt: typeof record.submittedAt === "string" ? record.submittedAt : null,
    rejectionReason: typeof record.rejectionReason === "string" ? record.rejectionReason : null,
  };
}

export async function getMyOrganiserApplication(): Promise<OrganiserApplication | null> {
  const result = await api.get<{ application: OrganiserApplication | null } | OrganiserApplication | null>(
    "/api/v1/me/organiser-application",
  );
  return normalizeOrganiserApplication(result);
}

export async function createOrganiserApplication(input: OrganiserApplicationInput): Promise<OrganiserApplication> {
  const result = await api.post<OrganiserApplication | { application: OrganiserApplication }>(
    "/api/v1/organiser-applications",
    input,
  );
  const normalized = normalizeOrganiserApplication(result);
  if (!normalized) {
    throw new Error("The organiser application response was incomplete. Please try again.");
  }
  return normalized;
}

export async function updateMyOrganiserApplication(input: OrganiserApplicationInput): Promise<OrganiserApplication> {
  const result = await api.patch<OrganiserApplication | { application: OrganiserApplication }>(
    "/api/v1/me/organiser-application",
    input,
  );
  const normalized = normalizeOrganiserApplication(result);
  if (!normalized) {
    throw new Error("The organiser application response was incomplete. Please try again.");
  }
  return normalized;
}
