import type { ReceiptAiAudit, ReceiptAuditChecks } from '../src/types.ts';
import {
  computeReceiptQualityScore,
  extractJsonFromModelText,
  inspectReceiptImageBytes,
  isValidBankReferenceFormat,
  strictAccountNumberMatches,
  strictNameTokensMatch,
} from '../shared/receiptForensics.ts';
import { sha256Hex } from './crypto.ts';
import {
  AI_SECTION_BUILDER_SYSTEM_INSTRUCTION,
  buildSmartSectionTemplateResponse,
  sanitizeSectionDraft,
  type AiSectionChatResponse,
  type AiSectionChatTurn,
  type AiSectionDraft,
} from '../shared/aiSectionBuilder.ts';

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

const WORKER_SYSTEM_INSTRUCTION = `You are a strict forensic Nigerian bank transfer auditor protecting SureDeal Store against fake alerts and formed (fabricated/edited) bank receipts.
Approve ONLY genuinely authentic, complete, unedited bank transfer receipts from real Nigerian banks or fintech apps (Moniepoint, OPay, PalmPay, Kuda, GTBank, Access, Zenith, UBA, FirstBank, Fidelity, Stanbic, Wema, Sterling, FCMB, Union, Keystone, Polaris, Providus, VFD, Rubies, FairMoney, Carbon).
Inspect carefully for formed/forged receipts: fake receipt generator templates, Canva/HTML mockups, mismatched font sizes/weights, pixel halos/blur patches around numbers/names/dates/status, wrong ₦ glyph, cropped edges, missing mandatory fields, or non-receipt images.
If ANY tampering or fabrication is suspected, set noTampering=false and/or layoutAuthentic=false, list every concrete reason in fraudIndicators, and NEVER output verdict="match".`;

async function callWorkerGeminiFailover(
  apiKey: string,
  mimeType: string,
  base64Data: string,
  prompt: string,
): Promise<{ parsed: RawAiAudit; modelUsed: string }> {
  const models = [
    { name: 'gemini-4-hydrogen', delayMs: 0 },
    { name: 'gemini-helium', delayMs: 400 },
    { name: 'gemini-3.5-flash-lite', delayMs: 900 },
  ];

  let lastErr: unknown;
  for (const m of models) {
    if (m.delayMs > 0) {
      await new Promise((r) => setTimeout(r, m.delayMs));
    }
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      let resp: Response;
      try {
        resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'aistudio-build',
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: WORKER_SYSTEM_INSTRUCTION }],
            },
            contents: [
              {
                parts: [
                  {
                    inlineData: {
                      mimeType,
                      data: base64Data,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'OBJECT',
                properties: {
                  verdict: { type: 'STRING' },
                  confidence: { type: 'NUMBER' },
                  extractedAmount: { type: 'NUMBER' },
                  extractedBank: { type: 'STRING' },
                  extractedAccount: { type: 'STRING' },
                  extractedAccountName: { type: 'STRING' },
                  extractedSenderName: { type: 'STRING' },
                  extractedSenderBank: { type: 'STRING' },
                  extractedDateTime: { type: 'STRING' },
                  extractedDateTimeIso: { type: 'STRING' },
                  extractedReference: { type: 'STRING' },
                  extractedStatus: { type: 'STRING' },
                  fraudIndicators: {
                    type: 'ARRAY',
                    items: { type: 'STRING' },
                  },
                  checks: {
                    type: 'OBJECT',
                    properties: {
                      amountMatch: { type: 'BOOLEAN' },
                      bankMatch: { type: 'BOOLEAN' },
                      accountNumberMatch: { type: 'BOOLEAN' },
                      accountNameMatch: { type: 'BOOLEAN' },
                      statusSuccess: { type: 'BOOLEAN' },
                      dateTimeRecent: { type: 'BOOLEAN' },
                      noTampering: { type: 'BOOLEAN' },
                      layoutAuthentic: { type: 'BOOLEAN' },
                    },
                  },
                  summary: { type: 'STRING' },
                },
              },
            },
          }),
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!resp.ok) {
        throw new Error(`Gemini ${m.name} HTTP ${resp.status}`);
      }

      const payload = (await resp.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string }>;
          };
        }>;
      };
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      const parsed = JSON.parse(extractJsonFromModelText(rawText)) as RawAiAudit;
      if (parsed && typeof parsed === 'object') {
        return { parsed, modelUsed: m.name };
      }
      throw new Error(`Gemini ${m.name} returned empty JSON`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('All worker AI receipt verification models failed');
}

export async function verifyMoniepointReceiptWithAiWeb(params: {
  receiptDataUrl: string;
  claimedAmount: number;
  expectedBank: string;
  expectedAccountNumber: string;
  expectedAccountName: string;
  existingDeposits?: ExistingDepositSnapshot[];
  geminiApiKey?: string;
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
  const receiptHash = await sha256Hex(base64Data);
  const existing = params.existingDeposits || [];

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

  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.length < 10) {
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

  const nowLagosFormatted = new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'full',
    timeStyle: 'medium',
  }).format(now);

  try {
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

CHECKLIST:
1. noTampering: Check for photoshopped/overlaid text, mismatched font sizes/colors, blur patches, halos, or fake alert overlays.
2. layoutAuthentic: Verify official Nigerian bank receipt layout (no fake generator templates, Canva/HTML mockups, or missing core fields).
3. statusSuccess: Must explicitly show Successful/Completed. Pending/Processing/Failed/Reversed -> false.
4. amountMatch & extractedAmount: Must equal ${params.claimedAmount}.
5. bankMatch & extractedBank: Compare destination bank against "${params.expectedBank}".
6. accountNumberMatch & extractedAccount: Strictly match "${params.expectedAccountNumber}".
7. accountNameMatch & extractedAccountName: Strictly match "${params.expectedAccountName}".
8. dateTimeRecent, extractedDateTime, extractedDateTimeIso (+01:00 WAT): Future (>15m ahead) or >48h old -> verdict="mismatch". >12h old -> false.
9. extractedSenderName, extractedSenderBank, extractedReference (full transaction ref / NIP session ID).
10. fraudIndicators: Array of every forgery/formed-receipt indicator found ([] only if 100% genuine).

Respond strictly in JSON.`;

    const { parsed, modelUsed } = await callWorkerGeminiFailover(
      apiKey,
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

    const bankMatch =
      parsed.checks?.bankMatch === true &&
      Boolean(parsed.extractedBank && parsed.extractedBank.trim().length > 0);
    if (!bankMatch) {
      if (verdict === 'match') verdict = 'uncertain';
      notes.push(`Destination bank did not confirm as "${params.expectedBank}".`);
    }

    const accountNameMatch =
      parsed.checks?.accountNameMatch === true &&
      strictNameTokensMatch(parsed.extractedAccountName, params.expectedAccountName);
    if (!accountNameMatch) {
      if (
        parsed.extractedAccountName &&
        !strictNameTokensMatch(parsed.extractedAccountName, params.expectedAccountName)
      ) {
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
          notes.push(`Receipt is too old (${Math.round(ageMinutes / 60)}h ago vs current time).`);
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
    console.error('Worker Gemini receipt verification failover exhausted:', err);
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

export async function generateCustomSectionSetupWithAiWeb(params: {
  name: string;
  description?: string;
  goal?: string;
  geminiApiKey?: string;
}): Promise<CustomSectionSetupResult> {
  const fallback = buildFallbackSectionSetup(params);
  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.length < 10) {
    return fallback;
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=${encodeURIComponent(apiKey)}`;
    const prompt = `You are an e-commerce merchandiser for SureDeal Store (a Nigerian digital products platform priced in Naira ₦).
An admin is creating a custom storefront navigation section:
- Section Name: ${params.name}
- Admin Short Description: ${params.description || '(none provided)'}
- Merchandising Goal / Notes: ${params.goal || 'Fast setup with clean copy and realistic starter SKUs'}

Return JSON with refinedDescription, badgeTag (max 6 chars uppercase), accentColor (#RRGGBB), recommendedIcon (Layers|Sparkles|Shield|Play|KeyRound|Globe), defaultBuyWarning, defaultBuyWarningLevel (serious|info), aiNotes, and starterProducts (2 items with title, shortSpec, description, buyWarning, buyWarningLevel, price, stock, credentialTemplate).`;

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              refinedDescription: { type: 'STRING' },
              badgeTag: { type: 'STRING' },
              accentColor: { type: 'STRING' },
              recommendedIcon: { type: 'STRING' },
              defaultBuyWarning: { type: 'STRING' },
              defaultBuyWarningLevel: { type: 'STRING' },
              aiNotes: { type: 'STRING' },
              starterProducts: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    title: { type: 'STRING' },
                    shortSpec: { type: 'STRING' },
                    description: { type: 'STRING' },
                    buyWarning: { type: 'STRING' },
                    buyWarningLevel: { type: 'STRING' },
                    price: { type: 'NUMBER' },
                    stock: { type: 'NUMBER' },
                    credentialTemplate: { type: 'STRING' },
                  },
                },
              },
            },
          },
        },
      }),
    });

    if (!resp.ok) {
      throw new Error(`Gemini HTTP ${resp.status}`);
    }

    const payload = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText.trim()) as Partial<CustomSectionSetupResult>;

    const starterProducts =
      Array.isArray(parsed.starterProducts) && parsed.starterProducts.length > 0
        ? parsed.starterProducts.slice(0, 4).map((p, i) => ({
            title: String(p.title || `${params.name} Item #${i + 1}`).slice(0, 80),
            shortSpec: String(p.shortSpec || 'Instant Vault Delivery').slice(0, 90),
            description: String(p.description || fallback.refinedDescription).slice(0, 350),
            buyWarning: String(p.buyWarning || fallback.defaultBuyWarning).slice(0, 300),
            buyWarningLevel: (p.buyWarningLevel === 'info' ? 'info' : 'serious') as
              | 'serious'
              | 'info',
            price: Number.isFinite(Number(p.price)) && Number(p.price) > 0 ? Number(p.price) : 3500,
            stock: Number.isFinite(Number(p.stock)) && Number(p.stock) >= 0 ? Number(p.stock) : 20,
            credentialTemplate: String(p.credentialTemplate || 'ACCESS-{{KEY4}}-{{RAND4}}').slice(
              0,
              140,
            ),
          }))
        : fallback.starterProducts;

    return {
      refinedDescription: String(parsed.refinedDescription || fallback.refinedDescription).slice(
        0,
        180,
      ),
      badgeTag: String(parsed.badgeTag || 'NEW').toUpperCase().slice(0, 8),
      accentColor: /^#[0-9a-fA-F]{6}$/.test(String(parsed.accentColor || ''))
        ? String(parsed.accentColor).toUpperCase()
        : fallback.accentColor,
      recommendedIcon: String(parsed.recommendedIcon || fallback.recommendedIcon),
      defaultBuyWarning: String(parsed.defaultBuyWarning || fallback.defaultBuyWarning).slice(
        0,
        320,
      ),
      defaultBuyWarningLevel: parsed.defaultBuyWarningLevel === 'info' ? 'info' : 'serious',
      aiNotes: String(parsed.aiNotes || 'Generated by AI Section Architect.'),
      starterProducts,
      source: 'gemini',
    };
  } catch (err) {
    console.error('Worker AI section architect error:', err);
    return fallback;
  }
}

export async function chatWithAiSectionDesignerWeb(params: {
  message: string;
  history: AiSectionChatTurn[];
  currentDraft?: Partial<AiSectionDraft> | null;
  currencySymbol?: string;
  geminiApiKey?: string;
}): Promise<AiSectionChatResponse> {
  const apiKey = (params.geminiApiKey || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.length < 10) {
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
    'Return strict JSON with exactly two keys: "reply" (short designer explanation) and "draft" (complete section object with name, icon, description, badgeTag, accentColor, heroBadge, heroSubtitle, layoutStyle, gradientFrom, gradientTo, ctaLabel, sectionNotice, highlights, infoBlocks, categories, defaultBuyWarning, defaultBuyWarningLevel, aiNotes, active, products).',
  ].join('\n\n');

  const models = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let lastErr: unknown;

  for (const modelName of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 28000);
      let resp: Response;
      try {
        resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'aistudio-build',
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: AI_SECTION_BUILDER_SYSTEM_INSTRUCTION }],
            },
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
            },
          }),
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 200)}`);
      }

      const payload = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const jsonText = extractJsonFromModelText(rawText) || rawText.trim();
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
        modelUsed: modelName,
      };
    } catch (err) {
      lastErr = err;
      console.error(`Worker AI section designer error (${modelName}):`, err);
    }
  }

  throw lastErr instanceof Error
    ? new Error(`AI Section Designer failed: ${lastErr.message}`)
    : new Error('AI Section Designer failed to respond. Please try again.');
}


