import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Landmark,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, fileToDataUrl, formatNaira } from '../../lib/api';
import { getSectionCopy } from '../../lib/sectionCopy';
import {
  resolvePaymentMethodsConfig,
  sanitizePaymentLinkUrl,
} from '../../../shared/paymentMethods';
import { buildPaymonetraLinkWithAmount } from '../../../shared/paymonetra';
import type { WalletTransaction } from '../../types';

interface WalletPaymentLinkConfig {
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
  apiConfigured?: boolean;
  paymentMode?: 'test' | 'live';
}

interface PaymonetraInitSession {
  mode: 'api' | 'static' | 'link';
  apiConfigured: boolean;
  paymentMode?: 'test' | 'live';
  reference: string;
  merchantReference: string;
  amount: number;
  amountRequested: number;
  currency?: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  checkoutUrl: string;
  expiresAt: string;
}

interface PaymonetraDedicatedAccount {
  accountNumber: string;
  accountName: string;
  bankName: string;
  customerReference: string;
  status: string;
  mode: 'test' | 'live';
}

interface WalletResponse {
  balance: number;
  minimumDeposit: number;
  bankTransferEnabled?: boolean;
  paymentLink?: WalletPaymentLinkConfig;
  paymonetraAccount?: PaymonetraDedicatedAccount | null;
  bankDetails: {
    bankName: string;
    accountNumber: string;
    accountName: string;
  };
  transactions: WalletTransaction[];
}

interface WalletPanelProps {
  onViewHistory?: () => void;
}

const WALLET_CACHE_PREFIX = 'suredeal_wallet_cache_v1_';

export function readWalletCache(userId?: string): WalletResponse | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${WALLET_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WalletResponse;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeWalletCache(userId: string | undefined, data: WalletResponse): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${WALLET_CACHE_PREFIX}${userId}`, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function accountFromUser(user: {
  paymonetraAccountNumber?: string;
  paymonetraAccountName?: string;
  paymonetraBankName?: string;
  paymonetraCustomerRef?: string;
  paymonetraAccountMode?: 'test' | 'live';
  paymonetraAccountStatus?: string;
} | null): PaymonetraDedicatedAccount | null {
  if (!user?.paymonetraAccountNumber) return null;
  return {
    accountNumber: user.paymonetraAccountNumber,
    accountName: user.paymonetraAccountName || '',
    bankName: user.paymonetraBankName || 'Payrep MFB',
    customerReference: user.paymonetraCustomerRef || '',
    status: user.paymonetraAccountStatus || 'active',
    mode: user.paymonetraAccountMode === 'test' ? 'test' : 'live',
  };
}

function formatExactAmount(value: number, currencyCode: string): string {
  const num = Number.isFinite(value) ? value : 0;
  return `${currencyCode} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function maskAccountTail(num: string): string {
  const digits = String(num || '').replace(/\D/g, '');
  if (digits.length < 4) return '•••• ••••';
  return `•••• •••• ${digits.slice(-4)}`;
}

function CardChip() {
  return (
    <div
      aria-hidden="true"
      className="w-9 h-7 rounded-md bg-gradient-to-br from-sky-200/90 via-blue-100/80 to-sky-300/70 border border-white/40 shadow-inner grid grid-cols-2 grid-rows-2 gap-px p-0.5 opacity-95"
    >
      <div className="rounded-[2px] border border-blue-900/20" />
      <div className="rounded-[2px] border border-blue-900/20" />
      <div className="rounded-[2px] border border-blue-900/20" />
      <div className="rounded-[2px] border border-blue-900/20" />
    </div>
  );
}

export function WalletPanel({ onViewHistory }: WalletPanelProps) {
  const { user, catalog, updateLocalBalance, refreshUser, notify } = useApp();
  const settings = catalog?.settings;
  const symbol = settings?.currencySymbol || '₦';
  const currencyCode = (settings?.currencyCode || 'NGN').toUpperCase();
  const siteName = settings?.siteName || 'SureDeal Store';
  const fallbackMethods = resolvePaymentMethodsConfig(settings);

  const cachedWallet = React.useMemo(() => readWalletCache(user?.id), [user?.id]);
  const initialAccount = React.useMemo(
    () => cachedWallet?.paymonetraAccount || accountFromUser(user),
    [cachedWallet, user],
  );

  const [transactions, setTransactions] = useState<WalletTransaction[]>(
    () => cachedWallet?.transactions || [],
  );
  const [minDeposit, setMinDeposit] = useState(() => cachedWallet?.minimumDeposit ?? 500);
  const [bankTransferEnabled, setBankTransferEnabled] = useState(
    () =>
      cachedWallet?.bankTransferEnabled !== undefined
        ? cachedWallet.bankTransferEnabled !== false
        : fallbackMethods.bankTransferEnabled,
  );
  const [paymentLink, setPaymentLink] = useState<WalletPaymentLinkConfig>(
    () => cachedWallet?.paymentLink || fallbackMethods.paymentLink,
  );
  const [bankDetails, setBankDetails] = useState(
    () =>
      cachedWallet?.bankDetails || {
        bankName: 'MONIEPOINT',
        accountNumber: '7031537390',
        accountName: 'UCHECHI BLESSING OJI',
      },
  );
  const [paymonetraAccount, setPaymonetraAccount] = useState<PaymonetraDedicatedAccount | null>(
    () => initialAccount,
  );
  const [provisioningAccount, setProvisioningAccount] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [loading, setLoading] = useState(() => !cachedWallet && !initialAccount);
  const autoProvisionAttemptedRef = React.useRef(false);

  // Payment Link Modal Flow: null | 'amount' (IMG_7311) | 'checkout' (IMG_7312) | 'proof'
  const [linkModalStep, setLinkModalStep] = useState<null | 'amount' | 'checkout' | 'proof'>(null);
  const [linkAmountInput, setLinkAmountInput] = useState('');
  const [initializingSession, setInitializingSession] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [activeSession, setActiveSession] = useState<PaymonetraInitSession | null>(null);
  const [checkoutOutcome, setCheckoutOutcome] = useState<
    null | 'pending' | 'verified' | 'underpaid' | 'failed' | 'expired'
  >(null);
  const [countdownSec, setCountdownSec] = useState(20 * 60);

  // Toggle manual bank transfer expanded form
  const [bankExpanded, setBankExpanded] = useState(false);

  // Shared proof form state
  const [amount, setAmount] = useState(2000);
  const [senderNote, setSenderNote] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [receiptName, setReceiptName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    status: 'verified' | 'rejected' | 'pending';
    summary: string;
  } | null>(null);
  const [filter, setFilter] = useState('all');

  const safePaymentLinkUrl = sanitizePaymentLinkUrl(paymentLink.url);
  const hasPaymentLink = paymentLink.enabled;
  const hasBankTransfer = bankTransferEnabled;
  const hasAnyMethod = hasPaymentLink || hasBankTransfer;

  useEffect(() => {
    if (!hasPaymentLink && hasBankTransfer) {
      setBankExpanded(true);
    }
  }, [hasBankTransfer, hasPaymentLink]);

  useEffect(() => {
    if (linkModalStep !== 'checkout') return;
    if (countdownSec <= 0) return;
    const id = window.setInterval(() => {
      setCountdownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [linkModalStep, countdownSec]);

  const provisionFundingAccount = useCallback(async (showFeedback = false) => {
    setProvisioningAccount(true);
    setAccountError('');
    try {
      const acct = await apiFetch<PaymonetraDedicatedAccount>('/api/wallet/paymonetra/account', {
        method: 'POST',
      });
      if (acct?.accountNumber) {
        setPaymonetraAccount(acct);
        setAccountError('');
        const prev = readWalletCache(user?.id);
        if (prev) {
          writeWalletCache(user?.id, { ...prev, paymonetraAccount: acct });
        }
        void refreshUser();
        if (showFeedback) {
          notify('Your personal wallet funding account is ready.', 'success');
        }
      } else {
        setAccountError('No account number was returned yet. Tap Retry.');
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not create your funding account right now.';
      setAccountError(msg);
      if (showFeedback) {
        notify(msg, 'error');
      }
    } finally {
      setProvisioningAccount(false);
    }
  }, [notify, refreshUser, user?.id]);

  const loadWallet = useCallback(async () => {
    try {
      const res = await apiFetch<WalletResponse>('/api/wallet');
      writeWalletCache(user?.id, res);
      setTransactions(res.transactions);
      setMinDeposit(res.minimumDeposit);
      setBankDetails(res.bankDetails);
      setBankTransferEnabled(res.bankTransferEnabled !== false);
      if (res.paymentLink) {
        setPaymentLink(res.paymentLink);
      }
      if (res.paymonetraAccount) {
        setPaymonetraAccount(res.paymonetraAccount);
        setAccountError('');
      } else if (
        res.paymentLink?.apiConfigured &&
        res.paymentLink.enabled &&
        !autoProvisionAttemptedRef.current
      ) {
        autoProvisionAttemptedRef.current = true;
        void provisionFundingAccount(false);
      }
      updateLocalBalance(res.balance);
    } catch (err) {
      if (!readWalletCache(user?.id)) {
        notify(err instanceof Error ? err.message : 'Failed to load wallet', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [notify, provisionFundingAccount, updateLocalBalance, user?.id]);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  const verifyPaymonetraRef = useCallback(
    async (ref: string, silent = false) => {
      if (!ref) return;
      if (!silent) setCheckingPayment(true);
      try {
        const res = await apiFetch<{
          status: string;
          outcome?: string;
          balance: number;
          apiConfigured?: boolean;
          paymentMode?: 'test' | 'live';
          message?: string;
        }>('/api/wallet/paymonetra/check', {
          method: 'POST',
          body: JSON.stringify({ reference: ref }),
        });
        updateLocalBalance(res.balance);
        if (res.status === 'verified' || res.outcome === 'already_verified') {
          setCheckoutOutcome('verified');
          setLastResult({
            status: 'verified',
            summary: res.message || `Payment confirmed (${ref}). Your wallet has been credited.`,
          });
          notify('Payment confirmed! Your wallet has been credited.', 'success');
          void refreshUser();
          void loadWallet();
          setLinkModalStep(null);
          setLinkAmountInput('');
          setActiveSession(null);
          return;
        }
        if (res.outcome === 'underpaid') {
          setCheckoutOutcome('underpaid');
          setLastResult({
            status: 'pending',
            summary: res.message || 'Received amount is lower than requested. Flagged for team review.',
          });
          notify(res.message || 'Underpayment detected — held for review.', 'error');
          void loadWallet();
          return;
        }
        if (res.outcome === 'failed' || res.outcome === 'expired' || res.status === 'rejected') {
          setCheckoutOutcome(res.outcome === 'expired' ? 'expired' : 'failed');
          setLastResult({
            status: 'rejected',
            summary: res.message || 'Payment failed or expired before funds arrived.',
          });
          if (!silent) notify(res.message || 'Payment could not be confirmed.', 'error');
          void loadWallet();
          return;
        }
        setCheckoutOutcome('pending');
        if (!silent) {
          if (!res.apiConfigured) {
            setLinkModalStep('proof');
            return;
          }
          notify(res.message || 'Still waiting for transfer confirmation.', 'info');
        }
      } catch {
        if (!silent) setLinkModalStep('proof');
      } finally {
        if (!silent) setCheckingPayment(false);
      }
    },
    [loadWallet, notify, refreshUser, updateLocalBalance],
  );

  // Automatically check payment status when returning from Paymonetra redirect_url
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const returnRef = (params.get('paymonetra_ref') || '').trim();
      if (!returnRef) return;
      params.delete('paymonetra_ref');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      notify(`Checking Paymonetra payment ${returnRef}...`, 'info');
      void verifyPaymonetraRef(returnRef, false);
    } catch {
      // ignore URL parsing errors
    }
  }, [notify, verifyPaymonetraRef]);

  // Auto-poll Paymonetra status every 6 seconds while checkout modal is open in API mode
  useEffect(() => {
    if (linkModalStep !== 'checkout') return;
    if (!activeSession?.apiConfigured) return;
    if (checkoutOutcome === 'verified' || checkoutOutcome === 'failed' || checkoutOutcome === 'expired' || checkoutOutcome === 'underpaid') {
      return;
    }
    const ref = activeSession.reference || activeSession.merchantReference;
    if (!ref) return;
    const pollId = window.setInterval(() => {
      void verifyPaymonetraRef(ref, true);
    }, 6000);
    return () => window.clearInterval(pollId);
  }, [activeSession, checkoutOutcome, linkModalStep, verifyPaymonetraRef]);

  const openPaymentLinkModal = () => {
    setLastResult(null);
    setCheckoutOutcome(null);
    setLinkModalStep('amount');
  };

  const closePaymentLinkModal = () => {
    setLinkModalStep(null);
  };

  const handleContinueToCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(linkAmountInput);
    if (!Number.isFinite(parsed) || parsed < minDeposit) {
      notify(`Minimum deposit is ${formatNaira(minDeposit, symbol)}`, 'error');
      return;
    }

    setInitializingSession(true);
    setLastResult(null);
    setCheckoutOutcome('pending');
    try {
      const session = await apiFetch<PaymonetraInitSession>('/api/wallet/paymonetra/init', {
        method: 'POST',
        body: JSON.stringify({ amount: parsed }),
      });
      setActiveSession(session);
      setAmount(session.amountRequested || parsed);
      const msLeft = session.expiresAt ? new Date(session.expiresAt).getTime() - Date.now() : 0;
      const secsLeft =
        msLeft > 0 ? Math.ceil(msLeft / 1000) : (paymentLink.expiryMinutes || 20) * 60;
      setCountdownSec(secsLeft);
      setLinkModalStep('checkout');
      if (session.apiConfigured) {
        void loadWallet();
      }
    } catch (err) {
      const resError = err instanceof Error ? err.message : '';
      if (resError.toLowerCase().includes('collection account')) {
        setInitializingSession(false);
        setLastResult({
          status: 'rejected',
          summary: resError,
        });
        notify(resError, 'error');
        return;
      }
      setActiveSession({
        mode: paymentLink.accountNumber ? 'static' : 'link',
        apiConfigured: Boolean(paymentLink.apiConfigured),
        paymentMode: paymentLink.paymentMode,
        reference: '',
        merchantReference: '',
        amount: parsed,
        amountRequested: parsed,
        currency: currencyCode,
        bankName: paymentLink.bankName || '',
        accountNumber: paymentLink.accountNumber || '',
        accountName: paymentLink.accountName || '',
        checkoutUrl: safePaymentLinkUrl,
        expiresAt: new Date(Date.now() + (paymentLink.expiryMinutes || 20) * 60 * 1000).toISOString(),
      });
      setAmount(parsed);
      setCountdownSec((paymentLink.expiryMinutes || 20) * 60);
      setLinkModalStep('checkout');
      notify(resError || 'Opening Paymonetra payment link', 'info');
    } finally {
      setInitializingSession(false);
    }
  };

  const handleCheckPayment = async () => {
    const ref = activeSession?.reference || activeSession?.merchantReference || '';
    if (!ref) {
      if (!linkAmountInput) setLinkAmountInput(String(minDeposit));
      setLinkModalStep('proof');
      return;
    }
    await verifyPaymonetraRef(ref, false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Please upload a clear screenshot image of your payment receipt', 'error');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      notify('Receipt image must be smaller than 6MB', 'error');
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setReceiptDataUrl(dataUrl);
      setReceiptName(file.name);
      setLastResult(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load image', 'error');
    }
  };

  const submitDeposit = async (method: 'bank_transfer' | 'payment_link') => {
    const submitAmount =
      method === 'payment_link'
        ? Number(activeSession?.amountRequested || linkAmountInput || amount)
        : amount;
    if (!Number.isFinite(submitAmount) || submitAmount < minDeposit) {
      notify(`Minimum deposit is ${formatNaira(minDeposit, symbol)}`, 'error');
      return;
    }

    if (method === 'payment_link') {
      if (paymentLink.requireReceipt && !receiptDataUrl) {
        notify(`Please upload your ${paymentLink.providerName} payment receipt screenshot`, 'error');
        return;
      }
      if (!receiptDataUrl && !senderNote.trim()) {
        notify(
          `Please enter your ${paymentLink.providerName} payment reference or upload a receipt screenshot`,
          'error',
        );
        return;
      }
    } else if (!receiptDataUrl) {
      notify(`Please upload your ${bankDetails.bankName} transfer receipt image first`, 'error');
      return;
    }

    setSubmitting(true);
    setLastResult(null);
    try {
      const res = await apiFetch<{
        transaction: WalletTransaction;
        balance: number;
        autoVerified: boolean;
        autoRejected: boolean;
      }>('/api/wallet/deposit', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: method,
          amount: submitAmount,
          receiptImage: receiptDataUrl || undefined,
          senderNote:
            (senderNote.trim() || activeSession?.reference || undefined),
        }),
      });
      setTransactions((prev) => [res.transaction, ...prev]);
      updateLocalBalance(res.balance);
      void refreshUser();

      const status = res.autoVerified
        ? 'verified'
        : res.autoRejected
          ? 'rejected'
          : 'pending';
      const rawSummary = res.transaction.aiAudit?.summary || '';
      const teamSummary = rawSummary
        ? rawSummary
            .replace(/Automated AI receipt scanner/gi, 'Our automated Team verification desk')
            .replace(/AI forensic receipt inspection/gi, 'Team receipt inspection')
            .replace(/AI receipt check/gi, 'Team receipt check')
            .replace(/\bAI\b/g, 'Team')
            .replace(/\bAdmin\b/g, 'Team')
        : 'Payment proof submitted and queued for our Team review.';
      setLastResult({ status, summary: teamSummary });
      setReceiptDataUrl('');
      setReceiptName('');
      setSenderNote('');

      if (res.autoVerified) {
        notify('Transfer verified by our Team! Wallet credited.', 'success');
      } else if (res.autoRejected) {
        notify('Receipt flagged during verification. Check details or contact support.', 'error');
      } else {
        notify(
          method === 'payment_link'
            ? `${paymentLink.providerName} payment submitted! Queued for verification.`
            : 'Receipt uploaded! Queued for our Team verification.',
          'info',
        );
      }

      if (method === 'payment_link' && !res.autoRejected) {
        setLinkModalStep(null);
        setLinkAmountInput('');
        setActiveSession(null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Deposit submission failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredTx = transactions.filter((t) => filter === 'all' || t.type === filter);
  const copyVars = {
    bank: bankDetails.bankName,
    symbol,
    site: siteName,
  };
  const walletNoticeText = (settings?.walletNoticeText || '').trim();

  const checkoutAmount = activeSession?.amount ?? Number(linkAmountInput || amount || minDeposit);
  const formattedExactAmount = formatExactAmount(checkoutAmount, currencyCode);
  const checkoutAccountNumber = activeSession?.accountNumber || paymentLink.accountNumber || '';
  const checkoutAccountName = activeSession?.accountName || paymentLink.accountName || '';
  const checkoutBankName = activeSession?.bankName || paymentLink.bankName || '';
  const hasCheckoutAccount = Boolean(checkoutAccountNumber.trim());
  const checkoutHref =
    sanitizePaymentLinkUrl(activeSession?.checkoutUrl) ||
    buildPaymonetraLinkWithAmount(safePaymentLinkUrl, checkoutAmount, activeSession?.reference);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {getSectionCopy(settings, 'walletPageTitle', copyVars)}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {getSectionCopy(settings, 'walletPageSubtitle', copyVars)}
          </p>
        </div>

        <div className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {settings?.dashboardBalanceLabel?.trim() || 'Available Balance'}
          </p>
          <p className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatNaira(user?.balance || 0, symbol)}
          </p>
        </div>
      </div>

      {walletNoticeText && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/35 px-4 py-3 text-xs sm:text-sm font-medium text-blue-900 dark:text-sky-200 whitespace-pre-line">
          {walletNoticeText}
        </div>
      )}

      {lastResult && !linkModalStep && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2.5 ${
            lastResult.status === 'verified'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : lastResult.status === 'rejected'
                ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-sky-200'
          }`}
        >
          {lastResult.status === 'verified' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : lastResult.status === 'rejected' ? (
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{lastResult.summary}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Real ATM-Card-Sized Funding Cards (ISO 1.586:1 Ratio, SureDeal Blue Palette) */}
        <div className="lg:col-span-5 space-y-5">
          {!hasAnyMethod ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-2">
              <Clock className="w-6 h-6 text-blue-600 dark:text-sky-400 mx-auto" />
              <p className="font-display text-base font-bold text-slate-900 dark:text-white">
                Funding Temporarily Paused
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wallet funding methods are currently turned off by our team. Please check back shortly or reach out to Support.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-0.5 px-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {getSectionCopy(catalog?.settings, 'walletAutoFundingTitle', { site: siteName, symbol })}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {getSectionCopy(catalog?.settings, 'walletAutoFundingSubtitle', { site: siteName, symbol })}
                </p>
              </div>

              {/* ATM Card 1: Personal Dedicated Wallet Funding Account (No Payment Link) */}
              {hasPaymentLink && (
                <div className="space-y-2.5 max-w-[380px]">
                  {paymonetraAccount?.accountNumber ? (
                    <div className="group relative w-full aspect-[1.586/1] rounded-2xl overflow-hidden text-left text-white bg-gradient-to-br from-blue-600 via-blue-700 to-slate-900 border border-blue-400/30 shadow-xl shadow-blue-900/20 p-5 sm:p-6 flex flex-col justify-between">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-16 -right-14 w-52 h-52 rounded-full bg-sky-300/20 blur-2xl"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-20 -left-12 w-48 h-48 rounded-full bg-blue-400/15 blur-2xl"
                      />

                      <div className="relative flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-200/90">
                            Wallet Funding Account
                          </p>
                          <p className="font-display text-lg font-extrabold tracking-tight leading-tight mt-0.5">
                            {paymonetraAccount.bankName || 'Payrep MFB'}
                          </p>
                        </div>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-white/15 border border-white/25 text-white backdrop-blur-xs shrink-0">
                          {paymonetraAccount.mode === 'test' ? 'Test Mode' : 'Fund Wallet'}
                        </span>
                      </div>

                      <div className="relative space-y-2">
                        <div className="flex items-center gap-2.5">
                          <CardChip />
                          <Wifi className="w-5 h-5 rotate-90 text-sky-200/80" />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await copyText(paymonetraAccount.accountNumber);
                              notify(
                                'Funding account number copied! Transfer any amount to fund your wallet.',
                                'success',
                              );
                            }}
                            title="Tap to copy funding account number"
                            className="font-mono text-xl sm:text-2xl font-extrabold tracking-[0.12em] text-white tabular-nums hover:text-sky-100 transition-colors cursor-pointer"
                          >
                            {paymonetraAccount.accountNumber}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await copyText(paymonetraAccount.accountNumber);
                              notify(
                                'Funding account number copied! Transfer any amount to fund your wallet.',
                                'success',
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white transition-colors cursor-pointer shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </button>
                        </div>
                      </div>

                      <div className="relative min-w-0">
                        <p className="text-[10px] uppercase tracking-wider text-sky-200/90 truncate">
                          {paymonetraAccount.accountName}
                        </p>
                        <p className="text-xs font-semibold text-white">
                          Transfer here to fund your wallet automatically
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="relative w-full aspect-[1.586/1] rounded-2xl overflow-hidden text-left text-white bg-gradient-to-br from-blue-600 via-blue-700 to-slate-900 border border-blue-400/30 shadow-xl shadow-blue-900/20 p-5 sm:p-6 flex flex-col justify-between">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-16 -right-14 w-52 h-52 rounded-full bg-sky-300/20 blur-2xl"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-20 -left-12 w-48 h-48 rounded-full bg-blue-400/15 blur-2xl"
                      />

                      <div className="relative flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-200/90">
                            Wallet Funding Account
                          </p>
                          <p className="font-display text-lg font-extrabold tracking-tight leading-tight mt-0.5">
                            {paymentLink.bankName || 'Payrep MFB'}
                          </p>
                        </div>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-white/15 border border-white/25 text-white backdrop-blur-xs shrink-0">
                          {provisioningAccount ? 'Setting Up...' : 'Fund Wallet'}
                        </span>
                      </div>

                      <div className="relative space-y-2">
                        <div className="flex items-center gap-2.5">
                          <CardChip />
                          <Wifi className="w-5 h-5 rotate-90 text-sky-200/80" />
                        </div>
                        {paymentLink.accountNumber ? (
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-mono text-xl sm:text-2xl font-extrabold tracking-[0.12em] text-white tabular-nums">
                              {paymentLink.accountNumber}
                            </p>
                            <button
                              type="button"
                              onClick={async () => {
                                await copyText(paymentLink.accountNumber);
                                notify(
                                  'Funding account number copied! Transfer any amount to fund your wallet.',
                                  'success',
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white transition-colors cursor-pointer shrink-0"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </button>
                          </div>
                        ) : provisioningAccount ? (
                          <div className="flex items-center gap-2 text-sm font-semibold text-sky-100">
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span>Creating your personal funding account...</span>
                          </div>
                        ) : paymentLink.apiConfigured ? (
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-white">
                              Tap Generate Account to get your personal number
                            </p>
                            {accountError && (
                              <p className="text-[11px] font-medium text-sky-100/90 line-clamp-2">
                                {accountError}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <p className="text-sm font-semibold text-white">
                              Auto-funding account is temporarily unavailable
                            </p>
                            <p className="text-[11px] text-sky-100/85">
                              {hasBankTransfer
                                ? 'Please use the Manual Transfer card below for now.'
                                : 'Tap Check Again in a moment.'}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="relative flex items-end justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] uppercase tracking-wider text-sky-200/90 truncate">
                            {paymentLink.accountName || `${siteName} Wallet Funding`}
                          </p>
                          <p className="text-xs font-semibold text-white">
                            Use this account to fund your wallet
                          </p>
                        </div>
                        {!paymentLink.accountNumber && !provisioningAccount && (
                          paymentLink.apiConfigured ? (
                            <button
                              type="button"
                              onClick={() => void provisionFundingAccount(true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white transition-colors cursor-pointer shrink-0"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>{accountError ? 'Retry' : 'Generate'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                autoProvisionAttemptedRef.current = false;
                                void loadWallet();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white transition-colors cursor-pointer shrink-0"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Check Again</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ATM Card 2: Manual Bank Transfer (existing Moniepoint preserved) */}
              {hasBankTransfer && (
                <button
                  type="button"
                  onClick={() => setBankExpanded((prev) => !prev)}
                  className={`group relative w-full max-w-[380px] aspect-[1.586/1] rounded-2xl overflow-hidden text-left text-white bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 border shadow-lg p-5 sm:p-6 flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer ${
                    bankExpanded
                      ? 'border-sky-400 ring-2 ring-blue-500/40'
                      : 'border-slate-700/80 hover:border-blue-500/70'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-14 -right-12 w-48 h-48 rounded-full bg-blue-500/15 blur-2xl"
                  />

                  <div className="relative flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                        {getSectionCopy(catalog?.settings, 'walletManualCardTitle', { site: siteName, symbol })}
                      </p>
                      <p className="font-display text-lg font-extrabold tracking-tight leading-tight mt-0.5">
                        {bankDetails.bankName}
                      </p>
                    </div>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-500/20 border border-blue-400/30 text-sky-300 shrink-0">
                      Fund Wallet
                    </span>
                  </div>

                  <div className="relative space-y-2.5">
                    <div className="flex items-center gap-2.5">
                      <CardChip />
                      <Landmark className="w-4 h-4 text-sky-300/80" />
                    </div>
                    <p className="font-mono text-lg sm:text-xl font-bold tracking-[0.12em] text-white">
                      {bankDetails.accountNumber}
                    </p>
                  </div>

                  <div className="relative flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400 truncate">
                        {bankDetails.accountName}
                      </p>
                      <p className="text-xs font-semibold text-slate-200">
                        {bankExpanded
                          ? 'Hide receipt form'
                          : 'Transfer here to fund wallet · Tap to upload receipt'}
                      </p>
                    </div>
                    <span className="w-9 h-9 rounded-full bg-white/10 group-hover:bg-blue-600/80 border border-white/15 flex items-center justify-center transition-colors shrink-0">
                      <ArrowRight
                        className={`w-4 h-4 text-white transition-transform ${
                          bankExpanded ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                  </div>
                </button>
              )}

              {/* Expanded Existing Manual Bank Transfer Copy + Upload Form */}
              {hasBankTransfer && bankExpanded && (
                <div className="space-y-4 max-w-[380px] animate-view-enter">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {bankDetails.bankName} Account Number
                      </p>
                      <p className="font-mono text-base font-extrabold text-slate-900 dark:text-white">
                        {bankDetails.accountNumber}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await copyText(bankDetails.accountNumber);
                        notify('Account number copied!', 'success');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitDeposit('bank_transfer');
                    }}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
                  >
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      {getSectionCopy(settings, 'walletFormTitle', copyVars)}
                    </h2>

                    <div>
                      <label
                        htmlFor="dep-amount"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Transfer Amount ({symbol})
                      </label>
                      <input
                        id="dep-amount"
                        type="number"
                        required
                        min={minDeposit}
                        value={amount}
                        onChange={(e) => setAmount(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 tabular-nums"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="dep-note"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Sender Name / Reference Note (Optional)
                      </label>
                      <input
                        id="dep-note"
                        type="text"
                        value={senderNote}
                        onChange={(e) => setSenderNote(e.target.value)}
                        placeholder="Name on your bank account"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Upload Receipt Screenshot
                      </label>
                      <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 cursor-pointer bg-slate-50 dark:bg-slate-950 transition-colors">
                        <UploadCloud className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300 text-center">
                          {receiptName || getSectionCopy(settings, 'walletUploadHint', copyVars)}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </label>
                      {receiptDataUrl && (
                        <img
                          src={receiptDataUrl}
                          alt="Receipt preview"
                          className="mt-3 max-h-40 rounded-lg border border-slate-200 dark:border-slate-800 object-contain mx-auto"
                        />
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                    >
                      {submitting
                        ? 'Inspecting Receipt & Submitting...'
                        : getSectionCopy(settings, 'walletSubmitButtonLabel', copyVars)}
                    </button>
                  </form>
                </div>
              )}
            </>
          )}
        </div>

        {/* Transaction Ledger */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {getSectionCopy(settings, 'walletActivityTitle', copyVars)}
              </h2>
              {onViewHistory && (
                <button
                  type="button"
                  onClick={onViewHistory}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  View Full History →
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {[
                { id: 'all', label: 'All' },
                { id: 'deposit', label: 'Deposits' },
                { id: 'purchase', label: 'Purchases' },
                { id: 'refund', label: 'Refunds' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    filter === t.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-slate-500">Loading ledger...</div>
          ) : filteredTx.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              {getSectionCopy(settings, 'walletEmptyActivityText', copyVars)}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTx.map((tx) => {
                const isCredit =
                  tx.type === 'deposit' ||
                  tx.type === 'refund' ||
                  tx.type === 'admin_credit' ||
                  tx.type === 'referral_bonus' ||
                  tx.type === 'welcome_bonus';
                return (
                  <div key={tx.id} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {tx.description}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>{new Date(tx.createdAt).toLocaleString()}</span>
                        <span>·</span>
                        <span className="capitalize font-medium">{tx.status}</span>
                        {tx.paymentMode === 'test' && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold uppercase">
                            Test
                          </span>
                        )}
                        {tx.underpaid && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                            Underpaid
                          </span>
                        )}
                        {(tx.externalReference || tx.merchantReference) && (
                          <button
                            type="button"
                            onClick={async () => {
                              const r = tx.externalReference || tx.merchantReference || '';
                              await copyText(r);
                              notify('Reference copied!', 'success');
                            }}
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                            title="Copy payment reference"
                          >
                            <span>Ref: {tx.externalReference || tx.merchantReference}</span>
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                        {tx.adminNote && (
                          <span className="text-slate-400">
                            · {tx.adminNote.replace(/Head Admin|Admin/gi, 'Our Team')}
                          </span>
                        )}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                        tx.status === 'rejected'
                          ? 'text-rose-500 line-through'
                          : isCredit
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-200'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatNaira(tx.amount, symbol)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* PAYMENT LINK MODALS (Step 1: IMG_7311 | Step 2: IMG_7312 | Step 3: Submit Proof) — SureDeal Blue Palette */}
      {linkModalStep && hasPaymentLink && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/65 backdrop-blur-sm animate-view-enter"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closePaymentLinkModal();
          }}
        >
          {/* STEP 1: Amount Entry Sheet (Matches IMG_7311 layout, SureDeal Blue Colors) */}
          {linkModalStep === 'amount' && (
            <form
              onSubmit={handleContinueToCheckout}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-5"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  Pay with {paymentLink.providerName}
                </h3>
                <button
                  type="button"
                  onClick={closePaymentLinkModal}
                  className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="pl-modal-amount"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Amount to credit your wallet ({symbol})
                </label>
                <input
                  id="pl-modal-amount"
                  type="number"
                  required
                  min={minDeposit}
                  inputMode="numeric"
                  autoFocus
                  value={linkAmountInput}
                  onChange={(e) => setLinkAmountInput(e.target.value)}
                  placeholder={`e.g. ${Math.max(5000, minDeposit)}`}
                  className="w-full px-4 py-3.5 text-lg font-mono font-bold rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={initializingSession}
                className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-70 active:scale-[0.99] text-white text-sm font-extrabold shadow-lg shadow-blue-600/25 transition-all cursor-pointer"
              >
                {initializingSession ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparing account...</span>
                  </>
                ) : (
                  <span>Continue to payment</span>
                )}
              </button>

              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {paymentLink.note}
              </p>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void handleCheckPayment()}
                  disabled={checkingPayment}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-sky-300 text-xs font-extrabold hover:bg-blue-100 dark:hover:bg-blue-950/70 transition-colors cursor-pointer"
                >
                  {checkingPayment && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  I&apos;ve paid — check now
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: Centered Checkout Account Card (Matches IMG_7312 layout, SureDeal Blue Colors) */}
          {linkModalStep === 'checkout' && (
            <div className="w-full max-w-md max-h-[95vh] overflow-y-auto p-4 sm:p-0">
              <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl px-6 py-7 text-center space-y-5">
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                    Paying {siteName}
                  </p>
                  <p className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">
                    {formattedExactAmount}
                  </p>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Wallet deposit
                  </p>
                </div>

                <div className="flex flex-wrap justify-center gap-2">
                  <span
                    className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full border text-xs font-bold ${
                      checkoutOutcome === 'failed' || checkoutOutcome === 'expired'
                        ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200/70 dark:border-rose-800/70 text-rose-700 dark:text-rose-300'
                        : checkoutOutcome === 'underpaid'
                          ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200/70 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                          : 'bg-blue-50 dark:bg-blue-950/60 border-blue-200/70 dark:border-blue-800/70 text-blue-700 dark:text-sky-300'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        checkoutOutcome === 'failed' || checkoutOutcome === 'expired'
                          ? 'bg-rose-500'
                          : checkoutOutcome === 'underpaid'
                            ? 'bg-amber-500'
                            : 'bg-blue-600 dark:bg-sky-400 animate-pulse'
                      }`}
                    />
                    {checkoutOutcome === 'expired'
                      ? 'Payment session expired'
                      : checkoutOutcome === 'failed'
                        ? 'Payment failed'
                        : checkoutOutcome === 'underpaid'
                          ? 'Underpaid — held for review'
                          : activeSession?.apiConfigured
                            ? 'Waiting for confirmation (auto-updating)'
                            : 'Waiting for your transfer'}
                  </span>
                  {activeSession?.paymentMode === 'test' && (
                    <span className="inline-flex items-center px-3 py-1.5 rounded-full bg-amber-100 dark:bg-amber-950/70 border border-amber-300/70 dark:border-amber-700/70 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold uppercase tracking-wider">
                      Test Mode
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Transfer exactly{' '}
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {formattedExactAmount}
                    </span>{' '}
                    {hasCheckoutAccount
                      ? 'to the account below.'
                      : `using the linked ${paymentLink.providerName} page below.`}
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      await copyText(checkoutAmount.toFixed(2));
                      notify('Amount copied!', 'success');
                    }}
                    className="text-xs font-bold text-slate-600 dark:text-slate-300 underline underline-offset-4 hover:text-blue-600 dark:hover:text-sky-400 cursor-pointer"
                  >
                    Copy amount
                  </button>
                </div>

                {/* Inner Linked Account Box */}
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                  {hasCheckoutAccount ? (
                    <>
                      <div className="flex items-center justify-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                        <Landmark className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                        <span>{checkoutBankName || paymentLink.providerName}</span>
                      </div>
                      <p className="font-mono text-3xl sm:text-[32px] font-extrabold tracking-wide text-blue-600 dark:text-sky-400 tabular-nums">
                        {checkoutAccountNumber}
                      </p>
                      {checkoutAccountName && (
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          {checkoutAccountName}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await copyText(checkoutAccountNumber);
                          notify('Account number copied!', 'success');
                        }}
                        className="w-full py-3 rounded-xl border-2 border-blue-600 dark:border-sky-500 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-blue-600 dark:text-sky-400 text-sm font-extrabold transition-colors cursor-pointer"
                      >
                        Copy account number
                      </button>
                      {checkoutHref && (
                        <a
                          href={checkoutHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400 underline underline-offset-4"
                        >
                          <span>Open {paymentLink.providerName} page</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                        <Landmark className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                        <span>{paymentLink.providerName} Account</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Your amount ({formattedExactAmount}) is linked below. Open the checkout page to get the temporary bank account number for this deposit.
                      </p>
                      <a
                        href={checkoutHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-md shadow-blue-600/20 transition-colors"
                      >
                        <span>Open {paymentLink.providerName} Checkout</span>
                        <ExternalLink className="w-4 h-4 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          await copyText(checkoutHref);
                          notify('Payment link copied!', 'success');
                        }}
                        className="w-full py-2.5 rounded-xl border-2 border-blue-600/80 dark:border-sky-500/80 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-sky-400 text-xs font-extrabold transition-colors cursor-pointer"
                      >
                        Copy payment link
                      </button>
                    </>
                  )}
                </div>

                <div className="space-y-2.5 pt-1">
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Time left{' '}
                    <span className="font-mono font-extrabold text-slate-900 dark:text-white ml-1 tabular-nums">
                      {formatTimer(countdownSec)}
                    </span>
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed max-w-xs mx-auto">
                    This account number is for this payment only. Do not save it for next time.
                  </p>
                  {activeSession?.reference && (
                    <button
                      type="button"
                      onClick={async () => {
                        await copyText(activeSession.reference);
                        notify('Payment reference copied!', 'success');
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 cursor-pointer"
                    >
                      <span>Ref: {activeSession.reference}</span>
                      <Copy className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="space-y-3 pt-1">
                  <button
                    type="button"
                    disabled={checkingPayment}
                    onClick={() => void handleCheckPayment()}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-70 text-white text-sm font-extrabold shadow-md shadow-blue-600/20 transition-colors cursor-pointer"
                  >
                    {checkingPayment ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Checking payment...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-4 h-4" />
                        <span>
                          {activeSession?.apiConfigured
                            ? "I've paid — check now"
                            : "I've paid — submit proof"}
                        </span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={closePaymentLinkModal}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white underline underline-offset-4 cursor-pointer"
                  >
                    Cancel this payment
                  </button>
                </div>
              </div>

              <div className="text-center space-y-1.5 pt-4 px-2">
                <p className="text-[11px] text-slate-300 dark:text-slate-400">
                  Never send money to an account number given to you anywhere but this page.
                </p>
                <p className="text-[11px] text-slate-300 dark:text-slate-400 flex items-center justify-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                  Secured by {paymentLink.providerName}
                </p>
              </div>
            </div>
          )}

          {/* STEP 3: Submit Payment Proof / Reference Inside Same Modal */}
          {linkModalStep === 'proof' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitDeposit('payment_link');
              }}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setLinkModalStep(activeSession ? 'checkout' : 'amount')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-400 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  Confirm Payment
                </h3>
                <button
                  type="button"
                  onClick={closePaymentLinkModal}
                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {lastResult && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    lastResult.status === 'rejected'
                      ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
                      : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-sky-200'
                  }`}
                >
                  <span>{lastResult.summary}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Amount Paid ({symbol})
                </label>
                <input
                  type="number"
                  required
                  min={minDeposit}
                  value={linkAmountInput}
                  onChange={(e) => setLinkAmountInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Payment Reference / Sender Name{' '}
                  {paymentLink.requireReceipt ? '(Optional)' : '(Required if no screenshot)'}
                </label>
                <input
                  type="text"
                  value={senderNote}
                  onChange={(e) => setSenderNote(e.target.value)}
                  placeholder={
                    activeSession?.reference ||
                    `Sender name or ${paymentLink.providerName} reference`
                  }
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Receipt Screenshot {paymentLink.requireReceipt ? '' : '(Optional)'}
                </label>
                <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 cursor-pointer bg-slate-50 dark:bg-slate-950 transition-colors">
                  <UploadCloud className="w-6 h-6 text-blue-600 dark:text-sky-400" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300 text-center">
                    {receiptName || `Tap to upload your ${paymentLink.providerName} payment receipt`}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                {receiptDataUrl && (
                  <img
                    src={receiptDataUrl}
                    alt="Receipt preview"
                    className="mt-3 max-h-36 rounded-lg border border-slate-200 dark:border-slate-800 object-contain mx-auto"
                  />
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-extrabold transition-colors cursor-pointer"
              >
                {submitting ? 'Submitting Payment Proof...' : 'Submit Payment Proof'}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
