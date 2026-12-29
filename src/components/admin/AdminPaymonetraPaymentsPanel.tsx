import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, formatNaira } from '../../lib/api';
import type { WalletTransaction } from '../../types';

interface PaymonetraAdminResponse {
  config: {
    apiConfigured: boolean;
    webhookConfigured: boolean;
    mode: 'live' | 'test' | null;
    webhookPath: string;
  };
  summary: {
    totalFunding: number;
    successfulCount: number;
    pendingCount: number;
    failedCount: number;
    underpaidCount: number;
  };
  payments: WalletTransaction[];
}

interface AdminPaymonetraPaymentsPanelProps {
  currencySymbol?: string;
  onRefresh?: () => void;
}

export function AdminPaymonetraPaymentsPanel({
  currencySymbol = '₦',
  onRefresh,
}: AdminPaymonetraPaymentsPanelProps) {
  const { notify } = useApp();
  const [payload, setPayload] = useState<PaymonetraAdminResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'verified' | 'pending' | 'rejected' | 'underpaid'
  >('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'live' | 'test'>('all');

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<PaymonetraAdminResponse>('/api/admin/payments/paymonetra');
      setPayload(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load Paymonetra payments', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  const handleReverify = async (tx: WalletTransaction) => {
    const ref = tx.externalReference || tx.merchantReference || tx.id;
    setVerifyingId(tx.id);
    try {
      const res = await apiFetch<{
        outcome: string;
        message: string;
      }>('/api/admin/payments/paymonetra/verify', {
        method: 'POST',
        body: JSON.stringify({ reference: ref, transactionId: tx.id }),
      });
      notify(
        res.message || `Verification complete (${res.outcome})`,
        res.outcome === 'verified' || res.outcome === 'already_verified'
          ? 'success'
          : res.outcome === 'failed' || res.outcome === 'expired' || res.outcome === 'underpaid'
            ? 'error'
            : 'info',
      );
      await loadPayments();
      onRefresh?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Verification request failed', 'error');
    } finally {
      setVerifyingId(null);
    }
  };

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (payload?.payments || []).filter((tx) => {
      if (statusFilter === 'underpaid' && !tx.underpaid) return false;
      if (statusFilter !== 'all' && statusFilter !== 'underpaid' && tx.status !== statusFilter) {
        return false;
      }
      if (modeFilter !== 'all' && (tx.paymentMode || 'live') !== modeFilter) return false;
      if (!q) return true;
      const hay = [
        tx.userName,
        tx.userEmail,
        tx.externalReference,
        tx.merchantReference,
        tx.id,
        tx.description,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [modeFilter, payload?.payments, search, statusFilter]);

  const webhookUrl = useMemo(() => {
    const path = payload?.config.webhookPath || '/api/payments/paymonetra/webhook';
    if (typeof window === 'undefined') return path;
    return `${window.location.origin}${path}`;
  }, [payload?.config.webhookPath]);

  const summary = payload?.summary || {
    totalFunding: 0,
    successfulCount: 0,
    pendingCount: 0,
    failedCount: 0,
    underpaidCount: 0,
  };
  const cfg = payload?.config;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Paymonetra Payments
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Monitor automated wallet deposits, webhook verification, and payment references.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadPayments()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-blue-600 dark:text-sky-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Wallet Funding
            </span>
            <CreditCard className="w-4 h-4" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {formatNaira(summary.totalFunding, currencySymbol)}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Successful
            </span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {summary.successfulCount}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-blue-600 dark:text-sky-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pending
            </span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {summary.pendingCount}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Failed / Expired
            </span>
            <XCircle className="w-4 h-4" />
          </div>
          <p className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {summary.failedCount}
          </p>
          {summary.underpaidCount > 0 && (
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 mt-1 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              {summary.underpaidCount} underpaid
            </p>
          )}
        </div>
      </div>

      {/* Server Integration Readiness Strip (No secrets exposed) */}
      <div className="rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
          <span className="font-bold text-slate-800 dark:text-slate-100">
            API Key:{' '}
            <span
              className={
                cfg?.apiConfigured
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-amber-700 dark:text-amber-300'
              }
            >
              {cfg?.apiConfigured
                ? cfg.mode === 'test'
                  ? 'Configured (Test Mode)'
                  : 'Configured (Live Mode)'
                : 'Not set in Worker Secrets'}
            </span>
          </span>
          <span className="text-slate-400">•</span>
          <span className="font-bold text-slate-800 dark:text-slate-100">
            Webhook Secret:{' '}
            <span
              className={
                cfg?.webhookConfigured
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-amber-700 dark:text-amber-300'
              }
            >
              {cfg?.webhookConfigured ? 'Configured' : 'Not set'}
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={async () => {
            await copyText(webhookUrl);
            notify('Webhook URL copied!', 'success');
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-[11px] font-mono font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
        >
          <span className="truncate max-w-[260px]">{webhookUrl}</span>
          <Copy className="w-3 h-3 shrink-0" />
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, email, or payment reference..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'all' | 'verified' | 'pending' | 'rejected' | 'underpaid',
              )
            }
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            <option value="all">All Statuses</option>
            <option value="verified">Successful</option>
            <option value="pending">Pending</option>
            <option value="rejected">Failed / Expired</option>
            <option value="underpaid">Underpaid</option>
          </select>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'all' | 'live' | 'test')}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            <option value="all">All Modes</option>
            <option value="live">Live</option>
            <option value="test">Test</option>
          </select>
        </div>

        {/* Payments Table */}
        {loading && !payload ? (
          <div className="py-12 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading Paymonetra transactions...
          </div>
        ) : filteredPayments.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No Paymonetra payments match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                  <th className="py-3 pr-3 font-bold">Customer</th>
                  <th className="py-3 pr-3 font-bold">Reference</th>
                  <th className="py-3 pr-3 font-bold">Requested / Received</th>
                  <th className="py-3 pr-3 font-bold">Mode</th>
                  <th className="py-3 pr-3 font-bold">Status</th>
                  <th className="py-3 pr-3 font-bold">Date</th>
                  <th className="py-3 text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPayments.map((tx) => {
                  const ref = tx.externalReference || tx.merchantReference || tx.id;
                  const received = tx.amountReceived ?? (tx.status === 'verified' ? tx.amount : 0);
                  const requested = tx.amountRequested ?? tx.amount;
                  return (
                    <tr key={tx.id} className="align-top">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{tx.userName}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {tx.userEmail}
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={async () => {
                            await copyText(ref);
                            notify('Reference copied!', 'success');
                          }}
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                        >
                          <span>{ref}</span>
                          <Copy className="w-3 h-3" />
                        </button>
                        {tx.merchantReference && tx.merchantReference !== ref && (
                          <p className="font-mono text-[10px] text-slate-400 mt-0.5">
                            {tx.merchantReference}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-3 font-mono tabular-nums">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {formatNaira(requested, currencySymbol)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Rcvd: {formatNaira(received, currencySymbol)} ({tx.currency || 'NGN'})
                        </p>
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            tx.paymentMode === 'test'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-sky-300'
                          }`}
                        >
                          {tx.paymentMode || 'link'}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                            tx.status === 'verified'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : tx.underpaid
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : tx.status === 'rejected'
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {tx.underpaid ? 'underpaid' : tx.status}
                        </span>
                        {tx.failureReason && (
                          <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-1 max-w-[180px]">
                            {tx.failureReason}
                          </p>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 text-right">
                        {tx.status !== 'verified' && tx.externalReference && cfg?.apiConfigured ? (
                          <button
                            type="button"
                            disabled={verifyingId === tx.id}
                            onClick={() => void handleReverify(tx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-sky-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-[11px] font-bold disabled:opacity-60 cursor-pointer"
                          >
                            {verifyingId === tx.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            Verify
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
