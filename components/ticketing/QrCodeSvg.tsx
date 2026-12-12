import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Rect } from "react-native-svg";

import { generateQrMatrix } from "@/utils/qrMatrix";

interface QrCodeSvgProps {
  /** Scannable string encoded in the QR code (e.g. `eventis:ticket:v1:<eventId>:<ticketCode>`). */
  value: string;
  /** Rendered width/height of the QR modules in dp (excluding the white quiet zone). */
  size: number;
  /** Dimmed styling for cancelled or expired tickets. */
  dimmed?: boolean;
  /** Quiet zone padding around the QR code in dp (defaults to 10). */
  quietZone?: number;
  /** Module foreground color (dark obsidian by default for crisp scanner contrast). */
  color?: string;
}

/**
 * Genuine ISO/IEC 18004 scannable QR code rendered crisply with react-native-svg.
 * Always sits on a pure white quiet zone so door scanners & phone cameras read it instantly.
 */
export function QrCodeSvg({
  value,
  size,
  dimmed = false,
  quietZone = 10,
  color = "#08080A",
}: QrCodeSvgProps) {
  const matrix = useMemo(() => generateQrMatrix(value), [value]);
  const count = matrix.length;
  const moduleSize = size / count;

  const rects = useMemo(() => {
    const items: { key: string; x: number; y: number }[] = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (matrix[r][c]) {
          items.push({ key: `${r}-${c}`, x: c * moduleSize, y: r * moduleSize });
        }
      }
    }
    return items;
  }, [matrix, count, moduleSize]);

  return (
    <View
      style={[
        styles.frame,
        {
          padding: quietZone,
          opacity: dimmed ? 0.34 : 1,
        },
      ]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Scannable QR ticket code`}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Rect x={0} y={0} width={size} height={size} fill="#FFFFFF" />
        {rects.map((item) => (
          <Rect
            key={item.key}
            x={item.x}
            y={item.y}
            width={moduleSize + 0.2}
            height={moduleSize + 0.2}
            fill={color}
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    alignSelf: "center",
  },
});
