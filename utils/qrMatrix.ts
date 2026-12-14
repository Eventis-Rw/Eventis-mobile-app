/**
 * Pure TypeScript ISO/IEC 18004 QR Code matrix generator (Byte mode, ECC Level M, Versions 1-6).
 * Produces genuinely scannable QR codes for up to 106 UTF-8 bytes — plenty for
 * Eventis ticket payloads (`eventis:ticket:v1:<eventId>:<ticketCode>`) with zero extra npm deps.
 */

// Version 1..6 specs for Error Correction Level M (single-block or 2-block RS)
interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignments: number[];
}

const VERSION_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1, alignments: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1, alignments: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1, alignments: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2, alignments: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2, alignments: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4, alignments: [6, 34] },
];

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(++i);
      code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

function encodeCodewords(payload: string): { spec: QrVersionSpec; codewords: Uint8Array } {
  const raw = utf8Bytes(payload);
  // Byte mode: 4-bit mode (0100) + 8-bit count (v1..v9) + data bytes + 4-bit terminator
  const maxBytes = VERSION_SPECS[VERSION_SPECS.length - 1].dataCodewords - 2;
  const bytes = raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;
  const neededDataCodewords = Math.ceil((4 + 8 + bytes.length * 8) / 8);
  const spec =
    VERSION_SPECS.find((v) => v.dataCodewords >= neededDataCodewords) ??
    VERSION_SPECS[VERSION_SPECS.length - 1];

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i * 8 + j];
    data[i] = byte;
  }

  let padToggle = true;
  for (let i = bits.length / 8; i < spec.dataCodewords; i++) {
    data[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  // Split into RS blocks and interleave data + EC codewords
  const blockSize = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let b = 0; b < spec.blocks; b++) {
    const chunk = data.slice(offset, offset + blockSize);
    offset += blockSize;
    dataBlocks.push(chunk);
    ecBlocks.push(rsRemainder(chunk, spec.ecPerBlock));
  }

  const totalLen = spec.dataCodewords + spec.blocks * spec.ecPerBlock;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) out[pos++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out[pos++] = ecBlocks[b][i];
  }

  return { spec, codewords: out };
}

function drawFinder(grid: Int8Array[], reserved: Uint8Array[], row: number, col: number) {
  const n = grid.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= n || c < 0 || c >= n) continue;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      const inSquare = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      grid[r][c] = inSquare && (onBorder || inCore) ? 1 : 0;
      reserved[r][c] = 1;
    }
  }
}

function drawAlignment(grid: Int8Array[], reserved: Uint8Array[], centerR: number, centerC: number) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      grid[centerR + dr][centerC + dc] = dist === 2 || dist === 0 ? 1 : 0;
      reserved[centerR + dr][centerC + dc] = 1;
    }
  }
}

function formatBitsForMask(mask: number): number {
  // ECC Level M = 00 (2 bits), mask = 3 bits -> 5-bit data
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function writeFormatInfo(grid: Int8Array[], mask: number) {
  const n = grid.length;
  const bits = formatBitsForMask(mask);
  const bit = (i: number) => ((bits >> i) & 1) as 0 | 1;

  // Around top-left finder
  const coords1: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = coords1[i];
    grid[r][c] = bit(14 - i);
  }

  // Split across bottom-left & top-right finders
  for (let i = 0; i < 7; i++) {
    grid[n - 1 - i][8] = bit(14 - i);
  }
  for (let i = 7; i < 15; i++) {
    grid[8][n - 15 + i] = bit(14 - i);
  }
}

function maskPredicate(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: Int8Array[]): number {
  const n = grid.length;
  let score = 0;

  // Rule 1: runs of 5+ identical modules in rows & columns
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (grid[r][c] === grid[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) dark += grid[r][c];
  }
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

/**
 * Generates a boolean square matrix (`true` = dark module) representing a
 * standards-compliant scannable QR code for `text`.
 */
export function generateQrMatrix(text: string): boolean[][] {
  const payload = text.trim() || "EVENTIS";
  const { spec, codewords } = encodeCodewords(payload);
  const n = spec.size;

  const baseGrid = Array.from({ length: n }, () => new Int8Array(n));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  // Finder patterns (TL, TR, BL)
  drawFinder(baseGrid, reserved, 0, 0);
  drawFinder(baseGrid, reserved, 0, n - 7);
  drawFinder(baseGrid, reserved, n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    const val = i % 2 === 0 ? 1 : 0;
    baseGrid[6][i] = val;
    reserved[6][i] = 1;
    baseGrid[i][6] = val;
    reserved[i][6] = 1;
  }

  // Alignment patterns
  for (const r of spec.alignments) {
    for (const c of spec.alignments) {
      if (reserved[r][c]) continue;
      drawAlignment(baseGrid, reserved, r, c);
    }
  }

  // Dark module + reserve format info strips
  baseGrid[n - 8][8] = 1;
  reserved[n - 8][8] = 1;
  for (let i = 0; i < 9; i++) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = 1;
    reserved[n - 1 - i][8] = 1;
  }

  // Place data bits in zigzag column pairs (right to left, skipping column 6)
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        baseGrid[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and pick lowest penalty
  let bestGrid = baseGrid;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseGrid.map((row) => new Int8Array(row));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!reserved[r][c] && maskPredicate(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
    }
  }

  return bestGrid.map((row) => Array.from(row, (v) => v === 1));
}
