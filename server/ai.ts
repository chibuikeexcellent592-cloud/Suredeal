import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { ReceiptAiAudit, ReceiptAuditChecks } from '../src/types.ts';
import {
  computeReceiptQualityScore,
  extractJsonFromModelText,
  inspectReceiptImageBytes,
  isValidBankReferenceFormat,
  strictAccountNumberMatches,
  strictNameTokensMatch,
} from '../shared/receiptForensics.ts';
import {
  AI_SECTION_BUILDER_SYSTEM_INSTRUCTION,
  AI_SECTION_CHAT_RESPONSE_SCHEMA,
  buildSmartSectionTemplateResponse,
  sanitizeSectionDraft,
  type AiSectionChatResponse,
  type AiSectionChatTurn,
  type AiSectionDraft,
} from '../shared/aiSectionBuilder.ts';

function getAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.length < 10) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
      timeout: 30000,
    },
  });
}

export interface ExistingDepositSnapshot {
  id: string;
  receiptHash?: string;
  reference?: string;
  amount: number;
  status: string;
  createdAt: string;
  senderName?: string;
}

export interface ReceiptVerificationResult {
  aiAudit: ReceiptAiAudit;
  receiptHash?: string;
  allChecksPassed: boolean;
}

interface RawAiAudit {
  verdict?: string;
  confidence?: number;
  extractedAmount?: number;
  extractedBank?: string;
  extractedAccount?: string;
  extractedAccountName?: string;
  extractedSenderName?: string;
  extractedSenderBank?: string;
  extractedDateTime?: string;
  extractedDateTimeIso?: string;
  extractedReference?: string;
  extractedStatus?: string;
  fraudIndicators?: string[];
  checks?: Partial<ReceiptAuditChecks>;
  summary?: string;
}

const RECEIPT_AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      description: 'Must be one of: match, uncertain, mismatch',
    },
    confidence: {
      type: 'number',
      description: 'Confidence score between 0 and 100',
    },
    extractedAmount: {
      type: 'number',
      description: 'Numeric principal transfer amount extracted from receipt if visible',
    },
    extractedBank: {
      type: 'string',
      description: 'Destination bank name printed on receipt',
    },
    extractedAccount: {
      type: 'string',
      description: 'Destination account number printed on receipt',
    },
    extractedAccountName: {
      type: 'string',
      description: 'Destination beneficiary account name printed on receipt',
    },
    extractedSenderName: {
      type: 'string',
      description: 'Sender full name printed on receipt if visible',
    },
    extractedSenderBank: {
      type: 'string',
      description: 'Sender bank name if visible',
    },
    extractedDateTime: {
      type: 'string',
      description: 'Exact date and time string printed on the receipt',
    },
    extractedDateTimeIso: {
      type: 'string',
      description:
        'Receipt date & time converted to ISO-8601 string with +01:00 offset (or empty string if missing)',
    },
    extractedReference: {
      type: 'string',
      description: 'Transaction reference or NIP session ID printed on receipt',
    },
    extractedStatus: {
      type: 'string',
      description: 'Transfer status label printed on receipt (e.g. Successful, Pending, Failed)',
    },
    fraudIndicators: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Specific visual forgery, formed/fake-generator app, font mismatch, alignment, or tampering indicators found (empty array if genuinely authentic).',
    },
    checks: {
      type: 'object',
      properties: {
        amountMatch: { type: 'boolean' },
        bankMatch: { type: 'boolean' },
        accountNumberMatch: { type: 'boolean' },
        accountNameMatch: { type: 'boolean' },
        statusSuccess: { type: 'boolean' },
        dateTimeRecent: { type: 'boolean' },
        noTampering: { type: 'boolean' },
        layoutAuthentic: { type: 'boolean' },
      },
      required: [
        'amountMatch',
        'bankMatch',
        'accountNumberMatch',
        'accountNameMatch',
        'statusSuccess',
        'dateTimeRecent',
        'noTampering',
        'layoutAuthentic',
      ],
    },
    summary: {
      type: 'string',
      description:
        'Detailed 1-2 sentence forensic verification summary covering authenticity, amount, destination, status, reference, and date/time comparison.',
    },
  },
  required: ['verdict', 'confidence', 'checks', 'fraudIndicators', 'summary'],
};

const RECEIPT_SYSTEM_INSTRUCTION = `You are a strict forensic Nigerian bank transfer auditor protecting SureDeal Store against fake alerts and formed (fabricated/edited) bank receipts.
Your top priority is 100% quality verification: approve ONLY genuinely authentic, complete, unedited bank transfer receipts from real Nigerian banks or fintech apps (Moniepoint, OPay, PalmPay, Kuda, GTBank, Access, Zenith, UBA, FirstBank, Fidelity, Stanbic, Wema, Sterling, FCMB, Union, Keystone, Polaris, Providus, VFD, Rubies, FairMoney, Carbon).
Carefully inspect for "formed" or forged receipts:
- Fake receipt generator / "fake alert" templates (misaligned typography, wrong brand icons/colors, synthetic watermarks, clipped edges, uneven margins, wrong currency symbol ₦ glyph rendering, flat HTML/Canva-style boxes).
- Edited numbers or names (font weight/size/kerning mismatch, pixel halos/blur boxes/smudges around amount, account number, recipient name, date, or status, differing JPEG compression artifacts around edited text).
- Missing mandatory fields (authentic receipts show status, amount, recipient bank/account/name, sender name/bank, date & time, and a realistic transaction reference / NIP session ID).
- If ANY tampering, fabrication, fake-generator artifact, or missing critical detail is suspected, set noTampering=false and/or layoutAuthentic=false, list every concrete reason in fraudIndicators, and NEVER output verdict="match".
Always respond strictly with JSON matching the provided schema.`;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function runVisionForensicAuditWithFailover(
  ai: GoogleGenAI,
  mimeType: string,
  base64Data: string,
  prompt: string,
): Promise<{ parsed: RawAiAudit; modelUsed: string }> {
  const attempts: Array<{ model: string; thinkingLevel: 'medium' | 'high' | 'low'; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: 'medium', delayMs: 0 },
    { model: 'gemini-helium', thinkingLevel: 'high', delayMs: 500 },
    { model: 'gemini-helium', thinkingLevel: 'low', delayMs: 1200 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: attempt.model,
          system_instruction: RECEIPT_SYSTEM_INSTRUCTION,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
          generation_config: {
            thinking_level: attempt.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: RECEIPT_AUDIT_SCHEMA,
          },
          store: false,
        }),
        28000,
        `${attempt.model} receipt audit`,
      );

      const jsonText = extractJsonFromModelText(interaction.output_text);
      const parsed = JSON.parse(jsonText) as RawAiAudit;
      if (parsed && typeof parsed === 'object') {
        return { parsed, modelUsed: `${attempt.model} (${attempt.thinkingLevel})` };
      }
      throw new Error(`${attempt.model} returned empty JSON object`);
    } catch (err) {
      lastErr = err;
      console.warn(`Receipt verifier attempt failed on ${attempt.model}:`, err instanceof Error ? err.message : err);
    }
  }
  throw lastErr ?? new Error('All AI receipt verification attempts failed');
}

export async function verifyMoniepointReceiptWithAi(params: {
  receiptDataUrl: string;
  claimedAmount: number;
  expectedBank: string;
  expectedAccountNumber: string;
  expectedAccountName: string;
  existingDeposits?: ExistingDepositSnapshot[];
}): Promise<ReceiptVerificationResult> {
  const now = new Date();
  const nowIso = now.toISOString();
  const match = params.receiptDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    return {
      aiAudit: {
        verdict: 'mismatch',
        confidence: 95,
        qualityScore: 0,
        forensicFlags: ['Receipt file is not a valid base64-encoded image.'],
        inspectedAt: nowIso,
        summary: 'Invalid receipt image format rejected during 100% quality check.',
      },
      allChecksPassed: false,
    };
  }

  const mimeType = match[1];
  const base64Data = match[2];
  const receiptHash = crypto.createHash('sha256').update(base64Data).digest('hex');
  const existing = params.existingDeposits || [];

  // 1. Immediate cryptographic duplicate image check (prevents submitting the same screenshot twice)
  const duplicateImage = existing.find(
    (d) => d.receiptHash === receiptHash && d.status !== 'rejected',
  );
  if (duplicateImage) {
    const checks: ReceiptAuditChecks = {
      amountMatch: false,
      bankMatch: false,
      accountNumberMatch: false,
      accountNameMatch: false,
      statusSuccess: false,
      dateTimeRecent: false,
      noTampering: false,
      uniqueReference: false,
      layoutAuthentic: false,
      metadataClean: false,
    };
    return {
      receiptHash,
      allChecksPassed: false,
      aiAudit: {
        verdict: 'mismatch',
        confidence: 99,
        qualityScore: 0,
        forensicFlags: [
          `Duplicate screenshot matches existing deposit #${duplicateImage.id} (${duplicateImage.status}).`,
        ],
        inspectedAt: nowIso,
        checks,
        summary: `Duplicate receipt image blocked: identical screenshot was already submitted on deposit #${duplicateImage.id} (${duplicateImage.status}).`,
      },
    };
  }

  // 2. Immediate deterministic byte-level forensics (magic bytes, resolution, aspect ratio, editing/generator metadata)
  const imageForensics = inspectReceiptImageBytes(base64Data, mimeType);
  if (!imageForensics.validHeader || imageForensics.editingSignatures.length > 0) {
    const checks: ReceiptAuditChecks = {
      amountMatch: false,
      bankMatch: false,
      accountNumberMatch: false,
      accountNameMatch: false,
      statusSuccess: false,
      dateTimeRecent: false,
      noTampering: false,
      uniqueReference: true,
      layoutAuthentic: false,
      metadataClean: false,
    };
    return {
      receiptHash,
      allChecksPassed: false,
      aiAudit: {
        verdict: 'mismatch',
        confidence: 96,
        qualityScore: computeReceiptQualityScore(checks),
        forensicFlags: imageForensics.flags,
        inspectedAt: nowIso,
        checks,
        summary: `Receipt rejected by forensic integrity check: ${imageForensics.flags.join(' ')}`,
      },
    };
  }

  const ai = getAiClient();
  if (!ai) {
    return {
      receiptHash,
      allChecksPassed: false,
      aiAudit: {
        verdict: 'unavailable',
        confidence: 0,
        qualityScore: imageForensics.metadataClean ? 5 : 0,
        forensicFlags: imageForensics.flags,
        inspectedAt: nowIso,
        summary:
          'Automated verification engine is temporarily retrying; deposit queued for 24/7 automatic re-verification and Team review.',
      },
    };
  }

  const nowLagosFormatted = new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'full',
    timeStyle: 'medium',
  }).format(now);

  const prompt = `Perform a strict 100% quality forensic audit of this Nigerian bank transfer receipt image.

CURRENT SERVER REFERENCE TIME:
- Current Nigeria Time (WAT / Africa/Lagos, UTC+1): ${nowLagosFormatted}
- Current UTC ISO Timestamp: ${nowIso}

EXPECTED DEPOSIT DETAILS:
- Claimed Deposit Amount (NGN): ${params.claimedAmount}
- Expected Destination Bank: ${params.expectedBank}
- Expected Destination Account Number: ${params.expectedAccountNumber}
- Expected Destination Account Name: ${params.expectedAccountName}

IMAGE PRE-SCAN METADATA:
- Format: ${imageForensics.detectedFormat.toUpperCase()}
- Dimensions: ${imageForensics.width ?? 'unknown'}x${imageForensics.height ?? 'unknown'}
- Byte Size: ${Math.round(imageForensics.byteLength / 1024)} KB
- Pre-scan Flags: ${imageForensics.flags.length ? imageForensics.flags.join(' | ') : 'None'}

MANDATORY 10-POINT FORENSIC CHECKLIST:
1. AUTHENTICITY & ANTI-TAMPERING (noTampering): Inspect pixel edges, font family/size/weight consistency, number alignment, halos/blur patches, color shifts, and compression mismatches around Amount, Account Number, Recipient Name, Status, Date/Time, and Reference. ANY edit or fake alert overlay -> noTampering=false.
2. LAYOUT & FORMED-RECEIPT CHECK (layoutAuthentic): Verify this matches an authentic official Nigerian bank/fintech app receipt layout (proper bank logo, spacing, Naira glyph ₦, complete header/footer, no Canva/HTML mockup or generator watermarks, no missing core fields). If it looks generated/formed/synthetic/cropped -> layoutAuthentic=false.
3. TRANSFER STATUS (statusSuccess): Must explicitly display "Successful", "Completed", "Transfer Successful", or equivalent final credit status. Pending, Processing, Failed, Reversed, Scheduled, or missing status -> statusSuccess=false.
4. EXACT AMOUNT (extractedAmount & amountMatch): Extract exact principal transfer amount sent (do NOT add transfer fee unless combined). Must equal ${params.claimedAmount}.
5. DESTINATION BANK (extractedBank & bankMatch): Compare beneficiary/recipient bank printed on receipt against "${params.expectedBank}".
6. DESTINATION ACCOUNT NUMBER (extractedAccount & accountNumberMatch): Extract beneficiary account digits and match strictly against "${params.expectedAccountNumber}". Partially masked/cropped/unreadable digits -> accountNumberMatch=false.
7. DESTINATION ACCOUNT NAME (extractedAccountName & accountNameMatch): Extract beneficiary name and match strictly against "${params.expectedAccountName}".
8. DATE & TIME FRESHNESS (extractedDateTime, extractedDateTimeIso, dateTimeRecent): Convert printed date/time to ISO-8601 with +01:00 WAT offset. Missing/illegible -> false. Future (>15m ahead of ${nowLagosFormatted}) -> false & verdict="mismatch". Older than 12h -> false. Older than 48h -> verdict="mismatch".
9. SENDER & REFERENCE (extractedSenderName, extractedSenderBank, extractedReference): Extract sender name, sender bank, and FULL Transaction Reference / Session ID / NIP Reference. If fake/missing/truncated, record it in fraudIndicators.
10. FRAUD INDICATORS (fraudIndicators): List every visual anomaly, edited-looking text, missing mandatory field, or formed-receipt symptom. Only leave empty [] if the receipt is 100% genuine.

Respond strictly in JSON matching the schema.`;

  try {
    const { parsed, modelUsed } = await runVisionForensicAuditWithFailover(
      ai,
      mimeType,
      base64Data,
      prompt,
    );

    const rawVerdict: 'match' | 'uncertain' | 'mismatch' =
      parsed.verdict === 'match' || parsed.verdict === 'mismatch' || parsed.verdict === 'uncertain'
        ? parsed.verdict
        : 'uncertain';

    let verdict: 'match' | 'uncertain' | 'mismatch' = rawVerdict;
    let confidence =
      typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(100, Math.round(parsed.confidence)))
        : 50;
    const notes: string[] = [];
    const forensicFlags: string[] = [...imageForensics.flags];

    if (Array.isArray(parsed.fraudIndicators)) {
      for (const flag of parsed.fraudIndicators) {
        const cleanFlag = String(flag || '').trim();
        if (cleanFlag && !forensicFlags.includes(cleanFlag)) {
          forensicFlags.push(cleanFlag);
        }
      }
    }

    // Deterministic check #1: Exact Amount
    const amountMatch =
      typeof parsed.extractedAmount === 'number' &&
      Number.isFinite(parsed.extractedAmount) &&
      Math.abs(parsed.extractedAmount - params.claimedAmount) <= 1 &&
      parsed.checks?.amountMatch === true;
    if (!amountMatch) {
      if (typeof parsed.extractedAmount === 'number') {
        verdict = 'mismatch';
        confidence = Math.max(confidence, 94);
        notes.push(
          `Amount mismatch: receipt shows ₦${parsed.extractedAmount.toLocaleString()} vs claimed ₦${params.claimedAmount.toLocaleString()}.`,
        );
      } else {
        if (verdict === 'match') verdict = 'uncertain';
        notes.push('Transfer amount could not be read reliably.');
      }
    }

    // Deterministic check #2: Destination Account Number (strict equality)
    const acctResult = strictAccountNumberMatches(
      parsed.extractedAccount,
      params.expectedAccountNumber,
    );
    let accountNumberMatch = parsed.checks?.accountNumberMatch === true && acctResult === 'exact';
    if (acctResult === 'mismatch') {
      accountNumberMatch = false;
      verdict = 'mismatch';
      confidence = Math.max(confidence, 95);
      notes.push(
        `Destination account mismatch: receipt shows ${parsed.extractedAccount} instead of ${params.expectedAccountNumber}.`,
      );
    } else if (!accountNumberMatch) {
      if (verdict === 'match') verdict = 'uncertain';
      notes.push('Destination account number is missing, masked, or could not be verified exactly.');
    }

    // Deterministic check #3: Destination Bank
    const bankMatch =
      parsed.checks?.bankMatch === true &&
      Boolean(parsed.extractedBank && parsed.extractedBank.trim().length > 0);
    if (!bankMatch) {
      if (verdict === 'match') verdict = 'uncertain';
      notes.push(`Destination bank did not confirm as "${params.expectedBank}".`);
    }

    // Deterministic check #4: Destination Account Name (strict token check)
    const accountNameMatch =
      parsed.checks?.accountNameMatch === true &&
      strictNameTokensMatch(parsed.extractedAccountName, params.expectedAccountName);
    if (!accountNameMatch) {
      if (parsed.extractedAccountName && !strictNameTokensMatch(parsed.extractedAccountName, params.expectedAccountName)) {
        verdict = 'mismatch';
        confidence = Math.max(confidence, 90);
        notes.push(
          `Beneficiary name mismatch: receipt shows "${parsed.extractedAccountName}" instead of "${params.expectedAccountName}".`,
        );
      } else {
        if (verdict === 'match') verdict = 'uncertain';
        notes.push('Destination account name could not be matched strictly.');
      }
    }

    // Deterministic check #5: Transfer Status
    const statusText = (parsed.extractedStatus || '').toLowerCase();
    const looksFailedStatus = /(pending|processing|failed|reversed|declined|scheduled|cancelled|canceled|incomplete|draft|preview)/.test(
      statusText,
    );
    const statusSuccess = parsed.checks?.statusSuccess === true && !looksFailedStatus;
    if (!statusSuccess) {
      if (parsed.extractedStatus) {
        verdict = 'mismatch';
        confidence = Math.max(confidence, 92);
        notes.push(`Transfer status is "${parsed.extractedStatus}" (not successful).`);
      } else {
        if (verdict === 'match') verdict = 'uncertain';
        notes.push('Successful transfer status is missing or illegible.');
      }
    }

    // Deterministic check #6: Anti-tampering & Layout Authenticity (strictly default to false if omitted)
    const metadataClean = imageForensics.metadataClean;
    const layoutAuthentic = parsed.checks?.layoutAuthentic === true;
    const noTampering =
      parsed.checks?.noTampering === true &&
      metadataClean &&
      (parsed.fraudIndicators?.length ?? 0) === 0;

    if (!noTampering || !layoutAuthentic) {
      verdict = 'mismatch';
      confidence = Math.max(confidence, 92);
      if (!layoutAuthentic) {
        forensicFlags.push('Receipt layout failed official Nigerian bank template authenticity check.');
      }
      if (!noTampering && !forensicFlags.length) {
        forensicFlags.push('Possible visual tampering, editing overlay, or formed receipt detected.');
      }
      notes.push('Forged, formed, or tampered receipt indicators detected.');
    }

    // Deterministic check #7: Date & Time Freshness vs Nigeria WAT
    let dateTimeRecent = parsed.checks?.dateTimeRecent === true;
    let ageMinutes: number | undefined;
    if (parsed.extractedDateTimeIso) {
      const parsedMs = Date.parse(parsed.extractedDateTimeIso);
      if (!Number.isNaN(parsedMs)) {
        ageMinutes = Math.round((now.getTime() - parsedMs) / 60000);
        if (ageMinutes < -15) {
          dateTimeRecent = false;
          verdict = 'mismatch';
          confidence = Math.max(confidence, 96);
          notes.push(
            `Receipt timestamp (${parsed.extractedDateTime || parsed.extractedDateTimeIso}) is in the future compared to Nigeria time.`,
          );
        } else if (ageMinutes > 2880) {
          dateTimeRecent = false;
          verdict = 'mismatch';
          confidence = Math.max(confidence, 92);
          notes.push(
            `Receipt is too old (${Math.round(ageMinutes / 60)}h ago vs current Nigeria time).`,
          );
        } else if (ageMinutes > 720) {
          dateTimeRecent = false;
          if (verdict === 'match') verdict = 'uncertain';
          notes.push(
            `Receipt is ${Math.round(ageMinutes / 60)}h old (over 12h auto-approval window); routed to Team review.`,
          );
        } else {
          dateTimeRecent = true;
        }
      } else {
        dateTimeRecent = false;
        if (verdict === 'match') verdict = 'uncertain';
        notes.push('Receipt timestamp could not be parsed cleanly.');
      }
    } else {
      dateTimeRecent = false;
      if (verdict === 'match') verdict = 'uncertain';
      notes.push('Receipt date & time is missing or illegible.');
    }

    // Deterministic check #8: Unique & Valid Reference / Session ID + Replay Guard
    const cleanRef = (parsed.extractedReference || '').trim();
    const refValidity = isValidBankReferenceFormat(cleanRef);
    const normRef = cleanRef.toLowerCase();
    const duplicateRef =
      normRef.length >= 6
        ? existing.find(
            (d) =>
              d.status !== 'rejected' &&
              d.reference &&
              d.reference.trim().toLowerCase() === normRef,
          )
        : undefined;

    const nearDuplicate =
      !duplicateRef &&
      parsed.extractedSenderName &&
      existing.find((d) => {
        if (d.status === 'rejected') return false;
        if (Math.abs(d.amount - params.claimedAmount) > 1) return false;
        if (!d.senderName) return false;
        const ageDiffMin = Math.abs(now.getTime() - Date.parse(d.createdAt)) / 60000;
        return (
          ageDiffMin <= 5 &&
          strictNameTokensMatch(parsed.extractedSenderName, d.senderName)
        );
      });

    const uniqueReference = refValidity.valid && !duplicateRef && !nearDuplicate;
    if (!refValidity.valid && refValidity.reason) {
      if (verdict === 'match') verdict = 'uncertain';
      forensicFlags.push(refValidity.reason);
      notes.push(refValidity.reason);
    }
    if (duplicateRef) {
      verdict = 'mismatch';
      confidence = 99;
      notes.push(
        `Duplicate bank reference "${cleanRef}" was already used on deposit #${duplicateRef.id}.`,
      );
    } else if (nearDuplicate) {
      if (verdict === 'match') verdict = 'uncertain';
      notes.push(
        `Possible replay: similar ₦${params.claimedAmount.toLocaleString()} transfer from same sender submitted within 5 minutes (#${nearDuplicate.id}).`,
      );
    }

    const checks: ReceiptAuditChecks = {
      amountMatch,
      bankMatch,
      accountNumberMatch,
      accountNameMatch,
      statusSuccess,
      dateTimeRecent,
      noTampering,
      uniqueReference,
      layoutAuthentic,
      metadataClean,
    };

    const qualityScore = computeReceiptQualityScore(checks);
    const allChecksPassed = qualityScore === 100 && forensicFlags.length === 0;

    if (!allChecksPassed && verdict === 'match') {
      verdict = 'uncertain';
    }

    const baseSummary = parsed.summary || 'Team receipt quality inspection completed.';
    const finalSummary =
      notes.length > 0
        ? `${baseSummary} Quality: ${qualityScore}%. Checks: ${notes.join(' ')}`
        : `${baseSummary} Quality Score: ${qualityScore}%.`;

    return {
      receiptHash,
      allChecksPassed,
      aiAudit: {
        verdict,
        confidence,
        qualityScore,
        forensicFlags: forensicFlags.length > 0 ? forensicFlags : undefined,
        modelUsed,
        extractedAmount:
          typeof parsed.extractedAmount === 'number' ? parsed.extractedAmount : undefined,
        extractedBank: parsed.extractedBank,
        extractedAccount: parsed.extractedAccount,
        extractedAccountName: parsed.extractedAccountName,
        extractedSenderName: parsed.extractedSenderName,
        extractedSenderBank: parsed.extractedSenderBank,
        extractedDateTime: parsed.extractedDateTime,
        extractedDateTimeIso: parsed.extractedDateTimeIso,
        extractedReference: cleanRef || undefined,
        extractedStatus: parsed.extractedStatus,
        ageMinutes,
        checks,
        inspectedAt: nowIso,
        summary: finalSummary,
      },
    };
  } catch (err) {
    console.error('Gemini receipt verification failover exhausted:', err);
    return {
      receiptHash,
      allChecksPassed: false,
      aiAudit: {
        verdict: 'unavailable',
        confidence: 0,
        qualityScore: imageForensics.metadataClean ? 5 : 0,
        forensicFlags: imageForensics.flags.length ? imageForensics.flags : undefined,
        inspectedAt: nowIso,
        summary:
          'Automated verification engine is retrying; deposit queued for 24/7 automatic re-verification and Team review.',
      },
    };
  }
}

export interface CustomSectionStarterProduct {
  title: string;
  shortSpec: string;
  description: string;
  buyWarning: string;
  buyWarningLevel: 'serious' | 'info';
  price: number;
  stock: number;
  credentialTemplate: string;
}

export interface CustomSectionSetupResult {
  refinedDescription: string;
  badgeTag: string;
  accentColor: string;
  recommendedIcon: string;
  defaultBuyWarning: string;
  defaultBuyWarningLevel: 'serious' | 'info';
  aiNotes: string;
  starterProducts: CustomSectionStarterProduct[];
  source: 'gemini' | 'fallback';
}

function buildFallbackSectionSetup(params: {
  name: string;
  description?: string;
  currencySymbol?: string;
}): CustomSectionSetupResult {
  const cleanName = params.name.trim() || 'Digital Suite';
  const cleanDesc =
    (params.description || '').trim() ||
    `Verified ${cleanName} products with instant automated Vault delivery.`;
  const lower = `${cleanName} ${cleanDesc}`.toLowerCase();
  const isSerious =
    /account|proxy|vpn|bank|kyc|login|2fa|stripe|paypal|fb|facebook|tiktok/.test(lower);
  const accentColor = /vpn|proxy|security|cloud/.test(lower)
    ? '#0EA5E9'
    : /stream|music|video|youtube|netflix/.test(lower)
      ? '#E11D48'
      : /ai|bot|gpt|claude|tool/.test(lower)
        ? '#7C3AED'
        : '#2563EB';
  const recommendedIcon = /ai|bot|gpt/.test(lower)
    ? 'Sparkles'
    : /stream|video|music/.test(lower)
      ? 'Play'
      : /vpn|proxy/.test(lower)
        ? 'Shield'
        : 'Layers';

  return {
    refinedDescription: cleanDesc,
    badgeTag: 'NEW',
    accentColor,
    recommendedIcon,
    defaultBuyWarning: isSerious
      ? `Important Notice: Ensure you follow the recommended IP/VPN setup before logging into ${cleanName} credentials. Vault deliveries cannot be refunded after reveal.`
      : `Delivery Info: Your ${cleanName} access details are delivered immediately to your Vault after checkout confirmation.`,
    defaultBuyWarningLevel: isSerious ? 'serious' : 'info',
    aiNotes: 'Configured with SureDeal Section Architect template.',
    starterProducts: [
      {
        title: `${cleanName} — Starter Access`,
        shortSpec: 'Instant Vault Delivery · Verified Quality',
        description: `Ready-to-use ${cleanName} starter package delivered directly inside your SureDeal Vault immediately after purchase.`,
        buyWarning: isSerious
          ? 'Use clean residential IP and review login instructions before first sign-in.'
          : 'Credentials appear automatically in your Vault once payment succeeds.',
        buyWarningLevel: isSerious ? 'serious' : 'info',
        price: 3500,
        stock: 20,
        credentialTemplate: 'ACCESS-{{KEY4}}-{{RAND4}}',
      },
      {
        title: `${cleanName} — Pro Bundle`,
        shortSpec: 'Priority Fulfillment · 30-Day Replacement Cover',
        description: `Higher-capacity ${cleanName} package built for teams, creators, and heavy daily operations.`,
        buyWarning: isSerious
          ? 'Save your 2FA backup key immediately after opening the Vault card.'
          : 'Includes priority replacement coverage for valid issues reported within 24h.',
        buyWarningLevel: isSerious ? 'serious' : 'info',
        price: 7500,
        stock: 15,
        credentialTemplate: 'PRO-{{KEY4}}-{{KEY4}}',
      },
    ],
    source: 'fallback',
  };
}

export async function generateCustomSectionSetupWithAi(params: {
  name: string;
  description?: string;
  goal?: string;
  currencySymbol?: string;
}): Promise<CustomSectionSetupResult> {
  const fallback = buildFallbackSectionSetup(params);
  const ai = getAiClient();
  if (!ai) {
    return fallback;
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are an e-commerce merchandiser for SureDeal Store (a Nigerian digital products platform priced in Naira ₦).
An admin is creating a custom storefront navigation section:
- Section Name: ${params.name}
- Admin Short Description: ${params.description || '(none provided)'}
- Merchandising Goal / Notes: ${params.goal || 'Fast setup with clean copy and realistic starter SKUs'}

Generate:
1. refinedDescription: crisp 1-sentence storefront subtitle (max 140 chars).
2. badgeTag: short 1-word uppercase pill label like NEW, HOT, PRO, or VIP (max 6 chars).
3. accentColor: hex color (#RRGGBB) fitting this niche cleanly.
4. recommendedIcon: one of Layers, Sparkles, Shield, Play, KeyRound, Globe.
5. defaultBuyWarning: helpful buyer notice shown before checkout.
6. defaultBuyWarningLevel: "serious" (for login/account/proxy risk notices needing amber caution) or "info" (for general activation/delivery instructions in blue).
7. aiNotes: brief 1-sentence admin merchandising tip.
8. starterProducts: 2 realistic starter products with title, shortSpec, description, buyWarning, buyWarningLevel ("serious" or "info"), price (number in NGN between 1500 and 35000), stock (number 10-50), credentialTemplate (e.g. "Login: user{{RAND4}}@mail.com | Password: Pass{{KEY4}}! | 2FA: {{KEY4}}").`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            refinedDescription: { type: Type.STRING },
            badgeTag: { type: Type.STRING },
            accentColor: { type: Type.STRING },
            recommendedIcon: { type: Type.STRING },
            defaultBuyWarning: { type: Type.STRING },
            defaultBuyWarningLevel: { type: Type.STRING },
            aiNotes: { type: Type.STRING },
            starterProducts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  shortSpec: { type: Type.STRING },
                  description: { type: Type.STRING },
                  buyWarning: { type: Type.STRING },
                  buyWarningLevel: { type: Type.STRING },
                  price: { type: Type.NUMBER },
                  stock: { type: Type.NUMBER },
                  credentialTemplate: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<CustomSectionSetupResult>;
    const starterProducts = Array.isArray(parsed.starterProducts) && parsed.starterProducts.length > 0
      ? parsed.starterProducts.slice(0, 4).map((p, i) => ({
          title: String(p.title || `${params.name} Item #${i + 1}`).slice(0, 80),
          shortSpec: String(p.shortSpec || 'Instant Vault Delivery').slice(0, 90),
          description: String(p.description || fallback.refinedDescription).slice(0, 350),
          buyWarning: String(p.buyWarning || fallback.defaultBuyWarning).slice(0, 300),
          buyWarningLevel: (p.buyWarningLevel === 'info' ? 'info' : 'serious') as 'serious' | 'info',
          price: Number.isFinite(Number(p.price)) && Number(p.price) > 0 ? Number(p.price) : 3500,
          stock: Number.isFinite(Number(p.stock)) && Number(p.stock) >= 0 ? Number(p.stock) : 20,
          credentialTemplate: String(p.credentialTemplate || 'ACCESS-{{KEY4}}-{{RAND4}}').slice(0, 140),
        }))
      : fallback.starterProducts;

    return {
      refinedDescription: String(parsed.refinedDescription || fallback.refinedDescription).slice(0, 180),
      badgeTag: String(parsed.badgeTag || 'NEW').toUpperCase().slice(0, 8),
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(parsed.accentColor || ''))
        ? String(parsed.accentColor).toUpperCase()
        : fallback.accentColor,
      recommendedIcon: String(parsed.recommendedIcon || fallback.recommendedIcon),
      defaultBuyWarning: String(parsed.defaultBuyWarning || fallback.defaultBuyWarning).slice(0, 320),
      defaultBuyWarningLevel: parsed.defaultBuyWarningLevel === 'info' ? 'info' : 'serious',
      aiNotes: String(parsed.aiNotes || 'Generated by AI Section Architect.'),
      starterProducts,
      source: 'gemini',
    };
  } catch (err) {
    console.error('AI section architect error:', err);
    return fallback;
  }
}

export async function chatWithAiSectionDesigner(params: {
  message: string;
  history: AiSectionChatTurn[];
  currentDraft?: Partial<AiSectionDraft> | null;
  currencySymbol?: string;
}): Promise<AiSectionChatResponse> {
  const ai = getAiClient();
  if (!ai) {
    return buildSmartSectionTemplateResponse({
      message: params.message,
      currentDraft: params.currentDraft,
    });
  }

  const symbol = params.currencySymbol || '₦';
  const safeHistory = (Array.isArray(params.history) ? params.history : [])
    .slice(-12)
    .map((m) => ({
      role: m.role === 'assistant' ? 'Admin-AI' : 'Admin',
      content: String(m.content || '').slice(0, 1200),
    }));

  const currentSnapshot = params.currentDraft
    ? JSON.stringify(sanitizeSectionDraft(params.currentDraft as Record<string, unknown>))
    : 'null (brand new section — design from scratch)';

  const prompt = [
    `Store currency: ${symbol} (NGN).`,
    `Current section draft:\n${currentSnapshot}`,
    safeHistory.length > 0
      ? `Recent conversation:\n${safeHistory.map((h) => `${h.role}: ${h.content}`).join('\n')}`
      : 'Recent conversation: (first message)',
    `Admin request:\n${params.message.trim().slice(0, 2000)}`,
    'Return JSON with "reply" and the full updated "draft" object.',
  ].join('\n\n');

  const models = [
    { name: 'gemini-helium', thinkingLevel: 'low' as const },
    { name: 'gemini-4-hydrogen', thinkingLevel: 'low' as const },
  ];

  let lastErr: unknown;
  for (const modelCfg of models) {
    try {
      const interaction = await ai.interactions.create({
        model: modelCfg.name,
        input: prompt,
        system_instruction: AI_SECTION_BUILDER_SYSTEM_INSTRUCTION,
        generation_config: {
          thinking_level: modelCfg.thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: AI_SECTION_CHAT_RESPONSE_SCHEMA,
        },
        store: false,
      });

      const rawText = (interaction.output_text || '').trim();
      const jsonText = extractJsonFromModelText(rawText) || rawText;
      const parsed = JSON.parse(jsonText) as {
        reply?: unknown;
        draft?: Record<string, unknown>;
      };

      if (!parsed || typeof parsed !== 'object' || !parsed.draft || typeof parsed.draft !== 'object') {
        throw new Error('AI returned an incomplete section design payload.');
      }

      const sanitizedDraft = sanitizeSectionDraft(parsed.draft, params.currentDraft || undefined);
      const reply = String(
        parsed.reply ||
          `I updated the "${sanitizedDraft.name}" section with ${sanitizedDraft.products.length} item(s). Review the live preview and click Save to publish!`,
      )
        .trim()
        .slice(0, 900);

      return {
        reply,
        draft: sanitizedDraft,
        modelUsed: modelCfg.name,
      };
    } catch (err) {
      lastErr = err;
      console.error(`AI section designer error (${modelCfg.name}):`, err);
    }
  }

  throw lastErr instanceof Error
    ? new Error(`AI Section Designer failed: ${lastErr.message}`)
    : new Error('AI Section Designer failed to respond. Please try again.');
}


