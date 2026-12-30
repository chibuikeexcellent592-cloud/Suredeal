import type { DatabaseState, StoredUser } from '../shared/dbTypes.ts';
import {
  createInitialDatabaseState,
  getLatestStockTutorials,
  HEAD_ADMIN_DEFAULT_PASSWORD,
  HEAD_ADMIN_EMAIL,
  HEAD_ADMIN_NAME,
  HEAD_ADMIN_REFERRAL_CODE,
  mergeParsedDatabaseState,
} from '../shared/initialData.ts';
import { applyFlashSaleDiscount } from '../shared/pricing.ts';
import type {
  AccountingRecord,
  AdminAlert,
  AdminFeatureTab,
  BoostingService,
  CustomSection,
  CustomSectionProduct,
  MarketplaceListing,
  PlatformSettings,
  PromoCode,
  PublicUser,
  SmsCountry,
  SmsService,
} from '../src/types.ts';
import {
  chatWithAiSectionDesignerWeb,
  generateCustomSectionSetupWithAiWeb,
  verifyMoniepointReceiptWithAiWeb,
} from './ai.ts';
import {
  sanitizeAppearance,
  sanitizeBlockOrder,
  sanitizeCategories,
  sanitizeHexColor,
  sanitizeHiddenBlocks,
  sanitizeHighlights,
  sanitizeInfoBlocks,
  sanitizeLayoutStyle,
  sanitizeSectionIcon,
} from '../shared/aiSectionBuilder.ts';
import {
  sanitizeChangelogItems,
  sanitizePinnedInfos,
} from '../shared/sectionPins.ts';
import {
  sanitizeCustomPopups,
  sanitizeSectionExtraTexts,
} from '../shared/popupsAndTexts.ts';
import {
  resolvePaymentMethodsConfig,
  sanitizePaymentLinkUrl,
} from '../shared/paymentMethods.ts';
import {
  buildPaymonetraLinkWithAmount,
  buildPaymonetraRedirectUrl,
  getPaymonetraKeyMode,
  isPaymonetraExpiredStatus,
  isPaymonetraFailedStatus,
  isPaymonetraPaidStatus,
  normalizePaymonetraPayload,
  PAYMONETRA_API_BASE,
  safeHexEqual,
  type PaymonetraMode,
} from '../shared/paymonetra.ts';
import {
  callManesms,
  convertManesmsUsdToNgn,
  parseManesmsActiveActivations,
  parseManesmsBalance,
  parseManesmsCountries,
  parseManesmsPricesV1Fallback,
  parseManesmsPricesV2,
  parseManesmsServices,
  parseManesmsStatusResponse,
  rentManesmsNumber,
  resolveManesmsCountry,
  resolveManesmsPricingConfig,
  resolveManesmsServiceCode,
  translateManesmsError,
  verifyManesmsWebhookSignature,
  type ManesmsCountry,
  type ManesmsService,
} from '../shared/manesms.ts';

let maneCatalogCacheWorker: {
  at: number;
  countries: ManesmsCountry[];
  services: ManesmsService[];
} | null = null;
import {
  base64ToBytes,
  buildCredentialFromTemplateWeb,
  hashPasswordWeb,
  hexToBytes,
  makeId,
  randomHex,
  sha256Hex,
  signTokenWeb,
  timingSafeEqualBytes,
  verifyPasswordWeb,
  verifyTokenWeb,
} from './crypto.ts';
import { sendTransactionalEmailWeb, sendVerificationCodeEmailWeb } from './mailer.ts';

export interface SqlStorageCursor {
  toArray(): Array<Record<string, unknown>>;
}

export interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): SqlStorageCursor;
}

export interface DurableObjectStorageLike {
  sql: SqlStorage;
  setAlarm(scheduledTime: number | Date): Promise<void> | void;
  getAlarm(): Promise<number | null>;
}

export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerEnv {
  ASSETS: {
    fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
  };
  STORE_DO?: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(input: Request | string, init?: RequestInit): Promise<Response> };
  };
  API_ORIGIN?: string;
  SESSION_SECRET?: string;
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  SMTP_FROM?: string;
  GOOGLE_CLIENT_ID?: string;
  CORS_ORIGIN?: string;
  PAYMONETRA_SECRET_KEY?: string;
  PAYMONETRA_WEBHOOK_SECRET?: string;
  PAYMONETRA_PUBLIC_KEY?: string;
  MANESMS_API_KEY?: string;
  MANESMS_WEBHOOK_SECRET?: string;
}

const DELEGATABLE_ADMIN_TABS: AdminFeatureTab[] = [
  'overview',
  'power_suite',
  'revenue',
  'live',
  'users',
  'orders',
  'paymonetra_payments',
  'sms_numbers',
  'accounting',
  'catalog',
  'cms',
  'ai_sections',
  'pinned_info',
  'popups_texts',
  'copy',
  'promos',
  'notifications',
  'tutorials',
  'support',
  'audit',
  'settings',
];

const OTP_EXPIRES_IN_MINUTES = 10;
const OTP_EXPIRES_MS = OTP_EXPIRES_IN_MINUTES * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_VERIFY_ATTEMPTS = 5;
const OTP_MAX_RESENDS = 5;

function generateSixDigitCodeWeb(): string {
  const buf = new Uint32Array(1);
  const limit = 4294800000; // Largest multiple of 900000 below 2^32 (rejection sampling removes bias)
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return String(100000 + (buf[0] % 900000));
    }
  }
}

function safeEqualStringsWeb(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqualBytes(ba, bb);
}

function escapeHtmlWeb(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATE_KEYS: Array<keyof DatabaseState> = [
  'settings',
  'users',
  'pendingSignups',
  'smsCountries',
  'smsServices',
  'smsPool',
  'smsOrders',
  'boostingServices',
  'boostingOrders',
  'marketplaceCategories',
  'marketplaceListings',
  'vaultItems',
  'customSections',
  'transactions',
  'accountingRecords',
  'visitorStats',
  'notifications',
  'emailLogs',
  'tutorials',
  'tickets',
  'adminAlerts',
  'adminPhoneAlerts',
  'promoCodes',
  'auditLogs',
];

const CHUNK_CHAR_LIMIT = 450_000;
const UPLOAD_CHUNK_BYTES = 512 * 1024;

function toPublicUser(user: StoredUser): PublicUser {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}

function reorderByIds<T extends { id: string }>(items: T[], orderedIds: string[]): T[] {
  const rank = new Map<string, number>();
  orderedIds.forEach((id, idx) => rank.set(id, idx));
  return [...items].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });
}

function getCorsHeaders(request: Request, env: WorkerEnv): Record<string, string> {
  const allowedOrigins = (env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const reqOrigin = request.headers.get('origin') || '';
  const headers: Record<string, string> = {
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers':
      'Content-Type, Authorization, X-Requested-With, X-Paymonetra-Signature, X-Paymonetra-Event, X-Paymonetra-Delivery',
    'access-control-max-age': '86400',
  };
  if (allowedOrigins.length === 0) {
    headers['access-control-allow-origin'] = '*';
  } else if (reqOrigin && allowedOrigins.includes(reqOrigin)) {
    headers['access-control-allow-origin'] = reqOrigin;
    headers.vary = 'Origin';
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  request: Request,
  env: WorkerEnv,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...getCorsHeaders(request, env),
    },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    throw new Error('INVALID_JSON_BODY');
  }
}

export class SureDealStoreDO {
  private ctx: DurableObjectStateLike;
  private env: WorkerEnv;
  private state: DatabaseState | null = null;
  private sessionSecret: string | null = null;
  private initPromise: Promise<void> | null = null;
  private rateBuckets = new Map<string, number[]>();

  constructor(ctx: DurableObjectStateLike, env: WorkerEnv) {
    this.ctx = ctx;
    this.env = env;
  }

  private checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (this.rateBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      this.rateBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    this.rateBuckets.set(key, recent);
    if (this.rateBuckets.size > 500) {
      for (const [k, list] of this.rateBuckets.entries()) {
        const alive = list.filter((ts) => ts > cutoff);
        if (alive.length === 0) this.rateBuckets.delete(k);
        else this.rateBuckets.set(k, alive);
      }
    }
    return true;
  }

  private ensureSchema(): void {
    const sql = this.ctx.storage.sql;
    sql.exec(
      'CREATE TABLE IF NOT EXISTS kv_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS kv_chunks (key TEXT NOT NULL, idx INTEGER NOT NULL, chunk TEXT NOT NULL, PRIMARY KEY (key, idx))',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS uploads_meta (name TEXT PRIMARY KEY, mime TEXT NOT NULL, chunks INTEGER NOT NULL)',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS uploads_chunks (name TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (name, idx))',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS paymonetra_credits (reference TEXT PRIMARY KEY, tx_id TEXT NOT NULL, user_id TEXT NOT NULL, amount REAL NOT NULL, mode TEXT NOT NULL, credited_at TEXT NOT NULL)',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS paymonetra_webhook_log (delivery_key TEXT PRIMARY KEY, event_name TEXT NOT NULL, reference TEXT NOT NULL, received_at TEXT NOT NULL)',
    );
  }

  private hasPaymonetraCredit(reference: string): boolean {
    const ref = String(reference || '').trim();
    if (!ref) return false;
    const rows = this.ctx.storage.sql
      .exec('SELECT reference FROM paymonetra_credits WHERE reference = ? LIMIT 1', ref)
      .toArray();
    return rows.length > 0;
  }

  private claimPaymonetraCredit(
    reference: string,
    txId: string,
    userId: string,
    amount: number,
    mode: string,
    now: string,
  ): boolean {
    const ref = String(reference || '').trim();
    if (!ref || this.hasPaymonetraCredit(ref)) return false;
    this.ctx.storage.sql.exec(
      'INSERT OR IGNORE INTO paymonetra_credits (reference, tx_id, user_id, amount, mode, credited_at) VALUES (?, ?, ?, ?, ?, ?)',
      ref,
      txId,
      userId,
      amount,
      mode,
      now,
    );
    return true;
  }

  private async verifyAndReconcilePaymonetraTx(
    txRefOrId: string,
    secretKey: string,
    opts?: { webhookEvent?: string; deliveryKey?: string },
  ): Promise<{
    outcome:
      | 'verified'
      | 'already_verified'
      | 'pending'
      | 'underpaid'
      | 'failed'
      | 'expired'
      | 'mismatch'
      | 'error';
    transaction?: DatabaseState['transactions'][number];
    balance?: number;
    paymentMode: PaymonetraMode | null;
    message: string;
  }> {
    const keyMode = getPaymonetraKeyMode(secretKey);
    const db = this.db;
    const initialTx = db.transactions.find(
      (t) =>
        t.type === 'deposit' &&
        (t.id === txRefOrId ||
          t.externalReference === txRefOrId ||
          t.merchantReference === txRefOrId),
    );
    if (!initialTx) {
      return {
        outcome: 'error',
        paymentMode: keyMode,
        message: 'Deposit transaction not found.',
      };
    }
    if (initialTx.status === 'verified') {
      const u = db.users.find((usr) => usr.id === initialTx.userId);
      return {
        outcome: 'already_verified',
        transaction: initialTx,
        balance: u?.balance,
        paymentMode: initialTx.paymentMode || keyMode,
        message: 'Payment already verified and credited.',
      };
    }
    if (!keyMode || !initialTx.externalReference) {
      const u = db.users.find((usr) => usr.id === initialTx.userId);
      return {
        outcome: 'pending',
        transaction: initialTx,
        balance: u?.balance,
        paymentMode: keyMode,
        message: 'Payment is awaiting confirmation.',
      };
    }

    const verifyRef = initialTx.externalReference;
    let apiRes: Response;
    let parsedJson: unknown = {};
    try {
      apiRes = await fetch(`${PAYMONETRA_API_BASE}/payments/${encodeURIComponent(verifyRef)}`, {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: 'application/json',
        },
      });
      const rawText = await apiRes.text();
      try {
        parsedJson = rawText ? JSON.parse(rawText) : {};
      } catch {
        parsedJson = {};
      }
    } catch {
      const u = db.users.find((usr) => usr.id === initialTx.userId);
      return {
        outcome: 'error',
        transaction: initialTx,
        balance: u?.balance,
        paymentMode: keyMode,
        message: 'Unable to reach Paymonetra right now. Please try again in a moment.',
      };
    }

    if (!apiRes.ok) {
      const u = db.users.find((usr) => usr.id === initialTx.userId);
      return {
        outcome: 'pending',
        transaction: initialTx,
        balance: u?.balance,
        paymentMode: keyMode,
        message: 'Waiting for Paymonetra confirmation.',
      };
    }

    // Re-fetch transaction and user strictly AFTER await to eliminate TOCTOU race conditions
    const currentTx = db.transactions.find((t) => t.id === initialTx.id);
    const targetUser = currentTx ? db.users.find((u) => u.id === currentTx.userId) : undefined;
    if (!currentTx || !targetUser) {
      return {
        outcome: 'error',
        paymentMode: keyMode,
        message: 'Associated user or transaction could not be loaded.',
      };
    }

    const pm = normalizePaymonetraPayload(parsedJson, currentTx.amount, verifyRef);
    const canonicalRef = currentTx.externalReference || verifyRef;
    const now = new Date().toISOString();

    if (opts?.webhookEvent) {
      currentTx.webhookEvent = opts.webhookEvent;
    }

    // Guard 1: Check reference matches the stored transaction
    const refMatches =
      pm.reference === canonicalRef ||
      pm.checkoutReference === canonicalRef ||
      (currentTx.merchantReference &&
        (pm.merchantReference === currentTx.merchantReference ||
          pm.reference === currentTx.merchantReference));
    if (!refMatches) {
      currentTx.failureReason = 'Reference mismatch during Paymonetra API verification';
      currentTx.adminNote = currentTx.failureReason;
      this.persistKeys('transactions');
      return {
        outcome: 'mismatch',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: 'Payment reference mismatch — flagged for review.',
      };
    }

    // Guard 2: Check currency is NGN if returned by upstream API
    const expectedCurrency = (currentTx.currency || 'NGN').toUpperCase();
    if (pm.currency && pm.currency !== expectedCurrency) {
      currentTx.failureReason = `Currency mismatch (expected ${expectedCurrency}, got ${pm.currency})`;
      currentTx.adminNote = currentTx.failureReason;
      this.persistKeys('transactions');
      return {
        outcome: 'mismatch',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: 'Payment currency mismatch — flagged for review.',
      };
    }

    // Guard 3: Check live/test mode matches key mode if returned by upstream API
    if (pm.mode && pm.mode !== keyMode) {
      currentTx.failureReason = `Payment mode mismatch (server=${keyMode}, upstream=${pm.mode})`;
      currentTx.adminNote = currentTx.failureReason;
      this.persistKeys('transactions');
      return {
        outcome: 'mismatch',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: 'Payment mode mismatch — cannot credit across test/live environments.',
      };
    }

    if (isPaymonetraExpiredStatus(pm.status)) {
      if (currentTx.status === 'pending') {
        currentTx.status = 'rejected';
        currentTx.failureReason = 'Payment session expired before transfer was confirmed.';
        currentTx.adminNote = `Paymonetra status: ${pm.status}`;
        db.notifications.unshift({
          id: makeId('ntf'),
          title: 'Payment Expired',
          message: `Your Paymonetra deposit (${canonicalRef}) expired before payment was received. Please start a new deposit to try again.`,
          type: 'warning',
          targetUserId: targetUser.id,
          readBy: [],
          createdAt: now,
        });
        this.persistKeys('transactions', 'notifications');
      }
      return {
        outcome: 'expired',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: 'This payment session expired before funds arrived.',
      };
    }

    if (isPaymonetraFailedStatus(pm.status)) {
      if (currentTx.status === 'pending') {
        currentTx.status = 'rejected';
        currentTx.failureReason = `Paymonetra reported payment status: ${pm.status}`;
        currentTx.adminNote = currentTx.failureReason;
        db.notifications.unshift({
          id: makeId('ntf'),
          title: 'Payment Failed',
          message: `Your Paymonetra deposit (${canonicalRef}) could not be completed (${pm.status}).`,
          type: 'warning',
          targetUserId: targetUser.id,
          readBy: [],
          createdAt: now,
        });
        this.persistKeys('transactions', 'notifications');
      }
      return {
        outcome: 'failed',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: `Payment ${pm.status}. No funds were added to your wallet.`,
      };
    }

    if (!isPaymonetraPaidStatus(pm.status)) {
      return {
        outcome: 'pending',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: 'Waiting for bank confirmation. Please check again shortly.',
      };
    }

    // Re-check atomic idempotency right before mutating balance
    if (currentTx.status === 'verified' || this.hasPaymonetraCredit(canonicalRef)) {
      return {
        outcome: 'already_verified',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: currentTx.paymentMode || keyMode,
        message: 'Payment already verified and credited.',
      };
    }

    const requestedAmount = Number(currentTx.amountRequested || currentTx.amount || 0);
    const receivedAmount = Number(
      pm.amountReceived > 0 ? pm.amountReceived : pm.amount > 0 ? pm.amount : requestedAmount,
    );
    const diffTolerance = 5; // Handle Paymonetra kobo suffix cleanly

    // Underpayment protection: NEVER blindly credit the requested amount on short transfer!
    if (requestedAmount > 0 && receivedAmount < requestedAmount - diffTolerance) {
      currentTx.amountReceived = receivedAmount;
      currentTx.underpaid = true;
      currentTx.paidLate = pm.paidLate || undefined;
      currentTx.failureReason = `Underpaid: received ${db.settings.currencySymbol}${receivedAmount.toLocaleString()} vs requested ${db.settings.currencySymbol}${requestedAmount.toLocaleString()}`;
      currentTx.adminNote = `${currentTx.failureReason}. Held for manual reconciliation.`;
      db.adminAlerts.unshift({
        id: makeId('alt'),
        title: 'Underpaid Paymonetra Deposit',
        detail: `${targetUser.email} sent ${db.settings.currencySymbol}${receivedAmount.toLocaleString()} instead of ${db.settings.currencySymbol}${requestedAmount.toLocaleString()} (Ref: ${canonicalRef})`,
        category: 'deposit',
        read: false,
        createdAt: now,
      });
      this.persistKeys('transactions', 'adminAlerts');
      return {
        outcome: 'underpaid',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: `Received ${db.settings.currencySymbol}${receivedAmount.toLocaleString()}, which is less than the requested ${db.settings.currencySymbol}${requestedAmount.toLocaleString()}. Our team will reconcile this shortly.`,
      };
    }

    const isOverpaid = requestedAmount > 0 && receivedAmount > requestedAmount + diffTolerance;
    const creditAmount = isOverpaid
      ? Math.round(receivedAmount * 100) / 100
      : Math.round((requestedAmount || receivedAmount) * 100) / 100;

    // Atomic SQLite claim — guarantees single credit even under duplicate/retried webhooks
    const claimed = this.claimPaymonetraCredit(
      canonicalRef,
      currentTx.id,
      targetUser.id,
      creditAmount,
      keyMode,
      now,
    );
    if (!claimed) {
      return {
        outcome: 'already_verified',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: currentTx.paymentMode || keyMode,
        message: 'Payment already credited.',
      };
    }

    currentTx.status = 'verified';
    currentTx.amount = creditAmount;
    currentTx.amountRequested = requestedAmount || creditAmount;
    currentTx.amountReceived = receivedAmount;
    currentTx.currency = pm.currency || expectedCurrency;
    currentTx.paymentMode = keyMode;
    currentTx.verifiedAt = now;
    currentTx.paidLate = pm.paidLate || undefined;
    currentTx.overpaid = isOverpaid || undefined;
    currentTx.adminNote = [
      `Verified via Paymonetra API (${keyMode} mode)`,
      isOverpaid ? `Overpaid: credited actual received ${db.settings.currencySymbol}${creditAmount.toLocaleString()}` : '',
      pm.paidLate ? 'Paid after expiry window' : '',
    ]
      .filter(Boolean)
      .join(' · ');

    targetUser.balance = Math.round((targetUser.balance + creditAmount) * 100) / 100;
    this.creditReferrerOnFirstVerifiedDeposit(targetUser, now);
    this.recordAccountingEntry({
      kind: 'transaction',
      sourceId: currentTx.id,
      category: 'deposit',
      userId: targetUser.id,
      userName: targetUser.name,
      userEmail: targetUser.email,
      title: 'WALLET DEPOSIT',
      detail: `${currentTx.description} (${keyMode.toUpperCase()} verified)`,
      amount: creditAmount,
      status: 'verified',
      createdAt: now,
    });
    db.notifications.unshift({
      id: makeId('ntf'),
      title: 'Wallet Credited',
      message: `Your Paymonetra deposit of ${db.settings.currencySymbol}${creditAmount.toLocaleString()} (${canonicalRef}) has been verified and added to your wallet.`,
      type: 'success',
      targetUserId: targetUser.id,
      readBy: [],
      createdAt: now,
    });
    this.persistKeys('users', 'transactions', 'accountingRecords', 'notifications');

    return {
      outcome: 'verified',
      transaction: currentTx,
      balance: targetUser.balance,
      paymentMode: keyMode,
      message: `Wallet credited with ${db.settings.currencySymbol}${creditAmount.toLocaleString()}.`,
    };
  }

  private readKvRaw(key: string): string | null {
    const sql = this.ctx.storage.sql;
    const rows = sql.exec('SELECT value FROM kv_state WHERE key = ?', key).toArray();
    if (rows.length === 0) return null;
    const val = String(rows[0].value ?? '');
    if (val === '__CHUNKED__') {
      const chunkRows = sql
        .exec('SELECT chunk FROM kv_chunks WHERE key = ? ORDER BY idx ASC', key)
        .toArray();
      return chunkRows.map((r) => String(r.chunk ?? '')).join('');
    }
    return val;
  }

  private writeKvRaw(key: string, serialized: string): void {
    const sql = this.ctx.storage.sql;
    sql.exec('DELETE FROM kv_chunks WHERE key = ?', key);
    if (serialized.length <= CHUNK_CHAR_LIMIT) {
      sql.exec(
        'INSERT OR REPLACE INTO kv_state (key, value) VALUES (?, ?)',
        key,
        serialized,
      );
      return;
    }
    sql.exec('INSERT OR REPLACE INTO kv_state (key, value) VALUES (?, ?)', key, '__CHUNKED__');
    let idx = 0;
    for (let offset = 0; offset < serialized.length; offset += CHUNK_CHAR_LIMIT) {
      const slice = serialized.slice(offset, offset + CHUNK_CHAR_LIMIT);
      sql.exec(
        'INSERT INTO kv_chunks (key, idx, chunk) VALUES (?, ?, ?)',
        key,
        idx,
        slice,
      );
      idx += 1;
    }
  }

  private saveUploadBytes(name: string, mime: string, bytes: Uint8Array): void {
    const sql = this.ctx.storage.sql;
    sql.exec('DELETE FROM uploads_chunks WHERE name = ?', name);
    const chunks = Math.max(1, Math.ceil(bytes.byteLength / UPLOAD_CHUNK_BYTES));
    sql.exec(
      'INSERT OR REPLACE INTO uploads_meta (name, mime, chunks) VALUES (?, ?, ?)',
      name,
      mime,
      chunks,
    );
    for (let i = 0; i < chunks; i += 1) {
      const start = i * UPLOAD_CHUNK_BYTES;
      const end = Math.min(bytes.byteLength, start + UPLOAD_CHUNK_BYTES);
      const part = bytes.slice(start, end);
      sql.exec(
        'INSERT INTO uploads_chunks (name, idx, data) VALUES (?, ?, ?)',
        name,
        i,
        part,
      );
    }
  }

  private readUploadBytes(name: string): { mime: string; bytes: Uint8Array } | null {
    const sql = this.ctx.storage.sql;
    const metaRows = sql
      .exec('SELECT mime, chunks FROM uploads_meta WHERE name = ?', name)
      .toArray();
    if (metaRows.length === 0) return null;
    const mime = String(metaRows[0].mime || 'application/octet-stream');
    const chunkRows = sql
      .exec('SELECT data FROM uploads_chunks WHERE name = ? ORDER BY idx ASC', name)
      .toArray();
    const parts: Uint8Array[] = [];
    let totalLen = 0;
    for (const row of chunkRows) {
      const raw = row.data;
      let u8: Uint8Array;
      if (raw instanceof Uint8Array) {
        u8 = raw;
      } else if (raw instanceof ArrayBuffer) {
        u8 = new Uint8Array(raw);
      } else if (ArrayBuffer.isView(raw)) {
        u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      } else {
        u8 = new Uint8Array(0);
      }
      parts.push(u8);
      totalLen += u8.byteLength;
    }
    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const part of parts) {
      combined.set(part, offset);
      offset += part.byteLength;
    }
    return { mime, bytes: combined };
  }

  private async ensureInitialized(): Promise<void> {
    if (this.state && this.sessionSecret) return;
    if (!this.initPromise) {
      this.initPromise = this.loadState().finally(() => {
        this.initPromise = null;
      });
    }
    await this.initPromise;
  }

  private async loadState(): Promise<void> {
    this.ensureSchema();

    const envSecret = (this.env.SESSION_SECRET || '').trim();
    if (envSecret) {
      this.sessionSecret = envSecret;
    } else {
      const storedSecret = this.readKvRaw('__session_secret__');
      if (storedSecret && storedSecret.length >= 16) {
        this.sessionSecret = storedSecret;
      } else {
        this.sessionSecret = randomHex(32);
        this.writeKvRaw('__session_secret__', this.sessionSecret);
      }
    }

    const parsed: Partial<DatabaseState> = {};
    let hasAnyKey = false;
    for (const key of STATE_KEYS) {
      const raw = this.readKvRaw(key);
      if (raw !== null) {
        hasAnyKey = true;
        try {
          (parsed as Record<string, unknown>)[key] = JSON.parse(raw);
        } catch (err) {
          console.error(`Corrupt SQLite state key "${key}":`, err);
        }
      }
    }

    const adminHash = await hashPasswordWeb(HEAD_ADMIN_DEFAULT_PASSWORD);
    const db = hasAnyKey
      ? mergeParsedDatabaseState(parsed, adminHash)
      : createInitialDatabaseState(adminHash);

    const mainAdminEmail = (db.settings.mainAdminEmail || HEAD_ADMIN_EMAIL).toLowerCase();
    const existingHeadAdmin = db.users.find(
      (u) =>
        u.id === 'usr_head_admin' ||
        Boolean(u.isMainAdmin) ||
        u.email.toLowerCase() === mainAdminEmail,
    );
    let dirty = !hasAnyKey;

    if (!existingHeadAdmin) {
      db.users.unshift({
        id: 'usr_head_admin',
        name: HEAD_ADMIN_NAME,
        email: db.settings.mainAdminEmail || HEAD_ADMIN_EMAIL,
        passwordHash: adminHash,
        role: 'admin',
        isMainAdmin: true,
        emailVerified: true,
        balance: 250000,
        status: 'active',
        referralCode: HEAD_ADMIN_REFERRAL_CODE,
        createdAt: new Date().toISOString(),
      });
      dirty = true;
    } else {
      if (
        existingHeadAdmin.role !== 'admin' ||
        existingHeadAdmin.status !== 'active' ||
        !existingHeadAdmin.isMainAdmin ||
        existingHeadAdmin.allowedAdminTab !== undefined
      ) {
        existingHeadAdmin.role = 'admin';
        existingHeadAdmin.status = 'active';
        existingHeadAdmin.isMainAdmin = true;
        existingHeadAdmin.allowedAdminTab = undefined;
        existingHeadAdmin.emailVerified = true;
        dirty = true;
      }
      if (!db.settings.mainAdminEmail || db.settings.mainAdminEmail.toLowerCase() !== existingHeadAdmin.email.toLowerCase()) {
        db.settings.mainAdminEmail = existingHeadAdmin.email.toLowerCase();
        dirty = true;
      }
      if (!existingHeadAdmin.passwordHash.startsWith('pbkdf2_sha256$')) {
        existingHeadAdmin.passwordHash = adminHash;
        dirty = true;
      }
    }

    this.state = db;
    if (dirty) {
      this.persistAll();
    }
  }

  private get db(): DatabaseState {
    if (!this.state) {
      throw new Error('Store state not initialized');
    }
    return this.state;
  }

  private persistAll(): void {
    const db = this.db;
    for (const key of STATE_KEYS) {
      this.writeKvRaw(key, JSON.stringify(db[key]));
    }
  }

  private persistKeys(...keys: Array<keyof DatabaseState>): void {
    const db = this.db;
    for (const key of keys) {
      this.writeKvRaw(key, JSON.stringify(db[key]));
    }
  }

  private addAdminAlert(
    title: string,
    detail: string,
    category: AdminAlert['category'],
  ): void {
    const db = this.db;
    db.adminAlerts.unshift({
      id: makeId('alrt'),
      title,
      detail,
      category,
      read: false,
      createdAt: new Date().toISOString(),
    });
    if (db.adminAlerts.length > 100) {
      db.adminAlerts = db.adminAlerts.slice(0, 100);
    }
  }

  private logAudit(actorEmail: string, action: string, target: string, detail: string): void {
    const db = this.db;
    db.auditLogs.unshift({
      id: makeId('aud'),
      actorEmail,
      action,
      target,
      detail,
      createdAt: new Date().toISOString(),
    });
    if (db.auditLogs.length > 150) {
      db.auditLogs = db.auditLogs.slice(0, 150);
    }
  }

  private recordAccountingEntry(entry: Omit<AccountingRecord, 'id'>): void {
    const db = this.db;
    if (!Array.isArray(db.accountingRecords)) {
      db.accountingRecords = [];
    }
    db.accountingRecords.unshift({
      id: makeId('acc'),
      ...entry,
    });
  }

  private syncAccountingStatus(sourceId: string, status: string, detailOverride?: string): void {
    const db = this.db;
    if (!Array.isArray(db.accountingRecords)) return;
    for (const rec of db.accountingRecords) {
      if (rec.sourceId === sourceId) {
        rec.status = status;
        if (detailOverride) {
          rec.detail = detailOverride;
        }
      }
    }
  }

  private scheduleNextSmsExpiryAlarm(): void {
    try {
      const db = this.db;
      let earliest = Infinity;
      for (const order of db.smsOrders) {
        if (order.status !== 'waiting') continue;
        const ms = new Date(order.expiresAt).getTime();
        if (Number.isFinite(ms) && ms < earliest) {
          earliest = ms;
        }
      }
      if (Number.isFinite(earliest)) {
        void this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, earliest));
      }
    } catch {
      // Ignore alarm scheduling errors in restricted local test mocks
    }
  }

  private expireTimedOutSmsOrders(): number {
    const db = this.db;
    const now = Date.now();
    let expiredCount = 0;

    for (const order of db.smsOrders) {
      if (order.status !== 'waiting') continue;
      const expMs = new Date(order.expiresAt).getTime();
      if (!Number.isFinite(expMs) || now < expMs) continue;

      order.status = 'expired';
      expiredCount += 1;

      const user = db.users.find((u) => u.id === order.userId);
      if (user) {
        user.balance += order.price;
        const refundIso = new Date(now).toISOString();
        const refundTxId = makeId('tx');
        db.transactions.unshift({
          id: refundTxId,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          type: 'refund',
          amount: order.price,
          status: 'completed',
          description: `Auto-Refund (15m Timer Expired): ${order.serviceName} (${order.phoneNumber})`,
          createdAt: refundIso,
        });
        this.syncAccountingStatus(order.id, 'expired');
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: refundTxId,
          category: 'refund',
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          title: 'SMS EXPIRED REFUND',
          detail: `Auto-Refund (15m Timer Expired): ${order.serviceName} (${order.phoneNumber})`,
          amount: order.price,
          status: 'completed',
          createdAt: refundIso,
        });
        db.notifications.unshift({
          id: makeId('ntf'),
          title: `SMS Session Expired (${order.serviceName})`,
          message: `15-minute OTP wait expired for ${order.phoneNumber}. ${db.settings.currencySymbol}${order.price.toLocaleString()} was automatically refunded to your wallet.`,
          type: 'info',
          targetUserId: user.id,
          readBy: [],
          createdAt: refundIso,
        });
      }

      const poolItem = db.smsPool.find((p) => p.assignedOrderId === order.id);
      if (poolItem) {
        poolItem.used = false;
        poolItem.assignedOrderId = undefined;
      }

      if (order.provider === 'manesms' && order.providerActivationId) {
        const maneKey = (this.env.MANESMS_API_KEY || '').trim();
        if (maneKey) {
          order.providerStatus = 'expired';
          void callManesms(maneKey, {
            action: 'setStatus',
            id: order.providerActivationId,
            status: 8,
          });
        }
      }
    }

    if (expiredCount > 0) {
      this.persistKeys(
        'smsOrders',
        'users',
        'transactions',
        'accountingRecords',
        'notifications',
        'smsPool',
      );
      this.scheduleNextSmsExpiryAlarm();
    }
    return expiredCount;
  }

  private applyManesmsOtpToOrder(
    order: DatabaseState['smsOrders'][number],
    code: string,
    smsText?: string,
  ): boolean {
    if (!code || order.status === 'cancelled' || order.status === 'expired') return false;
    const isNew = order.status !== 'received' || order.otpCode !== code;
    order.status = 'received';
    order.otpCode = code;
    order.smsText = smsText && smsText.trim() ? smsText.trim() : code;
    order.providerStatus = 'received';
    order.lastProviderSyncAt = new Date().toISOString();
    if (isNew) {
      this.syncAccountingStatus(order.id, 'received');
      this.db.notifications.unshift({
        id: makeId('ntf'),
        title: `OTP Code Received (${order.serviceName})`,
        message: `Code ${code} arrived for ${order.phoneNumber}.`,
        type: 'success',
        targetUserId: order.userId,
        readBy: [],
        createdAt: new Date().toISOString(),
      });
      this.persistKeys('smsOrders', 'accountingRecords', 'notifications');
    }
    return isNew;
  }

  private refundManesmsCancelledOrder(order: DatabaseState['smsOrders'][number]): void {
    if (order.status !== 'waiting') return;
    order.status = 'cancelled';
    order.providerStatus = 'cancelled';
    order.lastProviderSyncAt = new Date().toISOString();
    const user = this.db.users.find((u) => u.id === order.userId);
    if (user) {
      user.balance += order.price;
      const cancelNow = new Date().toISOString();
      const cancelTxId = makeId('tx');
      this.db.transactions.unshift({
        id: cancelTxId,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        type: 'refund',
        amount: order.price,
        status: 'completed',
        description: `Auto-Refund (Provider Cancelled): ${order.serviceName} (${order.phoneNumber})`,
        createdAt: cancelNow,
      });
      this.syncAccountingStatus(order.id, 'cancelled');
      this.recordAccountingEntry({
        kind: 'transaction',
        sourceId: cancelTxId,
        category: 'refund',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        title: 'SMS CANCEL REFUND',
        detail: `Auto-Refund (Provider Cancelled): ${order.serviceName} (${order.phoneNumber})`,
        amount: order.price,
        status: 'completed',
        createdAt: cancelNow,
      });
    }
    this.persistKeys('smsOrders', 'users', 'transactions', 'accountingRecords');
  }

  private async syncManesmsWaitingOrders(userId?: string, forceOrderId?: string): Promise<void> {
    const apiKey = (this.env.MANESMS_API_KEY || '').trim();
    if (!apiKey) return;
    const now = Date.now();
    const targets = this.db.smsOrders.filter((o) => {
      if (o.status !== 'waiting' || o.provider !== 'manesms' || !o.providerActivationId) return false;
      if (userId && o.userId !== userId) return false;
      if (forceOrderId) return o.id === forceOrderId;
      const lastMs = o.lastProviderSyncAt ? new Date(o.lastProviderSyncAt).getTime() : 0;
      return !Number.isFinite(lastMs) || now - lastMs >= 4_000;
    });

    for (const order of targets.slice(0, 6)) {
      order.lastProviderSyncAt = new Date().toISOString();
      let res = await callManesms(apiKey, { action: 'getStatusV2', id: order.providerActivationId }, 8_000);
      let parsed = parseManesmsStatusResponse(res.text);
      if (parsed.state === 'unknown') {
        res = await callManesms(apiKey, { action: 'getStatus', id: order.providerActivationId }, 8_000);
        parsed = parseManesmsStatusResponse(res.text);
      }
      if (parsed.state === 'received' && parsed.code) {
        const isNew = this.applyManesmsOtpToOrder(order, parsed.code, parsed.text);
        if (isNew && order.providerActivationId) {
          void callManesms(apiKey, { action: 'setStatus', id: order.providerActivationId, status: 6 });
        }
      } else if (parsed.state === 'cancelled') {
        this.refundManesmsCancelledOrder(order);
      }
    }
    if (targets.length > 0) {
      this.persistKeys('smsOrders');
    }
  }

  async alarm(): Promise<void> {
    await this.ensureInitialized();
    this.expireTimedOutSmsOrders();
    this.scheduleNextSmsExpiryAlarm();
  }

  private creditReferrerOnFirstVerifiedDeposit(depositor: StoredUser, now: string): boolean {
    if (!depositor.referredBy || depositor.referralRewardClaimed) {
      return false;
    }
    const db = this.db;
    const inviter = db.users.find((u) => u.id === depositor.referredBy);
    depositor.referralRewardClaimed = true;
    const bonus = db.settings.referralBonusAmount || 0;
    if (!inviter || bonus <= 0) {
      return false;
    }
    inviter.balance += bonus;
    const bonusTxId = makeId('tx');
    db.transactions.unshift({
      id: bonusTxId,
      userId: inviter.id,
      userName: inviter.name,
      userEmail: inviter.email,
      type: 'referral_bonus',
      amount: bonus,
      status: 'completed',
      description: `Referral bonus unlocked on ${depositor.email}'s first verified deposit`,
      createdAt: now,
    });
    this.recordAccountingEntry({
      kind: 'transaction',
      sourceId: bonusTxId,
      category: 'referral_bonus',
      userId: inviter.id,
      userName: inviter.name,
      userEmail: inviter.email,
      title: 'REFERRAL BONUS',
      detail: `Referral bonus unlocked on ${depositor.email}'s first verified deposit`,
      amount: bonus,
      status: 'completed',
      createdAt: now,
    });
    db.notifications.unshift({
      id: makeId('ntf'),
      title: 'Referral Bonus Credited',
      message: `You earned ${db.settings.currencySymbol}${bonus.toLocaleString()} because ${depositor.name} completed their first verified deposit.`,
      type: 'success',
      targetUserId: inviter.id,
      readBy: [],
      createdAt: now,
    });
    return true;
  }

  private async authenticate(
    request: Request,
    options?: { allowDuringMaintenance?: boolean },
  ): Promise<{ user: StoredUser } | { errorResponse: Response }> {
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return {
        errorResponse: jsonResponse({ error: 'Authentication required' }, 401, request, this.env),
      };
    }
    const payload = await verifyTokenWeb(token, this.sessionSecret!);
    if (!payload) {
      return {
        errorResponse: jsonResponse(
          { error: 'Session expired or invalid. Please sign in again.' },
          401,
          request,
          this.env,
        ),
      };
    }
    const db = this.db;
    const user = db.users.find((u) => u.id === payload.userId);
    if (!user) {
      return {
        errorResponse: jsonResponse({ error: 'Account not found' }, 401, request, this.env),
      };
    }
    const isHead = this.isMainAdminUser(user);
    const minEpoch = Math.max(1, Math.floor(Number(db.settings.authSessionEpoch ?? 1)));
    if (!isHead && (payload.epoch ?? 1) < minEpoch) {
      return {
        errorResponse: jsonResponse(
          { error: 'Session reset by administrator. Please sign in again.' },
          401,
          request,
          this.env,
        ),
      };
    }
    if ((user.role === 'admin' || isHead) && user.status !== 'active') {
      user.status = 'active';
      this.persistKeys('users');
    }
    if (user.status === 'suspended') {
      return {
        errorResponse: jsonResponse(
          { error: 'Your account has been suspended. Contact support.' },
          403,
          request,
          this.env,
        ),
      };
    }
    if (!options?.allowDuringMaintenance && db.settings.maintenanceMode && user.role !== 'admin') {
      return {
        errorResponse: jsonResponse(
          { error: 'Platform is currently in maintenance mode.' },
          503,
          request,
          this.env,
        ),
      };
    }
    if (
      db.settings.requireEmailVerification !== false &&
      user.role !== 'admin' &&
      user.emailVerified === false
    ) {
      return {
        errorResponse: jsonResponse(
          { error: 'Please verify your email address to access your account.' },
          403,
          request,
          this.env,
        ),
      };
    }
    return { user };
  }

  private isMainAdminUser(user: StoredUser): boolean {
    const mainEmail = (this.db.settings.mainAdminEmail || HEAD_ADMIN_EMAIL).toLowerCase();
    return (
      user.id === 'usr_head_admin' ||
      Boolean(user.isMainAdmin) ||
      user.email.toLowerCase() === mainEmail
    );
  }

  private requireAdmin(
    user: StoredUser,
    request: Request,
  ): Response | null {
    if (user.role !== 'admin') {
      return jsonResponse({ error: 'Administrator privileges required' }, 403, request, this.env);
    }
    return null;
  }

  private requireMainAdmin(
    user: StoredUser,
    request: Request,
  ): Response | null {
    if (user.role !== 'admin' || !this.isMainAdminUser(user)) {
      return jsonResponse({ error: 'Main Admin privileges required for this action' }, 403, request, this.env);
    }
    return null;
  }

  private requireAdminScope(
    user: StoredUser,
    request: Request,
    ...allowedTabs: AdminFeatureTab[]
  ): Response | null {
    if (user.role !== 'admin') {
      return jsonResponse({ error: 'Administrator privileges required' }, 403, request, this.env);
    }
    if (this.isMainAdminUser(user) || !user.allowedAdminTab) {
      return null;
    }
    if (!allowedTabs.includes(user.allowedAdminTab)) {
      return jsonResponse(
        { error: `Access restricted: your admin account is assigned to "${user.allowedAdminTab}" only.` },
        403,
        request,
        this.env,
      );
    }
    return null;
  }

  private async hashVerificationCodeWeb(
    email: string,
    sessionId: string,
    code: string,
  ): Promise<string> {
    return sha256Hex(`${this.sessionSecret!}:${email.toLowerCase()}:${sessionId}:${code}`);
  }

  private createRegisteredUserRecord(params: {
    name: string;
    email: string;
    passwordHash: string;
    referralCodeInput?: string;
    authProvider: 'email' | 'google';
    emailVerifiedAt?: string;
    avatarUrl?: string;
  }): StoredUser {
    const db = this.db;
    const now = new Date().toISOString();
    const newCode = `SD${randomHex(3).toUpperCase()}`;
    const inviter = params.referralCodeInput
      ? db.users.find((u) => u.referralCode.toUpperCase() === params.referralCodeInput!.toUpperCase())
      : undefined;

    const welcomeBonus = db.settings.welcomePromoEnabled
      ? Math.max(0, db.settings.welcomePromoAmount || 0)
      : 0;

    const newUser: StoredUser = {
      id: makeId('usr'),
      name: params.name,
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      role: 'user',
      authProvider: params.authProvider,
      emailVerified: true,
      emailVerifiedAt: params.emailVerifiedAt || now,
      avatarUrl: params.avatarUrl || undefined,
      balance: welcomeBonus,
      status: 'active',
      referralCode: newCode,
      referredBy: inviter?.id,
      referralRewardClaimed: false,
      createdAt: now,
      lastLoginAt: now,
    };

    db.users.push(newUser);

    if (welcomeBonus > 0) {
      const welcomeTxId = makeId('tx');
      db.transactions.unshift({
        id: welcomeTxId,
        userId: newUser.id,
        userName: newUser.name,
        userEmail: newUser.email,
        type: 'welcome_bonus',
        amount: welcomeBonus,
        status: 'completed',
        description: 'Welcome Promo Bonus credited on signup',
        createdAt: now,
      });
      this.recordAccountingEntry({
        kind: 'transaction',
        sourceId: welcomeTxId,
        category: 'welcome_bonus',
        userId: newUser.id,
        userName: newUser.name,
        userEmail: newUser.email,
        title: 'WELCOME BONUS',
        detail: 'Welcome Promo Bonus credited on signup',
        amount: welcomeBonus,
        status: 'completed',
        createdAt: now,
      });
    }

    if (inviter) {
      db.notifications.unshift({
        id: makeId('ntf'),
        title: 'New Referral Registered',
        message: `${newUser.name} signed up with your referral link. Your bonus unlocks once their first deposit is verified.`,
        type: 'info',
        targetUserId: inviter.id,
        readBy: [],
        createdAt: now,
      });
    }

    db.notifications.unshift({
      id: makeId('ntf'),
      title: `Welcome to ${db.settings.siteName}`,
      message: `Your account (${newUser.email}) is verified and active.`,
      type: 'success',
      targetUserId: newUser.id,
      readBy: [],
      createdAt: now,
    });

    this.addAdminAlert(
      'New User Registered',
      `${newUser.name} (${newUser.email}) joined via ${params.authProvider === 'google' ? 'Google Sign-In' : 'Verified Email'}.`,
      'user',
    );
    this.persistKeys('users', 'transactions', 'accountingRecords', 'notifications', 'adminAlerts', 'pendingSignups');
    return newUser;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: getCorsHeaders(request, this.env),
      });
    }

    try {
      await this.ensureInitialized();
      const url = new URL(request.url);
      const pathname = url.pathname;
      const method = request.method.toUpperCase();

      // --- UPLOADS SERVING ---
      if (method === 'GET' && pathname.startsWith('/uploads/')) {
        const rawName = decodeURIComponent(pathname.slice('/uploads/'.length));
        if (!rawName || rawName.includes('/') || rawName.includes('..')) {
          return new Response('Not found', { status: 404 });
        }
        const uploaded = this.readUploadBytes(rawName);
        if (!uploaded) {
          return new Response('Not found', { status: 404 });
        }
        return new Response(uploaded.bytes as BodyInit, {
          status: 200,
          headers: {
            'content-type': uploaded.mime,
            'cache-control': 'public, max-age=31536000, immutable',
            ...getCorsHeaders(request, this.env),
          },
        });
      }

      const okJson = (data: unknown, status = 200) =>
        jsonResponse(data, status, request, this.env);
      const errJson = (error: string, status = 400) =>
        jsonResponse({ error }, status, request, this.env);

      // --- HEALTH ---
      if (method === 'GET' && pathname === '/api/health') {
        return okJson({
          ok: true,
          service: 'suredeal-store-api',
          runtime: 'cloudflare-workers-do',
          timestamp: new Date().toISOString(),
        });
      }

      // --- PAYMONETRA WEBHOOK READINESS CHECK ---
      if (
        method === 'GET' &&
        (pathname === '/api/payments/paymonetra/webhook' || pathname === '/api/webhooks/paymonetra')
      ) {
        return okJson({
          ok: true,
          service: 'suredeal-paymonetra-webhook',
          accepts: 'POST',
          signatureHeader: 'X-Paymonetra-Signature',
          algorithm: 'HMAC-SHA512',
          configured: Boolean((this.env.PAYMONETRA_WEBHOOK_SECRET || '').trim()),
          apiConfigured: Boolean(getPaymonetraKeyMode(this.env.PAYMONETRA_SECRET_KEY || '')),
        });
      }

      // --- MANESMS WEBHOOK READINESS CHECK & SIGNED INCOMING OTP RECEIVER ---
      if (
        method === 'GET' &&
        (pathname === '/api/webhooks/manesms' || pathname === '/api/sms/manesms/webhook')
      ) {
        return okJson({
          ok: true,
          service: 'suredeal-manesms-webhook',
          accepts: 'POST',
          signatureHeader: 'x-signature',
          algorithm: 'HMAC-SHA256',
          apiConfigured: Boolean((this.env.MANESMS_API_KEY || '').trim()),
          webhookConfigured: Boolean((this.env.MANESMS_WEBHOOK_SECRET || '').trim()),
        });
      }

      if (
        method === 'POST' &&
        (pathname === '/api/webhooks/manesms' || pathname === '/api/sms/manesms/webhook')
      ) {
        const webhookSecret = (this.env.MANESMS_WEBHOOK_SECRET || '').trim();
        if (!webhookSecret) {
          return errJson('ManeSMS webhook secret not configured', 503);
        }
        const sigHeader =
          request.headers.get('x-signature') ||
          request.headers.get('x-manesms-signature') ||
          '';
        const rawBody = await request.text();
        const sigValid = await verifyManesmsWebhookSignature(rawBody, sigHeader, webhookSecret);
        if (!sigValid) {
          return errJson('Invalid ManeSMS webhook signature', 401);
        }
        let payload: Record<string, unknown> = {};
        try {
          payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
        } catch {
          return errJson('Invalid JSON payload', 400);
        }
        const eventName = String(payload.event || '').trim().toLowerCase();
        const activationId = String(payload.activationId ?? payload.id ?? '').trim();
        const code = String(payload.code ?? '').trim();
        const smsText = String(payload.text ?? code).trim();

        if (!activationId) {
          return okJson({ ok: true, matched: false });
        }
        const order = this.db.smsOrders.find(
          (o) => o.provider === 'manesms' && o.providerActivationId === activationId,
        );
        if (!order) {
          return okJson({ ok: true, matched: false });
        }
        if (eventName === 'sms_received' || Boolean(code)) {
          const isNew = this.applyManesmsOtpToOrder(order, code, smsText);
          const apiKey = (this.env.MANESMS_API_KEY || '').trim();
          if (isNew && apiKey) {
            void callManesms(apiKey, { action: 'setStatus', id: activationId, status: 6 });
          }
          return okJson({ ok: true, matched: true, delivered: isNew });
        }
        if (eventName.includes('cancel') || eventName.includes('expire')) {
          this.refundManesmsCancelledOrder(order);
          return okJson({ ok: true, matched: true, cancelled: true });
        }
        return okJson({ ok: true, matched: true });
      }

      // --- PAYMONETRA WEBHOOK (HMAC-SHA512 OVER RAW BODY + INDEPENDENT API VERIFICATION) ---
      if (
        method === 'POST' &&
        (pathname === '/api/payments/paymonetra/webhook' || pathname === '/api/webhooks/paymonetra')
      ) {
        const webhookSecret = (this.env.PAYMONETRA_WEBHOOK_SECRET || '').trim();
        if (!webhookSecret) {
          return errJson('Webhook secret not configured', 503);
        }
        const signature = (request.headers.get('x-paymonetra-signature') || '').trim();
        const rawBytes = new Uint8Array(await request.arrayBuffer());
        if (!signature || rawBytes.byteLength === 0) {
          return errJson('Missing signature or empty body', 401);
        }
        const enc = new TextEncoder();
        const cryptoKey = await crypto.subtle.importKey(
          'raw',
          enc.encode(webhookSecret),
          { name: 'HMAC', hash: 'SHA-512' },
          false,
          ['sign'],
        );
        const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, rawBytes);
        const expected = Array.from(new Uint8Array(sigBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        if (!safeHexEqual(signature, expected)) {
          return errJson('Invalid signature', 401);
        }

        const rawText = new TextDecoder().decode(rawBytes);
        let body: Record<string, unknown> = {};
        try {
          body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
        } catch {
          return errJson('Invalid JSON payload', 400);
        }

        const headerEvent = (request.headers.get('x-paymonetra-event') || '').trim().toLowerCase();
        const deliveryAttempt = (request.headers.get('x-paymonetra-delivery') || '').trim();
        const normalized = normalizePaymonetraPayload(body, 0, '');
        const eventName = headerEvent || String(body.event || body.type || '').toLowerCase();
        const lookupRef =
          normalized.checkoutReference || normalized.merchantReference || normalized.reference;

        // Record webhook delivery attempt safely in SQLite log
        if (lookupRef) {
          const deliveryKey = `${eventName}:${lookupRef}:${deliveryAttempt || '1'}:${expected.slice(0, 16)}`;
          this.ctx.storage.sql.exec(
            'INSERT OR IGNORE INTO paymonetra_webhook_log (delivery_key, event_name, reference, received_at) VALUES (?, ?, ?, ?)',
            deliveryKey,
            eventName || 'unknown',
            lookupRef,
            new Date().toISOString(),
          );
        }

        const db = this.db;
        const tx = db.transactions.find(
          (t) =>
            t.type === 'deposit' &&
            ((normalized.checkoutReference && t.externalReference === normalized.checkoutReference) ||
              (normalized.merchantReference && t.merchantReference === normalized.merchantReference) ||
              (normalized.reference &&
                (t.externalReference === normalized.reference ||
                  t.merchantReference === normalized.reference))),
        );

        const isSuccessEvent =
          eventName === 'collection.success' ||
          eventName.includes('paid') ||
          eventName.includes('success') ||
          eventName.includes('completed') ||
          isPaymonetraPaidStatus(normalized.status);

        if (!tx) {
          // Quickstart Step 3 & Step 5: Permanent dedicated customer account transfer (no checkout session)
          const secretKey = (this.env.PAYMONETRA_SECRET_KEY || '').trim();
          const keyMode = getPaymonetraKeyMode(secretKey);
          const payloadMode = String(body.mode || normalized.mode || '').trim().toLowerCase();
          if (payloadMode && keyMode && payloadMode !== keyMode) {
            return okJson({ ok: true, matched: false, skipped: 'mode_mismatch' });
          }

          if (
            isSuccessEvent &&
            normalized.reference &&
            (normalized.customerReference || normalized.accountNumber)
          ) {
            const cleanAcctDigits = String(normalized.accountNumber || '').replace(/\D/g, '');
            const targetUser = db.users.find(
              (u) =>
                (normalized.customerReference &&
                  (u.id === normalized.customerReference ||
                    u.paymonetraCustomerRef === normalized.customerReference)) ||
                (cleanAcctDigits &&
                  u.paymonetraAccountNumber &&
                  u.paymonetraAccountNumber.replace(/\D/g, '') === cleanAcctDigits),
            );
            if (targetUser) {
              const expectedCurrency = (db.settings.currencyCode || 'NGN').toUpperCase();
              if (normalized.currency && normalized.currency !== expectedCurrency) {
                return okJson({ ok: true, matched: true, skipped: 'currency_mismatch' });
              }
              const creditAmount = Math.round(
                Number(normalized.amountReceived > 0 ? normalized.amountReceived : normalized.amount) * 100,
              ) / 100;
              if (!Number.isFinite(creditAmount) || creditAmount <= 0) {
                return okJson({ ok: true, matched: true, skipped: 'invalid_amount' });
              }

              const alreadyVerifiedTx = db.transactions.some(
                (t) =>
                  t.type === 'deposit' &&
                  t.externalReference === normalized.reference &&
                  t.status === 'verified',
              );
              if (alreadyVerifiedTx) {
                return okJson({ ok: true, matched: true, outcome: 'already_verified' });
              }

              const now = new Date().toISOString();
              const modeLabel: PaymonetraMode = keyMode || (payloadMode === 'test' ? 'test' : 'live');
              const claimed = this.claimPaymonetraCredit(
                normalized.reference,
                normalized.reference,
                targetUser.id,
                creditAmount,
                modeLabel,
                now,
              );
              if (!claimed) {
                return okJson({ ok: true, matched: true, outcome: 'already_verified' });
              }

              const txId = makeId('dep');
              const newTx: DatabaseState['transactions'][number] = {
                id: txId,
                userId: targetUser.id,
                userName: targetUser.name,
                userEmail: targetUser.email,
                type: 'deposit',
                paymentMethod: 'payment_link',
                amount: creditAmount,
                amountRequested: creditAmount,
                amountReceived: creditAmount,
                currency: normalized.currency || 'NGN',
                paymentMode: modeLabel,
                status: 'verified',
                description: `Paymonetra Bank Transfer${normalized.payerName ? ` from ${normalized.payerName}` : ''} (${normalized.reference})`,
                externalReference: normalized.reference,
                merchantReference:
                  normalized.customerReference || targetUser.paymonetraCustomerRef || targetUser.id,
                virtualAccountNumber: normalized.accountNumber || targetUser.paymonetraAccountNumber,
                virtualAccountName: targetUser.paymonetraAccountName,
                virtualBankName: targetUser.paymonetraBankName || 'Payrep MFB',
                webhookEvent: eventName || 'collection.success',
                verifiedAt: now,
                adminNote: [
                  `Auto-credited via Paymonetra dedicated account (${modeLabel} mode)`,
                  normalized.feeAmount > 0 ? `Fee: ${db.settings.currencySymbol}${normalized.feeAmount.toLocaleString()}` : '',
                  normalized.netAmount > 0 ? `Net: ${db.settings.currencySymbol}${normalized.netAmount.toLocaleString()}` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                createdAt: normalized.paidAt || now,
              };
              db.transactions.unshift(newTx);
              targetUser.balance = Math.round((targetUser.balance + creditAmount) * 100) / 100;
              this.creditReferrerOnFirstVerifiedDeposit(targetUser, now);
              this.recordAccountingEntry({
                kind: 'transaction',
                sourceId: txId,
                category: 'deposit',
                userId: targetUser.id,
                userName: targetUser.name,
                userEmail: targetUser.email,
                title: 'WALLET DEPOSIT',
                detail: `${newTx.description} (${modeLabel.toUpperCase()} auto-credit)`,
                amount: creditAmount,
                status: 'verified',
                createdAt: now,
              });
              db.notifications.unshift({
                id: makeId('ntf'),
                title: 'Wallet Credited',
                message: `Your bank transfer of ${db.settings.currencySymbol}${creditAmount.toLocaleString()} (${normalized.reference}) has been received and credited to your wallet.`,
                type: 'success',
                targetUserId: targetUser.id,
                readBy: [],
                createdAt: now,
              });
              this.persistKeys('users', 'transactions', 'accountingRecords', 'notifications');
              return okJson({ ok: true, matched: true, outcome: 'verified', txId });
            }
          }
          return okJson({ ok: true, matched: false });
        }
        const isFailureEvent =
          eventName.includes('fail') ||
          eventName.includes('expire') ||
          eventName.includes('reverse') ||
          isPaymonetraFailedStatus(normalized.status) ||
          isPaymonetraExpiredStatus(normalized.status);

        const secretKey = (this.env.PAYMONETRA_SECRET_KEY || '').trim();
        if (!secretKey) {
          return okJson({ ok: true, matched: true, pendingApiVerification: true });
        }

        if (isSuccessEvent || isFailureEvent) {
          const result = await this.verifyAndReconcilePaymonetraTx(tx.id, secretKey, {
            webhookEvent: eventName || 'webhook',
          });
          return okJson({
            ok: true,
            matched: true,
            outcome: result.outcome,
          });
        }

        return okJson({ ok: true, matched: true, ignoredEvent: eventName });
      }

      // --- PUBLIC MAINTENANCE STATUS ---
      if (method === 'GET' && pathname === '/api/public/maintenance-status') {
        const s = this.db.settings;
        return okJson({
          maintenanceMode: Boolean(s.maintenanceMode),
          maintenanceHeadline: s.maintenanceHeadline || 'Scheduled Maintenance in Progress',
          maintenanceMessage:
            s.maintenanceMessage ||
            'We’re currently performing scheduled maintenance. Please check back shortly.',
          siteName: s.siteName || 'SureDeal Store',
          siteLogoUrl: s.siteLogoUrl || '',
          siteNameColorMode: s.siteNameColorMode || 'split',
          siteNameColor1: s.siteNameColor1 || '#0F172A',
          siteNameColor2: s.siteNameColor2 || '#2563EB',
          siteNameSplitRule: s.siteNameSplitRule || 'words',
          siteNameThemeTarget: s.siteNameThemeTarget || 'first',
          siteNameAutoTheme: s.siteNameAutoTheme !== false,
          seasonalTheme: s.seasonalTheme || 'none',
          seasonalBannerEnabled: s.seasonalBannerEnabled !== false,
          seasonalHeadline: s.seasonalHeadline || '',
          seasonalEffectsEnabled: s.seasonalEffectsEnabled !== false,
          seasonalCustomEmoji: s.seasonalCustomEmoji || '✨',
          seasonalCustomColor: s.seasonalCustomColor || '#2563EB',
          supportWhatsapp: s.supportWhatsapp || s.adminNotifyPhone || '+2347031537390',
          supportEmail: s.supportEmail || 'chibuikeexcellent592@gmail.com',
          creatorName: s.creatorName || 'Excellent',
          checkedAt: new Date().toISOString(),
        });
      }

      // --- PUBLIC VISITOR NOTIFICATION ---
      if (method === 'POST' && pathname === '/api/public/visit') {
        const body = await readJsonBody(request);
        const db = this.db;
        const visitorId = String(body.visitorId || 'anon').trim().slice(0, 64);
        const visitPath = String(body.path || '/').trim().slice(0, 120) || '/';
        const device = String(
          body.device || request.headers.get('user-agent') || 'Web Browser',
        )
          .trim()
          .slice(0, 80);

        if (!db.visitorStats) {
          db.visitorStats = { totalVisits: 0, recentSessions: [] };
        }
        const stats = db.visitorStats;
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const fiveMinMs = 5 * 60 * 1000;
        const alreadySeenRecently = (stats.recentSessions || []).some(
          (s) => s.visitorId === visitorId && nowMs - new Date(s.visitedAt).getTime() < fiveMinMs,
        );

        if (!alreadySeenRecently) {
          stats.totalVisits = (stats.totalVisits || 0) + 1;
          stats.lastVisitAt = nowIso;
          stats.recentSessions = [
            { visitorId, path: visitPath, device, visitedAt: nowIso },
            ...(stats.recentSessions || []),
          ].slice(0, 50);

          this.addAdminAlert(
            'Website Visitor',
            `Visitor viewed ${visitPath} · ${device}`,
            'visitor',
          );
          this.persistKeys('visitorStats', 'adminAlerts');
        }

        return okJson({ ok: true, totalVisits: stats.totalVisits });
      }

      // --- PUBLIC CATALOG ---
      if (method === 'GET' && pathname === '/api/public/catalog') {
        const db = this.db;
        const {
          smtpHost: _smtpHost,
          smtpPort: _smtpPort,
          smtpUser: _smtpUser,
          smtpPass: _smtpPass,
          smtpFrom: _smtpFrom,
          resendApiKey: _resendApiKey,
          mainAdminEmail: _mainAdminEmail,
          ...publicSettings
        } = db.settings;
        const paymentCfg = resolvePaymentMethodsConfig(db.settings);
        return okJson({
          settings: {
            ...publicSettings,
            bankTransferEnabled: paymentCfg.bankTransferEnabled,
            paymentLinkEnabled: paymentCfg.paymentLink.enabled,
            paymentLinkUrl: paymentCfg.paymentLink.url,
            paymentLinkProviderName: paymentCfg.paymentLink.providerName,
            paymentLinkLabel: paymentCfg.paymentLink.label,
            paymentLinkNote: paymentCfg.paymentLink.note,
            paymentLinkRequireReceipt: paymentCfg.paymentLink.requireReceipt,
            paymentLinkBankName: paymentCfg.paymentLink.bankName,
            paymentLinkAccountNumber: paymentCfg.paymentLink.accountNumber,
            paymentLinkAccountName: paymentCfg.paymentLink.accountName,
            paymentLinkExpiryMinutes: paymentCfg.paymentLink.expiryMinutes,
            googleClientId: publicSettings.googleClientId || this.env.GOOGLE_CLIENT_ID || '',
          },
          smsCountriesCount: db.smsCountries.filter((c) => c.active).length,
          smsServices: db.smsServices.filter((s) => s.active),
          boostingServices: db.boostingServices.filter((b) => b.active),
          marketplaceListings: db.marketplaceListings.filter((l) => l.active),
          marketplaceCategories: db.marketplaceCategories,
          customSections: db.customSections
            .filter((s) => s.active)
            .map((s) => ({
              ...s,
              products: s.products.filter((p) => p.active),
            })),
        });
      }

      // --- PUBLIC PRIVACY-SAFE RECENT ACTIVITY FEED ---
      if (method === 'GET' && pathname === '/api/public/recent-activity') {
        const db = this.db;
        const maskBuyer = (rawName?: string, rawEmail?: string): string => {
          const source = (rawName || rawEmail || 'User').trim();
          const lettersOnly = source.replace(/[^a-zA-Z0-9]/g, '');
          const base = (lettersOnly || source).slice(0, 2);
          if (!base) return 'Us****';
          const formatted = base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
          return `${formatted}****`;
        };
        const userById = new Map(db.users.map((u) => [u.id, u]));

        const activities: Array<{
          id: string;
          buyer: string;
          item: string;
          kind: 'marketplace' | 'sms' | 'boosting' | 'section';
          createdAt: string;
        }> = [];

        for (const v of db.vaultItems) {
          if (v.adminCleared) continue;
          const usr = userById.get(v.userId);
          activities.push({
            id: `v_${v.id}`,
            buyer: maskBuyer(v.buyerName || usr?.name, v.buyerEmail || usr?.email),
            item: v.title || 'Digital Product',
            kind: v.sourceType === 'section' ? 'section' : 'marketplace',
            createdAt: v.createdAt,
          });
        }

        for (const o of db.smsOrders) {
          if (o.adminCleared || o.status === 'cancelled' || o.status === 'expired') continue;
          const usr = userById.get(o.userId);
          activities.push({
            id: `s_${o.id}`,
            buyer: maskBuyer(usr?.name, o.userEmail || usr?.email),
            item: o.serviceName || 'Virtual Number',
            kind: 'sms',
            createdAt: o.createdAt,
          });
        }

        for (const b of db.boostingOrders) {
          if (b.adminCleared || b.status === 'cancelled') continue;
          const usr = userById.get(b.userId);
          activities.push({
            id: `b_${b.id}`,
            buyer: maskBuyer(usr?.name, b.userEmail || usr?.email),
            item: b.serviceName || b.platform || 'Social Boost',
            kind: 'boosting',
            createdAt: b.createdAt,
          });
        }

        activities.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

        return okJson({ activities: activities.slice(0, 12) });
      }

      // --- AUTH ---
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(request);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || !password) {
          return errJson('Email and password are required', 400);
        }
        const db = this.db;
        const user = db.users.find((u) => u.email.toLowerCase() === email);
        if (!user || !(await verifyPasswordWeb(password, user.passwordHash))) {
          return errJson('Invalid email address or password', 401);
        }
        if ((user.role === 'admin' || this.isMainAdminUser(user)) && user.status !== 'active') {
          user.status = 'active';
          this.persistKeys('users');
        }
        if (user.status === 'suspended') {
          return errJson('This account is suspended. Reach out to support.', 403);
        }
        if (db.settings.maintenanceMode && user.role !== 'admin') {
          return errJson('Maintenance mode is active. Only our team can sign in right now.', 503);
        }
        if (
          db.settings.requireEmailVerification !== false &&
          user.role !== 'admin' &&
          user.emailVerified === false
        ) {
          return errJson('Please verify your email address before signing in.', 403);
        }
        user.lastLoginAt = new Date().toISOString();
        this.persistKeys('users');
        const token = await signTokenWeb(
          user.id,
          this.sessionSecret!,
          db.settings.authSessionEpoch ?? 1,
        );
        return okJson({ token, user: toPublicUser(user) });
      }

      if (method === 'POST' && pathname === '/api/auth/signup') {
        const db = this.db;
        if (db.settings.maintenanceMode) {
          return errJson('Registrations are paused during maintenance.', 503);
        }
        if (db.settings.allowNewSignups === false) {
          return errJson('New account registrations are currently paused.', 403);
        }
        const body = await readJsonBody(request);
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const referralCodeInput = String(body.referralCode || '').trim().toUpperCase();

        if (!name || name.length < 2) {
          return errJson('Please provide your full name', 400);
        }
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return errJson('Please provide a valid email address', 400);
        }
        const emailDomain = email.split('@')[1] || '';
        const blockedDomains = (db.settings.blockedEmailDomains || []).map((d) =>
          String(d || '').trim().toLowerCase(),
        );
        if (emailDomain && blockedDomains.includes(emailDomain)) {
          return errJson('Registrations from this email domain are currently blocked.', 403);
        }
        const blockedNames = (db.settings.blockedNameKeywords || [])
          .map((kw) => String(kw || '').trim().toLowerCase())
          .filter(Boolean);
        const lowerName = name.toLowerCase();
        if (blockedNames.some((kw) => lowerName.includes(kw))) {
          return errJson('That display name contains a restricted keyword.', 403);
        }
        if (password.length < 6) {
          return errJson('Password must be at least 6 characters', 400);
        }
        if (db.users.some((u) => u.email.toLowerCase() === email)) {
          return errJson('An account with this email already exists', 409);
        }

        const passwordHash = await hashPasswordWeb(password);

        if (db.settings.requireEmailVerification !== false) {
          const nowMs = Date.now();
          const existingPending = (db.pendingSignups || []).find(
            (p) => p.email.toLowerCase() === email && p.expiresAt > nowMs,
          );
          if (
            existingPending &&
            existingPending.lastSentAt > 0 &&
            nowMs - existingPending.lastSentAt < OTP_RESEND_COOLDOWN_MS
          ) {
            const waitSec = Math.ceil(
              (OTP_RESEND_COOLDOWN_MS - (nowMs - existingPending.lastSentAt)) / 1000,
            );
            return jsonResponse(
              {
                error: `A verification code was recently sent. Please wait ${waitSec}s before requesting a new one.`,
                cooldownSeconds: waitSec,
              },
              429,
              request,
              this.env,
            );
          }

          const sessionId = randomHex(24);
          const code = generateSixDigitCodeWeb();
          const expiresAt = nowMs + OTP_EXPIRES_MS;

          db.pendingSignups = (db.pendingSignups || []).filter(
            (p) => p.expiresAt > nowMs && p.email.toLowerCase() !== email,
          );
          db.pendingSignups.unshift({
            email,
            name,
            passwordHash,
            referralCodeInput: referralCodeInput || undefined,
            sessionId,
            codeHash: await this.hashVerificationCodeWeb(email, sessionId, code),
            expiresAt,
            attempts: 0,
            resendCount: 0,
            lastSentAt: nowMs,
          });
          this.persistKeys('pendingSignups');

          const mailRes = await sendVerificationCodeEmailWeb({
            to: email,
            name,
            code,
            expiresInMinutes: OTP_EXPIRES_IN_MINUTES,
            settings: db.settings,
            envResendApiKey: this.env.RESEND_API_KEY,
            envResendFrom: this.env.RESEND_FROM || this.env.SMTP_FROM,
          });

          if (!mailRes.delivered) {
            db.pendingSignups = (db.pendingSignups || []).filter(
              (p) => p.sessionId !== sessionId,
            );
            this.persistKeys('pendingSignups');
            return jsonResponse(
              {
                mailSent: false,
                error:
                  mailRes.error ||
                  'Email delivery failed. Please check your email address and try again.',
              },
              502,
              request,
              this.env,
            );
          }

          return okJson({
            requiresVerification: true,
            email,
            sessionId,
            expiresAt,
            cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
            mailSent: true,
            message: 'We’ve sent a 6-digit verification code to your email address.',
          });
        }

        const newUser = this.createRegisteredUserRecord({
          name,
          email,
          passwordHash,
          referralCodeInput,
          authProvider: 'email',
        });
        const token = await signTokenWeb(
          newUser.id,
          this.sessionSecret!,
          db.settings.authSessionEpoch ?? 1,
        );
        return okJson({ token, user: toPublicUser(newUser) }, 201);
      }

      if (method === 'POST' && pathname === '/api/auth/signup/verify') {
        const db = this.db;
        const body = await readJsonBody(request);
        const email = String(body.email || '').trim().toLowerCase();
        const sessionId = String(body.sessionId || '').trim();
        const code = String(body.code || '').trim().replace(/\s+/g, '');
        if (!email || !/^\d{6}$/.test(code)) {
          return errJson('Enter the 6-digit verification code sent to your email.', 400);
        }
        const nowMs = Date.now();
        const pendingList = db.pendingSignups || [];
        const pending = pendingList.find((p) => p.email.toLowerCase() === email);
        if (!pending) {
          return errJson('No pending verification found for this email. Please sign up again.', 400);
        }
        if (!sessionId || !pending.sessionId || !safeEqualStringsWeb(pending.sessionId, sessionId)) {
          return errJson('Verification session mismatch. Please restart registration.', 403);
        }
        if (nowMs > pending.expiresAt) {
          return jsonResponse(
            {
              error: 'Verification code has expired. Please tap Resend Code to get a new one.',
              expired: true,
            },
            400,
            request,
            this.env,
          );
        }
        if (pending.attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
          db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
          this.persistKeys('pendingSignups');
          return errJson('Too many invalid attempts. Please register again.', 429);
        }

        const expectedBytes = hexToBytes(pending.codeHash);
        const providedHex = await this.hashVerificationCodeWeb(email, pending.sessionId, code);
        const providedBytes = hexToBytes(providedHex);
        if (!expectedBytes || !providedBytes || !timingSafeEqualBytes(expectedBytes, providedBytes)) {
          pending.attempts += 1;
          const remaining = OTP_MAX_VERIFY_ATTEMPTS - pending.attempts;
          if (remaining <= 0) {
            db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
            this.persistKeys('pendingSignups');
            return jsonResponse(
              {
                error: 'Too many invalid verification attempts. Please register again.',
                locked: true,
              },
              429,
              request,
              this.env,
            );
          }
          this.persistKeys('pendingSignups');
          return jsonResponse(
            {
              error: `Incorrect verification code. Please check your email and try again (${remaining} attempt${remaining === 1 ? '' : 's'} left).`,
              remainingAttempts: remaining,
            },
            400,
            request,
            this.env,
          );
        }

        if (db.users.some((u) => u.email.toLowerCase() === email)) {
          db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
          this.persistKeys('pendingSignups');
          return errJson('An account with this email already exists.', 409);
        }

        db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
        const newUser = this.createRegisteredUserRecord({
          name: pending.name,
          email: pending.email,
          passwordHash: pending.passwordHash,
          referralCodeInput: pending.referralCodeInput,
          authProvider: 'email',
          emailVerifiedAt: new Date().toISOString(),
        });
        const token = await signTokenWeb(
          newUser.id,
          this.sessionSecret!,
          db.settings.authSessionEpoch ?? 1,
        );
        return okJson({ token, user: toPublicUser(newUser) }, 201);
      }

      if (method === 'POST' && pathname === '/api/auth/signup/resend') {
        const db = this.db;
        const body = await readJsonBody(request);
        const email = String(body.email || '').trim().toLowerCase();
        const sessionId = String(body.sessionId || '').trim();
        if (!email) {
          return errJson('Email address is required', 400);
        }
        const pendingList = db.pendingSignups || [];
        const pending = pendingList.find((p) => p.email.toLowerCase() === email);
        if (!pending) {
          return errJson('No pending registration found. Please fill out the signup form again.', 404);
        }
        if (!sessionId || !pending.sessionId || !safeEqualStringsWeb(pending.sessionId, sessionId)) {
          return errJson('Verification session mismatch. Please restart registration.', 403);
        }
        const nowMs = Date.now();
        if ((pending.resendCount || 0) >= OTP_MAX_RESENDS) {
          return errJson('Resend limit reached for this session. Please restart registration.', 429);
        }
        if (pending.lastSentAt > 0 && nowMs - pending.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
          const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (nowMs - pending.lastSentAt)) / 1000);
          return jsonResponse(
            {
              error: `Please wait ${waitSec}s before requesting another code.`,
              cooldownSeconds: waitSec,
            },
            429,
            request,
            this.env,
          );
        }

        const code = generateSixDigitCodeWeb();
        const expiresAt = nowMs + OTP_EXPIRES_MS;
        pending.codeHash = await this.hashVerificationCodeWeb(email, pending.sessionId, code);
        pending.expiresAt = expiresAt;
        pending.attempts = 0;
        pending.lastSentAt = nowMs;
        this.persistKeys('pendingSignups');

        const mailRes = await sendVerificationCodeEmailWeb({
          to: email,
          name: pending.name,
          code,
          expiresInMinutes: OTP_EXPIRES_IN_MINUTES,
          settings: db.settings,
          envResendApiKey: this.env.RESEND_API_KEY,
          envResendFrom: this.env.RESEND_FROM || this.env.SMTP_FROM,
        });

        if (!mailRes.delivered) {
          pending.lastSentAt = nowMs - (OTP_RESEND_COOLDOWN_MS - 10_000);
          this.persistKeys('pendingSignups');
          return jsonResponse(
            {
              ok: false,
              mailSent: false,
              cooldownSeconds: 10,
              error:
                mailRes.error ||
                'Email delivery failed. Please verify your email address and try again.',
            },
            502,
            request,
            this.env,
          );
        }

        pending.resendCount = (pending.resendCount || 0) + 1;
        this.persistKeys('pendingSignups');

        return okJson({
          ok: true,
          mailSent: true,
          expiresAt,
          cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
          message: 'We’ve sent a 6-digit verification code to your email address.',
        });
      }

      if (method === 'POST' && pathname === '/api/auth/google') {
        const db = this.db;
        const settings = db.settings;
        if (!settings.googleAuthEnabled) {
          return errJson('Google Sign-In is currently disabled by Admin.', 403);
        }
        const expectedClientId = (settings.googleClientId || this.env.GOOGLE_CLIENT_ID || '').trim();
        if (!expectedClientId) {
          return errJson('Google Client ID is not configured yet.', 400);
        }
        const body = await readJsonBody(request);
        const credential = String(body.credential || '').trim();
        const referralCodeInput = String(body.referralCode || '').trim().toUpperCase();
        if (!credential) {
          return errJson('Missing Google sign-in token', 400);
        }

        try {
          const verifyResp = await fetch(
            `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
          );
          if (!verifyResp.ok) {
            return errJson('Google sign-in token could not be verified', 401);
          }
          const info = (await verifyResp.json()) as {
            aud?: string;
            email?: string;
            email_verified?: string | boolean;
            name?: string;
            picture?: string;
            exp?: string;
          };
          const email = String(info.email || '').trim().toLowerCase();
          const verified = info.email_verified === true || info.email_verified === 'true';
          const expMs = info.exp ? Number(info.exp) * 1000 : Date.now() + 60_000;
          if (!email || !verified || info.aud !== expectedClientId || expMs < Date.now()) {
            return errJson('Google token verification failed or mismatched Client ID', 401);
          }

          const existing = db.users.find((u) => u.email.toLowerCase() === email);
          if (existing) {
            if (existing.status === 'suspended') {
              return errJson('This account is suspended. Reach out to support.', 403);
            }
            if (settings.maintenanceMode && existing.role !== 'admin') {
              return errJson('Maintenance mode is active. Only our team can sign in right now.', 503);
            }
            existing.lastLoginAt = new Date().toISOString();
            existing.emailVerified = true;
            if (!existing.avatarUrl && info.picture) {
              existing.avatarUrl = info.picture;
            }
            this.persistKeys('users');
            const token = await signTokenWeb(
              existing.id,
              this.sessionSecret!,
              db.settings.authSessionEpoch ?? 1,
            );
            return okJson({ token, user: toPublicUser(existing) });
          }

          if (settings.maintenanceMode) {
            return errJson('Registrations are paused during maintenance.', 503);
          }
          if (settings.allowNewSignups === false) {
            return errJson('New account registrations are currently paused.', 403);
          }

          const newUser = this.createRegisteredUserRecord({
            name: String(info.name || email.split('@')[0]).trim(),
            email,
            passwordHash: await hashPasswordWeb(randomHex(24)),
            referralCodeInput,
            authProvider: 'google',
            avatarUrl: info.picture,
          });
          const token = await signTokenWeb(
            newUser.id,
            this.sessionSecret!,
            db.settings.authSessionEpoch ?? 1,
          );
          return okJson({ token, user: toPublicUser(newUser) }, 201);
        } catch (err) {
          console.error('Google tokeninfo verification error:', err);
          return errJson('Could not reach Google verification service. Try again.', 502);
        }
      }

      // All routes below require authentication
      const auth = await this.authenticate(request, {
        allowDuringMaintenance: method === 'GET' && pathname === '/api/auth/me',
      });
      if ('errorResponse' in auth) {
        return auth.errorResponse;
      }
      const currentUser = auth.user;
      const db = this.db;

      if (method === 'GET' && pathname === '/api/auth/me') {
        return okJson({
          user: toPublicUser(currentUser),
          maintenanceMode: Boolean(db.settings.maintenanceMode),
        });
      }

      // --- USER DASHBOARD OVERVIEW & UNIFIED ORDERS ---
      if (method === 'GET' && pathname === '/api/dashboard/overview') {
        this.expireTimedOutSmsOrders();
        const smsOrders = db.smsOrders.filter((o) => o.userId === currentUser.id);
        const boostingOrders = db.boostingOrders.filter((o) => o.userId === currentUser.id);
        const vaultItems = db.vaultItems.filter((v) => v.userId === currentUser.id);
        const transactions = db.transactions
          .filter((t) => t.userId === currentUser.id)
          .slice(0, 12);
        const notifications = db.notifications.filter(
          (n) => n.targetUserId === 'all' || n.targetUserId === currentUser.id,
        );
        const unreadNotifications = notifications.filter(
          (n) => !n.readBy.includes(currentUser.id),
        ).length;
        const referralsCount = db.users.filter((u) => u.referredBy === currentUser.id).length;

        return okJson({
          user: toPublicUser(currentUser),
          stats: {
            activeSmsCount: smsOrders.filter((o) => o.status === 'waiting').length,
            totalSmsCount: smsOrders.length,
            activeBoostingCount: boostingOrders.filter(
              (o) =>
                o.status === 'pending' || o.status === 'processing' || o.status === 'refilling',
            ).length,
            vaultCount: vaultItems.length,
            referralsCount,
            unreadNotifications,
          },
          recentTransactions: transactions,
          notifications: notifications.slice(0, 5),
          tutorials: db.tutorials.slice(0, 3),
        });
      }

      if (method === 'GET' && pathname === '/api/orders/all') {
        this.expireTimedOutSmsOrders();
        return okJson({
          vaultItems: db.vaultItems.filter((v) => v.userId === currentUser.id),
          smsOrders: db.smsOrders.filter((s) => s.userId === currentUser.id),
          boostingOrders: db.boostingOrders.filter((b) => b.userId === currentUser.id),
          balance: currentUser.balance,
        });
      }

      // --- SMS VERIFICATION ---
      if (method === 'GET' && pathname === '/api/sms/catalog') {
        return okJson({
          countries: db.smsCountries.filter((c) => c.active),
          services: db.smsServices.filter((s) => s.active),
          pricing: resolveManesmsPricingConfig(db.settings),
          providerConfigured: Boolean((this.env.MANESMS_API_KEY || '').trim()),
        });
      }

      // Full ManeSMS live catalog (all 197+ countries & 989+ services, cached 10 min for low-network speed)
      if (method === 'GET' && pathname === '/api/sms/provider/catalog') {
        const apiKey = (this.env.MANESMS_API_KEY || '').trim();
        const pricing = resolveManesmsPricingConfig(db.settings);
        if (!apiKey) {
          return okJson({
            configured: false,
            countries: [],
            services: [],
            pricing,
          });
        }
        const now = Date.now();
        if (
          maneCatalogCacheWorker &&
          now - maneCatalogCacheWorker.at < 10 * 60 * 1000 &&
          maneCatalogCacheWorker.countries.length > 0 &&
          maneCatalogCacheWorker.services.length > 0
        ) {
          return okJson({
            configured: true,
            cached: true,
            countries: maneCatalogCacheWorker.countries,
            services: maneCatalogCacheWorker.services,
            pricing,
          });
        }
        const [cntRes, svcRes] = await Promise.all([
          callManesms(apiKey, { action: 'getCountries' }, 12_000),
          callManesms(apiKey, { action: 'getServicesList' }, 12_000),
        ]);
        const countries = parseManesmsCountries(cntRes.text);
        const services = parseManesmsServices(svcRes.text);
        if (countries.length > 0 && services.length > 0) {
          maneCatalogCacheWorker = { at: now, countries, services };
        }
        return okJson({
          configured: true,
          cached: false,
          countries,
          services,
          pricing,
        });
      }

      // Full ManeSMS live price tiers via getPricesV2 (fallback to getPrices)
      if (method === 'GET' && pathname === '/api/sms/provider/prices') {
        const apiKey = (this.env.MANESMS_API_KEY || '').trim();
        const country = String(url.searchParams.get('country') || '').trim();
        const service = String(url.searchParams.get('service') || '').trim();
        const pricing = resolveManesmsPricingConfig(db.settings);
        if (!apiKey) {
          return errJson('Live SMS provider is not configured on the server.', 503);
        }
        if (!country || !service) {
          return errJson('Country and service are required.', 400);
        }
        if (!/^[a-zA-Z0-9_-]{1,24}$/.test(service) || !/^[a-zA-Z0-9]{1,8}$/.test(country)) {
          return errJson('Invalid country or service code.', 400);
        }
        const v2Res = await callManesms(
          apiKey,
          { action: 'getPricesV2', country, service },
          12_000,
        );
        let parsedV2 = parseManesmsPricesV2(v2Res.text, country, service, pricing);
        if (parsedV2.tiers.length === 0) {
          const v1Res = await callManesms(
            apiKey,
            { action: 'getPrices', country, service },
            10_000,
          );
          const v1Tiers = parseManesmsPricesV1Fallback(v1Res.text, country, service, pricing);
          parsedV2 = { tiers: v1Tiers, saleAveragePriceUsd: parsedV2.saleAveragePriceUsd };
        }
        return okJson({
          country,
          service,
          tiers: parsedV2.tiers,
          saleAveragePriceUsd: parsedV2.saleAveragePriceUsd,
          pricing,
        });
      }

      if (method === 'GET' && pathname === '/api/sms/orders') {
        this.expireTimedOutSmsOrders();
        await this.syncManesmsWaitingOrders(currentUser.id);
        const orders = db.smsOrders.filter((o) => o.userId === currentUser.id);
        return okJson({ orders, balance: currentUser.balance });
      }

      if (method === 'POST' && pathname === '/api/sms/rent') {
        if (db.settings.enableSmsService === false) {
          return errJson('Virtual SMS verification is temporarily paused.', 403);
        }
        const body = await readJsonBody(request);
        const promoCodeStr = String(body.promoCode || '').trim().toUpperCase();

        // Direct live ManeSMS tier rental (all 197+ countries, 989+ services, exact fixedPrice tier)
        if (body.provider === 'manesms' && body.serviceCode && body.countryId) {
          const apiKey = (this.env.MANESMS_API_KEY || '').trim();
          if (!apiKey) {
            return errJson('Live SMS provider is not configured on the server.', 503);
          }
          const serviceCode = String(body.serviceCode || '').trim();
          const serviceName = String(body.serviceName || serviceCode).trim().slice(0, 80);
          const countryCode = String(body.countryId || '').trim();
          const countryName = String(body.countryName || countryCode).trim().slice(0, 80);
          const tierUsdPrice = Number(body.tierUsdPrice || 0);
          const fixedPrice = Boolean(body.fixedPrice && tierUsdPrice > 0);
          if (!/^[a-zA-Z0-9_-]{1,24}$/.test(serviceCode) || !/^[a-zA-Z0-9]{1,8}$/.test(countryCode)) {
            return errJson('Invalid service or country selection.', 400);
          }
          if (!Number.isFinite(tierUsdPrice) || tierUsdPrice <= 0) {
            return errJson('Please select a valid price tier.', 400);
          }

          const pricing = resolveManesmsPricingConfig(db.settings);
          const baseNgn = convertManesmsUsdToNgn(tierUsdPrice, pricing);
          const smsFlash = applyFlashSaleDiscount(baseNgn, db.settings, 'sms');
          const salePrice = smsFlash.active ? Math.max(pricing.minPriceNgn, smsFlash.finalAmount) : baseNgn;
          let price = salePrice;
          let appliedPromo: PromoCode | undefined;
          if (promoCodeStr) {
            if (db.settings.allowPromoCodes === false) {
              return errJson('Promo codes are currently disabled.', 403);
            }
            appliedPromo = db.promoCodes.find(
              (p) => p.active && p.code.toUpperCase() === promoCodeStr && p.uses < p.maxUses,
            );
            if (!appliedPromo) {
              return errJson('Coupon code is invalid or expired', 400);
            }
            price =
              appliedPromo.discountType === 'percent'
                ? Math.max(50, Math.round(salePrice * (1 - appliedPromo.value / 100)))
                : Math.max(50, salePrice - appliedPromo.value);
          }
          if (currentUser.balance < price) {
            return errJson(
              `Insufficient wallet balance. You need ${db.settings.currencySymbol}${price.toLocaleString()}.`,
              400,
            );
          }

          const rentRes = await rentManesmsNumber(apiKey, serviceCode, countryCode, {
            maxPriceUsd: tierUsdPrice,
            fixedPrice,
          });
          if (!rentRes.ok) {
            return errJson(
              rentRes.error,
              rentRes.raw.includes('NO_NUMBERS') ? 404 : rentRes.raw.includes('PRICE_CHANGED') ? 409 : 502,
            );
          }

          const now = Date.now();
          const orderId = makeId('sms');
          currentUser.balance -= price;
          if (appliedPromo) appliedPromo.uses += 1;
          const smsExpiryMins = Math.max(5, Math.min(120, Number(db.settings.smsOrderExpiryMinutes ?? 15)));
          const order: DatabaseState['smsOrders'][number] = {
            id: orderId,
            userId: currentUser.id,
            userEmail: currentUser.email,
            serviceId: `ms_${serviceCode}`,
            serviceName,
            countryId: `mc_${countryCode}`,
            countryName,
            phoneNumber: rentRes.data.phoneNumber,
            price,
            status: 'waiting',
            createdAt: new Date(now).toISOString(),
            expiresAt: new Date(now + smsExpiryMins * 60 * 1000).toISOString(),
            provider: 'manesms',
            providerActivationId: rentRes.data.activationId,
            providerCostUsd: rentRes.data.costUsd || tierUsdPrice,
            providerStatus: 'waiting',
          };
          db.smsOrders.unshift(order);
          const smsTxId = makeId('tx');
          const smsNowIso = new Date(now).toISOString();
          const descSuffix = `ManeSMS Live${appliedPromo ? ` · ${appliedPromo.code}` : ''}`;
          db.transactions.unshift({
            id: smsTxId,
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            type: 'purchase',
            amount: price,
            status: 'completed',
            description: `SMS Rental: ${serviceName} (${countryName}) [${descSuffix}]`,
            createdAt: smsNowIso,
          });
          this.recordAccountingEntry({
            kind: 'order',
            sourceId: order.id,
            category: 'SMS Verification',
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            title: `${serviceName} (${countryName})`,
            detail: `Number: ${rentRes.data.phoneNumber} · ${descSuffix}`,
            amount: price,
            status: order.status,
            createdAt: smsNowIso,
          });
          this.recordAccountingEntry({
            kind: 'transaction',
            sourceId: smsTxId,
            category: 'purchase',
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            title: 'SMS RENTAL',
            detail: `SMS Rental: ${serviceName} (${countryName}) [${descSuffix}]`,
            amount: price,
            status: 'completed',
            createdAt: smsNowIso,
          });
          this.addAdminAlert(
            'New SMS Number Rented',
            `${currentUser.email} rented ${serviceName} (${countryName}) · ${rentRes.data.phoneNumber}`,
            'order',
          );
          this.persistKeys(
            'users',
            'smsOrders',
            'transactions',
            'accountingRecords',
            'adminAlerts',
            'promoCodes',
          );
          this.scheduleNextSmsExpiryAlarm();
          return okJson({ order, balance: currentUser.balance }, 201);
        }

        const serviceId = String(body.serviceId || '');
        const countryId = String(body.countryId || '');
        const tier = body.tier === 'alternate' ? 'alternate' : 'prime';

        const service = db.smsServices.find((s) => s.id === serviceId && s.active);
        const country = db.smsCountries.find((c) => c.id === countryId && c.active);
        if (!service || !country) {
          return errJson('Selected SMS service or country is unavailable', 404);
        }

        const basePrice = Math.round(service.basePrice * country.multiplier);
        const altMode = db.settings.smsAlternateMode === 'markup' ? 'markup' : 'discount';
        const rawAltPct = Math.max(0, Number(db.settings.smsAlternateDiscountPct ?? 15));
        const altPct = Math.min(altMode === 'markup' ? 500 : 90, rawAltPct);
        const tierPrice =
          tier === 'alternate'
            ? altMode === 'markup'
              ? Math.max(50, Math.round(basePrice * (1 + altPct / 100)))
              : Math.max(50, Math.round(basePrice * (1 - altPct / 100)))
            : basePrice;
        const smsFlash = applyFlashSaleDiscount(tierPrice, db.settings, 'sms');
        const saleTierPrice = smsFlash.active ? Math.max(50, smsFlash.finalAmount) : tierPrice;

        let price = saleTierPrice;
        let appliedPromo: PromoCode | undefined;
        if (promoCodeStr) {
          if (db.settings.allowPromoCodes === false) {
            return errJson('Promo codes are currently disabled.', 403);
          }
          appliedPromo = db.promoCodes.find(
            (p) => p.active && p.code.toUpperCase() === promoCodeStr && p.uses < p.maxUses,
          );
          if (!appliedPromo) {
            return errJson('Coupon code is invalid or expired', 400);
          }
          if (appliedPromo.discountType === 'percent') {
            price = Math.max(50, Math.round(saleTierPrice * (1 - appliedPromo.value / 100)));
          } else {
            price = Math.max(50, saleTierPrice - appliedPromo.value);
          }
        }

        if (currentUser.balance < price) {
          return errJson(
            `Insufficient wallet balance. You need ${db.settings.currencySymbol}${price.toLocaleString()}.`,
            400,
          );
        }

        const poolMatch = db.smsPool.find(
          (p) =>
            !p.used &&
            p.countryId === country.id &&
            (!p.serviceId || p.serviceId === service.id),
        );

        const maneKey = (this.env.MANESMS_API_KEY || '').trim();
        let phoneNumber = poolMatch ? poolMatch.phoneNumber : 'Awaiting number';
        let provider: 'manesms' | 'pool' | undefined = poolMatch ? 'pool' : undefined;
        let providerActivationId: string | undefined;
        let providerCostUsd: number | undefined;
        let providerStatus: string | undefined;

        if (!poolMatch && maneKey) {
          const svcCode = resolveManesmsServiceCode(service);
          const cntCode = resolveManesmsCountry(country);
          if (!svcCode) {
            return errJson(
              `Service "${service.name}" is not mapped to an SMS provider code yet.`,
              400,
            );
          }
          if (!cntCode) {
            return errJson(
              `Country "${country.name}" is missing a valid ISO code for the SMS provider.`,
              400,
            );
          }
          const rentRes = await rentManesmsNumber(maneKey, svcCode, cntCode);
          if (!rentRes.ok) {
            return errJson(rentRes.error, rentRes.raw.includes('NO_NUMBERS') ? 404 : 502);
          }
          phoneNumber = rentRes.data.phoneNumber;
          provider = 'manesms';
          providerActivationId = rentRes.data.activationId;
          providerCostUsd = rentRes.data.costUsd || undefined;
          providerStatus = 'waiting';
        }

        const now = Date.now();
        const orderId = makeId('sms');

        currentUser.balance -= price;
        if (service.stock > 0) service.stock -= 1;
        if (appliedPromo) appliedPromo.uses += 1;

        const tierLabel =
          tier === 'alternate'
            ? db.settings.smsAlternateLabel || 'Alternate'
            : db.settings.smsPrimeLabel || 'Prime';

        const smsExpiryMins = Math.max(5, Math.min(120, Number(db.settings.smsOrderExpiryMinutes ?? 15)));
        const order: DatabaseState['smsOrders'][number] = {
          id: orderId,
          userId: currentUser.id,
          userEmail: currentUser.email,
          serviceId: service.id,
          serviceName: service.name,
          countryId: country.id,
          countryName: country.name,
          phoneNumber,
          price,
          status: 'waiting',
          createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + smsExpiryMins * 60 * 1000).toISOString(),
          ...(provider ? { provider } : {}),
          ...(providerActivationId ? { providerActivationId } : {}),
          ...(providerCostUsd != null ? { providerCostUsd } : {}),
          ...(providerStatus ? { providerStatus } : {}),
        };

        if (poolMatch) {
          poolMatch.used = true;
          poolMatch.assignedOrderId = orderId;
          if (poolMatch.presetOtp) {
            order.status = 'received';
            order.otpCode = poolMatch.presetOtp;
            order.smsText = service.sampleTemplate.replace('{{CODE}}', poolMatch.presetOtp);
          }
        }

        db.smsOrders.unshift(order);
        const smsTxId = makeId('tx');
        const smsNowIso = new Date(now).toISOString();
        const descSuffix = `${tierLabel}${appliedPromo ? ` · ${appliedPromo.code}` : ''}`;
        db.transactions.unshift({
          id: smsTxId,
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          type: 'purchase',
          amount: price,
          status: 'completed',
          description: `SMS Rental: ${service.name} (${country.name}) [${descSuffix}]`,
          createdAt: smsNowIso,
        });
        this.recordAccountingEntry({
          kind: 'order',
          sourceId: order.id,
          category: 'SMS Verification',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: `${service.name} (${country.name})`,
          detail: `Number: ${phoneNumber} · ${descSuffix}`,
          amount: price,
          status: order.status,
          createdAt: smsNowIso,
        });
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: smsTxId,
          category: 'purchase',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: 'SMS RENTAL',
          detail: `SMS Rental: ${service.name} (${country.name}) [${descSuffix}]`,
          amount: price,
          status: 'completed',
          createdAt: smsNowIso,
        });
        this.addAdminAlert(
          'New SMS Number Rented',
          `${currentUser.email} rented ${service.name} (${country.name} · ${tierLabel}) · ${phoneNumber}`,
          'order',
        );
        this.persistKeys(
          'users',
          'smsServices',
          'smsPool',
          'smsOrders',
          'transactions',
          'accountingRecords',
          'adminAlerts',
          'promoCodes',
        );
        this.scheduleNextSmsExpiryAlarm();
        return okJson({ order, balance: currentUser.balance }, 201);
      }

      const smsCheckMatch = pathname.match(/^\/api\/sms\/orders\/([^/]+)\/check-otp$/);
      if (method === 'POST' && smsCheckMatch) {
        this.expireTimedOutSmsOrders();
        const orderId = decodeURIComponent(smsCheckMatch[1]);
        const order = db.smsOrders.find((o) => o.id === orderId && o.userId === currentUser.id);
        if (!order) return errJson('SMS order not found', 404);
        if (order.status === 'waiting' && order.provider === 'manesms' && order.providerActivationId) {
          await this.syncManesmsWaitingOrders(currentUser.id, order.id);
        }
        if (order.status === 'cancelled') {
          return errJson('This number was already cancelled and refunded.', 400);
        }
        return okJson({ order, balance: currentUser.balance });
      }

      const smsReqAnotherMatch = pathname.match(/^\/api\/sms\/orders\/([^/]+)\/request-another$/);
      if (method === 'POST' && smsReqAnotherMatch) {
        this.expireTimedOutSmsOrders();
        const orderId = decodeURIComponent(smsReqAnotherMatch[1]);
        const order = db.smsOrders.find((o) => o.id === orderId && o.userId === currentUser.id);
        if (!order) return errJson('SMS order not found', 404);
        if (order.status === 'cancelled' || order.status === 'expired') {
          return errJson('Cannot request another code on a closed or expired number', 400);
        }
        if (order.status === 'received' || Boolean(order.otpCode)) {
          return errJson(
            'Code already received for this number. You cannot request another code.',
            400,
          );
        }
        if (order.provider === 'manesms' && order.providerActivationId) {
          const maneKey = (this.env.MANESMS_API_KEY || '').trim();
          if (maneKey) {
            const retryRes = await callManesms(maneKey, {
              action: 'setStatus',
              id: order.providerActivationId,
              status: 3,
            });
            if (retryRes.text.toUpperCase().includes('NO_ACTIVATION')) {
              this.refundManesmsCancelledOrder(order);
              return errJson('Activation expired on provider and has been refunded.', 400);
            }
          }
        }
        order.status = 'waiting';
        order.otpCode = undefined;
        order.smsText = 'Waiting for another OTP code.';
        order.expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        this.addAdminAlert(
          'SMS New OTP Requested',
          `${currentUser.email} requested another OTP for ${order.serviceName} (${order.phoneNumber})`,
          'order',
        );
        this.persistKeys('smsOrders', 'adminAlerts');
        this.scheduleNextSmsExpiryAlarm();
        return okJson({ order });
      }

      const smsCancelMatch = pathname.match(/^\/api\/sms\/orders\/([^/]+)\/cancel$/);
      if (method === 'POST' && smsCancelMatch) {
        this.expireTimedOutSmsOrders();
        const orderId = decodeURIComponent(smsCancelMatch[1]);
        const order = db.smsOrders.find((o) => o.id === orderId && o.userId === currentUser.id);
        if (!order) return errJson('SMS order not found', 404);
        if (order.status === 'expired') {
          return okJson({ order, balance: currentUser.balance });
        }
        if (order.status !== 'waiting') {
          return errJson('Only waiting orders without an OTP can be cancelled for refund', 400);
        }
        if (order.provider === 'manesms' && order.providerActivationId) {
          const maneKey = (this.env.MANESMS_API_KEY || '').trim();
          if (maneKey) {
            const cancelRes = await callManesms(maneKey, {
              action: 'setStatus',
              id: order.providerActivationId,
              status: 8,
            });
            if (cancelRes.text.toUpperCase().includes('EARLY_CANCEL_DENIED')) {
              return errJson(translateManesmsError(cancelRes.text), 400);
            }
            order.providerStatus = 'cancelled';
          }
        }
        order.status = 'cancelled';
        currentUser.balance += order.price;
        const poolItem = db.smsPool.find((p) => p.assignedOrderId === order.id);
        if (poolItem) {
          poolItem.used = false;
          poolItem.assignedOrderId = undefined;
        }
        const cancelNow = new Date().toISOString();
        const cancelTxId = makeId('tx');
        db.transactions.unshift({
          id: cancelTxId,
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          type: 'refund',
          amount: order.price,
          status: 'completed',
          description: `Instant SMS Refund: ${order.serviceName} (${order.phoneNumber})`,
          createdAt: cancelNow,
        });
        this.syncAccountingStatus(order.id, 'cancelled');
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: cancelTxId,
          category: 'refund',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: 'SMS CANCEL REFUND',
          detail: `Instant SMS Refund: ${order.serviceName} (${order.phoneNumber})`,
          amount: order.price,
          status: 'completed',
          createdAt: cancelNow,
        });
        this.persistKeys('smsOrders', 'users', 'smsPool', 'transactions', 'accountingRecords');
        return okJson({ order, balance: currentUser.balance });
      }

      // --- SOCIAL BOOSTING ---
      if (method === 'GET' && pathname === '/api/boosting/catalog') {
        return okJson({ services: db.boostingServices.filter((s) => s.active) });
      }

      if (method === 'GET' && pathname === '/api/boosting/orders') {
        return okJson({ orders: db.boostingOrders.filter((o) => o.userId === currentUser.id) });
      }

      if (method === 'POST' && pathname === '/api/boosting/order') {
        if (db.settings.enableBoostingService === false) {
          return errJson('Social boosting orders are temporarily paused.', 403);
        }
        const body = await readJsonBody(request);
        const serviceId = String(body.serviceId || '');
        const targetUrl = String(body.targetUrl || '').trim();
        const quantity = Number(body.quantity || 0);

        const service = db.boostingServices.find((s) => s.id === serviceId && s.active);
        if (!service) return errJson('Boosting service not found', 404);
        if (!targetUrl || targetUrl.length < 4) {
          return errJson('Please enter a valid profile or post link', 400);
        }
        if (!Number.isFinite(quantity) || quantity < service.minQty || quantity > service.maxQty) {
          return errJson(
            `Quantity must be between ${service.minQty.toLocaleString()} and ${service.maxQty.toLocaleString()}`,
            400,
          );
        }

        const rawBoostAmount = Math.max(10, Math.round((service.ratePer1k * quantity) / 1000));
        const boostFlash = applyFlashSaleDiscount(rawBoostAmount, db.settings, 'boosting');
        const amount = boostFlash.active ? Math.max(10, boostFlash.finalAmount) : rawBoostAmount;
        if (currentUser.balance < amount) {
          return errJson(
            `Insufficient wallet balance. Campaign costs ${db.settings.currencySymbol}${amount.toLocaleString()}.`,
            400,
          );
        }

        const now = new Date().toISOString();
        currentUser.balance -= amount;

        const randArr = new Uint32Array(1);
        crypto.getRandomValues(randArr);
        const order: DatabaseState['boostingOrders'][number] = {
          id: makeId('bsto'),
          userId: currentUser.id,
          userEmail: currentUser.email,
          serviceId: service.id,
          serviceName: service.name,
          platform: service.platform,
          targetUrl,
          quantity,
          amount,
          status: 'pending',
          startCount: 120 + (randArr[0] % 1400),
          remains: quantity,
          createdAt: now,
          updatedAt: now,
        };

        db.boostingOrders.unshift(order);
        const boostTxId = makeId('tx');
        db.transactions.unshift({
          id: boostTxId,
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          type: 'purchase',
          amount,
          status: 'completed',
          description: `Social Boost: ${service.platform} · ${quantity.toLocaleString()} qty`,
          createdAt: now,
        });
        this.recordAccountingEntry({
          kind: 'order',
          sourceId: order.id,
          category: 'Social Boosting',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: `${service.platform} · ${service.name}`,
          detail: `Qty: ${quantity.toLocaleString()} · Link: ${targetUrl}`,
          amount,
          status: order.status,
          createdAt: now,
        });
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: boostTxId,
          category: 'purchase',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: 'SOCIAL BOOST',
          detail: `Social Boost: ${service.platform} · ${quantity.toLocaleString()} qty`,
          amount,
          status: 'completed',
          createdAt: now,
        });
        this.addAdminAlert(
          'New Boosting Order',
          `${currentUser.name} (${currentUser.email}) · ${service.platform} ${service.name} · Qty: ${quantity.toLocaleString()} · Link: ${targetUrl} · ${db.settings.currencySymbol}${amount.toLocaleString()}`,
          'order',
        );
        db.emailLogs.unshift({
          id: makeId('eml'),
          to: db.settings.supportEmail || HEAD_ADMIN_EMAIL,
          subject: `New Boosting Purchase #${order.id} — ${service.platform} ${service.name}`,
          body: `User: ${currentUser.name} (${currentUser.email})\nPlatform: ${service.platform}\nPackage: ${service.name}\nTarget Link: ${targetUrl}\nQuantity: ${quantity.toLocaleString()}\nAmount Paid: ${db.settings.currencySymbol}${amount.toLocaleString()}\nTime: ${now}`,
          sentBy: currentUser.email,
          createdAt: now,
        });
        this.persistKeys(
          'users',
          'boostingOrders',
          'transactions',
          'accountingRecords',
          'adminAlerts',
          'emailLogs',
        );
        return okJson({ order, balance: currentUser.balance }, 201);
      }

      const boostRefillMatch = pathname.match(/^\/api\/boosting\/orders\/([^/]+)\/refill$/);
      if (method === 'POST' && boostRefillMatch) {
        const orderId = decodeURIComponent(boostRefillMatch[1]);
        const order = db.boostingOrders.find(
          (o) => o.id === orderId && o.userId === currentUser.id,
        );
        if (!order) return errJson('Boosting order not found', 404);
        if (order.status !== 'completed') {
          return errJson('Refill can only be requested on completed orders', 400);
        }
        order.status = 'refilling';
        order.updatedAt = new Date().toISOString();
        this.addAdminAlert(
          'Refill Requested',
          `${currentUser.email} requested refill for ${order.id}`,
          'order',
        );
        this.persistKeys('boostingOrders', 'adminAlerts');
        return okJson({ order });
      }

      // --- MARKETPLACE & VAULT ---
      if (method === 'GET' && pathname === '/api/marketplace/listings') {
        return okJson({
          categories: db.marketplaceCategories,
          listings: db.marketplaceListings.filter((l) => l.active),
          vault: db.vaultItems.filter((v) => v.userId === currentUser.id),
          defaultBuyWarning: db.settings.defaultBuyWarning,
        });
      }

      if (method === 'POST' && pathname === '/api/marketplace/purchase') {
        if (db.settings.enableMarketplace === false) {
          return errJson('Marketplace purchases are temporarily paused.', 403);
        }
        const body = await readJsonBody(request);
        const listingId = String(body.listingId || '');
        const rawQty = Number(body.quantity ?? 1);
        const quantity = Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;
        const promoCodeStr = String(body.promoCode || '').trim().toUpperCase();
        const listing = db.marketplaceListings.find((l) => l.id === listingId && l.active);
        if (!listing) return errJson('Marketplace listing not found', 404);
        if (quantity < 1) return errJson('Quantity must be at least 1', 400);

        const availableStock =
          listing.stockKeys && listing.stockKeys.length > 0
            ? listing.stockKeys.length
            : listing.stock;
        if (availableStock <= 0) return errJson('This product is currently out of stock', 400);
        if (quantity > availableStock) {
          return errJson(
            `Only ${availableStock} unit${availableStock === 1 ? '' : 's'} available in stock`,
            400,
          );
        }

        const rawTotal = listing.price * quantity;
        const mktFlash = applyFlashSaleDiscount(rawTotal, db.settings, 'marketplace');
        const baseTotal = mktFlash.active ? mktFlash.finalAmount : rawTotal;
        let finalTotal = baseTotal;
        let appliedPromo: PromoCode | undefined;
        if (promoCodeStr) {
          if (db.settings.allowPromoCodes === false) {
            return errJson('Promo codes are currently disabled.', 403);
          }
          appliedPromo = db.promoCodes.find(
            (p) => p.active && p.code.toUpperCase() === promoCodeStr && p.uses < p.maxUses,
          );
          if (!appliedPromo) return errJson('Promo code is invalid or expired', 400);
          if (appliedPromo.discountType === 'percent') {
            finalTotal = Math.max(0, Math.round(baseTotal * (1 - appliedPromo.value / 100)));
          } else {
            finalTotal = Math.max(0, baseTotal - appliedPromo.value);
          }
        }

        if (currentUser.balance < finalTotal) {
          return errJson(
            `Insufficient wallet balance. Need ${db.settings.currencySymbol}${finalTotal.toLocaleString()}.`,
            400,
          );
        }

        const now = new Date().toISOString();
        currentUser.balance -= finalTotal;
        const hadStockKeys = Boolean(listing.stockKeys && listing.stockKeys.length > 0);
        const createdVaultItems: DatabaseState['vaultItems'][number][] = [];
        const perUnitPaid = quantity === 1 ? finalTotal : Math.round(finalTotal / quantity);

        for (let i = 0; i < quantity; i++) {
          let deliveredCredential = '';
          if (hadStockKeys && listing.stockKeys.length > 0) {
            deliveredCredential = listing.stockKeys.shift()!;
          } else {
            deliveredCredential = buildCredentialFromTemplateWeb(listing.credentialTemplate);
          }
          const itemPrice =
            i === quantity - 1
              ? Math.max(0, finalTotal - perUnitPaid * (quantity - 1))
              : perUnitPaid;
          createdVaultItems.push({
            id: makeId('vlt'),
            userId: currentUser.id,
            sourceType: 'marketplace',
            sourceId: listing.id,
            title: quantity > 1 ? `${listing.title} (${i + 1}/${quantity})` : listing.title,
            category: listing.category,
            price: itemPrice,
            deliveredCredential,
            deliveryType: listing.deliveryType,
            buyWarningShown: (listing.buyWarning || '').trim(),
            buyWarningLevel:
              listing.buyWarningLevel || db.settings.defaultBuyWarningLevel || 'serious',
            createdAt: now,
          });
        }

        if (hadStockKeys) {
          listing.stock = listing.stockKeys.length;
        } else {
          listing.stock = Math.max(0, listing.stock - quantity);
        }
        listing.soldCount += quantity;
        if (appliedPromo) {
          appliedPromo.uses += 1;
        }

        for (let i = createdVaultItems.length - 1; i >= 0; i--) {
          db.vaultItems.unshift(createdVaultItems[i]);
          this.recordAccountingEntry({
            kind: 'order',
            sourceId: createdVaultItems[i].id,
            category: 'Marketplace',
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            title: createdVaultItems[i].title,
            detail: `${listing.category} · ${listing.deliveryType}`,
            amount: createdVaultItems[i].price,
            status: 'delivered',
            createdAt: now,
          });
        }
        const mktTxId = makeId('tx');
        db.transactions.unshift({
          id: mktTxId,
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          type: 'purchase',
          amount: finalTotal,
          status: 'completed',
          description: `Marketplace Order: ${listing.title}${quantity > 1 ? ` × ${quantity}` : ''}${appliedPromo ? ` (${appliedPromo.code})` : ''}`,
          createdAt: now,
        });
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: mktTxId,
          category: 'purchase',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: 'MARKETPLACE PURCHASE',
          detail: `Marketplace Order: ${listing.title}${quantity > 1 ? ` × ${quantity}` : ''}${appliedPromo ? ` (${appliedPromo.code})` : ''}`,
          amount: finalTotal,
          status: 'completed',
          createdAt: now,
        });
        this.addAdminAlert(
          'Marketplace Asset Sold',
          `${currentUser.email} purchased ${quantity}× ${listing.title} for ${db.settings.currencySymbol}${finalTotal.toLocaleString()}`,
          'order',
        );
        this.persistKeys(
          'users',
          'marketplaceListings',
          'promoCodes',
          'vaultItems',
          'transactions',
          'accountingRecords',
          'adminAlerts',
        );
        return okJson(
          {
            vaultItem: createdVaultItems[0],
            vaultItems: createdVaultItems,
            quantity,
            totalPaid: finalTotal,
            listing,
            balance: currentUser.balance,
          },
          201,
        );
      }

      // --- CUSTOM SECTIONS ---
      const sectionGetMatch = pathname.match(/^\/api\/sections\/([^/]+)$/);
      if (method === 'GET' && sectionGetMatch) {
        const secId = decodeURIComponent(sectionGetMatch[1]);
        const section = db.customSections.find((s) => s.id === secId && s.active);
        if (!section) return errJson('Section not found', 404);
        return okJson({
          section: {
            ...section,
            products: section.products.filter((p) => p.active),
          },
        });
      }

      if (method === 'POST' && pathname === '/api/sections/purchase') {
        if (db.settings.enableMarketplace === false) {
          return errJson('Marketplace purchases are temporarily paused.', 403);
        }
        const body = await readJsonBody(request);
        const sectionId = String(body.sectionId || '');
        const productId = String(body.productId || '');
        const rawQty = Number(body.quantity ?? 1);
        const quantity = Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;
        const section = db.customSections.find((s) => s.id === sectionId && s.active);
        const product = section?.products.find((p) => p.id === productId && p.active);
        if (!section || !product) return errJson('Product not found in section', 404);
        if (quantity < 1) return errJson('Quantity must be at least 1', 400);
        if (product.stock <= 0) return errJson('Out of stock', 400);
        if (quantity > product.stock) {
          return errJson(
            `Only ${product.stock} unit${product.stock === 1 ? '' : 's'} available in stock`,
            400,
          );
        }
        const rawSectionPrice = product.price * quantity;
        const secFlash = applyFlashSaleDiscount(rawSectionPrice, db.settings, 'marketplace');
        const totalPrice = secFlash.active ? secFlash.finalAmount : rawSectionPrice;
        if (currentUser.balance < totalPrice) {
          return errJson(
            `Insufficient wallet balance. Need ${db.settings.currencySymbol}${totalPrice.toLocaleString()}.`,
            400,
          );
        }

        const now = new Date().toISOString();
        currentUser.balance -= totalPrice;
        product.stock -= quantity;

        const secUnitPaid = quantity === 1 ? totalPrice : Math.round(totalPrice / quantity);
        const createdVaultItems: DatabaseState['vaultItems'][number][] = [];
        for (let i = 0; i < quantity; i++) {
          const itemPrice =
            i === quantity - 1 ? Math.max(0, totalPrice - secUnitPaid * (quantity - 1)) : secUnitPaid;
          createdVaultItems.push({
            id: makeId('vlt'),
            userId: currentUser.id,
            sourceType: 'section',
            sourceId: product.id,
            title: quantity > 1 ? `${product.title} (${i + 1}/${quantity})` : product.title,
            category: section.name,
            price: itemPrice,
            deliveredCredential: buildCredentialFromTemplateWeb(product.credentialTemplate),
            deliveryType: 'Vault Delivery',
            buyWarningShown: (product.buyWarning || '').trim(),
            buyWarningLevel:
              product.buyWarningLevel ||
              section.defaultBuyWarningLevel ||
              db.settings.defaultBuyWarningLevel ||
              'serious',
            createdAt: now,
          });
        }

        for (let i = createdVaultItems.length - 1; i >= 0; i--) {
          db.vaultItems.unshift(createdVaultItems[i]);
          this.recordAccountingEntry({
            kind: 'order',
            sourceId: createdVaultItems[i].id,
            category: 'Custom Section',
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            title: createdVaultItems[i].title,
            detail: `${section.name} · Vault Delivery`,
            amount: createdVaultItems[i].price,
            status: 'delivered',
            createdAt: now,
          });
        }
        const secTxId = makeId('tx');
        db.transactions.unshift({
          id: secTxId,
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          type: 'purchase',
          amount: totalPrice,
          status: 'completed',
          description: `${section.name}: ${product.title}${quantity > 1 ? ` × ${quantity}` : ''}`,
          createdAt: now,
        });
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: secTxId,
          category: 'purchase',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: 'SECTION PURCHASE',
          detail: `${section.name}: ${product.title}${quantity > 1 ? ` × ${quantity}` : ''}`,
          amount: totalPrice,
          status: 'completed',
          createdAt: now,
        });
        this.persistKeys(
          'users',
          'customSections',
          'vaultItems',
          'transactions',
          'accountingRecords',
        );
        return okJson(
          {
            vaultItem: createdVaultItems[0],
            vaultItems: createdVaultItems,
            quantity,
            totalPaid: totalPrice,
            product,
            balance: currentUser.balance,
          },
          201,
        );
      }

      // --- WALLET & DEPOSIT (DEDICATED VIRTUAL ACCOUNT + PAYMENT LINK + BANK TRANSFER) ---
      if (method === 'GET' && pathname === '/api/wallet') {
        const transactions = db.transactions.filter((t) => t.userId === currentUser.id);
        const paymentCfg = resolvePaymentMethodsConfig(db.settings);
        const keyMode = getPaymonetraKeyMode(this.env.PAYMONETRA_SECRET_KEY || '');
        const hasValidAccount =
          Boolean(currentUser.paymonetraAccountNumber) &&
          (!keyMode || !currentUser.paymonetraAccountMode || currentUser.paymonetraAccountMode === keyMode);
        return okJson({
          balance: currentUser.balance,
          minimumDeposit: db.settings.minimumDeposit,
          bankTransferEnabled: paymentCfg.bankTransferEnabled,
          paymentLink: {
            ...paymentCfg.paymentLink,
            apiConfigured: Boolean(keyMode),
            paymentMode: keyMode || undefined,
          },
          paymonetraAccount: hasValidAccount
            ? {
                accountNumber: currentUser.paymonetraAccountNumber || '',
                accountName: currentUser.paymonetraAccountName || '',
                bankName: currentUser.paymonetraBankName || 'Payrep MFB',
                customerReference: currentUser.paymonetraCustomerRef || currentUser.id,
                status: currentUser.paymonetraAccountStatus || 'active',
                mode: currentUser.paymonetraAccountMode || keyMode || 'live',
              }
            : null,
          bankDetails: {
            bankName: db.settings.bankName,
            accountNumber: db.settings.bankAccountNumber,
            accountName: db.settings.bankAccountName,
          },
          transactions,
        });
      }

      // Quickstart Step 3: Issue or retrieve a permanent dedicated Paymonetra virtual account per user
      if (method === 'POST' && pathname === '/api/wallet/paymonetra/account') {
        if (!this.checkRateLimit(`pm_acct:${currentUser.id}`, 8, 60_000)) {
          return errJson('Too many requests. Please wait a minute and try again.', 429);
        }
        const secretKey = (this.env.PAYMONETRA_SECRET_KEY || '').trim();
        const keyMode = getPaymonetraKeyMode(secretKey);
        if (!keyMode) {
          return errJson('Paymonetra API key is not configured on the server.', 503);
        }
        if (
          currentUser.paymonetraAccountNumber &&
          (!currentUser.paymonetraAccountMode || currentUser.paymonetraAccountMode === keyMode)
        ) {
          return okJson({
            accountNumber: currentUser.paymonetraAccountNumber,
            accountName: currentUser.paymonetraAccountName || '',
            bankName: currentUser.paymonetraBankName || 'Payrep MFB',
            customerReference: currentUser.paymonetraCustomerRef || currentUser.id,
            status: currentUser.paymonetraAccountStatus || 'active',
            mode: currentUser.paymonetraAccountMode || keyMode,
          });
        }

        const custRef = currentUser.paymonetraCustomerRef || currentUser.id;
        try {
          const apiRes = await fetch(`${PAYMONETRA_API_BASE}/customer_accounts`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${secretKey}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              customer_reference: custRef,
              customer_name: (currentUser.name || 'SureDeal User').trim().slice(0, 80) || 'SureDeal User',
              customer_email: (currentUser.email || '').trim(),
              customer_phone: '08000000000',
            }),
          });
          const rawText = await apiRes.text();
          let parsedJson: Record<string, unknown> = {};
          try {
            parsedJson = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
          } catch {
            parsedJson = {};
          }
          if (!apiRes.ok) {
            const errObj = parsedJson.error as Record<string, unknown> | undefined;
            return errJson(
              String(errObj?.message || 'Unable to create dedicated Paymonetra account right now.'),
              502,
            );
          }

          const pm = normalizePaymonetraPayload(parsedJson, 0, custRef);
          if (!pm.accountNumber) {
            return errJson('Paymonetra did not return an account number. Please try again.', 502);
          }

          currentUser.paymonetraAccountNumber = pm.accountNumber;
          currentUser.paymonetraAccountName = pm.accountName || `MONETRA - ${db.settings.siteName}`;
          currentUser.paymonetraBankName = pm.bankName || 'Payrep MFB';
          currentUser.paymonetraCustomerRef = pm.customerReference || custRef;
          currentUser.paymonetraAccountMode = keyMode;
          currentUser.paymonetraAccountStatus = pm.status || 'active';
          this.persistKeys('users');

          return okJson(
            {
              accountNumber: currentUser.paymonetraAccountNumber,
              accountName: currentUser.paymonetraAccountName,
              bankName: currentUser.paymonetraBankName,
              customerReference: currentUser.paymonetraCustomerRef,
              status: currentUser.paymonetraAccountStatus,
              mode: keyMode,
            },
            apiRes.status === 201 ? 201 : 200,
          );
        } catch {
          return errJson('Could not reach Paymonetra right now. Please try again shortly.', 502);
        }
      }

      if (method === 'POST' && pathname === '/api/wallet/paymonetra/init') {
        if (!this.checkRateLimit(`pm_init:${currentUser.id}`, 12, 60_000)) {
          return errJson('Too many payment requests. Please wait a minute and try again.', 429);
        }
        const body = await readJsonBody(request);
        const paymentCfg = resolvePaymentMethodsConfig(db.settings);
        if (!paymentCfg.paymentLink.enabled) {
          return errJson('Payment link funding is currently disabled.', 400);
        }

        const amount = Math.round(Number(body.amount || 0) * 100) / 100;
        if (!Number.isFinite(amount) || amount < db.settings.minimumDeposit) {
          return errJson(
            `Minimum deposit is ${db.settings.currencySymbol}${db.settings.minimumDeposit.toLocaleString()}`,
            400,
          );
        }
        const maxDep = Number(db.settings.maxDepositAmount ?? 0);
        if (maxDep > 0 && amount > maxDep) {
          return errJson(
            `Maximum deposit per payment is ${db.settings.currencySymbol}${maxDep.toLocaleString()}`,
            400,
          );
        }

        const secretKey = (this.env.PAYMONETRA_SECRET_KEY || '').trim();
        const keyMode = getPaymonetraKeyMode(secretKey);
        const merchantRef = `SD-${Date.now()}-${randomHex(4).toUpperCase()}`;
        const expiryMinutes = paymentCfg.paymentLink.expiryMinutes || 20;
        const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
        const providerName = paymentCfg.paymentLink.providerName || 'Paymonetra';
        const origin = request.headers.get('origin') || new URL(request.url).origin;
        const redirectUrl = buildPaymonetraRedirectUrl(origin, merchantRef);

        if (keyMode) {
          try {
            const payload: Record<string, unknown> = {
              amount,
              reference: merchantRef,
              description: `${db.settings.siteName} wallet deposit (${currentUser.email})`,
              customer_email: currentUser.email,
              customer_name: currentUser.name,
            };
            if (redirectUrl) {
              payload.redirect_url = redirectUrl;
            }
            const apiRes = await fetch(`${PAYMONETRA_API_BASE}/payments`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${secretKey}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              body: JSON.stringify(payload),
            });
            const rawText = await apiRes.text();
            let parsedJson: unknown = {};
            try {
              parsedJson = rawText ? JSON.parse(rawText) : {};
            } catch {
              parsedJson = {};
            }
            if (apiRes.ok) {
              const pm = normalizePaymonetraPayload(parsedJson, amount, merchantRef);
              const now = new Date().toISOString();
              const linkedUrl =
                pm.checkoutUrl ||
                buildPaymonetraLinkWithAmount(paymentCfg.paymentLink.url, pm.amount, pm.reference);
              const tx: DatabaseState['transactions'][number] = {
                id: makeId('dep'),
                userId: currentUser.id,
                userName: currentUser.name,
                userEmail: currentUser.email,
                type: 'deposit',
                paymentMethod: 'payment_link',
                amount: pm.amountRequested || amount,
                amountRequested: pm.amountRequested || amount,
                currency: pm.currency || 'NGN',
                paymentMode: keyMode,
                status: 'pending',
                description: `${providerName} Checkout Deposit (${pm.reference})`,
                externalReference: pm.reference,
                merchantReference: merchantRef,
                checkoutUrl: linkedUrl,
                virtualAccountNumber: pm.accountNumber || undefined,
                virtualAccountName: pm.accountName || undefined,
                virtualBankName: pm.bankName || paymentCfg.paymentLink.bankName || undefined,
                expiresAt,
                createdAt: now,
              };
              db.transactions.unshift(tx);
              this.persistKeys('transactions');

              return okJson(
                {
                  mode: pm.accountNumber ? 'api' : 'link',
                  apiConfigured: true,
                  paymentMode: keyMode,
                  reference: pm.reference,
                  merchantReference: merchantRef,
                  amount: pm.amount,
                  amountRequested: pm.amountRequested || amount,
                  currency: tx.currency,
                  bankName: pm.bankName || paymentCfg.paymentLink.bankName || '',
                  accountNumber: pm.accountNumber,
                  accountName: pm.accountName,
                  checkoutUrl: linkedUrl,
                  expiresAt,
                  transactionId: tx.id,
                },
                201,
              );
            }
            if (!apiRes.ok) {
              const errObj =
                parsedJson && typeof parsedJson === 'object'
                  ? ((parsedJson as Record<string, unknown>).error as
                      | Record<string, unknown>
                      | undefined)
                  : undefined;
              const errType = String(errObj?.type || '').trim();
              const errMsg = String(errObj?.message || '').trim();
              if (errType === 'no_collection_account') {
                return errJson(
                  'Paymonetra has not assigned a collection account to this business yet. Please activate your Paymonetra collection account (or contact support@paymonetra.com) and try again.',
                  502,
                );
              }
              if (errMsg) {
                return errJson(`Paymonetra error: ${errMsg}`, 502);
              }
            }
          } catch {
            // Fall through safely to merchant link fallback if upstream is temporarily unavailable
          }
        }

        const linkedUrl = buildPaymonetraLinkWithAmount(
          paymentCfg.paymentLink.url,
          amount,
          merchantRef,
        );
        return okJson({
          mode: paymentCfg.paymentLink.accountNumber ? 'static' : 'link',
          apiConfigured: Boolean(keyMode),
          paymentMode: keyMode || undefined,
          reference: merchantRef,
          merchantReference: merchantRef,
          amount,
          amountRequested: amount,
          currency: 'NGN',
          bankName: paymentCfg.paymentLink.bankName || '',
          accountNumber: paymentCfg.paymentLink.accountNumber || '',
          accountName: paymentCfg.paymentLink.accountName || '',
          checkoutUrl: linkedUrl,
          expiresAt,
        });
      }

      if (method === 'POST' && pathname === '/api/wallet/paymonetra/check') {
        if (!this.checkRateLimit(`pm_check:${currentUser.id}`, 40, 60_000)) {
          return errJson('Too many status checks. Please wait a moment.', 429);
        }
        const body = await readJsonBody(request);
        const reference = String(body.reference || '').trim().slice(0, 100);
        if (!reference) return errJson('Payment reference is required.', 400);

        const ownedTx = db.transactions.find(
          (t) =>
            t.type === 'deposit' &&
            t.userId === currentUser.id &&
            (t.externalReference === reference ||
              t.merchantReference === reference ||
              t.id === reference),
        );
        const secretKey = (this.env.PAYMONETRA_SECRET_KEY || '').trim();
        const keyMode = getPaymonetraKeyMode(secretKey);

        if (!ownedTx) {
          return okJson({
            status: 'pending',
            balance: currentUser.balance,
            apiConfigured: Boolean(keyMode),
            paymentMode: keyMode || undefined,
            message: 'No confirmed transfer matched yet. If you have paid, submit your receipt below.',
          });
        }
        if (ownedTx.status === 'verified') {
          return okJson({
            status: 'verified',
            outcome: 'already_verified',
            balance: currentUser.balance,
            transaction: ownedTx,
            apiConfigured: Boolean(keyMode),
            paymentMode: ownedTx.paymentMode || keyMode || undefined,
          });
        }
        if (!keyMode || !ownedTx.externalReference) {
          return okJson({
            status: ownedTx.status,
            balance: currentUser.balance,
            apiConfigured: Boolean(keyMode),
            paymentMode: keyMode || undefined,
            message: 'Payment is still awaiting confirmation.',
          });
        }

        const result = await this.verifyAndReconcilePaymonetraTx(ownedTx.id, secretKey);
        const latestTx = result.transaction || ownedTx;
        return okJson({
          status: latestTx.status,
          outcome: result.outcome,
          balance: result.balance ?? currentUser.balance,
          transaction: latestTx,
          apiConfigured: true,
          paymentMode: result.paymentMode || undefined,
          message: result.message,
        });
      }

      if (method === 'POST' && pathname === '/api/wallet/deposit') {
        const body = await readJsonBody(request);
        const paymentCfg = resolvePaymentMethodsConfig(db.settings);
        const rawMethod = String(body.paymentMethod || 'bank_transfer').trim().toLowerCase();
        const paymentMethod: 'bank_transfer' | 'payment_link' =
          rawMethod === 'payment_link' ? 'payment_link' : 'bank_transfer';
        const amount = Number(body.amount || 0);
        const receiptImage = String(body.receiptImage || '');
        const senderNote = String(body.senderNote || '').trim().slice(0, 240);

        if (paymentMethod === 'bank_transfer' && !paymentCfg.bankTransferEnabled) {
          return errJson('Bank transfer funding is currently disabled.', 400);
        }
        if (paymentMethod === 'payment_link' && !paymentCfg.paymentLink.enabled) {
          return errJson('Payment link funding is currently disabled.', 400);
        }

        if (!Number.isFinite(amount) || amount < db.settings.minimumDeposit) {
          return errJson(
            `Minimum deposit is ${db.settings.currencySymbol}${db.settings.minimumDeposit.toLocaleString()}`,
            400,
          );
        }
        const maxDep = Number(db.settings.maxDepositAmount ?? 0);
        if (maxDep > 0 && amount > maxDep) {
          return errJson(
            `Maximum deposit per transfer is ${db.settings.currencySymbol}${maxDep.toLocaleString()}`,
            400,
          );
        }

        const hasValidReceipt = Boolean(receiptImage && receiptImage.startsWith('data:image/'));
        if (paymentMethod === 'bank_transfer' && !hasValidReceipt) {
          return errJson(`Please upload a valid ${db.settings.bankName} transfer receipt image`, 400);
        }
        if (paymentMethod === 'payment_link') {
          if (paymentCfg.paymentLink.requireReceipt && !hasValidReceipt) {
            return errJson(
              `Please upload a screenshot of your ${paymentCfg.paymentLink.providerName} payment receipt`,
              400,
            );
          }
          if (!hasValidReceipt && !senderNote) {
            return errJson(
              `Please enter your ${paymentCfg.paymentLink.providerName} payment reference or upload a receipt screenshot`,
              400,
            );
          }
          if (receiptImage && !hasValidReceipt) {
            return errJson('Please upload a valid image screenshot for your receipt', 400);
          }

          const now = new Date().toISOString();
          const receiptHash = hasValidReceipt ? await sha256Hex(receiptImage) : undefined;
          const isDuplicateReceipt =
            Boolean(receiptHash) &&
            db.transactions.some((t) => t.type === 'deposit' && t.receiptHash === receiptHash);

          const status: 'pending' | 'rejected' = isDuplicateReceipt ? 'rejected' : 'pending';
          const providerName = paymentCfg.paymentLink.providerName;

          let storedReceiptUrl: string | undefined = hasValidReceipt ? receiptImage : undefined;
          if (hasValidReceipt) {
            const imgMatch = receiptImage.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
            if (imgMatch && imgMatch[2].length > 80_000) {
              const mime = imgMatch[1];
              const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
              const fileName = `receipt_${Date.now()}_${randomHex(4)}.${ext}`;
              this.saveUploadBytes(fileName, mime, base64ToBytes(imgMatch[2]));
              storedReceiptUrl = `/uploads/${fileName}`;
            }
          }

          const aiAudit = {
            verdict: isDuplicateReceipt ? ('mismatch' as const) : ('uncertain' as const),
            confidence: isDuplicateReceipt ? 99 : 0,
            qualityScore: isDuplicateReceipt ? 0 : 100,
            forensicFlags: isDuplicateReceipt ? ['Duplicate receipt image detected'] : [],
            extractedBank: providerName,
            extractedReference: senderNote || undefined,
            extractedSenderName: senderNote || undefined,
            checks: {
              amountMatch: false,
              bankMatch: true,
              accountNumberMatch: false,
              accountNameMatch: false,
              statusSuccess: false,
              dateTimeRecent: true,
              noTampering: true,
              uniqueReference: !isDuplicateReceipt,
            },
            summary: isDuplicateReceipt
              ? 'Duplicate receipt detected. Please upload a fresh receipt from your new payment.'
              : `${providerName} payment link deposit received. Queued for our Team verification before wallet credit.`,
          };

          const transaction: DatabaseState['transactions'][number] = {
            id: makeId('dep'),
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            type: 'deposit',
            paymentMethod: 'payment_link',
            amount,
            status,
            description: `${providerName} Payment Link Deposit${senderNote ? ` (${senderNote.slice(0, 48)})` : ''}`,
            receiptImage: storedReceiptUrl,
            receiptHash,
            senderNote: senderNote || undefined,
            aiAudit,
            createdAt: now,
          };

          db.transactions.unshift(transaction);
          this.recordAccountingEntry({
            kind: 'transaction',
            sourceId: transaction.id,
            category: 'deposit',
            userId: currentUser.id,
            userName: currentUser.name,
            userEmail: currentUser.email,
            title: 'WALLET DEPOSIT',
            detail: transaction.description,
            amount,
            status,
            createdAt: now,
          });
          this.addAdminAlert(
            isDuplicateReceipt ? 'Duplicate Payment Link Receipt' : `${providerName} Deposit Submitted`,
            `${currentUser.email} submitted ${db.settings.currencySymbol}${amount.toLocaleString()} via ${providerName} payment link${senderNote ? ` (Ref: ${senderNote.slice(0, 40)})` : ''}`,
            'deposit',
          );
          this.persistKeys('transactions', 'accountingRecords', 'adminAlerts');
          return okJson(
            {
              transaction,
              balance: currentUser.balance,
              autoVerified: false,
              autoRejected: isDuplicateReceipt,
            },
            201,
          );
        }

        const existingDeposits = db.transactions
          .filter((t) => t.type === 'deposit')
          .map((t) => ({
            id: t.id,
            receiptHash: t.receiptHash,
            reference: t.aiAudit?.extractedReference,
            amount: t.amount,
            status: t.status,
            createdAt: t.createdAt,
            senderName: t.aiAudit?.extractedSenderName,
          }));

        const { aiAudit, receiptHash, allChecksPassed } = await verifyMoniepointReceiptWithAiWeb({
          receiptDataUrl: receiptImage,
          claimedAmount: amount,
          expectedBank: db.settings.bankName,
          expectedAccountNumber: db.settings.bankAccountNumber,
          expectedAccountName: db.settings.bankAccountName,
          existingDeposits,
          geminiApiKey: this.env.GEMINI_API_KEY,
        });

        const autoVerified =
          db.settings.autoApproveDeposits &&
          aiAudit.verdict === 'match' &&
          aiAudit.confidence >= 90 &&
          (aiAudit.qualityScore ?? 0) === 100 &&
          allChecksPassed;
        const autoRejected =
          db.settings.autoApproveDeposits &&
          aiAudit.verdict === 'mismatch' &&
          aiAudit.confidence >= 85;

        const status = autoVerified ? 'verified' : autoRejected ? 'rejected' : 'pending';
        const now = new Date().toISOString();

        let referralPayout = false;
        if (autoVerified) {
          currentUser.balance += amount;
          referralPayout = this.creditReferrerOnFirstVerifiedDeposit(currentUser, now);
        }

        // Persist receipt binary cleanly in uploads table so transaction rows remain fast & compact
        let storedReceiptUrl = receiptImage;
        const imgMatch = receiptImage.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (imgMatch && imgMatch[2].length > 80_000) {
          const mime = imgMatch[1];
          const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
          const fileName = `receipt_${Date.now()}_${randomHex(4)}.${ext}`;
          this.saveUploadBytes(fileName, mime, base64ToBytes(imgMatch[2]));
          storedReceiptUrl = `/uploads/${fileName}`;
        }

        const transaction: DatabaseState['transactions'][number] = {
          id: makeId('dep'),
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          type: 'deposit',
          paymentMethod: 'bank_transfer',
          amount,
          status,
          description: `${db.settings.bankName} Transfer Deposit (${db.settings.bankAccountNumber})`,
          receiptImage: storedReceiptUrl,
          receiptHash,
          senderNote: senderNote || undefined,
          aiAudit,
          createdAt: now,
        };

        db.transactions.unshift(transaction);
        this.recordAccountingEntry({
          kind: 'transaction',
          sourceId: transaction.id,
          category: 'deposit',
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          title: 'WALLET DEPOSIT',
          detail: transaction.description,
          amount,
          status,
          createdAt: now,
        });
        this.addAdminAlert(
          autoVerified
            ? 'Deposit Auto-Verified'
            : autoRejected
              ? 'Deposit Auto-Rejected'
              : 'Moniepoint Receipt Uploaded',
          `${currentUser.email} submitted ${db.settings.currencySymbol}${amount.toLocaleString()} (${aiAudit.verdict} · ${aiAudit.confidence}%)`,
          'deposit',
        );
        if (referralPayout) {
          this.persistKeys(
            'users',
            'transactions',
            'accountingRecords',
            'notifications',
            'adminAlerts',
          );
        } else {
          this.persistKeys('users', 'transactions', 'accountingRecords', 'adminAlerts');
        }
        return okJson(
          {
            transaction,
            balance: currentUser.balance,
            autoVerified,
            autoRejected,
          },
          201,
        );
      }

      // --- NOTIFICATIONS ---
      if (method === 'GET' && pathname === '/api/notifications') {
        const items = db.notifications.filter(
          (n) => n.targetUserId === 'all' || n.targetUserId === currentUser.id,
        );
        return okJson({ notifications: items });
      }

      const ntfReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (method === 'POST' && ntfReadMatch) {
        const ntfId = decodeURIComponent(ntfReadMatch[1]);
        const item = db.notifications.find((n) => n.id === ntfId);
        if (item && !item.readBy.includes(currentUser.id)) {
          item.readBy.push(currentUser.id);
          this.persistKeys('notifications');
        }
        return okJson({ ok: true });
      }

      // --- TUTORIALS ---
      if (method === 'GET' && pathname === '/api/tutorials') {
        return okJson({ tutorials: db.tutorials });
      }

      // --- SUPPORT TICKETS ---
      if (method === 'GET' && pathname === '/api/tickets') {
        return okJson({ tickets: db.tickets.filter((t) => t.userId === currentUser.id) });
      }

      if (method === 'POST' && pathname === '/api/tickets') {
        const body = await readJsonBody(request);
        const subject = String(body.subject || '').trim();
        const category = String(body.category || 'General').trim();
        const priority = (['normal', 'high', 'urgent'].includes(String(body.priority || ''))
          ? String(body.priority)
          : 'normal') as 'normal' | 'high' | 'urgent';
        const message = String(body.message || '').trim();

        if (!subject || !message) return errJson('Subject and message are required', 400);

        const now = new Date().toISOString();
        const ticket: DatabaseState['tickets'][number] = {
          id: makeId('tkt'),
          userId: currentUser.id,
          userName: currentUser.name,
          userEmail: currentUser.email,
          subject,
          category,
          priority,
          status: 'open',
          messages: [
            {
              id: makeId('msg'),
              senderRole: 'user',
              senderName: currentUser.name,
              text: message,
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        };

        db.tickets.unshift(ticket);
        this.addAdminAlert('New Support Ticket', `${currentUser.email}: ${subject}`, 'ticket');
        this.persistKeys('tickets', 'adminAlerts');
        return okJson({ ticket }, 201);
      }

      const ticketReplyMatch = pathname.match(/^\/api\/tickets\/([^/]+)\/reply$/);
      if (method === 'POST' && ticketReplyMatch) {
        const ticketId = decodeURIComponent(ticketReplyMatch[1]);
        const body = await readJsonBody(request);
        const text = String(body.text || '').trim();
        if (!text) return errJson('Reply message cannot be empty', 400);
        const ticket = db.tickets.find((t) => t.id === ticketId);
        if (!ticket) return errJson('Ticket not found', 404);
        const canReplyAsAdmin =
          currentUser.role === 'admin' &&
          (this.isMainAdminUser(currentUser) ||
            !currentUser.allowedAdminTab ||
            currentUser.allowedAdminTab === 'support' ||
            currentUser.allowedAdminTab === 'live');
        if (!canReplyAsAdmin && ticket.userId !== currentUser.id) {
          return errJson('Access denied', 403);
        }
        const now = new Date().toISOString();
        ticket.messages.push({
          id: makeId('msg'),
          senderRole: canReplyAsAdmin ? 'admin' : 'user',
          senderName: currentUser.name,
          text,
          createdAt: now,
        });
        ticket.updatedAt = now;
        if (canReplyAsAdmin && ticket.status === 'open') {
          ticket.status = 'in_progress';
        }
        this.persistKeys('tickets');
        return okJson({ ticket });
      }

      // --- USER PROFILE & REFERRALS ---
      if (method === 'PATCH' && pathname === '/api/user/profile') {
        const body = await readJsonBody(request);
        const hasName = body.name !== undefined;
        const hasEmail = body.email !== undefined;
        const name = String(body.name ?? '').trim();
        const email = String(body.email ?? '').trim().toLowerCase();
        if (hasName) {
          if (name.length < 2) {
            return errJson('Display name must be at least 2 characters', 400);
          }
          currentUser.name = name;
        }
        if (hasEmail) {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return errJson('Please enter a valid email address', 400);
          }
          if (email !== currentUser.email.toLowerCase()) {
            const taken = db.users.some(
              (u) => u.id !== currentUser.id && u.email.toLowerCase() === email,
            );
            if (taken) return errJson('Email already used by another account', 409);
            currentUser.email = email;
          }
        }
        if (typeof body.avatarUrl === 'string') {
          const av = body.avatarUrl.trim();
          if (!av) {
            currentUser.avatarUrl = undefined;
          } else if (
            (av.startsWith('data:image/') || av.startsWith('https://') || av.startsWith('http://')) &&
            av.length <= 2_500_000
          ) {
            currentUser.avatarUrl = av;
          } else {
            return errJson('Invalid avatar image format or size too large.', 400);
          }
        }
        this.persistKeys('users');
        return okJson({ user: toPublicUser(currentUser) });
      }

      if (method === 'POST' && pathname === '/api/user/password') {
        const body = await readJsonBody(request);
        const currentPassword = String(body.currentPassword || '');
        const newPassword = String(body.newPassword || '');
        if (!(await verifyPasswordWeb(currentPassword, currentUser.passwordHash))) {
          return errJson('Current password is incorrect', 400);
        }
        if (newPassword.length < 6) {
          return errJson('New password must be at least 6 characters', 400);
        }
        currentUser.passwordHash = await hashPasswordWeb(newPassword);
        this.persistKeys('users');
        return okJson({ ok: true });
      }

      if (method === 'GET' && pathname === '/api/user/referral') {
        const verifiedDepositorIds = new Set(
          db.transactions
            .filter((t) => t.type === 'deposit' && t.status === 'verified')
            .map((t) => t.userId),
        );
        const invited = db.users
          .filter((u) => u.referredBy === currentUser.id)
          .map((u) => {
            const deposited = verifiedDepositorIds.has(u.id);
            const rewarded = Boolean(u.referralRewardClaimed);
            return {
              id: u.id,
              name: u.name,
              email: u.email,
              createdAt: u.createdAt,
              deposited,
              rewarded,
            };
          });
        const totalEarned = db.transactions
          .filter((t) => t.userId === currentUser.id && t.type === 'referral_bonus')
          .reduce((sum, t) => sum + t.amount, 0);
        const rewardedCount = invited.filter((i) => i.rewarded).length;
        const pendingCount = invited.length - rewardedCount;
        return okJson({
          referralCode: currentUser.referralCode,
          bonusPerReferral: db.settings.referralBonusAmount,
          invited,
          rewardedCount,
          pendingCount,
          totalEarned,
        });
      }

      // =========================================================================
      // OVERWATCH ADMIN PANEL APIs
      // =========================================================================
      if (pathname.startsWith('/api/admin/')) {
        const adminErr = this.requireAdmin(currentUser, request);
        if (adminErr) return adminErr;

        if (method === 'GET' && pathname === '/api/admin/overview') {
          this.expireTimedOutSmsOrders();
          const isMain = this.isMainAdminUser(currentUser);
          const scopedTab = !isMain ? currentUser.allowedAdminTab : undefined;
          const allow = (tabs: AdminFeatureTab[]) => !scopedTab || tabs.includes(scopedTab);

          const visibleTransactions = db.transactions.filter((t) => !t.adminCleared);
          const visibleSmsOrders = db.smsOrders.filter((s) => !s.adminCleared);
          const visibleBoostingOrders = db.boostingOrders.filter((b) => !b.adminCleared);
          const userById = new Map(db.users.map((u) => [u.id, u]));
          const visibleVaultItems = db.vaultItems
            .filter((v) => !v.adminCleared)
            .map((v) => {
              const buyer = userById.get(v.userId);
              return {
                ...v,
                buyerEmail: v.buyerEmail || buyer?.email || 'Unknown user',
                buyerName: v.buyerName || buyer?.name || 'User',
              };
            });

          const totalRevenue = visibleTransactions
            .filter((t) => t.type === 'purchase')
            .reduce((s, t) => s + t.amount, 0);
          const totalDeposits = visibleTransactions
            .filter((t) => t.type === 'deposit' && t.status === 'verified')
            .reduce((s, t) => s + t.amount, 0);
          const totalUserBalances = db.users.reduce((s, u) => s + u.balance, 0);
          const pendingDeposits = visibleTransactions.filter(
            (t) => t.type === 'deposit' && t.status === 'pending',
          );
          const openTickets = db.tickets.filter(
            (t) => t.status === 'open' || t.status === 'in_progress',
          );
          const unreadAlerts = db.adminAlerts.filter((a) => !a.read).length;

          let safeSettings: PlatformSettings = db.settings;
          if (!isMain && scopedTab !== 'settings') {
            const {
              smtpPass: _smtpPass,
              smtpUser: _smtpUser,
              smtpHost: _smtpHost,
              resendApiKey: _resendApiKey,
              ...restSettings
            } = db.settings;
            safeSettings = restSettings as PlatformSettings;
          }

          return okJson({
            settings: safeSettings,
            metrics: {
              totalUsers: db.users.length,
              totalRevenue,
              totalDeposits,
              totalUserBalances,
              pendingDepositsCount: pendingDeposits.length,
              pendingBoostingCount: visibleBoostingOrders.filter(
                (b) =>
                  b.status === 'pending' || b.status === 'processing' || b.status === 'refilling',
              ).length,
              activeSmsCount: visibleSmsOrders.filter((s) => s.status === 'waiting').length,
              openTickets: openTickets.length,
              unreadAlerts,
            },
            users: allow(['overview', 'users']) ? db.users.map(toPublicUser) : [],
            transactions: allow(['overview', 'revenue', 'live', 'users', 'orders', 'paymonetra_payments', 'accounting'])
              ? visibleTransactions
              : [],
            smsOrders: allow(['overview', 'revenue', 'live', 'users', 'orders', 'sms_numbers'])
              ? visibleSmsOrders
              : [],
            smsPool: allow(['overview', 'orders', 'catalog', 'sms_numbers']) ? db.smsPool : [],
            smsServices: db.smsServices,
            smsCountries: db.smsCountries,
            boostingOrders: allow(['overview', 'revenue', 'live', 'users', 'orders'])
              ? visibleBoostingOrders
              : [],
            boostingServices: db.boostingServices,
            marketplaceCategories: db.marketplaceCategories,
            marketplaceListings: db.marketplaceListings,
            vaultItems: allow(['overview', 'revenue', 'live', 'users', 'orders']) ? visibleVaultItems : [],
            customSections: db.customSections,
            notifications: allow(['overview', 'notifications']) ? db.notifications : [],
            emailLogs: allow(['overview', 'notifications']) ? db.emailLogs : [],
            tutorials: db.tutorials,
            tickets: allow(['overview', 'live', 'support']) ? db.tickets : [],
            adminAlerts: db.adminAlerts,
            promoCodes: db.promoCodes,
            auditLogs: allow(['overview', 'audit']) ? db.auditLogs : [],
            accountingRecords: allow(['overview', 'revenue', 'accounting'])
              ? db.accountingRecords || []
              : [],
            visitorStats: db.visitorStats || { totalVisits: 0, recentSessions: [] },
          });
        }

        // --- LIVE MONITOR FEED ---
        if (method === 'GET' && pathname === '/api/admin/live') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'overview', 'live');
          if (scopeErr) return scopeErr;
          this.expireTimedOutSmsOrders();
          const nowMs = Date.now();
          const recentSessions = (db.visitorStats?.recentSessions || []).slice(0, 30);
          const activeVisitors5m = recentSessions.filter(
            (s) => nowMs - new Date(s.visitedAt).getTime() <= 5 * 60 * 1000,
          ).length;
          return okJson({
            serverTime: new Date(nowMs).toISOString(),
            totalVisits: db.visitorStats?.totalVisits || 0,
            activeVisitors5m,
            recentSessions,
            waitingSms: db.smsOrders.filter((o) => !o.adminCleared && o.status === 'waiting').slice(0, 25),
            activeBoosting: db.boostingOrders
              .filter(
                (o) =>
                  !o.adminCleared &&
                  (o.status === 'pending' || o.status === 'processing' || o.status === 'refilling'),
              )
              .slice(0, 25),
            pendingDeposits: db.transactions
              .filter((t) => !t.adminCleared && t.type === 'deposit' && t.status === 'pending')
              .slice(0, 25),
            openTickets: db.tickets
              .filter((t) => t.status === 'open' || t.status === 'in_progress')
              .slice(0, 20),
            recentUsers: [...db.users]
              .sort(
                (a, b) =>
                  new Date(b.lastLoginAt || b.createdAt).getTime() -
                  new Date(a.lastLoginAt || a.createdAt).getTime(),
              )
              .slice(0, 15)
              .map(toPublicUser),
            recentAlerts: db.adminAlerts.slice(0, 25),
          });
        }

        // --- MAIN ADMIN IDENTITY & SINGLE-FEATURE SUB-ADMIN MANAGEMENT ---
        if (method === 'POST' && pathname === '/api/admin/main-admin/change-email') {
          const mainErr = this.requireMainAdmin(currentUser, request);
          if (mainErr) return mainErr;
          const body = await readJsonBody(request);
          const newEmail = String(body.newEmail || '').trim().toLowerCase();
          const currentPassword = String(body.currentPassword || '');
          if (!(await verifyPasswordWeb(currentPassword, currentUser.passwordHash))) {
            return errJson('Current password verification failed', 400);
          }
          if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
            return errJson('Please enter a valid email address', 400);
          }
          const conflict = db.users.some(
            (u) => u.id !== currentUser.id && u.email.toLowerCase() === newEmail,
          );
          if (conflict) {
            return errJson('Another account already uses this email address', 409);
          }
          const oldEmail = currentUser.email;
          currentUser.email = newEmail;
          currentUser.isMainAdmin = true;
          currentUser.allowedAdminTab = undefined;
          db.settings.mainAdminEmail = newEmail;
          this.logAudit(
            newEmail,
            'MAIN_ADMIN_EMAIL_CHANGE',
            oldEmail,
            `Main Admin email updated from ${oldEmail} to ${newEmail}`,
          );
          this.persistKeys('users', 'settings', 'auditLogs');
          return okJson({ user: toPublicUser(currentUser), settings: db.settings });
        }

        if (method === 'GET' && pathname === '/api/admin/sub-admins') {
          const mainErr = this.requireMainAdmin(currentUser, request);
          if (mainErr) return mainErr;
          const mainAdmin = db.users.find((u) => this.isMainAdminUser(u));
          const subAdmins = db.users
            .filter((u) => u.role === 'admin' && !this.isMainAdminUser(u))
            .map(toPublicUser);
          return okJson({
            mainAdmin: mainAdmin ? toPublicUser(mainAdmin) : null,
            subAdmins,
            delegatableTabs: DELEGATABLE_ADMIN_TABS,
          });
        }

        if (method === 'POST' && pathname === '/api/admin/sub-admins') {
          const mainErr = this.requireMainAdmin(currentUser, request);
          if (mainErr) return mainErr;
          const body = await readJsonBody(request);
          const allowedAdminTab = String(body.allowedAdminTab || '') as AdminFeatureTab;
          if (!DELEGATABLE_ADMIN_TABS.includes(allowedAdminTab)) {
            return errJson('Select one valid single admin feature to delegate', 400);
          }
          const userId = String(body.userId || '').trim();
          const email = String(body.email || '').trim().toLowerCase();
          const name = String(body.name || '').trim();
          const password = String(body.password || '');

          let target: StoredUser | undefined;
          if (userId) {
            target = db.users.find((u) => u.id === userId);
            if (!target) return errJson('Selected user not found', 404);
          } else if (email) {
            target = db.users.find((u) => u.email.toLowerCase() === email);
            if (!target) {
              if (!name || name.length < 2 || password.length < 6) {
                return errJson('Name (min 2 chars) and password (min 6 chars) are required for a new sub-admin', 400);
              }
              target = {
                id: makeId('usr'),
                name,
                email,
                passwordHash: await hashPasswordWeb(password),
                role: 'admin',
                isMainAdmin: false,
                allowedAdminTab,
                authProvider: 'email',
                emailVerified: true,
                balance: 0,
                status: 'active',
                referralCode: `SD${randomHex(3).toUpperCase()}`,
                createdAt: new Date().toISOString(),
              };
              db.users.push(target);
            }
          } else {
            return errJson('Provide an existing user or email to assign a sub-admin', 400);
          }

          if (this.isMainAdminUser(target)) {
            return errJson('Cannot restrict or modify the protected Main Admin account', 400);
          }

          target.role = 'admin';
          target.isMainAdmin = false;
          target.status = 'active';
          target.allowedAdminTab = allowedAdminTab;

          this.logAudit(
            currentUser.email,
            'DELEGATE_SUB_ADMIN',
            target.email,
            `Assigned single admin feature: ${allowedAdminTab}`,
          );
          this.persistKeys('users', 'auditLogs');
          return okJson({ user: toPublicUser(target) });
        }

        const subAdminIdMatch = pathname.match(/^\/api\/admin\/sub-admins\/([^/]+)$/);
        if (method === 'DELETE' && subAdminIdMatch) {
          const mainErr = this.requireMainAdmin(currentUser, request);
          if (mainErr) return mainErr;
          const targetId = decodeURIComponent(subAdminIdMatch[1]);
          const target = db.users.find((u) => u.id === targetId);
          if (!target) return errJson('Sub-admin not found', 404);
          if (this.isMainAdminUser(target)) {
            return errJson('Main Admin is permanently protected and cannot be revoked', 403);
          }
          target.role = 'user';
          target.isMainAdmin = false;
          target.allowedAdminTab = undefined;
          this.logAudit(
            currentUser.email,
            'REVOKE_SUB_ADMIN',
            target.email,
            'Reverted sub-admin back to standard user',
          );
          this.persistKeys('users', 'auditLogs');
          return okJson({ ok: true });
        }

        // --- ADMIN PAYMONETRA PAYMENTS MANAGEMENT ---
        if (method === 'GET' && pathname === '/api/admin/payments/paymonetra') {
          const scopeErr = this.requireAdminScope(
            currentUser,
            request,
            'overview',
            'orders',
            'paymonetra_payments',
            'accounting',
            'revenue',
          );
          if (scopeErr) return scopeErr;
          const keyMode = getPaymonetraKeyMode(this.env.PAYMONETRA_SECRET_KEY || '');
          const webhookConfigured = Boolean((this.env.PAYMONETRA_WEBHOOK_SECRET || '').trim());
          const allPm = db.transactions.filter(
            (t) => t.type === 'deposit' && (t.paymentMethod === 'payment_link' || Boolean(t.externalReference)),
          );
          const totalFunding = allPm
            .filter((t) => t.status === 'verified')
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          return okJson({
            config: {
              apiConfigured: Boolean(keyMode),
              webhookConfigured,
              mode: keyMode,
              webhookPath: '/api/payments/paymonetra/webhook',
            },
            summary: {
              totalFunding,
              successfulCount: allPm.filter((t) => t.status === 'verified').length,
              pendingCount: allPm.filter((t) => t.status === 'pending').length,
              failedCount: allPm.filter((t) => t.status === 'rejected').length,
              underpaidCount: allPm.filter((t) => t.underpaid).length,
            },
            payments: allPm,
          });
        }

        if (method === 'POST' && pathname === '/api/admin/payments/paymonetra/verify') {
          const scopeErr = this.requireAdminScope(
            currentUser,
            request,
            'overview',
            'orders',
            'paymonetra_payments',
            'accounting',
          );
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const refOrId = String(body.reference || body.transactionId || '').trim();
          if (!refOrId) return errJson('Transaction reference or ID is required.', 400);
          const secretKey = (this.env.PAYMONETRA_SECRET_KEY || '').trim();
          if (!getPaymonetraKeyMode(secretKey)) {
            return errJson('PAYMONETRA_SECRET_KEY is not configured on the server.', 503);
          }
          const result = await this.verifyAndReconcilePaymonetraTx(refOrId, secretKey);
          this.logAudit(
            currentUser.email,
            'PAYMONETRA_MANUAL_REVERIFY',
            refOrId,
            `Outcome: ${result.outcome} — ${result.message}`,
          );
          this.persistKeys('auditLogs');
          return okJson({
            ok: true,
            outcome: result.outcome,
            message: result.message,
            transaction: result.transaction,
          });
        }

        // --- IMMUTABLE ACCOUNTING LEDGER CONTROLS ---
        const adminAccDelMatch = pathname.match(/^\/api\/admin\/accounting\/([^/]+)$/);
        if (method === 'DELETE' && adminAccDelMatch && pathname !== '/api/admin/accounting/clear') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'accounting');
          if (scopeErr) return scopeErr;
          const accId = decodeURIComponent(adminAccDelMatch[1]);
          const before = (db.accountingRecords || []).length;
          const target = (db.accountingRecords || []).find((r) => r.id === accId);
          if (!target) return errJson('Accounting record not found', 404);
          db.accountingRecords = db.accountingRecords.filter((r) => r.id !== accId);
          this.logAudit(
            currentUser.email,
            'DELETE_ACCOUNTING_RECORD',
            target.sourceId,
            `Deleted accounting entry ${target.title} (${before} -> ${db.accountingRecords.length})`,
          );
          this.persistKeys('accountingRecords', 'auditLogs');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/accounting/clear') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'accounting');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const scope = String(body.scope || 'all');
          const current = db.accountingRecords || [];
          let removed = 0;
          if (scope === 'order' || scope === 'transaction') {
            db.accountingRecords = current.filter((r) => {
              if (r.kind === scope) {
                removed += 1;
                return false;
              }
              return true;
            });
          } else {
            removed = current.length;
            db.accountingRecords = [];
          }
          this.logAudit(
            currentUser.email,
            'CLEAR_ACCOUNTING_ARCHIVE',
            scope,
            `Cleared ${removed} immutable accounting record(s) from Accounting Console`,
          );
          this.persistKeys('accountingRecords', 'auditLogs');
          return okJson({ ok: true, removed });
        }

        // --- SOFT REFRESH WEBSITE ---
        if (method === 'POST' && pathname === '/api/admin/system/refresh-ops') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'overview', 'settings');
          if (scopeErr) return scopeErr;
          const counts = {
            smsOrders: db.smsOrders.length,
            boostingOrders: db.boostingOrders.length,
            vaultItems: db.vaultItems.length,
            transactions: db.transactions.length,
          };
          db.smsOrders = [];
          db.boostingOrders = [];
          db.vaultItems = [];
          db.transactions = [];
          db.pendingSignups = [];
          db.smsPool.forEach((p) => {
            p.used = false;
            p.assignedOrderId = undefined;
          });
          this.logAudit(
            currentUser.email,
            'REFRESH_WEBSITE_OPS',
            'System Reset',
            `Refreshed live queues (cleared ${counts.transactions} tx, ${counts.smsOrders} sms, ${counts.boostingOrders} boost, ${counts.vaultItems} vault); preserved all users, wallet balances, website settings/logo, products & accounting archive`,
          );
          this.persistKeys(
            'smsOrders',
            'boostingOrders',
            'vaultItems',
            'transactions',
            'pendingSignups',
            'smsPool',
            'auditLogs',
          );
          return okJson({
            ok: true,
            cleared: counts,
            preserved: {
              users: db.users.length,
              accountingRecords: (db.accountingRecords || []).length,
              marketplaceListings: db.marketplaceListings.length,
            },
          });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/sweep-expired-sms') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'overview', 'power_suite', 'orders', 'live', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const refundedCount = this.expireTimedOutSmsOrders();
          if (refundedCount > 0) {
            this.logAudit(
              currentUser.email,
              'SWEEP_EXPIRED_SMS',
              `${refundedCount} SMS order(s)`,
              `Swept and auto-refunded ${refundedCount} timed-out SMS order(s)`,
            );
            this.persistKeys('auditLogs');
          }
          return okJson({ ok: true, refundedCount });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/bulk-price-adjust') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'catalog', 'overview');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const target = String(body.target || 'marketplace');
          const percent = Number(body.percent || 0);
          if (!['marketplace', 'sms', 'boosting'].includes(target)) {
            return errJson('Invalid catalog target', 400);
          }
          if (!Number.isFinite(percent) || percent < -50 || percent > 200 || percent === 0) {
            return errJson('Percentage must be between -50 and +200 (non-zero)', 400);
          }
          const factor = 1 + percent / 100;
          let updatedCount = 0;
          if (target === 'marketplace') {
            db.marketplaceListings.forEach((item) => {
              item.price = Math.max(50, Math.round(item.price * factor));
              updatedCount += 1;
            });
            this.persistKeys('marketplaceListings');
          } else if (target === 'sms') {
            db.smsServices.forEach((svc) => {
              svc.basePrice = Math.max(50, Math.round(svc.basePrice * factor));
              updatedCount += 1;
            });
            this.persistKeys('smsServices');
          } else {
            db.boostingServices.forEach((svc) => {
              svc.ratePer1k = Math.max(50, Math.round(svc.ratePer1k * factor));
              updatedCount += 1;
            });
            this.persistKeys('boostingServices');
          }
          this.logAudit(
            currentUser.email,
            'BULK_PRICE_ADJUST',
            target,
            `Adjusted ${updatedCount} ${target} prices by ${percent > 0 ? `+${percent}` : percent}%`,
          );
          this.persistKeys('auditLogs');
          return okJson({ ok: true, target, percent, updatedCount });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/bulk-restock') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'catalog', 'sms_numbers', 'overview');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const target = String(body.target || 'marketplace');
          const mode = body.mode === 'floor' ? 'floor' : 'add';
          const amount = Math.round(Number(body.amount || 0));
          if (!['marketplace', 'sms'].includes(target)) {
            return errJson('Invalid restock target', 400);
          }
          if (!Number.isFinite(amount) || amount < 1 || amount > 100_000) {
            return errJson('Restock quantity must be between 1 and 100,000', 400);
          }
          let updatedCount = 0;
          if (target === 'marketplace') {
            db.marketplaceListings.forEach((item) => {
              item.stock = mode === 'floor' ? Math.max(item.stock, amount) : item.stock + amount;
              updatedCount += 1;
            });
            this.persistKeys('marketplaceListings');
          } else {
            db.smsServices.forEach((svc) => {
              svc.stock = mode === 'floor' ? Math.max(svc.stock, amount) : svc.stock + amount;
              updatedCount += 1;
            });
            this.persistKeys('smsServices');
          }
          this.logAudit(
            currentUser.email,
            'BULK_RESTOCK',
            target,
            `${mode === 'floor' ? 'Minimum stock floor' : 'Added'} ${amount} across ${updatedCount} items`,
          );
          this.persistKeys('auditLogs');
          return okJson({ ok: true, target, mode, amount, updatedCount });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/toggle-popular') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'catalog', 'overview');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const popular =
            typeof body.mode === 'string'
              ? body.mode === 'apply'
              : Boolean(body.popular);
          const category = String(body.category || '').trim();
          const customPopularTag = String(body.popularTag || '').trim().slice(0, 48);
          let updatedCount = 0;
          db.marketplaceListings.forEach((item) => {
            if (!category || category === 'All' || item.category === category) {
              if (popular) {
                item.popularTag = customPopularTag || item.popularTag?.trim() || item.category || 'Popular';
              } else {
                item.popularTag = '';
              }
              updatedCount += 1;
            }
          });
          this.logAudit(
            currentUser.email,
            'TOGGLE_POPULAR_TAGS',
            category || 'All Categories',
            `${popular ? `Enabled "${customPopularTag || 'Popular'}"` : 'Cleared'} Popular tag on ${updatedCount} products`,
          );
          this.persistKeys('marketplaceListings', 'auditLogs');
          return okJson({ ok: true, popular, popularTag: customPopularTag, updatedCount });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/verify-pending-users') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'users', 'overview');
          if (scopeErr) return scopeErr;
          let verifiedUsers = 0;
          db.users.forEach((u) => {
            if (u.emailVerified === false) {
              u.emailVerified = true;
              verifiedUsers += 1;
            }
          });
          const clearedPending = (db.pendingSignups || []).length;
          db.pendingSignups = [];
          this.logAudit(
            currentUser.email,
            'VERIFY_ALL_USERS',
            `${verifiedUsers} users`,
            `Verified ${verifiedUsers} accounts and cleared ${clearedPending} stale signup OTPs`,
          );
          this.persistKeys('users', 'pendingSignups', 'auditLogs');
          return okJson({ ok: true, verifiedUsers, verifiedCount: verifiedUsers, clearedPending });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/bulk-credit-users') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'users', 'overview');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const segment = String(body.segment || 'all');
          const mode = body.mode === 'debit' ? 'debit' : 'credit';
          const amount = Math.round(Number(body.amount || 0));
          const note = String(body.note || '').trim().slice(0, 140) || `Bulk ${mode} by Overwatch`;
          if (!['all', 'verified', 'zero_balance', 'active_only'].includes(segment)) {
            return errJson('Invalid user segment selected', 400);
          }
          if (!Number.isFinite(amount) || amount < 1 || amount > 10_000_000) {
            return errJson('Amount must be between 1 and 10,000,000', 400);
          }

          const targets = db.users.filter((u) => {
            if (u.role === 'admin' || this.isMainAdminUser(u)) return false;
            if (segment === 'verified') return u.emailVerified !== false;
            if (segment === 'zero_balance') return u.balance <= 0;
            if (segment === 'active_only') return u.status === 'active';
            return true;
          });

          const now = new Date().toISOString();
          let affectedCount = 0;
          let totalAmount = 0;
          for (const u of targets) {
            const delta = mode === 'credit' ? amount : Math.min(u.balance, amount);
            if (mode === 'debit' && delta <= 0) continue;
            u.balance = mode === 'credit' ? u.balance + delta : Math.max(0, u.balance - delta);
            affectedCount += 1;
            totalAmount += delta;
            const txId = makeId('tx');
            const txType = mode === 'credit' ? 'admin_credit' : 'admin_debit';
            db.transactions.unshift({
              id: txId,
              userId: u.id,
              userName: u.name,
              userEmail: u.email,
              type: txType,
              amount: delta,
              status: 'completed',
              description: note,
              adminNote: note,
              createdAt: now,
            });
            this.recordAccountingEntry({
              kind: 'transaction',
              sourceId: txId,
              category: txType,
              userId: u.id,
              userName: u.name,
              userEmail: u.email,
              title: mode === 'credit' ? 'BULK ADMIN CREDIT' : 'BULK ADMIN DEBIT',
              detail: `${note} [${segment}]`,
              amount: delta,
              status: 'completed',
              createdAt: now,
            });
            db.notifications.unshift({
              id: makeId('ntf'),
              title: mode === 'credit' ? 'Wallet Credited' : 'Wallet Adjusted',
              message: `${mode === 'credit' ? 'Added' : 'Deducted'} ${db.settings.currencySymbol}${delta.toLocaleString()} — ${note}`,
              type: mode === 'credit' ? 'success' : 'info',
              targetUserId: u.id,
              readBy: [],
              createdAt: now,
            });
          }

          this.logAudit(
            currentUser.email,
            'BULK_WALLET_ADJUST',
            `${affectedCount} users (${segment})`,
            `${mode === 'credit' ? 'Credited' : 'Debited'} ${db.settings.currencySymbol}${amount.toLocaleString()} across ${affectedCount} accounts (Total ${db.settings.currencySymbol}${totalAmount.toLocaleString()})`,
          );
          this.persistKeys('users', 'transactions', 'accountingRecords', 'notifications', 'auditLogs');
          return okJson({ ok: true, segment, mode, amount, affectedCount, totalAmount });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/bulk-process-orders') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'orders', 'overview');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const action = String(body.action || '');
          if (action !== 'complete_boosting' && action !== 'cancel_refund_boosting') {
            return errJson('Invalid bulk order action', 400);
          }

          const now = new Date().toISOString();
          let updatedCount = 0;
          let refundedAmount = 0;

          for (const order of db.boostingOrders) {
            if (order.status !== 'pending' && order.status !== 'processing' && order.status !== 'refilling') {
              continue;
            }
            if (action === 'complete_boosting') {
              order.status = 'completed';
              order.remains = 0;
              order.updatedAt = now;
              this.syncAccountingStatus(order.id, 'completed');
              updatedCount += 1;
            } else {
              order.status = 'cancelled';
              order.updatedAt = now;
              this.syncAccountingStatus(order.id, 'cancelled');
              const user = db.users.find((u) => u.id === order.userId);
              if (user && order.amount > 0) {
                user.balance += order.amount;
                refundedAmount += order.amount;
                const refTxId = makeId('tx');
                db.transactions.unshift({
                  id: refTxId,
                  userId: user.id,
                  userName: user.name,
                  userEmail: user.email,
                  type: 'refund',
                  amount: order.amount,
                  status: 'completed',
                  description: `Bulk refund for cancelled boost order ${order.id}`,
                  createdAt: now,
                });
                this.recordAccountingEntry({
                  kind: 'transaction',
                  sourceId: refTxId,
                  category: 'refund',
                  userId: user.id,
                  userName: user.name,
                  userEmail: user.email,
                  title: 'BULK BOOST REFUND',
                  detail: `Bulk refund for cancelled boost order ${order.id}`,
                  amount: order.amount,
                  status: 'completed',
                  createdAt: now,
                });
              }
              updatedCount += 1;
            }
          }

          this.logAudit(
            currentUser.email,
            'BULK_PROCESS_ORDERS',
            `${updatedCount} boosting orders`,
            action === 'complete_boosting'
              ? `Marked ${updatedCount} active boosting orders completed`
              : `Cancelled & refunded ${updatedCount} boosting orders (${db.settings.currencySymbol}${refundedAmount.toLocaleString()})`,
          );
          this.persistKeys('boostingOrders', 'users', 'transactions', 'accountingRecords', 'auditLogs');
          return okJson({ ok: true, action, updatedCount, refundedAmount });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/force-logout-all') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'users', 'overview', 'settings');
          if (scopeErr) return scopeErr;
          const nextEpoch = Math.max(1, Math.floor(Number(db.settings.authSessionEpoch ?? 1))) + 1;
          db.settings.authSessionEpoch = nextEpoch;
          this.logAudit(
            currentUser.email,
            'FORCE_LOGOUT_ALL',
            `Epoch v${nextEpoch}`,
            `Invalidated all non-main-admin active sessions (epoch ${nextEpoch})`,
          );
          this.persistKeys('settings', 'auditLogs');
          return okJson({ ok: true, authSessionEpoch: nextEpoch });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/targeted-broadcast') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'power_suite', 'notifications', 'overview');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const segment = String(body.segment || 'all');
          const title = String(body.title || '').trim().slice(0, 120);
          const message = String(body.message || '').trim().slice(0, 1500);
          const type = body.type === 'success' || body.type === 'warning' ? body.type : 'info';
          const sendEmail = Boolean(body.sendEmail);

          if (!['all', 'verified', 'unfunded', 'spenders'].includes(segment)) {
            return errJson('Invalid broadcast segment', 400);
          }
          if (!title || !message) {
            return errJson('Campaign title and message are required', 400);
          }

          const spenderIds = new Set(
            db.transactions.filter((t) => t.type === 'purchase').map((t) => t.userId),
          );
          const targets = db.users.filter((u) => {
            if (u.role === 'admin' || this.isMainAdminUser(u) || u.status !== 'active') return false;
            if (segment === 'verified') return u.emailVerified !== false;
            if (segment === 'unfunded') return u.balance <= 0;
            if (segment === 'spenders') return spenderIds.has(u.id);
            return true;
          });

          const now = new Date().toISOString();
          let sentEmails = 0;
          const safeTitleHtml = escapeHtmlWeb(title);
          const safeMessageHtml = escapeHtmlWeb(message);

          for (const u of targets) {
            db.notifications.unshift({
              id: makeId('ntf'),
              title,
              message,
              type,
              targetUserId: u.id,
              readBy: [],
              createdAt: now,
            });

            if (sendEmail && u.email) {
              db.emailLogs.unshift({
                id: makeId('eml'),
                to: u.email,
                subject: title,
                body: message,
                sentBy: currentUser.email,
                createdAt: now,
              });
              const mailRes = await sendTransactionalEmailWeb({
                to: u.email,
                subject: title,
                text: message,
                html: `<div style="font-family:sans-serif;padding:24px;color:#0F172A;"><h2 style="margin:0 0 12px;">${safeTitleHtml}</h2><p style="white-space:pre-line;line-height:1.6;">${safeMessageHtml}</p></div>`,
                settings: db.settings,
                envResendApiKey: this.env.RESEND_API_KEY,
                envResendFrom: this.env.RESEND_FROM || this.env.SMTP_FROM,
              });
              if (mailRes.delivered) sentEmails += 1;
            }
          }

          this.logAudit(
            currentUser.email,
            'TARGETED_BROADCAST',
            `${targets.length} users (${segment})`,
            `Sent "${title}" to ${targets.length} accounts (${sentEmails} emails delivered)`,
          );
          this.persistKeys('notifications', 'emailLogs', 'auditLogs');
          return okJson({ ok: true, segment, recipientCount: targets.length, sentEmails });
        }

        if (method === 'POST' && pathname === '/api/admin/tools/import-backup') {
          if (!this.isMainAdminUser(currentUser)) {
            return errJson('Main Admin privileges required for backup restore', 403);
          }
          const body = await readJsonBody(request);
          const rawBackup = body.backup;
          if (!rawBackup || typeof rawBackup !== 'object' || Array.isArray(rawBackup)) {
            return errJson('Invalid backup JSON object', 400);
          }
          const backup = rawBackup as Record<string, unknown>;
          const restoredParts: string[] = [];
          const keysToPersist: Array<keyof DatabaseState> = ['auditLogs'];

          if (backup.settings && typeof backup.settings === 'object' && !Array.isArray(backup.settings)) {
            const preservedMainEmail = db.settings.mainAdminEmail;
            const preservedEpoch = db.settings.authSessionEpoch ?? 1;
            const incomingSettings = backup.settings as Record<string, unknown>;
            const merged = { ...db.settings };
            for (const [k, v] of Object.entries(incomingSettings)) {
              if (k === 'mainAdminEmail' || k === 'authSessionEpoch') continue;
              if (v !== undefined) {
                (merged as Record<string, unknown>)[k] = v;
              }
            }
            merged.mainAdminEmail = preservedMainEmail;
            merged.authSessionEpoch = preservedEpoch;
            db.settings = merged;
            restoredParts.push('settings');
            keysToPersist.push('settings');
          }

          if (Array.isArray(backup.marketplaceCategories)) {
            db.marketplaceCategories = backup.marketplaceCategories as DatabaseState['marketplaceCategories'];
            restoredParts.push('marketplaceCategories');
            keysToPersist.push('marketplaceCategories');
          }
          if (Array.isArray(backup.marketplaceListings)) {
            db.marketplaceListings = backup.marketplaceListings as DatabaseState['marketplaceListings'];
            restoredParts.push('marketplaceListings');
            keysToPersist.push('marketplaceListings');
          }
          if (Array.isArray(backup.smsCountries)) {
            db.smsCountries = backup.smsCountries as DatabaseState['smsCountries'];
            restoredParts.push('smsCountries');
            keysToPersist.push('smsCountries');
          }
          if (Array.isArray(backup.smsServices)) {
            db.smsServices = backup.smsServices as DatabaseState['smsServices'];
            restoredParts.push('smsServices');
            keysToPersist.push('smsServices');
          }
          if (Array.isArray(backup.boostingServices)) {
            db.boostingServices = backup.boostingServices as DatabaseState['boostingServices'];
            restoredParts.push('boostingServices');
            keysToPersist.push('boostingServices');
          }
          if (Array.isArray(backup.customSections)) {
            db.customSections = backup.customSections as DatabaseState['customSections'];
            restoredParts.push('customSections');
            keysToPersist.push('customSections');
          }
          if (Array.isArray(backup.promoCodes)) {
            db.promoCodes = backup.promoCodes as DatabaseState['promoCodes'];
            restoredParts.push('promoCodes');
            keysToPersist.push('promoCodes');
          }
          if (Array.isArray(backup.tutorials)) {
            db.tutorials = backup.tutorials as DatabaseState['tutorials'];
            restoredParts.push('tutorials');
            keysToPersist.push('tutorials');
          }

          if (restoredParts.length === 0) {
            return errJson('Backup contained no recognized store sections to restore', 400);
          }

          this.logAudit(
            currentUser.email,
            'IMPORT_BACKUP',
            `${restoredParts.length} section(s)`,
            `Restored store configuration & catalog (${restoredParts.join(', ')}) while preserving user accounts & balances`,
          );
          this.persistKeys(...keysToPersist);
          return okJson({ ok: true, restoredParts });
        }

        if (method === 'POST' && pathname === '/api/admin/alerts/read-all') {
          db.adminAlerts.forEach((a) => {
            a.read = true;
          });
          this.persistKeys('adminAlerts');
          return okJson({ ok: true });
        }

        if (method === 'DELETE' && pathname === '/api/admin/alerts') {
          const count = db.adminAlerts.length;
          db.adminAlerts = [];
          this.logAudit(currentUser.email, 'CLEAR_ALERTS', 'adminAlerts', `Cleared ${count} alerts`);
          this.persistKeys('adminAlerts', 'auditLogs');
          return okJson({ ok: true, cleared: count });
        }

        if (method === 'POST' && pathname === '/api/admin/upload-video') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'cms', 'settings');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const dataUrl = String(body.videoDataUrl || '');
          const fileName = String(body.fileName || 'video.mp4');
          const match = dataUrl.match(/^data:(video\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (!match) {
            return errJson('Invalid video file format. Please upload MP4, WebM, or MOV.', 400);
          }
          const mime = match[1];
          const ext = mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4';
          const safeName = `landing_${Date.now()}_${randomHex(4)}.${ext}`;
          this.saveUploadBytes(safeName, mime, base64ToBytes(match[2]));
          const publicUrl = `/uploads/${safeName}`;
          db.settings.landingVideoUrl = publicUrl;
          this.logAudit(
            currentUser.email,
            'VIDEO_UPLOAD',
            fileName,
            `Uploaded landing video ${publicUrl}`,
          );
          this.persistKeys('settings', 'auditLogs');
          return okJson({ url: publicUrl, settings: db.settings });
        }

        if (method === 'POST' && pathname === '/api/admin/users') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const name = String(body.name || '').trim();
          const email = String(body.email || '').trim().toLowerCase();
          const password = String(body.password || 'SureDeal123!');
          const role = body.role === 'admin' ? 'admin' : 'user';
          if (role === 'admin' && !this.isMainAdminUser(currentUser)) {
            return errJson('Only Main Admin can create administrator accounts', 403);
          }
          const balance = Math.max(0, Number(body.balance || 0));

          if (!name || !email.includes('@')) {
            return errJson('Valid name and email are required', 400);
          }
          if (db.users.some((u) => u.email.toLowerCase() === email)) {
            return errJson('User with this email already exists', 409);
          }
          const newUser: StoredUser = {
            id: makeId('usr'),
            name,
            email,
            passwordHash: await hashPasswordWeb(password),
            role,
            isMainAdmin: false,
            allowedAdminTab: role === 'admin' ? 'overview' : undefined,
            emailVerified: true,
            balance,
            status: 'active',
            referralCode: `SD${randomHex(3).toUpperCase()}`,
            createdAt: new Date().toISOString(),
          };
          db.users.push(newUser);
          this.logAudit(
            currentUser.email,
            'CREATE_USER',
            newUser.email,
            `Role: ${role}, Initial Bal: ${balance}`,
          );
          this.persistKeys('users', 'auditLogs');
          return okJson({ user: toPublicUser(newUser) }, 201);
        }

        const adminUserBalMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/balance$/);
        if (method === 'POST' && adminUserBalMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users');
          if (scopeErr) return scopeErr;
          const targetId = decodeURIComponent(adminUserBalMatch[1]);
          const target = db.users.find((u) => u.id === targetId);
          if (!target) return errJson('User not found', 404);
          if (this.isMainAdminUser(target) && !this.isMainAdminUser(currentUser)) {
            return errJson('Main Admin account is permanently protected and cannot be modified', 403);
          }
          const body = await readJsonBody(request);
          const mode = String(body.mode || 'credit');
          const amount = Number(body.amount || 0);
          const note = String(body.note || 'Team balance adjustment').trim();
          if (!Number.isFinite(amount) || amount < 0) {
            return errJson('Amount must be a non-negative number', 400);
          }
          let delta = 0;
          let txType: 'admin_credit' | 'admin_debit' = 'admin_credit';
          if (mode === 'set') {
            delta = amount - target.balance;
            txType = delta >= 0 ? 'admin_credit' : 'admin_debit';
            target.balance = amount;
          } else if (mode === 'debit') {
            delta = Math.min(target.balance, amount);
            target.balance = Math.max(0, target.balance - amount);
            txType = 'admin_debit';
          } else {
            delta = amount;
            target.balance += amount;
            txType = 'admin_credit';
          }
          const balNow = new Date().toISOString();
          const balTxId = makeId('tx');
          db.transactions.unshift({
            id: balTxId,
            userId: target.id,
            userName: target.name,
            userEmail: target.email,
            type: txType,
            amount: Math.abs(delta),
            status: 'completed',
            description: note,
            createdAt: balNow,
          });
          this.recordAccountingEntry({
            kind: 'transaction',
            sourceId: balTxId,
            category: txType,
            userId: target.id,
            userName: target.name,
            userEmail: target.email,
            title: txType === 'admin_debit' ? 'ADMIN DEBIT' : 'ADMIN CREDIT',
            detail: note,
            amount: Math.abs(delta),
            status: 'completed',
            createdAt: balNow,
          });
          this.logAudit(
            currentUser.email,
            `BALANCE_${mode.toUpperCase()}`,
            target.email,
            `${note} (${amount})`,
          );
          this.persistKeys('users', 'transactions', 'accountingRecords', 'auditLogs');
          return okJson({ user: toPublicUser(target) });
        }

        if (method === 'POST' && pathname === '/api/admin/users/airdrop-bonus') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users', 'promos');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const amount = Number(body.amount || 0);
          const title = String(body.title || 'Creator Wallet Bonus').trim();
          const message = String(body.message || '').trim();
          if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
            return errJson('Enter a valid bonus amount between 1 and 1,000,000', 400);
          }
          const now = new Date().toISOString();
          const activeUsers = db.users.filter((u) => u.status === 'active' && u.role !== 'admin');
          for (const u of activeUsers) {
            u.balance += amount;
            const dropTxId = makeId('tx');
            db.transactions.unshift({
              id: dropTxId,
              userId: u.id,
              userName: u.name,
              userEmail: u.email,
              type: 'admin_credit',
              amount,
              status: 'completed',
              description: title,
              adminNote: `Overwatch Airdrop by ${db.settings.creatorName || 'Creator'}`,
              createdAt: now,
            });
            this.recordAccountingEntry({
              kind: 'transaction',
              sourceId: dropTxId,
              category: 'admin_credit',
              userId: u.id,
              userName: u.name,
              userEmail: u.email,
              title: 'CREATOR AIRDROP',
              detail: title,
              amount,
              status: 'completed',
              createdAt: now,
            });
          }
          if (activeUsers.length > 0) {
            db.notifications.unshift({
              id: makeId('ntf'),
              title,
              message:
                message ||
                `You received a ${db.settings.currencySymbol}${amount.toLocaleString()} wallet bonus drop!`,
              type: 'success',
              targetUserId: 'all',
              readBy: [],
              createdAt: now,
            });
          }
          this.logAudit(
            currentUser.email,
            'CREATOR_AIRDROP',
            `${activeUsers.length} active accounts`,
            `Credited ${db.settings.currencySymbol}${amount.toLocaleString()} each (${title})`,
          );
          this.persistKeys('users', 'transactions', 'accountingRecords', 'notifications', 'auditLogs');
          return okJson({
            creditedCount: activeUsers.length,
            totalDistributed: activeUsers.length * amount,
          });
        }

        const adminUserIdMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
        if (adminUserIdMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users');
          if (scopeErr) return scopeErr;
          const targetId = decodeURIComponent(adminUserIdMatch[1]);
          const target = db.users.find((u) => u.id === targetId);
          if (!target) return errJson('User not found', 404);
          const targetIsMain = this.isMainAdminUser(target);
          const callerIsMain = this.isMainAdminUser(currentUser);
          if (targetIsMain && !callerIsMain) {
            return errJson('Main Admin account is permanently protected and cannot be modified', 403);
          }
          const body = await readJsonBody(request);
          if (!callerIsMain && (target.role === 'admin' || body.role === 'admin')) {
            return errJson('Only Main Admin can modify administrator roles', 403);
          }
          if (typeof body.name === 'string' && body.name.trim()) {
            target.name = body.name.trim();
          }
          if (typeof body.email === 'string' && body.email.includes('@') && !targetIsMain) {
            target.email = body.email.trim().toLowerCase();
          }
          const isTargetAdmin = target.role === 'admin' || targetIsMain;
          if (targetIsMain && body.role === 'user') {
            return errJson('Cannot remove admin role from the Main Admin account', 400);
          }
          if (isTargetAdmin && body.status === 'suspended') {
            return errJson('Admin accounts cannot be suspended', 400);
          }
          if (body.role === 'admin' || body.role === 'user') {
            target.role = body.role;
            if (target.role === 'admin') {
              target.status = 'active';
            } else {
              target.allowedAdminTab = undefined;
            }
          }
          if (body.status === 'active' || body.status === 'suspended') {
            target.status = body.status;
            this.logAudit(
              currentUser.email,
              body.status === 'suspended' ? 'SUSPEND_USER' : 'RESTORE_USER',
              target.email,
              `Account set to ${body.status}`,
            );
          }
          if (typeof body.referralCode === 'string' && body.referralCode.trim()) {
            const cleanCode = body.referralCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
            if (cleanCode.length >= 3) {
              const conflict = db.users.some(
                (u) => u.id !== target.id && u.referralCode.toUpperCase() === cleanCode,
              );
              if (conflict) return errJson('Referral code already belongs to another user', 409);
              target.referralCode = cleanCode;
            }
          }
          if (typeof body.avatarUrl === 'string') {
            const av = body.avatarUrl.trim();
            if (!av) {
              target.avatarUrl = undefined;
            } else if (
              (av.startsWith('data:image/') || av.startsWith('https://') || av.startsWith('http://')) &&
              av.length <= 2_500_000
            ) {
              target.avatarUrl = av;
            }
          }
          if (typeof body.newPassword === 'string' && body.newPassword.length >= 6) {
            target.passwordHash = await hashPasswordWeb(body.newPassword);
            this.logAudit(
              currentUser.email,
              'RESET_PASSWORD',
              target.email,
              'Password updated by Admin',
            );
          }
          this.persistKeys('users', 'auditLogs');
          return okJson({ user: toPublicUser(target) });
        }

        if (adminUserIdMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users');
          if (scopeErr) return scopeErr;
          const targetId = decodeURIComponent(adminUserIdMatch[1]);
          const target = db.users.find((u) => u.id === targetId);
          if (!target) return errJson('User not found', 404);
          if (target.id === currentUser.id || this.isMainAdminUser(target)) {
            return errJson('Cannot permanently delete the Main Admin account', 403);
          }
          if (target.role === 'admin' && !this.isMainAdminUser(currentUser)) {
            return errJson('Only Main Admin can delete administrator accounts', 403);
          }
          const targetEmail = target.email.toLowerCase();
          db.users = db.users.filter(
            (u) => u.id !== target.id && u.email.toLowerCase() !== targetEmail,
          );
          db.users.forEach((u) => {
            if (u.referredBy === target.id) {
              u.referredBy = undefined;
            }
          });
          db.vaultItems = db.vaultItems.filter((v) => v.userId !== target.id);
          db.smsOrders = db.smsOrders.filter((s) => s.userId !== target.id);
          db.boostingOrders = db.boostingOrders.filter((b) => b.userId !== target.id);
          db.transactions = db.transactions.filter((t) => t.userId !== target.id);
          db.tickets = db.tickets.filter((t) => t.userId !== target.id);
          db.notifications = db.notifications.filter((n) => n.targetUserId !== target.id);
          this.logAudit(
            currentUser.email,
            'DELETE_USER_PERMANENT',
            target.email,
            'Permanently deleted user & all records',
          );
          this.persistKeys(
            'users',
            'vaultItems',
            'smsOrders',
            'boostingOrders',
            'transactions',
            'tickets',
            'notifications',
            'auditLogs',
          );
          return okJson({ ok: true });
        }

        // --- FULL USER ACCOUNT 360 ACTIVITY, LIVE IMPERSONATION & BULK ACTIONS ---
        const adminUserFullMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/full-activity$/);
        if (method === 'GET' && adminUserFullMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users', 'overview', 'live', 'accounting');
          if (scopeErr) return scopeErr;
          this.expireTimedOutSmsOrders();
          const targetId = decodeURIComponent(adminUserFullMatch[1]);
          const target = db.users.find((u) => u.id === targetId);
          if (!target) return errJson('User not found', 404);

          const transactions = db.transactions.filter((t) => t.userId === target.id);
          const smsOrders = db.smsOrders.filter((s) => s.userId === target.id);
          const boostingOrders = db.boostingOrders.filter((b) => b.userId === target.id);
          const vaultItems = db.vaultItems.filter((v) => v.userId === target.id);
          const tickets = db.tickets.filter((t) => t.userId === target.id);
          const notifications = db.notifications.filter(
            (n) => n.targetUserId === target.id || n.targetUserId === 'all',
          );
          const referrals = db.users.filter((u) => u.referredBy === target.id).map(toPublicUser);
          const accountingRecords = (db.accountingRecords || []).filter((r) => r.userId === target.id);
          const targetEmailLower = target.email.toLowerCase();
          const auditLogs = db.auditLogs.filter(
            (a) =>
              a.target.toLowerCase() === targetEmailLower ||
              a.actorEmail.toLowerCase() === targetEmailLower ||
              a.detail.toLowerCase().includes(targetEmailLower),
          );

          const totalDeposits = transactions
            .filter((t) => t.type === 'deposit' && t.status === 'verified')
            .reduce((s, t) => s + t.amount, 0);
          const totalPurchases = transactions
            .filter((t) => t.type === 'purchase' && t.status === 'completed')
            .reduce((s, t) => s + t.amount, 0);
          const totalRefunds = transactions
            .filter((t) => t.type === 'refund')
            .reduce((s, t) => s + t.amount, 0);
          const totalAdminCredits = transactions
            .filter((t) => t.type === 'admin_credit' || t.type === 'welcome_bonus' || t.type === 'referral_bonus')
            .reduce((s, t) => s + t.amount, 0);
          const clearedRecordsCount =
            transactions.filter((t) => t.adminCleared).length +
            smsOrders.filter((s) => s.adminCleared).length +
            boostingOrders.filter((b) => b.adminCleared).length +
            vaultItems.filter((v) => v.adminCleared).length;

          return okJson({
            user: toPublicUser(target),
            stats: {
              totalDeposits,
              totalPurchases,
              totalRefunds,
              totalAdminCredits,
              smsCount: smsOrders.length,
              boostingCount: boostingOrders.length,
              vaultCount: vaultItems.length,
              ticketsCount: tickets.length,
              referralsCount: referrals.length,
              clearedRecordsCount,
            },
            transactions,
            smsOrders,
            boostingOrders,
            vaultItems,
            tickets,
            notifications,
            referrals,
            accountingRecords,
            auditLogs,
          });
        }

        const adminUserImpersonateMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/impersonate$/);
        if (method === 'POST' && adminUserImpersonateMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users', 'overview');
          if (scopeErr) return scopeErr;
          const targetId = decodeURIComponent(adminUserImpersonateMatch[1]);
          const target = db.users.find((u) => u.id === targetId);
          if (!target) return errJson('User not found', 404);

          const callerIsMain = this.isMainAdminUser(currentUser);
          if (this.isMainAdminUser(target) && !callerIsMain) {
            return errJson('Main Admin account is permanently protected and cannot be impersonated', 403);
          }
          if (!callerIsMain && target.role === 'admin' && target.id !== currentUser.id) {
            return errJson('Only Main Admin can open another administrator account', 403);
          }
          this.logAudit(
            currentUser.email,
            'IMPERSONATE_USER',
            target.email,
            `Opened live user account session from Overwatch (${target.id})`,
          );
          this.persistKeys('auditLogs');
          const token = await signTokenWeb(
            target.id,
            this.sessionSecret!,
            db.settings.authSessionEpoch ?? 1,
          );
          return okJson({
            token,
            user: toPublicUser(target),
          });
        }

        if (method === 'POST' && pathname === '/api/admin/users/bulk-action') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'users');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const userIds = Array.isArray(body.userIds)
            ? Array.from(new Set(body.userIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)))
            : [];
          const action = String(body.action || '');
          if (userIds.length === 0) {
            return errJson('Select at least one user account', 400);
          }
          if (!['credit', 'debit', 'suspend', 'activate', 'notify'].includes(action)) {
            return errJson('Invalid bulk user action', 400);
          }
          const amount = Number(body.amount || 0);
          if ((action === 'credit' || action === 'debit') && (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000)) {
            return errJson('Enter a valid amount between 1 and 10,000,000', 400);
          }
          const title = String(body.title || '').trim();
          const message = String(body.message || '').trim();
          const note = String(body.note || '').trim();
          if (action === 'notify' && !title && !message) {
            return errJson('Notification title or message is required', 400);
          }

          const callerIsMain = this.isMainAdminUser(currentUser);
          const now = new Date().toISOString();
          let affectedCount = 0;
          let skippedCount = 0;

          for (const id of userIds) {
            const target = db.users.find((u) => u.id === id);
            if (!target) {
              skippedCount += 1;
              continue;
            }
            const targetIsMain = this.isMainAdminUser(target);
            if (targetIsMain && !callerIsMain) {
              skippedCount += 1;
              continue;
            }
            if (!callerIsMain && target.role === 'admin' && action !== 'notify') {
              skippedCount += 1;
              continue;
            }
            if (action === 'suspend' && (targetIsMain || target.role === 'admin')) {
              skippedCount += 1;
              continue;
            }

            if (action === 'credit' || action === 'debit') {
              const delta = action === 'debit' ? Math.min(target.balance, amount) : amount;
              target.balance =
                action === 'debit' ? Math.max(0, target.balance - amount) : target.balance + amount;
              const txType = action === 'debit' ? 'admin_debit' : 'admin_credit';
              const txDesc = note || (action === 'debit' ? 'Overwatch Bulk Debit' : 'Overwatch Bulk Credit');
              const txId = makeId('tx');
              db.transactions.unshift({
                id: txId,
                userId: target.id,
                userName: target.name,
                userEmail: target.email,
                type: txType,
                amount: delta,
                status: 'completed',
                description: txDesc,
                createdAt: now,
              });
              this.recordAccountingEntry({
                kind: 'transaction',
                sourceId: txId,
                category: txType,
                userId: target.id,
                userName: target.name,
                userEmail: target.email,
                title: action === 'debit' ? 'BULK DEBIT' : 'BULK CREDIT',
                detail: txDesc,
                amount: delta,
                status: 'completed',
                createdAt: now,
              });
            } else if (action === 'suspend') {
              target.status = 'suspended';
            } else if (action === 'activate') {
              target.status = 'active';
            } else if (action === 'notify') {
              db.notifications.unshift({
                id: makeId('ntf'),
                title: title || 'Important Account Notice',
                message: message || title,
                type: 'info',
                targetUserId: target.id,
                readBy: [],
                createdAt: now,
              });
            }
            affectedCount += 1;
          }

          this.logAudit(
            currentUser.email,
            `BULK_USER_${action.toUpperCase()}`,
            `${affectedCount} user(s)`,
            `Bulk ${action}${amount > 0 ? ` (${db.settings.currencySymbol}${amount.toLocaleString()})` : ''}; skipped ${skippedCount}`,
          );
          this.persistKeys('users', 'transactions', 'accountingRecords', 'notifications', 'auditLogs');
          return okJson({ ok: true, affectedCount, skippedCount });
        }

        // --- TRANSACTIONS ADMIN ---
        const txDecisionMatch = pathname.match(/^\/api\/admin\/transactions\/([^/]+)\/decision$/);
        if (method === 'POST' && txDecisionMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'live');
          if (scopeErr) return scopeErr;
          const txId = decodeURIComponent(txDecisionMatch[1]);
          const tx = db.transactions.find((t) => t.id === txId);
          if (!tx || tx.type !== 'deposit') {
            return errJson('Deposit transaction not found', 404);
          }
          const body = await readJsonBody(request);
          const decision = String(body.decision || '');
          const adminNote = String(body.adminNote || '').trim();
          const user = db.users.find((u) => u.id === tx.userId);

          const now = new Date().toISOString();
          if (decision === 'approve') {
            if (tx.status !== 'verified' && user) {
              user.balance += tx.amount;
              const bonusPct = Math.max(0, Math.min(100, Number(db.settings.depositBonusPercent ?? 0)));
              if (bonusPct > 0) {
                const bonusAmt = Math.round((tx.amount * bonusPct) / 100);
                if (bonusAmt > 0) {
                  user.balance += bonusAmt;
                  const bTxId = makeId('tx');
                  db.transactions.unshift({
                    id: bTxId,
                    userId: user.id,
                    userName: user.name,
                    userEmail: user.email,
                    type: 'admin_credit',
                    amount: bonusAmt,
                    status: 'completed',
                    description: `${bonusPct}% Deposit Promo Bonus`,
                    createdAt: now,
                  });
                  this.recordAccountingEntry({
                    kind: 'transaction',
                    sourceId: bTxId,
                    category: 'admin_credit',
                    userId: user.id,
                    userName: user.name,
                    userEmail: user.email,
                    title: 'DEPOSIT PROMO BONUS',
                    detail: `${bonusPct}% bonus on verified deposit`,
                    amount: bonusAmt,
                    status: 'completed',
                    createdAt: now,
                  });
                }
              }
              this.creditReferrerOnFirstVerifiedDeposit(user, now);
            }
            tx.status = 'verified';
            tx.adminNote = adminNote || 'Verified by Our Team';
            if (user) {
              db.notifications.unshift({
                id: makeId('ntf'),
                title: 'Deposit Approved',
                message: `Your ${db.settings.bankName} transfer of ${db.settings.currencySymbol}${tx.amount.toLocaleString()} has been verified and credited.`,
                type: 'success',
                targetUserId: user.id,
                readBy: [],
                createdAt: now,
              });
            }
          } else if (decision === 'reject' || decision === 'reverse') {
            if (tx.status === 'verified' && user) {
              user.balance = Math.max(0, user.balance - tx.amount);
            }
            tx.status = 'rejected';
            tx.adminNote = adminNote || 'Declined by Our Team';
            if (user) {
              db.notifications.unshift({
                id: makeId('ntf'),
                title: 'Deposit Declined',
                message: `Your transfer of ${db.settings.currencySymbol}${tx.amount.toLocaleString()} was declined. Reason: ${tx.adminNote}`,
                type: 'warning',
                targetUserId: user.id,
                readBy: [],
                createdAt: now,
              });
            }
          } else {
            return errJson('Invalid decision', 400);
          }

          this.syncAccountingStatus(tx.id, tx.status);
          this.logAudit(
            currentUser.email,
            `DEPOSIT_${decision.toUpperCase()}`,
            tx.userEmail,
            `Amount: ${tx.amount}`,
          );
          this.persistKeys(
            'transactions',
            'accountingRecords',
            'users',
            'notifications',
            'auditLogs',
          );
          return okJson({ transaction: tx });
        }

        const txReverifyMatch = pathname.match(/^\/api\/admin\/transactions\/([^/]+)\/reverify$/);
        if (txReverifyMatch && method === 'POST') {
          const scopeErr = this.requireAdminScope(
            currentUser,
            request,
            'orders',
            'live',
            'overview',
            'power_suite',
          );
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(txReverifyMatch[1]);
          const tx = db.transactions.find((t) => t.id === id && t.type === 'deposit');
          if (!tx) return errJson('Deposit not found', 404);
          let receiptDataUrl = tx.receiptImage || '';
          if (receiptDataUrl.startsWith('/uploads/')) {
            const name = decodeURIComponent(receiptDataUrl.slice('/uploads/'.length));
            const stored = this.readUploadBytes(name);
            if (stored) {
              let binary = '';
              const chunk = 0x8000;
              for (let i = 0; i < stored.bytes.length; i += chunk) {
                binary += String.fromCharCode(...stored.bytes.subarray(i, i + chunk));
              }
              receiptDataUrl = `data:${stored.mime};base64,${btoa(binary)}`;
            }
          }
          if (!receiptDataUrl.startsWith('data:image/')) {
            return errJson('Deposit has no verifiable receipt image attached', 400);
          }

          const existingDeposits = db.transactions
            .filter((t) => t.type === 'deposit' && t.id !== tx.id)
            .map((t) => ({
              id: t.id,
              receiptHash: t.receiptHash,
              reference: t.aiAudit?.extractedReference,
              amount: t.amount,
              status: t.status,
              createdAt: t.createdAt,
              senderName: t.aiAudit?.extractedSenderName,
            }));

          const { aiAudit, receiptHash, allChecksPassed } = await verifyMoniepointReceiptWithAiWeb({
            receiptDataUrl,
            claimedAmount: tx.amount,
            expectedBank: db.settings.bankName,
            expectedAccountNumber: db.settings.bankAccountNumber,
            expectedAccountName: db.settings.bankAccountName,
            existingDeposits,
            geminiApiKey: this.env.GEMINI_API_KEY,
          });

          tx.aiAudit = aiAudit;
          if (receiptHash) tx.receiptHash = receiptHash;

          let autoVerified = false;
          let autoRejected = false;
          if (tx.status === 'pending' && db.settings.autoApproveDeposits) {
            if (
              aiAudit.verdict === 'match' &&
              aiAudit.confidence >= 90 &&
              (aiAudit.qualityScore ?? 0) === 100 &&
              allChecksPassed
            ) {
              const targetUser = db.users.find((u) => u.id === tx.userId);
              if (targetUser) {
                tx.status = 'verified';
                targetUser.balance += tx.amount;
                this.creditReferrerOnFirstVerifiedDeposit(targetUser, new Date().toISOString());
                this.syncAccountingStatus(tx.id, 'verified');
                autoVerified = true;
              }
            } else if (aiAudit.verdict === 'mismatch' && aiAudit.confidence >= 85) {
              tx.status = 'rejected';
              this.syncAccountingStatus(tx.id, 'rejected');
              autoRejected = true;
            }
          }

          this.logAudit(
            currentUser.email,
            'REVERIFY_RECEIPT',
            tx.userEmail,
            `Verdict: ${aiAudit.verdict}, Quality: ${aiAudit.qualityScore ?? 0}%`,
          );
          this.persistKeys('transactions', 'accountingRecords', 'users', 'notifications', 'auditLogs');
          return okJson({ transaction: tx, autoVerified, autoRejected });
        }

        if (method === 'POST' && pathname === '/api/admin/transactions/bulk-approve-matched') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'live', 'overview', 'power_suite');
          if (scopeErr) return scopeErr;
          const matched = db.transactions.filter(
            (t) =>
              !t.adminCleared &&
              t.type === 'deposit' &&
              t.status === 'pending' &&
              t.aiAudit?.verdict === 'match' &&
              (t.aiAudit?.qualityScore ?? 0) === 100 &&
              t.aiAudit?.checks?.uniqueReference !== false &&
              t.aiAudit?.checks?.noTampering !== false &&
              t.aiAudit?.checks?.layoutAuthentic !== false &&
              t.aiAudit?.checks?.metadataClean !== false,
          );
          let totalCredited = 0;
          const now = new Date().toISOString();
          const bonusPct = Math.max(0, Math.min(100, Number(db.settings.depositBonusPercent ?? 0)));
          for (const tx of matched) {
            const targetUser = db.users.find((u) => u.id === tx.userId);
            if (targetUser) {
              targetUser.balance += tx.amount;
              if (bonusPct > 0) {
                const bonusAmt = Math.round((tx.amount * bonusPct) / 100);
                if (bonusAmt > 0) {
                  targetUser.balance += bonusAmt;
                }
              }
              this.creditReferrerOnFirstVerifiedDeposit(targetUser, now);
              db.notifications.unshift({
                id: makeId('ntf'),
                title: 'Deposit Approved',
                message: `Your ${db.settings.bankName} transfer of ${db.settings.currencySymbol}${tx.amount.toLocaleString()} has been verified and credited.`,
                type: 'success',
                targetUserId: targetUser.id,
                readBy: [],
                createdAt: now,
              });
            }
            tx.status = 'verified';
            tx.adminNote = 'Verified by Our Team';
            this.syncAccountingStatus(tx.id, 'verified');
            totalCredited += tx.amount;
          }
          if (matched.length > 0) {
            this.logAudit(
              currentUser.email,
              'BULK_APPROVE_MATCHED_DEPOSITS',
              `${matched.length} receipts`,
              `Total credited: ${totalCredited}`,
            );
            this.persistKeys(
              'transactions',
              'accountingRecords',
              'users',
              'notifications',
              'auditLogs',
            );
          }
          return okJson({ approvedCount: matched.length, totalCredited });
        }

        if (method === 'POST' && pathname === '/api/admin/transactions/clear') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const scope = String(body.scope || 'all');
          let removed = 0;
          const matchesScope = (t: DatabaseState['transactions'][number]) => {
            if (scope === 'all') return true;
            if (scope === 'deposit') return t.type === 'deposit';
            if (scope === 'processed_deposits') {
              return t.type === 'deposit' && (t.status === 'verified' || t.status === 'rejected');
            }
            if (scope === 'purchase') return t.type === 'purchase';
            if (scope === 'refund') return t.type === 'refund';
            if (scope === 'credits') {
              return (
                t.type === 'admin_credit' ||
                t.type === 'admin_debit' ||
                t.type === 'referral_bonus' ||
                t.type === 'welcome_bonus'
              );
            }
            return false;
          };
          for (const t of db.transactions) {
            if (!t.adminCleared && matchesScope(t)) {
              t.adminCleared = true;
              removed += 1;
            }
          }
          this.logAudit(
            currentUser.email,
            'CLEAR_TRANSACTIONS',
            scope,
            `Cleared ${removed} transaction record(s) from Overwatch (user history preserved)`,
          );
          this.persistKeys('transactions', 'auditLogs');
          return okJson({ ok: true, removed });
        }

        const adminTxDeleteMatch = pathname.match(/^\/api\/admin\/transactions\/([^/]+)$/);
        if (method === 'DELETE' && adminTxDeleteMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders');
          if (scopeErr) return scopeErr;
          const txId = decodeURIComponent(adminTxDeleteMatch[1]);
          const target = db.transactions.find((t) => t.id === txId && !t.adminCleared);
          if (!target) return errJson('Transaction record not found', 404);
          target.adminCleared = true;
          this.logAudit(
            currentUser.email,
            'DELETE_TRANSACTION',
            target.userEmail,
            `Cleared ${target.type} (${target.id}) from Overwatch (user history preserved)`,
          );
          this.persistKeys('transactions', 'auditLogs');
          return okJson({ ok: true });
        }

        // --- BOOSTING ADMIN ---
        if (method === 'POST' && pathname === '/api/admin/boosting-orders/bulk-status') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'live');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const fromStatus = String(body.fromStatus || '');
          const toStatus = String(body.toStatus || '');
          if (
            !['pending', 'processing', 'refilling'].includes(fromStatus) ||
            !['processing', 'completed'].includes(toStatus)
          ) {
            return errJson('Invalid bulk status transition', 400);
          }
          const now = new Date().toISOString();
          let updatedCount = 0;
          for (const order of db.boostingOrders) {
            if (!order.adminCleared && order.status === fromStatus) {
              order.status = toStatus as 'processing' | 'completed';
              if (toStatus === 'completed') order.remains = 0;
              order.updatedAt = now;
              updatedCount += 1;
            }
          }
          if (updatedCount > 0) {
            this.logAudit(
              currentUser.email,
              'BULK_BOOSTING_STATUS',
              `${fromStatus} -> ${toStatus}`,
              `Updated ${updatedCount} boosting orders`,
            );
            this.persistKeys('boostingOrders', 'auditLogs');
          }
          return okJson({ updatedCount });
        }

        const adminBoostMatch = pathname.match(/^\/api\/admin\/boosting-orders\/([^/]+)$/);
        if (adminBoostMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'live');
          if (scopeErr) return scopeErr;
          const orderId = decodeURIComponent(adminBoostMatch[1]);
          const order = db.boostingOrders.find((o) => o.id === orderId);
          if (!order) return errJson('Boosting order not found', 404);
          const body = await readJsonBody(request);
          const nextStatus = body.status;
          if (
            nextStatus === 'pending' ||
            nextStatus === 'processing' ||
            nextStatus === 'completed' ||
            nextStatus === 'cancelled' ||
            nextStatus === 'refilling'
          ) {
            if (nextStatus === 'cancelled' && order.status !== 'cancelled') {
              const user = db.users.find((u) => u.id === order.userId);
              if (user) {
                user.balance += order.amount;
                const refBoostNow = new Date().toISOString();
                const refBoostTxId = makeId('tx');
                db.transactions.unshift({
                  id: refBoostTxId,
                  userId: user.id,
                  userName: user.name,
                  userEmail: user.email,
                  type: 'refund',
                  amount: order.amount,
                  status: 'completed',
                  description: `Refund for cancelled boost order ${order.id}`,
                  createdAt: refBoostNow,
                });
                this.recordAccountingEntry({
                  kind: 'transaction',
                  sourceId: refBoostTxId,
                  category: 'refund',
                  userId: user.id,
                  userName: user.name,
                  userEmail: user.email,
                  title: 'BOOST CANCEL REFUND',
                  detail: `Refund for cancelled boost order ${order.id}`,
                  amount: order.amount,
                  status: 'completed',
                  createdAt: refBoostNow,
                });
              }
            }
            order.status = nextStatus;
            this.syncAccountingStatus(order.id, nextStatus);
            if (nextStatus === 'completed') order.remains = 0;
          }
          if (typeof body.remains === 'number') {
            order.remains = Math.max(0, body.remains);
          }
          order.updatedAt = new Date().toISOString();
          this.persistKeys('boostingOrders', 'users', 'transactions', 'accountingRecords');
          return okJson({ order });
        }

        if (adminBoostMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders');
          if (scopeErr) return scopeErr;
          const orderId = decodeURIComponent(adminBoostMatch[1]);
          const target = db.boostingOrders.find((o) => o.id === orderId && !o.adminCleared);
          if (!target) return errJson('Boosting order not found', 404);
          target.adminCleared = true;
          this.logAudit(
            currentUser.email,
            'DELETE_BOOSTING_ORDER',
            orderId,
            'Cleared boosting order from Overwatch (user copy preserved)',
          );
          this.persistKeys('boostingOrders', 'auditLogs');
          return okJson({ ok: true });
        }

        // --- SMS ADMIN ---
        const smsAssignMatch = pathname.match(/^\/api\/admin\/sms-orders\/([^/]+)\/assign-number$/);
        if (method === 'POST' && smsAssignMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'live', 'overview', 'sms_numbers');
          if (scopeErr) return scopeErr;
          this.expireTimedOutSmsOrders();
          const orderId = decodeURIComponent(smsAssignMatch[1]);
          const order = db.smsOrders.find((o) => o.id === orderId);
          if (!order) return errJson('SMS order not found', 404);
          if (order.status === 'cancelled' || order.status === 'expired') {
            return errJson(`Cannot assign a number to a ${order.status} order`, 400);
          }
          const body = await readJsonBody(request);
          const phoneNumber = String(body.phoneNumber || '').trim();
          if (!phoneNumber) return errJson('Phone number is required', 400);
          order.phoneNumber = phoneNumber;
          if (order.status === 'waiting') {
            order.expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
          }
          db.notifications.unshift({
            id: makeId('ntf'),
            title: `Number Assigned (${order.serviceName})`,
            message: `Your number ${phoneNumber} is now ready in your SMS Inbox. 15-minute OTP timer active.`,
            type: 'info',
            targetUserId: order.userId,
            readBy: [],
            createdAt: new Date().toISOString(),
          });
          this.logAudit(
            currentUser.email,
            'ASSIGN_SMS_NUMBER',
            order.id,
            `Assigned ${phoneNumber} to ${order.userEmail} (${order.serviceName})`,
          );
          this.persistKeys('smsOrders', 'notifications', 'auditLogs');
          this.scheduleNextSmsExpiryAlarm();
          return okJson({ order });
        }

        const smsDeliverMatch = pathname.match(/^\/api\/admin\/sms-orders\/([^/]+)\/deliver$/);
        if (method === 'POST' && smsDeliverMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'live', 'overview', 'sms_numbers');
          if (scopeErr) return scopeErr;
          this.expireTimedOutSmsOrders();
          const orderId = decodeURIComponent(smsDeliverMatch[1]);
          const order = db.smsOrders.find((o) => o.id === orderId);
          if (!order) return errJson('SMS order not found', 404);
          if (order.status === 'cancelled' || order.status === 'expired') {
            return errJson(`Cannot deliver an OTP to a ${order.status} order`, 400);
          }
          const body = await readJsonBody(request);
          const phoneNumberInput = String(body.phoneNumber || '').trim();
          if (phoneNumberInput) order.phoneNumber = phoneNumberInput;
          const otpCode = String(body.otpCode || '').trim();
          if (!otpCode) return errJson('OTP code is required', 400);
          const svc = db.smsServices.find((s) => s.id === order.serviceId);
          order.status = 'received';
          order.otpCode = otpCode;
          order.smsText =
            String(body.smsText || '').trim() ||
            (svc?.sampleTemplate || 'Your verification code is {{CODE}}').replace('{{CODE}}', otpCode);
          db.notifications.unshift({
            id: makeId('ntf'),
            title: `OTP Delivered (${order.serviceName})`,
            message: `Your OTP code ${otpCode} for ${order.phoneNumber} has arrived in your SMS Inbox.`,
            type: 'success',
            targetUserId: order.userId,
            readBy: [],
            createdAt: new Date().toISOString(),
          });
          this.logAudit(
            currentUser.email,
            'DELIVER_SMS_OTP',
            order.id,
            `Delivered OTP ${otpCode} to ${order.userEmail} (${order.phoneNumber})`,
          );
          this.persistKeys('smsOrders', 'notifications', 'auditLogs');
          return okJson({ order });
        }

        const smsDeleteMatch = pathname.match(/^\/api\/admin\/sms-orders\/([^/]+)$/);
        if (method === 'DELETE' && smsDeleteMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const orderId = decodeURIComponent(smsDeleteMatch[1]);
          const target = db.smsOrders.find((o) => o.id === orderId && !o.adminCleared);
          if (!target) return errJson('SMS order not found', 404);
          target.adminCleared = true;
          this.logAudit(
            currentUser.email,
            'DELETE_SMS_ORDER',
            orderId,
            'Cleared SMS order from Overwatch (user copy preserved)',
          );
          this.persistKeys('smsOrders', 'auditLogs');
          return okJson({ ok: true });
        }

        if (method === 'GET' && pathname === '/api/admin/sms/manesms/status') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const apiKey = (this.env.MANESMS_API_KEY || '').trim();
          const webhookConfigured = Boolean((this.env.MANESMS_WEBHOOK_SECRET || '').trim());
          let balanceUsd: number | null = null;
          let error = '';
          if (apiKey) {
            const balRes = await callManesms(apiKey, { action: 'getBalance' }, 10_000);
            balanceUsd = parseManesmsBalance(balRes.text);
            if (balanceUsd === null) {
              error = translateManesmsError(balRes.text);
            }
          }
          const activeCount = db.smsOrders.filter(
            (o) => o.provider === 'manesms' && o.status === 'waiting',
          ).length;
          return okJson({
            apiConfigured: Boolean(apiKey),
            webhookConfigured,
            balanceUsd,
            error: error || undefined,
            webhookPath: '/api/webhooks/manesms',
            activeCount,
            pricing: resolveManesmsPricingConfig(db.settings),
          });
        }

        if (method === 'POST' && pathname === '/api/admin/sms/manesms/pricing') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const nextRate = Number(body.usdToNgnRate);
          const nextMarkup = Number(body.markupPercent);
          const nextFixed = Number(body.fixedMarkupNgn);
          const nextMin = Number(body.minPriceNgn);
          if (!Number.isFinite(nextRate) || nextRate < 100 || nextRate > 50_000) {
            return errJson('USD to NGN rate must be between 100 and 50,000.', 400);
          }
          if (!Number.isFinite(nextMarkup) || nextMarkup < 0 || nextMarkup > 500) {
            return errJson('Markup percentage must be between 0% and 500%.', 400);
          }
          if (!Number.isFinite(nextFixed) || nextFixed < 0 || nextFixed > 50_000) {
            return errJson('Fixed fee must be between 0 and 50,000.', 400);
          }
          if (!Number.isFinite(nextMin) || nextMin < 50 || nextMin > 100_000) {
            return errJson('Minimum price must be between 50 and 100,000.', 400);
          }
          db.settings.smsUsdToNgnRate = Math.round(nextRate * 100) / 100;
          db.settings.smsMarkupPercent = Math.round(nextMarkup * 100) / 100;
          db.settings.smsFixedMarkupNgn = Math.round(nextFixed * 100) / 100;
          db.settings.smsMinPriceNgn = Math.round(nextMin * 100) / 100;
          this.logAudit(
            currentUser.email,
            'UPDATE_SMS_PRICING',
            'manesms',
            `Rate ${db.settings.smsUsdToNgnRate}, Markup ${db.settings.smsMarkupPercent}%, Fee ${db.settings.smsFixedMarkupNgn}, Min ${db.settings.smsMinPriceNgn}`,
          );
          this.persistKeys('settings', 'auditLogs');
          return okJson({
            ok: true,
            pricing: resolveManesmsPricingConfig(db.settings),
          });
        }

        if (method === 'GET' && pathname === '/api/admin/sms/manesms/active') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const apiKey = (this.env.MANESMS_API_KEY || '').trim();
          if (!apiKey) {
            return errJson('MANESMS_API_KEY is not configured on the server.', 503);
          }
          const res = await callManesms(
            apiKey,
            { action: 'getActiveActivations', start: 0, limit: 50 },
            10_000,
          );
          const activations = parseManesmsActiveActivations(res.text);
          return okJson({ activations, rawStatus: res.status });
        }

        if (method === 'POST' && pathname === '/api/admin/sms/manesms/sync') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const apiKey = (this.env.MANESMS_API_KEY || '').trim();
          if (!apiKey) {
            return errJson('MANESMS_API_KEY is not configured on the server.', 503);
          }
          const [balRes, cntRes, svcRes, priceRes] = await Promise.all([
            callManesms(apiKey, { action: 'getBalance' }, 10_000),
            callManesms(apiKey, { action: 'getCountries' }, 10_000),
            callManesms(apiKey, { action: 'getServicesList' }, 10_000),
            callManesms(apiKey, { action: 'getPrices', country: 187 }, 12_000),
          ]);
          const balanceUsd = parseManesmsBalance(balRes.text);
          if (balanceUsd === null) {
            return errJson(translateManesmsError(balRes.text), 502);
          }
          let countriesAvailable = 0;
          let servicesAvailable = 0;
          let updatedStock = 0;
          try {
            const cArr = JSON.parse(cntRes.text) as unknown[];
            if (Array.isArray(cArr)) countriesAvailable = cArr.length;
          } catch {}
          try {
            const sObj = JSON.parse(svcRes.text) as { services?: unknown[] };
            if (Array.isArray(sObj.services)) servicesAvailable = sObj.services.length;
          } catch {}
          try {
            const pObj = JSON.parse(priceRes.text) as Record<
              string,
              Record<string, { cost?: string | number; count?: number }>
            >;
            const usPrices = pObj['187'] || {};
            for (const svc of db.smsServices) {
              const code = resolveManesmsServiceCode(svc);
              if (code) svc.providerCode = code;
              const entry = code ? usPrices[code] : undefined;
              if (entry && typeof entry.count === 'number' && entry.count >= 0) {
                svc.stock = entry.count;
                updatedStock += 1;
              }
            }
            if (updatedStock > 0) this.persistKeys('smsServices');
          } catch {}
          return okJson({
            ok: true,
            balanceUsd,
            countriesAvailable,
            servicesAvailable,
            updatedStock,
          });
        }

        if (method === 'POST' && pathname === '/api/admin/sms-pool') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const phoneNumber = String(body.phoneNumber || '').trim();
          const countryId = String(body.countryId || 'cnt_us');
          const serviceId = String(body.serviceId || '');
          const presetOtp = String(body.presetOtp || '').trim();
          if (!phoneNumber) return errJson('Phone number is required', 400);
          const item = {
            id: makeId('pool'),
            phoneNumber,
            countryId,
            serviceId,
            presetOtp,
            used: false,
            createdAt: new Date().toISOString(),
          };
          db.smsPool.unshift(item);
          this.persistKeys('smsPool');
          return okJson({ item }, 201);
        }

        if (method === 'POST' && pathname === '/api/admin/sms-pool/bulk') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const linesRaw = String(body.lines || '').trim();
          const entries = Array.isArray(body.entries) ? body.entries : [];
          const countryId = String(body.countryId || 'cnt_us');
          const serviceId = String(body.serviceId || '');
          const parsedItems: { phoneNumber: string; presetOtp: string }[] = [];
          if (linesRaw) {
            for (const rawLine of linesRaw.split(/\r?\n/)) {
              const line = rawLine.trim();
              if (!line) continue;
              const parts = line.split(/[|,;\t]/).map((p) => p.trim());
              const phoneNumber = parts[0] || '';
              const presetOtp = parts[1] || '';
              if (phoneNumber) parsedItems.push({ phoneNumber, presetOtp });
            }
          } else if (entries.length > 0) {
            for (const entry of entries.slice(0, 200)) {
              const obj = (entry || {}) as { phoneNumber?: unknown; presetOtp?: unknown };
              const phoneNumber = String(obj.phoneNumber || '').trim();
              const presetOtp = String(obj.presetOtp || '').trim();
              if (phoneNumber) parsedItems.push({ phoneNumber, presetOtp });
            }
          }
          if (parsedItems.length === 0) {
            return errJson('Provide at least one phone number to import', 400);
          }
          const created = parsedItems.slice(0, 200).map((entry) => {
            const item = {
              id: makeId('pool'),
              phoneNumber: entry.phoneNumber,
              countryId,
              serviceId,
              presetOtp: entry.presetOtp,
              used: false,
              createdAt: new Date().toISOString(),
            };
            db.smsPool.unshift(item);
            return item;
          });
          this.logAudit(
            currentUser.email,
            'BULK_ADD_SMS_POOL',
            countryId,
            `Imported ${created.length} numbers into SMS pool`,
          );
          this.persistKeys('smsPool', 'auditLogs');
          return okJson({ addedCount: created.length, items: created }, 201);
        }

        if (method === 'POST' && pathname === '/api/admin/sms-pool/clear-ready') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const scope = String(body.scope || 'ready');
          const before = db.smsPool.length;
          if (scope === 'used') {
            db.smsPool = db.smsPool.filter((p) => !p.used);
          } else if (scope === 'all') {
            db.smsPool = [];
          } else {
            db.smsPool = db.smsPool.filter((p) => p.used);
          }
          const removedCount = before - db.smsPool.length;
          this.logAudit(
            currentUser.email,
            'CLEAR_SMS_POOL',
            scope,
            `Cleared ${removedCount} SMS pool numbers (${scope})`,
          );
          this.persistKeys('smsPool', 'auditLogs');
          return okJson({ ok: true, removedCount });
        }

        const smsPoolDelMatch = pathname.match(/^\/api\/admin\/sms-pool\/([^/]+)$/);
        if (method === 'DELETE' && smsPoolDelMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'orders', 'sms_numbers');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(smsPoolDelMatch[1]);
          db.smsPool = db.smsPool.filter((p) => p.id !== id);
          this.persistKeys('smsPool');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/orders/clear') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const scope = String(body.scope || 'completed');
          if (scope === 'all') {
            for (const s of db.smsOrders) s.adminCleared = true;
            for (const b of db.boostingOrders) b.adminCleared = true;
            for (const v of db.vaultItems) v.adminCleared = true;
          } else if (scope === 'sms') {
            for (const s of db.smsOrders) s.adminCleared = true;
          } else if (scope === 'boosting') {
            for (const b of db.boostingOrders) b.adminCleared = true;
          } else if (scope === 'vault') {
            for (const v of db.vaultItems) v.adminCleared = true;
          } else {
            for (const s of db.smsOrders) {
              if (s.status !== 'waiting') s.adminCleared = true;
            }
            for (const b of db.boostingOrders) {
              if (b.status !== 'pending' && b.status !== 'processing' && b.status !== 'refilling') {
                b.adminCleared = true;
              }
            }
          }
          this.logAudit(
            currentUser.email,
            'CLEAR_ORDERS',
            scope,
            `Cleared orders from Overwatch (${scope}); user order history preserved`,
          );
          this.persistKeys('smsOrders', 'boostingOrders', 'vaultItems', 'auditLogs');
          return okJson({ ok: true });
        }

        const adminVaultDelMatch = pathname.match(/^\/api\/admin\/vault-items\/([^/]+)$/);
        if (method === 'DELETE' && adminVaultDelMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'orders');
          if (scopeErr) return scopeErr;
          const vaultId = decodeURIComponent(adminVaultDelMatch[1]);
          const target = db.vaultItems.find((v) => v.id === vaultId && !v.adminCleared);
          if (!target) return errJson('Vault delivery record not found', 404);
          target.adminCleared = true;
          this.logAudit(
            currentUser.email,
            'DELETE_VAULT_ITEM',
            vaultId,
            'Cleared vault delivery record from Overwatch (buyer copy preserved)',
          );
          this.persistKeys('vaultItems', 'auditLogs');
          return okJson({ ok: true });
        }

        // --- ADMIN CATALOG CRUD ---
        if (method === 'POST' && pathname === '/api/admin/sms-services') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const svc: SmsService = {
            id: makeId('svc'),
            name: String(body.name || 'New Service').trim(),
            category: String(body.category || 'General').trim(),
            basePrice: Math.max(50, Number(body.basePrice || 1000)),
            successRate: Math.min(100, Math.max(50, Number(body.successRate || 98.5))),
            stock: Math.max(0, Number(body.stock || 500)),
            active: body.active !== false,
            sampleTemplate: String(body.sampleTemplate || 'Your verification code is {{CODE}}.'),
          };
          db.smsServices.push(svc);
          this.persistKeys('smsServices');
          return okJson({ service: svc }, 201);
        }

        const smsSvcMatch = pathname.match(/^\/api\/admin\/sms-services\/([^/]+)$/);
        if (smsSvcMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(smsSvcMatch[1]);
          const svc = db.smsServices.find((s) => s.id === id);
          if (!svc) return errJson('SMS service not found', 404);
          const body = await readJsonBody(request);
          Object.assign(svc, {
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : svc.name,
            category:
              typeof body.category === 'string' && body.category.trim()
                ? body.category.trim()
                : svc.category,
            basePrice:
              typeof body.basePrice === 'number' && Number.isFinite(body.basePrice)
                ? Math.max(50, body.basePrice)
                : svc.basePrice,
            successRate:
              typeof body.successRate === 'number' && Number.isFinite(body.successRate)
                ? Math.min(100, Math.max(0, body.successRate))
                : svc.successRate,
            stock:
              typeof body.stock === 'number' && Number.isFinite(body.stock)
                ? Math.max(0, Math.floor(body.stock))
                : svc.stock,
            active: typeof body.active === 'boolean' ? body.active : svc.active,
            sampleTemplate:
              typeof body.sampleTemplate === 'string' ? body.sampleTemplate : svc.sampleTemplate,
          });
          this.persistKeys('smsServices');
          return okJson({ service: svc });
        }

        if (smsSvcMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(smsSvcMatch[1]);
          db.smsServices = db.smsServices.filter((s) => s.id !== id);
          this.persistKeys('smsServices');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/sms-countries') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const country: SmsCountry = {
            id: makeId('cnt'),
            name: String(body.name || 'New Country').trim(),
            code: String(body.code || 'XX').trim().toUpperCase(),
            dialCode: String(body.dialCode || '+1').trim(),
            multiplier: Math.max(0.1, Number(body.multiplier || 1)),
            active: body.active !== false,
          };
          db.smsCountries.push(country);
          this.persistKeys('smsCountries');
          return okJson({ country }, 201);
        }

        const smsCntMatch = pathname.match(/^\/api\/admin\/sms-countries\/([^/]+)$/);
        if (smsCntMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(smsCntMatch[1]);
          const country = db.smsCountries.find((c) => c.id === id);
          if (!country) return errJson('Country not found', 404);
          const body = await readJsonBody(request);
          Object.assign(country, {
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : country.name,
            code:
              typeof body.code === 'string' && body.code.trim()
                ? body.code.trim().toUpperCase()
                : country.code,
            dialCode:
              typeof body.dialCode === 'string' && body.dialCode.trim()
                ? body.dialCode.trim()
                : country.dialCode,
            multiplier:
              typeof body.multiplier === 'number' && Number.isFinite(body.multiplier)
                ? Math.max(0.1, body.multiplier)
                : country.multiplier,
            active: typeof body.active === 'boolean' ? body.active : country.active,
          });
          this.persistKeys('smsCountries');
          return okJson({ country });
        }

        if (smsCntMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(smsCntMatch[1]);
          db.smsCountries = db.smsCountries.filter((c) => c.id !== id);
          this.persistKeys('smsCountries');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/boosting-services') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const item: BoostingService = {
            id: makeId('bst'),
            platform: String(body.platform || 'Instagram').trim(),
            category: String(body.category || 'Followers').trim(),
            name: String(body.name || 'New Boosting Package').trim(),
            ratePer1k: Math.max(50, Number(body.ratePer1k || 1000)),
            minQty: Math.max(10, Number(body.minQty || 50)),
            maxQty: Math.max(100, Number(body.maxQty || 100_000)),
            speedLabel: String(body.speedLabel || '10K / day').trim(),
            refillPolicy: String(body.refillPolicy || '30-Day Refill').trim(),
            active: body.active !== false,
          };
          db.boostingServices.push(item);
          this.persistKeys('boostingServices');
          return okJson({ service: item }, 201);
        }

        const boostSvcMatch = pathname.match(/^\/api\/admin\/boosting-services\/([^/]+)$/);
        if (boostSvcMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(boostSvcMatch[1]);
          const item = db.boostingServices.find((b) => b.id === id);
          if (!item) return errJson('Boosting service not found', 404);
          const body = await readJsonBody(request);
          Object.assign(item, {
            platform:
              typeof body.platform === 'string' && body.platform.trim()
                ? body.platform.trim()
                : item.platform,
            category:
              typeof body.category === 'string' && body.category.trim()
                ? body.category.trim()
                : item.category,
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : item.name,
            ratePer1k:
              typeof body.ratePer1k === 'number' && Number.isFinite(body.ratePer1k)
                ? Math.max(10, body.ratePer1k)
                : item.ratePer1k,
            minQty:
              typeof body.minQty === 'number' && Number.isFinite(body.minQty)
                ? Math.max(1, Math.floor(body.minQty))
                : item.minQty,
            maxQty:
              typeof body.maxQty === 'number' && Number.isFinite(body.maxQty)
                ? Math.max(1, Math.floor(body.maxQty))
                : item.maxQty,
            speedLabel: typeof body.speedLabel === 'string' ? body.speedLabel : item.speedLabel,
            refillPolicy:
              typeof body.refillPolicy === 'string' ? body.refillPolicy : item.refillPolicy,
            active: typeof body.active === 'boolean' ? body.active : item.active,
          });
          this.persistKeys('boostingServices');
          return okJson({ service: item });
        }

        if (boostSvcMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(boostSvcMatch[1]);
          db.boostingServices = db.boostingServices.filter((b) => b.id !== id);
          this.persistKeys('boostingServices');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/marketplace-categories') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const name = String(body.name || '').trim();
          if (!name) return errJson('Category name is required', 400);
          const cat = {
            id: makeId('cat'),
            name,
            description: String(body.description || '').trim(),
          };
          db.marketplaceCategories.push(cat);
          this.persistKeys('marketplaceCategories');
          return okJson({ category: cat }, 201);
        }

        const mktCatMatch = pathname.match(/^\/api\/admin\/marketplace-categories\/([^/]+)$/);
        if (method === 'PATCH' && mktCatMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(mktCatMatch[1]);
          const cat = db.marketplaceCategories.find((c) => c.id === id);
          if (!cat) return errJson('Category not found', 404);
          const body = await readJsonBody(request);
          const prevName = cat.name;
          const nextName =
            typeof body.name === 'string' && body.name.trim() ? body.name.trim() : cat.name;
          cat.name = nextName;
          if (typeof body.description === 'string') cat.description = body.description.trim();
          if (prevName !== nextName) {
            for (const l of db.marketplaceListings) {
              if (l.category === prevName) l.category = nextName;
            }
            this.persistKeys('marketplaceCategories', 'marketplaceListings');
          } else {
            this.persistKeys('marketplaceCategories');
          }
          return okJson({ category: cat });
        }

        if (method === 'DELETE' && mktCatMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(mktCatMatch[1]);
          db.marketplaceCategories = db.marketplaceCategories.filter((c) => c.id !== id);
          this.persistKeys('marketplaceCategories');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/catalog/reorder') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'cms');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const rawKind = String(body.kind || body.entity || '').trim();
          const orderedIds = Array.isArray(body.orderedIds) ? body.orderedIds.map(String) : [];
          if (orderedIds.length === 0) return errJson('orderedIds array is required', 400);
          if (rawKind === 'marketplace' || rawKind === 'marketplace_listings') {
            db.marketplaceListings = reorderByIds(db.marketplaceListings, orderedIds);
            this.persistKeys('marketplaceListings');
          } else if (rawKind === 'categories' || rawKind === 'marketplace_categories') {
            db.marketplaceCategories = reorderByIds(db.marketplaceCategories, orderedIds);
            this.persistKeys('marketplaceCategories');
          } else if (rawKind === 'smsServices' || rawKind === 'sms_services') {
            db.smsServices = reorderByIds(db.smsServices, orderedIds);
            this.persistKeys('smsServices');
          } else if (rawKind === 'smsCountries' || rawKind === 'sms_countries') {
            db.smsCountries = reorderByIds(db.smsCountries, orderedIds);
            this.persistKeys('smsCountries');
          } else if (rawKind === 'boosting' || rawKind === 'boosting_services') {
            db.boostingServices = reorderByIds(db.boostingServices, orderedIds);
            this.persistKeys('boostingServices');
          } else if (rawKind === 'sections' || rawKind === 'custom_sections') {
            db.customSections = reorderByIds(db.customSections, orderedIds);
            this.persistKeys('customSections');
          } else if (rawKind === 'sectionProducts' || rawKind === 'section_products') {
            const sectionId = String(body.sectionId || '').trim();
            const targetSec =
              (sectionId ? db.customSections.find((s) => s.id === sectionId) : undefined) ||
              db.customSections.find((s) => s.products.some((p) => p.id === orderedIds[0]));
            if (!targetSec) {
              return errJson('Custom section not found for product reorder', 404);
            }
            targetSec.products = reorderByIds(targetSec.products, orderedIds);
            this.persistKeys('customSections');
          } else {
            return errJson(`Unsupported reorder kind: ${rawKind || 'empty'}`, 400);
          }
          this.logAudit(currentUser.email, 'REORDER_CATALOG', rawKind, `Reordered ${orderedIds.length} items`);
          this.persistKeys('auditLogs');
          return okJson({ ok: true, kind: rawKind });
        }

        if (method === 'POST' && pathname === '/api/admin/catalog/bulk') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const target = String(body.target || '').trim();
          const action = String(body.action || '').trim();
          const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
          const percentRaw = Number(body.percent || 0);
          const percent = Number.isFinite(percentRaw) ? Math.max(-90, Math.min(500, percentRaw)) : 0;
          if (!ids.length) return errJson('Select at least one item', 400);
          const idSet = new Set(ids);
          let affected = 0;

          if (target === 'marketplace') {
            if (action === 'delete') {
              const before = db.marketplaceListings.length;
              db.marketplaceListings = db.marketplaceListings.filter((l) => !idSet.has(l.id));
              affected = before - db.marketplaceListings.length;
            } else {
              for (const l of db.marketplaceListings) {
                if (!idSet.has(l.id)) continue;
                if (action === 'activate') { l.active = true; affected += 1; }
                else if (action === 'pause') { l.active = false; affected += 1; }
                else if (action === 'price_percent') {
                  l.price = Math.max(50, Math.round(l.price * (1 + percent / 100)));
                  affected += 1;
                }
              }
            }
            this.persistKeys('marketplaceListings');
          } else if (target === 'smsServices') {
            if (action === 'delete') {
              const before = db.smsServices.length;
              db.smsServices = db.smsServices.filter((s) => !idSet.has(s.id));
              affected = before - db.smsServices.length;
            } else {
              for (const s of db.smsServices) {
                if (!idSet.has(s.id)) continue;
                if (action === 'activate') { s.active = true; affected += 1; }
                else if (action === 'pause') { s.active = false; affected += 1; }
                else if (action === 'price_percent') {
                  s.basePrice = Math.max(50, Math.round(s.basePrice * (1 + percent / 100)));
                  affected += 1;
                }
              }
            }
            this.persistKeys('smsServices');
          } else if (target === 'boosting') {
            if (action === 'delete') {
              const before = db.boostingServices.length;
              db.boostingServices = db.boostingServices.filter((b) => !idSet.has(b.id));
              affected = before - db.boostingServices.length;
            } else {
              for (const b of db.boostingServices) {
                if (!idSet.has(b.id)) continue;
                if (action === 'activate') { b.active = true; affected += 1; }
                else if (action === 'pause') { b.active = false; affected += 1; }
                else if (action === 'price_percent') {
                  b.ratePer1k = Math.max(10, Math.round(b.ratePer1k * (1 + percent / 100)));
                  affected += 1;
                }
              }
            }
            this.persistKeys('boostingServices');
          } else {
            return errJson('Unsupported bulk target', 400);
          }

          this.logAudit(
            currentUser.email,
            `BULK_${action.toUpperCase()}`,
            target,
            `Applied ${action} to ${affected} item(s)`,
          );
          this.persistKeys('auditLogs');
          return okJson({ ok: true, affected });
        }

        if (method === 'POST' && pathname === '/api/admin/catalog/duplicate') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog', 'cms');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const target = String(body.target || '').trim();
          const id = String(body.id || '').trim();
          if (!id) return errJson('Source id is required', 400);

          if (target === 'marketplace') {
            const idx = db.marketplaceListings.findIndex((l) => l.id === id);
            if (idx === -1) return errJson('Listing not found', 404);
            const src = db.marketplaceListings[idx];
            const copy: MarketplaceListing = {
              ...src,
              id: makeId('mkt'),
              title: `${src.title} (Copy)`,
              features: [...src.features],
              stockKeys: [...src.stockKeys],
              soldCount: 0,
            };
            db.marketplaceListings.splice(idx + 1, 0, copy);
            this.logAudit(currentUser.email, 'DUPLICATE_LISTING', copy.title, `Cloned from ${src.id}`);
            this.persistKeys('marketplaceListings', 'auditLogs');
            return okJson({ ok: true, item: copy }, 201);
          }
          if (target === 'smsServices') {
            const idx = db.smsServices.findIndex((s) => s.id === id);
            if (idx === -1) return errJson('SMS service not found', 404);
            const src = db.smsServices[idx];
            const copy: SmsService = { ...src, id: makeId('svc'), name: `${src.name} (Copy)` };
            db.smsServices.splice(idx + 1, 0, copy);
            this.logAudit(currentUser.email, 'DUPLICATE_SMS_SERVICE', copy.name, `Cloned from ${src.id}`);
            this.persistKeys('smsServices', 'auditLogs');
            return okJson({ ok: true, item: copy }, 201);
          }
          if (target === 'boosting') {
            const idx = db.boostingServices.findIndex((b) => b.id === id);
            if (idx === -1) return errJson('Boosting service not found', 404);
            const src = db.boostingServices[idx];
            const copy: BoostingService = { ...src, id: makeId('bst'), name: `${src.name} (Copy)` };
            db.boostingServices.splice(idx + 1, 0, copy);
            this.logAudit(currentUser.email, 'DUPLICATE_BOOST_SERVICE', copy.name, `Cloned from ${src.id}`);
            this.persistKeys('boostingServices', 'auditLogs');
            return okJson({ ok: true, item: copy }, 201);
          }
          if (target === 'sectionProduct') {
            const sectionId = String(body.sectionId || '').trim();
            const sec =
              (sectionId ? db.customSections.find((s) => s.id === sectionId) : undefined) ||
              db.customSections.find((s) => s.products.some((p) => p.id === id));
            if (!sec) return errJson('Custom section not found', 404);
            const idx = sec.products.findIndex((p) => p.id === id);
            if (idx === -1) return errJson('Section product not found', 404);
            const src = sec.products[idx];
            const copy = { ...src, id: makeId('secp'), title: `${src.title} (Copy)` };
            sec.products.splice(idx + 1, 0, copy);
            this.logAudit(currentUser.email, 'DUPLICATE_SECTION_PRODUCT', copy.title, `Cloned in ${sec.name}`);
            this.persistKeys('customSections', 'auditLogs');
            return okJson({ ok: true, item: copy }, 201);
          }
          return errJson('Unsupported duplicate target', 400);
        }

        if (method === 'POST' && pathname === '/api/admin/marketplace-listings') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const featuresRaw = body.features;
          const features = Array.isArray(featuresRaw)
            ? featuresRaw.map(String)
            : String(featuresRaw || '')
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);
          const stockKeysRaw = body.stockKeys;
          const stockKeys = Array.isArray(stockKeysRaw)
            ? stockKeysRaw.map(String)
            : String(stockKeysRaw || '')
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);

          const computedStock =
            stockKeys.length > 0 ? stockKeys.length : Math.max(0, Number(body.stock ?? 0));

          const rawCat = String(body.category ?? '').trim();
          const defaultCat = db.marketplaceCategories[0]?.name || 'General';
          let resolvedCategory = rawCat || defaultCat;
          const existingCat = db.marketplaceCategories.find(
            (c) => c.name.trim().toLowerCase() === resolvedCategory.toLowerCase(),
          );
          if (existingCat) {
            resolvedCategory = existingCat.name;
          } else if (resolvedCategory) {
            db.marketplaceCategories.push({
              id: makeId('cat'),
              name: resolvedCategory,
              description: `${resolvedCategory} digital products`,
            });
          }

          const listing: MarketplaceListing = {
            id: makeId('mkt'),
            title: String(body.title || 'New Digital Asset').trim(),
            category: resolvedCategory,
            popularTag: String(body.popularTag || resolvedCategory).trim(),
            shortSpec: String(body.shortSpec || 'Instant digital delivery').trim(),
            description: String(body.description || '').trim(),
            buyWarning: String(body.buyWarning ?? '').trim(),
            buyWarningLevel: body.buyWarningLevel === 'info' ? 'info' : 'serious',
            features: features.length
              ? features
              : ['Instant Vault Key Delivery', 'Verified Quality'],
            price: Math.max(100, Number(body.price || 2500)),
            stock: computedStock,
            deliveryType: String(body.deliveryType || 'Login, Password & 2FA').trim(),
            imageUrl:
              String(body.imageUrl || '').trim() ||
              '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
            logoUrl: String(body.logoUrl || '').trim(),
            bounceLogo: Boolean(body.bounceLogo),
            credentialTemplate: String(
              body.credentialTemplate || 'LICENSE-{{KEY4}}-{{KEY4}}-{{RAND4}}',
            ),
            stockKeys,
            soldCount: 0,
            active: body.active !== false,
          };
          db.marketplaceListings.unshift(listing);
          this.logAudit(
            currentUser.email,
            'CREATE_LISTING',
            listing.title,
            `Category: ${listing.category}, Price: ${listing.price}, Accounts: ${stockKeys.length}`,
          );
          this.persistKeys('marketplaceListings', 'marketplaceCategories', 'auditLogs');
          return okJson({ listing }, 201);
        }

        const mktListMatch = pathname.match(/^\/api\/admin\/marketplace-listings\/([^/]+)$/);
        if (mktListMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(mktListMatch[1]);
          const item = db.marketplaceListings.find((l) => l.id === id);
          if (!item) return errJson('Listing not found', 404);
          const body = await readJsonBody(request);
          if (body.features !== undefined) {
            item.features = Array.isArray(body.features)
              ? body.features.map(String)
              : String(body.features)
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean);
          }
          if (body.stockKeys !== undefined) {
            item.stockKeys = Array.isArray(body.stockKeys)
              ? body.stockKeys.map(String)
              : String(body.stockKeys)
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean);
          }
          const nextStock =
            body.stockKeys !== undefined && item.stockKeys.length > 0
              ? item.stockKeys.length
              : typeof body.stock === 'number' && Number.isFinite(body.stock)
                ? Math.max(0, Math.floor(body.stock))
                : item.stock;
          let nextCategory = item.category;
          if (typeof body.category === 'string' && body.category.trim()) {
            const trimmed = body.category.trim();
            const matched = db.marketplaceCategories.find(
              (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase(),
            );
            if (matched) {
              nextCategory = matched.name;
            } else {
              nextCategory = trimmed;
              db.marketplaceCategories.push({
                id: makeId('cat'),
                name: trimmed,
                description: `${trimmed} digital products`,
              });
            }
          }
          Object.assign(item, {
            title: typeof body.title === 'string' ? body.title : item.title,
            category: nextCategory,
            popularTag: typeof body.popularTag === 'string' ? body.popularTag : item.popularTag,
            shortSpec: typeof body.shortSpec === 'string' ? body.shortSpec : item.shortSpec,
            description: typeof body.description === 'string' ? body.description : item.description,
            buyWarning:
              typeof body.buyWarning === 'string' ? body.buyWarning.trim() : item.buyWarning,
            buyWarningLevel:
              body.buyWarningLevel === 'info' || body.buyWarningLevel === 'serious'
                ? body.buyWarningLevel
                : item.buyWarningLevel,
            deliveryType:
              typeof body.deliveryType === 'string' ? body.deliveryType : item.deliveryType,
            price:
              typeof body.price === 'number' && Number.isFinite(body.price)
                ? Math.max(0, body.price)
                : item.price,
            stock: nextStock,
            imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : item.imageUrl,
            logoUrl: typeof body.logoUrl === 'string' ? body.logoUrl : item.logoUrl,
            bounceLogo: typeof body.bounceLogo === 'boolean' ? body.bounceLogo : item.bounceLogo,
            credentialTemplate:
              typeof body.credentialTemplate === 'string'
                ? body.credentialTemplate
                : item.credentialTemplate,
            active: typeof body.active === 'boolean' ? body.active : item.active,
          });
          this.logAudit(
            currentUser.email,
            'UPDATE_LISTING',
            item.title,
            `Category: ${item.category}, Price: ${item.price}, Stock: ${item.stock}`,
          );
          this.persistKeys('marketplaceListings', 'marketplaceCategories', 'auditLogs');
          return okJson({ listing: item });
        }

        if (mktListMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(mktListMatch[1]);
          const target = db.marketplaceListings.find((l) => l.id === id);
          db.marketplaceListings = db.marketplaceListings.filter((l) => l.id !== id);
          if (target) {
            this.logAudit(
              currentUser.email,
              'DELETE_LISTING',
              target.title,
              'Removed from marketplace',
            );
          }
          this.persistKeys('marketplaceListings', 'auditLogs');
          return okJson({ ok: true });
        }

        // --- AI SECTION STUDIO & CUSTOM SECTIONS ---
        if (method === 'POST' && pathname === '/api/admin/ai-sections/chat') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'ai_sections', 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const message = String(body.message || '').trim();
          if (!message) {
            return errJson('Please type what you want the AI to design or change.', 400);
          }
          const rawHistory = Array.isArray(body.history) ? body.history : [];
          const history = rawHistory
            .slice(-16)
            .filter((m: unknown) => m && typeof m === 'object')
            .map((m: { role?: unknown; content?: unknown }) => ({
              role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
              content: String(m.content || '').slice(0, 1200),
            }));
          const currentDraft =
            body.currentDraft && typeof body.currentDraft === 'object'
              ? (body.currentDraft as Record<string, unknown>)
              : null;
          try {
            const result = await chatWithAiSectionDesignerWeb({
              message,
              history,
              currentDraft,
              currencySymbol: db.settings.currencySymbol,
              geminiApiKey: this.env.GEMINI_API_KEY || this.env.GOOGLE_API_KEY,
            });
            return okJson(result);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'AI Section Designer failed.';
            const status = msg.includes('GEMINI_API_KEY') ? 503 : 502;
            return errJson(msg, status);
          }
        }

        if (method === 'POST' && pathname === '/api/admin/sections/ai-setup') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'ai_sections', 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const name = String(body.name || '').trim();
          if (!name) return errJson('Section name is required for AI setup', 400);
          const setup = await generateCustomSectionSetupWithAiWeb({
            name,
            description: String(body.description || ''),
            goal: String(body.goal || ''),
            geminiApiKey: this.env.GEMINI_API_KEY || this.env.GOOGLE_API_KEY,
          });
          return okJson({ setup });
        }

        if (method === 'POST' && pathname === '/api/admin/sections') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'ai_sections', 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const secId = makeId('sec');
          const starterRaw = Array.isArray(body.products) ? body.products : [];
          const rawChat = Array.isArray(body.chatHistory) ? body.chatHistory : [];
          const section: CustomSection = {
            id: secId,
            name: String(body.name || 'Special Deals').trim().slice(0, 48),
            icon: sanitizeSectionIcon(body.icon, 'layers'),
            description: String(body.description || '').trim().slice(0, 220),
            badgeTag:
              typeof body.badgeTag === 'string' && body.badgeTag.trim()
                ? body.badgeTag.trim().toUpperCase().slice(0, 12)
                : undefined,
            accentColor:
              typeof body.accentColor === 'string' && body.accentColor.trim()
                ? sanitizeHexColor(body.accentColor, '#0077FF')
                : undefined,
            heroBadge:
              typeof body.heroBadge === 'string' && body.heroBadge.trim()
                ? body.heroBadge.trim().slice(0, 36)
                : undefined,
            heroSubtitle:
              typeof body.heroSubtitle === 'string' && body.heroSubtitle.trim()
                ? body.heroSubtitle.trim().slice(0, 200)
                : undefined,
            layoutStyle: body.layoutStyle ? sanitizeLayoutStyle(body.layoutStyle) : undefined,
            gradientFrom:
              typeof body.gradientFrom === 'string' && body.gradientFrom.trim()
                ? sanitizeHexColor(body.gradientFrom, '#0077FF')
                : undefined,
            gradientTo:
              typeof body.gradientTo === 'string' && body.gradientTo.trim()
                ? sanitizeHexColor(body.gradientTo, '#0EA5E9')
                : undefined,
            ctaLabel:
              typeof body.ctaLabel === 'string' && body.ctaLabel.trim()
                ? body.ctaLabel.trim().slice(0, 24)
                : undefined,
            sectionNotice:
              typeof body.sectionNotice === 'string' && body.sectionNotice.trim()
                ? body.sectionNotice.trim().slice(0, 280)
                : undefined,
            highlights: Array.isArray(body.highlights)
              ? sanitizeHighlights(body.highlights)
              : undefined,
            infoBlocks: Array.isArray(body.infoBlocks)
              ? sanitizeInfoBlocks(body.infoBlocks)
              : undefined,
            categories: Array.isArray(body.categories)
              ? sanitizeCategories(body.categories)
              : undefined,
            blockOrder: Array.isArray(body.blockOrder)
              ? sanitizeBlockOrder(body.blockOrder)
              : undefined,
            hiddenBlocks: Array.isArray(body.hiddenBlocks)
              ? sanitizeHiddenBlocks(body.hiddenBlocks)
              : undefined,
            appearance:
              body.appearance && typeof body.appearance === 'object'
                ? sanitizeAppearance(body.appearance)
                : undefined,
            chatHistory:
              rawChat.length > 0
                ? rawChat.slice(-30).map((m: { role?: unknown; content?: unknown; createdAt?: unknown }) => ({
                    role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
                    content: String(m.content || '').slice(0, 1500),
                    createdAt:
                      typeof m.createdAt === 'string' && m.createdAt
                        ? m.createdAt
                        : new Date().toISOString(),
                  }))
                : undefined,
            defaultBuyWarning:
              typeof body.defaultBuyWarning === 'string'
                ? body.defaultBuyWarning.trim()
                : undefined,
            defaultBuyWarningLevel:
              body.defaultBuyWarningLevel === 'info'
                ? 'info'
                : body.defaultBuyWarningLevel === 'serious'
                  ? 'serious'
                  : undefined,
            aiNotes: typeof body.aiNotes === 'string' ? body.aiNotes.trim() : undefined,
            active: body.active !== false,
            products: starterRaw.map((p: Partial<CustomSectionProduct>) => ({
              id: makeId('sprod'),
              sectionId: secId,
              title: String(p.title || 'Section Product').trim().slice(0, 90),
              shortSpec: String(p.shortSpec || 'Instant access').trim().slice(0, 110),
              description: String(p.description || '').trim().slice(0, 600),
              buyWarning: String(p.buyWarning ?? '').trim().slice(0, 320),
              buyWarningLevel: p.buyWarningLevel === 'info' ? 'info' : 'serious',
              price: Math.max(50, Number(p.price || 1500)),
              stock: Math.max(0, Number(p.stock ?? 20)),
              imageUrl:
                String(p.imageUrl || '').trim() ||
                '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
              logoUrl: String(p.logoUrl || '').trim(),
              bounceLogo: Boolean(p.bounceLogo),
              credentialTemplate: String(p.credentialTemplate || 'ACCESS-{{KEY4}}-{{RAND4}}').slice(0, 160),
              active: p.active !== false,
            })),
          };
          db.customSections.push(section);
          this.persistKeys('customSections');
          return okJson({ section }, 201);
        }

        const adminSecMatch = pathname.match(/^\/api\/admin\/sections\/([^/]+)$/);
        if (adminSecMatch && method === 'PATCH') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'ai_sections', 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(adminSecMatch[1]);
          const section = db.customSections.find((s) => s.id === id);
          if (!section) return errJson('Section not found', 404);
          const body = await readJsonBody(request);
          if (typeof body.name === 'string' && body.name.trim()) {
            section.name = body.name.trim().slice(0, 48);
          }
          if (typeof body.icon === 'string' && body.icon.trim()) {
            section.icon = sanitizeSectionIcon(body.icon, section.icon);
          }
          if (typeof body.description === 'string') {
            section.description = body.description.trim().slice(0, 220);
          }
          if (typeof body.badgeTag === 'string') {
            section.badgeTag = body.badgeTag.trim().toUpperCase().slice(0, 12);
          }
          if (typeof body.accentColor === 'string' && body.accentColor.trim()) {
            section.accentColor = sanitizeHexColor(body.accentColor, section.accentColor || '#0077FF');
          }
          if (typeof body.heroBadge === 'string') {
            section.heroBadge = body.heroBadge.trim().slice(0, 36);
          }
          if (typeof body.heroSubtitle === 'string') {
            section.heroSubtitle = body.heroSubtitle.trim().slice(0, 200);
          }
          if (body.layoutStyle) {
            section.layoutStyle = sanitizeLayoutStyle(body.layoutStyle, section.layoutStyle || 'grid');
          }
          if (typeof body.gradientFrom === 'string' && body.gradientFrom.trim()) {
            section.gradientFrom = sanitizeHexColor(body.gradientFrom, section.gradientFrom || '#0077FF');
          }
          if (typeof body.gradientTo === 'string' && body.gradientTo.trim()) {
            section.gradientTo = sanitizeHexColor(body.gradientTo, section.gradientTo || '#0EA5E9');
          }
          if (typeof body.ctaLabel === 'string') {
            section.ctaLabel = body.ctaLabel.trim().slice(0, 24);
          }
          if (typeof body.sectionNotice === 'string') {
            section.sectionNotice = body.sectionNotice.trim().slice(0, 280);
          }
          if (Array.isArray(body.highlights)) {
            section.highlights = sanitizeHighlights(body.highlights);
          }
          if (Array.isArray(body.infoBlocks)) {
            section.infoBlocks = sanitizeInfoBlocks(body.infoBlocks);
          }
          if (Array.isArray(body.categories)) {
            section.categories = sanitizeCategories(body.categories);
          }
          if (Array.isArray(body.blockOrder)) {
            section.blockOrder = sanitizeBlockOrder(body.blockOrder);
          }
          if (Array.isArray(body.hiddenBlocks)) {
            section.hiddenBlocks = sanitizeHiddenBlocks(body.hiddenBlocks);
          }
          if (body.appearance && typeof body.appearance === 'object') {
            section.appearance = sanitizeAppearance(body.appearance, section.appearance);
          }
          if (Array.isArray(body.chatHistory)) {
            section.chatHistory = body.chatHistory
              .slice(-30)
              .map((m: { role?: unknown; content?: unknown; createdAt?: unknown }) => ({
                role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
                content: String(m.content || '').slice(0, 1500),
                createdAt:
                  typeof m.createdAt === 'string' && m.createdAt
                    ? m.createdAt
                    : new Date().toISOString(),
              }));
          }
          if (Array.isArray(body.products)) {
            const existingById = new Map(section.products.map((p) => [p.id, p]));
            section.products = body.products
              .slice(0, 24)
              .map((p: Partial<CustomSectionProduct>) => {
                const existing = p.id ? existingById.get(p.id) : undefined;
                return {
                  id: existing?.id || makeId('sprod'),
                  sectionId: section.id,
                  title: String(p.title || existing?.title || 'Section Product').trim().slice(0, 90),
                  shortSpec: String(p.shortSpec ?? existing?.shortSpec ?? 'Instant access')
                    .trim()
                    .slice(0, 110),
                  description: String(p.description ?? existing?.description ?? '').trim().slice(0, 600),
                  buyWarning: String(p.buyWarning ?? existing?.buyWarning ?? '').trim().slice(0, 320),
                  buyWarningLevel:
                    p.buyWarningLevel === 'info' || p.buyWarningLevel === 'serious'
                      ? p.buyWarningLevel
                      : existing?.buyWarningLevel || 'serious',
                  price: Math.max(50, Number(p.price ?? existing?.price ?? 1500)),
                  stock: Math.max(0, Number(p.stock ?? existing?.stock ?? 20)),
                  imageUrl:
                    String(p.imageUrl ?? existing?.imageUrl ?? '').trim() ||
                    '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
                  logoUrl: String(p.logoUrl ?? existing?.logoUrl ?? '').trim(),
                  bounceLogo: Boolean(p.bounceLogo ?? existing?.bounceLogo ?? false),
                  credentialTemplate: String(
                    p.credentialTemplate ?? existing?.credentialTemplate ?? 'ACCESS-{{KEY4}}-{{RAND4}}',
                  ).slice(0, 160),
                  active: p.active !== undefined ? Boolean(p.active) : existing?.active !== false,
                };
              });
          }
          if (typeof body.defaultBuyWarning === 'string') {
            section.defaultBuyWarning = body.defaultBuyWarning.trim();
          }
          if (body.defaultBuyWarningLevel === 'info' || body.defaultBuyWarningLevel === 'serious') {
            section.defaultBuyWarningLevel = body.defaultBuyWarningLevel;
          }
          if (typeof body.aiNotes === 'string') section.aiNotes = body.aiNotes.trim();
          if (typeof body.active === 'boolean') section.active = body.active;
          this.persistKeys('customSections');
          return okJson({ section });
        }

        if (adminSecMatch && method === 'DELETE') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'ai_sections', 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(adminSecMatch[1]);
          db.customSections = db.customSections.filter((s) => s.id !== id);
          this.persistKeys('customSections');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/section-products') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const sectionId = String(body.sectionId || '');
          const section = db.customSections.find((s) => s.id === sectionId);
          if (!section) return errJson('Target section not found', 404);
          const product: CustomSectionProduct = {
            id: makeId('sprod'),
            sectionId,
            title: String(body.title || 'Section Product').trim(),
            shortSpec: String(body.shortSpec || 'Instant access').trim(),
            description: String(body.description || '').trim(),
            buyWarning: String(body.buyWarning ?? '').trim(),
            buyWarningLevel:
              body.buyWarningLevel === 'info' || body.buyWarningLevel === 'serious'
                ? body.buyWarningLevel
                : section.defaultBuyWarningLevel || 'serious',
            price: Math.max(50, Number(body.price || 1500)),
            stock: Math.max(0, Number(body.stock || 25)),
            imageUrl:
              String(body.imageUrl || '').trim() ||
              '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
            logoUrl: String(body.logoUrl || '').trim(),
            bounceLogo: Boolean(body.bounceLogo),
            credentialTemplate: String(
              body.credentialTemplate || 'KEY-{{KEY4}}-{{KEY4}}-{{RAND4}}',
            ),
            active: body.active !== false,
          };
          section.products.push(product);
          this.persistKeys('customSections');
          return okJson({ product }, 201);
        }

        const secProdMatch = pathname.match(/^\/api\/admin\/section-products\/([^/]+)$/);
        if (method === 'PATCH' && secProdMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(secProdMatch[1]);
          let targetProduct: CustomSectionProduct | undefined;
          for (const s of db.customSections) {
            const found = s.products.find((p) => p.id === id);
            if (found) {
              targetProduct = found;
              break;
            }
          }
          if (!targetProduct) return errJson('Section product not found', 404);
          const body = await readJsonBody(request);
          Object.assign(targetProduct, {
            title:
              typeof body.title === 'string' && body.title.trim()
                ? body.title.trim()
                : targetProduct.title,
            shortSpec:
              typeof body.shortSpec === 'string'
                ? body.shortSpec.trim()
                : targetProduct.shortSpec,
            description:
              typeof body.description === 'string'
                ? body.description.trim()
                : targetProduct.description,
            buyWarning:
              typeof body.buyWarning === 'string'
                ? body.buyWarning.trim()
                : targetProduct.buyWarning,
            buyWarningLevel:
              body.buyWarningLevel === 'info' || body.buyWarningLevel === 'serious'
                ? body.buyWarningLevel
                : targetProduct.buyWarningLevel,
            price:
              typeof body.price === 'number' && Number.isFinite(body.price)
                ? Math.max(0, body.price)
                : targetProduct.price,
            stock:
              typeof body.stock === 'number' && Number.isFinite(body.stock)
                ? Math.max(0, Math.floor(body.stock))
                : targetProduct.stock,
            imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : targetProduct.imageUrl,
            logoUrl: typeof body.logoUrl === 'string' ? body.logoUrl : targetProduct.logoUrl,
            bounceLogo:
              typeof body.bounceLogo === 'boolean' ? body.bounceLogo : targetProduct.bounceLogo,
            credentialTemplate:
              typeof body.credentialTemplate === 'string'
                ? body.credentialTemplate
                : targetProduct.credentialTemplate,
            active: typeof body.active === 'boolean' ? body.active : targetProduct.active,
          });
          this.persistKeys('customSections');
          return okJson({ product: targetProduct });
        }

        if (method === 'DELETE' && secProdMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'cms', 'catalog');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(secProdMatch[1]);
          db.customSections.forEach((s) => {
            s.products = s.products.filter((p) => p.id !== id);
          });
          this.persistKeys('customSections');
          return okJson({ ok: true });
        }

        // --- PROMO CODES ---
        if (method === 'POST' && pathname === '/api/admin/promo-codes') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'promos');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const code = String(body.code || '').trim().toUpperCase();
          if (!code) return errJson('Promo code text is required', 400);
          const promo: PromoCode = {
            id: makeId('prm'),
            code,
            discountType: body.discountType === 'fixed' ? 'fixed' : 'percent',
            value: Math.max(1, Number(body.value || 10)),
            uses: 0,
            maxUses: Math.max(1, Number(body.maxUses || 100)),
            active: true,
            createdAt: new Date().toISOString(),
          };
          db.promoCodes.unshift(promo);
          this.persistKeys('promoCodes');
          return okJson({ promo }, 201);
        }

        const promoToggleMatch = pathname.match(/^\/api\/admin\/promo-codes\/([^/]+)\/toggle$/);
        if (method === 'PATCH' && promoToggleMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'promos');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(promoToggleMatch[1]);
          const promo = db.promoCodes.find((p) => p.id === id);
          if (!promo) return errJson('Promo code not found', 404);
          promo.active = !promo.active;
          this.logAudit(currentUser.email, 'TOGGLE_PROMO', promo.code, `Active: ${promo.active}`);
          this.persistKeys('promoCodes', 'auditLogs');
          return okJson({ promo });
        }

        const promoDelMatch = pathname.match(/^\/api\/admin\/promo-codes\/([^/]+)$/);
        if (method === 'DELETE' && promoDelMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'promos');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(promoDelMatch[1]);
          db.promoCodes = db.promoCodes.filter((p) => p.id !== id);
          this.persistKeys('promoCodes');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/audit-logs/clear') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'audit');
          if (scopeErr) return scopeErr;
          const count = db.auditLogs.length;
          db.auditLogs = [];
          this.logAudit(
            currentUser.email,
            'CLEAR_AUDIT_LOGS',
            'Audit Trail',
            `Cleared ${count} older logs`,
          );
          this.persistKeys('auditLogs');
          return okJson({ ok: true });
        }

        // --- NOTIFICATIONS, EMAIL, TUTORIALS, TICKETS ---
        if (method === 'POST' && pathname === '/api/admin/notifications') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'notifications');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const item = {
            id: makeId('ntf'),
            title: String(body.title || 'Platform Notice').trim(),
            message: String(body.message || '').trim(),
            type: (['info', 'success', 'warning'].includes(String(body.type || ''))
              ? String(body.type)
              : 'info') as 'info' | 'success' | 'warning',
            targetUserId: String(body.targetUserId || 'all').trim(),
            readBy: [] as string[],
            createdAt: new Date().toISOString(),
          };
          if (!item.message) return errJson('Notification message is required', 400);
          db.notifications.unshift(item);
          this.persistKeys('notifications');
          return okJson({ notification: item }, 201);
        }

        const ntfDelMatch = pathname.match(/^\/api\/admin\/notifications\/([^/]+)$/);
        if (method === 'DELETE' && ntfDelMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'notifications');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(ntfDelMatch[1]);
          db.notifications = db.notifications.filter((n) => n.id !== id);
          this.persistKeys('notifications');
          return okJson({ ok: true });
        }

        if (method === 'POST' && pathname === '/api/admin/email') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'notifications');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const to = String(body.to || '').trim().toLowerCase();
          const subject = String(body.subject || '').trim();
          const emailBody = String(body.body || '').trim();
          if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !emailBody) {
            return errJson('Valid recipient email, subject, and body are required', 400);
          }
          const now = new Date().toISOString();
          const log = {
            id: makeId('mail'),
            to,
            subject,
            body: emailBody,
            sentBy: currentUser.email,
            createdAt: now,
          };
          db.emailLogs.unshift(log);

          const targetUser = db.users.find((u) => u.email.toLowerCase() === to);
          if (targetUser) {
            db.notifications.unshift({
              id: makeId('ntf'),
              title: `Direct Message: ${subject}`,
              message: emailBody,
              type: 'info',
              targetUserId: targetUser.id,
              readBy: [],
              createdAt: now,
            });
          }

          this.persistKeys('emailLogs', 'notifications');
          const safeSubject = subject.replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const safeBody = emailBody.replace(/</g, '&lt;').replace(/>/g, '&gt;');
          this.ctx.waitUntil(
            sendTransactionalEmailWeb({
              to,
              subject,
              text: emailBody,
              html: `<div style="font-family:sans-serif;padding:24px;color:#0F172A;"><h2 style="margin:0 0 12px;">${safeSubject}</h2><p style="white-space:pre-line;line-height:1.6;">${safeBody}</p></div>`,
              settings: db.settings,
              envResendApiKey: this.env.RESEND_API_KEY,
              envResendFrom: this.env.RESEND_FROM || this.env.SMTP_FROM,
            }),
          );
          return okJson({ log }, 201);
        }

        if (method === 'POST' && pathname === '/api/admin/tutorials') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'tutorials');
          if (scopeErr) return scopeErr;
          const body = await readJsonBody(request);
          const tutorial = {
            id: makeId('tut'),
            title: String(body.title || 'New Guide').trim(),
            category: String(body.category || 'General').trim(),
            duration: String(body.duration || '2 min read').trim(),
            summary: String(body.summary || '').trim(),
            content: String(body.content || '').trim(),
            videoUrl: String(body.videoUrl || '').trim(),
            createdAt: new Date().toISOString(),
          };
          db.tutorials.unshift(tutorial);
          this.persistKeys('tutorials');
          return okJson({ tutorial }, 201);
        }

        if (method === 'POST' && pathname === '/api/admin/tutorials/sync-latest') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'tutorials', 'settings');
          if (scopeErr) return scopeErr;
          const latest = getLatestStockTutorials(new Date().toISOString());
          const updatedIds: string[] = [];
          for (const guide of latest) {
            const idx = db.tutorials.findIndex((t) => t.id === guide.id);
            if (idx >= 0) {
              db.tutorials[idx] = { ...db.tutorials[idx], ...guide, id: db.tutorials[idx].id };
            } else {
              db.tutorials.unshift(guide);
            }
            updatedIds.push(guide.id);
          }
          this.persistKeys('tutorials');
          return okJson({ ok: true, tutorials: db.tutorials, updatedIds });
        }

        const tutDelMatch = pathname.match(/^\/api\/admin\/tutorials\/([^/]+)$/);
        if (method === 'PATCH' && tutDelMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'tutorials');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(tutDelMatch[1]);
          const tutorial = db.tutorials.find((t) => t.id === id);
          if (!tutorial) return errJson('Tutorial not found', 404);
          const body = await readJsonBody(request);
          if (typeof body.title === 'string' && body.title.trim()) {
            tutorial.title = body.title.trim();
          }
          if (typeof body.category === 'string' && body.category.trim()) {
            tutorial.category = body.category.trim();
          }
          if (typeof body.duration === 'string') {
            tutorial.duration = body.duration.trim();
          }
          if (typeof body.summary === 'string') {
            tutorial.summary = body.summary.trim();
          }
          if (typeof body.content === 'string') {
            tutorial.content = body.content.trim();
          }
          if (typeof body.videoUrl === 'string') {
            tutorial.videoUrl = body.videoUrl.trim();
          }
          this.persistKeys('tutorials');
          return okJson({ tutorial });
        }
        if (method === 'DELETE' && tutDelMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'tutorials');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(tutDelMatch[1]);
          db.tutorials = db.tutorials.filter((t) => t.id !== id);
          this.persistKeys('tutorials');
          return okJson({ ok: true });
        }

        const ticketStatusMatch = pathname.match(/^\/api\/admin\/tickets\/([^/]+)\/status$/);
        if (method === 'PATCH' && ticketStatusMatch) {
          const scopeErr = this.requireAdminScope(currentUser, request, 'support', 'live');
          if (scopeErr) return scopeErr;
          const id = decodeURIComponent(ticketStatusMatch[1]);
          const ticket = db.tickets.find((t) => t.id === id);
          if (!ticket) return errJson('Ticket not found', 404);
          const body = await readJsonBody(request);
          if (['open', 'in_progress', 'resolved', 'closed'].includes(String(body.status || ''))) {
            ticket.status = body.status as 'open' | 'in_progress' | 'resolved' | 'closed';
            ticket.updatedAt = new Date().toISOString();
            this.persistKeys('tickets');
          }
          return okJson({ ticket });
        }

        if (method === 'POST' && pathname === '/api/admin/activity/refresh') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'audit', 'overview');
          if (scopeErr) return scopeErr;
          db.adminAlerts = [];
          db.auditLogs = [];
          db.emailLogs = [];
          this.persistKeys('adminAlerts', 'auditLogs', 'emailLogs');
          return okJson({ ok: true });
        }

        // --- SETTINGS ---
        if (method === 'PATCH' && pathname === '/api/admin/settings') {
          const scopeErr = this.requireAdminScope(currentUser, request, 'settings', 'cms', 'copy', 'pinned_info', 'popups_texts', 'revenue', 'catalog', 'sms_numbers', 'support', 'power_suite');
          if (scopeErr) return scopeErr;
          const s: PlatformSettings = db.settings;
          const body = await readJsonBody(request);
          if (!this.isMainAdminUser(currentUser) && currentUser.allowedAdminTab && currentUser.allowedAdminTab !== 'settings') {
            const copyAllowedKeys = [
              'dashboardNoticeEnabled',
              'dashboardNoticeText',
              'dashboardNoticeTone',
              'dashboardWalletBadge',
              'dashboardWalletTitle',
              'dashboardWalletSubtitle',
              'dashboardBalanceLabel',
              'dashboardFundButtonLabel',
              'dashboardHistoryButtonLabel',
              'walletPageTitle',
              'walletPageSubtitle',
              'walletNoticeText',
              'walletCardHeader',
              'walletFormTitle',
              'walletUploadHint',
              'walletSubmitButtonLabel',
              'walletActivityTitle',
              'walletEmptyActivityText',
              'walletAutoFundingTitle',
              'walletAutoFundingSubtitle',
              'walletManualCardTitle',
              'marketplaceTitle',
              'marketplaceSubtitle',
              'marketplacePausedText',
              'marketplaceSearchPlaceholder',
              'defaultBuyWarning',
              'defaultBuyWarningLevel',
              'smsTitle',
              'smsSubtitle',
              'smsSessionNote',
              'smsInboxTitle',
              'smsRentButtonLabel',
              'smsCountryStepLabel',
              'smsServiceStepLabel',
              'smsEmptyOrdersText',
              'smsPausedText',
              'boostingTitle',
              'boostingSubtitle',
              'boostingHistoryTitle',
              'boostingEmptyText',
              'boostingPausedText',
              'boostingDevTitle',
              'boostingDevMessage',
              'ordersTitle',
              'ordersSubtitle',
              'transactionsTitle',
              'transactionsSubtitle',
              'referralTitle',
              'referralSubtitle',
              'referralCardBadge',
              'referralCardHeadline',
              'referralCardDesc',
              'tutorialsTitle',
              'tutorialsSubtitle',
              'supportTitle',
              'supportSubtitle',
              'notificationsTitle',
              'notificationsSubtitle',
              'settingsTitle',
              'settingsSubtitle',
              'legalEffectiveDate',
              'termsCustomText',
              'privacyCustomText',
            ];
            const tabWhitelists: Record<string, Set<string>> = {
              revenue: new Set([
                'profitCostPercentMarketplace',
                'profitCostPercentSms',
                'profitCostPercentBoosting',
              ]),
              catalog: new Set([
                'smsPrimeLabel',
                'smsAlternateLabel',
                'smsAlternateMode',
                'smsAlternateDiscountPct',
                'defaultBuyWarning',
                'defaultBuyWarningLevel',
              ]),
              copy: new Set([...copyAllowedKeys, 'sectionPinnedInfos']),
              pinned_info: new Set([
                'sectionPinnedInfos',
                'versionLabel',
                'v2ChangelogEnabled',
                'v2ChangelogTitle',
                'v2ChangelogItems',
              ]),
              popups_texts: new Set(['customPopups', 'sectionExtraTexts']),
              sms_numbers: new Set([
                'smsPrimeLabel',
                'smsAlternateLabel',
                'smsAlternateMode',
                'smsAlternateDiscountPct',
              ]),
              support: new Set([
                'supportEmail',
                'supportWhatsapp',
                'supportTelegram',
                'supportPrimaryChannel',
                'supportGroupPlatform',
                'supportGroupName',
                'supportGroupUrl',
                'supportDeskNote',
                'supportAllowTickets',
                'supportDeskLayout',
                'supportCardStyle',
                'supportHeroBannerEnabled',
                'supportHeroBadge',
                'supportHeroTitle',
                'supportResponseTimeLabel',
                'supportHoursLabel',
                'supportWhatsappLabel',
                'supportWhatsappButtonText',
                'supportTelegramLabel',
                'supportTelegramButtonText',
                'supportGroupButtonText',
                'showFloatingWhatsapp',
              ]),
              cms: new Set([
                ...copyAllowedKeys,
                'siteName',
                'siteTagline',
                'siteLogoUrl',
                'clearSiteLogo',
                'brandColor',
                'accentColor',
                'surfaceBgLight',
                'surfaceBgDark',
                'colorPreset',
                'siteNameColorMode',
                'siteNameColor1',
                'siteNameColor2',
                'siteNameSplitRule',
                'siteNameThemeTarget',
                'siteNameAutoTheme',
                'seasonalTheme',
                'seasonalBannerEnabled',
                'seasonalHeadline',
                'seasonalEffectsEnabled',
                'seasonalCustomEmoji',
                'seasonalCustomColor',
                'landingVideoUrl',
                'heroKicker',
                'heroHeadline',
                'heroSecondaryHeadline',
                'heroSubheadline',
                'heroPrimaryCta',
                'heroSecondaryCta',
                'snapshotKicker',
                'snapshotTitle',
                'snapshotBadge',
                'snapshotFooterText',
                'servicesKicker',
                'servicesTitle',
                'landingStats',
                'landingShowcaseCards',
                'dashboardBanners',
                'workflowKicker',
                'workflowTitle',
                'workflowSubtitle',
                'workflowSteps',
                'ctaKicker',
                'ctaTitle',
                'ctaSubtitle',
                'maintenanceHeadline',
                'maintenanceMessage',
                'footerTagline',
                'creatorName',
                'creatorUrl',
                'announcementBanner',
                'pinnedTickerEnabled',
                'pinnedTickerText',
                'pinnedTickerTheme',
                'showLandingShowcase',
                'showLandingRates',
                'communityChannelEnabled',
                'communityChannelPlatform',
                'communityChannelTitle',
                'communityChannelSubtitle',
                'communityChannelUrl',
                'communityChannelCta',
                'sectionPinnedInfos',
                'versionLabel',
                'v2ChangelogEnabled',
                'v2ChangelogTitle',
                'v2ChangelogItems',
              ]),
              power_suite: new Set([
                'minimumDeposit',
                'maxDepositAmount',
                'depositBonusPercent',
                'smsOrderExpiryMinutes',
                'referralBonusAmount',
                'welcomePromoAmount',
                'welcomePromoEnabled',
                'blockedEmailDomains',
                'blockedNameKeywords',
                'supportCannedReplies',
                'showPopularBadges',
                'leaderboardVisible',
                'maintenanceMode',
                'allowNewSignups',
                'requireEmailVerification',
                'enableSmsService',
                'enableBoostingService',
                'enableMarketplace',
                'allowPromoCodes',
                'autoApproveDeposits',
                'bankTransferEnabled',
                'paymentLinkEnabled',
                'paymentLinkUrl',
                'paymentLinkProviderName',
                'paymentLinkLabel',
                'paymentLinkNote',
                'paymentLinkRequireReceipt',
                'paymentLinkBankName',
                'paymentLinkAccountNumber',
                'paymentLinkAccountName',
                'paymentLinkExpiryMinutes',
                'flashSaleEnabled',
                'flashSaleLabel',
                'flashSalePercent',
                'flashSaleTarget',
                'flashSaleEndsAt',
              ]),
            };
            const allowedKeys = tabWhitelists[currentUser.allowedAdminTab];
            const forbiddenKeys = Object.keys(body).filter((k) => !allowedKeys || !allowedKeys.has(k));
            if (forbiddenKeys.length > 0) {
              return errJson(
                `Access restricted: "${currentUser.allowedAdminTab}" sub-admin cannot modify settings fields (${forbiddenKeys.join(', ')}).`,
                403,
              );
            }
          }

          if (typeof body.siteName === 'string' && body.siteName.trim()) {
            s.siteName = body.siteName.trim();
          }
          if (typeof body.siteTagline === 'string') {
            s.siteTagline = body.siteTagline.trim();
          }
          if (body.siteNameColorMode === 'solid' || body.siteNameColorMode === 'split' || body.siteNameColorMode === 'gradient') {
            s.siteNameColorMode = body.siteNameColorMode;
          }
          if (body.siteNameSplitRule === 'words' || body.siteNameSplitRule === 'sure_prefix') {
            s.siteNameSplitRule = body.siteNameSplitRule;
          }
          if (
            body.siteNameThemeTarget === 'first' ||
            body.siteNameThemeTarget === 'second' ||
            body.siteNameThemeTarget === 'both' ||
            body.siteNameThemeTarget === 'custom'
          ) {
            s.siteNameThemeTarget = body.siteNameThemeTarget;
          }
          if (typeof body.siteNameAutoTheme === 'boolean') {
            s.siteNameAutoTheme = body.siteNameAutoTheme;
          }
          if (
            body.seasonalTheme === 'none' ||
            body.seasonalTheme === 'christmas' ||
            body.seasonalTheme === 'new_year' ||
            body.seasonalTheme === 'valentine' ||
            body.seasonalTheme === 'ramadan_eid' ||
            body.seasonalTheme === 'black_friday' ||
            body.seasonalTheme === 'easter' ||
            body.seasonalTheme === 'custom'
          ) {
            s.seasonalTheme = body.seasonalTheme;
          }
          if (typeof body.seasonalBannerEnabled === 'boolean') {
            s.seasonalBannerEnabled = body.seasonalBannerEnabled;
          }
          if (typeof body.seasonalHeadline === 'string') {
            s.seasonalHeadline = body.seasonalHeadline.trim().slice(0, 180);
          }
          if (typeof body.seasonalEffectsEnabled === 'boolean') {
            s.seasonalEffectsEnabled = body.seasonalEffectsEnabled;
          }
          if (typeof body.seasonalCustomEmoji === 'string') {
            s.seasonalCustomEmoji = body.seasonalCustomEmoji.trim().slice(0, 12);
          }
          if (body.clearSiteLogo === true) {
            s.siteLogoUrl = '';
          } else if (typeof body.siteLogoUrl === 'string' && body.siteLogoUrl.trim()) {
            s.siteLogoUrl = body.siteLogoUrl.trim();
          }
          if (typeof body.currencyCode === 'string' && body.currencyCode.trim()) {
            s.currencyCode = body.currencyCode.trim().toUpperCase();
          }
          if (typeof body.currencySymbol === 'string' && body.currencySymbol.trim()) {
            s.currencySymbol = body.currencySymbol.trim();
          }
          if (typeof body.announcementBanner === 'string') {
            s.announcementBanner = body.announcementBanner.trim();
          }
          if (typeof body.pinnedTickerEnabled === 'boolean') {
            s.pinnedTickerEnabled = body.pinnedTickerEnabled;
          }
          if (typeof body.pinnedTickerText === 'string') {
            s.pinnedTickerText = body.pinnedTickerText.trim();
          }
          if (
            body.pinnedTickerTheme === 'purple' ||
            body.pinnedTickerTheme === 'blue' ||
            body.pinnedTickerTheme === 'amber' ||
            body.pinnedTickerTheme === 'dark'
          ) {
            s.pinnedTickerTheme = body.pinnedTickerTheme;
          }
          const isHex = (v: unknown): v is string =>
            typeof v === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim());
          if (isHex(body.brandColor)) s.brandColor = body.brandColor.trim().toUpperCase();
          if (isHex(body.accentColor)) s.accentColor = body.accentColor.trim().toUpperCase();
          if (isHex(body.siteNameColor1)) s.siteNameColor1 = body.siteNameColor1.trim().toUpperCase();
          if (isHex(body.siteNameColor2)) s.siteNameColor2 = body.siteNameColor2.trim().toUpperCase();
          if (isHex(body.surfaceBgLight)) s.surfaceBgLight = body.surfaceBgLight.trim().toUpperCase();
          if (isHex(body.surfaceBgDark)) s.surfaceBgDark = body.surfaceBgDark.trim().toUpperCase();
          if (isHex(body.seasonalCustomColor)) s.seasonalCustomColor = body.seasonalCustomColor.trim().toUpperCase();
          if (typeof body.colorPreset === 'string' && body.colorPreset.trim()) {
            s.colorPreset = body.colorPreset.trim();
          }
          if (typeof body.maintenanceMode === 'boolean') s.maintenanceMode = body.maintenanceMode;
          if (typeof body.supportEmail === 'string') s.supportEmail = body.supportEmail.trim();
          if (typeof body.supportWhatsapp === 'string') s.supportWhatsapp = body.supportWhatsapp.trim();
          if (typeof body.supportTelegram === 'string') s.supportTelegram = body.supportTelegram.trim();
          if (body.supportPrimaryChannel === 'whatsapp' || body.supportPrimaryChannel === 'telegram' || body.supportPrimaryChannel === 'both') {
            s.supportPrimaryChannel = body.supportPrimaryChannel;
          }
          if (body.supportGroupPlatform === 'whatsapp' || body.supportGroupPlatform === 'telegram') {
            s.supportGroupPlatform = body.supportGroupPlatform;
          }
          if (typeof body.supportGroupName === 'string') s.supportGroupName = body.supportGroupName.trim();
          if (typeof body.supportGroupUrl === 'string') s.supportGroupUrl = body.supportGroupUrl.trim();
          if (typeof body.supportDeskNote === 'string') s.supportDeskNote = body.supportDeskNote.trim();
          if (typeof body.supportAllowTickets === 'boolean') s.supportAllowTickets = body.supportAllowTickets;
          if (
            body.supportDeskLayout === 'grid_3' ||
            body.supportDeskLayout === 'grid_2' ||
            body.supportDeskLayout === 'stacked' ||
            body.supportDeskLayout === 'banner_first'
          ) {
            s.supportDeskLayout = body.supportDeskLayout;
          }
          if (
            body.supportCardStyle === 'tinted' ||
            body.supportCardStyle === 'solid_clean' ||
            body.supportCardStyle === 'dark_pro' ||
            body.supportCardStyle === 'outlined'
          ) {
            s.supportCardStyle = body.supportCardStyle;
          }
          if (typeof body.supportHeroBannerEnabled === 'boolean') {
            s.supportHeroBannerEnabled = body.supportHeroBannerEnabled;
          }
          if (typeof body.supportHeroBadge === 'string') s.supportHeroBadge = body.supportHeroBadge.trim();
          if (typeof body.supportHeroTitle === 'string') s.supportHeroTitle = body.supportHeroTitle.trim();
          if (typeof body.supportResponseTimeLabel === 'string') {
            s.supportResponseTimeLabel = body.supportResponseTimeLabel.trim();
          }
          if (typeof body.supportHoursLabel === 'string') s.supportHoursLabel = body.supportHoursLabel.trim();
          if (typeof body.supportWhatsappLabel === 'string') {
            s.supportWhatsappLabel = body.supportWhatsappLabel.trim();
          }
          if (typeof body.supportWhatsappButtonText === 'string') {
            s.supportWhatsappButtonText = body.supportWhatsappButtonText.trim();
          }
          if (typeof body.supportTelegramLabel === 'string') {
            s.supportTelegramLabel = body.supportTelegramLabel.trim();
          }
          if (typeof body.supportTelegramButtonText === 'string') {
            s.supportTelegramButtonText = body.supportTelegramButtonText.trim();
          }
          if (typeof body.supportGroupButtonText === 'string') {
            s.supportGroupButtonText = body.supportGroupButtonText.trim();
          }
          if (typeof body.showFloatingWhatsapp === 'boolean') {
            s.showFloatingWhatsapp = body.showFloatingWhatsapp;
          }
          if (typeof body.communityChannelEnabled === 'boolean') {
            s.communityChannelEnabled = body.communityChannelEnabled;
          }
          if (
            body.communityChannelPlatform === 'whatsapp' ||
            body.communityChannelPlatform === 'telegram'
          ) {
            s.communityChannelPlatform = body.communityChannelPlatform;
          }
          if (typeof body.communityChannelTitle === 'string') {
            s.communityChannelTitle = body.communityChannelTitle.trim();
          }
          if (typeof body.communityChannelSubtitle === 'string') {
            s.communityChannelSubtitle = body.communityChannelSubtitle.trim();
          }
          if (typeof body.communityChannelUrl === 'string') {
            s.communityChannelUrl = body.communityChannelUrl.trim();
          }
          if (typeof body.communityChannelCta === 'string') {
            s.communityChannelCta = body.communityChannelCta.trim();
          }
          if (typeof body.creatorName === 'string') s.creatorName = body.creatorName.trim();
          if (typeof body.creatorUrl === 'string') s.creatorUrl = body.creatorUrl.trim();
          if (typeof body.allowNewSignups === 'boolean') s.allowNewSignups = body.allowNewSignups;
          if (typeof body.requireEmailVerification === 'boolean') {
            s.requireEmailVerification = body.requireEmailVerification;
          }
          if (typeof body.googleAuthEnabled === 'boolean') {
            s.googleAuthEnabled = body.googleAuthEnabled;
          }
          if (typeof body.googleClientId === 'string') {
            s.googleClientId = body.googleClientId.trim();
          }
          if (typeof body.enableSmsService === 'boolean') s.enableSmsService = body.enableSmsService;
          if (typeof body.enableBoostingService === 'boolean') {
            s.enableBoostingService = body.enableBoostingService;
          }
          if (typeof body.enableMarketplace === 'boolean') {
            s.enableMarketplace = body.enableMarketplace;
          }
          if (typeof body.allowPromoCodes === 'boolean') s.allowPromoCodes = body.allowPromoCodes;
          if (typeof body.showLandingShowcase === 'boolean') {
            s.showLandingShowcase = body.showLandingShowcase;
          }
          if (typeof body.showLandingRates === 'boolean') {
            s.showLandingRates = body.showLandingRates;
          }
          if (typeof body.adminNotifyPhone === 'string') {
            s.adminNotifyPhone = body.adminNotifyPhone.trim();
          }
          if (typeof body.adminWebhookUrl === 'string') {
            s.adminWebhookUrl = body.adminWebhookUrl.trim();
          }
          if (typeof body.autoApproveDeposits === 'boolean') {
            s.autoApproveDeposits = body.autoApproveDeposits;
          }
          if (typeof body.minimumDeposit === 'number' && Number.isFinite(body.minimumDeposit)) {
            s.minimumDeposit = Math.max(0, body.minimumDeposit);
          }
          if (typeof body.maxDepositAmount === 'number' && Number.isFinite(body.maxDepositAmount)) {
            s.maxDepositAmount = Math.max(0, Math.round(body.maxDepositAmount));
          }
          if (typeof body.depositBonusPercent === 'number' && Number.isFinite(body.depositBonusPercent)) {
            s.depositBonusPercent = Math.max(0, Math.min(100, Math.round(body.depositBonusPercent)));
          }
          if (typeof body.smsOrderExpiryMinutes === 'number' && Number.isFinite(body.smsOrderExpiryMinutes)) {
            s.smsOrderExpiryMinutes = Math.max(5, Math.min(120, Math.round(body.smsOrderExpiryMinutes)));
          }
          if (typeof body.showPopularBadges === 'boolean') {
            s.showPopularBadges = body.showPopularBadges;
          }
          if (typeof body.leaderboardVisible === 'boolean') {
            s.leaderboardVisible = body.leaderboardVisible;
          }
          if (Array.isArray(body.supportCannedReplies)) {
            s.supportCannedReplies = body.supportCannedReplies
              .slice(0, 15)
              .map((r: unknown) => String(r || '').trim())
              .filter(Boolean);
          }
          if (Array.isArray(body.blockedEmailDomains)) {
            s.blockedEmailDomains = body.blockedEmailDomains
              .slice(0, 100)
              .map((d: unknown) => String(d || '').trim().toLowerCase().replace(/^@/, ''))
              .filter(Boolean);
          }
          if (Array.isArray(body.blockedNameKeywords)) {
            s.blockedNameKeywords = body.blockedNameKeywords
              .slice(0, 100)
              .map((kw: unknown) => String(kw || '').trim().toLowerCase())
              .filter(Boolean);
          }
          if (typeof body.flashSaleEnabled === 'boolean') {
            s.flashSaleEnabled = body.flashSaleEnabled;
          }
          if (typeof body.flashSaleLabel === 'string') {
            s.flashSaleLabel = body.flashSaleLabel.trim().slice(0, 48) || 'Flash Sale';
          }
          if (typeof body.flashSalePercent === 'number' && Number.isFinite(body.flashSalePercent)) {
            s.flashSalePercent = Math.max(1, Math.min(80, Math.round(body.flashSalePercent)));
          }
          if (
            body.flashSaleTarget === 'all' ||
            body.flashSaleTarget === 'marketplace' ||
            body.flashSaleTarget === 'sms' ||
            body.flashSaleTarget === 'boosting'
          ) {
            s.flashSaleTarget = body.flashSaleTarget;
          }
          if (typeof body.flashSaleEndsAt === 'string') {
            const trimmedEnd = body.flashSaleEndsAt.trim();
            s.flashSaleEndsAt = trimmedEnd && Number.isFinite(Date.parse(trimmedEnd)) ? trimmedEnd : '';
          }
          if (
            typeof body.referralBonusAmount === 'number' &&
            Number.isFinite(body.referralBonusAmount)
          ) {
            s.referralBonusAmount = Math.max(0, body.referralBonusAmount);
          }
          if (typeof body.welcomePromoEnabled === 'boolean') {
            s.welcomePromoEnabled = body.welcomePromoEnabled;
          }
          if (
            typeof body.welcomePromoAmount === 'number' &&
            Number.isFinite(body.welcomePromoAmount)
          ) {
            s.welcomePromoAmount = Math.max(0, body.welcomePromoAmount);
          }
          if (typeof body.landingVideoUrl === 'string') {
            s.landingVideoUrl = body.landingVideoUrl.trim();
          }
          if (typeof body.bankName === 'string' && body.bankName.trim()) {
            s.bankName = body.bankName.trim().toUpperCase();
          }
          if (typeof body.bankAccountNumber === 'string' && body.bankAccountNumber.trim()) {
            s.bankAccountNumber = body.bankAccountNumber.trim();
          }
          if (typeof body.bankAccountName === 'string' && body.bankAccountName.trim()) {
            s.bankAccountName = body.bankAccountName.trim().toUpperCase();
          }
          if (typeof body.bankTransferEnabled === 'boolean') {
            s.bankTransferEnabled = body.bankTransferEnabled;
          }
          if (typeof body.paymentLinkEnabled === 'boolean') {
            s.paymentLinkEnabled = body.paymentLinkEnabled;
          }
          if (typeof body.paymentLinkUrl === 'string') {
            const trimmedUrl = body.paymentLinkUrl.trim();
            if (!trimmedUrl) {
              s.paymentLinkUrl = '';
            } else {
              const cleanUrl = sanitizePaymentLinkUrl(trimmedUrl);
              if (!cleanUrl) {
                return errJson('Payment link URL must start with https:// or http://', 400);
              }
              s.paymentLinkUrl = cleanUrl;
            }
          }
          if (typeof body.paymentLinkProviderName === 'string') {
            s.paymentLinkProviderName = body.paymentLinkProviderName.trim().slice(0, 60);
          }
          if (typeof body.paymentLinkLabel === 'string') {
            s.paymentLinkLabel = body.paymentLinkLabel.trim().slice(0, 80);
          }
          if (typeof body.paymentLinkNote === 'string') {
            s.paymentLinkNote = body.paymentLinkNote.trim().slice(0, 500);
          }
          if (typeof body.paymentLinkRequireReceipt === 'boolean') {
            s.paymentLinkRequireReceipt = body.paymentLinkRequireReceipt;
          }
          if (typeof body.paymentLinkBankName === 'string') {
            s.paymentLinkBankName = body.paymentLinkBankName.trim().slice(0, 80);
          }
          if (typeof body.paymentLinkAccountNumber === 'string') {
            s.paymentLinkAccountNumber = body.paymentLinkAccountNumber.trim().slice(0, 32);
          }
          if (typeof body.paymentLinkAccountName === 'string') {
            s.paymentLinkAccountName = body.paymentLinkAccountName.trim().slice(0, 100);
          }
          if (typeof body.paymentLinkExpiryMinutes === 'number' && Number.isFinite(body.paymentLinkExpiryMinutes)) {
            s.paymentLinkExpiryMinutes = Math.min(120, Math.max(5, Math.round(body.paymentLinkExpiryMinutes)));
          }
          if (typeof body.defaultBuyWarning === 'string') {
            s.defaultBuyWarning = body.defaultBuyWarning.trim();
          }
          if (body.defaultBuyWarningLevel === 'info' || body.defaultBuyWarningLevel === 'serious') {
            s.defaultBuyWarningLevel = body.defaultBuyWarningLevel;
          }
          if (typeof body.heroKicker === 'string') s.heroKicker = body.heroKicker.trim();
          if (typeof body.heroHeadline === 'string' && body.heroHeadline.trim()) {
            s.heroHeadline = body.heroHeadline.trim();
          }
          if (typeof body.heroSecondaryHeadline === 'string') {
            s.heroSecondaryHeadline = body.heroSecondaryHeadline.trim();
          }
          if (typeof body.heroSubheadline === 'string') {
            s.heroSubheadline = body.heroSubheadline.trim();
          }
          if (typeof body.heroPrimaryCta === 'string' && body.heroPrimaryCta.trim()) {
            s.heroPrimaryCta = body.heroPrimaryCta.trim();
          }
          if (typeof body.heroSecondaryCta === 'string') {
            s.heroSecondaryCta = body.heroSecondaryCta.trim();
          }
          if (typeof body.snapshotKicker === 'string') s.snapshotKicker = body.snapshotKicker.trim();
          if (typeof body.snapshotTitle === 'string') s.snapshotTitle = body.snapshotTitle.trim();
          if (typeof body.snapshotBadge === 'string') s.snapshotBadge = body.snapshotBadge.trim();
          if (typeof body.snapshotFooterText === 'string') {
            s.snapshotFooterText = body.snapshotFooterText.trim();
          }
          if (typeof body.servicesKicker === 'string') s.servicesKicker = body.servicesKicker.trim();
          if (typeof body.servicesTitle === 'string') s.servicesTitle = body.servicesTitle.trim();
          if (Array.isArray(body.landingStats)) {
            s.landingStats = body.landingStats
              .slice(0, 8)
              .map((st: { value?: unknown; label?: unknown }) => ({
                value: String(st?.value || '').trim(),
                label: String(st?.label || '').trim(),
              }))
              .filter((st: { value: string; label: string }) => st.value || st.label);
          }
          if (Array.isArray(body.landingShowcaseCards)) {
            s.landingShowcaseCards = body.landingShowcaseCards.slice(0, 9).map(
              (
                c: {
                  id?: unknown;
                  category?: unknown;
                  deliveryType?: unknown;
                  title?: unknown;
                  shortSpec?: unknown;
                  priceLabel?: unknown;
                  imageUrl?: unknown;
                },
                idx: number,
              ) => ({
                id: String(c?.id || `sc_${idx + 1}`).trim(),
                category: String(c?.category || 'Featured').trim(),
                deliveryType: String(c?.deliveryType || 'Instant').trim(),
                title: String(c?.title || 'Featured Service').trim(),
                shortSpec: String(c?.shortSpec || '').trim(),
                priceLabel: String(c?.priceLabel || '').trim(),
                imageUrl: String(c?.imageUrl || '').trim(),
              }),
            );
          }
          if (Array.isArray(body.dashboardBanners)) {
            s.dashboardBanners = body.dashboardBanners
              .slice(0, 12)
              .map(
                (
                  b: {
                    id?: unknown;
                    title?: unknown;
                    imageUrl?: unknown;
                    linkUrl?: unknown;
                    active?: unknown;
                  },
                  idx: number,
                ) => ({
                  id: String(b?.id || `bnr_${idx + 1}`).trim(),
                  title: String(b?.title || '').trim(),
                  imageUrl: String(b?.imageUrl || '').trim(),
                  linkUrl: String(b?.linkUrl || '').trim() || undefined,
                  active: b?.active !== false,
                }),
              )
              .filter((b: { imageUrl: string }) => Boolean(b.imageUrl));
          }
          if (typeof body.smsPrimeLabel === 'string' && body.smsPrimeLabel.trim()) {
            s.smsPrimeLabel = body.smsPrimeLabel.trim().slice(0, 24);
          }
          if (typeof body.smsAlternateLabel === 'string' && body.smsAlternateLabel.trim()) {
            s.smsAlternateLabel = body.smsAlternateLabel.trim().slice(0, 24);
          }
          if (body.smsAlternateMode === 'discount' || body.smsAlternateMode === 'markup') {
            s.smsAlternateMode = body.smsAlternateMode;
            if (s.smsAlternateMode === 'discount' && typeof s.smsAlternateDiscountPct === 'number' && s.smsAlternateDiscountPct > 90) {
              s.smsAlternateDiscountPct = 90;
            }
          }
          if (typeof body.smsAlternateDiscountPct === 'number' && Number.isFinite(body.smsAlternateDiscountPct)) {
            const maxPct = s.smsAlternateMode === 'markup' ? 500 : 90;
            s.smsAlternateDiscountPct = Math.max(0, Math.min(maxPct, Math.round(body.smsAlternateDiscountPct)));
          }
          if (typeof body.profitCostPercentMarketplace === 'number' && Number.isFinite(body.profitCostPercentMarketplace)) {
            s.profitCostPercentMarketplace = Math.max(0, Math.min(100, Math.round(body.profitCostPercentMarketplace)));
          }
          if (typeof body.profitCostPercentSms === 'number' && Number.isFinite(body.profitCostPercentSms)) {
            s.profitCostPercentSms = Math.max(0, Math.min(100, Math.round(body.profitCostPercentSms)));
          }
          if (typeof body.profitCostPercentBoosting === 'number' && Number.isFinite(body.profitCostPercentBoosting)) {
            s.profitCostPercentBoosting = Math.max(0, Math.min(100, Math.round(body.profitCostPercentBoosting)));
          }
          if (typeof body.workflowKicker === 'string') s.workflowKicker = body.workflowKicker.trim();
          if (typeof body.workflowTitle === 'string') s.workflowTitle = body.workflowTitle.trim();
          if (typeof body.workflowSubtitle === 'string') {
            s.workflowSubtitle = body.workflowSubtitle.trim();
          }
          if (Array.isArray(body.workflowSteps)) {
            s.workflowSteps = body.workflowSteps
              .slice(0, 8)
              .map((step: { title?: unknown; desc?: unknown }) => ({
                title: String(step?.title || '').trim(),
                desc: String(step?.desc || '').trim(),
              }))
              .filter((step: { title: string; desc: string }) => step.title || step.desc);
          }
          if (typeof body.ctaKicker === 'string') s.ctaKicker = body.ctaKicker.trim();
          if (typeof body.ctaTitle === 'string') s.ctaTitle = body.ctaTitle.trim();
          if (typeof body.ctaSubtitle === 'string') s.ctaSubtitle = body.ctaSubtitle.trim();
          if (typeof body.maintenanceHeadline === 'string') {
            s.maintenanceHeadline = body.maintenanceHeadline.trim();
          }
          if (typeof body.maintenanceMessage === 'string') {
            s.maintenanceMessage = body.maintenanceMessage.trim();
          }
          if (typeof body.footerTagline === 'string') s.footerTagline = body.footerTagline.trim();
          if (typeof body.footerBgColor === 'string') {
            const hex = body.footerBgColor.trim();
            if (!hex || /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) {
              s.footerBgColor = hex || '#132E63';
            }
          }
          if (this.isMainAdminUser(currentUser) || currentUser.allowedAdminTab === 'settings') {
            if (typeof body.smtpHost === 'string') s.smtpHost = body.smtpHost.trim();
            if (typeof body.smtpPort === 'number' && Number.isFinite(body.smtpPort)) {
              s.smtpPort = Math.max(1, body.smtpPort);
            }
            if (typeof body.smtpUser === 'string') s.smtpUser = body.smtpUser.trim();
            if (typeof body.smtpPass === 'string') s.smtpPass = body.smtpPass.trim();
            if (typeof body.smtpFrom === 'string') s.smtpFrom = body.smtpFrom.trim();
            if (typeof body.resendApiKey === 'string') s.resendApiKey = body.resendApiKey.trim();
          }

          if (typeof body.dashboardNoticeEnabled === 'boolean') {
            s.dashboardNoticeEnabled = body.dashboardNoticeEnabled;
          }
          if (typeof body.dashboardNoticeText === 'string') {
            s.dashboardNoticeText = body.dashboardNoticeText.trim();
          }
          if (
            body.dashboardNoticeTone === 'amber' ||
            body.dashboardNoticeTone === 'info' ||
            body.dashboardNoticeTone === 'emerald' ||
            body.dashboardNoticeTone === 'rose'
          ) {
            s.dashboardNoticeTone = body.dashboardNoticeTone;
          }
          if (typeof body.dashboardWalletBadge === 'string') {
            s.dashboardWalletBadge = body.dashboardWalletBadge.trim();
          }
          if (typeof body.dashboardWalletTitle === 'string') {
            s.dashboardWalletTitle = body.dashboardWalletTitle.trim();
          }
          if (typeof body.dashboardWalletSubtitle === 'string') {
            s.dashboardWalletSubtitle = body.dashboardWalletSubtitle.trim();
          }
          if (typeof body.dashboardBalanceLabel === 'string') {
            s.dashboardBalanceLabel = body.dashboardBalanceLabel.trim();
          }
          if (typeof body.dashboardFundButtonLabel === 'string') {
            s.dashboardFundButtonLabel = body.dashboardFundButtonLabel.trim();
          }
          if (typeof body.dashboardHistoryButtonLabel === 'string') {
            s.dashboardHistoryButtonLabel = body.dashboardHistoryButtonLabel.trim();
          }
          if (body.sectionLabels && typeof body.sectionLabels === 'object' && !Array.isArray(body.sectionLabels)) {
            const nextLabels: Record<string, string> = {};
            for (const [rawKey, rawVal] of Object.entries(body.sectionLabels as Record<string, unknown>)) {
              const key = String(rawKey || '').trim().slice(0, 80);
              if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
              if (typeof rawVal !== 'string') continue;
              const cleanVal = rawVal.trim().slice(0, 16);
              if (cleanVal) {
                nextLabels[key] = cleanVal;
              }
            }
            s.sectionLabels = nextLabels;
          }
          if (
            body.sectionPinnedInfos &&
            typeof body.sectionPinnedInfos === 'object' &&
            !Array.isArray(body.sectionPinnedInfos)
          ) {
            s.sectionPinnedInfos = sanitizePinnedInfos(body.sectionPinnedInfos);
          }
          if (Array.isArray(body.customPopups)) {
            s.customPopups = sanitizeCustomPopups(body.customPopups);
          }
          if (Array.isArray(body.sectionExtraTexts)) {
            s.sectionExtraTexts = sanitizeSectionExtraTexts(body.sectionExtraTexts);
          }
          if (typeof body.versionLabel === 'string') {
            const cleanVer = body.versionLabel.trim().slice(0, 16);
            s.versionLabel = cleanVer || 'v2.0';
          }
          if (typeof body.v2ChangelogEnabled === 'boolean') {
            s.v2ChangelogEnabled = body.v2ChangelogEnabled;
          }
          if (typeof body.v2ChangelogTitle === 'string') {
            s.v2ChangelogTitle = body.v2ChangelogTitle.trim().slice(0, 80);
          }
          if (Array.isArray(body.v2ChangelogItems)) {
            s.v2ChangelogItems = sanitizeChangelogItems(body.v2ChangelogItems);
          }
          if (typeof body.welcomeModalEnabled === 'boolean') {
            s.welcomeModalEnabled = body.welcomeModalEnabled;
          }
          if (typeof body.welcomeModalBadge === 'string') {
            s.welcomeModalBadge = body.welcomeModalBadge.trim().slice(0, 40);
          }
          if (typeof body.welcomeModalTitle === 'string') {
            s.welcomeModalTitle = body.welcomeModalTitle.trim().slice(0, 120);
          }
          if (typeof body.welcomeModalMessage === 'string') {
            s.welcomeModalMessage = body.welcomeModalMessage.trim().slice(0, 800);
          }
          if (typeof body.welcomeModalPrimaryLabel === 'string') {
            s.welcomeModalPrimaryLabel = body.welcomeModalPrimaryLabel.trim().slice(0, 40);
          }
          if (typeof body.welcomeModalCopyLabel === 'string') {
            s.welcomeModalCopyLabel = body.welcomeModalCopyLabel.trim().slice(0, 40);
          }
          if (typeof body.welcomeModalDismissLabel === 'string') {
            s.welcomeModalDismissLabel = body.welcomeModalDismissLabel.trim().slice(0, 40);
          }
          if (typeof body.welcomeModalUrl === 'string') {
            const trimmedUrl = body.welcomeModalUrl.trim();
            if (!trimmedUrl || /^https?:\/\//i.test(trimmedUrl)) {
              s.welcomeModalUrl = trimmedUrl;
            }
          }

          const sectionCopyKeys = [
            'walletPageTitle',
            'walletPageSubtitle',
            'walletNoticeText',
            'walletCardHeader',
            'walletFormTitle',
            'walletUploadHint',
            'walletSubmitButtonLabel',
            'walletActivityTitle',
            'walletEmptyActivityText',
            'walletAutoFundingTitle',
            'walletAutoFundingSubtitle',
            'walletManualCardTitle',
            'marketplaceTitle',
            'marketplaceSubtitle',
            'marketplacePausedText',
            'marketplaceSearchPlaceholder',
            'smsTitle',
            'smsSubtitle',
            'smsSessionNote',
            'smsInboxTitle',
            'smsRentButtonLabel',
            'smsCountryStepLabel',
            'smsServiceStepLabel',
            'smsEmptyOrdersText',
            'smsPausedText',
            'boostingTitle',
            'boostingSubtitle',
            'boostingHistoryTitle',
            'boostingEmptyText',
            'boostingPausedText',
            'boostingDevTitle',
            'boostingDevMessage',
            'ordersTitle',
            'ordersSubtitle',
            'transactionsTitle',
            'transactionsSubtitle',
            'referralTitle',
            'referralSubtitle',
            'referralCardBadge',
            'referralCardHeadline',
            'referralCardDesc',
            'tutorialsTitle',
            'tutorialsSubtitle',
            'supportTitle',
            'supportSubtitle',
            'notificationsTitle',
            'notificationsSubtitle',
            'settingsTitle',
            'settingsSubtitle',
            'legalEffectiveDate',
            'termsCustomText',
            'privacyCustomText',
          ] as const;
          for (const key of sectionCopyKeys) {
            if (typeof body[key] === 'string') {
              s[key] = (body[key] as string).trim();
            }
          }

          s.brandMigratedV2 = true;
          s.brandMigratedV3 = true;
          this.logAudit(
            currentUser.email,
            'UPDATE_SETTINGS',
            'Overwatch Settings',
            'Saved global configuration',
          );
          this.persistKeys('settings', 'auditLogs');
          return okJson({ settings: s });
        }
      }

      if (pathname.startsWith('/api/')) {
        return errJson('API endpoint not found', 404);
      }

      return new Response('Not found', { status: 404 });
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_JSON_BODY') {
        return jsonResponse({ error: 'Invalid JSON request payload' }, 400, request, this.env);
      }
      console.error('Worker API internal error:', err);
      return jsonResponse(
        { error: 'Internal server error processing request.' },
        500,
        request,
        this.env,
      );
    }
  }
}
