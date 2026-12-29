import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Wallet,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, formatCountdown, formatNaira } from '../../lib/api';
import { getSectionCopy } from '../../lib/sectionCopy';
import { applyFlashSaleDiscount, isFlashSaleActive } from '../../../shared/pricing';
import type {
  ManesmsCountry,
  ManesmsPriceTier,
  ManesmsService,
} from '../../../shared/manesms';
import type { SmsCountry, SmsOrder, SmsService } from '../../types';
import { RecentActivityFeed } from '../RecentActivityFeed';

// v2 cache key forces refresh with exact official ManeSMS order & case-sensitive service codes
const PROVIDER_CACHE_KEY = 'suredeal_sms_provider_catalog_v2';
const PROVIDER_CACHE_TTL_MS = 10 * 60 * 1000;
const SERVICES_PAGE_STEP = 120;

interface CachedProviderCatalog {
  at: number;
  countries: ManesmsCountry[];
  services: ManesmsService[];
}

function readProviderCache(): CachedProviderCatalog | null {
  try {
    const raw = localStorage.getItem(PROVIDER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedProviderCatalog;
    if (
      !parsed ||
      !Array.isArray(parsed.countries) ||
      !Array.isArray(parsed.services) ||
      parsed.countries.length === 0 ||
      parsed.services.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeProviderCache(countries: ManesmsCountry[], services: ManesmsService[]) {
  try {
    const payload: CachedProviderCatalog = { at: Date.now(), countries, services };
    localStorage.setItem(PROVIDER_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function countryCodeToFlag(code?: string): string {
  const cc = (code || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return '🌍';
  return String.fromCodePoint(
    0x1f1e6 + cc.charCodeAt(0) - 65,
    0x1f1e6 + cc.charCodeAt(1) - 65,
  );
}

interface SmsPanelProps {
  onFundWallet?: () => void;
}

export function SmsPanel({ onFundWallet }: SmsPanelProps) {
  const { user, catalog, updateLocalBalance, notify } = useApp();
  const settings = catalog?.settings;
  const symbol = settings?.currencySymbol || '₦';
  const currencyCode = settings?.currencyCode || 'NGN';
  const walletBalance = user?.balance || 0;

  const smsPaused = settings?.enableSmsService === false;
  const smsFlashActive = isFlashSaleActive(settings, 'sms');

  // Navigation
  const [activeTab, setActiveTab] = useState<'buy' | 'orders'>('buy');

  // Live ManeSMS unified catalog (single official endpoint: all 197+ countries, 989+ services)
  const cachedInit = useMemo(() => readProviderCache(), []);
  const [providerConfigured, setProviderConfigured] = useState<boolean>(true);
  const [providerCountries, setProviderCountries] = useState<ManesmsCountry[]>(
    () => cachedInit?.countries || [],
  );
  const [providerServices, setProviderServices] = useState<ManesmsService[]>(
    () => cachedInit?.services || [],
  );
  const [providerCatalogLoading, setProviderCatalogLoading] = useState<boolean>(
    () => !cachedInit,
  );

  // Silent local fallback catalog (only used when provider key is not configured)
  const [localCountries, setLocalCountries] = useState<SmsCountry[]>([]);
  const [localServices, setLocalServices] = useState<SmsService[]>([]);

  // Orders inbox
  const [orders, setOrders] = useState<SmsOrder[]>([]);

  // Step 1 & Step 2 selections (live provider)
  const [countrySearch, setCountrySearch] = useState('');
  const [selectedCountry, setSelectedCountry] = useState<ManesmsCountry | null>(null);
  const [serviceSearch, setServiceSearch] = useState('');
  const [selectedService, setSelectedService] = useState<ManesmsService | null>(null);
  const [serviceVisibleLimit, setServiceVisibleLimit] = useState(SERVICES_PAGE_STEP);

  // Fallback local selections
  const [selectedLocalCountry, setSelectedLocalCountry] = useState<SmsCountry | null>(null);
  const [selectedLocalService, setSelectedLocalService] = useState<SmsService | null>(null);

  // Live price tiers (strictly low -> highest per official ManeSMS getPricesV2 docs)
  const [priceTiers, setPriceTiers] = useState<ManesmsPriceTier[]>([]);
  const [saleAvgUsd, setSaleAvgUsd] = useState<number | null>(null);
  const [tiersLoading, setTiersLoading] = useState(false);
  const [tiersError, setTiersError] = useState('');
  const [multiOnlyFilter, setMultiOnlyFilter] = useState(false);

  // Action states
  const [rentingKey, setRentingKey] = useState<string | null>(null);
  const [checkingOrderId, setCheckingOrderId] = useState<string | null>(null);
  const [requestingAnotherId, setRequestingAnotherId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastExpirySyncRef = useRef(0);
  const priceFetchSeqRef = useRef(0);
  const serviceSearchRef = useRef<HTMLInputElement>(null);

  const loadOrders = useCallback(async () => {
    try {
      const ordRes = await apiFetch<{ orders: SmsOrder[]; balance?: number }>('/api/sms/orders');
      setOrders(ordRes.orders);
      if (typeof ordRes.balance === 'number') {
        updateLocalBalance(ordRes.balance);
      }
    } catch {
      // Keep silent on background poll
    }
  }, [updateLocalBalance]);

  const loadAll = useCallback(
    async (forceCatalog = false) => {
      try {
        const [catRes, ordRes] = await Promise.all([
          apiFetch<{
            countries: SmsCountry[];
            services: SmsService[];
            providerConfigured?: boolean;
          }>('/api/sms/catalog'),
          apiFetch<{ orders: SmsOrder[]; balance?: number }>('/api/sms/orders'),
        ]);
        setLocalCountries(catRes.countries);
        setLocalServices(catRes.services);
        setOrders(ordRes.orders);
        if (typeof ordRes.balance === 'number') {
          updateLocalBalance(ordRes.balance);
        }
        const configured = catRes.providerConfigured !== false;
        setProviderConfigured(configured);
        if (!configured) {
          setProviderCatalogLoading(false);
          return;
        }

        const cached = readProviderCache();
        const cacheFresh =
          !forceCatalog && cached && Date.now() - cached.at < PROVIDER_CACHE_TTL_MS;
        if (cacheFresh) {
          setProviderCountries(cached.countries);
          setProviderServices(cached.services);
          setProviderCatalogLoading(false);
          return;
        }

        if (!cached) {
          setProviderCatalogLoading(true);
        }
        try {
          const provRes = await apiFetch<{
            configured: boolean;
            countries: ManesmsCountry[];
            services: ManesmsService[];
          }>('/api/sms/provider/catalog');
          if (!provRes.configured) {
            setProviderConfigured(false);
          } else if (provRes.countries.length > 0 && provRes.services.length > 0) {
            setProviderCountries(provRes.countries);
            setProviderServices(provRes.services);
            writeProviderCache(provRes.countries, provRes.services);
          }
        } catch (err) {
          if (!cached) {
            notify(
              err instanceof Error ? err.message : 'Unable to load live SMS catalog',
              'error',
            );
          }
        } finally {
          setProviderCatalogLoading(false);
        }
      } catch (err) {
        setProviderCatalogLoading(false);
        notify(err instanceof Error ? err.message : 'Failed to load SMS catalog', 'error');
      }
    },
    [notify, updateLocalBalance],
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const waitingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'waiting').length,
    [orders],
  );
  const hasWaitingOrder = waitingOrdersCount > 0;

  useEffect(() => {
    if (!hasWaitingOrder) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    const poll = window.setInterval(() => {
      void loadOrders();
    }, 5000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [hasWaitingOrder, loadOrders]);

  useEffect(() => {
    if (!hasWaitingOrder) return;
    const hasExpiredWaiting = orders.some((o) => {
      if (o.status !== 'waiting') return false;
      const exp = new Date(o.expiresAt).getTime();
      return Number.isFinite(exp) && nowMs >= exp;
    });
    if (hasExpiredWaiting && nowMs - lastExpirySyncRef.current > 2500) {
      lastExpirySyncRef.current = nowMs;
      void loadOrders();
    }
  }, [hasWaitingOrder, nowMs, orders, loadOrders]);

  // Fetch live ManeSMS price tiers (strictly low -> highest)
  const fetchLivePrices = useCallback(
    async (country: ManesmsCountry, service: ManesmsService) => {
      const seq = ++priceFetchSeqRef.current;
      setTiersLoading(true);
      setTiersError('');
      setPriceTiers([]);
      setSaleAvgUsd(null);
      setMultiOnlyFilter(false);
      try {
        const q = new URLSearchParams({
          country: String(country.numericId || country.id),
          service: service.code,
        });
        const res = await apiFetch<{
          tiers: ManesmsPriceTier[];
          saleAveragePriceUsd: number | null;
        }>(`/api/sms/provider/prices?${q.toString()}`);
        if (seq !== priceFetchSeqRef.current) return;
        const sorted = [...(res.tiers || [])].sort(
          (a, b) => a.usdPrice - b.usdPrice || a.ngnPrice - b.ngnPrice || a.stock - b.stock,
        );
        setPriceTiers(sorted);
        setSaleAvgUsd(
          typeof res.saleAveragePriceUsd === 'number' ? res.saleAveragePriceUsd : null,
        );
        if (sorted.length === 0) {
          setTiersError('No live stock for this country and service right now. Try another country or service.');
        }
      } catch (err) {
        if (seq !== priceFetchSeqRef.current) return;
        setTiersError(err instanceof Error ? err.message : 'Unable to fetch live prices.');
      } finally {
        if (seq === priceFetchSeqRef.current) {
          setTiersLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!providerConfigured || !selectedCountry || !selectedService) {
      setPriceTiers([]);
      setTiersError('');
      setTiersLoading(false);
      return;
    }
    void fetchLivePrices(selectedCountry, selectedService);
  }, [providerConfigured, selectedCountry, selectedService, fetchLivePrices]);

  // Reset progressive service list window whenever search changes
  useEffect(() => {
    setServiceVisibleLimit(SERVICES_PAGE_STEP);
  }, [serviceSearch]);

  // Quick-pick top items directly from official API order (no hardcoding!)
  const popularCountries = useMemo(
    () => providerCountries.slice(0, 8),
    [providerCountries],
  );
  const popularServices = useMemo(
    () => providerServices.slice(0, 8),
    [providerServices],
  );

  // Instant, sensitive search (exact API order preserved)
  const filteredProviderCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return providerCountries;
    return providerCountries.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        String(c.numericId) === q,
    );
  }, [providerCountries, countrySearch]);

  const filteredLocalCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return localCountries;
    return localCountries.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.dialCode.includes(q),
    );
  }, [localCountries, countrySearch]);

  const filteredProviderServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return providerServices;
    return providerServices.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q),
    );
  }, [providerServices, serviceSearch]);

  const filteredLocalServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return localServices;
    return localServices.filter(
      (s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q),
    );
  }, [localServices, serviceSearch]);

  const hasAnyMultiTier = useMemo(
    () => priceTiers.some((t) => t.hasMulti),
    [priceTiers],
  );

  // Always strictly LOW -> HIGHEST price per official ManeSMS docs
  const displayedTiers = useMemo(() => {
    const base = multiOnlyFilter ? priceTiers.filter((t) => t.hasMulti) : priceTiers;
    return [...base].sort(
      (a, b) => a.usdPrice - b.usdPrice || a.ngnPrice - b.ngnPrice || a.stock - b.stock,
    );
  }, [priceTiers, multiOnlyFilter]);

  const localComputedPrice = useMemo(() => {
    if (!selectedLocalCountry || !selectedLocalService) return 0;
    const base = Math.round(selectedLocalService.basePrice * selectedLocalCountry.multiplier);
    return applyFlashSaleDiscount(base, settings, 'sms').finalAmount;
  }, [selectedLocalCountry, selectedLocalService, settings]);

  const localPrimePrice = useMemo(() => {
    if (!selectedLocalCountry || !selectedLocalService) return 0;
    return Math.round(selectedLocalService.basePrice * selectedLocalCountry.multiplier);
  }, [selectedLocalCountry, selectedLocalService]);

  const minDisplayPrice = useMemo(() => {
    if (!providerConfigured) return localComputedPrice;
    if (displayedTiers.length === 0) return 0;
    return applyFlashSaleDiscount(displayedTiers[0].ngnPrice, settings, 'sms').finalAmount;
  }, [providerConfigured, localComputedPrice, displayedTiers, settings]);

  const shortfall = Math.max(0, minDisplayPrice - walletBalance);
  const hasInsufficientForCheapest = minDisplayPrice > 0 && walletBalance < minDisplayPrice;

  const handleSelectCountry = (c: ManesmsCountry) => {
    setSelectedCountry(c);
    setSelectedService(null);
    setServiceSearch('');
    setPriceTiers([]);
    setTiersError('');
    window.setTimeout(() => {
      serviceSearchRef.current?.focus();
    }, 60);
  };

  const handleClearCountry = () => {
    setSelectedCountry(null);
    setSelectedService(null);
    setSelectedLocalCountry(null);
    setSelectedLocalService(null);
    setPriceTiers([]);
    setTiersError('');
    setMultiOnlyFilter(false);
    setCountrySearch('');
    setServiceSearch('');
  };

  const handleClearService = () => {
    setSelectedService(null);
    setSelectedLocalService(null);
    setPriceTiers([]);
    setTiersError('');
    setMultiOnlyFilter(false);
    setServiceSearch('');
    window.setTimeout(() => {
      serviceSearchRef.current?.focus();
    }, 50);
  };

  const handleRentLiveTier = async (tier: ManesmsPriceTier) => {
    if (!selectedCountry || !selectedService || smsPaused) return;
    const flash = applyFlashSaleDiscount(tier.ngnPrice, settings, 'sms');
    const payable = flash.finalAmount;
    if (walletBalance < payable) {
      notify(
        `Insufficient balance. Need ${formatNaira(payable - walletBalance, symbol)} more.`,
        'error',
      );
      return;
    }
    setRentingKey(tier.tierId);
    try {
      const res = await apiFetch<{ order: SmsOrder; balance: number }>('/api/sms/rent', {
        method: 'POST',
        body: JSON.stringify({
          provider: 'manesms',
          countryId: String(selectedCountry.numericId || selectedCountry.id),
          countryName: selectedCountry.name,
          serviceCode: selectedService.code,
          serviceName: selectedService.name,
          tierUsdPrice: tier.usdPrice,
          fixedPrice: true,
        }),
      });
      setOrders((prev) => [res.order, ...prev]);
      updateLocalBalance(res.balance);
      setActiveTab('orders');
      notify(
        `Rented ${res.order.phoneNumber} — waiting for OTP code.`,
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to rent number', 'error');
    } finally {
      setRentingKey(null);
    }
  };

  const handleRentLocal = async () => {
    if (!selectedLocalService || !selectedLocalCountry || smsPaused) return;
    if (walletBalance < localComputedPrice) {
      notify(
        `Insufficient balance. Need ${formatNaira(localComputedPrice - walletBalance, symbol)} more.`,
        'error',
      );
      return;
    }
    setRentingKey('local');
    try {
      const res = await apiFetch<{ order: SmsOrder; balance: number }>('/api/sms/rent', {
        method: 'POST',
        body: JSON.stringify({
          serviceId: selectedLocalService.id,
          countryId: selectedLocalCountry.id,
          tier: 'prime',
        }),
      });
      setOrders((prev) => [res.order, ...prev]);
      updateLocalBalance(res.balance);
      setActiveTab('orders');
      const isAwaitingNumber =
        !res.order.phoneNumber || res.order.phoneNumber === 'Awaiting number';
      notify(
        res.order.status === 'received' && res.order.otpCode
          ? `Rented ${res.order.phoneNumber} — OTP delivered to your inbox!`
          : isAwaitingNumber
            ? 'Order placed — awaiting number & OTP delivery.'
            : `Rented ${res.order.phoneNumber} — waiting for OTP delivery.`,
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to rent number', 'error');
    } finally {
      setRentingKey(null);
    }
  };

  const handleCheckOtp = async (orderId: string) => {
    setCheckingOrderId(orderId);
    try {
      const res = await apiFetch<{ order: SmsOrder; balance?: number }>(
        `/api/sms/orders/${orderId}/check-otp`,
        { method: 'POST' },
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      if (typeof res.balance === 'number') {
        updateLocalBalance(res.balance);
      }
      if (res.order.status === 'received' && res.order.otpCode) {
        notify(`OTP received: ${res.order.otpCode}`, 'success');
      } else if (res.order.status === 'expired') {
        notify('Session timer expired — full amount automatically refunded.', 'info');
      } else {
        notify('Still waiting for OTP code — check again shortly.', 'info');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to check OTP', 'error');
    } finally {
      setCheckingOrderId(null);
    }
  };

  const handleRequestAnotherSms = async (orderId: string) => {
    setRequestingAnotherId(orderId);
    try {
      const res = await apiFetch<{ order: SmsOrder }>(
        `/api/sms/orders/${orderId}/request-another`,
        { method: 'POST' },
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      notify('Requested another SMS code on this number.', 'success');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Unable to request another SMS right now',
        'error',
      );
    } finally {
      setRequestingAnotherId(null);
    }
  };

  const handleCancelRefund = async (orderId: string) => {
    setCancellingOrderId(orderId);
    try {
      const res = await apiFetch<{ order: SmsOrder; balance: number }>(
        `/api/sms/orders/${orderId}/cancel`,
        { method: 'POST' },
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      updateLocalBalance(res.balance);
      notify('Number cancelled and full amount refunded to your wallet.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancel failed', 'error');
    } finally {
      setCancellingOrderId(null);
    }
  };

  const hasSelectedCountry = providerConfigured
    ? Boolean(selectedCountry)
    : Boolean(selectedLocalCountry);
  const hasSelectedService = providerConfigured
    ? Boolean(selectedService)
    : Boolean(selectedLocalService);
  const currentStep = !hasSelectedCountry ? 1 : !hasSelectedService ? 2 : 3;

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-8">
      {/* Crisp Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Virtual Number
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Prices are sorted lowest to highest — higher-priced numbers offer better delivery rates.
          </p>
        </div>

        {/* Clean Wallet Chip (no promo code!) */}
        <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs shrink-0">
          <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
            {formatNaira(walletBalance, symbol)}
          </span>
          {onFundWallet && (
            <button
              type="button"
              onClick={onFundWallet}
              className="ml-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-[11px] font-bold transition-all cursor-pointer"
            >
              Fund
            </button>
          )}
        </div>
      </div>

      {smsFlashActive && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 text-xs font-bold text-blue-700 dark:text-blue-300">
          <Zap className="w-4 h-4 shrink-0" />
          <span>
            {settings?.flashSaleLabel?.trim() || 'Flash Sale'} active —{' '}
            {settings?.flashSalePercent || 0}% off every virtual number tier!
          </span>
        </div>
      )}

      {smsPaused && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300">
          {getSectionCopy(settings, 'smsPausedText', { symbol })}
        </div>
      )}

      {/* Top 2-Tab Pill Switcher: Buy Number | My Orders */}
      <div className="p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('buy')}
          className={`py-2.5 px-4 rounded-xl text-sm font-bold transition-all duration-150 cursor-pointer active:scale-[0.99] ${
            activeTab === 'buy'
              ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Buy Number
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`py-2.5 px-4 rounded-xl text-sm font-bold transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] ${
            activeTab === 'orders'
              ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          {waitingOrdersCount > 0 && (
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
          )}
          <span>My Orders</span>
          {waitingOrdersCount > 0 ? (
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                activeTab === 'orders'
                  ? 'bg-white/25 text-white'
                  : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
              }`}
            >
              {waitingOrdersCount}
            </span>
          ) : orders.length > 0 ? (
            <span
              className={`text-xs font-semibold tabular-nums ${
                activeTab === 'orders' ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              ({orders.length})
            </span>
          ) : null}
        </button>
      </div>

      {activeTab === 'buy' ? (
        <div className="space-y-4">
          {/* Guided 3-step micro-progress bar */}
          <div className="flex items-center gap-2 px-1">
            {[
              { step: 1, label: 'Country' },
              { step: 2, label: 'Service' },
              { step: 3, label: 'Price Tier' },
            ].map((s, idx) => {
              const done = currentStep > s.step;
              const active = currentStep === s.step;
              return (
                <div key={s.step} className="flex items-center gap-2 flex-1 min-w-0">
                  <div
                    className={`flex items-center gap-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                      active
                        ? 'text-blue-600 dark:text-blue-400'
                        : done
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold transition-all ${
                        done
                          ? 'bg-blue-600 text-white'
                          : active
                            ? 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 ring-2 ring-blue-500/40'
                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {done ? <Check className="w-3 h-3 stroke-[3]" /> : s.step}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </div>
                  {idx < 2 && (
                    <div
                      className={`h-0.5 flex-1 rounded-full transition-colors ${
                        done ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* 1. Select Country Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs transition-all">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                1. Select country
              </h2>
              {providerConfigured && providerCountries.length > 0 && !selectedCountry && (
                <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                  {filteredProviderCountries.length} countries
                </span>
              )}
            </div>

            {hasSelectedCountry ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/60 dark:bg-blue-950/30 transition-all">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-lg leading-none shrink-0">
                    {countryCodeToFlag(
                      providerConfigured ? selectedCountry?.iso : selectedLocalCountry?.code,
                    )}
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {providerConfigured ? selectedCountry?.name : selectedLocalCountry?.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClearCountry}
                  aria-label="Clear selected country"
                  className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 active:scale-90 transition-all cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 stroke-[2.75]" />
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600 transition-shadow">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={countrySearch}
                    onChange={(e) => setCountrySearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setCountrySearch('');
                    }}
                    placeholder="Search country (name or ISO, e.g. US, Nigeria)"
                    className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  {countrySearch && (
                    <button
                      type="button"
                      onClick={() => setCountrySearch('')}
                      aria-label="Clear country search"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Instant Quick-Pick Popular Countries (straight from official ManeSMS order) */}
                {providerConfigured && !countrySearch.trim() && popularCountries.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {popularCountries.map((c) => (
                      <button
                        key={`qp-c-${c.id}`}
                        type="button"
                        onClick={() => handleSelectCountry(c)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 active:scale-95 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-all cursor-pointer"
                      >
                        <span className="text-sm leading-none">{countryCodeToFlag(c.iso)}</span>
                        <span>{c.name}</span>
                      </button>
                    ))}
                  </div>
                )}

                {providerConfigured && providerCatalogLoading && providerCountries.length === 0 ? (
                  <div className="space-y-2 py-1">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                    {providerConfigured ? (
                      filteredProviderCountries.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No countries match &ldquo;{countrySearch}&rdquo;.
                        </p>
                      ) : (
                        filteredProviderCountries.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleSelectCountry(c)}
                            className="group w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-blue-600 hover:bg-blue-50/50 dark:hover:bg-blue-950/25 active:scale-[0.995] text-left transition-all duration-100 cursor-pointer"
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <span className="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-500 bg-white dark:bg-slate-900 transition-colors shrink-0" />
                              <span className="text-base leading-none shrink-0">
                                {countryCodeToFlag(c.iso)}
                              </span>
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {c.name}
                              </span>
                            </span>
                            {c.iso && (
                              <span className="text-[10px] font-mono font-semibold text-slate-400 group-hover:text-blue-500 shrink-0">
                                {c.iso}
                              </span>
                            )}
                          </button>
                        ))
                      )
                    ) : filteredLocalCountries.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No countries available.
                      </p>
                    ) : (
                      filteredLocalCountries.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedLocalCountry(c);
                            setSelectedLocalService(null);
                            setServiceSearch('');
                          }}
                          className="group w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-blue-600 hover:bg-blue-50/50 dark:hover:bg-blue-950/25 active:scale-[0.995] text-left transition-all cursor-pointer"
                        >
                          <span className="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-500 bg-white dark:bg-slate-900 shrink-0" />
                          <span className="text-base leading-none shrink-0">
                            {countryCodeToFlag(c.code)}
                          </span>
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {c.name} ({c.dialCode})
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* 2. Select Service Card */}
          {hasSelectedCountry && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs transition-all">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  2. Select service
                </h2>
                {providerConfigured && providerServices.length > 0 && !selectedService && (
                  <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                    {filteredProviderServices.length} services
                  </span>
                )}
              </div>

              {hasSelectedService ? (
                <div className="space-y-3">
                  {/* Selected service row with red clear × */}
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/60 dark:bg-blue-950/30">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {providerConfigured ? selectedService?.name : selectedLocalService?.name}
                      </span>
                      {providerConfigured && selectedService?.code && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-[10px] font-mono font-bold text-blue-700 dark:text-blue-300 shrink-0">
                          {selectedService.code}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleClearService}
                      aria-label="Clear selected service"
                      className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 active:scale-90 transition-all cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4 stroke-[2.75]" />
                    </button>
                  </div>

                  {/* Low Balance Alert */}
                  {hasInsufficientForCheapest && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                            Insufficient wallet balance
                          </p>
                          <p className="text-[11px] text-amber-800 dark:text-amber-300/90 tabular-nums">
                            Need at least {formatNaira(shortfall, symbol)} more in {currencyCode}.
                          </p>
                        </div>
                      </div>
                      {onFundWallet && (
                        <button
                          type="button"
                          onClick={onFundWallet}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 active:scale-95 text-slate-950 text-xs font-extrabold transition-all cursor-pointer shrink-0"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Fund wallet</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Price Tiers Container — Strictly LOW → HIGHEST per official ManeSMS docs */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-2.5">
                    {providerConfigured ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              Low → High price tiers
                            </span>
                            {hasAnyMultiTier && (
                              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                                <button
                                  type="button"
                                  onClick={() => setMultiOnlyFilter(false)}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                                    !multiOnlyFilter
                                      ? 'bg-blue-600 text-white'
                                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                  }`}
                                >
                                  All
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMultiOnlyFilter(true)}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                                    multiOnlyFilter
                                      ? 'bg-blue-600 text-white'
                                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                  }`}
                                >
                                  Multi-SMS
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5">
                            {typeof saleAvgUsd === 'number' && saleAvgUsd > 0 && (
                              <span className="text-[10px] font-mono text-slate-400">
                                avg ${saleAvgUsd.toFixed(3)}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={tiersLoading}
                              onClick={() =>
                                selectedCountry &&
                                selectedService &&
                                void fetchLivePrices(selectedCountry, selectedService)
                              }
                              aria-label="Refresh prices"
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${tiersLoading ? 'animate-spin' : ''}`}
                              />
                              Refresh
                            </button>
                          </div>
                        </div>

                        {tiersLoading ? (
                          <div className="space-y-2">
                            {[1, 2, 3, 4].map((i) => (
                              <div
                                key={i}
                                className="h-12 rounded-xl bg-blue-100/70 dark:bg-blue-950/40 animate-pulse"
                              />
                            ))}
                          </div>
                        ) : displayedTiers.length === 0 ? (
                          <div className="py-6 text-center space-y-2">
                            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                              {tiersError || 'No stock available for this selection.'}
                            </p>
                            <button
                              type="button"
                              onClick={handleClearService}
                              className="px-3.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                            >
                              Pick another service
                            </button>
                          </div>
                        ) : (
                          <div className="max-h-[420px] overflow-y-auto space-y-2 pr-0.5">
                            {displayedTiers.map((tier, idx) => {
                              const flash = applyFlashSaleDiscount(
                                tier.ngnPrice,
                                settings,
                                'sms',
                              );
                              const isRentingThis = rentingKey === tier.tierId;
                              const isCheapest = idx === 0;
                              const isHighest =
                                displayedTiers.length >= 3 && idx === displayedTiers.length - 1;
                              const disabled =
                                Boolean(rentingKey) || smsPaused || tier.stock <= 0;
                              return (
                                <button
                                  key={tier.tierId}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => void handleRentLiveTier(tier)}
                                  className="group w-full px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed text-white flex items-center justify-between gap-2 text-sm font-bold shadow-xs hover:shadow-md hover:shadow-blue-600/20 transition-all duration-150 cursor-pointer"
                                >
                                  <span className="truncate text-left flex items-center gap-1.5 min-w-0">
                                    <span className="truncate">
                                      {selectedService?.name}
                                    </span>
                                    {isCheapest && (
                                      <span className="px-1.5 py-0.5 rounded bg-white/25 text-[9px] font-extrabold uppercase tracking-wide shrink-0">
                                        Lowest
                                      </span>
                                    )}
                                    {isHighest && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-300/25 border border-sky-200/40 text-[9px] font-extrabold uppercase tracking-wide shrink-0">
                                        <Sparkles className="w-2.5 h-2.5" />
                                        Best
                                      </span>
                                    )}
                                    {tier.hasMulti && (
                                      <span className="px-1.5 py-0.5 rounded bg-white/15 text-[9px] font-extrabold uppercase tracking-wide shrink-0">
                                        Multi
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-xs font-semibold text-blue-100 whitespace-nowrap shrink-0 tabular-nums">
                                    Stock: {tier.stock.toLocaleString()}
                                  </span>
                                  <span className="inline-flex items-center gap-1.5 font-mono text-sm font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                                    {isRentingThis ? (
                                      <span className="text-xs">Renting...</span>
                                    ) : (
                                      <>
                                        {flash.active && flash.finalAmount < tier.ngnPrice && (
                                          <span className="text-[10px] line-through text-blue-200 font-normal">
                                            {formatNaira(tier.ngnPrice, symbol)}
                                          </span>
                                        )}
                                        <span>{formatNaira(flash.finalAmount, symbol)}</span>
                                        <ShoppingCart className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
                                      </>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    ) : (
                      selectedLocalService && (
                        <button
                          type="button"
                          disabled={
                            Boolean(rentingKey) ||
                            smsPaused ||
                            selectedLocalService.stock <= 0 ||
                            walletBalance < localComputedPrice
                          }
                          onClick={() => void handleRentLocal()}
                          className="group w-full px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 active:scale-[0.99] disabled:opacity-55 disabled:cursor-not-allowed text-white flex items-center justify-between gap-2 text-sm font-bold shadow-xs transition-all cursor-pointer"
                        >
                          <span className="truncate text-left">
                            {selectedLocalService.name}
                          </span>
                          <span className="text-xs font-semibold text-blue-100 whitespace-nowrap shrink-0 tabular-nums">
                            Stock: {selectedLocalService.stock.toLocaleString()}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-mono text-sm font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                            {rentingKey === 'local' ? (
                              <span className="text-xs">Renting...</span>
                            ) : (
                              <>
                                {localComputedPrice < localPrimePrice && (
                                  <span className="text-[10px] line-through text-blue-200 font-normal">
                                    {formatNaira(localPrimePrice, symbol)}
                                  </span>
                                )}
                                <span>{formatNaira(localComputedPrice, symbol)}</span>
                                <ShoppingCart className="w-4 h-4 shrink-0" />
                              </>
                            )}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600 transition-shadow">
                    <Search className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      ref={serviceSearchRef}
                      type="text"
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setServiceSearch('');
                      }}
                      placeholder="Search service (e.g. WhatsApp, Telegram, ChatGPT)"
                      className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                    />
                    {serviceSearch && (
                      <button
                        type="button"
                        onClick={() => setServiceSearch('')}
                        aria-label="Clear service search"
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Instant Quick-Pick Popular Services (straight from official ManeSMS order) */}
                  {providerConfigured && !serviceSearch.trim() && popularServices.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {popularServices.map((s) => (
                        <button
                          key={`qp-s-${s.code}`}
                          type="button"
                          onClick={() => setSelectedService(s)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 active:scale-95 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-all cursor-pointer"
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
                    {providerConfigured ? (
                      filteredProviderServices.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No services match &ldquo;{serviceSearch}&rdquo;.
                        </p>
                      ) : (
                        <>
                          {filteredProviderServices.slice(0, serviceVisibleLimit).map((s) => (
                            <button
                              key={s.code}
                              type="button"
                              onClick={() => setSelectedService(s)}
                              className="group w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-blue-600 hover:bg-blue-50/50 dark:hover:bg-blue-950/25 active:scale-[0.995] text-left transition-all duration-100 cursor-pointer"
                            >
                              <span className="flex items-center gap-3 min-w-0">
                                <span className="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-500 bg-white dark:bg-slate-900 transition-colors shrink-0" />
                                <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                  {s.name}
                                </span>
                              </span>
                              <span className="text-[10px] font-mono font-semibold text-slate-400 group-hover:text-blue-500 shrink-0">
                                {s.code}
                              </span>
                            </button>
                          ))}
                          {filteredProviderServices.length > serviceVisibleLimit && (
                            <button
                              type="button"
                              onClick={() =>
                                setServiceVisibleLimit((prev) => prev + SERVICES_PAGE_STEP)
                              }
                              className="w-full py-2.5 rounded-xl border border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 text-xs font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                            >
                              Show more services ({filteredProviderServices.length - serviceVisibleLimit} remaining)
                            </button>
                          )}
                        </>
                      )
                    ) : filteredLocalServices.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No services match &ldquo;{serviceSearch}&rdquo;.
                      </p>
                    ) : (
                      filteredLocalServices.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedLocalService(s)}
                          className="group w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-blue-600 hover:bg-blue-50/50 dark:hover:bg-blue-950/25 active:scale-[0.995] text-left transition-all cursor-pointer"
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <span className="w-4 h-4 rounded-full border-2 border-slate-300 dark:border-slate-600 group-hover:border-blue-500 bg-white dark:bg-slate-900 shrink-0" />
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {s.name}
                            </span>
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                            {s.stock.toLocaleString()} left
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
            {getSectionCopy(settings, 'smsSessionNote', { symbol })}
          </p>
        </div>
      ) : (
        /* My Orders Tab */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {getSectionCopy(settings, 'smsInboxTitle', { symbol })}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadOrders()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No virtual numbers rented yet. Switch to Buy Number to get started.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('buy')}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-bold transition-all cursor-pointer"
              >
                Buy Number
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.map((order) => {
                const isAwaitingNumber =
                  !order.phoneNumber || order.phoneNumber === 'Awaiting number';
                const timer = formatCountdown(order.expiresAt, nowMs);
                return (
                  <div key={order.id} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {order.serviceName} · {order.countryName} ·{' '}
                          <span className="font-mono">{formatNaira(order.price, symbol)}</span>
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          {isAwaitingNumber ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60">
                              Awaiting number
                            </span>
                          ) : (
                            <>
                              <span className="font-mono text-base font-bold text-slate-900 dark:text-white break-all">
                                {order.phoneNumber}
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  await copyText(order.phoneNumber);
                                  notify('Phone number copied', 'info');
                                }}
                                className="p-1.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 active:scale-90 transition-all cursor-pointer shrink-0"
                                aria-label="Copy phone number"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {order.status === 'waiting' && (
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-xs font-bold px-2.5 py-1 rounded-md border tabular-nums ${
                              timer.isUrgent
                                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900'
                                : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-900'
                            }`}
                            title="Session timer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {timer.remainingMs > 0 ? timer.label : '00:00'}
                          </span>
                        )}
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-md ${
                            order.status === 'received'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : order.status === 'waiting'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {order.status === 'received'
                            ? 'OTP Received'
                            : order.status === 'waiting'
                              ? isAwaitingNumber
                                ? 'Awaiting Number'
                                : 'Waiting for SMS'
                              : order.status === 'expired'
                                ? 'Expired & Refunded'
                                : 'Cancelled & Refunded'}
                        </span>
                      </div>
                    </div>

                    {order.status === 'waiting' && (
                      <div className="space-y-2 pt-1">
                        <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {isAwaitingNumber
                              ? 'Awaiting number & OTP — your number and code will arrive shortly.'
                              : 'Number assigned! Waiting for OTP code — inbox checks automatically.'}
                          </span>
                          <span className="font-mono font-bold tabular-nums">
                            {timer.remainingMs > 0
                              ? `${timer.label} left (auto-refunds on expiry)`
                              : 'Expiring & refunding...'}
                          </span>
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <button
                            type="button"
                            disabled={checkingOrderId === order.id}
                            onClick={() => void handleCheckOtp(order.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 disabled:opacity-60 rounded-lg transition-all cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${checkingOrderId === order.id ? 'animate-spin' : ''}`}
                            />
                            Check for OTP
                          </button>
                          <button
                            type="button"
                            disabled={cancellingOrderId === order.id}
                            onClick={() => void handleCancelRefund(order.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer disabled:opacity-60"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            {cancellingOrderId === order.id ? 'Cancelling...' : 'Cancel & Refund'}
                          </button>
                        </div>
                      </div>
                    )}

                    {order.status === 'received' && order.otpCode && (
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              Code:
                            </span>
                            <span className="font-mono text-lg font-bold text-blue-600 dark:text-blue-400 break-all">
                              {order.otpCode}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await copyText(order.otpCode || '');
                                notify('OTP code copied', 'info');
                              }}
                              className="p-1.5 text-slate-400 hover:text-blue-600 active:scale-90 transition-all cursor-pointer shrink-0"
                              aria-label="Copy OTP"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            {order.provider === 'manesms' && (
                              <button
                                type="button"
                                disabled={requestingAnotherId === order.id}
                                onClick={() => void handleRequestAnotherSms(order.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Request Another SMS
                              </button>
                            )}
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                              Delivered
                            </span>
                          </div>
                        </div>
                        {order.smsText && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {order.smsText}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Live Recent Activity Feed */}
      <RecentActivityFeed refreshKey={orders.length} />
    </div>
  );
}
