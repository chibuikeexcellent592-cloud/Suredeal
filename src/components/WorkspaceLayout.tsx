import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  ChevronDown,
  CreditCard,
  Gift,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  PackageCheck,
  Phone,
  Plus,
  Receipt,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  TrendingUp,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, formatNaira, resolveApiUrl } from '../lib/api';
import { getSectionIconComponent } from '../lib/sectionIcons';
import { BrandLogo } from './BrandLogo';
import { BrandNameText } from './BrandNameText';
import { CompactFooter } from './CompactFooter';
import { PinnedMarquee } from './PinnedMarquee';
import { SeasonalRibbon } from './SeasonalEffects';
import { SectionExtraTexts } from './SectionExtraTexts';
import { SectionPinnedBanner } from './SectionPinnedBanner';
import { SectionPopupModal } from './SectionPopupModal';
import { SiteFooter } from './SiteFooter';
import { UserAvatar } from './UserAvatar';
import { WelcomeAnnouncementModal } from './WelcomeAnnouncementModal';
import { BoostingPanel } from './workspace/BoostingPanel';
import {
  CustomSectionPanel,
  MarketplacePanel,
  writeMarketplaceCache,
} from './workspace/MarketplacePanel';
import { OrdersPanel } from './workspace/OrdersPanel';
import { OverviewPanel } from './workspace/OverviewPanel';
import { ReferralPanel } from './workspace/ReferralPanel';
import { SmsPanel } from './workspace/SmsPanel';
import {
  NotificationsPanel,
  SettingsPanel,
  SupportPanel,
  TutorialsPanel,
} from './workspace/SupportAndMorePanels';
import { TransactionsPanel } from './workspace/TransactionsPanel';
import { WalletPanel, writeWalletCache } from './workspace/WalletPanel';
import type { MarketplaceCategory, MarketplaceListing } from '../types';

interface WorkspaceLayoutProps {
  onBackHome: () => void;
  onOpenAdmin?: () => void;
}

const LAST_ACTIVE_STORAGE_KEY = 'suredeal_last_active_at';
const IDLE_HOME_TIMEOUT_MS = 15 * 60 * 1000;

function isReturnedAfterLongAbsence(): boolean {
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVE_STORAGE_KEY);
    if (!raw) return false;
    const lastActive = Number(raw);
    if (!Number.isFinite(lastActive) || lastActive <= 0) return false;
    return Date.now() - lastActive >= IDLE_HOME_TIMEOUT_MS;
  } catch {
    return false;
  }
}

export function WorkspaceLayout({ onBackHome, onOpenAdmin }: WorkspaceLayoutProps) {
  const { user, catalog, theme, toggleTheme, logout, impersonatingFromAdmin } = useApp();
  const [activeTab, setActiveTab] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      // Always keep Paymonetra redirect returns on wallet
      if (params.get('paymonetra_ref')) return 'wallet';
      // If user was away too long (15+ min), redirect straight back to Home (overview)
      if (isReturnedAfterLongAbsence()) {
        window.localStorage.setItem('suredeal_workspace_tab', 'overview');
        return 'overview';
      }
      const urlTab = (params.get('tab') || '').trim();
      if (urlTab) return urlTab;
      const saved = window.localStorage.getItem('suredeal_workspace_tab');
      if (saved) return saved;
    } catch {
      // ignore URL/storage parsing errors
    }
    return 'overview';
  });
  const lastCountsFetchRef = useRef(0);
  const walletPrefetchedForRef = useRef<string | null>(null);
  const mpPrefetchedForRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem('suredeal_workspace_tab', activeTab);
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'workspace');
      url.searchParams.set('tab', activeTab);
      url.searchParams.delete('adminTab');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore history/storage errors
    }
  }, [activeTab]);

  // Track user leave / idle timestamp and return to Home (overview) if away >= 15 min
  useEffect(() => {
    let lastTouch = 0;
    const recordActivity = (force = false) => {
      const now = Date.now();
      if (!force && now - lastTouch < 15000) return;
      lastTouch = now;
      try {
        window.localStorage.setItem(LAST_ACTIVE_STORAGE_KEY, String(now));
      } catch {
        // ignore storage errors
      }
    };

    recordActivity(true);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        recordActivity(true);
      } else if (document.visibilityState === 'visible') {
        if (isReturnedAfterLongAbsence()) {
          setActiveTab('overview');
        }
        recordActivity(true);
      }
    };
    const handleLeave = () => recordActivity(true);
    const handleInteraction = () => recordActivity(false);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handleLeave);
    window.addEventListener('beforeunload', handleLeave);
    window.addEventListener('pointerdown', handleInteraction, { passive: true });
    window.addEventListener('keydown', handleInteraction, { passive: true });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handleLeave);
      window.removeEventListener('beforeunload', handleLeave);
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
    };
  }, []);

  // Quietly prefetch wallet payload once per user so the Payrep MFB funding card loads instantaneously
  useEffect(() => {
    const uid = user?.id;
    if (!uid || walletPrefetchedForRef.current === uid) return;
    walletPrefetchedForRef.current = uid;
    const timer = window.setTimeout(() => {
      apiFetch<Parameters<typeof writeWalletCache>[1]>('/api/wallet')
        .then((res) => {
          writeWalletCache(uid, res);
        })
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [user?.id]);

  // Quietly prefetch marketplace catalog & warm ALL cover/logo image caches for instant opening
  useEffect(() => {
    const uid = user?.id;
    if (!uid || mpPrefetchedForRef.current === uid) return;
    mpPrefetchedForRef.current = uid;
    const timer = window.setTimeout(() => {
      apiFetch<{
        categories: MarketplaceCategory[];
        listings: MarketplaceListing[];
      }>('/api/marketplace/listings')
        .then((res) => {
          writeMarketplaceCache(res.categories, res.listings);
          const preloadUrls = new Set<string>();
          for (const item of res.listings) {
            if (item.imageUrl) {
              preloadUrls.add(item.imageUrl.startsWith('data:') ? item.imageUrl : resolveApiUrl(item.imageUrl));
            }
            if (item.logoUrl) {
              preloadUrls.add(item.logoUrl.startsWith('data:') ? item.logoUrl : resolveApiUrl(item.logoUrl));
            }
          }
          preloadUrls.forEach((url) => {
            if (!url) return;
            const img = new Image();
            img.decoding = 'async';
            img.src = url;
          });
        })
        .catch(() => {});
    }, 50);
    return () => window.clearTimeout(timer);
  }, [user?.id]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<'profile' | 'password' | undefined>(
    undefined,
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [ordersCount, setOrdersCount] = useState(0);

  const settings = catalog?.settings;
  const versionLabel = settings?.versionLabel?.trim() || 'v2.0';
  const siteName = settings?.siteName || 'SureDeal Store';
  const siteTagline = settings?.siteTagline || 'Digital solutions for every market';
  const symbol = settings?.currencySymbol || '₦';
  const currencyCode = settings?.currencyCode || 'NGN';
  const customSections = catalog?.customSections || [];

  const whatsappDisplay =
    settings?.supportWhatsapp || settings?.adminNotifyPhone || '+2347031537390';
  const whatsappDigits = whatsappDisplay.replace(/[^\d]/g, '') || '2347031537390';
  const fallbackWhatsappUrl = `https://wa.me/${whatsappDigits}`;

  const communityEnabled = settings?.communityChannelEnabled !== false;
  const communityPlatform = settings?.communityChannelPlatform || 'whatsapp';
  const communityTitle =
    settings?.communityChannelTitle ||
    (communityPlatform === 'telegram' ? `${siteName} Telegram` : `${siteName} News`);
  const communitySubtitle =
    settings?.communityChannelSubtitle || 'Get exclusive updates & drops';
  const communityCta =
    settings?.communityChannelCta ||
    (communityPlatform === 'telegram' ? 'Open Channel' : 'Join WhatsApp');
  const communityUrl = settings?.communityChannelUrl?.trim() || fallbackWhatsappUrl;

  const refreshCounts = (force = false) => {
    const now = Date.now();
    if (!force && now - lastCountsFetchRef.current < 5000) return;
    lastCountsFetchRef.current = now;
    apiFetch<{
      stats: {
        unreadNotifications: number;
        totalSmsCount?: number;
        activeBoostingCount?: number;
        vaultCount?: number;
      };
    }>('/api/dashboard/overview')
      .then((res) => {
        setUnreadCount(res.stats.unreadNotifications || 0);
        const totalOrd =
          (res.stats.vaultCount || 0) +
          (res.stats.totalSmsCount || 0) +
          (res.stats.activeBoostingCount || 0);
        setOrdersCount(totalOrd);
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshCounts(false);
  }, [activeTab]);

  useEffect(() => {
    if (!profileDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profileDrawerOpen]);

  const buyerTier =
    ordersCount >= 50
      ? {
          name: 'VIP Member',
          next: null as number | null,
          progress: 100,
          badge: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
        }
      : ordersCount >= 20
        ? {
            name: 'Gold Buyer',
            next: 50,
            progress: Math.round((ordersCount / 50) * 100),
            badge: 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300',
          }
        : ordersCount >= 5
          ? {
              name: 'Silver Buyer',
              next: 20,
              progress: Math.round((ordersCount / 20) * 100),
              badge: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
            }
          : {
              name: 'Starter Member',
              next: 5,
              progress: Math.min(100, Math.round((ordersCount / 5) * 100)),
              badge: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
            };

  const sectionLabels = settings?.sectionLabels || {};

  const marketplaceNav = [
    {
      id: 'overview',
      label: 'Dashboard',
      icon: LayoutDashboard,
      paused: false,
      badgeTag: sectionLabels.overview || '',
    },
    {
      id: 'marketplace',
      label: 'Marketplace',
      icon: ShoppingBag,
      paused: settings?.enableMarketplace === false,
      badgeTag: sectionLabels.marketplace || '',
    },
    {
      id: 'sms',
      label: 'Buy Number',
      icon: Phone,
      paused: settings?.enableSmsService === false,
      badgeTag: sectionLabels.sms || '',
    },
    {
      id: 'boosting',
      label: 'Social Boosting',
      icon: TrendingUp,
      paused: settings?.enableBoostingService === false,
      badgeTag: sectionLabels.boosting || '',
    },
    ...customSections.map((sec) => ({
      id: `section:${sec.id}`,
      label: sec.name,
      icon: getSectionIconComponent(sec.icon),
      paused: settings?.enableMarketplace === false,
      badgeTag:
        sectionLabels[`section:${sec.id}`] !== undefined
          ? sectionLabels[`section:${sec.id}`]
          : sec.badgeTag || '',
    })),
  ];

  const historyNav = [
    { id: 'orders', label: 'Orders', icon: PackageCheck, badge: ordersCount, badgeTag: sectionLabels.orders || '' },
    { id: 'transactions', label: 'Transaction History', icon: Receipt, badge: 0, badgeTag: sectionLabels.transactions || '' },
    { id: 'wallet', label: 'Wallet & Fund', icon: Wallet, badge: 0, badgeTag: sectionLabels.wallet || '' },
    { id: 'referral', label: 'Refer & Earn', icon: Gift, badge: 0, badgeTag: sectionLabels.referral || '' },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount, badgeTag: sectionLabels.notifications || '' },
    { id: 'tutorials', label: 'Tutorials', icon: BookOpen, badge: 0, badgeTag: sectionLabels.tutorials || '' },
    { id: 'support', label: 'Support Desk', icon: LifeBuoy, badge: 0, badgeTag: sectionLabels.support || '' },
    { id: 'settings', label: 'Settings', icon: Settings, badge: 0, badgeTag: sectionLabels.settings || '' },
  ];

  const customSectionId = activeTab.startsWith('section:') ? activeTab.slice(8) : null;

  const selectTab = (id: string, nextFocus?: 'profile' | 'password') => {
    if (id === 'admin' && onOpenAdmin) {
      setMobileOpen(false);
      setProfileDrawerOpen(false);
      onOpenAdmin();
      return;
    }
    setSettingsFocus(id === 'settings' ? nextFocus : undefined);
    setActiveTab(id);
    setMobileOpen(false);
    setProfileDrawerOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between bg-white dark:bg-slate-900 overflow-y-auto">
      <div>
        {/* Brand Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
          >
            <BrandLogo
              logoUrl={settings?.siteLogoUrl}
              siteName={siteName}
              size="md"
              shape="rounded"
            />
            <div className="min-w-0">
              <p className="font-display text-base font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                <BrandNameText settings={settings} />
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {siteTagline}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Profile Row with Purple Ring, 3D Avatar & Cream Order Count Badge */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3.5">
          <UserAvatar
            name={user?.name}
            avatarUrl={user?.avatarUrl}
            size="lg"
            showOrdersBadge
            ordersCount={ordersCount}
          />
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              {user?.name}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user?.email}</p>
          </div>
        </div>

        {/* Currency Row */}
        <div className="px-5 pt-4 pb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider text-slate-500 dark:text-slate-400 uppercase">
          <span>Currency</span>
          <span className="font-mono text-blue-700 dark:text-blue-300">
            {currencyCode} ({symbol})
          </span>
        </div>

        {/* Signature Balance Card */}
        <div className="px-4 py-2">
          <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-blue-600 to-sky-500 p-5 text-white shadow-md shadow-blue-500/20">
            <p className="text-[11px] font-semibold tracking-wider uppercase text-blue-100">
              {settings?.dashboardBalanceLabel?.trim() || 'Account Balance'}
            </p>
            <p className="font-display text-2xl sm:text-3xl font-bold mt-1 tabular-nums">
              {formatNaira(user?.balance || 0, symbol)}
            </p>
            <button
              type="button"
              onClick={() => selectTab('wallet')}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white text-blue-700 hover:bg-blue-50 text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Fund
            </button>
          </div>
        </div>

        {/* Overwatch -> Opens creator management console or exits impersonation */}
        {(user?.role === 'admin' || Boolean(impersonatingFromAdmin)) && onOpenAdmin && (
          <div className="px-4 pt-4">
            <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider uppercase text-slate-400">
              {impersonatingFromAdmin ? 'Overwatch Session' : 'Creator Console'}
            </p>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenAdmin();
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-5 h-5 rounded-md bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shrink-0">
                  <svg
                    viewBox="0 0 24 24"
                    className="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3l7 4v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V7l7-4z" />
                    <path d="M9.5 12.2l1.8 1.8 3.4-3.6" />
                  </svg>
                </span>
                <span className="truncate">
                  {impersonatingFromAdmin ? 'Exit to Overwatch' : 'Overwatch'}
                </span>
              </span>
            </button>
          </div>
        )}

        {/* MARKETPLACE Group */}
        <div className="px-4 pt-4">
          <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider uppercase text-slate-400">
            Marketplace
          </p>
          <nav className="space-y-1">
            {marketplaceNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    {item.badgeTag && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-extrabold uppercase">
                        {item.badgeTag}
                      </span>
                    )}
                    {item.paused && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 text-[10px] font-bold uppercase">
                        Paused
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* HISTORY & ACCOUNT Group */}
        <div className="px-4 pt-5 pb-4">
          <p className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider uppercase text-slate-400">
            History
          </p>
          <nav className="space-y-1">
            {historyNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    {item.badgeTag && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-extrabold uppercase">
                        {item.badgeTag}
                      </span>
                    )}
                    {item.badge > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white">
                        {item.badge}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Bottom Community Channel Card + Public/Sign Out */}
      <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
        {communityEnabled && (
          <a
            href={communityUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`relative block overflow-hidden rounded-2xl p-4 text-center border transition-transform hover:-translate-y-0.5 ${
              communityPlatform === 'telegram'
                ? 'bg-sky-50/90 dark:bg-sky-950/35 border-sky-200 dark:border-sky-800/60 text-sky-950 dark:text-sky-100'
                : 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60 text-emerald-950 dark:text-emerald-100'
            }`}
          >
            <div
              className={`w-11 h-11 rounded-full mx-auto mb-2.5 flex items-center justify-center text-white shadow-sm ${
                communityPlatform === 'telegram' ? 'bg-sky-500' : 'bg-[#22C55E]'
              }`}
            >
              {communityPlatform === 'telegram' ? (
                <Send className="w-5 h-5" />
              ) : (
                <MessageCircle className="w-5 h-5" />
              )}
            </div>
            <p className="font-display text-sm font-extrabold leading-tight truncate">
              {communityTitle}
            </p>
            <p
              className={`text-xs mt-1 line-clamp-2 ${
                communityPlatform === 'telegram'
                  ? 'text-sky-700 dark:text-sky-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {communitySubtitle}
            </p>
            <span
              className={`mt-3 w-full inline-flex items-center justify-center px-4 py-2 rounded-full text-xs font-bold text-white shadow-xs ${
                communityPlatform === 'telegram'
                  ? 'bg-sky-600 hover:bg-sky-700'
                  : 'bg-[#22C55E] hover:bg-emerald-600'
              }`}
            >
              {communityCta}
            </span>
          </a>
        )}

        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackHome}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Public Storefront</span>
          </button>
          <button
            type="button"
            onClick={() => {
              logout();
              onBackHome();
            }}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[var(--site-bg)] text-slate-900 dark:text-slate-100">
      <SeasonalRibbon compact />
      <div className="flex-1 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-72 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
            <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full z-10 border-r border-slate-200 dark:border-slate-800 shadow-2xl">
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Main Content Viewport */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Header matching attached brand/profile screenshot */}
          <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-100 dark:border-blue-900/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => selectTab('overview')}
                className="flex items-center gap-2 sm:gap-2.5 min-w-0 text-left cursor-pointer"
              >
                <BrandLogo
                  logoUrl={settings?.siteLogoUrl}
                  siteName={siteName}
                  size="sm"
                  shape="rounded"
                  className="lg:hidden shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="font-display text-[15px] sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                      <BrandNameText settings={settings} />
                    </p>
                    <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/70 border border-blue-200/70 dark:border-blue-800/60 text-blue-600 dark:text-sky-400 text-[9px] font-extrabold tracking-wide shrink-0">
                      {versionLabel}
                    </span>
                  </div>
                  <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 leading-tight truncate">
                    {siteTagline}
                  </p>
                </div>
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Notification Bell with red dot */}
              <button
                type="button"
                onClick={() => selectTab('notifications')}
                className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {/* Avatar Pill -> Opens Right-Side My Profile Drawer (IMG_6080) */}
              <button
                type="button"
                onClick={() => setProfileDrawerOpen(true)}
                className="inline-flex items-center gap-1 sm:gap-1.5 pl-1 pr-2 sm:pr-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Open My Profile drawer"
              >
                <UserAvatar
                  name={user?.name}
                  avatarUrl={user?.avatarUrl}
                  size="sm"
                />
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>
            </div>
          </header>

          <main
            key={activeTab}
            className="animate-view-enter flex-1 p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto space-y-5"
          >
            <SectionPinnedBanner sectionKey={activeTab} onNavigate={selectTab} />
            <SectionExtraTexts sectionKey={activeTab} placement="top" onNavigate={selectTab} />
            {activeTab === 'overview' && <PinnedMarquee />}
            {activeTab === 'overview' && <OverviewPanel onNavigate={selectTab} />}
            {activeTab === 'orders' && <OrdersPanel onNavigate={selectTab} />}
            {activeTab === 'transactions' && (
              <TransactionsPanel onFundWallet={() => selectTab('wallet')} />
            )}
            {activeTab === 'referral' && <ReferralPanel />}
            {activeTab === 'sms' && <SmsPanel onFundWallet={() => selectTab('wallet')} />}
            {activeTab === 'boosting' && <BoostingPanel onNavigate={selectTab} />}
            {activeTab === 'marketplace' && (
              <MarketplacePanel onOpenOrders={() => selectTab('orders')} />
            )}
            {customSectionId && <CustomSectionPanel sectionId={customSectionId} />}
            {activeTab === 'wallet' && (
              <WalletPanel onViewHistory={() => selectTab('transactions')} />
            )}
            {activeTab === 'notifications' && <NotificationsPanel onRead={refreshCounts} />}
            {activeTab === 'tutorials' && <TutorialsPanel />}
            {activeTab === 'support' && <SupportPanel />}
            {activeTab === 'settings' && (
              <SettingsPanel
                focusSection={settingsFocus}
                onOpenReferral={() => selectTab('referral')}
              />
            )}
            <SectionExtraTexts sectionKey={activeTab} placement="bottom" onNavigate={selectTab} />
          </main>
          <SectionExtraTexts sectionKey={activeTab} placement="footer" onNavigate={selectTab} />
          {activeTab === 'marketplace' || activeTab === 'sms' ? (
            <SiteFooter
              className="pb-28 lg:pb-0"
              onNavigate={selectTab}
              onBackHome={onBackHome}
            />
          ) : (
            <CompactFooter className="pb-28 lg:pb-0" />
          )}
        </div>
      </div>

      {/* Floating Pill Mobile Bottom Navigation (SureDeal Blue Palette) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-3 left-3 right-3 z-30 flex justify-center pointer-events-none"
      >
        <div className="pointer-events-auto w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 rounded-[26px] shadow-[0_10px_30px_rgba(15,23,42,0.12)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.45)] px-2 py-2 grid grid-cols-5 items-end">
          {(
            [
              { id: 'overview', label: 'Home', icon: Home },
              { id: 'sms', label: 'Number', icon: Phone },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className="flex flex-col items-center justify-center gap-1 py-0.5 cursor-pointer"
              >
                <span
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                    active
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-400'
                  }`}
                >
                  <Icon className="w-[19px] h-[19px]" />
                </span>
                <span
                  className={`text-[10px] leading-none font-bold ${
                    active
                      ? 'text-blue-600 dark:text-sky-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center justify-center gap-1 py-0.5 cursor-pointer"
            aria-label="Open full menu"
          >
            <span className="-mt-7 w-13 h-13 rounded-full bg-blue-600 hover:bg-blue-700 active:scale-95 text-white shadow-lg shadow-blue-600/35 ring-4 ring-white dark:ring-slate-950 flex items-center justify-center transition-all">
              <LayoutGrid className="w-6 h-6" />
            </span>
            <span className="text-[10px] leading-none font-bold text-blue-600 dark:text-sky-400">
              Menu
            </span>
          </button>

          {(
            [
              { id: 'settings', label: 'Settings', icon: Settings },
              { id: 'wallet', label: 'Wallet', icon: Wallet },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className="flex flex-col items-center justify-center gap-1 py-0.5 cursor-pointer"
              >
                <span
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                    active
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-400'
                  }`}
                >
                  <Icon className="w-[19px] h-[19px]" />
                </span>
                <span
                  className={`text-[10px] leading-none font-bold ${
                    active
                      ? 'text-blue-600 dark:text-sky-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Right-Side My Profile Slide-Over Drawer (IMG_6080) */}
      {profileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={() => setProfileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-full max-w-[360px] bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col justify-between overflow-y-auto px-6 py-6">
            <div className="space-y-6">
              {/* Top Row */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
                <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  My Profile
                </h2>
                <button
                  type="button"
                  onClick={() => setProfileDrawerOpen(false)}
                  className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
                  aria-label="Close profile drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Centered Profile Avatar + Name + Email */}
              <div className="flex flex-col items-center text-center pt-1">
                <UserAvatar
                  name={user?.name}
                  avatarUrl={user?.avatarUrl}
                  size="2xl"
                />
                <p className="font-display text-lg font-extrabold text-slate-900 dark:text-white mt-4 truncate max-w-full">
                  {user?.name}
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-full">
                  {user?.email}
                </p>
              </div>

              {/* Buyer Tier Card (moved from Dashboard) */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Buyer Tier
                      </p>
                      <p className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                        {buyerTier.name}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold shrink-0 ${buyerTier.badge}`}
                  >
                    {ordersCount} Order{ordersCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all duration-500"
                      style={{ width: `${Math.max(4, buyerTier.progress)}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {buyerTier.next
                      ? `${Math.max(0, buyerTier.next - ordersCount)} more order${buyerTier.next - ordersCount === 1 ? '' : 's'} to unlock your next buyer tier`
                      : 'Top tier unlocked — thank you for choosing us!'}
                  </p>
                </div>
              </div>

              {/* Action Rows matching IMG_6080 */}
              <nav className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => selectTab('settings', 'profile')}
                  className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                >
                  <UserCog className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Profile Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('settings', 'password')}
                  className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                >
                  <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Change Password</span>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('wallet')}
                  className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                >
                  <CreditCard className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Payment Methods</span>
                </button>

                {(user?.role === 'admin' || Boolean(impersonatingFromAdmin)) && onOpenAdmin && (
                  <button
                    type="button"
                    onClick={() => selectTab('admin')}
                    className="w-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-950/60 text-sm font-bold text-blue-700 dark:text-blue-300 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>{impersonatingFromAdmin ? 'Exit to Overwatch' : 'Overwatch Console'}</span>
                  </button>
                )}
              </nav>
            </div>

            <div className="pt-6 border-t border-slate-100 dark:border-slate-800 mt-6 space-y-2.5">
              <div className="flex items-center justify-between px-1 text-xs text-slate-500 dark:text-slate-400">
                <span>Wallet Balance</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {formatNaira(user?.balance || 0, symbol)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileDrawerOpen(false);
                  logout();
                  onBackHome();
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/60 text-sm font-bold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      <WelcomeAnnouncementModal />
      <SectionPopupModal sectionKey={activeTab} onNavigate={selectTab} />
    </div>
  );
}
