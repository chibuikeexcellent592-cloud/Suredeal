import { safeHexEqual } from './paymonetra';

export const MANESMS_API_BASE = 'https://manesms.com/stubs/handler_api.php';

export interface ManesmsCountry {
  id: string;
  numericId: number;
  name: string;
  iso: string;
}

export interface ManesmsService {
  code: string;
  name: string;
}

export interface ManesmsPriceTier {
  tierId: string;
  usdPrice: number;
  ngnPrice: number;
  stock: number;
  hasMulti: boolean;
}

export interface ManesmsPricingConfig {
  usdToNgnRate: number;
  markupPercent: number;
  fixedMarkupNgn: number;
  minPriceNgn: number;
}

export interface ManesmsRentResult {
  activationId: string;
  phoneNumber: string;
  costUsd: number;
  countryCode?: string;
  serviceCode?: string;
  expiresAt?: string;
}

export interface ManesmsStatusResult {
  state: 'waiting' | 'received' | 'cancelled' | 'unknown';
  code?: string;
  text?: string;
  verificationType?: number;
  dateTime?: string;
  raw: string;
}

export interface ManesmsActiveActivation {
  activationId: string;
  phoneNumber: string;
  serviceCode: string;
  countryCode: string;
  costUsd: number;
  status: string;
  smsCode?: string;
  smsText?: string;
  createdAt?: string;
}

const SERVICE_ALIAS_MAP: Record<string, string> = {
  // Exact SureDeal seeded IDs
  svc_wa: 'wa',
  svc_tg: 'tg',
  svc_go: 'go',
  svc_ig: 'ig',
  svc_tt: 'lf',
  svc_oa: 'dr',
  svc_dc: 'ds',
  svc_x: 'tw',
  // Common lowercase name matches -> official ManeSMS service codes
  whatsapp: 'wa',
  telegram: 'tg',
  google: 'go',
  gmail: 'go',
  youtube: 'go',
  instagram: 'ig',
  tiktok: 'lf',
  douyin: 'lf',
  openai: 'dr',
  chatgpt: 'dr',
  discord: 'ds',
  twitter: 'tw',
  'x (twitter)': 'tw',
  x: 'tw',
  facebook: 'fb',
  uber: 'ub',
  paypal: 'ts',
  microsoft: 'mm',
  outlook: 'mm',
  amazon: 'am',
  viber: 'vi',
  netflix: 'nf',
  snapchat: 'fu',
  linkedin: 'tn',
  apple: 'wx',
  yahoo: 'mb',
  spotify: 'alj',
  steam: 'mt',
  tinder: 'oi',
  binance: 'aon',
  coinbase: 're',
  signal: 'bw',
  wechat: 'wb',
  line: 'me',
  shopee: 'ka',
  temu: 'ep',
  aliexpress: 'hx',
  airbnb: 'uk',
  bolt: 'tx',
  grab: 'jg',
  lazada: 'dl',
  vk: 'vk',
  ebay: 'dh',
  reddit: 'ry',
  twitch: 'hb',
  pinterest: 'aok',
  bumble: 'mo',
  hinge: 'vz',
  claude: 'acz',
};

export function resolveManesmsPricingConfig(settings?: {
  smsUsdToNgnRate?: number;
  smsMarkupPercent?: number;
  smsFixedMarkupNgn?: number;
  smsMinPriceNgn?: number;
}): ManesmsPricingConfig {
  const rate = Number(settings?.smsUsdToNgnRate);
  const pct = Number(settings?.smsMarkupPercent);
  const fixed = Number(settings?.smsFixedMarkupNgn);
  const minPrice = Number(settings?.smsMinPriceNgn);
  return {
    usdToNgnRate: Number.isFinite(rate) && rate >= 100 && rate <= 50_000 ? rate : 1650,
    markupPercent: Number.isFinite(pct) && pct >= 0 && pct <= 500 ? pct : 35,
    fixedMarkupNgn: Number.isFinite(fixed) && fixed >= 0 && fixed <= 50_000 ? fixed : 0,
    minPriceNgn: Number.isFinite(minPrice) && minPrice >= 50 && minPrice <= 100_000 ? minPrice : 300,
  };
}

export function convertManesmsUsdToNgn(
  costUsd: number,
  config: ManesmsPricingConfig,
): number {
  const safeUsd = Number.isFinite(costUsd) && costUsd > 0 ? costUsd : 0;
  const base = safeUsd * config.usdToNgnRate;
  const withMarkup = base * (1 + config.markupPercent / 100) + config.fixedMarkupNgn;
  return Math.max(config.minPriceNgn, Math.round(withMarkup * 100) / 100);
}

/**
 * Resolves a SureDeal SmsService into its official ManeSMS shortcode.
 */
export function resolveManesmsServiceCode(service: {
  id?: string;
  name?: string;
  providerCode?: string;
}): string {
  const explicit = String(service.providerCode || '').trim().toLowerCase();
  if (explicit && /^[a-z0-9_-]{2,16}$/.test(explicit)) {
    return explicit;
  }
  const byId = SERVICE_ALIAS_MAP[String(service.id || '').trim().toLowerCase()];
  if (byId) return byId;

  const rawName = String(service.name || '').trim().toLowerCase();
  if (SERVICE_ALIAS_MAP[rawName]) return SERVICE_ALIAS_MAP[rawName];

  for (const [key, code] of Object.entries(SERVICE_ALIAS_MAP)) {
    if (key.startsWith('svc_') || key.length < 3) continue;
    if (rawName.includes(key)) return code;
  }
  return '';
}

/**
 * ManeSMS accepts either ISO 2-letter country codes (US, GB, NG) or numeric SMS-Activate IDs.
 */
export function resolveManesmsCountry(country: { id?: string; code?: string; name?: string }): string {
  const code = String(country.code || '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(code)) {
    if (code === 'UK') return 'GB';
    return code;
  }
  if (/^\d{1,5}$/.test(code)) return code;
  return '';
}

export function translateManesmsError(raw: string): string {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper.includes('BAD_KEY') || upper.includes('NO_KEY')) {
    return 'SMS provider API key is invalid or rejected. Please verify MANESMS_API_KEY.';
  }
  if (upper.includes('NO_BALANCE')) {
    return 'SMS provider balance is currently low. Please try again later or contact support.';
  }
  if (upper.includes('NO_NUMBERS') || upper.includes('NO_NUMBER')) {
    return 'No numbers are currently in stock for this service and country. Please try another option or country.';
  }
  if (upper.includes('BAD_SERVICE')) {
    return 'This service is not currently available from our SMS provider.';
  }
  if (upper.includes('BAD_COUNTRY')) {
    return 'This country is not currently available from our SMS provider.';
  }
  if (upper.includes('PRICE_CHANGED')) {
    return 'Provider price tier just changed — please refresh tiers and try again.';
  }
  if (upper.includes('EARLY_CANCEL_DENIED')) {
    return 'Provider requires waiting a moment before cancelling this number.';
  }
  if (upper.includes('NO_ACTIVATION')) {
    return 'Activation was not found or has already expired on the SMS provider.';
  }
  if (upper.includes('WRONG_EXCEPTION_PHONE')) {
    return 'Invalid activation parameters sent to SMS provider.';
  }
  if (upper.includes('BANNED')) {
    return 'SMS provider temporarily limited requests. Please contact support.';
  }
  return raw ? `SMS provider error: ${raw.slice(0, 140)}` : 'SMS provider could not fulfill this request.';
}

export async function callManesms(
  apiKey: string,
  params: Record<string, string | number | boolean | undefined>,
  timeoutMs = 15_000,
): Promise<{ ok: boolean; status: number; text: string }> {
  const key = String(apiKey || '').trim();
  if (!key) {
    return { ok: false, status: 503, text: 'BAD_KEY' };
  }
  const qs = new URLSearchParams();
  qs.set('api_key', key);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    qs.set(k, String(v));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${MANESMS_API_BASE}?${qs.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain, */*' },
      signal: controller.signal,
    });
    const text = (await res.text()).trim();
    return { ok: res.ok, status: res.status, text };
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR';
    return { ok: false, status: 504, text: msg };
  } finally {
    clearTimeout(timer);
  }
}

export function parseManesmsBalance(text: string): number | null {
  const trimmed = String(text || '').trim();
  if (trimmed.startsWith('ACCESS_BALANCE:')) {
    const val = Number(trimmed.slice('ACCESS_BALANCE:'.length));
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

export function parseManesmsCountries(text: string): ManesmsCountry[] {
  try {
    const arr = JSON.parse(text) as Array<Record<string, unknown>>;
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: ManesmsCountry[] = [];
    for (const item of arr) {
      const numericId = Number(item.id);
      const name = String(item.eng || item.name || item.title || '').trim();
      const iso = String(item.iso || '').trim().toUpperCase();
      if (!Number.isFinite(numericId) || !name) continue;
      const key = `${numericId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: key,
        numericId,
        name,
        iso: /^[A-Z]{2}$/.test(iso) ? iso : '',
      });
    }
    // Preserve ManeSMS official API ordering (popular markets first, followed by full list)
    return out;
  } catch {
    return [];
  }
}

export function parseManesmsServices(text: string): ManesmsService[] {
  try {
    const obj = JSON.parse(text) as { services?: Array<Record<string, unknown>> };
    const list = Array.isArray(obj?.services)
      ? obj.services
      : Array.isArray(obj as unknown)
        ? (obj as unknown as Array<Record<string, unknown>>)
        : [];
    const seen = new Set<string>();
    const out: ManesmsService[] = [];
    for (const item of list) {
      const code = String(item.code || item.id || '').trim();
      const name = String(item.name || item.title || code).trim();
      if (!code || !name || seen.has(code)) continue;
      seen.add(code);
      out.push({ code, name });
    }
    // Preserve ManeSMS official API ordering (popular services first: WhatsApp, Facebook, Telegram, etc.)
    return out;
  } catch {
    return [];
  }
}

export function parseManesmsPricesV2(
  text: string,
  countryKey: string,
  serviceCode: string,
  pricing: ManesmsPricingConfig,
): { tiers: ManesmsPriceTier[]; saleAveragePriceUsd: number | null } {
  try {
    const root = JSON.parse(text) as Record<
      string,
      Record<
        string,
        {
          prices?: Record<string, number>;
          has_multi?: Record<string, boolean>;
          saleAveragePrice?: number;
        }
      >
    >;
    const byCountry =
      root[countryKey] ||
      root[Object.keys(root)[0] || ''] ||
      {};
    const entry =
      byCountry[serviceCode] ||
      byCountry[serviceCode.toLowerCase()] ||
      byCountry[Object.keys(byCountry).find((k) => k.toLowerCase() === serviceCode.toLowerCase()) || ''] ||
      byCountry[Object.keys(byCountry)[0] || ''];
    if (!entry || !entry.prices || typeof entry.prices !== 'object') {
      return { tiers: [], saleAveragePriceUsd: null };
    }
    const multiMap = entry.has_multi && typeof entry.has_multi === 'object' ? entry.has_multi : {};
    const tiers: ManesmsPriceTier[] = [];
    for (const [priceStr, countVal] of Object.entries(entry.prices)) {
      const usdPrice = Number(priceStr);
      const stock = Number(countVal);
      if (!Number.isFinite(usdPrice) || usdPrice <= 0 || !Number.isFinite(stock) || stock <= 0) {
        continue;
      }
      tiers.push({
        tierId: priceStr,
        usdPrice,
        ngnPrice: convertManesmsUsdToNgn(usdPrice, pricing),
        stock: Math.floor(stock),
        hasMulti: Boolean(multiMap[priceStr]),
      });
    }
    // Official ManeSMS order: strictly lowest to highest price
    tiers.sort((a, b) => a.usdPrice - b.usdPrice || a.stock - b.stock);
    const avg = Number(entry.saleAveragePrice);
    return {
      tiers,
      saleAveragePriceUsd: Number.isFinite(avg) && avg > 0 ? avg : null,
    };
  } catch {
    return { tiers: [], saleAveragePriceUsd: null };
  }
}

export function parseManesmsPricesV1Fallback(
  text: string,
  countryKey: string,
  serviceCode: string,
  pricing: ManesmsPricingConfig,
): ManesmsPriceTier[] {
  try {
    const root = JSON.parse(text) as Record<
      string,
      Record<string, { cost?: string | number; count?: number }>
    >;
    const byCountry = root[countryKey] || root[Object.keys(root)[0] || ''] || {};
    const entry = byCountry[serviceCode] || byCountry[Object.keys(byCountry)[0] || ''];
    if (!entry) return [];
    const usdPrice = Number(entry.cost);
    const stock = Number(entry.count);
    if (!Number.isFinite(usdPrice) || usdPrice <= 0 || !Number.isFinite(stock) || stock <= 0) {
      return [];
    }
    return [
      {
        tierId: usdPrice.toFixed(4),
        usdPrice,
        ngnPrice: convertManesmsUsdToNgn(usdPrice, pricing),
        stock: Math.floor(stock),
        hasMulti: false,
      },
    ];
  } catch {
    return [];
  }
}

export function parseManesmsActiveActivations(text: string): ManesmsActiveActivation[] {
  try {
    const obj = JSON.parse(text) as { data?: Array<Record<string, unknown>> };
    const list = Array.isArray(obj?.data) ? obj.data : Array.isArray(obj as unknown) ? (obj as unknown as Array<Record<string, unknown>>) : [];
    return list
      .map((item) => ({
        activationId: String(item.activationId ?? item.id ?? '').trim(),
        phoneNumber: String(item.phoneNumber ?? item.phone ?? '').trim(),
        serviceCode: String(item.serviceCode ?? item.service ?? '').trim(),
        countryCode: String(item.countryCode ?? item.country ?? '').trim(),
        costUsd: Number(item.activationCost ?? item.cost ?? 0) || 0,
        status: String(item.activationStatus ?? item.status ?? '').trim(),
        smsCode: item.smsCode ? String(item.smsCode) : undefined,
        smsText: item.smsText ? String(item.smsText) : undefined,
        createdAt: item.activationTime ? String(item.activationTime) : undefined,
      }))
      .filter((a) => Boolean(a.activationId));
  } catch {
    return [];
  }
}

export function parseManesmsRentResponse(text: string): ManesmsRentResult | null {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const activationId = String(obj.activationId ?? obj.id ?? '').trim();
      const phoneNumber = String(obj.phoneNumber ?? obj.number ?? obj.phone ?? '').trim();
      if (activationId && phoneNumber) {
        const formatted = phoneNumber.startsWith('+') ? phoneNumber : `+${phoneNumber}`;
        const costRaw = Number(obj.activationCost ?? obj.cost ?? obj.price ?? 0);
        return {
          activationId,
          phoneNumber: formatted,
          costUsd: Number.isFinite(costRaw) ? costRaw : 0,
          countryCode: obj.countryCode ? String(obj.countryCode) : undefined,
          serviceCode: obj.serviceCode ? String(obj.serviceCode) : undefined,
          expiresAt:
            typeof obj.activationEndTime === 'string'
              ? obj.activationEndTime
              : typeof obj.expiresAt === 'string'
                ? obj.expiresAt
                : undefined,
        };
      }
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith('ACCESS_NUMBER:')) {
    const parts = trimmed.split(':');
    const activationId = String(parts[1] || '').trim();
    const rawPhone = String(parts.slice(2).join(':') || '').trim();
    if (activationId && rawPhone) {
      return {
        activationId,
        phoneNumber: rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`,
        costUsd: 0,
      };
    }
  }
  return null;
}

export function parseManesmsStatusResponse(text: string): ManesmsStatusResult {
  const trimmed = String(text || '').trim();
  if (!trimmed) return { state: 'unknown', raw: '' };

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const sms = obj.sms && typeof obj.sms === 'object' ? (obj.sms as Record<string, unknown>) : null;
      const code =
        sms?.code != null ? String(sms.code).trim() : obj.code != null ? String(obj.code).trim() : '';
      const smsText =
        sms?.text != null ? String(sms.text).trim() : obj.text != null ? String(obj.text).trim() : '';
      const dateTime = sms?.dateTime != null ? String(sms.dateTime).trim() : undefined;
      const verificationType =
        typeof obj.verificationType === 'number' ? obj.verificationType : undefined;
      if (code) {
        return {
          state: 'received',
          code,
          text: smsText || code,
          dateTime,
          verificationType,
          raw: trimmed,
        };
      }
      const st = String(obj.status || '').toUpperCase();
      if (st.includes('CANCEL')) return { state: 'cancelled', raw: trimmed };
      if (st.includes('WAIT') || sms === null) {
        return { state: 'waiting', verificationType, raw: trimmed };
      }
    } catch {
      return { state: 'unknown', raw: trimmed };
    }
  }

  if (trimmed.startsWith('STATUS_OK:')) {
    const code = trimmed.slice('STATUS_OK:'.length).trim();
    return { state: 'received', code, text: code, raw: trimmed };
  }
  if (trimmed.startsWith('STATUS_WAIT_RETRY:')) {
    const code = trimmed.slice('STATUS_WAIT_RETRY:'.length).trim();
    return code
      ? { state: 'received', code, text: code, raw: trimmed }
      : { state: 'waiting', raw: trimmed };
  }
  if (trimmed === 'STATUS_WAIT_CODE' || trimmed === 'STATUS_WAIT_RESEND') {
    return { state: 'waiting', raw: trimmed };
  }
  if (trimmed === 'STATUS_CANCEL' || trimmed === 'NO_ACTIVATION') {
    return { state: 'cancelled', raw: trimmed };
  }
  return { state: 'unknown', raw: trimmed };
}

/**
 * Pure Web Crypto HMAC-SHA256 hex verifier (works in Cloudflare Workers and Node.js 18+).
 * Matches ManeSMS official docs: `x-signature = HMAC-SHA256(rawBody, webhookSecret)` in hex.
 * Accepts optional `sha256=` prefix and case-insensitive hex.
 */
export async function verifyManesmsWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  let sig = String(signatureHeader || '').trim().toLowerCase();
  if (sig.startsWith('sha256=')) {
    sig = sig.slice('sha256='.length).trim();
  }
  const keyStr = String(secret || '').trim();
  if (!sig || !keyStr || !rawBody) return false;
  try {
    const enc = new TextEncoder();
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(keyStr),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const mac = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(rawBody));
    const expectedHex = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return safeHexEqual(expectedHex, sig);
  } catch {
    return false;
  }
}

export async function rentManesmsNumber(
  apiKey: string,
  serviceCode: string,
  country: string,
  options?: {
    maxPriceUsd?: number;
    fixedPrice?: boolean;
  },
): Promise<{ ok: true; data: ManesmsRentResult } | { ok: false; error: string; raw: string }> {
  const params: Record<string, string | number | boolean | undefined> = {
    action: 'getNumberV2',
    service: serviceCode,
    country,
  };
  if (options?.maxPriceUsd && Number.isFinite(options.maxPriceUsd) && options.maxPriceUsd > 0) {
    params.maxPrice = options.maxPriceUsd.toFixed(4);
    if (options.fixedPrice) {
      params.fixedPrice = 'true';
    }
  }

  let res = await callManesms(apiKey, params);
  let parsed = parseManesmsRentResponse(res.text);
  if (parsed) {
    return { ok: true, data: parsed };
  }

  // Fallback to classic plain-text getNumber if V2 returned an unknown non-JSON response
  const upper = res.text.toUpperCase();
  const knownFatal =
    upper.includes('BAD_KEY') ||
    upper.includes('NO_BALANCE') ||
    upper.includes('NO_NUMBERS') ||
    upper.includes('BAD_SERVICE') ||
    upper.includes('BAD_COUNTRY') ||
    upper.includes('PRICE_CHANGED');

  if (!knownFatal) {
    res = await callManesms(apiKey, { ...params, action: 'getNumber' });
    parsed = parseManesmsRentResponse(res.text);
    if (parsed) {
      return { ok: true, data: parsed };
    }
  }

  return {
    ok: false,
    error: translateManesmsError(res.text),
    raw: res.text,
  };
}
