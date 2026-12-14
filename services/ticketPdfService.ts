import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

import { API_BASE, getToken } from "@/utils/apiClient";
import { openDocumentExternally } from "@/utils/openChatDocument";

/**
 * Downloads the official event-branded PDF ticket from `GET /api/v1/bookings/:id/pdf`
 * and opens or shares it natively on iOS, Android, and Web.
 */
export async function downloadTicketPdf(
  passId: string,
  ticketCode: string,
): Promise<void> {
  const token = await getToken().catch(() => null);
  if (!token) {
    throw new Error("Please sign in to download your PDF ticket.");
  }
  const safeCode = ticketCode.replace(/[^A-Za-z0-9-_]/g, "") || "pass";
  const filename = `eventis-ticket-${safeCode}.pdf`;
  const url = `${API_BASE}/api/v1/bookings/${encodeURIComponent(passId)}/pdf`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/pdf",
    },
  });
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? "This ticket PDF is not available on the server yet."
        : "Could not download the PDF ticket right now. Please try again.",
    );
  }

  if (Platform.OS === "web") {
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    await openDocumentExternally(blobUrl, filename, "application/pdf");
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);
    return;
  }

  const buffer = await response.arrayBuffer();
  const dest = new File(Paths.cache, `ticket-${Date.now()}-${filename}`);
  if (dest.exists) dest.delete();
  dest.create();
  dest.write(new Uint8Array(buffer));
  await openDocumentExternally(dest.uri, filename, "application/pdf");
}
