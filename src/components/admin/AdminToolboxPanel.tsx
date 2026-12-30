import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Link2,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, formatNaira, resolveApiUrl } from '../../lib/api';
import { downloadCsvFile } from '../../lib/csvExport';
import type {
  AdminFeatureTab,
  MarketplaceListing,
  PlatformSettings,
  PublicUser,
  SmsOrder,
  WalletTransaction,
} from '../../types';

interface HealthCheckResult {
  key: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
  latencyMs: number;
}

interface AdminToolboxPanelProps {
  settings: PlatformSettings;
  users: PublicUser[];
  transactions: WalletTransaction[];
  smsOrders: SmsOrder[];
  marketplaceListings: MarketplaceListing[];
  pendingDepositsCount: number;
  openTicketsCount: number;
  onRefresh: () => Promise<void>;
  onNavigateTab: (tab: AdminFeatureTab) => void;
}

export function AdminToolboxPanel({
  settings,
  users,
  transactions,
  smsOrders,
  marketplaceListings,
  pendingDepositsCount,
  openTicketsCount,
  onRefresh,
  onNavigateTab,
}: AdminToolboxPanelProps) {
  const { notify, refreshCatalog, openLegal } = useApp();
  const symbol = settings.currencySymbol || '₦';

  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthResults, setHealthResults] = useState<HealthCheckResult[]>([]);
  const [syncingTutorials, setSyncingTutorials] = useState(false);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const paymonetraWebhookUrl = `${origin}/api/payments/paymonetra/webhook`;
  const manesmsWebhookUrl = `${origin}/api/webhooks/manesms`;

  const waitingSmsCount = useMemo(
    () => smsOrders.filter((s) => s.status === 'waiting').length,
    [smsOrders],
  );
  const outOfStockCount = useMemo(
    () => marketplaceListings.filter((l) => l.active && l.stock <= 0).length,
    [marketplaceListings],
  );
  const lowStockCount = useMemo(
    () => marketplaceListings.filter((l) => l.active && l.stock > 0 && l.stock <= 3).length,
    [marketplaceListings],
  );
  const unverifiedUsersCount = useMemo(
    () => users.filter((u) => u.emailVerified === false).length,
    [users],
  );
  const suspendedUsersCount = useMemo(
    () => users.filter((u) => u.status === 'suspended').length,
    [users],
  );
  const payrepUsersCount = useMemo(
    () => users.filter((u) => Boolean(u.paymonetraAccountNumber)).length,
    [users],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const matchedUsers = users
      .filter(
        (u) =>
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.paymonetraAccountNumber || '').toLowerCase().includes(q) ||
          u.referralCode.toLowerCase().includes(q),
      )
      .slice(0, 6);
    const matchedTx = transactions
      .filter(
        (t) =>
          (t.externalReference || '').toLowerCase().includes(q) ||
          (t.merchantReference || '').toLowerCase().includes(q) ||
          t.userEmail.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q),
      )
      .slice(0, 5);
    const matchedSms = smsOrders
      .filter(
        (s) =>
          s.phoneNumber.toLowerCase().includes(q) ||
          s.serviceName.toLowerCase().includes(q) ||
          s.userEmail.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q),
      )
      .slice(0, 5);
    return { matchedUsers, matchedTx, matchedSms };
  }, [searchQuery, users, transactions, smsOrders]);

  const handleCopy = async (id: string, value: string, label: string) => {
    try {
      await copyText(value);
      setCopiedId(id);
      notify(`${label} copied`, 'success');
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      notify(`Failed to copy ${label}`, 'error');
    }
  };

  const runHealthChecks = async () => {
    setCheckingHealth(true);
    const results: HealthCheckResult[] = [];

    const checkEndpoint = async (
      key: string,
      label: string,
      path: string,
      evaluate: (status: number, body: Record<string, unknown>) => { status: 'ok' | 'warn' | 'error'; detail: string },
    ) => {
      const start = performance.now();
      try {
        const res = await fetch(resolveApiUrl(path), { cache: 'no-store' });
        const latencyMs = Math.round(performance.now() - start);
        let body: Record<string, unknown> = {};
        try {
          body = (await res.json()) as Record<string, unknown>;
        } catch {
          // non-JSON response
        }
        const evaluated = evaluate(res.status, body);
        results.push({ key, label, latencyMs, ...evaluated });
      } catch (err) {
        results.push({
          key,
          label,
          status: 'error',
          detail: err instanceof Error ? err.message : 'Network error',
          latencyMs: Math.round(performance.now() - start),
        });
      }
    };

    await Promise.all([
      checkEndpoint('api', 'Core API Server', '/api/health', (status, body) => ({
        status: status === 200 && body.ok !== false ? 'ok' : 'error',
        detail: status === 200 ? 'Healthy & responding' : `HTTP ${status}`,
      })),
      checkEndpoint('paymonetra', 'Paymonetra Auto-Funding Webhook', '/api/payments/paymonetra/webhook', (status, body) => {
        if (status !== 200) return { status: 'error', detail: `HTTP ${status}` };
        const configured = Boolean(body.configured);
        const apiConfigured = Boolean(body.apiConfigured);
        if (configured && apiConfigured) {
          return { status: 'ok', detail: 'API & Webhook secret active' };
        }
        return {
          status: 'warn',
          detail: `Missing Cloudflare Runtime Secret (${!apiConfigured ? 'SECRET_KEY' : ''}${!apiConfigured && !configured ? ' + ' : ''}${!configured ? 'WEBHOOK_SECRET' : ''})`,
        };
      }),
      checkEndpoint('manesms', 'ManeSMS Live OTP Webhook', '/api/webhooks/manesms', (status, body) => {
        if (status !== 200) return { status: 'error', detail: `HTTP ${status}` };
        const apiOk = Boolean(body.apiConfigured);
        const whOk = Boolean(body.webhookConfigured);
        if (apiOk && whOk) return { status: 'ok', detail: 'API & Signing secret active' };
        return {
          status: 'warn',
          detail: `Incomplete config (api: ${apiOk ? 'on' : 'off'}, webhook: ${whOk ? 'on' : 'off'})`,
        };
      }),
      checkEndpoint('catalog', 'Public Catalog & Marketplace Feed', '/api/public/catalog', (status, body) => {
        const count = Array.isArray(body.marketplaceListings) ? body.marketplaceListings.length : 0;
        return status === 200
          ? { status: 'ok', detail: `${count} active marketplace item${count === 1 ? '' : 's'} served` }
          : { status: 'error', detail: `HTTP ${status}` };
      }),
    ]);

    setHealthResults(results);
    setCheckingHealth(false);
    const hasWarnOrErr = results.some((r) => r.status !== 'ok');
    notify(
      hasWarnOrErr ? 'Health check finished — review warnings below.' : 'All live services are healthy!',
      hasWarnOrErr ? 'info' : 'success',
    );
  };

  const handleSyncLatestTutorials = async () => {
    setSyncingTutorials(true);
    try {
      await apiFetch('/api/admin/tutorials/sync-latest', { method: 'POST' });
      await onRefresh();
      notify('Funding & Buy Number tutorials updated to the latest guides!', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to sync tutorials', 'error');
    } finally {
      setSyncingTutorials(false);
    }
  };

  const handleClearLocalCaches = async () => {
    setRefreshingCache(true);
    try {
      localStorage.removeItem('suredeal_public_catalog_cache_v1');
      localStorage.removeItem('suredeal_mp_cache_v1');
      await Promise.all([refreshCatalog(), onRefresh()]);
      notify('Storefront cache cleared & freshly reloaded!', 'success');
    } catch {
      notify('Failed to refresh caches', 'error');
    } finally {
      setRefreshingCache(false);
    }
  };

  const handleQuickToggle = async (
    key: 'maintenanceMode' | 'enableMarketplace' | 'enableSmsService' | 'flashSaleEnabled',
    label: string,
  ) => {
    setTogglingKey(key);
    try {
      const nextVal = !Boolean(settings[key]);
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ [key]: nextVal }),
      });
      await Promise.all([onRefresh(), refreshCatalog()]);
      notify(`${label} turned ${nextVal ? 'ON' : 'OFF'}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : `Failed to toggle ${label}`, 'error');
    } finally {
      setTogglingKey(null);
    }
  };

  const exportUsersCsv = () => {
    downloadCsvFile(
      `suredeal-users-${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Name', 'Email', 'Role', 'Status', 'Verified', 'Balance', 'Payrep Account', 'Referral Code', 'Joined'],
      users.map((u) => [
        u.id,
        u.name,
        u.email,
        u.role,
        u.status,
        u.emailVerified ? 'Yes' : 'No',
        u.balance,
        u.paymonetraAccountNumber || '',
        u.referralCode,
        u.createdAt,
      ]),
    );
    notify('Users CSV downloaded', 'success');
  };

  const exportTransactionsCsv = () => {
    downloadCsvFile(
      `suredeal-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'User Email', 'Type', 'Status', 'Amount', 'Method', 'Reference', 'Description', 'Date'],
      transactions.map((t) => [
        t.id,
        t.userEmail,
        t.type,
        t.status,
        t.amount,
        t.paymentMethod || '',
        t.externalReference || t.merchantReference || '',
        t.description,
        t.createdAt,
      ]),
    );
    notify('Transactions CSV downloaded', 'success');
  };

  const exportInventoryCsv = () => {
    downloadCsvFile(
      `suredeal-marketplace-${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Title', 'Category', 'Price', 'Stock', 'Active', 'Delivery'],
      marketplaceListings.map((l) => [
        l.id,
        l.title,
        l.category,
        l.price,
        l.stock,
        l.active ? 'Yes' : 'No',
        l.deliveryType,
      ]),
    );
    notify('Marketplace inventory CSV downloaded', 'success');
  };

  const auditCards = [
    {
      label: 'Pending Deposits',
      count: pendingDepositsCount,
      tone: pendingDepositsCount > 0 ? 'amber' : 'emerald',
      tab: 'orders' as AdminFeatureTab,
      icon: Wallet,
    },
    {
      label: 'Waiting SMS Orders',
      count: waitingSmsCount,
      tone: waitingSmsCount > 0 ? 'blue' : 'emerald',
      tab: 'sms_numbers' as AdminFeatureTab,
      icon: Smartphone,
    },
    {
      label: 'Out of Stock Items',
      count: outOfStockCount,
      tone: outOfStockCount > 0 ? 'rose' : 'emerald',
      tab: 'catalog' as AdminFeatureTab,
      icon: Package,
    },
    {
      label: 'Low Stock (1–3 left)',
      count: lowStockCount,
      tone: lowStockCount > 0 ? 'amber' : 'emerald',
      tab: 'catalog' as AdminFeatureTab,
      icon: AlertTriangle,
    },
    {
      label: 'Open Support Tickets',
      count: openTicketsCount,
      tone: openTicketsCount > 0 ? 'amber' : 'emerald',
      tab: 'support' as AdminFeatureTab,
      icon: ShieldAlert,
    },
    {
      label: 'Unverified Accounts',
      count: unverifiedUsersCount,
      tone: unverifiedUsersCount > 0 ? 'blue' : 'emerald',
      tab: 'users' as AdminFeatureTab,
      icon: Users,
    },
  ];

  const toneClasses: Record<string, string> = {
    emerald: 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300',
    amber: 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300',
    rose: 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300',
    blue: 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-sky-300',
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-600 to-sky-500 text-white rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-md shadow-blue-600/15">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-100">
            <Wrench className="w-3.5 h-3.5" />
            Overwatch · Admin Operations Toolbox
          </div>
          <h2 className="font-display text-lg sm:text-xl font-extrabold">
            Live Diagnostics, Quick Lookup &amp; Maintenance Tools
          </h2>
          <p className="text-xs sm:text-sm text-blue-50">
            Monitor live webhooks, look up users or Payrep accounts instantly, export clean reports, sync tutorials, and jump straight to items needing attention.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runHealthChecks()}
          disabled={checkingHealth}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-blue-700 hover:bg-blue-50 text-xs font-extrabold shadow-sm cursor-pointer disabled:opacity-60"
        >
          <Activity className={`w-4 h-4 ${checkingHealth ? 'animate-pulse' : ''}`} />
          {checkingHealth ? 'Checking...' : 'Run Health Check'}
        </button>
      </div>

      {/* Actionable Audit Grid */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Operations Audit
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {auditCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.label}
                type="button"
                onClick={() => onNavigateTab(card.tab)}
                className={`p-4 rounded-2xl border text-left transition-transform hover:-translate-y-0.5 cursor-pointer space-y-2 ${toneClasses[card.tone]}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon className="w-4 h-4 shrink-0" />
                  <ArrowRight className="w-3.5 h-3.5 opacity-60" />
                </div>
                <p className="font-display text-2xl font-extrabold tabular-nums">{card.count}</p>
                <p className="text-[11px] font-bold leading-tight">{card.label}</p>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400 px-1">
          <span>
            Dedicated Payrep accounts issued: <strong className="text-slate-800 dark:text-white">{payrepUsersCount}</strong>
          </span>
          <span>•</span>
          <span>
            Suspended accounts: <strong className="text-slate-800 dark:text-white">{suspendedUsersCount}</strong>
          </span>
        </div>
      </section>

      {/* Instant Global Lookup */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-blue-600" />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Smart Global Lookup (Users, Payrep Accounts, Transactions &amp; Orders)
          </h3>
        </div>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by email, name, Payrep account number, phone number, or transaction reference..."
          className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />

        {searchResults && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                Users ({searchResults.matchedUsers.length})
              </p>
              {searchResults.matchedUsers.length === 0 ? (
                <p className="text-xs text-slate-500">No matching users.</p>
              ) : (
                searchResults.matchedUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onNavigateTab('users')}
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-left hover:border-blue-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold truncate">{u.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{u.email}</p>
                    <p className="text-[11px] font-mono text-blue-600 dark:text-sky-400 mt-0.5">
                      {formatNaira(u.balance, symbol)}
                      {u.paymonetraAccountNumber ? ` · ${u.paymonetraAccountNumber}` : ''}
                    </p>
                  </button>
                ))
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                Transactions ({searchResults.matchedTx.length})
              </p>
              {searchResults.matchedTx.length === 0 ? (
                <p className="text-xs text-slate-500">No matching transactions.</p>
              ) : (
                searchResults.matchedTx.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onNavigateTab('orders')}
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-left hover:border-blue-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold truncate">
                      {formatNaira(t.amount, symbol)} · {t.status}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{t.userEmail}</p>
                    <p className="text-[10px] font-mono text-slate-400 truncate">
                      {t.externalReference || t.merchantReference || t.id}
                    </p>
                  </button>
                ))
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                SMS Orders ({searchResults.matchedSms.length})
              </p>
              {searchResults.matchedSms.length === 0 ? (
                <p className="text-xs text-slate-500">No matching SMS orders.</p>
              ) : (
                searchResults.matchedSms.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onNavigateTab('sms_numbers')}
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-left hover:border-blue-400 cursor-pointer"
                  >
                    <p className="text-xs font-bold truncate">
                      {s.serviceName} · {s.status}
                    </p>
                    <p className="text-[11px] font-mono text-blue-600 dark:text-sky-400 truncate">
                      {s.phoneNumber}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">{s.userEmail}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </section>

      {/* Live Health Results + Webhook URLs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600" />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Live Service Health
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void runHealthChecks()}
              disabled={checkingHealth}
              className="text-xs font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50"
            >
              {checkingHealth ? 'Checking...' : 'Check Now'}
            </button>
          </div>

          {healthResults.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Click <strong>Check Now</strong> to verify live response times and webhook secret readiness (read-only; never exposes secret values).
            </p>
          ) : (
            <div className="space-y-2.5">
              {healthResults.map((res) => (
                <div
                  key={res.key}
                  className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {res.status === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : res.status === 'warn' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{res.label}</p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">{res.detail}</p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono font-bold text-slate-400 shrink-0">
                    {res.latencyMs}ms
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-600" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Webhook URLs &amp; Legal Page Links
            </h3>
          </div>
          <div className="space-y-3">
            {[
              { id: 'wh_pm', label: 'Paymonetra Webhook URL', value: paymonetraWebhookUrl },
              { id: 'wh_ms', label: 'ManeSMS Webhook URL', value: manesmsWebhookUrl },
            ].map((item) => (
              <div key={item.id} className="space-y-1">
                <p className="text-[11px] font-bold text-slate-500">{item.label}</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono truncate">
                    {item.value}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, item.value, item.label)}
                    className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedId === item.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === item.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            ))}

            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openLegal('terms')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-blue-400 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                Preview Terms Page
              </button>
              <button
                type="button"
                onClick={() => openLegal('privacy')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-blue-400 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                Preview Privacy Page
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Quick Feature Switches & Maintenance Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-blue-600" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Quick Service Switches
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                { key: 'maintenanceMode', label: 'Maintenance Mode', active: Boolean(settings.maintenanceMode) },
                { key: 'enableMarketplace', label: 'Marketplace Live', active: settings.enableMarketplace !== false },
                { key: 'enableSmsService', label: 'Buy Number Live', active: settings.enableSmsService !== false },
                { key: 'flashSaleEnabled', label: 'Flash Sale Active', active: Boolean(settings.flashSaleEnabled) },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={togglingKey === item.key}
                onClick={() => void handleQuickToggle(item.key, item.label)}
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                  item.active
                    ? item.key === 'maintenanceMode'
                      ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                      : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <span className="text-xs font-bold text-slate-900 dark:text-white">{item.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                    item.active
                      ? item.key === 'maintenanceMode'
                        ? 'bg-amber-500 text-white'
                        : 'bg-blue-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {item.active ? 'ON' : 'OFF'}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-600" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Sync &amp; Safe Data Exports
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={syncingTutorials}
              onClick={() => void handleSyncLatestTutorials()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {syncingTutorials ? 'Syncing...' : 'Sync Latest Tutorials'}
            </button>
            <button
              type="button"
              disabled={refreshingCache}
              onClick={() => void handleClearLocalCaches()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingCache ? 'animate-spin' : ''}`} />
              Refresh Store Cache
            </button>
            <button
              type="button"
              onClick={exportUsersCsv}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-blue-600" />
              Export Users CSV
            </button>
            <button
              type="button"
              onClick={exportTransactionsCsv}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-blue-600" />
              Export Ledger CSV
            </button>
            <button
              type="button"
              onClick={exportInventoryCsv}
              className="sm:col-span-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              Export Marketplace Inventory CSV
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
