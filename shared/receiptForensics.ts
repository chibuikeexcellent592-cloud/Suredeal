import type { ReceiptAuditChecks } from '../src/types.ts';

export interface ImageForensicInspection {
  validHeader: boolean;
  detectedFormat: string;
  mimeMismatch: boolean;
  width?: number;
  height?: number;
  byteLength: number;
  editingSignatures: string[];
  flags: string[];
  metadataClean: boolean;
}

const EDITING_SIGNATURES: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /photoshop/i, label: 'Adobe Photoshop' },
  { pattern: /adobe\s+(firefly|illustrator|express|image\s?ready)/i, label: 'Adobe Graphics Tool' },
  { pattern: /\bcanva\b/i, label: 'Canva' },
  { pattern: /photopea/i, label: 'Photopea' },
  { pattern: /\bgimp\b/i, label: 'GIMP' },
  { pattern: /\bfigma\b/i, label: 'Figma' },
  { pattern: /pixellab/i, label: 'PixelLab' },
  { pattern: /picsart/i, label: 'PicsArt' },
  { pattern: /snapseed/i, label: 'Snapseed' },
  { pattern: /\binshot\b/i, label: 'InShot' },
  { pattern: /capcut/i, label: 'CapCut' },
  { pattern: /coreldraw/i, label: 'CorelDRAW' },
  { pattern: /affinity\s+(photo|designer)/i, label: 'Affinity' },
  { pattern: /paint\.net/i, label: 'Paint.NET' },
  { pattern: /stable\s?diffusion|midjourney|dall[- ]?e/i, label: 'AI Image Generator' },
  { pattern: /fake\s*(alert|receipt|transfer)|receipt\s*generator|mock\s*bank/i, label: 'Fake Receipt Generator' },
  { pattern: /meitu|facetune|remini|lightroom/i, label: 'Image Retouching App' },
];

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readUint16BE(b: Uint8Array, i: number): number {
  return (b[i] << 8) | b[i + 1];
}

function readUint32BE(b: Uint8Array, i: number): number {
  return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
}

function readUint24LE(b: Uint8Array, i: number): number {
  return b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
}

function parseImageDimensions(
  bytes: Uint8Array,
  format: string,
): { width?: number; height?: number } {
  if (format === 'png' && bytes.length >= 24) {
    return {
      width: readUint32BE(bytes, 16),
      height: readUint32BE(bytes, 20),
    };
  }
  if (format === 'gif' && bytes.length >= 10) {
    return {
      width: bytes[6] | (bytes[7] << 8),
      height: bytes[8] | (bytes[9] << 8),
    };
  }
  if (format === 'jpeg') {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const segLen = readUint16BE(bytes, offset + 2);
      if (segLen < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return {
          height: readUint16BE(bytes, offset + 5),
          width: readUint16BE(bytes, offset + 7),
        };
      }
      offset += 2 + segLen;
    }
  }
  if (format === 'webp' && bytes.length >= 30) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      return {
        width: readUint24LE(bytes, 24) + 1,
        height: readUint24LE(bytes, 27) + 1,
      };
    }
    if (chunk === 'VP8 ' && bytes.length >= 30) {
      return {
        width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
        height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
      };
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
      };
    }
  }
  return {};
}

function detectFormatFromMagicBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'gif';
  }
  return 'unknown';
}

function extractAsciiHeaderSample(bytes: Uint8Array, format: string): string {
  // Scan metadata regions (header + tail + PNG text chunks + JPEG APP/COM segments)
  // Avoid scanning raw compressed entropy so false positives stay near zero.
  const chunks: string[] = [];
  const pushPrintable = (start: number, end: number) => {
    const s = Math.max(0, start);
    const e = Math.min(bytes.length, end);
    let current = '';
    for (let i = s; i < e; i++) {
      const code = bytes[i];
      if (code >= 32 && code <= 126) {
        current += String.fromCharCode(code);
      } else {
        if (current.length >= 4) chunks.push(current);
        current = '';
      }
    }
    if (current.length >= 4) chunks.push(current);
  };

  if (format === 'jpeg') {
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xda || marker === 0xd9) break; // Stop at image scan data
      const len = readUint16BE(bytes, offset + 2);
      if (len < 2) break;
      if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
        pushPrintable(offset + 4, offset + 2 + len);
      }
      offset += 2 + len;
    }
  } else if (format === 'png') {
    let offset = 8;
    while (offset + 8 < bytes.length) {
      const len = readUint32BE(bytes, offset);
      const type = String.fromCharCode(
        bytes[offset + 4],
        bytes[offset + 5],
        bytes[offset + 6],
        bytes[offset + 7],
      );
      if (type === 'IEND') break;
      if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt' || type === 'eXIf') {
        pushPrintable(offset + 8, offset + 8 + len);
      }
      offset += 12 + len;
      if (offset < 0 || len > bytes.length) break;
    }
  } else {
    pushPrintable(0, 16384);
  }

  return chunks.join(' | ');
}

export function inspectReceiptImageBytes(
  base64Data: string,
  claimedMimeType: string,
): ImageForensicInspection {
  const bytes = decodeBase64ToBytes(base64Data);
  const byteLength = bytes.byteLength;
  const detectedFormat = detectFormatFromMagicBytes(bytes);
  const normalizedMime = (claimedMimeType || '').toLowerCase();
  const expectedFormat = normalizedMime.includes('jpeg') || normalizedMime.includes('jpg')
    ? 'jpeg'
    : normalizedMime.includes('png')
      ? 'png'
      : normalizedMime.includes('webp')
        ? 'webp'
        : normalizedMime.includes('gif')
          ? 'gif'
          : 'unknown';

  const validHeader = detectedFormat !== 'unknown';
  const mimeMismatch = validHeader && expectedFormat !== 'unknown' && detectedFormat !== expectedFormat;
  const { width, height } = validHeader ? parseImageDimensions(bytes, detectedFormat) : {};
  const flags: string[] = [];

  if (!validHeader) {
    flags.push('Invalid or spoofed image file header (does not match JPEG/PNG/WebP/GIF).');
  }
  if (mimeMismatch) {
    flags.push(`Image MIME mismatch: declared ${claimedMimeType} but actual bytes are ${detectedFormat}.`);
  }
  if (byteLength < 6000) {
    flags.push(`Suspiciously low image file size (${Math.round(byteLength / 1024)} KB) — cannot verify authenticity reliably.`);
  }
  if (width !== undefined && height !== undefined) {
    if (width < 200 || height < 240) {
      flags.push(`Image resolution too low (${width}×${height}px) for forensic receipt inspection.`);
    } else {
      const ratio = width / height;
      if (ratio > 2.4 || ratio < 0.22) {
        flags.push(`Unusual cropped aspect ratio (${width}×${height}px) — possible partial or edited receipt.`);
      }
    }
  }

  const editingSignatures: string[] = [];
  if (validHeader) {
    const metadataText = extractAsciiHeaderSample(bytes, detectedFormat);
    for (const sig of EDITING_SIGNATURES) {
      if (sig.pattern.test(metadataText)) {
        editingSignatures.push(sig.label);
      }
    }
    if (editingSignatures.length > 0) {
      flags.push(
        `Editing or generator tool signature detected in image metadata: ${editingSignatures.join(', ')}.`,
      );
    }
  }

  const metadataClean =
    validHeader && !mimeMismatch && byteLength >= 6000 && editingSignatures.length === 0;

  return {
    validHeader,
    detectedFormat,
    mimeMismatch,
    width,
    height,
    byteLength,
    editingSignatures,
    flags,
    metadataClean,
  };
}

export function isValidBankReferenceFormat(ref: string | undefined): {
  valid: boolean;
  reason?: string;
} {
  const clean = (ref || '').trim();
  if (!clean) {
    return { valid: false, reason: 'Transaction Reference / Session ID is missing.' };
  }
  const compact = clean.replace(/[\s\-_/]/g, '');
  if (compact.length < 8) {
    return { valid: false, reason: `Transaction reference "${clean}" is too short to be valid.` };
  }
  if (/^([a-z0-9])\1{5,}$/i.test(compact)) {
    return { valid: false, reason: `Transaction reference "${clean}" looks fabricated (repeated characters).` };
  }
  if (/^(test|demo|fake|sample|123456|abcdef)/i.test(compact)) {
    return { valid: false, reason: `Transaction reference "${clean}" matches a placeholder/fake pattern.` };
  }
  return { valid: true };
}

export function computeReceiptQualityScore(checks: ReceiptAuditChecks): number {
  const weights: Array<[boolean | undefined, number]> = [
    [checks.amountMatch, 15],
    [checks.bankMatch, 10],
    [checks.accountNumberMatch, 15],
    [checks.accountNameMatch, 10],
    [checks.statusSuccess, 10],
    [checks.dateTimeRecent, 10],
    [checks.noTampering, 10],
    [checks.uniqueReference, 10],
    [checks.layoutAuthentic, 5],
    [checks.metadataClean, 5],
  ];
  let score = 0;
  for (const [ok, w] of weights) {
    if (ok === true) score += w;
  }
  return score;
}

export function normalizeAuditText(value: string | undefined): string {
  return (value || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function strictAccountNumberMatches(
  extracted: string | undefined,
  expected: string,
): 'exact' | 'mismatch' | 'unreadable' {
  const expDigits = (expected || '').replace(/\D/g, '');
  const extDigits = (extracted || '').replace(/\D/g, '');
  if (!expDigits || !extDigits || extDigits.length < 6) {
    return 'unreadable';
  }
  if (extDigits === expDigits) return 'exact';
  // Allow full 10-digit NUBAN match when receipt prints a prefix/suffix space or country code
  if (expDigits.length === 10 && extDigits.length === 10) {
    return 'mismatch';
  }
  if (extDigits.length >= 10 && !extDigits.endsWith(expDigits)) {
    return 'mismatch';
  }
  return extDigits.endsWith(expDigits) ? 'exact' : 'unreadable';
}

export function strictNameTokensMatch(extracted: string | undefined, expected: string): boolean {
  const expTokens = normalizeAuditText(expected)
    .split(' ')
    .filter((t) => t.length >= 2);
  const extTokens = normalizeAuditText(extracted)
    .split(' ')
    .filter((t) => t.length >= 2);
  if (expTokens.length === 0 || extTokens.length === 0) return false;
  const matched = expTokens.filter((token) => extTokens.includes(token));
  if (expTokens.length <= 2) {
    return matched.length === expTokens.length;
  }
  return matched.length >= Math.max(2, expTokens.length - 1);
}

export function extractJsonFromModelText(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '{}';
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}
