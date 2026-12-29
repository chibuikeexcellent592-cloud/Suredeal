export const PAYMONETRA_API_BASE = 'https://api.paymonetra.com/v1';
export const PAYMONETRA_CHECKOUT_DOMAIN = 'https://pay.paymonetra.com';

export type PaymonetraMode = 'live' | 'test';

export interface PaymonetraPaymentResponse {
  reference: string;
  checkoutReference: string;
  customerReference: string;
  merchantReference: string;
  status: string;
  amount: number;
  amountRequested: number;
  amountReceived: number;
  feeAmount: number;
  netAmount: number;
  currency: string;
  rail: string;
  payerName: string;
  paidAt: string;
  accountNumber: string;
  accountName: string;
  bankName: string;
  checkoutUrl: string;
  paidLate: boolean;
  mode: PaymonetraMode | '';
}

/**
 * Paymonetra determines live vs test mode strictly from the secret key prefix.
 */
export function getPaymonetraKeyMode(secretKey: string): PaymonetraMode | null {
  const key = String(secretKey || '').trim();
  if (key.startsWith('sk_live_')) return 'live';
  if (key.startsWith('sk_test_')) return 'test';
  return null;
}

/**
 * Safely appends the requested deposit amount and reference to a Paymonetra hosted link
 * when running in link fallback mode (without a valid secret key).
 */
export function buildPaymonetraLinkWithAmount(
  baseUrl: string,
  amount: number,
  reference?: string,
): string {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return baseUrl;
    if (Number.isFinite(amount) && amount > 0) {
      parsed.searchParams.set('amount', String(Math.round(amount * 100) / 100));
    }
    if (reference) {
      parsed.searchParams.set('reference', reference.slice(0, 80));
    }
    return parsed.toString();
  } catch {
    return baseUrl;
  }
}

/**
 * Safely validates a return redirect URL for Paymonetra checkout sessions.
 */
export function buildPaymonetraRedirectUrl(origin: string, merchantReference: string): string {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    parsed.pathname = '/';
    parsed.search = '';
    parsed.searchParams.set('tab', 'wallet');
    parsed.searchParams.set('paymonetra_ref', merchantReference.slice(0, 80));
    return parsed.toString();
  } catch {
    return '';
  }
}

export function normalizePaymonetraPayload(
  raw: unknown,
  fallbackAmount: number,
  fallbackRef: string,
): PaymonetraPaymentResponse {
  const root = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<
    string,
    unknown
  >;

  const num = (v: unknown, fb: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fb;
  };
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  const rawCheckout = str(data.checkout_url || data.checkoutUrl || data.url);
  let safeCheckout = '';
  if (rawCheckout) {
    try {
      const parsed = new URL(rawCheckout);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeCheckout = parsed.toString();
      }
    } catch {
      safeCheckout = '';
    }
  }

  let mode: PaymonetraMode | '' = '';
  const rawMode = str(data.mode || data.environment || root.mode || root.environment).toLowerCase();
  if (rawMode === 'live' || rawMode === 'test') {
    mode = rawMode;
  } else if (typeof data.livemode === 'boolean') {
    mode = data.livemode ? 'live' : 'test';
  } else if (typeof root.livemode === 'boolean') {
    mode = root.livemode ? 'live' : 'test';
  } else if (typeof data.test_mode === 'boolean') {
    mode = data.test_mode ? 'test' : 'live';
  }

  const amountVal = num(data.amount, fallbackAmount);
  const amountReqVal = num(data.amount_requested || data.amountRequested, fallbackAmount);
  const amountRecVal = num(
    data.amount_received || data.amountReceived || data.amount_paid || data.amountPaid || data.amount,
    0,
  );
  const feeVal = num(data.fee || data.fee_amount, 0);
  const netVal = num(data.net || data.net_amount || data.netAmount, 0);

  const nestedCustomer =
    data.customer && typeof data.customer === 'object'
      ? (data.customer as Record<string, unknown>)
      : {};
  const nestedAccount =
    data.customer_account && typeof data.customer_account === 'object'
      ? (data.customer_account as Record<string, unknown>)
      : {};

  return {
    reference: str(data.reference || data.id || data.payment_reference) || fallbackRef,
    checkoutReference: str(data.checkout_reference || data.checkoutReference),
    customerReference: str(
      data.customer_reference ||
        data.customerReference ||
        nestedCustomer.reference ||
        nestedAccount.customer_reference,
    ),
    merchantReference:
      str(data.merchant_reference || data.merchantReference || data.ref) || fallbackRef,
    status: str(data.status || 'pending').toLowerCase(),
    amount: amountVal,
    amountRequested: amountReqVal,
    amountReceived: amountRecVal,
    feeAmount: feeVal,
    netAmount: netVal,
    currency: str(data.currency || '').toUpperCase(),
    rail: str(data.rail || ''),
    payerName: str(data.payer_name || data.payerName || ''),
    paidAt: str(data.paid_at || data.paidAt || ''),
    accountNumber: str(
      data.account_number ||
        data.accountNumber ||
        data.virtual_account_number ||
        data.destination_account_number ||
        nestedAccount.account_number,
    ),
    accountName: str(
      data.account_name ||
        data.accountName ||
        data.virtual_account_name ||
        nestedAccount.account_name,
    ),
    bankName: str(data.bank_name || data.bankName || data.bank || nestedAccount.bank_name || ''),
    checkoutUrl: safeCheckout,
    paidLate: Boolean(data.paid_late || data.paidLate),
    mode,
  };
}

export function isPaymonetraPaidStatus(status: string): boolean {
  const s = String(status || '').trim().toLowerCase();
  return (
    s === 'paid' ||
    s === 'successful' ||
    s === 'success' ||
    s === 'completed' ||
    s === 'confirmed'
  );
}

export function isPaymonetraExpiredStatus(status: string): boolean {
  const s = String(status || '').trim().toLowerCase();
  return s === 'expired' || s === 'timeout' || s === 'timed_out';
}

export function isPaymonetraFailedStatus(status: string): boolean {
  const s = String(status || '').trim().toLowerCase();
  return (
    s === 'failed' ||
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'reversed' ||
    s === 'declined' ||
    s === 'abandoned'
  );
}

export function safeHexEqual(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}
