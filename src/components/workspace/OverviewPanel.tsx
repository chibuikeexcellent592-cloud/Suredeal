import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Gift,
  Headphones,
  History,
  Info,
  KeyRound,
  Lock,
  MessageSquare,
  PackageCheck,
  Phone,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, formatNaira } from '../../lib/api';
import { getSectionIconComponent } from '../../lib/sectionIcons';
import { DEFAULT_V2_CHANGELOG_ITEMS } from '../../../shared/sectionPins';
import type { NotificationItem, TutorialItem, WalletTransaction } from '../../types';

interface OverviewResponse {
  stats: {
    activeSmsCount: number;
    totalSmsCount: number;
    activeBoostingCount: number;
    vaultCount: number;
    referralsCount: number;
    unreadNotifications: number;
  };
  recentTransactions: WalletTransaction[];
  notifications: NotificationItem[];
  tutorials: TutorialItem[];
}

interface OverviewPanelProps {
  onNavigate: (tab: string) => void;
}

import { RecentActivityFeed } from '../RecentActivityFeed';
import { SafeImage } from '../SafeImage';

function getSafeExternalUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

export function OverviewPanel({ onNavigate }: OverviewPanelProps) {
  const { user, catalog, impersonatingFromAdmin } = useApp();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hideBalance, setHideBalance] = useState(false);
  const [selectedNotice, setSelectedNotice] = useState<NotificationItem | null>(null);
  const [changelogDismissed, setChangelogDismissed] = useState(() => {
    try {
      return localStorage.getItem('suredeal_v2_changelog_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const symbol = catalog?.settings?.currencySymbol || '₦';
  const firstName = (user?.name || 'User').trim().split(/\s+/)[0];

  useEffect(() => {
    let active = true;
    apiFetch<OverviewResponse>('/api/dashboard/overview')
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.balance]);

  const settings = catalog?.settings;
  const noticeEnabled = settings?.dashboardNoticeEnabled !== false;
  const noticeText =
    settings?.dashboardNoticeText?.trim() ||
    'This platform provides digital tools for legitimate use only. Users are responsible.';
  const noticeTone = settings?.dashboardNoticeTone || 'amber';

  const walletBadge = settings?.dashboardWalletBadge?.trim() || '';
  const rawWalletTitle = settings?.dashboardWalletTitle?.trim() || 'Dashboard Overview, {{NAME}} 👋';
  const walletTitle = rawWalletTitle.replace(/\{\{NAME\}\}/gi, firstName);
  const walletSubtitle =
    settings?.dashboardWalletSubtitle?.trim() ||
    (user?.role === 'admin'
      ? 'Overwatch creator access is active across your storefront and catalog.'
      : 'Rent virtual SMS numbers, launch social campaigns, and manage your digital Vault.');
  const balanceLabel = settings?.dashboardBalanceLabel?.trim() || 'Account Balance';
  const fundButtonLabel = settings?.dashboardFundButtonLabel?.trim() || 'Add Funds';
  const historyButtonLabel = settings?.dashboardHistoryButtonLabel?.trim() || 'History';

  const activeDashboardBanners = (settings?.dashboardBanners || []).filter(
    (b) => b.active && b.imageUrl?.trim(),
  );

  const noticeBoxStyles =
    noticeTone === 'info'
      ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-100'
      : noticeTone === 'emerald'
        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-100'
        : noticeTone === 'rose'
          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-100'
          : 'bg-[#FFF8E7] dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200';

  const NoticeIcon =
    noticeTone === 'info' ? Info : noticeTone === 'emerald' ? CheckCircle2 : AlertTriangle;

  const horizontalKpis = [
    {
      label: 'Active OTP Numbers',
      subtitle: 'Live virtual SMS sessions waiting for codes. Instant numbers ready when you need them.',
      badge: loading ? '—' : `${data?.stats.activeSmsCount ?? 0} ACTIVE`,
      cta: 'Rent Number',
      secondaryLabel: 'My orders',
      secondaryTab: 'orders',
      tab: 'sms',
      icon: MessageSquare,
      iconClass: 'bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Active Boosting',
      subtitle: 'Ongoing social growth & engagement orders delivered quickly from your wallet balance.',
      badge: loading ? '—' : `${data?.stats.activeBoostingCount ?? 0} LIVE`,
      cta: 'Launch Campaign',
      secondaryLabel: 'Boosting orders',
      secondaryTab: 'orders',
      tab: 'boosting',
      icon: TrendingUp,
      iconClass: 'bg-amber-100/80 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400',
    },
    {
      label: 'Vault Credentials',
      subtitle: 'Delivered digital accounts, instant keys, and verified logins stored safely in your Vault.',
      badge: loading ? '—' : `${data?.stats.vaultCount ?? 0} SAVED`,
      cta: 'Open Vault',
      secondaryLabel: 'All orders',
      secondaryTab: 'orders',
      tab: 'marketplace',
      icon: KeyRound,
      iconClass: 'bg-sky-100/90 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400',
    },
    {
      label: 'Referral Invites',
      subtitle: 'Invite friends & unlock wallet commission rewards automatically on every completed top-up.',
      badge: loading ? '—' : `${data?.stats.referralsCount ?? 0} INVITES`,
      cta: 'Refer & Earn',
      secondaryLabel: 'Wallet & funds',
      secondaryTab: 'wallet',
      tab: 'referral',
      icon: Wallet,
      iconClass: 'bg-blue-100/90 dark:bg-blue-950/70 text-blue-600 dark:text-sky-400',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Admin-Configurable Dashboard Notice Alert Box */}
      {noticeEnabled && noticeText && (
        <div
          className={`rounded-2xl border px-4 py-3.5 flex items-start gap-3 text-xs sm:text-sm font-medium leading-relaxed shadow-2xs ${noticeBoxStyles}`}
        >
          <NoticeIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 mt-0.5" />
          <p className="min-w-0 whitespace-pre-line">{noticeText}</p>
        </div>
      )}

      {/* v2.0 What's New Card (Buyer Tier moved to My Profile drawer) */}
      {(() => {
        const showChangelog = settings?.v2ChangelogEnabled !== false && !changelogDismissed;
        if (!showChangelog) return null;
        const changelogTitle = settings?.v2ChangelogTitle?.trim() || "What's New in Version 2.0";
        const changelogItems =
          Array.isArray(settings?.v2ChangelogItems) && settings.v2ChangelogItems.length > 0
            ? settings.v2ChangelogItems
            : DEFAULT_V2_CHANGELOG_ITEMS;
        const versionTag = settings?.versionLabel?.trim() || 'v2.0';

        return (
          <div className="bg-gradient-to-br from-blue-50/90 via-white to-sky-50/80 dark:from-blue-950/35 dark:via-slate-900 dark:to-slate-900 border border-blue-200/80 dark:border-blue-900/60 rounded-2xl p-4 shadow-2xs space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                  <Sparkles className="w-2.5 h-2.5" />
                  {versionTag}
                </span>
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {changelogTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setChangelogDismissed(true);
                  try {
                    localStorage.setItem('suredeal_v2_changelog_dismissed', '1');
                  } catch {
                    // ignore
                  }
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                aria-label="Dismiss What's New"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <ul className="space-y-1 text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">
              {changelogItems.slice(0, 3).map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                  <span className="leading-snug">{line}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      {/* Quick Action Pills Row (Open Overwatch on the Left for Admins) */}
      <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
        {(user?.role === 'admin' || Boolean(impersonatingFromAdmin)) && (
          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className="inline-flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-sm whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <span className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center text-white shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <span>{impersonatingFromAdmin ? 'Exit to Overwatch' : 'Open Overwatch'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('wallet')}
          className="inline-flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-bold shadow-2xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <span className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-300 flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4" />
          </span>
          <span>Fund Account</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('marketplace')}
          className="inline-flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-bold shadow-2xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <span className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-300 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-4 h-4" />
          </span>
          <span>Buy Accounts</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('sms')}
          className="inline-flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-bold shadow-2xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <span className="w-7 h-7 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Phone className="w-4 h-4" />
          </span>
          <span>Buy Number</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('boosting')}
          className="inline-flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-bold shadow-2xs whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <span className="w-7 h-7 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </span>
          <span>Social Boost</span>
        </button>
      </div>

      {/* Vibrant Admin-Editable Balance Hero Card */}
      <section className="rounded-3xl bg-gradient-to-br from-blue-600 via-blue-600 to-sky-500 p-6 sm:p-7 text-white shadow-xl shadow-blue-600/20 space-y-5">
        <div className="space-y-1.5">
          {walletBadge && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider text-blue-50">
              {walletBadge}
            </span>
          )}
          <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
            {walletTitle}
          </h1>
          <p className="text-xs sm:text-sm text-blue-100">
            {walletSubtitle}
          </p>
        </div>

        <div className="pt-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-100">
              <span>{balanceLabel}</span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                className="inline-flex items-center justify-center w-6 h-6 rounded-md hover:bg-white/15 text-white/90 cursor-pointer"
                aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
              >
                {hideBalance ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight mt-1 tabular-nums">
              {hideBalance ? `${symbol}••••••` : formatNaira(user?.balance || 0, symbol)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white text-blue-700 hover:bg-blue-50 text-xs font-extrabold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {fundButtonLabel}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 text-xs font-bold backdrop-blur-xs transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              {historyButtonLabel}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Admin-Managed Dashboard Images / Banners directly beneath Dashboard Overview */}
      {activeDashboardBanners.length > 0 && (
        <div
          className={`grid gap-3.5 ${
            activeDashboardBanners.length === 1 ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'
          }`}
        >
          {activeDashboardBanners.map((banner) => {
            const safeUrl = getSafeExternalUrl(banner.linkUrl);
            const inner = (
              <div className="group relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
                <div className="aspect-[16/6] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <SafeImage
                    src={banner.imageUrl}
                    alt={banner.title || 'Featured Banner'}
                    fallbackTitle={banner.title || 'Featured'}
                    className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform duration-300"
                  />
                </div>
                {banner.title && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 sm:line-clamp-1 leading-snug">
                      {banner.title}
                    </p>
                    {safeUrl && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                        Open
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                )}
              </div>
            );

            return safeUrl ? (
              <a
                key={banner.id}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block"
              >
                {inner}
              </a>
            ) : (
              <div key={banner.id}>{inner}</div>
            );
          })}
        </div>
      )}

      {/* ultimatetechapp-inspired Quick Services Hub Grid */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[26px] p-4 sm:p-5 shadow-2xs space-y-3.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            All Digital Services
          </h2>
          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400">
            Instant Access
          </span>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {[
            { id: 'marketplace', label: 'Accounts', icon: ShoppingBag, tone: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400' },
            { id: 'sms', label: 'Numbers', icon: Phone, tone: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400' },
            { id: 'boosting', label: 'Boosting', icon: TrendingUp, tone: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400' },
            { id: 'orders', label: 'Orders', icon: PackageCheck, tone: 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400' },
            { id: 'wallet', label: 'Fund Wallet', icon: Wallet, tone: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400' },
            { id: 'referral', label: 'Refer & Earn', icon: Gift, tone: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400' },
            { id: 'tutorials', label: 'Guides', icon: BookOpen, tone: 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400' },
            { id: 'support', label: 'Support', icon: Headphones, tone: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300' },
          ].map((svc) => {
            const SvcIcon = svc.icon;
            return (
              <button
                key={svc.id}
                type="button"
                onClick={() => onNavigate(svc.id)}
                className="flex flex-col items-center gap-1.5 p-2.5 rounded-2xl hover:bg-blue-50/60 dark:hover:bg-slate-800/70 transition-colors cursor-pointer group"
              >
                <span className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-105 ${svc.tone}`}>
                  <SvcIcon className="w-5 h-5" />
                </span>
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 leading-tight text-center">
                  {svc.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4 Soft-Tinted Centered Rounded Service Cards (IMG_7298 layout in SureDeal blue palette) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {horizontalKpis.map((item) => {
          const Icon = item.icon;
          const previewThumbs =
            item.tab === 'marketplace'
              ? (catalog?.marketplaceListings || [])
                  .filter((l) => l.imageUrl?.trim())
                  .slice(0, 3)
              : [];
          return (
            <div
              key={item.label}
              className="rounded-[28px] p-6 sm:p-7 border border-blue-200/80 dark:border-blue-800/60 bg-gradient-to-b from-blue-50/90 via-sky-50/45 to-white dark:from-blue-950/40 dark:via-slate-900 dark:to-slate-900 shadow-2xs hover:border-blue-300 dark:hover:border-blue-700 transition-colors flex flex-col justify-between gap-4 text-center"
            >
              <div className="space-y-4">
                <div
                  className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center shadow-xs ${item.iconClass}`}
                >
                  <Icon className="w-7 h-7" />
                </div>

                <div className="flex items-center justify-between gap-2 text-left">
                  <h3 className="font-display text-base sm:text-lg font-extrabold tracking-tight uppercase text-blue-700 dark:text-sky-300 leading-tight truncate">
                    {item.label}
                  </h3>
                  <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-extrabold uppercase tracking-wider shrink-0 tabular-nums">
                    {item.badge}
                  </span>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-sm mx-auto">
                  {item.subtitle}
                </p>

                {previewThumbs.length > 0 && (
                  <div className="flex items-center justify-center gap-2.5 pt-1">
                    {previewThumbs.map((listing) => (
                      <button
                        key={listing.id}
                        type="button"
                        onClick={() => onNavigate('marketplace')}
                        className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl overflow-hidden border border-blue-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xs hover:scale-105 transition-transform cursor-pointer shrink-0"
                        title={listing.title}
                      >
                        <SafeImage
                          src={listing.imageUrl}
                          alt={listing.title}
                          fallbackTitle={listing.title}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate(item.tab)}
                  className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-sm font-extrabold shadow-sm shadow-blue-600/20 transition-all cursor-pointer"
                >
                  {item.cta}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate(item.secondaryTab)}
                  className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer mx-auto"
                >
                  <span>{item.secondaryLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Admin-Created Custom Sections Showcase (ultimatetechapp card style) */}
      {(catalog?.customSections || []).filter((s) => s.active !== false).length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(catalog?.customSections || [])
            .filter((s) => s.active !== false)
            .slice(0, 4)
            .map((sec) => {
              const SecIcon = getSectionIconComponent(sec.icon);
              const thumbs = (sec.products || [])
                .filter((p) => p.active !== false && p.imageUrl?.trim())
                .slice(0, 3);
              return (
                <div
                  key={sec.id}
                  className="rounded-[28px] p-6 sm:p-7 border border-blue-200/80 dark:border-blue-800/60 bg-gradient-to-b from-sky-50/90 via-blue-50/35 to-white dark:from-blue-950/35 dark:via-slate-900 dark:to-slate-900 shadow-2xs flex flex-col justify-between gap-4 text-center"
                >
                  <div className="space-y-4">
                    <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center bg-blue-100/90 dark:bg-blue-950/70 text-blue-600 dark:text-sky-400 shadow-xs">
                      <SecIcon className="w-7 h-7" />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-left">
                      <h3 className="font-display text-base sm:text-lg font-extrabold tracking-tight uppercase text-blue-700 dark:text-sky-300 leading-tight truncate">
                        {sec.name}
                      </h3>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                        {sec.badgeTag || `${(sec.products || []).length} ITEMS`}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-sm mx-auto line-clamp-2">
                      {sec.heroSubtitle || sec.description}
                    </p>
                    {thumbs.length > 0 && (
                      <div className="flex items-center justify-center gap-2.5 pt-1">
                        {thumbs.map((p) => (
                          <div
                            key={p.id}
                            className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border border-blue-100 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xs shrink-0"
                          >
                            <SafeImage
                              src={p.imageUrl}
                              alt={p.title}
                              fallbackTitle={p.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate(`section:${sec.id}`)}
                      className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-sm shadow-blue-600/20 transition-all cursor-pointer"
                    >
                      Explore {sec.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('orders')}
                      className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer mx-auto"
                    >
                      <span>My orders</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {/* How It Works & Trust Protection Strip (cloned from ultimatetechapp.com structure in blue) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[24px] p-5 space-y-3.5 shadow-2xs">
          <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            How It Works
          </h2>
          <div className="space-y-3">
            {[
              { step: '1', title: 'Fund Your Wallet', desc: 'Deposit securely into your account balance in seconds.' },
              { step: '2', title: 'Choose Any Service', desc: 'Accounts, virtual OTP numbers, social boost, or custom packs.' },
              { step: '3', title: 'Instant Delivery', desc: 'Copy or download credentials anytime inside your Orders list.' },
            ].map((s) => (
              <div key={s.step} className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                  {s.step}
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                    {s.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                    {s.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-2 gap-3">
          {[
            { icon: Zap, title: 'Instant Delivery', desc: 'Automated access straight to your Orders tab right after checkout.' },
            { icon: ShieldCheck, title: 'Refund Protection', desc: 'Non-delivery protection backed by fast wallet refunds after review.' },
            { icon: Lock, title: 'Encrypted Payments', desc: 'Protected wallet transactions and verified receipt screening.' },
            { icon: Headphones, title: '24/7 Live Help Desk', desc: 'Dedicated team support via Help Desk and WhatsApp whenever needed.' },
          ].map((trust) => {
            const TIcon = trust.icon;
            return (
              <div
                key={trust.title}
                className="rounded-[24px] p-4 sm:p-5 border border-blue-100 dark:border-slate-800 bg-gradient-to-b from-blue-50/50 to-white dark:from-blue-950/20 dark:to-slate-900 flex flex-col gap-2 shadow-2xs"
              >
                <span className="w-9 h-9 rounded-xl bg-blue-100/90 dark:bg-blue-950/70 text-blue-600 dark:text-sky-400 flex items-center justify-center">
                  <TIcon className="w-4 h-4" />
                </span>
                <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  {trust.title}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {trust.desc}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Split: Recent Ledger + Announcements & Tutorials */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Recent Account Ledger
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-slate-500">Loading ledger...</div>
          ) : !data || data.recentTransactions.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No transactions yet. Fund your wallet using your personal Payrep MFB account or bank transfer to begin.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('wallet')}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                <span>Fund Wallet Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.recentTransactions.slice(0, 6).map((tx) => {
                const isCredit =
                  tx.type === 'deposit' ||
                  tx.type === 'refund' ||
                  tx.type === 'admin_credit' ||
                  tx.type === 'referral_bonus' ||
                  tx.type === 'welcome_bonus';
                return (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {tx.description}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {new Date(tx.createdAt).toLocaleString()} · {tx.status}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                        isCredit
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

        <div className="lg:col-span-5 space-y-6">
          {/* Broadcasts */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Platform Notices
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                All Alerts
              </button>
            </div>
            <div className="mt-3 space-y-3">
              {(data?.notifications || []).slice(0, 3).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    setSelectedNotice(n);
                    void apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(
                      () => {},
                    );
                  }}
                  className="w-full text-left p-3 rounded-lg bg-slate-50 hover:bg-slate-100/80 dark:bg-slate-950 dark:hover:bg-slate-800/60 border border-slate-100 dark:border-slate-800 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed line-clamp-2">
                    {n.message}
                  </p>
                  <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 mt-1.5">
                    Tap to read in full →
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Quick Guides */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Quick Tutorials
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tutorials')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                View Guides
              </button>
            </div>
            <div className="mt-3 space-y-2.5">
              {(data?.tutorials || []).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onNavigate('tutorials')}
                  className="w-full text-left p-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{t.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t.category} · {t.duration}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Live Recent Activity Feed */}
      <RecentActivityFeed />

      {selectedNotice && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedNotice(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-bold uppercase tracking-wider">
                      {selectedNotice.type || 'notice'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(selectedNotice.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1 break-words">
                    {selectedNotice.title}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                aria-label="Close notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line break-words">
                {selectedNotice.message}
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/50">
              <button
                type="button"
                onClick={() => {
                  setSelectedNotice(null);
                  onNavigate('notifications');
                }}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Open All Notifications
              </button>
              <button
                type="button"
                onClick={() => setSelectedNotice(null)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
