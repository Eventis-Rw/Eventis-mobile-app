import React from "react";

import { QrCodeSvg } from "@/components/ticketing/QrCodeSvg";

interface TicketCodePatternProps {
  /** Scannable ticket payload (`eventis:ticket:v1:...`) or ticket code (`EVT-...`). */
  code: string;
  /** Rendered width/height in points, excluding the white quiet zone. */
  size: number;
  cells?: number;
  dimmed?: boolean;
}

/**
 * Genuine scannable QR pass graphic for Eventis digital tickets.
 * Wraps `QrCodeSvg` so every ticket card and pass renders a real door-scannable QR code.
 */
export function TicketCodePattern({ code, size, dimmed }: TicketCodePatternProps) {
  return (
    <QrCodeSvg
      value={code}
      size={size}
      dimmed={dimmed}
      quietZone={size >= 120 ? 12 : 6}
    />
  );
}
