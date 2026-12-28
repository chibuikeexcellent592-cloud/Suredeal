import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  PackageCheck,
  Phone,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, formatCountdown, formatNaira, parseAccountCredential } from '../../lib/api';
import { getSectionCopy } from '../../lib/sectionCopy';
import type { BoostingOrder, SmsOrder, VaultItem } from '../../types';

interface OrdersPanelProps {
  onNavigate?: (tab: string) => void;
}

type OrderFilter = 'all' | 'vault' | 'sms' | 'boosting';

type UnifiedOrder =
  | {
      kind: 'vault';
      id: string;
      createdAt: string;
      title: string;
      subtitle: string;
      amount: number;
      status: string;
      data: VaultItem;
    }
  | {
      kind: 'sms';
      id: string;
      createdAt: string;
      title: string;
      subtitle: string;
      amount: number;
      status: string;
      data: SmsOrder;
    }
  | {
      kind: 'boosting';
      id: string;
      createdAt: string;
      title: string;
      subtitle: string;
      amount: number;
      status: string;
      data: BoostingOrder;
    };

function downloadOrderTxt(item: VaultItem) {
  const parsed = parseAccountCredential(item.deliveredCredential);
  const lines = [
    `Order ID: ${item.id}`,
    `Item: ${item.title}`,
    `Category: ${item.category}`,
    `Date: ${new Date(item.createdAt).toLocaleString()}`,
    '',
    ...(parsed
      ? [
          `Login: ${parsed.login}`,
          `Password: ${parsed.password}`,
          `2FA: ${parsed.twoFactor}`,
        ]
      : [`Credential: ${item.deliveredCredential}`]),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${item.id.replace(/[^a-zA-Z0-9_-]/g, '')}_order.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getStatusBadgeClass(status: string) {
  const s = status.toLowerCase();
  if (s === 'delivered' || s === 'completed' || s === 'received' || s === 'verified') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-900';
  }
  if (s === 'waiting' || s === 'pending' || s === 'processing' || s === 'in progress') {
    return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-sky-300 dark:border-blue-900';
  }
  if (s === 'cancelled' || s === 'expired' || s === 'failed' || s === 'refunded') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

export function OrdersPanel({ onNavigate }: OrdersPanelProps) {
  const { catalog, notify, updateLocalBalance } = useApp();
  const symbol = catalog?.settings?.currencySymbol || '₦';

  const [vaultItems, setVaultItems] = useState<VaultItem[]>([]);
  const [smsOrders, setSmsOrders] = useState<SmsOrder[]>([]);
  const [boostingOrders, setBoostingOrders] = useState<BoostingOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revealedAccountIds, setRevealedAccountIds] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastExpirySyncRef = useRef(0);

  const loadOrders = useCallback(async () => {
    try {
      const res = await apiFetch<{
        vaultItems: VaultItem[];
        smsOrders: SmsOrder[];
        boostingOrders: BoostingOrder[];
        balance?: number;
      }>('/api/orders/all');
      setVaultItems(res.vaultItems);
      setSmsOrders(res.smsOrders);
      setBoostingOrders(res.boostingOrders);
      if (typeof res.balance === 'number') {
        updateLocalBalance(res.balance);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load orders', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, updateLocalBalance]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const hasWaitingSms = smsOrders.some((o) => o.status === 'waiting');

  useEffect(() => {
    if (!hasWaitingSms) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [hasWaitingSms]);

  useEffect(() => {
    if (!hasWaitingSms) return;
    const hasExpired = smsOrders.some((o) => {
      if (o.status !== 'waiting') return false;
      const exp = new Date(o.expiresAt).getTime();
      return Number.isFinite(exp) && nowMs >= exp;
    });
    if (hasExpired && nowMs - lastExpirySyncRef.current > 2500) {
      lastExpirySyncRef.current = nowMs;
      void loadOrders();
    }
  }, [hasWaitingSms, nowMs, smsOrders, loadOrders]);

  const unifiedOrders = useMemo<UnifiedOrder[]>(() => {
    const items: UnifiedOrder[] = [
      ...vaultItems.map((v) => ({
        kind: 'vault' as const,
        id: v.id,
        createdAt: v.createdAt,
        title: v.title,
        subtitle: `${v.category} · ${v.deliveryType}`,
        amount: v.price,
        status: 'delivered',
        data: v,
      })),
      ...smsOrders.map((s) => ({
        kind: 'sms' as const,
        id: s.id,
        createdAt: s.createdAt,
        title: `${s.serviceName} (${s.countryName})`,
        subtitle:
          !s.phoneNumber || s.phoneNumber === 'Awaiting number'
            ? 'Awaiting number'
            : s.phoneNumber,
        amount: s.price,
        status: s.status,
        data: s,
      })),
      ...boostingOrders.map((b) => ({
        kind: 'boosting' as const,
        id: b.id,
        createdAt: b.createdAt,
        title: b.serviceName,
        subtitle: `${b.platform} · ${b.quantity.toLocaleString()} qty`,
        amount: b.amount,
        status: b.status,
        data: b,
      })),
    ];
    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [vaultItems, smsOrders, boostingOrders]);

  const query = search.trim().toLowerCase();

  const filteredOrders = useMemo(() => {
    return unifiedOrders.filter((ord) => {
      if (filter !== 'all' && ord.kind !== filter) return false;
      if (!query) return true;
      if (
        ord.id.toLowerCase().includes(query) ||
        ord.title.toLowerCase().includes(query) ||
        ord.subtitle.toLowerCase().includes(query) ||
        ord.status.toLowerCase().includes(query)
      ) {
        return true;
      }
      if (ord.kind === 'boosting') {
        return ord.data.targetUrl.toLowerCase().includes(query);
      }
      if (ord.kind === 'sms' && ord.data.otpCode) {
        return ord.data.otpCode.toLowerCase().includes(query);
      }
      return false;
    });
  }, [unifiedOrders, filter, query]);

  const totalOrdersCount = unifiedOrders.length;
  const activeCount = unifiedOrders.filter((o) =>
    ['waiting', 'pending', 'processing', 'in progress'].includes(o.status.toLowerCase()),
  ).length;
  const completedCount = unifiedOrders.filter((o) =>
    ['delivered', 'completed', 'received'].includes(o.status.toLowerCase()),
  ).length;

  const toggleRevealAccount = (id: string) => {
    setRevealedAccountIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCheckOtp = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await apiFetch<{ order: SmsOrder; balance?: number }>(
        `/api/sms/orders/${orderId}/check-otp`,
        { method: 'POST' },
      );
      setSmsOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      if (typeof res.balance === 'number') {
        updateLocalBalance(res.balance);
      }
      notify(
        res.order.otpCode
          ? `OTP received: ${res.order.otpCode}`
          : res.order.status === 'expired'
            ? '15-minute timer expired and wallet refunded'
            : 'SMS inbox refreshed',
        res.order.otpCode ? 'success' : 'info',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to check OTP', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelSms = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await apiFetch<{ order: SmsOrder; balance: number }>(
        `/api/sms/orders/${orderId}/cancel`,
        { method: 'POST' },
      );
      setSmsOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      updateLocalBalance(res.balance);
      notify('Number cancelled and wallet refunded', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancellation failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestRefill = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await apiFetch<{ order: BoostingOrder }>(`/api/boosting/orders/${orderId}/refill`, {
        method: 'POST',
      });
      setBoostingOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      notify('Refill request submitted to our Team', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Refill failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const renderTypePill = (kind: UnifiedOrder['kind']) => {
    if (kind === 'vault') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-sky-300">
          <KeyRound className="w-3.5 h-3.5" />
          Account
        </span>
      );
    }
    if (kind === 'sms') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <Phone className="w-3.5 h-3.5" />
          Number
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
        <TrendingUp className="w-3.5 h-3.5" />
        Boost
      </span>
    );
  };

  const renderVaultDetails = (item: VaultItem) => {
    const parsedCred = parseAccountCredential(item.deliveredCredential);
    return (
      <div className="p-4 bg-slate-50/90 dark:bg-slate-950/70 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Order Credentials · <span className="font-mono text-slate-700 dark:text-slate-300">{item.id}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await copyText(item.deliveredCredential);
                notify('Credential copied to clipboard', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              {parsedCred ? 'Copy All' : 'Copy Key'}
            </button>
            <button
              type="button"
              onClick={() => {
                downloadOrderTxt(item);
                notify('Order details downloaded (.txt)', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download .txt
            </button>
          </div>
        </div>

        {parsedCred ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { label: 'Login', value: parsedCred.login },
              { label: 'Password', value: parsedCred.password },
              { label: '2FA', value: parsedCred.twoFactor },
            ].map((field) => (
              <div
                key={field.label}
                className="flex items-center justify-between gap-2 p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase text-slate-400">{field.label}</p>
                  <p className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                    {field.value}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await copyText(field.value);
                    notify(`${field.label} copied`, 'success');
                  }}
                  className="p-1.5 rounded-md text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60 shrink-0 cursor-pointer"
                  aria-label={`Copy ${field.label}`}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 break-all">
            {item.deliveredCredential}
          </div>
        )}
      </div>
    );
  };

  const renderOrderActions = (ord: UnifiedOrder) => {
    if (ord.kind === 'vault') {
      const isRevealed = Boolean(revealedAccountIds[ord.id]);
      return (
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => toggleRevealAccount(ord.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
              isRevealed
                ? 'border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                : 'text-white bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {isRevealed ? 'Hide' : 'View'}
          </button>
          <button
            type="button"
            onClick={() => {
              downloadOrderTxt(ord.data);
              notify('Order downloaded (.txt)', 'success');
            }}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Download .txt"
            aria-label="Download order text file"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    if (ord.kind === 'sms') {
      const sms = ord.data;
      return (
        <div className="flex items-center gap-1.5 flex-wrap">
          {sms.status === 'waiting' && (() => {
            const timer = formatCountdown(sms.expiresAt, nowMs);
            return (
              <span
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-[11px] font-bold border tabular-nums ${
                  timer.isUrgent
                    ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900'
                    : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900'
                }`}
              >
                <Clock className="w-3 h-3" />
                {timer.remainingMs > 0 ? timer.label : '00:00'}
              </span>
            );
          })()}
          {sms.otpCode && (
            <button
              type="button"
              onClick={async () => {
                await copyText(sms.otpCode || '');
                notify('OTP copied', 'success');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono text-xs font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {sms.otpCode}
            </button>
          )}
          {sms.status === 'waiting' && (
            <>
              <button
                type="button"
                disabled={busyId === sms.id}
                onClick={() => handleCheckOtp(sms.id)}
                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                Check SMS
              </button>
              <button
                type="button"
                disabled={busyId === sms.id}
                onClick={() => handleCancelSms(sms.id)}
                className="px-2.5 py-1.5 text-xs font-semibold text-rose-600 border border-rose-200 dark:border-rose-900 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                Cancel
              </button>
            </>
          )}
        </div>
      );
    }

    const boost = ord.data;
    if (boost.status === 'completed') {
      return (
        <button
          type="button"
          disabled={busyId === boost.id}
          onClick={() => handleRequestRefill(boost.id)}
          className="px-3 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          Refill
        </button>
      );
    }
    return (
      <span className="text-[11px] text-slate-400">
        Remains: {boost.remains.toLocaleString()}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
            <PackageCheck className="w-6 h-6 text-blue-600 dark:text-sky-400" />
            {getSectionCopy(catalog?.settings, 'ordersTitle', { symbol })}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {getSectionCopy(catalog?.settings, 'ordersSubtitle', { symbol })}
          </p>
        </div>

        <button
          type="button"
          onClick={loadOrders}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* Compact Stats Strip */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Total Orders', value: totalOrdersCount, tone: 'text-slate-900 dark:text-white' },
          { label: 'Active', value: activeCount, tone: 'text-blue-600 dark:text-sky-400' },
          { label: 'Completed', value: completedCount, tone: 'text-emerald-600 dark:text-emerald-400' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3"
          >
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{stat.label}</p>
            <p className={`font-display text-xl sm:text-2xl font-extrabold tabular-nums mt-0.5 ${stat.tone}`}>
              {loading ? '—' : stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Single Clean Orders Container (Standard Website List / Table) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
        {/* Toolbar: Tabs + Search */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
            {(
              [
                { id: 'all', label: `All (${totalOrdersCount})` },
                { id: 'vault', label: `Accounts (${vaultItems.length})` },
                { id: 'sms', label: `Numbers (${smsOrders.length})` },
                { id: 'boosting', label: `Boosting (${boostingOrders.length})` },
              ] as { id: OrderFilter; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === t.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="w-full sm:w-64 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-500/40">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search orders..."
              className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading your orders...</div>
        ) : totalOrdersCount === 0 ? (
          <div className="p-12 text-center space-y-4">
            <ShoppingBag className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                No orders yet
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                Your purchased accounts, virtual numbers, and boosting orders will appear right here in one clean list.
              </p>
            </div>
            {onNavigate && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('marketplace')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
                >
                  Browse Marketplace
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('sms')}
                  className="px-4 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl cursor-pointer"
                >
                  Buy Number
                </button>
              </div>
            )}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No orders matched your filter or search.
            </p>
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setSearch('');
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
            >
              Show All Orders
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Standard Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-5">Item</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredOrders.map((ord) => {
                    const isVaultOpen = ord.kind === 'vault' && Boolean(revealedAccountIds[ord.id]);
                    return (
                      <Fragment key={`${ord.kind}-${ord.id}`}>
                        <tr className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                          <td className="py-3.5 px-5 min-w-[220px]">
                            <p className="font-semibold text-slate-900 dark:text-white leading-snug">
                              {ord.title}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-xs">
                              {ord.kind === 'sms' && ord.subtitle !== 'Awaiting number' ? (
                                <span className="font-mono text-blue-600 dark:text-sky-400">{ord.subtitle}</span>
                              ) : (
                                ord.subtitle
                              )}
                              {' · '}
                              <span className="font-mono text-[11px] text-slate-400">#{ord.id.slice(-8)}</span>
                            </p>
                            {ord.kind === 'boosting' && (
                              <p className="text-[11px] text-slate-400 truncate max-w-xs mt-0.5">
                                {ord.data.targetUrl}
                              </p>
                            )}
                            {ord.kind === 'sms' && ord.data.smsText && (
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-1 line-clamp-1">
                                {ord.data.smsText}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">{renderTypePill(ord.kind)}</td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                            {new Date(ord.createdAt).toLocaleDateString()}
                            <br />
                            <span className="text-[11px] text-slate-400">
                              {new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatNaira(ord.amount, symbol)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize border ${getStatusBadgeClass(ord.status)}`}
                            >
                              {ord.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 whitespace-nowrap">
                            <div className="flex justify-end">{renderOrderActions(ord)}</div>
                          </td>
                        </tr>
                        {isVaultOpen && (
                          <tr>
                            <td colSpan={6} className="px-5 pb-4 pt-1">
                              {renderVaultDetails(ord.data)}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Flat Rows List */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredOrders.map((ord) => {
                const isVaultOpen = ord.kind === 'vault' && Boolean(revealedAccountIds[ord.id]);
                return (
                  <div key={`${ord.kind}-${ord.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {renderTypePill(ord.kind)}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold capitalize border ${getStatusBadgeClass(ord.status)}`}
                          >
                            {ord.status}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug pt-0.5">
                          {ord.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {ord.kind === 'sms' && ord.subtitle !== 'Awaiting number' ? (
                            <span className="font-mono text-blue-600 dark:text-sky-400">{ord.subtitle}</span>
                          ) : (
                            ord.subtitle
                          )}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {formatNaira(ord.amount, symbol)}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {new Date(ord.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    {ord.kind === 'boosting' && (
                      <p className="text-[11px] text-slate-400 truncate">{ord.data.targetUrl}</p>
                    )}
                    {ord.kind === 'sms' && ord.data.smsText && (
                      <p className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        {ord.data.smsText}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-[10px] text-slate-400">#{ord.id.slice(-8)}</span>
                      {renderOrderActions(ord)}
                    </div>

                    {isVaultOpen && <div className="pt-1">{renderVaultDetails(ord.data)}</div>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
