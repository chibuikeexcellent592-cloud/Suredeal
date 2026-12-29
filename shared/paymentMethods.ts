export const DEFAULT_PAYMENT_LINK_URL = 'https://pay.paymonetra.com/l/128c12212515f6';
const LEGACY_PAYMENT_LINK_URLS = new Set([
  'https://paymonetra.com/user/pay-me?user=GEHB3AVIAD',
  'https://pay.paymonetra.com/l/84c378a094fb14',
]);
export const DEFAULT_PAYMENT_LINK_PROVIDER = 'Paymonetra';
export const DEFAULT_PAYMENT_LINK_LABEL = 'Payment Link';
export const DEFAULT_PAYMENT_LINK_NOTE =
  'Transfer to your dedicated Paymonetra bank account below and your wallet will be credited automatically in seconds.';
export const DEFAULT_PAYMENT_LINK_EXPIRY_MINUTES = 20;

export type WalletPaymentMethod = 'bank_transfer' | 'payment_link';

/**
 * Strictly validates external payment link URLs so only http(s) URLs are ever stored or rendered.
 */
export function sanitizePaymentLinkUrl(raw: unknown): string {
  const trimmed = String(raw || '').trim().slice(0, 500);
  if (!trimmed) return '';
  if (LEGACY_PAYMENT_LINK_URLS.has(trimmed)) return DEFAULT_PAYMENT_LINK_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface ResolvedPaymentMethodsConfig {
  bankTransferEnabled: boolean;
  paymentLink: {
    enabled: boolean;
    url: string;
    providerName: string;
    label: string;
    note: string;
    requireReceipt: boolean;
    bankName: string;
    accountNumber: string;
    accountName: string;
    expiryMinutes: number;
  };
}

export function resolvePaymentMethodsConfig(settings?: {
  bankTransferEnabled?: boolean;
  paymentLinkEnabled?: boolean;
  paymentLinkUrl?: string;
  paymentLinkProviderName?: string;
  paymentLinkLabel?: string;
  paymentLinkNote?: string;
  paymentLinkRequireReceipt?: boolean;
  paymentLinkBankName?: string;
  paymentLinkAccountNumber?: string;
  paymentLinkAccountName?: string;
  paymentLinkExpiryMinutes?: number;
}): ResolvedPaymentMethodsConfig {
  const s = settings || {};
  const rawUrl = typeof s.paymentLinkUrl === 'string' ? sanitizePaymentLinkUrl(s.paymentLinkUrl) : '';
  const resolvedUrl =
    typeof s.paymentLinkUrl === 'string' && s.paymentLinkUrl.trim()
      ? rawUrl
      : DEFAULT_PAYMENT_LINK_URL;
  const rawMins = Number(s.paymentLinkExpiryMinutes);
  const expiryMinutes =
    Number.isFinite(rawMins) && rawMins >= 5 && rawMins <= 120
      ? Math.round(rawMins)
      : DEFAULT_PAYMENT_LINK_EXPIRY_MINUTES;

  return {
    bankTransferEnabled: s.bankTransferEnabled !== false,
    paymentLink: {
      enabled: s.paymentLinkEnabled !== false && Boolean(resolvedUrl),
      url: resolvedUrl,
      providerName:
        (typeof s.paymentLinkProviderName === 'string' && s.paymentLinkProviderName.trim()) ||
        DEFAULT_PAYMENT_LINK_PROVIDER,
      label:
        (typeof s.paymentLinkLabel === 'string' && s.paymentLinkLabel.trim()) ||
        DEFAULT_PAYMENT_LINK_LABEL,
      note:
        typeof s.paymentLinkNote === 'string' && s.paymentLinkNote.trim()
          ? s.paymentLinkNote.trim()
          : DEFAULT_PAYMENT_LINK_NOTE,
      requireReceipt: s.paymentLinkRequireReceipt !== false,
      bankName: typeof s.paymentLinkBankName === 'string' ? s.paymentLinkBankName.trim() : '',
      accountNumber:
        typeof s.paymentLinkAccountNumber === 'string' ? s.paymentLinkAccountNumber.trim() : '',
      accountName:
        typeof s.paymentLinkAccountName === 'string' ? s.paymentLinkAccountName.trim() : '',
      expiryMinutes,
    },
  };
}
