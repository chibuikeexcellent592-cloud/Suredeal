import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  RefreshCw,
  Save,
  Smartphone,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, formatNaira } from '../../lib/api';
import {
  convertManesmsUsdToNgn,
  type ManesmsActiveActivation,
  type ManesmsPricingConfig,
} from '../../../shared/manesms';

interface ManesmsStatusPayload {
  apiConfigured: boolean;
  webhookConfigured: boolean;
  balanceUsd: number | null;
  error?: string;
  webhookPath: string;
  activeCount: number;
  pricing?: ManesmsPricingConfig;
}

interface AdminManesmsStatusCardProps {
  onSynced?: () => void;
}

export function AdminManesmsStatusCard({ onSynced }: AdminManesmsStatusCardProps) {
  const { notify } = useApp();
  const [status, setStatus] = useState<ManesmsStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Live pricing editor state
  const [rateInput, setRateInput] = useState('1650');
  const [markupInput, setMarkupInput] = useState('35');
  const [fixedFeeInput, setFixedFeeInput] = useState('0');
  const [minPriceInput, setMinPriceInput] = useState('300');
  const [savingPricing, setSavingPricing] = useState(false);

  // Live active activations viewer state
  const [showActive, setShowActive] = useState(false);
  const [activeLoading, setActiveLoading] = useState(false);
  const [activations, setActivations] = useState<ManesmsActiveActivation[]>([]);
  const [activeError, setActiveError] = useState('');

  const applyPricingToForm = useCallback((p?: ManesmsPricingConfig) => {
    if (!p) return;
    setRateInput(String(p.usdToNgnRate));
    setMarkupInput(String(p.markupPercent));
    setFixedFeeInput(String(p.fixedMarkupNgn));
    setMinPriceInput(String(p.minPriceNgn));
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ManesmsStatusPayload>('/api/admin/sms/manesms/status');
      setStatus(res);
      applyPricingToForm(res.pricing);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to check ManeSMS status', 'error');
    } finally {
      setLoading(false);
    }
  }, [applyPricingToForm, notify]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        balanceUsd: number;
        countriesAvailable: number;
        servicesAvailable: number;
        updatedStock: number;
      }>('/api/admin/sms/manesms/sync', { method: 'POST' });
      notify(
        `ManeSMS synced! Balance: $${res.balanceUsd.toFixed(4)} · ${res.countriesAvailable} countries · ${res.servicesAvailable} services (${res.updatedStock} stock counts updated).`,
        'success',
      );
      await loadStatus();
      onSynced?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'ManeSMS sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleSavePricing = async () => {
    const usdToNgnRate = Number(rateInput);
    const markupPercent = Number(markupInput);
    const fixedMarkupNgn = Number(fixedFeeInput);
    const minPriceNgn = Number(minPriceInput);
    if (!Number.isFinite(usdToNgnRate) || usdToNgnRate < 100 || usdToNgnRate > 50_000) {
      notify('USD to NGN rate must be between 100 and 50,000.', 'error');
      return;
    }
    if (!Number.isFinite(markupPercent) || markupPercent < 0 || markupPercent > 500) {
      notify('Markup percentage must be between 0% and 500%.', 'error');
      return;
    }
    if (!Number.isFinite(fixedMarkupNgn) || fixedMarkupNgn < 0 || fixedMarkupNgn > 50_000) {
      notify('Fixed fee must be between 0 and 50,000.', 'error');
      return;
    }
    if (!Number.isFinite(minPriceNgn) || minPriceNgn < 50 || minPriceNgn > 100_000) {
      notify('Minimum price must be between 50 and 100,000.', 'error');
      return;
    }

    setSavingPricing(true);
    try {
      const res = await apiFetch<{ ok: boolean; pricing: ManesmsPricingConfig }>(
        '/api/admin/sms/manesms/pricing',
        {
          method: 'POST',
          body: JSON.stringify({
            usdToNgnRate,
            markupPercent,
            fixedMarkupNgn,
            minPriceNgn,
          }),
        },
      );
      applyPricingToForm(res.pricing);
      setStatus((prev) => (prev ? { ...prev, pricing: res.pricing } : prev));
      notify('Live SMS pricing saved! New rates apply immediately across all countries & services.', 'success');
      onSynced?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save pricing', 'error');
    } finally {
      setSavingPricing(false);
    }
  };

  const handleLoadActive = async (toggle = false) => {
    if (toggle && showActive) {
      setShowActive(false);
      return;
    }
    setShowActive(true);
    setActiveLoading(true);
    setActiveError('');
    try {
      const res = await apiFetch<{ activations: ManesmsActiveActivation[] }>(
        '/api/admin/sms/manesms/active',
      );
      setActivations(res.activations || []);
    } catch (err) {
      setActiveError(err instanceof Error ? err.message : 'Unable to load active provider orders');
    } finally {
      setActiveLoading(false);
    }
  };

  const previewPricing = useMemo<ManesmsPricingConfig>(() => {
    const r = Number(rateInput);
    const m = Number(markupInput);
    const f = Number(fixedFeeInput);
    const min = Number(minPriceInput);
    return {
      usdToNgnRate: Number.isFinite(r) && r > 0 ? r : 1650,
      markupPercent: Number.isFinite(m) && m >= 0 ? m : 0,
      fixedMarkupNgn: Number.isFinite(f) && f >= 0 ? f : 0,
      minPriceNgn: Number.isFinite(min) && min >= 0 ? min : 50,
    };
  }, [rateInput, markupInput, fixedFeeInput, minPriceInput]);

  const sampleHalfDollar = convertManesmsUsdToNgn(0.5, previewPricing);
  const sampleOneDollar = convertManesmsUsdToNgn(1, previewPricing);

  const webhookUrl = useMemo(() => {
    const p = status?.webhookPath || '/api/webhooks/manesms';
    if (typeof window === 'undefined') return p;
    return `${window.location.origin}${p}`;
  }, [status?.webhookPath]);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900/60 flex items-center justify-center">
            <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
              ManeSMS Live Provider
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              All 197+ countries, 989+ services, live price tiers, HMAC-SHA256 webhooks &amp; cancel refunds.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={syncing || !status?.apiConfigured}
            onClick={() => void handleSync()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing...' : 'Sync Stock & Balance'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">API Key</p>
          <p className="text-xs font-extrabold mt-0.5 flex items-center gap-1">
            {status?.apiConfigured ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700 dark:text-emerald-400">Connected</span>
              </>
            ) : (
              <>
                <XCircle className="w-3.5 h-3.5 text-rose-500" />
                <span className="text-rose-600 dark:text-rose-400">Not Set</span>
              </>
            )}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Webhook Secret</p>
          <p className="text-xs font-extrabold mt-0.5 flex items-center gap-1">
            {status?.webhookConfigured ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700 dark:text-emerald-400">Verified</span>
              </>
            ) : (
              <>
                <XCircle className="w-3.5 h-3.5 text-amber-500" />
                <span className="text-amber-600 dark:text-amber-400">Not Set</span>
              </>
            )}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Provider Balance</p>
          <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {typeof status?.balanceUsd === 'number' ? `$${status.balanceUsd.toFixed(4)}` : '—'}
          </p>
        </div>
        <button
          type="button"
          disabled={!status?.apiConfigured}
          onClick={() => void handleLoadActive(true)}
          className="text-left rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5 transition-colors cursor-pointer disabled:opacity-60"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
            <span>Active Live Orders</span>
            <Activity className="w-3 h-3 text-blue-500" />
          </p>
          <p className="font-mono text-sm font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums">
            {status?.activeCount ?? 0}
          </p>
        </button>
      </div>

      {/* Live Pricing Settings Editor */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                Live SMS Pricing Settings
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Applies automatically to every country &amp; service tier converted from ManeSMS USD.
              </p>
            </div>
          </div>
          <div className="text-[11px] font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900/60 rounded-lg px-2.5 py-1 tabular-nums">
            $0.50 → {formatNaira(sampleHalfDollar)} · $1.00 → {formatNaira(sampleOneDollar)}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              USD → NGN Rate
            </span>
            <input
              type="number"
              min={100}
              max={50000}
              step="10"
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Markup (%)
            </span>
            <input
              type="number"
              min={0}
              max={500}
              step="1"
              value={markupInput}
              onChange={(e) => setMarkupInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Fixed Fee (₦)
            </span>
            <input
              type="number"
              min={0}
              max={50000}
              step="50"
              value={fixedFeeInput}
              onChange={(e) => setFixedFeeInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Minimum Price (₦)
            </span>
            <input
              type="number"
              min={50}
              max={100000}
              step="50"
              value={minPriceInput}
              onChange={(e) => setMinPriceInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={savingPricing}
            onClick={() => void handleSavePricing()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingPricing ? 'Saving...' : 'Save Pricing'}
          </button>
        </div>
      </div>

      {/* Active Provider Activations Drawer */}
      {showActive && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Active Provider Activations
            </h4>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activeLoading}
                onClick={() => void handleLoadActive(false)}
                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
              >
                {activeLoading ? 'Loading...' : 'Refresh'}
              </button>
              <button
                type="button"
                onClick={() => setShowActive(false)}
                className="text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
          {activeError ? (
            <p className="text-xs text-rose-600 dark:text-rose-400">{activeError}</p>
          ) : activeLoading ? (
            <p className="text-xs text-slate-500">Checking ManeSMS active activations...</p>
          ) : activations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No active provider activations right now.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {activations.map((a) => (
                <div
                  key={a.activationId}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {a.phoneNumber || a.activationId}
                    </span>
                    <span className="ml-2 text-slate-500 dark:text-slate-400">
                      {a.serviceCode.toUpperCase()} · Country {a.countryCode}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      ${a.costUsd.toFixed(4)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                      {a.smsCode ? `Code: ${a.smsCode}` : a.status || 'Waiting'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {status?.error && (
        <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl px-3 py-2">
          {status.error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 px-3 py-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Webhook URL (HMAC-SHA256 · x-signature)
          </p>
          <p className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
            {webhookUrl}
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await copyText(webhookUrl);
            notify('ManeSMS webhook URL copied!', 'success');
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <Copy className="w-3 h-3" />
          Copy URL
        </button>
      </div>
    </div>
  );
}
