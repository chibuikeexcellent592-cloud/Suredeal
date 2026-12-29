export const DEFAULT_PAYMENT_LINK_URL = 'https://pay.paymonetra.com/l/84c378a094fb14';
export const DEFAULT_PAYMENT_LINK_PROVIDER = 'Paymonetra';
export const DEFAULT_PAYMENT_LINK_LABEL = 'Payment Link';
export const DEFAULT_PAYMENT_LINK_NOTE =
  'You will be taken to Paymonetra’s secure checkout page with a bank account to pay into. Send exactly the amount shown there, including the kobo — that is how your payment is matched.';
export const DEFAULT_PAYMENT_LINK_EXPIRY_MINUTES = 20;

export type WalletPaymentMethod = 'bank_transfer' | 'payment_link';

/**
 * Strictly validates external payment link URLs so only http(s) URLs are ever stored or rendered.
 */
export function sanitizePaymentLinkUrl(raw: unknown): string {
  const trimmed = String(raw || '').trim().slice(0, 500);
  if (!trimmed) return '';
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
