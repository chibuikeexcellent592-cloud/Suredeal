import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  chatWithAiSectionDesigner,
  generateCustomSectionSetupWithAi,
  verifyMoniepointReceiptWithAi,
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

let maneCatalogCacheNode: {
  at: number;
  countries: ManesmsCountry[];
  services: ManesmsService[];
} | null = null;
import { sendTransactionalEmail, sendVerificationCodeEmail } from './mailer.ts';
import { dispatchAdminPhoneAlert } from './notify.ts';
import {
  hashPassword,
  makeId,
  store,
  toPublicUser,
  BUNDLED_UPLOADS_DIR,
  UPLOADS_DIR,
  verifyPassword,
  type StoredUser,
} from './store.ts';
import { getLatestStockTutorials, HEAD_ADMIN_EMAIL } from '../shared/initialData.ts';
import { applyFlashSaleDiscount } from '../shared/pricing.ts';
import type {
  AdminFeatureTab,
  BoostingService,
  CustomSection,
  CustomSectionProduct,
  MarketplaceListing,
  PromoCode,
  SmsCountry,
  SmsService,
} from '../src/types.ts';

const configuredSessionSecret = (process.env.SESSION_SECRET || '').trim();
if (!configuredSessionSecret && (process.env.VERCEL || process.env.NODE_ENV === 'production')) {
  console.warn(
    'SESSION_SECRET is not set. Generated an ephemeral signing key; set SESSION_SECRET in environment variables so sessions persist across restarts and serverless cold starts.',
  );
}
const TOKEN_SECRET = configuredSessionSecret || crypto.randomBytes(32).toString('hex');

interface TokenPayload {
  userId: string;
  exp: number;
  epoch?: number;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function signToken(userId: string): string {
  const currentEpoch = Math.max(1, Math.floor(Number(store.db.settings.authSessionEpoch ?? 1)));
  const payload: TokenPayload = {
    userId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 14,
    epoch: currentEpoch,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(body)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.userId || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  currentUser?: StoredUser;
}

function resolveAuthedUser(req: AuthedRequest, res: Response): StoredUser | null {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return null;
  }
  const user = store.db.users.find((u) => u.id === payload.userId);
  if (!user) {
    res.status(401).json({ error: 'Account not found' });
    return null;
  }
  const isHead =
    user.id === 'usr_head_admin' ||
    Boolean(user.isMainAdmin) ||
    user.email.toLowerCase() === (store.db.settings.mainAdminEmail || HEAD_ADMIN_EMAIL).toLowerCase();
  const minEpoch = Math.max(1, Math.floor(Number(store.db.settings.authSessionEpoch ?? 1)));
  if (!isHead && (payload.epoch ?? 1) < minEpoch) {
    res.status(401).json({ error: 'Session reset by administrator. Please sign in again.' });
    return null;
  }
  if ((user.role === 'admin' || isHead) && user.status !== 'active') {
    user.status = 'active';
    store.save();
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Your account has been suspended. Contact support.' });
    return null;
  }
  return user;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = resolveAuthedUser(req, res);
  if (!user) return;
  if (store.db.settings.maintenanceMode && user.role !== 'admin') {
    res.status(503).json({ error: 'Platform is currently in maintenance mode.' });
    return;
  }
  if (
    store.db.settings.requireEmailVerification !== false &&
    user.role !== 'admin' &&
    user.emailVerified === false
  ) {
    res.status(403).json({ error: 'Please verify your email address to access your account.' });
    return;
  }
  req.currentUser = user;
  next();
}

function creditReferrerOnFirstVerifiedDeposit(depositor: StoredUser, now: string): boolean {
  if (!depositor.referredBy || depositor.referralRewardClaimed) {
    return false;
  }
  const inviter = store.db.users.find((u) => u.id === depositor.referredBy);
  depositor.referralRewardClaimed = true;
  const bonus = store.db.settings.referralBonusAmount || 0;
  if (!inviter || bonus <= 0) {
    return false;
  }
  inviter.balance += bonus;
  const bonusTxId = makeId('tx');
  store.db.transactions.unshift({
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
  store.recordAccountingEntry({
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
  store.db.notifications.unshift({
    id: makeId('ntf'),
    title: 'Referral Bonus Credited',
    message: `You earned ${store.db.settings.currencySymbol}${bonus.toLocaleString()} because ${depositor.name} completed their first verified deposit.`,
    type: 'success',
    targetUserId: inviter.id,
    readBy: [],
    createdAt: now,
  });
  return true;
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

function isMainAdminUser(user: StoredUser): boolean {
  const mainEmail = (store.db.settings.mainAdminEmail || HEAD_ADMIN_EMAIL).toLowerCase();
  return (
    user.id === 'usr_head_admin' ||
    Boolean(user.isMainAdmin) ||
    user.email.toLowerCase() === mainEmail
  );
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required' });
    return;
  }
  next();
}

function requireMainAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.currentUser || req.currentUser.role !== 'admin' || !isMainAdminUser(req.currentUser)) {
    res.status(403).json({ error: 'Main Admin privileges required for this action' });
    return;
  }
  next();
}

function requireAdminScope(...allowedTabs: AdminFeatureTab[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.currentUser;
    if (!user || user.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required' });
      return;
    }
    if (isMainAdminUser(user) || !user.allowedAdminTab) {
      next();
      return;
    }
    if (!allowedTabs.includes(user.allowedAdminTab)) {
      res.status(403).json({
        error: `Access restricted: your admin account is assigned to "${user.allowedAdminTab}" only.`,
      });
      return;
    }
    next();
  };
}

function hashVerificationCode(email: string, sessionId: string, code: string): string {
  return crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${email.toLowerCase()}:${sessionId}:${code}`)
    .digest('hex');
}

function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const OTP_EXPIRES_IN_MINUTES = 10;
const OTP_EXPIRES_MS = OTP_EXPIRES_IN_MINUTES * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_VERIFY_ATTEMPTS = 5;
const OTP_MAX_RESENDS = 5;

function createRegisteredUserRecord(params: {
  name: string;
  email: string;
  passwordHash: string;
  referralCodeInput?: string;
  authProvider: 'email' | 'google';
  emailVerifiedAt?: string;
  avatarUrl?: string;
}): StoredUser {
  const now = new Date().toISOString();
  const newCode = `SD${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const inviter = params.referralCodeInput
    ? store.db.users.find((u) => u.referralCode.toUpperCase() === params.referralCodeInput!.toUpperCase())
    : undefined;

  const welcomeBonus = store.db.settings.welcomePromoEnabled
    ? Math.max(0, store.db.settings.welcomePromoAmount || 0)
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

  store.db.users.push(newUser);

  if (welcomeBonus > 0) {
    const welcomeTxId = makeId('tx');
    store.db.transactions.unshift({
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
    store.recordAccountingEntry({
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
    store.db.notifications.unshift({
      id: makeId('ntf'),
      title: 'New Referral Registered',
      message: `${newUser.name} signed up with your referral link. Your bonus unlocks once their first deposit is verified.`,
      type: 'info',
      targetUserId: inviter.id,
      readBy: [],
      createdAt: now,
    });
  }

  store.db.notifications.unshift({
    id: makeId('ntf'),
    title: `Welcome to ${store.db.settings.siteName}`,
    message: `Your account (${newUser.email}) is verified and active.`,
    type: 'success',
    targetUserId: newUser.id,
    readBy: [],
    createdAt: now,
  });

  store.addAdminAlert(
    'New User Registered',
    `${newUser.name} (${newUser.email}) joined via ${params.authProvider === 'google' ? 'Google Sign-In' : 'Verified Email'}.`,
    'user',
  );
  store.save();

  void dispatchAdminPhoneAlert({
    eventType: 'new_user',
    message: `[${store.db.settings.siteName}] New User Signup: ${newUser.name} (${newUser.email}) at ${new Date(now).toLocaleString()}`,
  });

  return newUser;
}

function buildCredentialFromTemplate(template: string): string {
  const key4 = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  const rand4 = () => Math.floor(1000 + Math.random() * 9000).toString();
  return template
    .replace(/\{\{KEY4\}\}/g, () => key4())
    .replace(/\{\{RAND4\}\}/g, () => rand4());
}

type ExpressRouteMethod = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'all';

function wrapHandlerForAsyncErrors(handler: unknown): unknown {
  if (Array.isArray(handler)) {
    return handler.map(wrapHandlerForAsyncErrors);
  }
  if (typeof handler !== 'function' || handler.length >= 4) {
    return handler;
  }
  return function asyncSafeHandler(req: Request, res: Response, next: NextFunction) {
    try {
      const result = (handler as (r: Request, s: Response, n: NextFunction) => unknown)(req, res, next);
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}

function installAsyncErrorWrapper(app: express.Express): void {
  const methods: ExpressRouteMethod[] = ['get', 'post', 'put', 'patch', 'delete', 'all'];
  for (const method of methods) {
    const original = app[method].bind(app) as (...args: unknown[]) => express.Express;
    (app as unknown as Record<ExpressRouteMethod, (...args: unknown[]) => express.Express>)[method] = (
      pathArg: unknown,
      ...handlers: unknown[]
    ) => {
      return original(pathArg, ...handlers.map(wrapHandlerForAsyncErrors));
    };
  }
}

function isSameHostOrigin(reqOrigin: string, req: Request): boolean {
  try {
    const originHost = new URL(reqOrigin).host.toLowerCase();
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(rawHost && originHost === rawHost);
  } catch {
    return false;
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  installAsyncErrorWrapper(app);

  const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use((req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const normalizedOrigin = reqOrigin.replace(/\/+$/, '');
    const isAllowed =
      Boolean(reqOrigin) &&
      (allowedOrigins.includes(normalizedOrigin) || isSameHostOrigin(reqOrigin, req));

    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-Paymonetra-Signature, X-Paymonetra-Event, X-Paymonetra-Delivery',
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      if (reqOrigin && !isAllowed) {
        res.status(403).json({ error: 'Origin not allowed by CORS policy' });
        return;
      }
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(
    express.json({
      limit: '60mb',
      verify: (req, _res, buf) => {
        const orig = (req as { originalUrl?: string }).originalUrl || '';
        const url = (req as { url?: string }).url || '';
        const isWebhook =
          orig.startsWith('/api/webhooks/') ||
          url.startsWith('/api/webhooks/') ||
          orig.startsWith('/api/payments/paymonetra/webhook') ||
          url.startsWith('/api/payments/paymonetra/webhook') ||
          orig.startsWith('/api/sms/manesms/webhook') ||
          url.startsWith('/api/sms/manesms/webhook');
        if (isWebhook) {
          (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      },
    }),
  );
  app.use('/uploads', express.static(UPLOADS_DIR));
  if (BUNDLED_UPLOADS_DIR !== UPLOADS_DIR) {
    app.use('/uploads', express.static(BUNDLED_UPLOADS_DIR));
  }
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'suredeal-store-api',
      timestamp: new Date().toISOString(),
    });
  });

  // --- PUBLIC MAINTENANCE STATUS ---
  app.get('/api/public/maintenance-status', (_req, res) => {
    const s = store.db.settings;
    res.json({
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
  });

  // --- PUBLIC VISITOR NOTIFICATION ---
  app.post('/api/public/visit', (req, res) => {
    const visitorId = String(req.body?.visitorId || req.ip || 'anon').trim().slice(0, 64);
    const visitPath = String(req.body?.path || '/').trim().slice(0, 120) || '/';
    const device = String(req.body?.device || req.headers['user-agent'] || 'Web Browser')
      .trim()
      .slice(0, 80);

    if (!store.db.visitorStats) {
      store.db.visitorStats = { totalVisits: 0, recentSessions: [] };
    }
    const stats = store.db.visitorStats;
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

      store.addAdminAlert(
        'Website Visitor',
        `Visitor viewed ${visitPath} · ${device}`,
        'visitor',
      );
      store.save();

      void dispatchAdminPhoneAlert({
        eventType: 'system',
        message: `[${store.db.settings.siteName || 'SureDeal Store'}] Website Visitor on ${visitPath} (${device})`,
      });
    }

    res.json({ ok: true, totalVisits: stats.totalVisits });
  });

  // --- PUBLIC CATALOG ---
  app.get('/api/public/catalog', (_req, res) => {
    const db = store.db;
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
    res.json({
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
        googleClientId: publicSettings.googleClientId || process.env.GOOGLE_CLIENT_ID || '',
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
  });

  // --- PUBLIC PRIVACY-SAFE RECENT ACTIVITY FEED ---
  app.get('/api/public/recent-activity', (_req, res) => {
    const db = store.db;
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

    res.json({ activities: activities.slice(0, 12) });
  });

  // --- AUTH ---
  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }
    const user = store.db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email address or password' });
      return;
    }
    if ((user.role === 'admin' || isMainAdminUser(user)) && user.status !== 'active') {
      user.status = 'active';
      store.save();
    }
    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This account is suspended. Reach out to support.' });
      return;
    }
    if (store.db.settings.maintenanceMode && user.role !== 'admin') {
      res.status(503).json({
        error: 'Maintenance mode is active. Only our team can sign in right now.',
      });
      return;
    }
    if (
      store.db.settings.requireEmailVerification !== false &&
      user.role !== 'admin' &&
      user.emailVerified === false
    ) {
      res.status(403).json({
        error: 'Please verify your email address before signing in.',
      });
      return;
    }
    user.lastLoginAt = new Date().toISOString();
    store.save();
    const token = signToken(user.id);
    res.json({ token, user: toPublicUser(user) });
  });

  app.post('/api/auth/signup', async (req, res) => {
    if (store.db.settings.maintenanceMode) {
      res.status(503).json({ error: 'Registrations are paused during maintenance.' });
      return;
    }
    if (store.db.settings.allowNewSignups === false) {
      res.status(403).json({ error: 'New account registrations are currently paused.' });
      return;
    }
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const referralCodeInput = String(req.body?.referralCode || '').trim().toUpperCase();

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Please provide your full name' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address' });
      return;
    }
    const emailDomain = email.split('@')[1] || '';
    const blockedDomains = (store.db.settings.blockedEmailDomains || []).map((d) =>
      String(d || '').trim().toLowerCase(),
    );
    if (emailDomain && blockedDomains.includes(emailDomain)) {
      res.status(403).json({ error: 'Registrations from this email domain are currently blocked.' });
      return;
    }
    const blockedNames = (store.db.settings.blockedNameKeywords || [])
      .map((kw) => String(kw || '').trim().toLowerCase())
      .filter(Boolean);
    const lowerName = name.toLowerCase();
    if (blockedNames.some((kw) => lowerName.includes(kw))) {
      res.status(403).json({ error: 'That display name contains a restricted keyword.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }
    if (store.db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = hashPassword(password);

    if (store.db.settings.requireEmailVerification !== false) {
      const nowMs = Date.now();
      const existingPending = (store.db.pendingSignups || []).find(
        (p) => p.email.toLowerCase() === email && p.expiresAt > nowMs,
      );
      if (existingPending && existingPending.lastSentAt > 0 && nowMs - existingPending.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - (nowMs - existingPending.lastSentAt)) / 1000,
        );
        res.status(429).json({
          error: `A verification code was recently sent. Please wait ${waitSec}s before requesting a new one.`,
          cooldownSeconds: waitSec,
        });
        return;
      }

      const sessionId = crypto.randomBytes(24).toString('hex');
      const code = generateSixDigitCode();
      const expiresAt = nowMs + OTP_EXPIRES_MS;

      // Invalidate any prior pending OTP codes for this email and prune expired entries
      store.db.pendingSignups = (store.db.pendingSignups || []).filter(
        (p) => p.expiresAt > nowMs && p.email.toLowerCase() !== email,
      );
      store.db.pendingSignups.unshift({
        email,
        name,
        passwordHash,
        referralCodeInput: referralCodeInput || undefined,
        sessionId,
        codeHash: hashVerificationCode(email, sessionId, code),
        expiresAt,
        attempts: 0,
        resendCount: 0,
        lastSentAt: nowMs,
      });
      store.save();

      const mailRes = await sendVerificationCodeEmail({
        to: email,
        name,
        code,
        expiresInMinutes: OTP_EXPIRES_IN_MINUTES,
        settings: store.db.settings,
      });

      if (!mailRes.delivered) {
        // Do not leave an undelivered pending code active or pretend delivery succeeded
        store.db.pendingSignups = (store.db.pendingSignups || []).filter(
          (p) => p.sessionId !== sessionId,
        );
        store.save();
        res.status(502).json({
          mailSent: false,
          error:
            mailRes.error ||
            'Email delivery failed. Please check your email address and try again.',
        });
        return;
      }

      res.json({
        requiresVerification: true,
        email,
        sessionId,
        expiresAt,
        cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
        mailSent: true,
        message: 'We’ve sent a 6-digit verification code to your email address.',
      });
      return;
    }

    const newUser = createRegisteredUserRecord({
      name,
      email,
      passwordHash,
      referralCodeInput,
      authProvider: 'email',
    });

    const token = signToken(newUser.id);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  });

  app.post('/api/auth/signup/verify', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const sessionId = String(req.body?.sessionId || '').trim();
    const code = String(req.body?.code || '').trim().replace(/\s+/g, '');
    if (!email || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Enter the 6-digit verification code sent to your email.' });
      return;
    }
    const nowMs = Date.now();
    const pendingList = store.db.pendingSignups || [];
    const pending = pendingList.find((p) => p.email.toLowerCase() === email);
    if (!pending) {
      res.status(400).json({ error: 'No pending verification found for this email. Please sign up again.' });
      return;
    }
    if (!sessionId || !pending.sessionId || !safeEqualStrings(pending.sessionId, sessionId)) {
      res.status(403).json({
        error: 'Verification session mismatch. Please restart registration.',
      });
      return;
    }
    if (nowMs > pending.expiresAt) {
      res.status(400).json({
        error: 'Verification code has expired. Please tap Resend Code to get a new one.',
        expired: true,
      });
      return;
    }
    if (pending.attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
      store.db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
      store.save();
      res.status(429).json({ error: 'Too many invalid attempts. Please register again.' });
      return;
    }

    const expectedHash = Buffer.from(pending.codeHash, 'hex');
    const providedHash = Buffer.from(hashVerificationCode(email, pending.sessionId, code), 'hex');
    if (
      expectedHash.length !== providedHash.length ||
      !crypto.timingSafeEqual(expectedHash, providedHash)
    ) {
      pending.attempts += 1;
      const remaining = OTP_MAX_VERIFY_ATTEMPTS - pending.attempts;
      if (remaining <= 0) {
        store.db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
        store.save();
        res.status(429).json({
          error: 'Too many invalid verification attempts. Please register again.',
          locked: true,
        });
        return;
      }
      store.save();
      res.status(400).json({
        error: `Incorrect verification code. Please check your email and try again (${remaining} attempt${remaining === 1 ? '' : 's'} left).`,
        remainingAttempts: remaining,
      });
      return;
    }

    if (store.db.users.some((u) => u.email.toLowerCase() === email)) {
      store.db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
      store.save();
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    store.db.pendingSignups = pendingList.filter((p) => p.email.toLowerCase() !== email);
    const newUser = createRegisteredUserRecord({
      name: pending.name,
      email: pending.email,
      passwordHash: pending.passwordHash,
      referralCodeInput: pending.referralCodeInput,
      authProvider: 'email',
      emailVerifiedAt: new Date().toISOString(),
    });

    const token = signToken(newUser.id);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  });

  app.post('/api/auth/signup/resend', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const sessionId = String(req.body?.sessionId || '').trim();
    if (!email) {
      res.status(400).json({ error: 'Email address is required' });
      return;
    }
    const pendingList = store.db.pendingSignups || [];
    const pending = pendingList.find((p) => p.email.toLowerCase() === email);
    if (!pending) {
      res.status(404).json({ error: 'No pending registration found. Please fill out the signup form again.' });
      return;
    }
    if (!sessionId || !pending.sessionId || !safeEqualStrings(pending.sessionId, sessionId)) {
      res.status(403).json({ error: 'Verification session mismatch. Please restart registration.' });
      return;
    }
    const nowMs = Date.now();
    if ((pending.resendCount || 0) >= OTP_MAX_RESENDS) {
      res.status(429).json({
        error: 'Resend limit reached for this session. Please restart registration.',
      });
      return;
    }
    if (pending.lastSentAt > 0 && nowMs - pending.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (nowMs - pending.lastSentAt)) / 1000);
      res.status(429).json({
        error: `Please wait ${waitSec}s before requesting another code.`,
        cooldownSeconds: waitSec,
      });
      return;
    }

    const code = generateSixDigitCode();
    const expiresAt = nowMs + OTP_EXPIRES_MS;
    // Invalidate previous code hash immediately
    pending.codeHash = hashVerificationCode(email, pending.sessionId, code);
    pending.expiresAt = expiresAt;
    pending.attempts = 0;
    pending.lastSentAt = nowMs;
    store.save();

    const mailRes = await sendVerificationCodeEmail({
      to: email,
      name: pending.name,
      code,
      expiresInMinutes: OTP_EXPIRES_IN_MINUTES,
      settings: store.db.settings,
    });

    if (!mailRes.delivered) {
      // Allow retry shortly after failed delivery without exposing a fake code
      pending.lastSentAt = nowMs - (OTP_RESEND_COOLDOWN_MS - 10_000);
      store.save();
      res.status(502).json({
        ok: false,
        mailSent: false,
        cooldownSeconds: 10,
        error:
          mailRes.error ||
          'Email delivery failed. Please verify your email address and try again.',
      });
      return;
    }

    pending.resendCount = (pending.resendCount || 0) + 1;
    store.save();

    res.json({
      ok: true,
      mailSent: true,
      expiresAt,
      cooldownSeconds: Math.round(OTP_RESEND_COOLDOWN_MS / 1000),
      message: 'We’ve sent a 6-digit verification code to your email address.',
    });
  });

  app.post('/api/auth/google', async (req, res) => {
    const settings = store.db.settings;
    if (!settings.googleAuthEnabled) {
      res.status(403).json({ error: 'Google Sign-In is currently disabled by Admin.' });
      return;
    }
    const expectedClientId = (settings.googleClientId || process.env.GOOGLE_CLIENT_ID || '').trim();
    if (!expectedClientId) {
      res.status(400).json({ error: 'Google Client ID is not configured yet.' });
      return;
    }
    const credential = String(req.body?.credential || '').trim();
    const referralCodeInput = String(req.body?.referralCode || '').trim().toUpperCase();
    if (!credential) {
      res.status(400).json({ error: 'Missing Google sign-in token' });
      return;
    }

    try {
      const verifyResp = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
      );
      if (!verifyResp.ok) {
        res.status(401).json({ error: 'Google sign-in token could not be verified' });
        return;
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
        res.status(401).json({ error: 'Google token verification failed or mismatched Client ID' });
        return;
      }

      const existing = store.db.users.find((u) => u.email.toLowerCase() === email);
      if (existing) {
        if (existing.status === 'suspended') {
          res.status(403).json({ error: 'This account is suspended. Reach out to support.' });
          return;
        }
        if (settings.maintenanceMode && existing.role !== 'admin') {
          res.status(503).json({ error: 'Maintenance mode is active. Only our team can sign in right now.' });
          return;
        }
        existing.lastLoginAt = new Date().toISOString();
        existing.emailVerified = true;
        if (!existing.avatarUrl && info.picture) {
          existing.avatarUrl = info.picture;
        }
        store.save();
        const token = signToken(existing.id);
        res.json({ token, user: toPublicUser(existing) });
        return;
      }

      if (settings.maintenanceMode) {
        res.status(503).json({ error: 'Registrations are paused during maintenance.' });
        return;
      }
      if (settings.allowNewSignups === false) {
        res.status(403).json({ error: 'New account registrations are currently paused.' });
        return;
      }

      const newUser = createRegisteredUserRecord({
        name: String(info.name || email.split('@')[0]).trim(),
        email,
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
        referralCodeInput,
        authProvider: 'google',
        avatarUrl: info.picture,
      });
      const token = signToken(newUser.id);
      res.status(201).json({ token, user: toPublicUser(newUser) });
    } catch (err) {
      console.error('Google tokeninfo verification error:', err);
      res.status(502).json({ error: 'Could not reach Google verification service. Try again.' });
    }
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    const user = resolveAuthedUser(req, res);
    if (!user) return;
    if (
      store.db.settings.requireEmailVerification !== false &&
      user.role !== 'admin' &&
      user.emailVerified === false
    ) {
      res.status(403).json({ error: 'Please verify your email address to access your account.' });
      return;
    }
    res.json({
      user: toPublicUser(user),
      maintenanceMode: Boolean(store.db.settings.maintenanceMode),
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  // --- USER DASHBOARD OVERVIEW & UNIFIED ORDERS ---
  app.get('/api/dashboard/overview', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const db = store.db;
    const smsOrders = db.smsOrders.filter((o) => o.userId === user.id);
    const boostingOrders = db.boostingOrders.filter((o) => o.userId === user.id);
    const vaultItems = db.vaultItems.filter((v) => v.userId === user.id);
    const transactions = db.transactions.filter((t) => t.userId === user.id).slice(0, 12);
    const notifications = db.notifications.filter(
      (n) => n.targetUserId === 'all' || n.targetUserId === user.id,
    );
    const unreadNotifications = notifications.filter((n) => !n.readBy.includes(user.id)).length;
    const referralsCount = db.users.filter((u) => u.referredBy === user.id).length;

    res.json({
      user: toPublicUser(user),
      stats: {
        activeSmsCount: smsOrders.filter((o) => o.status === 'waiting').length,
        totalSmsCount: smsOrders.length,
        activeBoostingCount: boostingOrders.filter(
          (o) => o.status === 'pending' || o.status === 'processing' || o.status === 'refilling',
        ).length,
        vaultCount: vaultItems.length,
        referralsCount,
        unreadNotifications,
      },
      recentTransactions: transactions,
      notifications: notifications.slice(0, 5),
      tutorials: db.tutorials.slice(0, 3),
    });
  });

  function expireTimedOutSmsOrders(): number {
    const now = Date.now();
    let expiredCount = 0;
    for (const order of store.db.smsOrders) {
      if (order.status !== 'waiting') continue;
      const expMs = new Date(order.expiresAt).getTime();
      if (!Number.isFinite(expMs) || now < expMs) continue;

      order.status = 'expired';
      expiredCount += 1;

      const user = store.db.users.find((u) => u.id === order.userId);
      if (user) {
        user.balance += order.price;
        const refundIso = new Date(now).toISOString();
        const refundTxId = makeId('tx');
        store.db.transactions.unshift({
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
        store.syncAccountingStatus(order.id, 'expired');
        store.recordAccountingEntry({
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
        store.db.notifications.unshift({
          id: makeId('ntf'),
          title: `SMS Session Expired (${order.serviceName})`,
          message: `15-minute OTP wait expired for ${order.phoneNumber}. ${store.db.settings.currencySymbol}${order.price.toLocaleString()} was automatically refunded to your wallet.`,
          type: 'info',
          targetUserId: user.id,
          readBy: [],
          createdAt: new Date(now).toISOString(),
        });
      }

      const poolItem = store.db.smsPool.find((p) => p.assignedOrderId === order.id);
      if (poolItem) {
        poolItem.used = false;
        poolItem.assignedOrderId = undefined;
      }

      if (order.provider === 'manesms' && order.providerActivationId) {
        const maneKey = (process.env.MANESMS_API_KEY || '').trim();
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
      store.save();
    }
    return expiredCount;
  }

  function applyManesmsOtpToOrder(
    order: (typeof store.db.smsOrders)[number],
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
      store.syncAccountingStatus(order.id, 'received');
      store.db.notifications.unshift({
        id: makeId('ntf'),
        title: `OTP Code Received (${order.serviceName})`,
        message: `Code ${code} arrived for ${order.phoneNumber}.`,
        type: 'success',
        targetUserId: order.userId,
        readBy: [],
        createdAt: new Date().toISOString(),
      });
      store.save();
    }
    return isNew;
  }

  function refundManesmsCancelledOrder(order: (typeof store.db.smsOrders)[number]): void {
    if (order.status !== 'waiting') return;
    order.status = 'cancelled';
    order.providerStatus = 'cancelled';
    order.lastProviderSyncAt = new Date().toISOString();
    const user = store.db.users.find((u) => u.id === order.userId);
    if (user) {
      user.balance += order.price;
      const cancelNow = new Date().toISOString();
      const cancelTxId = makeId('tx');
      store.db.transactions.unshift({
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
      store.syncAccountingStatus(order.id, 'cancelled');
      store.recordAccountingEntry({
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
    store.save();
  }

  async function syncManesmsWaitingOrders(userId?: string, forceOrderId?: string): Promise<void> {
    const apiKey = (process.env.MANESMS_API_KEY || '').trim();
    if (!apiKey) return;
    const now = Date.now();
    const targets = store.db.smsOrders.filter((o) => {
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
        const isNew = applyManesmsOtpToOrder(order, parsed.code, parsed.text);
        if (isNew && order.providerActivationId) {
          void callManesms(apiKey, { action: 'setStatus', id: order.providerActivationId, status: 6 });
        }
      } else if (parsed.state === 'cancelled') {
        refundManesmsCancelledOrder(order);
      }
    }
    if (targets.length > 0) {
      store.save();
    }
  }

  // --- MANESMS WEBHOOK READINESS & SIGNED INCOMING OTP RECEIVER ---
  const handleManesmsWebhookStatus = (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'suredeal-manesms-webhook',
      accepts: 'POST',
      signatureHeader: 'x-signature',
      algorithm: 'HMAC-SHA256',
      apiConfigured: Boolean((process.env.MANESMS_API_KEY || '').trim()),
      webhookConfigured: Boolean((process.env.MANESMS_WEBHOOK_SECRET || '').trim()),
    });
  };
  app.get('/api/webhooks/manesms', handleManesmsWebhookStatus);
  app.get('/api/sms/manesms/webhook', handleManesmsWebhookStatus);

  const handleManesmsWebhookPost = async (req: Request, res: Response) => {
    const webhookSecret = (process.env.MANESMS_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      res.status(503).json({ error: 'ManeSMS webhook secret not configured' });
      return;
    }
    const rawBuf = (req as unknown as { rawBody?: Buffer }).rawBody;
    const rawBody = rawBuf ? rawBuf.toString('utf8') : '';
    const sigHeader = String(
      req.headers['x-signature'] || req.headers['x-manesms-signature'] || '',
    );
    const sigValid = await verifyManesmsWebhookSignature(rawBody, sigHeader, webhookSecret);
    if (!sigValid) {
      res.status(401).json({ error: 'Invalid ManeSMS webhook signature' });
      return;
    }
    let payload: Record<string, unknown> = {};
    try {
      payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      res.status(400).json({ error: 'Invalid JSON payload' });
      return;
    }
    const eventName = String(payload.event || '').trim().toLowerCase();
    const activationId = String(payload.activationId ?? payload.id ?? '').trim();
    const code = String(payload.code ?? '').trim();
    const smsText = String(payload.text ?? code).trim();

    if (!activationId) {
      res.json({ ok: true, matched: false });
      return;
    }
    const order = store.db.smsOrders.find(
      (o) => o.provider === 'manesms' && o.providerActivationId === activationId,
    );
    if (!order) {
      res.json({ ok: true, matched: false });
      return;
    }
    if (eventName === 'sms_received' || Boolean(code)) {
      const isNew = applyManesmsOtpToOrder(order, code, smsText);
      const apiKey = (process.env.MANESMS_API_KEY || '').trim();
      if (isNew && apiKey) {
        void callManesms(apiKey, { action: 'setStatus', id: activationId, status: 6 });
      }
      res.json({ ok: true, matched: true, delivered: isNew });
      return;
    }
    if (eventName.includes('cancel') || eventName.includes('expire')) {
      refundManesmsCancelledOrder(order);
      res.json({ ok: true, matched: true, cancelled: true });
      return;
    }
    res.json({ ok: true, matched: true });
  };
  app.post('/api/webhooks/manesms', handleManesmsWebhookPost);
  app.post('/api/sms/manesms/webhook', handleManesmsWebhookPost);

  const expiryInterval = setInterval(() => {
    expireTimedOutSmsOrders();
  }, 15_000);
  expiryInterval.unref();

  app.get('/api/orders/all', requireAuth, (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const userId = req.currentUser!.id;
    res.json({
      vaultItems: store.db.vaultItems.filter((v) => v.userId === userId),
      smsOrders: store.db.smsOrders.filter((s) => s.userId === userId),
      boostingOrders: store.db.boostingOrders.filter((b) => b.userId === userId),
      balance: req.currentUser!.balance,
    });
  });

  // --- SMS VERIFICATION ---
  app.get('/api/sms/catalog', requireAuth, (_req, res) => {
    res.json({
      countries: store.db.smsCountries.filter((c) => c.active),
      services: store.db.smsServices.filter((s) => s.active),
      pricing: resolveManesmsPricingConfig(store.db.settings),
      providerConfigured: Boolean((process.env.MANESMS_API_KEY || '').trim()),
    });
  });

  // Full ManeSMS live catalog (all 197+ countries & 989+ services, cached 10 min for low-network speed)
  app.get('/api/sms/provider/catalog', requireAuth, async (_req, res) => {
    const apiKey = (process.env.MANESMS_API_KEY || '').trim();
    const pricing = resolveManesmsPricingConfig(store.db.settings);
    if (!apiKey) {
      res.json({
        configured: false,
        countries: [],
        services: [],
        pricing,
      });
      return;
    }
    const now = Date.now();
    if (
      maneCatalogCacheNode &&
      now - maneCatalogCacheNode.at < 10 * 60 * 1000 &&
      maneCatalogCacheNode.countries.length > 0 &&
      maneCatalogCacheNode.services.length > 0
    ) {
      res.json({
        configured: true,
        cached: true,
        countries: maneCatalogCacheNode.countries,
        services: maneCatalogCacheNode.services,
        pricing,
      });
      return;
    }
    const [cntRes, svcRes] = await Promise.all([
      callManesms(apiKey, { action: 'getCountries' }, 12_000),
      callManesms(apiKey, { action: 'getServicesList' }, 12_000),
    ]);
    const countries = parseManesmsCountries(cntRes.text);
    const services = parseManesmsServices(svcRes.text);
    if (countries.length > 0 && services.length > 0) {
      maneCatalogCacheNode = { at: now, countries, services };
    }
    res.json({
      configured: true,
      cached: false,
      countries,
      services,
      pricing,
    });
  });

  // Full ManeSMS live price tiers via getPricesV2 (fallback to getPrices)
  app.get('/api/sms/provider/prices', requireAuth, async (req, res) => {
    const apiKey = (process.env.MANESMS_API_KEY || '').trim();
    const country = String(req.query?.country || '').trim();
    const service = String(req.query?.service || '').trim();
    const pricing = resolveManesmsPricingConfig(store.db.settings);
    if (!apiKey) {
      res.status(503).json({ error: 'Live SMS provider is not configured on the server.' });
      return;
    }
    if (!country || !service) {
      res.status(400).json({ error: 'Country and service are required.' });
      return;
    }
    if (!/^[a-zA-Z0-9_-]{1,24}$/.test(service) || !/^[a-zA-Z0-9]{1,8}$/.test(country)) {
      res.status(400).json({ error: 'Invalid country or service code.' });
      return;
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
    res.json({
      country,
      service,
      tiers: parsedV2.tiers,
      saleAveragePriceUsd: parsedV2.saleAveragePriceUsd,
      pricing,
    });
  });

  app.get('/api/sms/orders', requireAuth, async (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    await syncManesmsWaitingOrders(req.currentUser!.id);
    const orders = store.db.smsOrders.filter((o) => o.userId === req.currentUser!.id);
    res.json({ orders, balance: req.currentUser!.balance });
  });

  app.post('/api/sms/rent', requireAuth, async (req: AuthedRequest, res) => {
    if (store.db.settings.enableSmsService === false) {
      res.status(403).json({ error: 'Virtual SMS verification is temporarily paused.' });
      return;
    }
    const user = req.currentUser!;
    const promoCodeStr = String(req.body?.promoCode || '').trim().toUpperCase();

    // Direct live ManeSMS tier rental (all 197+ countries, 989+ services, exact fixedPrice tier)
    if (req.body?.provider === 'manesms' && req.body?.serviceCode && req.body?.countryId) {
      const apiKey = (process.env.MANESMS_API_KEY || '').trim();
      if (!apiKey) {
        res.status(503).json({ error: 'Live SMS provider is not configured on the server.' });
        return;
      }
      const serviceCode = String(req.body.serviceCode || '').trim();
      const serviceName = String(req.body.serviceName || serviceCode).trim().slice(0, 80);
      const countryCode = String(req.body.countryId || '').trim();
      const countryName = String(req.body.countryName || countryCode).trim().slice(0, 80);
      const tierUsdPrice = Number(req.body.tierUsdPrice || 0);
      const fixedPrice = Boolean(req.body.fixedPrice && tierUsdPrice > 0);
      if (!/^[a-zA-Z0-9_-]{1,24}$/.test(serviceCode) || !/^[a-zA-Z0-9]{1,8}$/.test(countryCode)) {
        res.status(400).json({ error: 'Invalid service or country selection.' });
        return;
      }
      if (!Number.isFinite(tierUsdPrice) || tierUsdPrice <= 0) {
        res.status(400).json({ error: 'Please select a valid price tier.' });
        return;
      }

      const pricing = resolveManesmsPricingConfig(store.db.settings);
      const baseNgn = convertManesmsUsdToNgn(tierUsdPrice, pricing);
      const smsFlash = applyFlashSaleDiscount(baseNgn, store.db.settings, 'sms');
      const salePrice = smsFlash.active ? Math.max(pricing.minPriceNgn, smsFlash.finalAmount) : baseNgn;
      let price = salePrice;
      let appliedPromo: PromoCode | undefined;
      if (promoCodeStr) {
        if (store.db.settings.allowPromoCodes === false) {
          res.status(403).json({ error: 'Promo codes are currently disabled.' });
          return;
        }
        appliedPromo = store.db.promoCodes.find(
          (p) => p.active && p.code.toUpperCase() === promoCodeStr && p.uses < p.maxUses,
        );
        if (!appliedPromo) {
          res.status(400).json({ error: 'Coupon code is invalid or expired' });
          return;
        }
        price =
          appliedPromo.discountType === 'percent'
            ? Math.max(50, Math.round(salePrice * (1 - appliedPromo.value / 100)))
            : Math.max(50, salePrice - appliedPromo.value);
      }
      if (user.balance < price) {
        res.status(400).json({
          error: `Insufficient wallet balance. You need ${store.db.settings.currencySymbol}${price.toLocaleString()}.`,
        });
        return;
      }

      const rentRes = await rentManesmsNumber(apiKey, serviceCode, countryCode, {
        maxPriceUsd: tierUsdPrice,
        fixedPrice,
      });
      if (!rentRes.ok) {
        res
          .status(rentRes.raw.includes('NO_NUMBERS') ? 404 : rentRes.raw.includes('PRICE_CHANGED') ? 409 : 502)
          .json({ error: rentRes.error });
        return;
      }

      const now = Date.now();
      const orderId = makeId('sms');
      user.balance -= price;
      if (appliedPromo) appliedPromo.uses += 1;
      const smsExpiryMins = Math.max(5, Math.min(120, Number(store.db.settings.smsOrderExpiryMinutes ?? 15)));
      const order: (typeof store.db.smsOrders)[number] = {
        id: orderId,
        userId: user.id,
        userEmail: user.email,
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
      store.db.smsOrders.unshift(order);
      const smsTxId = makeId('tx');
      const smsNowIso = new Date(now).toISOString();
      const descSuffix = `ManeSMS Live${appliedPromo ? ` · ${appliedPromo.code}` : ''}`;
      store.db.transactions.unshift({
        id: smsTxId,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        type: 'purchase',
        amount: price,
        status: 'completed',
        description: `SMS Rental: ${serviceName} (${countryName}) [${descSuffix}]`,
        createdAt: smsNowIso,
      });
      store.recordAccountingEntry({
        kind: 'order',
        sourceId: order.id,
        category: 'SMS Verification',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        title: `${serviceName} (${countryName})`,
        detail: `Number: ${rentRes.data.phoneNumber} · ${descSuffix}`,
        amount: price,
        status: order.status,
        createdAt: smsNowIso,
      });
      store.recordAccountingEntry({
        kind: 'transaction',
        sourceId: smsTxId,
        category: 'purchase',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        title: 'SMS RENTAL',
        detail: `SMS Rental: ${serviceName} (${countryName}) [${descSuffix}]`,
        amount: price,
        status: 'completed',
        createdAt: smsNowIso,
      });
      store.addAdminAlert(
        'New SMS Number Rented',
        `${user.email} rented ${serviceName} (${countryName}) · ${rentRes.data.phoneNumber}`,
        'order',
      );
      store.save();
      res.status(201).json({ order, balance: user.balance });
      return;
    }

    const serviceId = String(req.body?.serviceId || '');
    const countryId = String(req.body?.countryId || '');
    const tier = req.body?.tier === 'alternate' ? 'alternate' : 'prime';

    const service = store.db.smsServices.find((s) => s.id === serviceId && s.active);
    const country = store.db.smsCountries.find((c) => c.id === countryId && c.active);
    if (!service || !country) {
      res.status(404).json({ error: 'Selected SMS service or country is unavailable' });
      return;
    }

    const basePrice = Math.round(service.basePrice * country.multiplier);
    const altMode = store.db.settings.smsAlternateMode === 'markup' ? 'markup' : 'discount';
    const rawAltPct = Math.max(0, Number(store.db.settings.smsAlternateDiscountPct ?? 15));
    const altPct = Math.min(altMode === 'markup' ? 500 : 90, rawAltPct);
    const tierPrice =
      tier === 'alternate'
        ? altMode === 'markup'
          ? Math.max(50, Math.round(basePrice * (1 + altPct / 100)))
          : Math.max(50, Math.round(basePrice * (1 - altPct / 100)))
        : basePrice;
    const smsFlash = applyFlashSaleDiscount(tierPrice, store.db.settings, 'sms');
    const saleTierPrice = smsFlash.active ? Math.max(50, smsFlash.finalAmount) : tierPrice;

    let price = saleTierPrice;
    let appliedPromo: PromoCode | undefined;
    if (promoCodeStr) {
      if (store.db.settings.allowPromoCodes === false) {
        res.status(403).json({ error: 'Promo codes are currently disabled.' });
        return;
      }
      appliedPromo = store.db.promoCodes.find(
        (p) => p.active && p.code.toUpperCase() === promoCodeStr && p.uses < p.maxUses,
      );
      if (!appliedPromo) {
        res.status(400).json({ error: 'Coupon code is invalid or expired' });
        return;
      }
      if (appliedPromo.discountType === 'percent') {
        price = Math.max(50, Math.round(saleTierPrice * (1 - appliedPromo.value / 100)));
      } else {
        price = Math.max(50, saleTierPrice - appliedPromo.value);
      }
    }

    if (user.balance < price) {
      res.status(400).json({
        error: `Insufficient wallet balance. You need ${store.db.settings.currencySymbol}${price.toLocaleString()}.`,
      });
      return;
    }

    const poolMatch = store.db.smsPool.find(
      (p) =>
        !p.used &&
        p.countryId === country.id &&
        (!p.serviceId || p.serviceId === service.id),
    );

    const maneKey = (process.env.MANESMS_API_KEY || '').trim();
    let phoneNumber = poolMatch ? poolMatch.phoneNumber : 'Awaiting number';
    let provider: 'manesms' | 'pool' | undefined = poolMatch ? 'pool' : undefined;
    let providerActivationId: string | undefined;
    let providerCostUsd: number | undefined;
    let providerStatus: string | undefined;

    if (!poolMatch && maneKey) {
      const svcCode = resolveManesmsServiceCode(service);
      const cntCode = resolveManesmsCountry(country);
      if (!svcCode) {
        res.status(400).json({
          error: `Service "${service.name}" is not mapped to an SMS provider code yet.`,
        });
        return;
      }
      if (!cntCode) {
        res.status(400).json({
          error: `Country "${country.name}" is missing a valid ISO code for the SMS provider.`,
        });
        return;
      }
      const rentRes = await rentManesmsNumber(maneKey, svcCode, cntCode);
      if (!rentRes.ok) {
        res.status(rentRes.raw.includes('NO_NUMBERS') ? 404 : 502).json({ error: rentRes.error });
        return;
      }
      phoneNumber = rentRes.data.phoneNumber;
      provider = 'manesms';
      providerActivationId = rentRes.data.activationId;
      providerCostUsd = rentRes.data.costUsd || undefined;
      providerStatus = 'waiting';
    }

    const now = Date.now();
    const orderId = makeId('sms');

    user.balance -= price;
    if (service.stock > 0) service.stock -= 1;
    if (appliedPromo) appliedPromo.uses += 1;

    const tierLabel =
      tier === 'alternate'
        ? store.db.settings.smsAlternateLabel || 'Alternate'
        : store.db.settings.smsPrimeLabel || 'Prime';

    const smsExpiryMins = Math.max(5, Math.min(120, Number(store.db.settings.smsOrderExpiryMinutes ?? 15)));
    const order: (typeof store.db.smsOrders)[number] = {
      id: orderId,
      userId: user.id,
      userEmail: user.email,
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

    store.db.smsOrders.unshift(order);
    const smsTxId = makeId('tx');
    const smsNowIso = new Date(now).toISOString();
    const descSuffix = `${tierLabel}${appliedPromo ? ` · ${appliedPromo.code}` : ''}`;
    store.db.transactions.unshift({
      id: smsTxId,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      type: 'purchase',
      amount: price,
      status: 'completed',
      description: `SMS Rental: ${service.name} (${country.name}) [${descSuffix}]`,
      createdAt: smsNowIso,
    });
    store.recordAccountingEntry({
      kind: 'order',
      sourceId: order.id,
      category: 'SMS Verification',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: `${service.name} (${country.name})`,
      detail: `Number: ${phoneNumber} · ${descSuffix}`,
      amount: price,
      status: order.status,
      createdAt: smsNowIso,
    });
    store.recordAccountingEntry({
      kind: 'transaction',
      sourceId: smsTxId,
      category: 'purchase',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: 'SMS RENTAL',
      detail: `SMS Rental: ${service.name} (${country.name}) [${descSuffix}]`,
      amount: price,
      status: 'completed',
      createdAt: smsNowIso,
    });
    store.addAdminAlert(
      'New SMS Number Rented',
      `${user.email} rented ${service.name} (${country.name} · ${tierLabel}) · ${phoneNumber}`,
      'order',
    );
    store.save();

    void dispatchAdminPhoneAlert({
      eventType: 'new_order',
      message: `[${store.db.settings.siteName}] New SMS Order: ${user.email} rented ${service.name} (${country.name}) for ${store.db.settings.currencySymbol}${price.toLocaleString()}`,
    });

    res.status(201).json({ order, balance: user.balance });
  });

  app.post('/api/sms/orders/:id/check-otp', requireAuth, async (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const user = req.currentUser!;
    const order = store.db.smsOrders.find((o) => o.id === req.params.id && o.userId === user.id);
    if (!order) {
      res.status(404).json({ error: 'SMS order not found' });
      return;
    }
    if (order.status === 'waiting' && order.provider === 'manesms' && order.providerActivationId) {
      await syncManesmsWaitingOrders(user.id, order.id);
    }
    if (order.status === 'cancelled') {
      res.status(400).json({ error: 'This number was already cancelled and refunded.' });
      return;
    }
    res.json({ order, balance: user.balance });
  });

  app.post('/api/sms/orders/:id/request-another', requireAuth, async (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const user = req.currentUser!;
    const order = store.db.smsOrders.find((o) => o.id === req.params.id && o.userId === user.id);
    if (!order) {
      res.status(404).json({ error: 'SMS order not found' });
      return;
    }
    if (order.status === 'cancelled' || order.status === 'expired') {
      res.status(400).json({ error: 'Cannot request another code on a closed or expired number' });
      return;
    }
    if (order.status === 'received' || Boolean(order.otpCode)) {
      res.status(400).json({
        error: 'Code already received for this number. You cannot request another code.',
      });
      return;
    }
    if (order.provider === 'manesms' && order.providerActivationId) {
      const maneKey = (process.env.MANESMS_API_KEY || '').trim();
      if (maneKey) {
        const retryRes = await callManesms(maneKey, {
          action: 'setStatus',
          id: order.providerActivationId,
          status: 3,
        });
        if (retryRes.text.toUpperCase().includes('NO_ACTIVATION')) {
          refundManesmsCancelledOrder(order);
          res.status(400).json({ error: 'Activation expired on provider and has been refunded.' });
          return;
        }
      }
    }
    order.status = 'waiting';
    order.otpCode = undefined;
    order.smsText = 'Waiting for another OTP code.';
    order.expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    store.addAdminAlert(
      'SMS New OTP Requested',
      `${user.email} requested another OTP for ${order.serviceName} (${order.phoneNumber})`,
      'order',
    );
    store.save();
    res.json({ order });
  });

  app.post('/api/sms/orders/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const user = req.currentUser!;
    const order = store.db.smsOrders.find((o) => o.id === req.params.id && o.userId === user.id);
    if (!order) {
      res.status(404).json({ error: 'SMS order not found' });
      return;
    }
    if (order.status === 'expired') {
      res.json({ order, balance: user.balance });
      return;
    }
    if (order.status !== 'waiting') {
      res.status(400).json({ error: 'Only waiting orders without an OTP can be cancelled for refund' });
      return;
    }
    if (order.provider === 'manesms' && order.providerActivationId) {
      const maneKey = (process.env.MANESMS_API_KEY || '').trim();
      if (maneKey) {
        const cancelRes = await callManesms(maneKey, {
          action: 'setStatus',
          id: order.providerActivationId,
          status: 8,
        });
        if (cancelRes.text.toUpperCase().includes('EARLY_CANCEL_DENIED')) {
          res.status(400).json({ error: translateManesmsError(cancelRes.text) });
          return;
        }
        order.providerStatus = 'cancelled';
      }
    }
    order.status = 'cancelled';
    user.balance += order.price;
    const poolItem = store.db.smsPool.find((p) => p.assignedOrderId === order.id);
    if (poolItem) {
      poolItem.used = false;
      poolItem.assignedOrderId = undefined;
    }
    const cancelNow = new Date().toISOString();
    const cancelTxId = makeId('tx');
    store.db.transactions.unshift({
      id: cancelTxId,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      type: 'refund',
      amount: order.price,
      status: 'completed',
      description: `Instant SMS Refund: ${order.serviceName} (${order.phoneNumber})`,
      createdAt: cancelNow,
    });
    store.syncAccountingStatus(order.id, 'cancelled');
    store.recordAccountingEntry({
      kind: 'transaction',
      sourceId: cancelTxId,
      category: 'refund',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: 'SMS CANCEL REFUND',
      detail: `Instant SMS Refund: ${order.serviceName} (${order.phoneNumber})`,
      amount: order.price,
      status: 'completed',
      createdAt: cancelNow,
    });
    store.save();
    res.json({ order, balance: user.balance });
  });

  // --- SOCIAL BOOSTING ---
  app.get('/api/boosting/catalog', requireAuth, (_req, res) => {
    res.json({
      services: store.db.boostingServices.filter((s) => s.active),
    });
  });

  app.get('/api/boosting/orders', requireAuth, (req: AuthedRequest, res) => {
    const orders = store.db.boostingOrders.filter((o) => o.userId === req.currentUser!.id);
    res.json({ orders });
  });

  app.post('/api/boosting/order', requireAuth, (req: AuthedRequest, res) => {
    if (store.db.settings.enableBoostingService === false) {
      res.status(403).json({ error: 'Social boosting orders are temporarily paused.' });
      return;
    }
    const user = req.currentUser!;
    const serviceId = String(req.body?.serviceId || '');
    const targetUrl = String(req.body?.targetUrl || '').trim();
    const quantity = Number(req.body?.quantity || 0);

    const service = store.db.boostingServices.find((s) => s.id === serviceId && s.active);
    if (!service) {
      res.status(404).json({ error: 'Boosting service not found' });
      return;
    }
    if (!targetUrl || targetUrl.length < 4) {
      res.status(400).json({ error: 'Please enter a valid profile or post link' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity < service.minQty || quantity > service.maxQty) {
      res.status(400).json({
        error: `Quantity must be between ${service.minQty.toLocaleString()} and ${service.maxQty.toLocaleString()}`,
      });
      return;
    }

    const rawBoostAmount = Math.max(10, Math.round((service.ratePer1k * quantity) / 1000));
    const boostFlash = applyFlashSaleDiscount(rawBoostAmount, store.db.settings, 'boosting');
    const amount = boostFlash.active ? Math.max(10, boostFlash.finalAmount) : rawBoostAmount;
    if (user.balance < amount) {
      res.status(400).json({
        error: `Insufficient wallet balance. Campaign costs ${store.db.settings.currencySymbol}${amount.toLocaleString()}.`,
      });
      return;
    }

    const now = new Date().toISOString();
    user.balance -= amount;

    const order: (typeof store.db.boostingOrders)[number] = {
      id: makeId('bsto'),
      userId: user.id,
      userEmail: user.email,
      serviceId: service.id,
      serviceName: service.name,
      platform: service.platform,
      targetUrl,
      quantity,
      amount,
      status: 'pending',
      startCount: Math.floor(120 + Math.random() * 1400),
      remains: quantity,
      createdAt: now,
      updatedAt: now,
    };

    store.db.boostingOrders.unshift(order);
    const boostTxId = makeId('tx');
    store.db.transactions.unshift({
      id: boostTxId,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      type: 'purchase',
      amount,
      status: 'completed',
      description: `Social Boost: ${service.platform} · ${quantity.toLocaleString()} qty`,
      createdAt: now,
    });
    store.recordAccountingEntry({
      kind: 'order',
      sourceId: order.id,
      category: 'Social Boosting',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: `${service.platform} · ${service.name}`,
      detail: `Qty: ${quantity.toLocaleString()} · Link: ${targetUrl}`,
      amount,
      status: order.status,
      createdAt: now,
    });
    store.recordAccountingEntry({
      kind: 'transaction',
      sourceId: boostTxId,
      category: 'purchase',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: 'SOCIAL BOOST',
      detail: `Social Boost: ${service.platform} · ${quantity.toLocaleString()} qty`,
      amount,
      status: 'completed',
      createdAt: now,
    });
    store.addAdminAlert(
      'New Boosting Order',
      `${user.name} (${user.email}) · ${service.platform} ${service.name} · Qty: ${quantity.toLocaleString()} · Link: ${targetUrl} · ${store.db.settings.currencySymbol}${amount.toLocaleString()}`,
      'order',
    );
    store.db.emailLogs.unshift({
      id: makeId('eml'),
      to: store.db.settings.supportEmail || 'chibuikeexcellent592@gmail.com',
      subject: `New Boosting Purchase #${order.id} — ${service.platform} ${service.name}`,
      body: `User: ${user.name} (${user.email})\nPlatform: ${service.platform}\nPackage: ${service.name}\nTarget Link: ${targetUrl}\nQuantity: ${quantity.toLocaleString()}\nAmount Paid: ${store.db.settings.currencySymbol}${amount.toLocaleString()}\nTime: ${now}`,
      sentBy: user.email,
      createdAt: now,
    });
    store.save();

    void dispatchAdminPhoneAlert({
      eventType: 'new_order',
      message: `[${store.db.settings.siteName}] BOOSTING ORDER #${order.id}\nUser: ${user.name} (${user.email})\nPlatform: ${service.platform}\nPackage: ${service.name}\nQuantity: ${quantity.toLocaleString()}\nLink: ${targetUrl}\nPaid: ${store.db.settings.currencySymbol}${amount.toLocaleString()}`,
    });

    res.status(201).json({ order, balance: user.balance });
  });

  app.post('/api/boosting/orders/:id/refill', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const order = store.db.boostingOrders.find((o) => o.id === req.params.id && o.userId === user.id);
    if (!order) {
      res.status(404).json({ error: 'Boosting order not found' });
      return;
    }
    if (order.status !== 'completed') {
      res.status(400).json({ error: 'Refill can only be requested on completed orders' });
      return;
    }
    order.status = 'refilling';
    order.updatedAt = new Date().toISOString();
    store.addAdminAlert('Refill Requested', `${user.email} requested refill for ${order.id}`, 'order');
    store.save();
    res.json({ order });
  });

  // --- MARKETPLACE & VAULT ---
  app.get('/api/marketplace/listings', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      categories: store.db.marketplaceCategories,
      listings: store.db.marketplaceListings.filter((l) => l.active),
      vault: store.db.vaultItems.filter((v) => v.userId === req.currentUser!.id),
      defaultBuyWarning: store.db.settings.defaultBuyWarning,
    });
  });

  app.post('/api/marketplace/purchase', requireAuth, (req: AuthedRequest, res) => {
    if (store.db.settings.enableMarketplace === false) {
      res.status(403).json({ error: 'Marketplace purchases are temporarily paused.' });
      return;
    }
    const user = req.currentUser!;
    const listingId = String(req.body?.listingId || '');
    const rawQty = Number(req.body?.quantity ?? 1);
    const quantity = Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;
    const promoCodeStr = String(req.body?.promoCode || '').trim().toUpperCase();
    const listing = store.db.marketplaceListings.find((l) => l.id === listingId && l.active);
    if (!listing) {
      res.status(404).json({ error: 'Marketplace listing not found' });
      return;
    }
    if (quantity < 1) {
      res.status(400).json({ error: 'Quantity must be at least 1' });
      return;
    }
    const availableStock =
      listing.stockKeys && listing.stockKeys.length > 0 ? listing.stockKeys.length : listing.stock;
    if (availableStock <= 0) {
      res.status(400).json({ error: 'This product is currently out of stock' });
      return;
    }
    if (quantity > availableStock) {
      res.status(400).json({
        error: `Only ${availableStock} unit${availableStock === 1 ? '' : 's'} available in stock`,
      });
      return;
    }

    const rawTotal = listing.price * quantity;
    const mktFlash = applyFlashSaleDiscount(rawTotal, store.db.settings, 'marketplace');
    const baseTotal = mktFlash.active ? mktFlash.finalAmount : rawTotal;
    let finalTotal = baseTotal;
    let appliedPromo: PromoCode | undefined;
    if (promoCodeStr) {
      if (store.db.settings.allowPromoCodes === false) {
        res.status(403).json({ error: 'Promo codes are currently disabled.' });
        return;
      }
      appliedPromo = store.db.promoCodes.find(
        (p) => p.active && p.code.toUpperCase() === promoCodeStr && p.uses < p.maxUses,
      );
      if (!appliedPromo) {
        res.status(400).json({ error: 'Promo code is invalid or expired' });
        return;
      }
      if (appliedPromo.discountType === 'percent') {
        finalTotal = Math.max(0, Math.round(baseTotal * (1 - appliedPromo.value / 100)));
      } else {
        finalTotal = Math.max(0, baseTotal - appliedPromo.value);
      }
    }

    if (user.balance < finalTotal) {
      res.status(400).json({
        error: `Insufficient wallet balance. Need ${store.db.settings.currencySymbol}${finalTotal.toLocaleString()}.`,
      });
      return;
    }

    const now = new Date().toISOString();
    user.balance -= finalTotal;
    const hadStockKeys = Boolean(listing.stockKeys && listing.stockKeys.length > 0);
    const createdVaultItems: (typeof store.db.vaultItems)[number][] = [];
    const perUnitPaid = quantity === 1 ? finalTotal : Math.round(finalTotal / quantity);

    for (let i = 0; i < quantity; i++) {
      let deliveredCredential = '';
      if (hadStockKeys && listing.stockKeys.length > 0) {
        deliveredCredential = listing.stockKeys.shift()!;
      } else {
        deliveredCredential = buildCredentialFromTemplate(listing.credentialTemplate);
      }
      const itemPrice =
        i === quantity - 1 ? Math.max(0, finalTotal - perUnitPaid * (quantity - 1)) : perUnitPaid;
      createdVaultItems.push({
        id: makeId('vlt'),
        userId: user.id,
        sourceType: 'marketplace',
        sourceId: listing.id,
        title: quantity > 1 ? `${listing.title} (${i + 1}/${quantity})` : listing.title,
        category: listing.category,
        price: itemPrice,
        deliveredCredential,
        deliveryType: listing.deliveryType,
        buyWarningShown: (listing.buyWarning || '').trim(),
        buyWarningLevel:
          listing.buyWarningLevel || store.db.settings.defaultBuyWarningLevel || 'serious',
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
      store.db.vaultItems.unshift(createdVaultItems[i]);
      store.recordAccountingEntry({
        kind: 'order',
        sourceId: createdVaultItems[i].id,
        category: 'Marketplace',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        title: createdVaultItems[i].title,
        detail: `${listing.category} · ${listing.deliveryType}`,
        amount: createdVaultItems[i].price,
        status: 'delivered',
        createdAt: now,
      });
    }
    const mktTxId = makeId('tx');
    store.db.transactions.unshift({
      id: mktTxId,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      type: 'purchase',
      amount: finalTotal,
      status: 'completed',
      description: `Marketplace Order: ${listing.title}${quantity > 1 ? ` × ${quantity}` : ''}${appliedPromo ? ` (${appliedPromo.code})` : ''}`,
      createdAt: now,
    });
    store.recordAccountingEntry({
      kind: 'transaction',
      sourceId: mktTxId,
      category: 'purchase',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: 'MARKETPLACE PURCHASE',
      detail: `Marketplace Order: ${listing.title}${quantity > 1 ? ` × ${quantity}` : ''}${appliedPromo ? ` (${appliedPromo.code})` : ''}`,
      amount: finalTotal,
      status: 'completed',
      createdAt: now,
    });
    store.addAdminAlert(
      'Marketplace Asset Sold',
      `${user.email} purchased ${quantity}× ${listing.title} for ${store.db.settings.currencySymbol}${finalTotal.toLocaleString()}`,
      'order',
    );
    store.save();

    void dispatchAdminPhoneAlert({
      eventType: 'new_order',
      message: `[${store.db.settings.siteName}] New Marketplace Order: ${user.email} bought ${quantity}× ${listing.title} for ${store.db.settings.currencySymbol}${finalTotal.toLocaleString()}`,
    });

    res.status(201).json({
      vaultItem: createdVaultItems[0],
      vaultItems: createdVaultItems,
      quantity,
      totalPaid: finalTotal,
      listing,
      balance: user.balance,
    });
  });

  // --- CUSTOM STOREFRONT SECTIONS ---
  app.get('/api/sections/:id', requireAuth, (req: AuthedRequest, res) => {
    const section = store.db.customSections.find((s) => s.id === req.params.id && s.active);
    if (!section) {
      res.status(404).json({ error: 'Section not found' });
      return;
    }
    res.json({
      section: {
        ...section,
        products: section.products.filter((p) => p.active),
      },
    });
  });

  app.post('/api/sections/purchase', requireAuth, (req: AuthedRequest, res) => {
    if (store.db.settings.enableMarketplace === false) {
      res.status(403).json({ error: 'Marketplace purchases are temporarily paused.' });
      return;
    }
    const user = req.currentUser!;
    const sectionId = String(req.body?.sectionId || '');
    const productId = String(req.body?.productId || '');
    const rawQty = Number(req.body?.quantity ?? 1);
    const quantity = Number.isFinite(rawQty) ? Math.floor(rawQty) : 0;

    const section = store.db.customSections.find((s) => s.id === sectionId && s.active);
    const product = section?.products.find((p) => p.id === productId && p.active);
    if (!section || !product) {
      res.status(404).json({ error: 'Product not found in section' });
      return;
    }
    if (quantity < 1) {
      res.status(400).json({ error: 'Quantity must be at least 1' });
      return;
    }
    if (product.stock <= 0) {
      res.status(400).json({ error: 'Out of stock' });
      return;
    }
    if (quantity > product.stock) {
      res.status(400).json({
        error: `Only ${product.stock} unit${product.stock === 1 ? '' : 's'} available in stock`,
      });
      return;
    }
    const rawSectionPrice = product.price * quantity;
    const secFlash = applyFlashSaleDiscount(rawSectionPrice, store.db.settings, 'marketplace');
    const totalPrice = secFlash.active ? secFlash.finalAmount : rawSectionPrice;
    if (user.balance < totalPrice) {
      res.status(400).json({
        error: `Insufficient wallet balance. Need ${store.db.settings.currencySymbol}${totalPrice.toLocaleString()}.`,
      });
      return;
    }

    const now = new Date().toISOString();
    user.balance -= totalPrice;
    product.stock -= quantity;

    const secUnitPaid = quantity === 1 ? totalPrice : Math.round(totalPrice / quantity);
    const createdVaultItems: (typeof store.db.vaultItems)[number][] = [];
    for (let i = 0; i < quantity; i++) {
      const itemPrice =
        i === quantity - 1 ? Math.max(0, totalPrice - secUnitPaid * (quantity - 1)) : secUnitPaid;
      createdVaultItems.push({
        id: makeId('vlt'),
        userId: user.id,
        sourceType: 'section',
        sourceId: product.id,
        title: quantity > 1 ? `${product.title} (${i + 1}/${quantity})` : product.title,
        category: section.name,
        price: itemPrice,
        deliveredCredential: buildCredentialFromTemplate(product.credentialTemplate),
        deliveryType: 'Vault Delivery',
        buyWarningShown: (product.buyWarning || '').trim(),
        buyWarningLevel:
          product.buyWarningLevel ||
          section.defaultBuyWarningLevel ||
          store.db.settings.defaultBuyWarningLevel ||
          'serious',
        createdAt: now,
      });
    }

    for (let i = createdVaultItems.length - 1; i >= 0; i--) {
      store.db.vaultItems.unshift(createdVaultItems[i]);
      store.recordAccountingEntry({
        kind: 'order',
        sourceId: createdVaultItems[i].id,
        category: 'Custom Section',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        title: createdVaultItems[i].title,
        detail: `${section.name} · Vault Delivery`,
        amount: createdVaultItems[i].price,
        status: 'delivered',
        createdAt: now,
      });
    }
    const secTxId = makeId('tx');
    store.db.transactions.unshift({
      id: secTxId,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      type: 'purchase',
      amount: totalPrice,
      status: 'completed',
      description: `${section.name}: ${product.title}${quantity > 1 ? ` × ${quantity}` : ''}`,
      createdAt: now,
    });
    store.recordAccountingEntry({
      kind: 'transaction',
      sourceId: secTxId,
      category: 'purchase',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: 'SECTION PURCHASE',
      detail: `${section.name}: ${product.title}${quantity > 1 ? ` × ${quantity}` : ''}`,
      amount: totalPrice,
      status: 'completed',
      createdAt: now,
    });
    store.save();

    void dispatchAdminPhoneAlert({
      eventType: 'new_order',
      message: `[${store.db.settings.siteName}] New Section Order: ${user.email} bought ${quantity}× ${product.title} (${section.name}) for ${store.db.settings.currencySymbol}${totalPrice.toLocaleString()}`,
    });

    res.status(201).json({
      vaultItem: createdVaultItems[0],
      vaultItems: createdVaultItems,
      quantity,
      totalPaid: totalPrice,
      product,
      balance: user.balance,
    });
  });

  // --- PAYMONETRA SHARED RATE LIMITER, IDEMPOTENCY & INDEPENDENT API VERIFICATION ---
  const pmRateBuckets = new Map<string, number[]>();
  const pmCreditedRefs = new Set<string>();
  const pmInFlightChecks = new Set<string>();

  const checkPmRateLimit = (key: string, maxRequests: number, windowMs: number): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (pmRateBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      pmRateBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    pmRateBuckets.set(key, recent);
    return true;
  };

  const verifyAndReconcilePaymonetraTx = async (
    txRefOrId: string,
    secretKey: string,
    opts?: { webhookEvent?: string },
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
    transaction?: (typeof store.db.transactions)[number];
    balance?: number;
    paymentMode: PaymonetraMode | null;
    message: string;
  }> => {
    const keyMode = getPaymonetraKeyMode(secretKey);
    const db = store.db;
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
    if (pmInFlightChecks.has(verifyRef)) {
      const u = db.users.find((usr) => usr.id === initialTx.userId);
      return {
        outcome: 'pending',
        transaction: initialTx,
        balance: u?.balance,
        paymentMode: keyMode,
        message: 'Verification already in progress.',
      };
    }
    pmInFlightChecks.add(verifyRef);

    let apiRes: globalThis.Response;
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
      pmInFlightChecks.delete(verifyRef);
      const u = db.users.find((usr) => usr.id === initialTx.userId);
      return {
        outcome: 'error',
        transaction: initialTx,
        balance: u?.balance,
        paymentMode: keyMode,
        message: 'Unable to reach Paymonetra right now. Please try again in a moment.',
      };
    }

    try {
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

      const refMatches =
        pm.reference === canonicalRef ||
        pm.checkoutReference === canonicalRef ||
        (currentTx.merchantReference &&
          (pm.merchantReference === currentTx.merchantReference ||
            pm.reference === currentTx.merchantReference));
      if (!refMatches) {
        currentTx.failureReason = 'Reference mismatch during Paymonetra API verification';
        currentTx.adminNote = currentTx.failureReason;
        store.save();
        return {
          outcome: 'mismatch',
          transaction: currentTx,
          balance: targetUser.balance,
          paymentMode: keyMode,
          message: 'Payment reference mismatch — flagged for review.',
        };
      }

      const expectedCurrency = (currentTx.currency || 'NGN').toUpperCase();
      if (pm.currency && pm.currency !== expectedCurrency) {
        currentTx.failureReason = `Currency mismatch (expected ${expectedCurrency}, got ${pm.currency})`;
        currentTx.adminNote = currentTx.failureReason;
        store.save();
        return {
          outcome: 'mismatch',
          transaction: currentTx,
          balance: targetUser.balance,
          paymentMode: keyMode,
          message: 'Payment currency mismatch — flagged for review.',
        };
      }

      if (pm.mode && pm.mode !== keyMode) {
        currentTx.failureReason = `Payment mode mismatch (server=${keyMode}, upstream=${pm.mode})`;
        currentTx.adminNote = currentTx.failureReason;
        store.save();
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
          store.save();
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
          store.save();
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

      if (currentTx.status === 'verified' || pmCreditedRefs.has(canonicalRef)) {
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
      const diffTolerance = 5;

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
        store.save();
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

      pmCreditedRefs.add(canonicalRef);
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
      creditReferrerOnFirstVerifiedDeposit(targetUser, now);
      store.recordAccountingEntry({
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
      store.save();

      return {
        outcome: 'verified',
        transaction: currentTx,
        balance: targetUser.balance,
        paymentMode: keyMode,
        message: `Wallet credited with ${db.settings.currencySymbol}${creditAmount.toLocaleString()}.`,
      };
    } finally {
      pmInFlightChecks.delete(verifyRef);
    }
  };

  // --- PAYMONETRA WEBHOOK (HMAC-SHA512 OVER RAW BODY + INDEPENDENT API VERIFICATION) ---
  const handlePaymonetraWebhook = async (req: express.Request, res: express.Response) => {
    const webhookSecret = (process.env.PAYMONETRA_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      res.status(503).json({ error: 'Webhook secret not configured' });
      return;
    }
    const signature = String(req.headers['x-paymonetra-signature'] || '').trim();
    const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;
    if (!signature || !rawBody || rawBody.length === 0) {
      res.status(401).json({ error: 'Missing signature or empty body' });
      return;
    }
    const expected = crypto.createHmac('sha512', webhookSecret).update(rawBody).digest('hex');
    if (!safeHexEqual(signature, expected)) {
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }

    const db = store.db;
    const body = (req.body || {}) as Record<string, unknown>;
    const headerEvent = String(req.headers['x-paymonetra-event'] || '').trim().toLowerCase();
    const normalized = normalizePaymonetraPayload(body, 0, '');
    const eventName = headerEvent || String(body.event || body.type || '').toLowerCase();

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
      const secretKey = (process.env.PAYMONETRA_SECRET_KEY || '').trim();
      const keyMode = getPaymonetraKeyMode(secretKey);
      const payloadMode = String(body.mode || normalized.mode || '').trim().toLowerCase();
      if (payloadMode && keyMode && payloadMode !== keyMode) {
        res.status(200).json({ ok: true, matched: false, skipped: 'mode_mismatch' });
        return;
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
            res.status(200).json({ ok: true, matched: true, skipped: 'currency_mismatch' });
            return;
          }
          const creditAmount =
            Math.round(
              Number(normalized.amountReceived > 0 ? normalized.amountReceived : normalized.amount) * 100,
            ) / 100;
          if (!Number.isFinite(creditAmount) || creditAmount <= 0) {
            res.status(200).json({ ok: true, matched: true, skipped: 'invalid_amount' });
            return;
          }
          const alreadyVerifiedTx = db.transactions.some(
            (t) =>
              t.type === 'deposit' &&
              t.externalReference === normalized.reference &&
              t.status === 'verified',
          );
          if (pmCreditedRefs.has(normalized.reference) || alreadyVerifiedTx) {
            res.status(200).json({ ok: true, matched: true, outcome: 'already_verified' });
            return;
          }
          const now = new Date().toISOString();
          const modeLabel: PaymonetraMode = keyMode || (payloadMode === 'test' ? 'test' : 'live');
          pmCreditedRefs.add(normalized.reference);
          const txId = makeId('dep');
          const newTx: (typeof db.transactions)[number] = {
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
          creditReferrerOnFirstVerifiedDeposit(targetUser, now);
          store.recordAccountingEntry({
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
          store.save();
          res.status(200).json({ ok: true, matched: true, outcome: 'verified', txId });
          return;
        }
      }
      res.status(200).json({ ok: true, matched: false });
      return;
    }
    const isFailureEvent =
      eventName.includes('fail') ||
      eventName.includes('expire') ||
      eventName.includes('reverse') ||
      isPaymonetraFailedStatus(normalized.status) ||
      isPaymonetraExpiredStatus(normalized.status);

    const secretKey = (process.env.PAYMONETRA_SECRET_KEY || '').trim();
    if (!secretKey) {
      res.status(200).json({ ok: true, matched: true, pendingApiVerification: true });
      return;
    }

    if (isSuccessEvent || isFailureEvent) {
      const result = await verifyAndReconcilePaymonetraTx(tx.id, secretKey, {
        webhookEvent: eventName || 'webhook',
      });
      res.status(200).json({ ok: true, matched: true, outcome: result.outcome });
      return;
    }

    res.status(200).json({ ok: true, matched: true, ignoredEvent: eventName });
  };

  const handlePaymonetraWebhookStatus = (_req: express.Request, res: express.Response) => {
    res.status(200).json({
      ok: true,
      service: 'suredeal-paymonetra-webhook',
      accepts: 'POST',
      signatureHeader: 'X-Paymonetra-Signature',
      algorithm: 'HMAC-SHA512',
      configured: Boolean((process.env.PAYMONETRA_WEBHOOK_SECRET || '').trim()),
      apiConfigured: Boolean(getPaymonetraKeyMode(process.env.PAYMONETRA_SECRET_KEY || '')),
    });
  };
  app.get('/api/payments/paymonetra/webhook', handlePaymonetraWebhookStatus);
  app.get('/api/webhooks/paymonetra', handlePaymonetraWebhookStatus);
  app.post('/api/payments/paymonetra/webhook', (req, res) => {
    void handlePaymonetraWebhook(req, res);
  });
  app.post('/api/webhooks/paymonetra', (req, res) => {
    void handlePaymonetraWebhook(req, res);
  });

  // --- WALLET & FUNDING (DEDICATED VIRTUAL ACCOUNT + PAYMENT LINK + BANK TRANSFER) ---
  app.get('/api/wallet', requireAuth, (req: AuthedRequest, res) => {
    const db = store.db;
    const currentUser = req.currentUser!;
    const transactions = db.transactions.filter((t) => t.userId === currentUser.id);
    const paymentCfg = resolvePaymentMethodsConfig(db.settings);
    const keyMode = getPaymonetraKeyMode(process.env.PAYMONETRA_SECRET_KEY || '');
    const hasValidAccount =
      Boolean(currentUser.paymonetraAccountNumber) &&
      (!keyMode || !currentUser.paymonetraAccountMode || currentUser.paymonetraAccountMode === keyMode);
    res.json({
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
  });

  // Quickstart Step 3: Issue or retrieve a permanent dedicated Paymonetra virtual account per user
  app.post('/api/wallet/paymonetra/account', requireAuth, async (req: AuthedRequest, res) => {
    const currentUser = req.currentUser!;
    if (!checkPmRateLimit(`pm_acct:${currentUser.id}`, 8, 60_000)) {
      res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
      return;
    }
    const secretKey = (process.env.PAYMONETRA_SECRET_KEY || '').trim();
    const keyMode = getPaymonetraKeyMode(secretKey);
    if (!keyMode) {
      res.status(503).json({ error: 'Paymonetra API key is not configured on the server.' });
      return;
    }
    if (
      currentUser.paymonetraAccountNumber &&
      (!currentUser.paymonetraAccountMode || currentUser.paymonetraAccountMode === keyMode)
    ) {
      res.json({
        accountNumber: currentUser.paymonetraAccountNumber,
        accountName: currentUser.paymonetraAccountName || '',
        bankName: currentUser.paymonetraBankName || 'Payrep MFB',
        customerReference: currentUser.paymonetraCustomerRef || currentUser.id,
        status: currentUser.paymonetraAccountStatus || 'active',
        mode: currentUser.paymonetraAccountMode || keyMode,
      });
      return;
    }

    const db = store.db;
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
        res.status(502).json({
          error: String(
            errObj?.message || 'Unable to create dedicated Paymonetra account right now.',
          ),
        });
        return;
      }

      const pm = normalizePaymonetraPayload(parsedJson, 0, custRef);
      if (!pm.accountNumber) {
        res.status(502).json({ error: 'Paymonetra did not return an account number. Please try again.' });
        return;
      }

      currentUser.paymonetraAccountNumber = pm.accountNumber;
      currentUser.paymonetraAccountName = pm.accountName || `MONETRA - ${db.settings.siteName}`;
      currentUser.paymonetraBankName = pm.bankName || 'Payrep MFB';
      currentUser.paymonetraCustomerRef = pm.customerReference || custRef;
      currentUser.paymonetraAccountMode = keyMode;
      currentUser.paymonetraAccountStatus = pm.status || 'active';
      store.save();

      res.status(apiRes.status === 201 ? 201 : 200).json({
        accountNumber: currentUser.paymonetraAccountNumber,
        accountName: currentUser.paymonetraAccountName,
        bankName: currentUser.paymonetraBankName,
        customerReference: currentUser.paymonetraCustomerRef,
        status: currentUser.paymonetraAccountStatus,
        mode: keyMode,
      });
    } catch {
      res.status(502).json({ error: 'Could not reach Paymonetra right now. Please try again shortly.' });
    }
  });

  app.post('/api/wallet/paymonetra/init', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    if (!checkPmRateLimit(`pm_init:${user.id}`, 12, 60_000)) {
      res.status(429).json({ error: 'Too many payment requests. Please wait a minute and try again.' });
      return;
    }
    const db = store.db;
    const paymentCfg = resolvePaymentMethodsConfig(db.settings);
    if (!paymentCfg.paymentLink.enabled) {
      res.status(400).json({ error: 'Payment link funding is currently disabled.' });
      return;
    }

    const amount = Math.round(Number(req.body?.amount || 0) * 100) / 100;
    if (!Number.isFinite(amount) || amount < db.settings.minimumDeposit) {
      res.status(400).json({
        error: `Minimum deposit is ${db.settings.currencySymbol}${db.settings.minimumDeposit.toLocaleString()}`,
      });
      return;
    }
    const maxDep = Number(db.settings.maxDepositAmount ?? 0);
    if (maxDep > 0 && amount > maxDep) {
      res.status(400).json({
        error: `Maximum deposit per payment is ${db.settings.currencySymbol}${maxDep.toLocaleString()}`,
      });
      return;
    }

    const secretKey = (process.env.PAYMONETRA_SECRET_KEY || '').trim();
    const keyMode = getPaymonetraKeyMode(secretKey);
    const merchantRef = `SD-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const expiryMinutes = paymentCfg.paymentLink.expiryMinutes || 20;
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
    const providerName = paymentCfg.paymentLink.providerName || 'Paymonetra';
    const reqOrigin = String(req.headers.origin || `${req.protocol}://${req.get('host')}`);
    const redirectUrl = buildPaymonetraRedirectUrl(reqOrigin, merchantRef);

    if (keyMode) {
      try {
        const payload: Record<string, unknown> = {
          amount,
          reference: merchantRef,
          description: `${db.settings.siteName} wallet deposit (${user.email})`,
          customer_email: user.email,
          customer_name: user.name,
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
            pm.checkoutUrl || buildPaymonetraLinkWithAmount(paymentCfg.paymentLink.url, pm.amount, pm.reference);
          const tx: (typeof db.transactions)[number] = {
            id: makeId('dep'),
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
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
          store.save();

          res.status(201).json({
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
          });
          return;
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
            res.status(502).json({
              error:
                'Paymonetra has not assigned a collection account to this business yet. Please activate your Paymonetra collection account (or contact support@paymonetra.com) and try again.',
              code: errType,
            });
            return;
          }
          if (errMsg) {
            res.status(502).json({ error: `Paymonetra error: ${errMsg}`, code: errType || undefined });
            return;
          }
        }
      } catch {
        // Fall through cleanly to link mode if upstream is temporarily unavailable
      }
    }

    const linkedUrl = buildPaymonetraLinkWithAmount(paymentCfg.paymentLink.url, amount, merchantRef);
    res.json({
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
  });

  app.post('/api/wallet/paymonetra/check', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    if (!checkPmRateLimit(`pm_check:${user.id}`, 40, 60_000)) {
      res.status(429).json({ error: 'Too many status checks. Please wait a moment.' });
      return;
    }
    const db = store.db;
    const reference = String(req.body?.reference || '').trim().slice(0, 100);
    if (!reference) {
      res.status(400).json({ error: 'Payment reference is required.' });
      return;
    }

    const ownedTx = db.transactions.find(
      (t) =>
        t.type === 'deposit' &&
        t.userId === user.id &&
        (t.externalReference === reference || t.merchantReference === reference || t.id === reference),
    );
    const secretKey = (process.env.PAYMONETRA_SECRET_KEY || '').trim();
    const keyMode = getPaymonetraKeyMode(secretKey);

    if (!ownedTx) {
      res.json({
        status: 'pending',
        balance: user.balance,
        apiConfigured: Boolean(keyMode),
        paymentMode: keyMode || undefined,
        message: 'No confirmed transfer matched yet. If you have paid, submit your receipt below.',
      });
      return;
    }

    if (ownedTx.status === 'verified') {
      res.json({
        status: 'verified',
        outcome: 'already_verified',
        balance: user.balance,
        transaction: ownedTx,
        apiConfigured: Boolean(keyMode),
        paymentMode: ownedTx.paymentMode || keyMode || undefined,
      });
      return;
    }

    if (!keyMode || !ownedTx.externalReference) {
      res.json({
        status: ownedTx.status,
        balance: user.balance,
        apiConfigured: Boolean(keyMode),
        paymentMode: keyMode || undefined,
        message: 'Payment is still awaiting confirmation.',
      });
      return;
    }

    const result = await verifyAndReconcilePaymonetraTx(ownedTx.id, secretKey);
    const latestTx = result.transaction || ownedTx;
    res.json({
      status: latestTx.status,
      outcome: result.outcome,
      balance: result.balance ?? user.balance,
      transaction: latestTx,
      apiConfigured: true,
      paymentMode: result.paymentMode || undefined,
      message: result.message,
    });
  });

  app.post('/api/wallet/deposit', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const db = store.db;
    const paymentCfg = resolvePaymentMethodsConfig(db.settings);
    const rawMethod = String(req.body?.paymentMethod || 'bank_transfer').trim().toLowerCase();
    const paymentMethod: 'bank_transfer' | 'payment_link' =
      rawMethod === 'payment_link' ? 'payment_link' : 'bank_transfer';
    const amount = Number(req.body?.amount || 0);
    const receiptImage = String(req.body?.receiptImage || '');
    const senderNote = String(req.body?.senderNote || '').trim().slice(0, 240);

    if (paymentMethod === 'bank_transfer' && !paymentCfg.bankTransferEnabled) {
      res.status(400).json({ error: 'Bank transfer funding is currently disabled.' });
      return;
    }
    if (paymentMethod === 'payment_link' && !paymentCfg.paymentLink.enabled) {
      res.status(400).json({ error: 'Payment link funding is currently disabled.' });
      return;
    }

    if (!Number.isFinite(amount) || amount < db.settings.minimumDeposit) {
      res.status(400).json({
        error: `Minimum deposit is ${db.settings.currencySymbol}${db.settings.minimumDeposit.toLocaleString()}`,
      });
      return;
    }
    const maxDep = Number(db.settings.maxDepositAmount ?? 0);
    if (maxDep > 0 && amount > maxDep) {
      res.status(400).json({
        error: `Maximum deposit per transfer is ${db.settings.currencySymbol}${maxDep.toLocaleString()}`,
      });
      return;
    }

    const hasValidReceipt = Boolean(receiptImage && receiptImage.startsWith('data:image/'));
    if (paymentMethod === 'bank_transfer' && !hasValidReceipt) {
      res.status(400).json({ error: `Please upload a valid ${db.settings.bankName} transfer receipt image` });
      return;
    }
    if (paymentMethod === 'payment_link') {
      if (paymentCfg.paymentLink.requireReceipt && !hasValidReceipt) {
        res.status(400).json({
          error: `Please upload a screenshot of your ${paymentCfg.paymentLink.providerName} payment receipt`,
        });
        return;
      }
      if (!hasValidReceipt && !senderNote) {
        res.status(400).json({
          error: `Please enter your ${paymentCfg.paymentLink.providerName} payment reference or upload a receipt screenshot`,
        });
        return;
      }
      if (receiptImage && !hasValidReceipt) {
        res.status(400).json({ error: 'Please upload a valid image screenshot for your receipt' });
        return;
      }
    }

    const now = new Date().toISOString();

    if (paymentMethod === 'payment_link') {
      const receiptHash = hasValidReceipt
        ? crypto.createHash('sha256').update(receiptImage).digest('hex')
        : undefined;
      const isDuplicateReceipt =
        Boolean(receiptHash) &&
        db.transactions.some((t) => t.type === 'deposit' && t.receiptHash === receiptHash);

      const status: 'pending' | 'rejected' = isDuplicateReceipt ? 'rejected' : 'pending';
      const providerName = paymentCfg.paymentLink.providerName;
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

      const transaction: (typeof db.transactions)[number] = {
        id: makeId('dep'),
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        type: 'deposit',
        paymentMethod: 'payment_link',
        amount,
        status,
        description: `${providerName} Payment Link Deposit${senderNote ? ` (${senderNote.slice(0, 48)})` : ''}`,
        receiptImage: hasValidReceipt ? receiptImage : undefined,
        receiptHash,
        senderNote: senderNote || undefined,
        aiAudit,
        createdAt: now,
      };

      db.transactions.unshift(transaction);
      store.recordAccountingEntry({
        kind: 'transaction',
        sourceId: transaction.id,
        category: 'deposit',
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        title: 'WALLET DEPOSIT',
        detail: transaction.description,
        amount,
        status,
        createdAt: now,
      });
      store.addAdminAlert(
        isDuplicateReceipt ? 'Duplicate Payment Link Receipt' : `${providerName} Deposit Submitted`,
        `${user.email} submitted ${db.settings.currencySymbol}${amount.toLocaleString()} via ${providerName} payment link${senderNote ? ` (Ref: ${senderNote.slice(0, 40)})` : ''}`,
        'deposit',
      );
      store.save();

      void dispatchAdminPhoneAlert({
        eventType: 'wallet_funding',
        message: `[${db.settings.siteName}] Wallet Funding (${status.toUpperCase()} - ${providerName} Link): ${user.name} (${user.email}) submitted ${db.settings.currencySymbol}${amount.toLocaleString()}${senderNote ? ` | Ref: ${senderNote}` : ''}`,
      });

      res.status(201).json({
        transaction,
        balance: user.balance,
        autoVerified: false,
        autoRejected: isDuplicateReceipt,
      });
      return;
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

    const { aiAudit, receiptHash, allChecksPassed } = await verifyMoniepointReceiptWithAi({
      receiptDataUrl: receiptImage,
      claimedAmount: amount,
      expectedBank: db.settings.bankName,
      expectedAccountNumber: db.settings.bankAccountNumber,
      expectedAccountName: db.settings.bankAccountName,
      existingDeposits,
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

    if (autoVerified) {
      user.balance += amount;
      creditReferrerOnFirstVerifiedDeposit(user, now);
    }

    const transaction: (typeof db.transactions)[number] = {
      id: makeId('dep'),
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      type: 'deposit',
      paymentMethod: 'bank_transfer',
      amount,
      status,
      description: `${db.settings.bankName} Transfer Deposit (${db.settings.bankAccountNumber})`,
      receiptImage,
      receiptHash,
      senderNote: senderNote || undefined,
      aiAudit,
      createdAt: now,
    };

    db.transactions.unshift(transaction);
    store.recordAccountingEntry({
      kind: 'transaction',
      sourceId: transaction.id,
      category: 'deposit',
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      title: 'WALLET DEPOSIT',
      detail: transaction.description,
      amount,
      status,
      createdAt: now,
    });
    store.addAdminAlert(
      autoVerified
        ? 'Deposit Auto-Verified'
        : autoRejected
          ? 'Deposit Auto-Rejected'
          : 'Moniepoint Receipt Uploaded',
      `${user.email} submitted ${db.settings.currencySymbol}${amount.toLocaleString()} (${aiAudit.verdict} · ${aiAudit.confidence}%)`,
      'deposit',
    );
    store.save();

    void dispatchAdminPhoneAlert({
      eventType: 'wallet_funding',
      message: `[${db.settings.siteName}] Wallet Funding (${status.toUpperCase()}): ${user.name} (${user.email}) submitted ${db.settings.currencySymbol}${amount.toLocaleString()} to ${db.settings.bankName} ${db.settings.bankAccountNumber}. Team Review: ${aiAudit.verdict}`,
    });

    res.status(201).json({
      transaction,
      balance: user.balance,
      autoVerified,
      autoRejected,
    });
  });

  // --- NOTIFICATIONS ---
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const items = store.db.notifications.filter(
      (n) => n.targetUserId === 'all' || n.targetUserId === user.id,
    );
    res.json({ notifications: items });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const item = store.db.notifications.find((n) => n.id === req.params.id);
    if (item && !item.readBy.includes(user.id)) {
      item.readBy.push(user.id);
      store.save();
    }
    res.json({ ok: true });
  });

  // --- TUTORIALS ---
  app.get('/api/tutorials', requireAuth, (_req, res) => {
    res.json({ tutorials: store.db.tutorials });
  });

  // --- SUPPORT TICKETS ---
  app.get('/api/tickets', requireAuth, (req: AuthedRequest, res) => {
    const tickets = store.db.tickets.filter((t) => t.userId === req.currentUser!.id);
    res.json({ tickets });
  });

  app.post('/api/tickets', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const subject = String(req.body?.subject || '').trim();
    const category = String(req.body?.category || 'General').trim();
    const priority = (['normal', 'high', 'urgent'].includes(req.body?.priority)
      ? req.body.priority
      : 'normal') as 'normal' | 'high' | 'urgent';
    const message = String(req.body?.message || '').trim();

    if (!subject || !message) {
      res.status(400).json({ error: 'Subject and message are required' });
      return;
    }

    const now = new Date().toISOString();
    const ticket: (typeof store.db.tickets)[number] = {
      id: makeId('tkt'),
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      subject,
      category,
      priority,
      status: 'open',
      messages: [
        {
          id: makeId('msg'),
          senderRole: 'user',
          senderName: user.name,
          text: message,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    store.db.tickets.unshift(ticket);
    store.addAdminAlert('New Support Ticket', `${user.email}: ${subject}`, 'ticket');
    store.save();
    res.status(201).json({ ticket });
  });

  app.post('/api/tickets/:id/reply', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Reply message cannot be empty' });
      return;
    }
    const ticket = store.db.tickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (user.role !== 'admin' && ticket.userId !== user.id) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    if (
      user.role === 'admin' &&
      !isMainAdminUser(user) &&
      user.allowedAdminTab &&
      user.allowedAdminTab !== 'support' &&
      user.allowedAdminTab !== 'live' &&
      ticket.userId !== user.id
    ) {
      res.status(403).json({
        error: `Access restricted: your admin account is assigned to "${user.allowedAdminTab}" only.`,
      });
      return;
    }

    const now = new Date().toISOString();
    ticket.messages.push({
      id: makeId('msg'),
      senderRole: user.role === 'admin' ? 'admin' : 'user',
      senderName: user.name,
      text,
      createdAt: now,
    });
    ticket.updatedAt = now;
    if (user.role === 'admin' && ticket.status === 'open') {
      ticket.status = 'in_progress';
    }
    store.save();
    res.json({ ticket });
  });

  // --- USER PROFILE & REFERRALS ---
  app.patch('/api/user/profile', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const hasName = req.body?.name !== undefined;
    const hasEmail = req.body?.email !== undefined;
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (hasName) {
      if (name.length < 2) {
        res.status(400).json({ error: 'Display name must be at least 2 characters' });
        return;
      }
      user.name = name;
    }
    if (hasEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please enter a valid email address' });
        return;
      }
      if (email !== user.email.toLowerCase()) {
        const taken = store.db.users.some(
          (u) => u.id !== user.id && u.email.toLowerCase() === email,
        );
        if (taken) {
          res.status(409).json({ error: 'Email already used by another account' });
          return;
        }
        user.email = email;
        if (isMainAdminUser(user)) {
          user.isMainAdmin = true;
          store.db.settings.mainAdminEmail = email;
        }
      }
    }
    if (typeof req.body?.avatarUrl === 'string') {
      const av = req.body.avatarUrl.trim();
      if (!av) {
        user.avatarUrl = undefined;
      } else if (
        (av.startsWith('data:image/') || av.startsWith('https://') || av.startsWith('http://')) &&
        av.length <= 2_500_000
      ) {
        user.avatarUrl = av;
      } else {
        res.status(400).json({ error: 'Invalid avatar image format or size too large.' });
        return;
      }
    }
    store.save();
    res.json({ user: toPublicUser(user) });
  });

  app.post('/api/user/password', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters' });
      return;
    }
    user.passwordHash = hashPassword(newPassword);
    store.save();
    res.json({ ok: true });
  });

  app.get('/api/user/referral', requireAuth, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const verifiedDepositorIds = new Set(
      store.db.transactions
        .filter((t) => t.type === 'deposit' && t.status === 'verified')
        .map((t) => t.userId),
    );
    const invited = store.db.users
      .filter((u) => u.referredBy === user.id)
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
    const totalEarned = store.db.transactions
      .filter((t) => t.userId === user.id && t.type === 'referral_bonus')
      .reduce((sum, t) => sum + t.amount, 0);
    const rewardedCount = invited.filter((i) => i.rewarded).length;
    const pendingCount = invited.length - rewardedCount;
    res.json({
      referralCode: user.referralCode,
      bonusPerReferral: store.db.settings.referralBonusAmount,
      invited,
      rewardedCount,
      pendingCount,
      totalEarned,
    });
  });

  // ============================================================================
  // GOD-MODE ADMIN PANEL APIs
  // ============================================================================

  app.get('/api/admin/overview', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const db = store.db;
    const caller = req.currentUser!;
    const main = isMainAdminUser(caller);
    const scope = caller.allowedAdminTab;
    const isScoped = !main && Boolean(scope);
    const allow = (tabs: AdminFeatureTab[]) => !isScoped || (scope !== undefined && tabs.includes(scope));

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
    const openTickets = db.tickets.filter((t) => t.status === 'open' || t.status === 'in_progress');
    const unreadAlerts = db.adminAlerts.filter((a) => !a.read).length;

    const {
      smtpPass: _smtpPass,
      resendApiKey: _resendApiKey,
      mainAdminEmail: _mainEmail,
      ...redactedSettings
    } = db.settings;

    res.json({
      settings: main || scope === 'settings' ? db.settings : redactedSettings,
      metrics: {
        totalUsers: db.users.length,
        totalRevenue,
        totalDeposits,
        totalUserBalances,
        pendingDepositsCount: pendingDeposits.length,
        pendingBoostingCount: visibleBoostingOrders.filter(
          (b) => b.status === 'pending' || b.status === 'processing' || b.status === 'refilling',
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
  });

  // --- LIVE MONITOR FEED ---
  app.get('/api/admin/live', requireAuth, requireAdminScope('overview', 'live'), (_req, res) => {
    expireTimedOutSmsOrders();
    const db = store.db;
    const nowMs = Date.now();
    const recentSessions = (db.visitorStats?.recentSessions || []).slice(0, 30);
    const activeVisitors5m = recentSessions.filter(
      (s) => nowMs - new Date(s.visitedAt).getTime() <= 5 * 60 * 1000,
    ).length;
    res.json({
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
  });

  // --- MAIN ADMIN IDENTITY & SINGLE-FEATURE SUB-ADMIN MANAGEMENT ---
  app.post('/api/admin/main-admin/change-email', requireAuth, requireMainAdmin, (req: AuthedRequest, res) => {
    const mainAdmin = req.currentUser!;
    const newEmail = String(req.body?.newEmail || '').trim().toLowerCase();
    const currentPassword = String(req.body?.currentPassword || '');
    if (!verifyPassword(currentPassword, mainAdmin.passwordHash)) {
      res.status(400).json({ error: 'Current password verification failed' });
      return;
    }
    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address' });
      return;
    }
    const conflict = store.db.users.some(
      (u) => u.id !== mainAdmin.id && u.email.toLowerCase() === newEmail,
    );
    if (conflict) {
      res.status(409).json({ error: 'Another account already uses this email address' });
      return;
    }
    const oldEmail = mainAdmin.email;
    mainAdmin.email = newEmail;
    mainAdmin.isMainAdmin = true;
    mainAdmin.allowedAdminTab = undefined;
    store.db.settings.mainAdminEmail = newEmail;
    store.logAudit(
      newEmail,
      'MAIN_ADMIN_EMAIL_CHANGE',
      oldEmail,
      `Main Admin email updated from ${oldEmail} to ${newEmail}`,
    );
    store.save();
    res.json({ user: toPublicUser(mainAdmin), settings: store.db.settings });
  });

  app.get('/api/admin/sub-admins', requireAuth, requireMainAdmin, (_req, res) => {
    const mainAdmin = store.db.users.find((u) => isMainAdminUser(u));
    const subAdmins = store.db.users
      .filter((u) => u.role === 'admin' && !isMainAdminUser(u))
      .map(toPublicUser);
    res.json({
      mainAdmin: mainAdmin ? toPublicUser(mainAdmin) : null,
      subAdmins,
      delegatableTabs: DELEGATABLE_ADMIN_TABS,
    });
  });

  app.post('/api/admin/sub-admins', requireAuth, requireMainAdmin, (req: AuthedRequest, res) => {
    const allowedAdminTab = String(req.body?.allowedAdminTab || '') as AdminFeatureTab;
    if (!DELEGATABLE_ADMIN_TABS.includes(allowedAdminTab)) {
      res.status(400).json({ error: 'Select one valid single admin feature to delegate' });
      return;
    }
    const userId = String(req.body?.userId || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const password = String(req.body?.password || '');

    let target: StoredUser | undefined;
    if (userId) {
      target = store.db.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Selected user not found' });
        return;
      }
    } else if (email) {
      target = store.db.users.find((u) => u.email.toLowerCase() === email);
      if (!target) {
        if (!name || name.length < 2 || password.length < 6) {
          res.status(400).json({ error: 'Name (min 2 chars) and password (min 6 chars) are required for a new sub-admin' });
          return;
        }
        target = {
          id: makeId('usr'),
          name,
          email,
          passwordHash: hashPassword(password),
          role: 'admin',
          isMainAdmin: false,
          allowedAdminTab,
          authProvider: 'email',
          emailVerified: true,
          balance: 0,
          status: 'active',
          referralCode: `SD${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          createdAt: new Date().toISOString(),
        };
        store.db.users.push(target);
      }
    } else {
      res.status(400).json({ error: 'Provide an existing user or email to assign a sub-admin' });
      return;
    }

    if (isMainAdminUser(target)) {
      res.status(400).json({ error: 'Cannot restrict or modify the protected Main Admin account' });
      return;
    }

    target.role = 'admin';
    target.isMainAdmin = false;
    target.status = 'active';
    target.allowedAdminTab = allowedAdminTab;

    store.logAudit(
      req.currentUser!.email,
      'DELEGATE_SUB_ADMIN',
      target.email,
      `Assigned single admin feature: ${allowedAdminTab}`,
    );
    store.save();
    res.json({ user: toPublicUser(target) });
  });

  app.delete('/api/admin/sub-admins/:id', requireAuth, requireMainAdmin, (req: AuthedRequest, res) => {
    const target = store.db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Sub-admin not found' });
      return;
    }
    if (isMainAdminUser(target)) {
      res.status(403).json({ error: 'Main Admin is permanently protected and cannot be revoked' });
      return;
    }
    target.role = 'user';
    target.isMainAdmin = false;
    target.allowedAdminTab = undefined;
    store.logAudit(req.currentUser!.email, 'REVOKE_SUB_ADMIN', target.email, 'Reverted sub-admin back to standard user');
    store.save();
    res.json({ ok: true });
  });

  // --- IMMUTABLE ACCOUNTING LEDGER CONTROLS ---
  // --- ADMIN PAYMONETRA PAYMENTS MANAGEMENT ---
  app.get(
    '/api/admin/payments/paymonetra',
    requireAuth,
    requireAdminScope('overview', 'orders', 'paymonetra_payments', 'accounting', 'revenue'),
    (_req: AuthedRequest, res) => {
      const db = store.db;
      const keyMode = getPaymonetraKeyMode(process.env.PAYMONETRA_SECRET_KEY || '');
      const webhookConfigured = Boolean((process.env.PAYMONETRA_WEBHOOK_SECRET || '').trim());
      const allPm = db.transactions.filter(
        (t) =>
          t.type === 'deposit' &&
          (t.paymentMethod === 'payment_link' || Boolean(t.externalReference)),
      );
      const totalFunding = allPm
        .filter((t) => t.status === 'verified')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      res.json({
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
    },
  );

  app.post(
    '/api/admin/payments/paymonetra/verify',
    requireAuth,
    requireAdminScope('overview', 'orders', 'paymonetra_payments', 'accounting'),
    async (req: AuthedRequest, res) => {
      const refOrId = String(req.body?.reference || req.body?.transactionId || '').trim();
      if (!refOrId) {
        res.status(400).json({ error: 'Transaction reference or ID is required.' });
        return;
      }
      const secretKey = (process.env.PAYMONETRA_SECRET_KEY || '').trim();
      if (!getPaymonetraKeyMode(secretKey)) {
        res.status(503).json({ error: 'PAYMONETRA_SECRET_KEY is not configured on the server.' });
        return;
      }
      const result = await verifyAndReconcilePaymonetraTx(refOrId, secretKey);
      store.logAudit(
        req.currentUser!.email,
        'PAYMONETRA_MANUAL_REVERIFY',
        refOrId,
        `Outcome: ${result.outcome} — ${result.message}`,
      );
      store.save();
      res.json({
        ok: true,
        outcome: result.outcome,
        message: result.message,
        transaction: result.transaction,
      });
    },
  );

  app.delete('/api/admin/accounting/:id', requireAuth, requireAdminScope('accounting'), (req: AuthedRequest, res) => {
    const before = (store.db.accountingRecords || []).length;
    const target = (store.db.accountingRecords || []).find((r) => r.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Accounting record not found' });
      return;
    }
    store.db.accountingRecords = store.db.accountingRecords.filter((r) => r.id !== req.params.id);
    store.logAudit(
      req.currentUser!.email,
      'DELETE_ACCOUNTING_RECORD',
      target.sourceId,
      `Deleted accounting entry ${target.title} (${before} -> ${store.db.accountingRecords.length})`,
    );
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/accounting/clear', requireAuth, requireAdminScope('accounting'), (req: AuthedRequest, res) => {
    const scope = String(req.body?.scope || 'all');
    const current = store.db.accountingRecords || [];
    let removed = 0;
    if (scope === 'order' || scope === 'transaction') {
      store.db.accountingRecords = current.filter((r) => {
        if (r.kind === scope) {
          removed += 1;
          return false;
        }
        return true;
      });
    } else {
      removed = current.length;
      store.db.accountingRecords = [];
    }
    store.logAudit(
      req.currentUser!.email,
      'CLEAR_ACCOUNTING_ARCHIVE',
      scope,
      `Cleared ${removed} immutable accounting record(s) from Accounting Console`,
    );
    store.save();
    res.json({ ok: true, removed });
  });

  // --- SOFT REFRESH WEBSITE (OPERATIONAL RESET PRESERVING USERS, BALANCES, SETTINGS, CATALOG & ACCOUNTING) ---
  app.post('/api/admin/system/refresh-ops', requireAuth, requireAdminScope('overview', 'settings'), (req: AuthedRequest, res) => {
    const db = store.db;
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
    store.logAudit(
      req.currentUser!.email,
      'REFRESH_WEBSITE_OPS',
      'System Reset',
      `Refreshed live queues (cleared ${counts.transactions} tx, ${counts.smsOrders} sms, ${counts.boostingOrders} boost, ${counts.vaultItems} vault); preserved all users, wallet balances, website settings/logo, products & accounting archive`,
    );
    store.save();
    res.json({
      ok: true,
      cleared: counts,
      preserved: {
        users: db.users.length,
        accountingRecords: (db.accountingRecords || []).length,
        marketplaceListings: db.marketplaceListings.length,
      },
    });
  });

  app.post('/api/admin/tools/sweep-expired-sms', requireAuth, requireAdminScope('overview', 'power_suite', 'orders', 'live', 'sms_numbers'), (req: AuthedRequest, res) => {
    const refundedCount = expireTimedOutSmsOrders();
    if (refundedCount > 0) {
      store.logAudit(
        req.currentUser!.email,
        'SWEEP_EXPIRED_SMS',
        `${refundedCount} SMS order(s)`,
        `Swept and auto-refunded ${refundedCount} timed-out SMS order(s)`,
      );
      store.save();
    }
    res.json({ ok: true, refundedCount });
  });

  app.post('/api/admin/tools/bulk-price-adjust', requireAuth, requireAdminScope('power_suite', 'catalog', 'overview'), (req: AuthedRequest, res) => {
    const target = String(req.body?.target || 'marketplace');
    const percent = Number(req.body?.percent || 0);
    if (!['marketplace', 'sms', 'boosting'].includes(target)) {
      res.status(400).json({ error: 'Invalid catalog target' });
      return;
    }
    if (!Number.isFinite(percent) || percent < -50 || percent > 200 || percent === 0) {
      res.status(400).json({ error: 'Percentage must be between -50 and +200 (non-zero)' });
      return;
    }
    const factor = 1 + percent / 100;
    let updatedCount = 0;
    if (target === 'marketplace') {
      store.db.marketplaceListings.forEach((item) => {
        item.price = Math.max(50, Math.round(item.price * factor));
        updatedCount += 1;
      });
    } else if (target === 'sms') {
      store.db.smsServices.forEach((svc) => {
        svc.basePrice = Math.max(50, Math.round(svc.basePrice * factor));
        updatedCount += 1;
      });
    } else if (target === 'boosting') {
      store.db.boostingServices.forEach((svc) => {
        svc.ratePer1k = Math.max(50, Math.round(svc.ratePer1k * factor));
        updatedCount += 1;
      });
    }
    store.logAudit(
      req.currentUser!.email,
      'BULK_PRICE_ADJUST',
      target,
      `Adjusted ${updatedCount} ${target} prices by ${percent > 0 ? `+${percent}` : percent}%`,
    );
    store.save();
    res.json({ ok: true, target, percent, updatedCount });
  });

  app.post('/api/admin/tools/bulk-restock', requireAuth, requireAdminScope('power_suite', 'catalog', 'sms_numbers', 'overview'), (req: AuthedRequest, res) => {
    const target = String(req.body?.target || 'marketplace');
    const mode = req.body?.mode === 'floor' ? 'floor' : 'add';
    const amount = Math.round(Number(req.body?.amount || 0));
    if (!['marketplace', 'sms'].includes(target)) {
      res.status(400).json({ error: 'Invalid restock target' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 1 || amount > 100_000) {
      res.status(400).json({ error: 'Restock quantity must be between 1 and 100,000' });
      return;
    }
    let updatedCount = 0;
    if (target === 'marketplace') {
      store.db.marketplaceListings.forEach((item) => {
        item.stock = mode === 'floor' ? Math.max(item.stock, amount) : item.stock + amount;
        updatedCount += 1;
      });
    } else {
      store.db.smsServices.forEach((svc) => {
        svc.stock = mode === 'floor' ? Math.max(svc.stock, amount) : svc.stock + amount;
        updatedCount += 1;
      });
    }
    store.logAudit(
      req.currentUser!.email,
      'BULK_RESTOCK',
      target,
      `${mode === 'floor' ? 'Minimum stock floor' : 'Added'} ${amount} across ${updatedCount} items`,
    );
    store.save();
    res.json({ ok: true, target, mode, amount, updatedCount });
  });

  app.post('/api/admin/tools/toggle-popular', requireAuth, requireAdminScope('power_suite', 'catalog', 'overview'), (req: AuthedRequest, res) => {
    const popular =
      typeof req.body?.mode === 'string'
        ? req.body.mode === 'apply'
        : Boolean(req.body?.popular);
    const category = String(req.body?.category || '').trim();
    const customPopularTag = String(req.body?.popularTag || '').trim().slice(0, 48);
    let updatedCount = 0;
    store.db.marketplaceListings.forEach((item) => {
      if (!category || category === 'All' || item.category === category) {
        if (popular) {
          item.popularTag = customPopularTag || item.popularTag?.trim() || item.category || 'Popular';
        } else {
          item.popularTag = '';
        }
        updatedCount += 1;
      }
    });
    store.logAudit(
      req.currentUser!.email,
      'TOGGLE_POPULAR_TAGS',
      category || 'All Categories',
      `${popular ? `Enabled "${customPopularTag || 'Popular'}"` : 'Cleared'} Popular tag on ${updatedCount} products`,
    );
    store.save();
    res.json({ ok: true, popular, popularTag: customPopularTag, updatedCount });
  });

  app.post('/api/admin/tools/verify-pending-users', requireAuth, requireAdminScope('power_suite', 'users', 'overview'), (req: AuthedRequest, res) => {
    let verifiedUsers = 0;
    store.db.users.forEach((u) => {
      if (u.emailVerified === false) {
        u.emailVerified = true;
        verifiedUsers += 1;
      }
    });
    const clearedPending = (store.db.pendingSignups || []).length;
    store.db.pendingSignups = [];
    store.logAudit(
      req.currentUser!.email,
      'VERIFY_ALL_USERS',
      `${verifiedUsers} users`,
      `Verified ${verifiedUsers} accounts and cleared ${clearedPending} stale signup OTPs`,
    );
    store.save();
    res.json({ ok: true, verifiedUsers, verifiedCount: verifiedUsers, clearedPending });
  });

  app.post('/api/admin/tools/bulk-credit-users', requireAuth, requireAdminScope('power_suite', 'users', 'overview'), (req: AuthedRequest, res) => {
    const segment = String(req.body?.segment || 'all');
    const mode = req.body?.mode === 'debit' ? 'debit' : 'credit';
    const amount = Math.round(Number(req.body?.amount || 0));
    const note = String(req.body?.note || '').trim().slice(0, 140) || `Bulk ${mode} by Overwatch`;
    if (!['all', 'verified', 'zero_balance', 'active_only'].includes(segment)) {
      res.status(400).json({ error: 'Invalid user segment selected' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 1 || amount > 10_000_000) {
      res.status(400).json({ error: 'Amount must be between 1 and 10,000,000' });
      return;
    }

    const targets = store.db.users.filter((u) => {
      if (u.role === 'admin' || isMainAdminUser(u)) return false;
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
      store.db.transactions.unshift({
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
      store.recordAccountingEntry({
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
      store.db.notifications.unshift({
        id: makeId('ntf'),
        title: mode === 'credit' ? 'Wallet Credited' : 'Wallet Adjusted',
        message: `${mode === 'credit' ? 'Added' : 'Deducted'} ${store.db.settings.currencySymbol}${delta.toLocaleString()} — ${note}`,
        type: mode === 'credit' ? 'success' : 'info',
        targetUserId: u.id,
        readBy: [],
        createdAt: now,
      });
    }

    store.logAudit(
      req.currentUser!.email,
      'BULK_WALLET_ADJUST',
      `${affectedCount} users (${segment})`,
      `${mode === 'credit' ? 'Credited' : 'Debited'} ${store.db.settings.currencySymbol}${amount.toLocaleString()} across ${affectedCount} accounts (Total ${store.db.settings.currencySymbol}${totalAmount.toLocaleString()})`,
    );
    store.save();
    res.json({ ok: true, segment, mode, amount, affectedCount, totalAmount });
  });

  app.post('/api/admin/tools/bulk-process-orders', requireAuth, requireAdminScope('power_suite', 'orders', 'overview'), (req: AuthedRequest, res) => {
    const action = String(req.body?.action || '');
    if (action !== 'complete_boosting' && action !== 'cancel_refund_boosting') {
      res.status(400).json({ error: 'Invalid bulk order action' });
      return;
    }

    const now = new Date().toISOString();
    let updatedCount = 0;
    let refundedAmount = 0;

    for (const order of store.db.boostingOrders) {
      if (order.status !== 'pending' && order.status !== 'processing' && order.status !== 'refilling') {
        continue;
      }
      if (action === 'complete_boosting') {
        order.status = 'completed';
        order.remains = 0;
        order.updatedAt = now;
        store.syncAccountingStatus(order.id, 'completed');
        updatedCount += 1;
      } else {
        order.status = 'cancelled';
        order.updatedAt = now;
        store.syncAccountingStatus(order.id, 'cancelled');
        const user = store.db.users.find((u) => u.id === order.userId);
        if (user && order.amount > 0) {
          user.balance += order.amount;
          refundedAmount += order.amount;
          const refTxId = makeId('tx');
          store.db.transactions.unshift({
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
          store.recordAccountingEntry({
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

    store.logAudit(
      req.currentUser!.email,
      'BULK_PROCESS_ORDERS',
      `${updatedCount} boosting orders`,
      action === 'complete_boosting'
        ? `Marked ${updatedCount} active boosting orders completed`
        : `Cancelled & refunded ${updatedCount} boosting orders (${store.db.settings.currencySymbol}${refundedAmount.toLocaleString()})`,
    );
    store.save();
    res.json({ ok: true, action, updatedCount, refundedAmount });
  });

  app.post('/api/admin/tools/force-logout-all', requireAuth, requireAdminScope('power_suite', 'users', 'overview', 'settings'), (req: AuthedRequest, res) => {
    const nextEpoch = Math.max(1, Math.floor(Number(store.db.settings.authSessionEpoch ?? 1))) + 1;
    store.db.settings.authSessionEpoch = nextEpoch;
    store.logAudit(
      req.currentUser!.email,
      'FORCE_LOGOUT_ALL',
      `Epoch v${nextEpoch}`,
      `Invalidated all non-main-admin active sessions (epoch ${nextEpoch})`,
    );
    store.save();
    res.json({ ok: true, authSessionEpoch: nextEpoch });
  });

  app.post('/api/admin/tools/targeted-broadcast', requireAuth, requireAdminScope('power_suite', 'notifications', 'overview'), async (req: AuthedRequest, res) => {
    const segment = String(req.body?.segment || 'all');
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const message = String(req.body?.message || '').trim().slice(0, 1500);
    const type =
      req.body?.type === 'success' || req.body?.type === 'warning' ? req.body.type : 'info';
    const sendEmail = Boolean(req.body?.sendEmail);

    if (!['all', 'verified', 'unfunded', 'spenders'].includes(segment)) {
      res.status(400).json({ error: 'Invalid broadcast segment' });
      return;
    }
    if (!title || !message) {
      res.status(400).json({ error: 'Campaign title and message are required' });
      return;
    }

    const spenderIds = new Set(
      store.db.transactions.filter((t) => t.type === 'purchase').map((t) => t.userId),
    );

    const targets = store.db.users.filter((u) => {
      if (u.role === 'admin' || isMainAdminUser(u) || u.status !== 'active') return false;
      if (segment === 'verified') return u.emailVerified !== false;
      if (segment === 'unfunded') return u.balance <= 0;
      if (segment === 'spenders') return spenderIds.has(u.id);
      return true;
    });

    const now = new Date().toISOString();
    let sentEmails = 0;
    const safeTitleHtml = escapeHtml(title);
    const safeMessageHtml = escapeHtml(message);

    for (const u of targets) {
      store.db.notifications.unshift({
        id: makeId('ntf'),
        title,
        message,
        type,
        targetUserId: u.id,
        readBy: [],
        createdAt: now,
      });

      if (sendEmail && u.email) {
        store.db.emailLogs.unshift({
          id: makeId('eml'),
          to: u.email,
          subject: title,
          body: message,
          sentBy: req.currentUser!.email,
          createdAt: now,
        });
        const mailRes = await sendTransactionalEmail({
          to: u.email,
          subject: title,
          text: message,
          html: `<div style="font-family:sans-serif;padding:24px;color:#0F172A;"><h2 style="margin:0 0 12px;">${safeTitleHtml}</h2><p style="white-space:pre-line;line-height:1.6;">${safeMessageHtml}</p></div>`,
          settings: store.db.settings,
        });
        if (mailRes.delivered) sentEmails += 1;
      }
    }

    store.logAudit(
      req.currentUser!.email,
      'TARGETED_BROADCAST',
      `${targets.length} users (${segment})`,
      `Sent "${title}" to ${targets.length} accounts (${sentEmails} emails delivered)`,
    );
    store.save();
    res.json({ ok: true, segment, recipientCount: targets.length, sentEmails });
  });

  app.post('/api/admin/tools/import-backup', requireAuth, requireMainAdmin, (req: AuthedRequest, res) => {
    const rawBackup = req.body?.backup;
    if (!rawBackup || typeof rawBackup !== 'object' || Array.isArray(rawBackup)) {
      res.status(400).json({ error: 'Invalid backup JSON object' });
      return;
    }
    const backup = rawBackup as Record<string, unknown>;
    const restoredParts: string[] = [];

    if (backup.settings && typeof backup.settings === 'object' && !Array.isArray(backup.settings)) {
      const preservedMainEmail = store.db.settings.mainAdminEmail;
      const preservedEpoch = store.db.settings.authSessionEpoch ?? 1;
      const incomingSettings = backup.settings as Record<string, unknown>;
      const merged = { ...store.db.settings };
      for (const [k, v] of Object.entries(incomingSettings)) {
        if (k === 'mainAdminEmail' || k === 'authSessionEpoch') continue;
        if (v !== undefined) {
          (merged as Record<string, unknown>)[k] = v;
        }
      }
      merged.mainAdminEmail = preservedMainEmail;
      merged.authSessionEpoch = preservedEpoch;
      store.db.settings = merged;
      restoredParts.push('settings');
    }

    if (Array.isArray(backup.marketplaceCategories)) {
      store.db.marketplaceCategories = backup.marketplaceCategories as typeof store.db.marketplaceCategories;
      restoredParts.push('marketplaceCategories');
    }
    if (Array.isArray(backup.marketplaceListings)) {
      store.db.marketplaceListings = backup.marketplaceListings as typeof store.db.marketplaceListings;
      restoredParts.push('marketplaceListings');
    }
    if (Array.isArray(backup.smsCountries)) {
      store.db.smsCountries = backup.smsCountries as typeof store.db.smsCountries;
      restoredParts.push('smsCountries');
    }
    if (Array.isArray(backup.smsServices)) {
      store.db.smsServices = backup.smsServices as typeof store.db.smsServices;
      restoredParts.push('smsServices');
    }
    if (Array.isArray(backup.boostingServices)) {
      store.db.boostingServices = backup.boostingServices as typeof store.db.boostingServices;
      restoredParts.push('boostingServices');
    }
    if (Array.isArray(backup.customSections)) {
      store.db.customSections = backup.customSections as typeof store.db.customSections;
      restoredParts.push('customSections');
    }
    if (Array.isArray(backup.promoCodes)) {
      store.db.promoCodes = backup.promoCodes as typeof store.db.promoCodes;
      restoredParts.push('promoCodes');
    }
    if (Array.isArray(backup.tutorials)) {
      store.db.tutorials = backup.tutorials as typeof store.db.tutorials;
      restoredParts.push('tutorials');
    }

    if (restoredParts.length === 0) {
      res.status(400).json({ error: 'Backup contained no recognized store sections to restore' });
      return;
    }

    store.logAudit(
      req.currentUser!.email,
      'IMPORT_BACKUP',
      `${restoredParts.length} section(s)`,
      `Restored store configuration & catalog (${restoredParts.join(', ')}) while preserving user accounts & balances`,
    );
    store.save();
    res.json({ ok: true, restoredParts });
  });

  app.post('/api/admin/alerts/read-all', requireAuth, requireAdmin, (_req, res) => {
    store.db.adminAlerts.forEach((a) => {
      a.read = true;
    });
    store.save();
    res.json({ ok: true });
  });

  app.delete('/api/admin/alerts', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const count = store.db.adminAlerts.length;
    store.db.adminAlerts = [];
    store.logAudit(req.currentUser!.email, 'CLEAR_ALERTS', 'adminAlerts', `Cleared ${count} alerts`);
    store.save();
    res.json({ ok: true, cleared: count });
  });

  // --- ADMIN DIRECT LANDING VIDEO FILE UPLOAD ---
  app.post('/api/admin/upload-video', requireAuth, requireAdminScope('cms', 'settings'), (req: AuthedRequest, res) => {
    const dataUrl = String(req.body?.videoDataUrl || '');
    const fileName = String(req.body?.fileName || 'video.mp4');
    const match = dataUrl.match(/^data:(video\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) {
      res.status(400).json({ error: 'Invalid video file format. Please upload MP4, WebM, or MOV.' });
      return;
    }

    const mime = match[1];
    const ext = mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4';
    const safeName = `landing_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
    const targetPath = path.resolve(resolvedUploadsDir, safeName);
    if (!targetPath.startsWith(`${resolvedUploadsDir}${path.sep}`)) {
      res.status(400).json({ error: 'Invalid upload file path.' });
      return;
    }
    try {
      if (!fs.existsSync(resolvedUploadsDir)) {
        fs.mkdirSync(resolvedUploadsDir, { recursive: true });
      }
      const buffer = Buffer.from(match[2], 'base64');
      fs.writeFileSync(targetPath, buffer);
    } catch (uploadErr) {
      console.error('Video upload write error:', uploadErr);
      res.status(500).json({ error: 'Unable to store video file on this server.' });
      return;
    }

    const publicUrl = `/uploads/${safeName}`;
    store.db.settings.landingVideoUrl = publicUrl;
    store.logAudit(req.currentUser!.email, 'VIDEO_UPLOAD', fileName, `Uploaded landing video ${publicUrl}`);
    store.save();
    res.json({ url: publicUrl, settings: store.db.settings });
  });

  // --- ADMIN USERS & BALANCES ---
  app.post('/api/admin/users', requireAuth, requireAdminScope('users'), (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || 'SureDeal123!');
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    if (role === 'admin' && !isMainAdminUser(req.currentUser!)) {
      res.status(403).json({ error: 'Only Main Admin can create administrator accounts' });
      return;
    }
    const balance = Math.max(0, Number(req.body?.balance || 0));

    if (!name || !email.includes('@')) {
      res.status(400).json({ error: 'Valid name and email are required' });
      return;
    }
    if (store.db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'User with this email already exists' });
      return;
    }

    const newUser: StoredUser = {
      id: makeId('usr'),
      name,
      email,
      passwordHash: hashPassword(password),
      role,
      isMainAdmin: false,
      allowedAdminTab: role === 'admin' ? 'overview' : undefined,
      emailVerified: true,
      balance,
      status: 'active',
      referralCode: `SD${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      createdAt: new Date().toISOString(),
    };
    store.db.users.push(newUser);
    store.logAudit(req.currentUser!.email, 'CREATE_USER', newUser.email, `Role: ${role}, Initial Bal: ${balance}`);
    store.save();
    res.status(201).json({ user: toPublicUser(newUser) });
  });

  app.post('/api/admin/users/:id/balance', requireAuth, requireAdminScope('users'), (req: AuthedRequest, res) => {
    const target = store.db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (isMainAdminUser(target) && !isMainAdminUser(req.currentUser!)) {
      res.status(403).json({ error: 'Main Admin account is permanently protected and cannot be modified' });
      return;
    }
    const mode = String(req.body?.mode || 'credit');
    const amount = Number(req.body?.amount || 0);
    const note = String(req.body?.note || 'Team balance adjustment').trim();

    if (!Number.isFinite(amount) || amount < 0) {
      res.status(400).json({ error: 'Amount must be a non-negative number' });
      return;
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
    store.db.transactions.unshift({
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
    store.recordAccountingEntry({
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
    store.logAudit(req.currentUser!.email, `BALANCE_${mode.toUpperCase()}`, target.email, `${note} (${amount})`);
    store.save();
    res.json({ user: toPublicUser(target) });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireAdminScope('users'), (req: AuthedRequest, res) => {
    const target = store.db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const targetIsMain = isMainAdminUser(target);
    const callerIsMain = isMainAdminUser(req.currentUser!);
    if (targetIsMain && !callerIsMain) {
      res.status(403).json({ error: 'Main Admin account is permanently protected and cannot be modified' });
      return;
    }
    if (!callerIsMain && (target.role === 'admin' || req.body?.role === 'admin')) {
      res.status(403).json({ error: 'Only Main Admin can modify administrator roles' });
      return;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      target.name = req.body.name.trim();
    }
    if (typeof req.body?.email === 'string' && req.body.email.includes('@') && !targetIsMain) {
      target.email = req.body.email.trim().toLowerCase();
    }
    const isTargetAdmin = target.role === 'admin' || targetIsMain;
    if (targetIsMain && req.body?.role === 'user') {
      res.status(400).json({ error: 'Cannot remove admin role from the Main Admin account' });
      return;
    }
    if (isTargetAdmin && req.body?.status === 'suspended') {
      res.status(400).json({ error: 'Admin accounts cannot be suspended' });
      return;
    }
    if (req.body?.role === 'admin' || req.body?.role === 'user') {
      target.role = req.body.role;
      if (target.role === 'admin') {
        target.status = 'active';
      } else {
        target.allowedAdminTab = undefined;
      }
    }
    if (req.body?.status === 'active' || req.body?.status === 'suspended') {
      target.status = req.body.status;
      store.logAudit(
        req.currentUser!.email,
        req.body.status === 'suspended' ? 'SUSPEND_USER' : 'RESTORE_USER',
        target.email,
        `Account set to ${req.body.status}`,
      );
    }
    if (typeof req.body?.referralCode === 'string' && req.body.referralCode.trim()) {
      const cleanCode = req.body.referralCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (cleanCode.length >= 3) {
        const conflict = store.db.users.some(
          (u) => u.id !== target.id && u.referralCode.toUpperCase() === cleanCode,
        );
        if (conflict) {
          res.status(409).json({ error: 'Referral code already belongs to another user' });
          return;
        }
        target.referralCode = cleanCode;
      }
    }
    if (typeof req.body?.avatarUrl === 'string') {
      const av = req.body.avatarUrl.trim();
      if (!av) {
        target.avatarUrl = undefined;
      } else if (
        (av.startsWith('data:image/') || av.startsWith('https://') || av.startsWith('http://')) &&
        av.length <= 2_500_000
      ) {
        target.avatarUrl = av;
      }
    }
    if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length >= 6) {
      target.passwordHash = hashPassword(req.body.newPassword);
      store.logAudit(req.currentUser!.email, 'RESET_PASSWORD', target.email, 'Password updated by Admin');
    }
    store.save();
    res.json({ user: toPublicUser(target) });
  });

  app.delete('/api/admin/users/:id', requireAuth, requireAdminScope('users'), (req: AuthedRequest, res) => {
    const target = store.db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target.id === req.currentUser!.id || isMainAdminUser(target)) {
      res.status(403).json({ error: 'Cannot permanently delete the Main Admin account' });
      return;
    }
    if (target.role === 'admin' && !isMainAdminUser(req.currentUser!)) {
      res.status(403).json({ error: 'Only Main Admin can delete administrator accounts' });
      return;
    }
    const targetEmail = target.email.toLowerCase();
    store.db.users = store.db.users.filter(
      (u) => u.id !== target.id && u.email.toLowerCase() !== targetEmail,
    );
    store.db.users.forEach((u) => {
      if (u.referredBy === target.id) {
        u.referredBy = undefined;
      }
    });
    store.db.vaultItems = store.db.vaultItems.filter((v) => v.userId !== target.id);
    store.db.smsOrders = store.db.smsOrders.filter((s) => s.userId !== target.id);
    store.db.boostingOrders = store.db.boostingOrders.filter((b) => b.userId !== target.id);
    store.db.transactions = store.db.transactions.filter((t) => t.userId !== target.id);
    store.db.tickets = store.db.tickets.filter((t) => t.userId !== target.id);
    store.db.notifications = store.db.notifications.filter((n) => n.targetUserId !== target.id);
    store.logAudit(req.currentUser!.email, 'DELETE_USER_PERMANENT', target.email, 'Permanently deleted user & all records');
    store.save();
    res.json({ ok: true });
  });

  // --- FULL USER ACCOUNT 360 ACTIVITY, LIVE IMPERSONATION & BULK ACTIONS ---
  app.get('/api/admin/users/:id/full-activity', requireAuth, requireAdminScope('users', 'overview', 'live', 'accounting'), (req, res) => {
    expireTimedOutSmsOrders();
    const target = store.db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const db = store.db;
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

    res.json({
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
  });

  app.post('/api/admin/users/:id/impersonate', requireAuth, requireAdminScope('users', 'overview'), (req: AuthedRequest, res) => {
    const target = store.db.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const callerIsMain = isMainAdminUser(req.currentUser!);
    if (isMainAdminUser(target) && !callerIsMain) {
      res.status(403).json({ error: 'Main Admin account is permanently protected and cannot be impersonated' });
      return;
    }
    if (!callerIsMain && target.role === 'admin' && target.id !== req.currentUser!.id) {
      res.status(403).json({ error: 'Only Main Admin can open another administrator account' });
      return;
    }
    store.logAudit(
      req.currentUser!.email,
      'IMPERSONATE_USER',
      target.email,
      `Opened live user account session from Overwatch (${target.id})`,
    );
    store.save();
    res.json({
      token: signToken(target.id),
      user: toPublicUser(target),
    });
  });

  app.post('/api/admin/users/bulk-action', requireAuth, requireAdminScope('users'), (req: AuthedRequest, res) => {
    const userIds = Array.isArray(req.body?.userIds)
      ? Array.from(new Set(req.body.userIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)))
      : [];
    const action = String(req.body?.action || '');
    if (userIds.length === 0) {
      res.status(400).json({ error: 'Select at least one user account' });
      return;
    }
    if (!['credit', 'debit', 'suspend', 'activate', 'notify'].includes(action)) {
      res.status(400).json({ error: 'Invalid bulk user action' });
      return;
    }
    const amount = Number(req.body?.amount || 0);
    if ((action === 'credit' || action === 'debit') && (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000)) {
      res.status(400).json({ error: 'Enter a valid amount between 1 and 10,000,000' });
      return;
    }
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    const note = String(req.body?.note || '').trim();
    if (action === 'notify' && !title && !message) {
      res.status(400).json({ error: 'Notification title or message is required' });
      return;
    }

    const callerIsMain = isMainAdminUser(req.currentUser!);
    const now = new Date().toISOString();
    let affectedCount = 0;
    let skippedCount = 0;

    for (const id of userIds) {
      const target = store.db.users.find((u) => u.id === id);
      if (!target) {
        skippedCount += 1;
        continue;
      }
      const targetIsMain = isMainAdminUser(target);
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
        store.db.transactions.unshift({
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
        store.recordAccountingEntry({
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
        store.db.notifications.unshift({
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

    store.logAudit(
      req.currentUser!.email,
      `BULK_USER_${action.toUpperCase()}`,
      `${affectedCount} user(s)`,
      `Bulk ${action}${amount > 0 ? ` (${store.db.settings.currencySymbol}${amount.toLocaleString()})` : ''}; skipped ${skippedCount}`,
    );
    store.save();
    res.json({ ok: true, affectedCount, skippedCount });
  });

  // --- ADMIN RECEIPT & ORDER DECISIONS ---
  app.post('/api/admin/transactions/:id/decision', requireAuth, requireAdminScope('orders', 'live', 'overview'), (req: AuthedRequest, res) => {
    const tx = store.db.transactions.find((t) => t.id === req.params.id);
    if (!tx || tx.type !== 'deposit') {
      res.status(404).json({ error: 'Deposit transaction not found' });
      return;
    }
    const decision = String(req.body?.decision || '');
    const adminNote = String(req.body?.adminNote || '').trim();
    const user = store.db.users.find((u) => u.id === tx.userId);

    const now = new Date().toISOString();
    if (decision === 'approve') {
      if (tx.status !== 'verified' && user) {
        user.balance += tx.amount;
        const bonusPct = Math.max(0, Math.min(100, Number(store.db.settings.depositBonusPercent ?? 0)));
        if (bonusPct > 0) {
          const bonusAmt = Math.round((tx.amount * bonusPct) / 100);
          if (bonusAmt > 0) {
            user.balance += bonusAmt;
            const bTxId = makeId('tx');
            store.db.transactions.unshift({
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
            store.recordAccountingEntry({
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
        creditReferrerOnFirstVerifiedDeposit(user, now);
      }
      tx.status = 'verified';
      tx.adminNote = adminNote || 'Verified by Our Team';
      if (user) {
        store.db.notifications.unshift({
          id: makeId('ntf'),
          title: 'Deposit Approved',
          message: `Your ${store.db.settings.bankName} transfer of ${store.db.settings.currencySymbol}${tx.amount.toLocaleString()} has been verified and credited.`,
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
        store.db.notifications.unshift({
          id: makeId('ntf'),
          title: 'Deposit Declined',
          message: `Your transfer of ${store.db.settings.currencySymbol}${tx.amount.toLocaleString()} was declined. Reason: ${tx.adminNote}`,
          type: 'warning',
          targetUserId: user.id,
          readBy: [],
          createdAt: now,
        });
      }
    } else {
      res.status(400).json({ error: 'Invalid decision' });
      return;
    }

    store.syncAccountingStatus(tx.id, tx.status);
    store.logAudit(req.currentUser!.email, `DEPOSIT_${decision.toUpperCase()}`, tx.userEmail, `Amount: ${tx.amount}`);
    store.save();
    res.json({ transaction: tx });
  });

  app.post('/api/admin/transactions/:id/reverify', requireAuth, requireAdminScope('orders', 'live', 'overview', 'power_suite'), async (req: AuthedRequest, res) => {
    const tx = store.db.transactions.find((t) => t.id === req.params.id && t.type === 'deposit');
    if (!tx) {
      res.status(404).json({ error: 'Deposit not found' });
      return;
    }
    if (!tx.receiptImage || !tx.receiptImage.startsWith('data:image/')) {
      res.status(400).json({ error: 'Deposit has no verifiable receipt image attached' });
      return;
    }

    const db = store.db;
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

    const { aiAudit, receiptHash, allChecksPassed } = await verifyMoniepointReceiptWithAi({
      receiptDataUrl: tx.receiptImage,
      claimedAmount: tx.amount,
      expectedBank: db.settings.bankName,
      expectedAccountNumber: db.settings.bankAccountNumber,
      expectedAccountName: db.settings.bankAccountName,
      existingDeposits,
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
          creditReferrerOnFirstVerifiedDeposit(targetUser, new Date().toISOString());
          store.syncAccountingStatus(tx.id, 'verified');
          autoVerified = true;
        }
      } else if (aiAudit.verdict === 'mismatch' && aiAudit.confidence >= 85) {
        tx.status = 'rejected';
        store.syncAccountingStatus(tx.id, 'rejected');
        autoRejected = true;
      }
    }

    store.logAudit(
      req.currentUser!.email,
      'REVERIFY_RECEIPT',
      tx.userEmail,
      `Verdict: ${aiAudit.verdict}, Quality: ${aiAudit.qualityScore ?? 0}%`,
    );
    store.save();
    res.json({ transaction: tx, autoVerified, autoRejected });
  });

  app.post('/api/admin/transactions/bulk-approve-matched', requireAuth, requireAdminScope('orders', 'live', 'overview', 'power_suite'), (req: AuthedRequest, res) => {
    const matched = store.db.transactions.filter(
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
    const bonusPct = Math.max(0, Math.min(100, Number(store.db.settings.depositBonusPercent ?? 0)));
    for (const tx of matched) {
      const targetUser = store.db.users.find((u) => u.id === tx.userId);
      if (targetUser) {
        targetUser.balance += tx.amount;
        if (bonusPct > 0) {
          const bonusAmt = Math.round((tx.amount * bonusPct) / 100);
          if (bonusAmt > 0) {
            targetUser.balance += bonusAmt;
          }
        }
        creditReferrerOnFirstVerifiedDeposit(targetUser, now);
        store.db.notifications.unshift({
          id: makeId('ntf'),
          title: 'Deposit Approved',
          message: `Your ${store.db.settings.bankName} transfer of ${store.db.settings.currencySymbol}${tx.amount.toLocaleString()} has been verified and credited.`,
          type: 'success',
          targetUserId: targetUser.id,
          readBy: [],
          createdAt: now,
        });
      }
      tx.status = 'verified';
      tx.adminNote = 'Verified by Our Team';
      store.syncAccountingStatus(tx.id, 'verified');
      totalCredited += tx.amount;
    }
    if (matched.length > 0) {
      store.logAudit(
        req.currentUser!.email,
        'BULK_APPROVE_MATCHED_DEPOSITS',
        `${matched.length} receipts`,
        `Total credited: ${totalCredited}`,
      );
      store.save();
    }
    res.json({ approvedCount: matched.length, totalCredited });
  });

  app.post('/api/admin/boosting-orders/bulk-status', requireAuth, requireAdminScope('orders', 'live', 'overview'), (req: AuthedRequest, res) => {
    const fromStatus = String(req.body?.fromStatus || '');
    const toStatus = String(req.body?.toStatus || '');
    if (
      !['pending', 'processing', 'refilling'].includes(fromStatus) ||
      !['processing', 'completed'].includes(toStatus)
    ) {
      res.status(400).json({ error: 'Invalid bulk status transition' });
      return;
    }
    const now = new Date().toISOString();
    let updatedCount = 0;
    for (const order of store.db.boostingOrders) {
      if (!order.adminCleared && order.status === fromStatus) {
        order.status = toStatus as 'processing' | 'completed';
        if (toStatus === 'completed') {
          order.remains = 0;
        }
        order.updatedAt = now;
        updatedCount += 1;
      }
    }
    if (updatedCount > 0) {
      store.logAudit(
        req.currentUser!.email,
        'BULK_BOOSTING_STATUS',
        `${fromStatus} -> ${toStatus}`,
        `Updated ${updatedCount} boosting orders`,
      );
      store.save();
    }
    res.json({ updatedCount });
  });

  app.patch('/api/admin/boosting-orders/:id', requireAuth, requireAdminScope('orders', 'live', 'overview'), (req, res) => {
    const order = store.db.boostingOrders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Boosting order not found' });
      return;
    }
    const nextStatus = req.body?.status;
    if (
      nextStatus === 'pending' ||
      nextStatus === 'processing' ||
      nextStatus === 'completed' ||
      nextStatus === 'cancelled' ||
      nextStatus === 'refilling'
    ) {
      if (nextStatus === 'cancelled' && order.status !== 'cancelled') {
        const user = store.db.users.find((u) => u.id === order.userId);
        if (user) {
          user.balance += order.amount;
          const refBoostNow = new Date().toISOString();
          const refBoostTxId = makeId('tx');
          store.db.transactions.unshift({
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
          store.recordAccountingEntry({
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
      store.syncAccountingStatus(order.id, nextStatus);
      if (nextStatus === 'completed') {
        order.remains = 0;
      }
    }
    if (typeof req.body?.remains === 'number') {
      order.remains = Math.max(0, req.body.remains);
    }
    order.updatedAt = new Date().toISOString();
    store.save();
    res.json({ order });
  });

  app.post('/api/admin/sms-orders/:id/assign-number', requireAuth, requireAdminScope('orders', 'live', 'overview', 'sms_numbers'), (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const order = store.db.smsOrders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'SMS order not found' });
      return;
    }
    if (order.status === 'cancelled' || order.status === 'expired') {
      res.status(400).json({ error: `Cannot assign a number to a ${order.status} order` });
      return;
    }
    const phoneNumber = String(req.body?.phoneNumber || '').trim();
    if (!phoneNumber) {
      res.status(400).json({ error: 'Phone number is required' });
      return;
    }
    order.phoneNumber = phoneNumber;
    if (order.status === 'waiting') {
      order.expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    }
    store.db.notifications.unshift({
      id: makeId('ntf'),
      title: `Number Assigned (${order.serviceName})`,
      message: `Your number ${phoneNumber} is now ready in your SMS Inbox. 15-minute OTP timer active.`,
      type: 'info',
      targetUserId: order.userId,
      readBy: [],
      createdAt: new Date().toISOString(),
    });
    store.logAudit(
      req.currentUser!.email,
      'ASSIGN_SMS_NUMBER',
      order.id,
      `Assigned ${phoneNumber} to ${order.userEmail} (${order.serviceName})`,
    );
    store.save();
    res.json({ order });
  });

  app.post('/api/admin/sms-orders/:id/deliver', requireAuth, requireAdminScope('orders', 'live', 'overview', 'sms_numbers'), (req: AuthedRequest, res) => {
    expireTimedOutSmsOrders();
    const order = store.db.smsOrders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'SMS order not found' });
      return;
    }
    if (order.status === 'cancelled' || order.status === 'expired') {
      res.status(400).json({ error: `Cannot deliver an OTP to a ${order.status} order` });
      return;
    }
    const phoneNumberInput = String(req.body?.phoneNumber || '').trim();
    if (phoneNumberInput) {
      order.phoneNumber = phoneNumberInput;
    }
    const otpCode = String(req.body?.otpCode || '').trim();
    if (!otpCode) {
      res.status(400).json({ error: 'OTP code is required' });
      return;
    }
    const svc = store.db.smsServices.find((s) => s.id === order.serviceId);
    order.status = 'received';
    order.otpCode = otpCode;
    order.smsText =
      String(req.body?.smsText || '').trim() ||
      (svc?.sampleTemplate || 'Your verification code is {{CODE}}').replace('{{CODE}}', otpCode);
    store.db.notifications.unshift({
      id: makeId('ntf'),
      title: `OTP Delivered (${order.serviceName})`,
      message: `Your OTP code ${otpCode} for ${order.phoneNumber} has arrived in your SMS Inbox.`,
      type: 'success',
      targetUserId: order.userId,
      readBy: [],
      createdAt: new Date().toISOString(),
    });
    store.logAudit(
      req.currentUser!.email,
      'DELIVER_SMS_OTP',
      order.id,
      `Delivered OTP ${otpCode} to ${order.userEmail} (${order.phoneNumber})`,
    );
    store.save();
    res.json({ order });
  });

  app.get('/api/admin/sms/manesms/status', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), async (_req, res) => {
    const apiKey = (process.env.MANESMS_API_KEY || '').trim();
    const webhookConfigured = Boolean((process.env.MANESMS_WEBHOOK_SECRET || '').trim());
    let balanceUsd: number | null = null;
    let error = '';
    if (apiKey) {
      const balRes = await callManesms(apiKey, { action: 'getBalance' }, 10_000);
      balanceUsd = parseManesmsBalance(balRes.text);
      if (balanceUsd === null) {
        error = translateManesmsError(balRes.text);
      }
    }
    const activeCount = store.db.smsOrders.filter(
      (o) => o.provider === 'manesms' && o.status === 'waiting',
    ).length;
    res.json({
      apiConfigured: Boolean(apiKey),
      webhookConfigured,
      balanceUsd,
      error: error || undefined,
      webhookPath: '/api/webhooks/manesms',
      activeCount,
      pricing: resolveManesmsPricingConfig(store.db.settings),
    });
  });

  app.post('/api/admin/sms/manesms/pricing', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), (req: AuthedRequest, res) => {
    const nextRate = Number(req.body?.usdToNgnRate);
    const nextMarkup = Number(req.body?.markupPercent);
    const nextFixed = Number(req.body?.fixedMarkupNgn);
    const nextMin = Number(req.body?.minPriceNgn);
    if (!Number.isFinite(nextRate) || nextRate < 100 || nextRate > 50_000) {
      res.status(400).json({ error: 'USD to NGN rate must be between 100 and 50,000.' });
      return;
    }
    if (!Number.isFinite(nextMarkup) || nextMarkup < 0 || nextMarkup > 500) {
      res.status(400).json({ error: 'Markup percentage must be between 0% and 500%.' });
      return;
    }
    if (!Number.isFinite(nextFixed) || nextFixed < 0 || nextFixed > 50_000) {
      res.status(400).json({ error: 'Fixed fee must be between 0 and 50,000.' });
      return;
    }
    if (!Number.isFinite(nextMin) || nextMin < 50 || nextMin > 100_000) {
      res.status(400).json({ error: 'Minimum price must be between 50 and 100,000.' });
      return;
    }
    store.db.settings.smsUsdToNgnRate = Math.round(nextRate * 100) / 100;
    store.db.settings.smsMarkupPercent = Math.round(nextMarkup * 100) / 100;
    store.db.settings.smsFixedMarkupNgn = Math.round(nextFixed * 100) / 100;
    store.db.settings.smsMinPriceNgn = Math.round(nextMin * 100) / 100;
    store.logAudit(
      req.currentUser!.email,
      'UPDATE_SMS_PRICING',
      'manesms',
      `Rate ${store.db.settings.smsUsdToNgnRate}, Markup ${store.db.settings.smsMarkupPercent}%, Fee ${store.db.settings.smsFixedMarkupNgn}, Min ${store.db.settings.smsMinPriceNgn}`,
    );
    store.save();
    res.json({
      ok: true,
      pricing: resolveManesmsPricingConfig(store.db.settings),
    });
  });

  app.get('/api/admin/sms/manesms/active', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), async (_req, res) => {
    const apiKey = (process.env.MANESMS_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({ error: 'MANESMS_API_KEY is not configured on the server.' });
      return;
    }
    const apiRes = await callManesms(
      apiKey,
      { action: 'getActiveActivations', start: 0, limit: 50 },
      10_000,
    );
    const activations = parseManesmsActiveActivations(apiRes.text);
    res.json({ activations, rawStatus: apiRes.status });
  });

  app.post('/api/admin/sms/manesms/sync', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), async (_req, res) => {
    const apiKey = (process.env.MANESMS_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({ error: 'MANESMS_API_KEY is not configured on the server.' });
      return;
    }
    const [balRes, cntRes, svcRes, priceRes] = await Promise.all([
      callManesms(apiKey, { action: 'getBalance' }, 10_000),
      callManesms(apiKey, { action: 'getCountries' }, 10_000),
      callManesms(apiKey, { action: 'getServicesList' }, 10_000),
      callManesms(apiKey, { action: 'getPrices', country: 187 }, 12_000),
    ]);
    const balanceUsd = parseManesmsBalance(balRes.text);
    if (balanceUsd === null) {
      res.status(502).json({ error: translateManesmsError(balRes.text) });
      return;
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
      for (const svc of store.db.smsServices) {
        const code = resolveManesmsServiceCode(svc);
        if (code) svc.providerCode = code;
        const entry = code ? usPrices[code] : undefined;
        if (entry && typeof entry.count === 'number' && entry.count >= 0) {
          svc.stock = entry.count;
          updatedStock += 1;
        }
      }
      if (updatedStock > 0) store.save();
    } catch {}
    res.json({
      ok: true,
      balanceUsd,
      countriesAvailable,
      servicesAvailable,
      updatedStock,
    });
  });

  app.post('/api/admin/sms-pool', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), (req, res) => {
    const phoneNumber = String(req.body?.phoneNumber || '').trim();
    const countryId = String(req.body?.countryId || 'cnt_us');
    const serviceId = String(req.body?.serviceId || '');
    const presetOtp = String(req.body?.presetOtp || '').trim();
    if (!phoneNumber) {
      res.status(400).json({ error: 'Phone number is required' });
      return;
    }
    const item = {
      id: makeId('pool'),
      phoneNumber,
      countryId,
      serviceId,
      presetOtp,
      used: false,
      createdAt: new Date().toISOString(),
    };
    store.db.smsPool.unshift(item);
    store.save();
    res.status(201).json({ item });
  });

  app.post('/api/admin/sms-pool/bulk', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), (req: AuthedRequest, res) => {
    const linesRaw = String(req.body?.lines || '').trim();
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    const countryId = String(req.body?.countryId || 'cnt_us');
    const serviceId = String(req.body?.serviceId || '');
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
        const phoneNumber = String(entry?.phoneNumber || '').trim();
        const presetOtp = String(entry?.presetOtp || '').trim();
        if (phoneNumber) parsedItems.push({ phoneNumber, presetOtp });
      }
    }
    if (parsedItems.length === 0) {
      res.status(400).json({ error: 'Provide at least one phone number to import' });
      return;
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
      store.db.smsPool.unshift(item);
      return item;
    });
    store.logAudit(
      req.currentUser!.email,
      'BULK_ADD_SMS_POOL',
      countryId,
      `Imported ${created.length} numbers into SMS pool`,
    );
    store.save();
    res.status(201).json({ addedCount: created.length, items: created });
  });

  app.post('/api/admin/sms-pool/clear-ready', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), (req: AuthedRequest, res) => {
    const scope = String(req.body?.scope || 'ready');
    const before = store.db.smsPool.length;
    if (scope === 'used') {
      store.db.smsPool = store.db.smsPool.filter((p) => !p.used);
    } else if (scope === 'all') {
      store.db.smsPool = [];
    } else {
      store.db.smsPool = store.db.smsPool.filter((p) => p.used);
    }
    const removedCount = before - store.db.smsPool.length;
    store.logAudit(
      req.currentUser!.email,
      'CLEAR_SMS_POOL',
      scope,
      `Cleared ${removedCount} SMS pool numbers (${scope})`,
    );
    store.save();
    res.json({ ok: true, removedCount });
  });

  app.delete('/api/admin/sms-pool/:id', requireAuth, requireAdminScope('orders', 'catalog', 'sms_numbers'), (req, res) => {
    store.db.smsPool = store.db.smsPool.filter((p) => p.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/orders/clear', requireAuth, requireAdminScope('orders'), (req: AuthedRequest, res) => {
    const scope = String(req.body?.scope || 'completed');
    if (scope === 'all') {
      for (const s of store.db.smsOrders) s.adminCleared = true;
      for (const b of store.db.boostingOrders) b.adminCleared = true;
      for (const v of store.db.vaultItems) v.adminCleared = true;
    } else if (scope === 'sms') {
      for (const s of store.db.smsOrders) s.adminCleared = true;
    } else if (scope === 'boosting') {
      for (const b of store.db.boostingOrders) b.adminCleared = true;
    } else if (scope === 'vault') {
      for (const v of store.db.vaultItems) v.adminCleared = true;
    } else {
      for (const s of store.db.smsOrders) {
        if (s.status !== 'waiting') s.adminCleared = true;
      }
      for (const b of store.db.boostingOrders) {
        if (b.status !== 'pending' && b.status !== 'processing' && b.status !== 'refilling') {
          b.adminCleared = true;
        }
      }
    }
    store.logAudit(
      req.currentUser!.email,
      'CLEAR_ORDERS',
      scope,
      `Cleared orders from Overwatch (${scope}); user order history preserved`,
    );
    store.save();
    res.json({ ok: true });
  });

  app.delete('/api/admin/sms-orders/:id', requireAuth, requireAdminScope('orders', 'sms_numbers'), (req: AuthedRequest, res) => {
    const target = store.db.smsOrders.find((o) => o.id === req.params.id && !o.adminCleared);
    if (!target) {
      res.status(404).json({ error: 'SMS order not found' });
      return;
    }
    target.adminCleared = true;
    store.logAudit(
      req.currentUser!.email,
      'DELETE_SMS_ORDER',
      req.params.id,
      'Cleared SMS order from Overwatch (user copy preserved)',
    );
    store.save();
    res.json({ ok: true });
  });

  app.delete('/api/admin/boosting-orders/:id', requireAuth, requireAdminScope('orders'), (req: AuthedRequest, res) => {
    const target = store.db.boostingOrders.find((o) => o.id === req.params.id && !o.adminCleared);
    if (!target) {
      res.status(404).json({ error: 'Boosting order not found' });
      return;
    }
    target.adminCleared = true;
    store.logAudit(
      req.currentUser!.email,
      'DELETE_BOOSTING_ORDER',
      req.params.id,
      'Cleared boosting order from Overwatch (user copy preserved)',
    );
    store.save();
    res.json({ ok: true });
  });

  app.delete('/api/admin/vault-items/:id', requireAuth, requireAdminScope('orders'), (req: AuthedRequest, res) => {
    const target = store.db.vaultItems.find((v) => v.id === req.params.id && !v.adminCleared);
    if (!target) {
      res.status(404).json({ error: 'Vault delivery record not found' });
      return;
    }
    target.adminCleared = true;
    store.logAudit(
      req.currentUser!.email,
      'DELETE_VAULT_ITEM',
      req.params.id,
      'Cleared vault delivery record from Overwatch (buyer copy preserved)',
    );
    store.save();
    res.json({ ok: true });
  });

  app.delete('/api/admin/transactions/:id', requireAuth, requireAdminScope('orders'), (req: AuthedRequest, res) => {
    const target = store.db.transactions.find((t) => t.id === req.params.id && !t.adminCleared);
    if (!target) {
      res.status(404).json({ error: 'Transaction record not found' });
      return;
    }
    target.adminCleared = true;
    store.logAudit(
      req.currentUser!.email,
      'DELETE_TRANSACTION',
      target.userEmail,
      `Cleared ${target.type} (${target.id}) from Overwatch (user history preserved)`,
    );
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/transactions/clear', requireAuth, requireAdminScope('orders'), (req: AuthedRequest, res) => {
    const scope = String(req.body?.scope || 'all');
    let removed = 0;
    const matchesScope = (t: (typeof store.db.transactions)[number]) => {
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
    for (const t of store.db.transactions) {
      if (!t.adminCleared && matchesScope(t)) {
        t.adminCleared = true;
        removed += 1;
      }
    }
    store.logAudit(
      req.currentUser!.email,
      'CLEAR_TRANSACTIONS',
      scope,
      `Cleared ${removed} transaction record(s) from Overwatch (user history preserved)`,
    );
    store.save();
    res.json({ ok: true, removed });
  });

  // --- ADMIN CATALOG CRUD ---
  app.post('/api/admin/sms-services', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const svc: SmsService = {
      id: makeId('svc'),
      name: String(req.body?.name || 'New Service').trim(),
      category: String(req.body?.category || 'General').trim(),
      basePrice: Math.max(50, Number(req.body?.basePrice || 1000)),
      successRate: Math.min(100, Math.max(50, Number(req.body?.successRate || 98.5))),
      stock: Math.max(0, Number(req.body?.stock || 500)),
      active: req.body?.active !== false,
      sampleTemplate: String(req.body?.sampleTemplate || 'Your verification code is {{CODE}}.'),
    };
    store.db.smsServices.push(svc);
    store.save();
    res.status(201).json({ service: svc });
  });

  app.patch('/api/admin/sms-services/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const svc = store.db.smsServices.find((s) => s.id === req.params.id);
    if (!svc) {
      res.status(404).json({ error: 'SMS service not found' });
      return;
    }
    Object.assign(svc, {
      name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : svc.name,
      category: typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : svc.category,
      basePrice:
        typeof req.body?.basePrice === 'number' && Number.isFinite(req.body.basePrice)
          ? Math.max(50, req.body.basePrice)
          : svc.basePrice,
      successRate:
        typeof req.body?.successRate === 'number' && Number.isFinite(req.body.successRate)
          ? Math.min(100, Math.max(0, req.body.successRate))
          : svc.successRate,
      stock:
        typeof req.body?.stock === 'number' && Number.isFinite(req.body.stock)
          ? Math.max(0, Math.floor(req.body.stock))
          : svc.stock,
      active: typeof req.body?.active === 'boolean' ? req.body.active : svc.active,
      sampleTemplate: req.body?.sampleTemplate ?? svc.sampleTemplate,
    });
    store.save();
    res.json({ service: svc });
  });

  app.delete('/api/admin/sms-services/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    store.db.smsServices = store.db.smsServices.filter((s) => s.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/sms-countries', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const country: SmsCountry = {
      id: makeId('cnt'),
      name: String(req.body?.name || 'New Country').trim(),
      code: String(req.body?.code || 'XX').trim().toUpperCase(),
      dialCode: String(req.body?.dialCode || '+1').trim(),
      multiplier: Math.max(0.1, Number(req.body?.multiplier || 1)),
      active: req.body?.active !== false,
    };
    store.db.smsCountries.push(country);
    store.save();
    res.status(201).json({ country });
  });

  app.patch('/api/admin/sms-countries/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const country = store.db.smsCountries.find((c) => c.id === req.params.id);
    if (!country) {
      res.status(404).json({ error: 'Country not found' });
      return;
    }
    Object.assign(country, {
      name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : country.name,
      code: typeof req.body?.code === 'string' && req.body.code.trim() ? req.body.code.trim().toUpperCase() : country.code,
      dialCode: typeof req.body?.dialCode === 'string' && req.body.dialCode.trim() ? req.body.dialCode.trim() : country.dialCode,
      multiplier:
        typeof req.body?.multiplier === 'number' && Number.isFinite(req.body.multiplier)
          ? Math.max(0.1, req.body.multiplier)
          : country.multiplier,
      active: typeof req.body?.active === 'boolean' ? req.body.active : country.active,
    });
    store.save();
    res.json({ country });
  });

  app.delete('/api/admin/sms-countries/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    store.db.smsCountries = store.db.smsCountries.filter((c) => c.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/boosting-services', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const item: BoostingService = {
      id: makeId('bst'),
      platform: String(req.body?.platform || 'Instagram').trim(),
      category: String(req.body?.category || 'Followers').trim(),
      name: String(req.body?.name || 'New Boosting Package').trim(),
      ratePer1k: Math.max(50, Number(req.body?.ratePer1k || 1000)),
      minQty: Math.max(10, Number(req.body?.minQty || 50)),
      maxQty: Math.max(100, Number(req.body?.maxQty || 100000)),
      speedLabel: String(req.body?.speedLabel || '10K / day').trim(),
      refillPolicy: String(req.body?.refillPolicy || '30-Day Refill').trim(),
      active: req.body?.active !== false,
    };
    store.db.boostingServices.push(item);
    store.save();
    res.status(201).json({ service: item });
  });

  app.patch('/api/admin/boosting-services/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const item = store.db.boostingServices.find((b) => b.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Boosting service not found' });
      return;
    }
    Object.assign(item, {
      platform: typeof req.body?.platform === 'string' && req.body.platform.trim() ? req.body.platform.trim() : item.platform,
      category: typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : item.category,
      name: typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : item.name,
      ratePer1k:
        typeof req.body?.ratePer1k === 'number' && Number.isFinite(req.body.ratePer1k)
          ? Math.max(10, req.body.ratePer1k)
          : item.ratePer1k,
      minQty:
        typeof req.body?.minQty === 'number' && Number.isFinite(req.body.minQty)
          ? Math.max(1, Math.floor(req.body.minQty))
          : item.minQty,
      maxQty:
        typeof req.body?.maxQty === 'number' && Number.isFinite(req.body.maxQty)
          ? Math.max(1, Math.floor(req.body.maxQty))
          : item.maxQty,
      speedLabel: req.body?.speedLabel ?? item.speedLabel,
      refillPolicy: req.body?.refillPolicy ?? item.refillPolicy,
      active: typeof req.body?.active === 'boolean' ? req.body.active : item.active,
    });
    store.save();
    res.json({ service: item });
  });

  app.delete('/api/admin/boosting-services/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    store.db.boostingServices = store.db.boostingServices.filter((b) => b.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/marketplace-categories', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required' });
      return;
    }
    const cat = {
      id: makeId('cat'),
      name,
      description: String(req.body?.description || '').trim(),
    };
    store.db.marketplaceCategories.push(cat);
    store.save();
    res.status(201).json({ category: cat });
  });

  app.patch('/api/admin/marketplace-categories/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    const cat = store.db.marketplaceCategories.find((c) => c.id === req.params.id);
    if (!cat) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    const prevName = cat.name;
    const nextName =
      typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : cat.name;
    cat.name = nextName;
    if (typeof req.body?.description === 'string') {
      cat.description = req.body.description.trim();
    }
    if (prevName !== nextName) {
      for (const l of store.db.marketplaceListings) {
        if (l.category === prevName) l.category = nextName;
      }
    }
    store.save();
    res.json({ category: cat });
  });

  app.delete('/api/admin/marketplace-categories/:id', requireAuth, requireAdminScope('catalog'), (req, res) => {
    store.db.marketplaceCategories = store.db.marketplaceCategories.filter(
      (c) => c.id !== req.params.id,
    );
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/catalog/reorder', requireAuth, requireAdminScope('catalog', 'cms'), (req: AuthedRequest, res) => {
    const rawKind = String(req.body?.kind || req.body?.entity || '').trim();
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.map(String)
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'orderedIds array is required' });
      return;
    }
    if (rawKind === 'marketplace' || rawKind === 'marketplace_listings') {
      store.db.marketplaceListings = reorderByIds(store.db.marketplaceListings, orderedIds);
    } else if (rawKind === 'categories' || rawKind === 'marketplace_categories') {
      store.db.marketplaceCategories = reorderByIds(store.db.marketplaceCategories, orderedIds);
    } else if (rawKind === 'smsServices' || rawKind === 'sms_services') {
      store.db.smsServices = reorderByIds(store.db.smsServices, orderedIds);
    } else if (rawKind === 'smsCountries' || rawKind === 'sms_countries') {
      store.db.smsCountries = reorderByIds(store.db.smsCountries, orderedIds);
    } else if (rawKind === 'boosting' || rawKind === 'boosting_services') {
      store.db.boostingServices = reorderByIds(store.db.boostingServices, orderedIds);
    } else if (rawKind === 'sections' || rawKind === 'custom_sections') {
      store.db.customSections = reorderByIds(store.db.customSections, orderedIds);
    } else if (rawKind === 'sectionProducts' || rawKind === 'section_products') {
      const sectionId = String(req.body?.sectionId || '').trim();
      const targetSec =
        (sectionId ? store.db.customSections.find((s) => s.id === sectionId) : undefined) ||
        store.db.customSections.find((s) => s.products.some((p) => p.id === orderedIds[0]));
      if (!targetSec) {
        res.status(404).json({ error: 'Custom section not found for product reorder' });
        return;
      }
      targetSec.products = reorderByIds(targetSec.products, orderedIds);
    } else {
      res.status(400).json({ error: `Unsupported reorder kind: ${rawKind || 'empty'}` });
      return;
    }
    store.logAudit(req.currentUser!.email, 'REORDER_CATALOG', rawKind, `Reordered ${orderedIds.length} items`);
    store.save();
    res.json({ ok: true, kind: rawKind });
  });

  app.post('/api/admin/catalog/bulk', requireAuth, requireAdminScope('catalog'), (req: AuthedRequest, res) => {
    const target = String(req.body?.target || '').trim();
    const action = String(req.body?.action || '').trim();
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const percentRaw = Number(req.body?.percent || 0);
    const percent = Number.isFinite(percentRaw) ? Math.max(-90, Math.min(500, percentRaw)) : 0;
    if (!ids.length) {
      res.status(400).json({ error: 'Select at least one item' });
      return;
    }
    const idSet = new Set(ids);
    let affected = 0;

    if (target === 'marketplace') {
      if (action === 'delete') {
        const before = store.db.marketplaceListings.length;
        store.db.marketplaceListings = store.db.marketplaceListings.filter((l) => !idSet.has(l.id));
        affected = before - store.db.marketplaceListings.length;
      } else {
        for (const l of store.db.marketplaceListings) {
          if (!idSet.has(l.id)) continue;
          if (action === 'activate') { l.active = true; affected += 1; }
          else if (action === 'pause') { l.active = false; affected += 1; }
          else if (action === 'price_percent') {
            l.price = Math.max(50, Math.round(l.price * (1 + percent / 100)));
            affected += 1;
          }
        }
      }
    } else if (target === 'smsServices') {
      if (action === 'delete') {
        const before = store.db.smsServices.length;
        store.db.smsServices = store.db.smsServices.filter((s) => !idSet.has(s.id));
        affected = before - store.db.smsServices.length;
      } else {
        for (const s of store.db.smsServices) {
          if (!idSet.has(s.id)) continue;
          if (action === 'activate') { s.active = true; affected += 1; }
          else if (action === 'pause') { s.active = false; affected += 1; }
          else if (action === 'price_percent') {
            s.basePrice = Math.max(50, Math.round(s.basePrice * (1 + percent / 100)));
            affected += 1;
          }
        }
      }
    } else if (target === 'boosting') {
      if (action === 'delete') {
        const before = store.db.boostingServices.length;
        store.db.boostingServices = store.db.boostingServices.filter((b) => !idSet.has(b.id));
        affected = before - store.db.boostingServices.length;
      } else {
        for (const b of store.db.boostingServices) {
          if (!idSet.has(b.id)) continue;
          if (action === 'activate') { b.active = true; affected += 1; }
          else if (action === 'pause') { b.active = false; affected += 1; }
          else if (action === 'price_percent') {
            b.ratePer1k = Math.max(10, Math.round(b.ratePer1k * (1 + percent / 100)));
            affected += 1;
          }
        }
      }
    } else {
      res.status(400).json({ error: 'Unsupported bulk target' });
      return;
    }

    store.logAudit(
      req.currentUser!.email,
      `BULK_${action.toUpperCase()}`,
      target,
      `Applied ${action} to ${affected} item(s)`,
    );
    store.save();
    res.json({ ok: true, affected });
  });

  app.post('/api/admin/catalog/duplicate', requireAuth, requireAdminScope('catalog', 'cms'), (req: AuthedRequest, res) => {
    const target = String(req.body?.target || '').trim();
    const id = String(req.body?.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Source id is required' });
      return;
    }
    if (target === 'marketplace') {
      const idx = store.db.marketplaceListings.findIndex((l) => l.id === id);
      if (idx === -1) { res.status(404).json({ error: 'Listing not found' }); return; }
      const src = store.db.marketplaceListings[idx];
      const copy: MarketplaceListing = {
        ...src,
        id: makeId('mkt'),
        title: `${src.title} (Copy)`,
        features: [...src.features],
        stockKeys: [...src.stockKeys],
        soldCount: 0,
      };
      store.db.marketplaceListings.splice(idx + 1, 0, copy);
      store.logAudit(req.currentUser!.email, 'DUPLICATE_LISTING', copy.title, `Cloned from ${src.id}`);
      store.save();
      res.status(201).json({ ok: true, item: copy });
      return;
    }
    if (target === 'smsServices') {
      const idx = store.db.smsServices.findIndex((s) => s.id === id);
      if (idx === -1) { res.status(404).json({ error: 'SMS service not found' }); return; }
      const src = store.db.smsServices[idx];
      const copy: SmsService = { ...src, id: makeId('svc'), name: `${src.name} (Copy)` };
      store.db.smsServices.splice(idx + 1, 0, copy);
      store.logAudit(req.currentUser!.email, 'DUPLICATE_SMS_SERVICE', copy.name, `Cloned from ${src.id}`);
      store.save();
      res.status(201).json({ ok: true, item: copy });
      return;
    }
    if (target === 'boosting') {
      const idx = store.db.boostingServices.findIndex((b) => b.id === id);
      if (idx === -1) { res.status(404).json({ error: 'Boosting service not found' }); return; }
      const src = store.db.boostingServices[idx];
      const copy: BoostingService = { ...src, id: makeId('bst'), name: `${src.name} (Copy)` };
      store.db.boostingServices.splice(idx + 1, 0, copy);
      store.logAudit(req.currentUser!.email, 'DUPLICATE_BOOST_SERVICE', copy.name, `Cloned from ${src.id}`);
      store.save();
      res.status(201).json({ ok: true, item: copy });
      return;
    }
    if (target === 'sectionProduct') {
      const sectionId = String(req.body?.sectionId || '').trim();
      const sec =
        (sectionId ? store.db.customSections.find((s) => s.id === sectionId) : undefined) ||
        store.db.customSections.find((s) => s.products.some((p) => p.id === id));
      if (!sec) { res.status(404).json({ error: 'Custom section not found' }); return; }
      const idx = sec.products.findIndex((p) => p.id === id);
      if (idx === -1) { res.status(404).json({ error: 'Section product not found' }); return; }
      const src = sec.products[idx];
      const copy = { ...src, id: makeId('secp'), title: `${src.title} (Copy)` };
      sec.products.splice(idx + 1, 0, copy);
      store.logAudit(req.currentUser!.email, 'DUPLICATE_SECTION_PRODUCT', copy.title, `Cloned in ${sec.name}`);
      store.save();
      res.status(201).json({ ok: true, item: copy });
      return;
    }
    res.status(400).json({ error: 'Unsupported duplicate target' });
  });

  app.post('/api/admin/marketplace-listings', requireAuth, requireAdminScope('catalog'), (req: AuthedRequest, res) => {
    const featuresRaw = req.body?.features;
    const features = Array.isArray(featuresRaw)
      ? featuresRaw.map(String)
      : String(featuresRaw || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
    const stockKeysRaw = req.body?.stockKeys;
    const stockKeys = Array.isArray(stockKeysRaw)
      ? stockKeysRaw.map(String)
      : String(stockKeysRaw || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);

    const computedStock =
      stockKeys.length > 0 ? stockKeys.length : Math.max(0, Number(req.body?.stock ?? 0));

    const rawCat = String(req.body?.category ?? '').trim();
    const defaultCat = store.db.marketplaceCategories[0]?.name || 'General';
    let resolvedCategory = rawCat || defaultCat;
    const existingCat = store.db.marketplaceCategories.find(
      (c) => c.name.trim().toLowerCase() === resolvedCategory.toLowerCase(),
    );
    if (existingCat) {
      resolvedCategory = existingCat.name;
    } else if (resolvedCategory) {
      store.db.marketplaceCategories.push({
        id: makeId('cat'),
        name: resolvedCategory,
        description: `${resolvedCategory} digital products`,
      });
    }

    const listing: MarketplaceListing = {
      id: makeId('mkt'),
      title: String(req.body?.title || 'New Digital Asset').trim(),
      category: resolvedCategory,
      popularTag: String(req.body?.popularTag || resolvedCategory).trim(),
      shortSpec: String(req.body?.shortSpec || 'Instant digital delivery').trim(),
      description: String(req.body?.description || '').trim(),
      buyWarning: String(req.body?.buyWarning ?? '').trim(),
      buyWarningLevel: req.body?.buyWarningLevel === 'info' ? 'info' : 'serious',
      features: features.length ? features : ['Instant Vault Key Delivery', 'Verified Quality'],
      price: Math.max(100, Number(req.body?.price || 2500)),
      stock: computedStock,
      deliveryType: String(req.body?.deliveryType || 'Login, Password & 2FA').trim(),
      imageUrl:
        String(req.body?.imageUrl || '').trim() ||
        '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
      logoUrl: String(req.body?.logoUrl || '').trim(),
      bounceLogo: Boolean(req.body?.bounceLogo),
      credentialTemplate: String(req.body?.credentialTemplate || 'LICENSE-{{KEY4}}-{{KEY4}}-{{RAND4}}'),
      stockKeys,
      soldCount: 0,
      active: req.body?.active !== false,
    };
    store.db.marketplaceListings.unshift(listing);
    store.logAudit(
      req.currentUser!.email,
      'CREATE_LISTING',
      listing.title,
      `Category: ${listing.category}, Price: ${listing.price}, Accounts: ${stockKeys.length}`,
    );
    store.save();
    res.status(201).json({ listing });
  });

  app.patch('/api/admin/marketplace-listings/:id', requireAuth, requireAdminScope('catalog'), (req: AuthedRequest, res) => {
    const item = store.db.marketplaceListings.find((l) => l.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Listing not found' });
      return;
    }
    if (req.body?.features !== undefined) {
      item.features = Array.isArray(req.body.features)
        ? req.body.features.map(String)
        : String(req.body.features)
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
    }
    if (req.body?.stockKeys !== undefined) {
      item.stockKeys = Array.isArray(req.body.stockKeys)
        ? req.body.stockKeys.map(String)
        : String(req.body.stockKeys)
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
    }
    const nextStock =
      req.body?.stockKeys !== undefined && item.stockKeys.length > 0
        ? item.stockKeys.length
        : typeof req.body?.stock === 'number' && Number.isFinite(req.body.stock)
          ? Math.max(0, Math.floor(req.body.stock))
          : item.stock;
    let nextCategory = item.category;
    if (typeof req.body?.category === 'string' && req.body.category.trim()) {
      const trimmed = req.body.category.trim();
      const matched = store.db.marketplaceCategories.find(
        (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      if (matched) {
        nextCategory = matched.name;
      } else {
        nextCategory = trimmed;
        store.db.marketplaceCategories.push({
          id: makeId('cat'),
          name: trimmed,
          description: `${trimmed} digital products`,
        });
      }
    }
    Object.assign(item, {
      title: req.body?.title ?? item.title,
      category: nextCategory,
      popularTag: req.body?.popularTag ?? item.popularTag,
      shortSpec: req.body?.shortSpec ?? item.shortSpec,
      description: req.body?.description ?? item.description,
      buyWarning:
        typeof req.body?.buyWarning === 'string'
          ? req.body.buyWarning.trim()
          : item.buyWarning,
      buyWarningLevel:
        req.body?.buyWarningLevel === 'info' || req.body?.buyWarningLevel === 'serious'
          ? req.body.buyWarningLevel
          : item.buyWarningLevel,
      deliveryType: req.body?.deliveryType ?? item.deliveryType,
      price:
        typeof req.body?.price === 'number' && Number.isFinite(req.body.price)
          ? Math.max(0, req.body.price)
          : item.price,
      stock: nextStock,
      imageUrl: req.body?.imageUrl ?? item.imageUrl,
      logoUrl: req.body?.logoUrl ?? item.logoUrl,
      bounceLogo: typeof req.body?.bounceLogo === 'boolean' ? req.body.bounceLogo : item.bounceLogo,
      credentialTemplate: req.body?.credentialTemplate ?? item.credentialTemplate,
      active: typeof req.body?.active === 'boolean' ? req.body.active : item.active,
    });
    store.logAudit(req.currentUser!.email, 'UPDATE_LISTING', item.title, `Category: ${item.category}, Price: ${item.price}, Stock: ${item.stock}`);
    store.save();
    res.json({ listing: item });
  });

  app.delete('/api/admin/marketplace-listings/:id', requireAuth, requireAdminScope('catalog'), (req: AuthedRequest, res) => {
    const target = store.db.marketplaceListings.find((l) => l.id === req.params.id);
    store.db.marketplaceListings = store.db.marketplaceListings.filter(
      (l) => l.id !== req.params.id,
    );
    if (target) {
      store.logAudit(req.currentUser!.email, 'DELETE_LISTING', target.title, 'Removed from marketplace');
    }
    store.save();
    res.json({ ok: true });
  });

  // --- ADMIN AI SECTION STUDIO & CUSTOM SECTIONS ---
  app.post(
    '/api/admin/ai-sections/chat',
    requireAuth,
    requireAdminScope('ai_sections', 'cms', 'catalog'),
    async (req, res) => {
      const message = String(req.body?.message || '').trim();
      if (!message) {
        res.status(400).json({ error: 'Please type what you want the AI to design or change.' });
        return;
      }
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history = rawHistory
        .slice(-16)
        .filter((m: unknown) => m && typeof m === 'object')
        .map((m: { role?: unknown; content?: unknown }) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: String(m.content || '').slice(0, 1200),
        }));
      const currentDraft =
        req.body?.currentDraft && typeof req.body.currentDraft === 'object'
          ? (req.body.currentDraft as Record<string, unknown>)
          : null;

      try {
        const result = await chatWithAiSectionDesigner({
          message,
          history,
          currentDraft,
          currencySymbol: store.db.settings.currencySymbol,
        });
        res.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI Section Designer failed.';
        const status = msg.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(status).json({ error: msg });
      }
    },
  );

  app.post(
    '/api/admin/sections/ai-setup',
    requireAuth,
    requireAdminScope('ai_sections', 'cms', 'catalog'),
    async (req, res) => {
      const name = String(req.body?.name || '').trim();
      if (!name) {
        res.status(400).json({ error: 'Section name is required for AI setup' });
        return;
      }
      const setup = await generateCustomSectionSetupWithAi({
        name,
        description: String(req.body?.description || ''),
        goal: String(req.body?.goal || ''),
        currencySymbol: store.db.settings.currencySymbol,
      });
      res.json({ setup });
    },
  );

  app.post(
    '/api/admin/sections',
    requireAuth,
    requireAdminScope('ai_sections', 'cms', 'catalog'),
    (req, res) => {
      const starterProductsRaw = Array.isArray(req.body?.products) ? req.body.products : [];
      const rawChat = Array.isArray(req.body?.chatHistory) ? req.body.chatHistory : [];
      const secId = makeId('sec');
      const section: CustomSection = {
        id: secId,
        name: String(req.body?.name || 'Special Deals').trim().slice(0, 48),
        icon: sanitizeSectionIcon(req.body?.icon, 'layers'),
        description: String(req.body?.description || '').trim().slice(0, 220),
        badgeTag:
          typeof req.body?.badgeTag === 'string' && req.body.badgeTag.trim()
            ? req.body.badgeTag.trim().toUpperCase().slice(0, 12)
            : undefined,
        accentColor:
          typeof req.body?.accentColor === 'string' && req.body.accentColor.trim()
            ? sanitizeHexColor(req.body.accentColor, '#0077FF')
            : undefined,
        heroBadge:
          typeof req.body?.heroBadge === 'string' && req.body.heroBadge.trim()
            ? req.body.heroBadge.trim().slice(0, 36)
            : undefined,
        heroSubtitle:
          typeof req.body?.heroSubtitle === 'string' && req.body.heroSubtitle.trim()
            ? req.body.heroSubtitle.trim().slice(0, 200)
            : undefined,
        layoutStyle: req.body?.layoutStyle ? sanitizeLayoutStyle(req.body.layoutStyle) : undefined,
        gradientFrom:
          typeof req.body?.gradientFrom === 'string' && req.body.gradientFrom.trim()
            ? sanitizeHexColor(req.body.gradientFrom, '#0077FF')
            : undefined,
        gradientTo:
          typeof req.body?.gradientTo === 'string' && req.body.gradientTo.trim()
            ? sanitizeHexColor(req.body.gradientTo, '#0EA5E9')
            : undefined,
        ctaLabel:
          typeof req.body?.ctaLabel === 'string' && req.body.ctaLabel.trim()
            ? req.body.ctaLabel.trim().slice(0, 24)
            : undefined,
        sectionNotice:
          typeof req.body?.sectionNotice === 'string' && req.body.sectionNotice.trim()
            ? req.body.sectionNotice.trim().slice(0, 280)
            : undefined,
        highlights: Array.isArray(req.body?.highlights)
          ? sanitizeHighlights(req.body.highlights)
          : undefined,
        infoBlocks: Array.isArray(req.body?.infoBlocks)
          ? sanitizeInfoBlocks(req.body.infoBlocks)
          : undefined,
        categories: Array.isArray(req.body?.categories)
          ? sanitizeCategories(req.body.categories)
          : undefined,
        blockOrder: Array.isArray(req.body?.blockOrder)
          ? sanitizeBlockOrder(req.body.blockOrder)
          : undefined,
        hiddenBlocks: Array.isArray(req.body?.hiddenBlocks)
          ? sanitizeHiddenBlocks(req.body.hiddenBlocks)
          : undefined,
        appearance:
          req.body?.appearance && typeof req.body.appearance === 'object'
            ? sanitizeAppearance(req.body.appearance)
            : undefined,
        chatHistory:
          rawChat.length > 0
            ? rawChat.slice(-30).map((m: { role?: unknown; content?: unknown; createdAt?: unknown }) => ({
                role: m.role === 'assistant' ? 'assistant' : 'user',
                content: String(m.content || '').slice(0, 1500),
                createdAt:
                  typeof m.createdAt === 'string' && m.createdAt
                    ? m.createdAt
                    : new Date().toISOString(),
              }))
            : undefined,
        defaultBuyWarning:
          typeof req.body?.defaultBuyWarning === 'string'
            ? req.body.defaultBuyWarning.trim()
            : undefined,
        defaultBuyWarningLevel:
          req.body?.defaultBuyWarningLevel === 'info'
            ? 'info'
            : req.body?.defaultBuyWarningLevel === 'serious'
              ? 'serious'
              : undefined,
        aiNotes: typeof req.body?.aiNotes === 'string' ? req.body.aiNotes.trim() : undefined,
        active: req.body?.active !== false,
        products: starterProductsRaw.map((p: Partial<CustomSectionProduct>) => ({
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
      store.db.customSections.push(section);
      store.save();
      res.status(201).json({ section });
    },
  );

  app.patch(
    '/api/admin/sections/:id',
    requireAuth,
    requireAdminScope('ai_sections', 'cms', 'catalog'),
    (req, res) => {
      const section = store.db.customSections.find((s) => s.id === req.params.id);
      if (!section) {
        res.status(404).json({ error: 'Section not found' });
        return;
      }
      if (typeof req.body?.name === 'string' && req.body.name.trim()) {
        section.name = req.body.name.trim().slice(0, 48);
      }
      if (typeof req.body?.icon === 'string' && req.body.icon.trim()) {
        section.icon = sanitizeSectionIcon(req.body.icon, section.icon);
      }
      if (typeof req.body?.description === 'string') {
        section.description = req.body.description.trim().slice(0, 220);
      }
      if (typeof req.body?.badgeTag === 'string') {
        section.badgeTag = req.body.badgeTag.trim().toUpperCase().slice(0, 12);
      }
      if (typeof req.body?.accentColor === 'string' && req.body.accentColor.trim()) {
        section.accentColor = sanitizeHexColor(req.body.accentColor, section.accentColor || '#0077FF');
      }
      if (typeof req.body?.heroBadge === 'string') {
        section.heroBadge = req.body.heroBadge.trim().slice(0, 36);
      }
      if (typeof req.body?.heroSubtitle === 'string') {
        section.heroSubtitle = req.body.heroSubtitle.trim().slice(0, 200);
      }
      if (req.body?.layoutStyle) {
        section.layoutStyle = sanitizeLayoutStyle(req.body.layoutStyle, section.layoutStyle || 'grid');
      }
      if (typeof req.body?.gradientFrom === 'string' && req.body.gradientFrom.trim()) {
        section.gradientFrom = sanitizeHexColor(req.body.gradientFrom, section.gradientFrom || '#0077FF');
      }
      if (typeof req.body?.gradientTo === 'string' && req.body.gradientTo.trim()) {
        section.gradientTo = sanitizeHexColor(req.body.gradientTo, section.gradientTo || '#0EA5E9');
      }
      if (typeof req.body?.ctaLabel === 'string') {
        section.ctaLabel = req.body.ctaLabel.trim().slice(0, 24);
      }
      if (typeof req.body?.sectionNotice === 'string') {
        section.sectionNotice = req.body.sectionNotice.trim().slice(0, 280);
      }
      if (Array.isArray(req.body?.highlights)) {
        section.highlights = sanitizeHighlights(req.body.highlights);
      }
      if (Array.isArray(req.body?.infoBlocks)) {
        section.infoBlocks = sanitizeInfoBlocks(req.body.infoBlocks);
      }
      if (Array.isArray(req.body?.categories)) {
        section.categories = sanitizeCategories(req.body.categories);
      }
      if (Array.isArray(req.body?.blockOrder)) {
        section.blockOrder = sanitizeBlockOrder(req.body.blockOrder);
      }
      if (Array.isArray(req.body?.hiddenBlocks)) {
        section.hiddenBlocks = sanitizeHiddenBlocks(req.body.hiddenBlocks);
      }
      if (req.body?.appearance && typeof req.body.appearance === 'object') {
        section.appearance = sanitizeAppearance(req.body.appearance, section.appearance);
      }
      if (Array.isArray(req.body?.chatHistory)) {
        section.chatHistory = req.body.chatHistory
          .slice(-30)
          .map((m: { role?: unknown; content?: unknown; createdAt?: unknown }) => ({
            role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            content: String(m.content || '').slice(0, 1500),
            createdAt:
              typeof m.createdAt === 'string' && m.createdAt ? m.createdAt : new Date().toISOString(),
          }));
      }
      if (Array.isArray(req.body?.products)) {
        const existingById = new Map(section.products.map((p) => [p.id, p]));
        section.products = req.body.products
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
      if (typeof req.body?.defaultBuyWarning === 'string') {
        section.defaultBuyWarning = req.body.defaultBuyWarning.trim();
      }
      if (
        req.body?.defaultBuyWarningLevel === 'info' ||
        req.body?.defaultBuyWarningLevel === 'serious'
      ) {
        section.defaultBuyWarningLevel = req.body.defaultBuyWarningLevel;
      }
      if (typeof req.body?.aiNotes === 'string') section.aiNotes = req.body.aiNotes.trim();
      if (typeof req.body?.active === 'boolean') section.active = req.body.active;
      store.save();
      res.json({ section });
    },
  );

  app.delete(
    '/api/admin/sections/:id',
    requireAuth,
    requireAdminScope('ai_sections', 'cms', 'catalog'),
    (req, res) => {
      store.db.customSections = store.db.customSections.filter((s) => s.id !== req.params.id);
      store.save();
      res.json({ ok: true });
    },
  );

  app.post('/api/admin/section-products', requireAuth, requireAdminScope('cms', 'catalog'), (req, res) => {
    const sectionId = String(req.body?.sectionId || '');
    const section = store.db.customSections.find((s) => s.id === sectionId);
    if (!section) {
      res.status(404).json({ error: 'Target section not found' });
      return;
    }
    const product: CustomSectionProduct = {
      id: makeId('sprod'),
      sectionId,
      title: String(req.body?.title || 'Section Product').trim(),
      shortSpec: String(req.body?.shortSpec || 'Instant access').trim(),
      description: String(req.body?.description || '').trim(),
      buyWarning: String(req.body?.buyWarning ?? '').trim(),
      buyWarningLevel:
        req.body?.buyWarningLevel === 'info' || req.body?.buyWarningLevel === 'serious'
          ? req.body.buyWarningLevel
          : section.defaultBuyWarningLevel || 'serious',
      price: Math.max(50, Number(req.body?.price || 1500)),
      stock: Math.max(0, Number(req.body?.stock || 25)),
      imageUrl:
        String(req.body?.imageUrl || '').trim() ||
        '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
      logoUrl: String(req.body?.logoUrl || '').trim(),
      bounceLogo: Boolean(req.body?.bounceLogo),
      credentialTemplate: String(
        req.body?.credentialTemplate || 'KEY-{{KEY4}}-{{KEY4}}-{{RAND4}}',
      ),
      active: req.body?.active !== false,
    };
    section.products.push(product);
    store.save();
    res.status(201).json({ product });
  });

  app.patch('/api/admin/section-products/:id', requireAuth, requireAdminScope('cms', 'catalog'), (req, res) => {
    let targetProduct: CustomSectionProduct | undefined;
    for (const s of store.db.customSections) {
      const found = s.products.find((p) => p.id === req.params.id);
      if (found) {
        targetProduct = found;
        break;
      }
    }
    if (!targetProduct) {
      res.status(404).json({ error: 'Section product not found' });
      return;
    }
    Object.assign(targetProduct, {
      title:
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : targetProduct.title,
      shortSpec:
        typeof req.body?.shortSpec === 'string' ? req.body.shortSpec.trim() : targetProduct.shortSpec,
      description:
        typeof req.body?.description === 'string'
          ? req.body.description.trim()
          : targetProduct.description,
      buyWarning:
        typeof req.body?.buyWarning === 'string'
          ? req.body.buyWarning.trim()
          : targetProduct.buyWarning,
      buyWarningLevel:
        req.body?.buyWarningLevel === 'info' || req.body?.buyWarningLevel === 'serious'
          ? req.body.buyWarningLevel
          : targetProduct.buyWarningLevel,
      price:
        typeof req.body?.price === 'number' && Number.isFinite(req.body.price)
          ? Math.max(0, req.body.price)
          : targetProduct.price,
      stock:
        typeof req.body?.stock === 'number' && Number.isFinite(req.body.stock)
          ? Math.max(0, Math.floor(req.body.stock))
          : targetProduct.stock,
      imageUrl: typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : targetProduct.imageUrl,
      logoUrl: typeof req.body?.logoUrl === 'string' ? req.body.logoUrl : targetProduct.logoUrl,
      bounceLogo:
        typeof req.body?.bounceLogo === 'boolean' ? req.body.bounceLogo : targetProduct.bounceLogo,
      credentialTemplate:
        typeof req.body?.credentialTemplate === 'string'
          ? req.body.credentialTemplate
          : targetProduct.credentialTemplate,
      active: typeof req.body?.active === 'boolean' ? req.body.active : targetProduct.active,
    });
    store.save();
    res.json({ product: targetProduct });
  });

  app.delete('/api/admin/section-products/:id', requireAuth, requireAdminScope('cms', 'catalog'), (req, res) => {
    store.db.customSections.forEach((s) => {
      s.products = s.products.filter((p) => p.id !== req.params.id);
    });
    store.save();
    res.json({ ok: true });
  });

  // --- ADMIN PROMO CODES ---
  app.post('/api/admin/promo-codes', requireAuth, requireAdminScope('promos', 'catalog'), (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ error: 'Promo code text is required' });
      return;
    }
    const promo: PromoCode = {
      id: makeId('prm'),
      code,
      discountType: req.body?.discountType === 'fixed' ? 'fixed' : 'percent',
      value: Math.max(1, Number(req.body?.value || 10)),
      uses: 0,
      maxUses: Math.max(1, Number(req.body?.maxUses || 100)),
      active: true,
      createdAt: new Date().toISOString(),
    };
    store.db.promoCodes.unshift(promo);
    store.save();
    res.status(201).json({ promo });
  });

  app.patch('/api/admin/promo-codes/:id/toggle', requireAuth, requireAdminScope('promos', 'catalog'), (req: AuthedRequest, res) => {
    const promo = store.db.promoCodes.find((p) => p.id === req.params.id);
    if (!promo) {
      res.status(404).json({ error: 'Promo code not found' });
      return;
    }
    promo.active = !promo.active;
    store.logAudit(req.currentUser!.email, 'TOGGLE_PROMO', promo.code, `Active: ${promo.active}`);
    store.save();
    res.json({ promo });
  });

  app.delete('/api/admin/promo-codes/:id', requireAuth, requireAdminScope('promos', 'catalog'), (req, res) => {
    store.db.promoCodes = store.db.promoCodes.filter((p) => p.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  // --- OVERWATCH CREATOR TOOLKIT ENDPOINTS ---
  app.post('/api/admin/users/airdrop-bonus', requireAuth, requireAdminScope('users'), (req: AuthedRequest, res) => {
    const amount = Number(req.body?.amount || 0);
    const title = String(req.body?.title || 'Creator Wallet Bonus').trim();
    const message = String(req.body?.message || '').trim();
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      res.status(400).json({ error: 'Enter a valid bonus amount between 1 and 1,000,000' });
      return;
    }
    const now = new Date().toISOString();
    const activeUsers = store.db.users.filter((u) => u.status === 'active' && u.role !== 'admin');
    for (const u of activeUsers) {
      u.balance += amount;
      const dropTxId = makeId('tx');
      store.db.transactions.unshift({
        id: dropTxId,
        userId: u.id,
        userName: u.name,
        userEmail: u.email,
        type: 'admin_credit',
        amount,
        status: 'completed',
        description: title,
        adminNote: `Overwatch Airdrop by ${store.db.settings.creatorName || 'Creator'}`,
        createdAt: now,
      });
      store.recordAccountingEntry({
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
      store.db.notifications.unshift({
        id: makeId('ntf'),
        title,
        message:
          message ||
          `You received a ${store.db.settings.currencySymbol}${amount.toLocaleString()} wallet bonus drop!`,
        type: 'success',
        targetUserId: 'all',
        readBy: [],
        createdAt: now,
      });
    }
    store.logAudit(
      req.currentUser!.email,
      'CREATOR_AIRDROP',
      `${activeUsers.length} active accounts`,
      `Credited ${store.db.settings.currencySymbol}${amount.toLocaleString()} each (${title})`,
    );
    store.save();
    res.json({ creditedCount: activeUsers.length, totalDistributed: activeUsers.length * amount });
  });

  app.post('/api/admin/audit-logs/clear', requireAuth, requireAdminScope('audit'), (req: AuthedRequest, res) => {
    const count = store.db.auditLogs.length;
    store.db.auditLogs = [];
    store.logAudit(req.currentUser!.email, 'CLEAR_AUDIT_LOGS', 'Audit Trail', `Cleared ${count} older logs`);
    store.save();
    res.json({ ok: true });
  });

  // --- ADMIN BROADCASTS, DIRECT EMAILS, TUTORIALS, TICKETS ---
  app.post('/api/admin/notifications', requireAuth, requireAdminScope('notifications'), (req, res) => {
    const item = {
      id: makeId('ntf'),
      title: String(req.body?.title || 'Platform Notice').trim(),
      message: String(req.body?.message || '').trim(),
      type: (['info', 'success', 'warning'].includes(req.body?.type)
        ? req.body.type
        : 'info') as 'info' | 'success' | 'warning',
      targetUserId: String(req.body?.targetUserId || 'all').trim(),
      readBy: [],
      createdAt: new Date().toISOString(),
    };
    if (!item.message) {
      res.status(400).json({ error: 'Notification message is required' });
      return;
    }
    store.db.notifications.unshift(item);
    store.save();
    res.status(201).json({ notification: item });
  });

  app.delete('/api/admin/notifications/:id', requireAuth, requireAdminScope('notifications'), (req, res) => {
    store.db.notifications = store.db.notifications.filter((n) => n.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/admin/email', requireAuth, requireAdminScope('notifications'), async (req: AuthedRequest, res) => {
    const to = String(req.body?.to || '').trim().toLowerCase();
    const subject = String(req.body?.subject || '').trim();
    const body = String(req.body?.body || '').trim();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !body) {
      res.status(400).json({ error: 'Valid recipient email, subject, and body are required' });
      return;
    }
    const now = new Date().toISOString();
    const log = {
      id: makeId('mail'),
      to,
      subject,
      body,
      sentBy: req.currentUser!.email,
      createdAt: now,
    };
    store.db.emailLogs.unshift(log);

    const targetUser = store.db.users.find((u) => u.email.toLowerCase() === to);
    if (targetUser) {
      store.db.notifications.unshift({
        id: makeId('ntf'),
        title: `Direct Message: ${subject}`,
        message: body,
        type: 'info',
        targetUserId: targetUser.id,
        readBy: [],
        createdAt: now,
      });
    }

    void sendTransactionalEmail({
      to,
      subject,
      text: body,
      html: `<div style="font-family:sans-serif;padding:24px;color:#0F172A;"><h2 style="margin:0 0 12px;">${subject}</h2><p style="white-space:pre-line;line-height:1.6;">${body}</p></div>`,
      settings: store.db.settings,
    });

    store.save();
    res.status(201).json({ log });
  });

  app.post('/api/admin/tutorials', requireAuth, requireAdminScope('tutorials'), (req, res) => {
    const tutorial = {
      id: makeId('tut'),
      title: String(req.body?.title || 'New Guide').trim(),
      category: String(req.body?.category || 'General').trim(),
      duration: String(req.body?.duration || '2 min read').trim(),
      summary: String(req.body?.summary || '').trim(),
      content: String(req.body?.content || '').trim(),
      videoUrl: String(req.body?.videoUrl || '').trim(),
      createdAt: new Date().toISOString(),
    };
    store.db.tutorials.unshift(tutorial);
    store.save();
    res.status(201).json({ tutorial });
  });

  app.post('/api/admin/tutorials/sync-latest', requireAuth, requireAdminScope('tutorials', 'settings'), (_req, res) => {
    const latest = getLatestStockTutorials(new Date().toISOString());
    const updatedIds: string[] = [];
    for (const guide of latest) {
      const idx = store.db.tutorials.findIndex((t) => t.id === guide.id);
      if (idx >= 0) {
        store.db.tutorials[idx] = { ...store.db.tutorials[idx], ...guide, id: store.db.tutorials[idx].id };
      } else {
        store.db.tutorials.unshift(guide);
      }
      updatedIds.push(guide.id);
    }
    store.save();
    res.json({ ok: true, tutorials: store.db.tutorials, updatedIds });
  });

  app.patch('/api/admin/tutorials/:id', requireAuth, requireAdminScope('tutorials'), (req, res) => {
    const tutorial = store.db.tutorials.find((t) => t.id === req.params.id);
    if (!tutorial) {
      res.status(404).json({ error: 'Tutorial not found' });
      return;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      tutorial.title = req.body.title.trim();
    }
    if (typeof req.body?.category === 'string' && req.body.category.trim()) {
      tutorial.category = req.body.category.trim();
    }
    if (typeof req.body?.duration === 'string') {
      tutorial.duration = req.body.duration.trim();
    }
    if (typeof req.body?.summary === 'string') {
      tutorial.summary = req.body.summary.trim();
    }
    if (typeof req.body?.content === 'string') {
      tutorial.content = req.body.content.trim();
    }
    if (typeof req.body?.videoUrl === 'string') {
      tutorial.videoUrl = req.body.videoUrl.trim();
    }
    store.save();
    res.json({ tutorial });
  });

  app.delete('/api/admin/tutorials/:id', requireAuth, requireAdminScope('tutorials'), (req, res) => {
    store.db.tutorials = store.db.tutorials.filter((t) => t.id !== req.params.id);
    store.save();
    res.json({ ok: true });
  });

  app.patch('/api/admin/tickets/:id/status', requireAuth, requireAdminScope('support', 'live'), (req, res) => {
    const ticket = store.db.tickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (['open', 'in_progress', 'resolved', 'closed'].includes(req.body?.status)) {
      ticket.status = req.body.status;
      ticket.updatedAt = new Date().toISOString();
      store.save();
    }
    res.json({ ticket });
  });

  app.post('/api/admin/activity/refresh', requireAuth, requireAdminScope('audit', 'overview'), (req: AuthedRequest, res) => {
    store.db.adminAlerts = [];
    store.db.auditLogs = [];
    store.db.emailLogs = [];
    store.save();
    res.json({ ok: true });
  });

  // --- ADMIN PLATFORM SETTINGS (GOD-MODE GLOBAL EDITOR) ---
  app.patch('/api/admin/settings', requireAuth, requireAdminScope('settings', 'cms', 'copy', 'pinned_info', 'popups_texts', 'revenue', 'catalog', 'sms_numbers', 'support', 'power_suite'), (req: AuthedRequest, res) => {
    const s = store.db.settings;
    const body = (req.body || {}) as Record<string, unknown>;
    const caller = req.currentUser!;
    if (!isMainAdminUser(caller) && caller.allowedAdminTab && caller.allowedAdminTab !== 'settings') {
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
      const allowedKeys = tabWhitelists[caller.allowedAdminTab];
      const forbiddenKeys = Object.keys(body).filter((k) => !allowedKeys || !allowedKeys.has(k));
      if (forbiddenKeys.length > 0) {
        res.status(403).json({
          error: `Access restricted: "${caller.allowedAdminTab}" sub-admin cannot modify settings fields (${forbiddenKeys.join(', ')}).`,
        });
        return;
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
    if (typeof body.enableMarketplace === 'boolean') s.enableMarketplace = body.enableMarketplace;
    if (typeof body.allowPromoCodes === 'boolean') s.allowPromoCodes = body.allowPromoCodes;
    if (typeof body.showLandingShowcase === 'boolean') {
      s.showLandingShowcase = body.showLandingShowcase;
    }
    if (typeof body.showLandingRates === 'boolean') s.showLandingRates = body.showLandingRates;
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
    if (typeof body.welcomePromoAmount === 'number' && Number.isFinite(body.welcomePromoAmount)) {
      s.welcomePromoAmount = Math.max(0, body.welcomePromoAmount);
    }
    if (typeof body.landingVideoUrl === 'string') s.landingVideoUrl = body.landingVideoUrl.trim();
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
          res.status(400).json({ error: 'Payment link URL must start with https:// or http://' });
          return;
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
    if (typeof body.heroSubheadline === 'string') s.heroSubheadline = body.heroSubheadline.trim();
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
      s.landingShowcaseCards = body.landingShowcaseCards
        .slice(0, 9)
        .map(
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
    if (typeof body.workflowSubtitle === 'string') s.workflowSubtitle = body.workflowSubtitle.trim();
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
    if (isMainAdminUser(req.currentUser!) || req.currentUser?.allowedAdminTab === 'settings') {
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
        s[key] = body[key].trim();
      }
    }

    s.brandMigratedV2 = true;
    s.brandMigratedV3 = true;
    store.logAudit(req.currentUser!.email, 'UPDATE_SETTINGS', 'Overwatch Settings', 'Saved global configuration');
    store.save();
    res.json({ settings: s });
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      return;
    }
    const errObj = err as { status?: number; statusCode?: number; type?: string; message?: string };
    if (errObj?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (errObj?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    const rawStatus = Number(errObj?.status || errObj?.statusCode || 500);
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    console.error(`API error [${req.method} ${req.originalUrl}]:`, err);
    const safeMessage =
      status < 500 && typeof errObj?.message === 'string' && errObj.message.trim()
        ? errObj.message.trim()
        : 'Internal server error. Please try again.';
    res.status(status).json({ error: safeMessage });
  });

  // 24/7 Automatic Background Receipt Re-Verification Loop (never leaves pending receipts stuck offline)
  if (process.env.VERCEL !== '1') {
    let reverifyInFlight = false;
    const sweepTimer = setInterval(async () => {
      if (reverifyInFlight) return;
      const pendingUnavailable = store.db.transactions
        .filter(
          (t) =>
            t.type === 'deposit' &&
            t.status === 'pending' &&
            t.aiAudit?.verdict === 'unavailable' &&
            Boolean(t.receiptImage && t.receiptImage.startsWith('data:image/')),
        )
        .slice(0, 3);
      if (pendingUnavailable.length === 0) return;

      reverifyInFlight = true;
      try {
        const db = store.db;
        let updated = false;
        for (const tx of pendingUnavailable) {
          const existingDeposits = db.transactions
            .filter((d) => d.type === 'deposit' && d.id !== tx.id)
            .map((d) => ({
              id: d.id,
              receiptHash: d.receiptHash,
              reference: d.aiAudit?.extractedReference,
              amount: d.amount,
              status: d.status,
              createdAt: d.createdAt,
              senderName: d.aiAudit?.extractedSenderName,
            }));

          const { aiAudit, receiptHash, allChecksPassed } = await verifyMoniepointReceiptWithAi({
            receiptDataUrl: tx.receiptImage!,
            claimedAmount: tx.amount,
            expectedBank: db.settings.bankName,
            expectedAccountNumber: db.settings.bankAccountNumber,
            expectedAccountName: db.settings.bankAccountName,
            existingDeposits,
          });

          if (aiAudit.verdict === 'unavailable') continue;

          tx.aiAudit = aiAudit;
          if (receiptHash) tx.receiptHash = receiptHash;
          updated = true;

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
                creditReferrerOnFirstVerifiedDeposit(targetUser, new Date().toISOString());
                store.syncAccountingStatus(tx.id, 'verified');
                store.addAdminAlert(
                  'Deposit Auto-Verified (24/7 Queue)',
                  `${tx.userEmail} · ${db.settings.currencySymbol}${tx.amount.toLocaleString()} (Quality ${aiAudit.qualityScore ?? 100}%)`,
                  'deposit',
                );
              }
            } else if (aiAudit.verdict === 'mismatch' && aiAudit.confidence >= 85) {
              tx.status = 'rejected';
              store.syncAccountingStatus(tx.id, 'rejected');
              store.addAdminAlert(
                'Deposit Auto-Rejected (24/7 Queue)',
                `${tx.userEmail} · ${db.settings.currencySymbol}${tx.amount.toLocaleString()} flagged (${aiAudit.confidence}%)`,
                'deposit',
              );
            }
          }
        }
        if (updated) {
          store.save();
        }
      } catch (err) {
        console.error('24/7 receipt re-verification sweep error:', err);
      } finally {
        reverifyInFlight = false;
      }
    }, 30000);
    if (typeof sweepTimer.unref === 'function') {
      sweepTimer.unref();
    }
  }

  return app;
}
