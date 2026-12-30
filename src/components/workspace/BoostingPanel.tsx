import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Phone,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, formatNaira } from '../../lib/api';
import { getSectionCopy } from '../../lib/sectionCopy';
import type { BoostingOrder } from '../../types';

interface BoostingPanelProps {
  onNavigate?: (tab: string) => void;
}

export function BoostingPanel({ onNavigate }: BoostingPanelProps) {
  const { catalog } = useApp();
  const symbol = catalog?.settings?.currencySymbol || '₦';

  const [orders, setOrders] = useState<BoostingOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const ordRes = await apiFetch<{ orders: BoostingOrder[] }>('/api/boosting/orders');
      setOrders(Array.isArray(ordRes.orders) ? ordRes.orders : []);
    } catch {
      // Keep UI clean while Boosting is under development
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const devTitle = getSectionCopy(catalog?.settings, 'boostingDevTitle', { symbol });
  const devMessage = getSectionCopy(catalog?.settings, 'boostingDevMessage', { symbol });

  return (
    <div className="space-y-6 pb-20 sm:pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          {getSectionCopy(catalog?.settings, 'boostingTitle', { symbol })}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {getSectionCopy(catalog?.settings, 'boostingSubtitle', { symbol })}
        </p>
      </div>

      {/* Under Development Hero Card (SureDeal Blue/White/Slate Palette) */}
      <div className="relative overflow-hidden rounded-3xl border border-blue-200/80 dark:border-blue-900/60 bg-gradient-to-br from-blue-50 via-white to-sky-50 dark:from-blue-950/40 dark:via-slate-900 dark:to-slate-900 p-7 sm:p-10 shadow-xs">
        <div className="max-w-xl mx-auto text-center space-y-5">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-blue-600 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center">
            <Wrench className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-blue-100 dark:bg-blue-950/80 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-sky-300 text-[11px] font-extrabold uppercase tracking-wider">
              Under Development
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white leading-tight">
              {devTitle}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {devMessage}
            </p>
          </div>

          {onNavigate && (
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('sms')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer"
              >
                <Phone className="w-4 h-4" />
                Buy Number
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('marketplace')}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                Browse Marketplace
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Show previous boosting orders only if the user already has past orders */}
      {orders.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {getSectionCopy(catalog?.settings, 'boostingHistoryTitle', { symbol })}
              </h2>
            </div>
            <button
              type="button"
              onClick={loadOrders}
              disabled={loadingOrders}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {orders.map((ord) => (
              <div key={ord.id} className="py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {ord.serviceName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-md">
                    {ord.targetUrl}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                    Qty: {ord.quantity.toLocaleString()} · Remains: {ord.remains.toLocaleString()} ·{' '}
                    {formatNaira(ord.amount, symbol)}
                  </p>
                </div>

                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-md capitalize ${
                    ord.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : ord.status === 'cancelled'
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {ord.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
