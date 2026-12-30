import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronRight,
  Copy,
  Info,
  KeyRound,
  Lock,
  Minus,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, copyText, formatNaira, parseAccountCredential } from '../../lib/api';
import { getSectionCopy } from '../../lib/sectionCopy';
import { getSectionIconComponent } from '../../lib/sectionIcons';
import { applyFlashSaleDiscount } from '../../../shared/pricing';
import type {
  CustomSection,
  CustomSectionProduct,
  MarketplaceCategory,
  MarketplaceListing,
  VaultItem,
} from '../../types';
import { RecentActivityFeed } from '../RecentActivityFeed';
import { SafeImage } from '../SafeImage';

interface MarketplacePanelProps {
  onOpenOrders?: () => void;
}

const MP_CACHE_KEY = 'suredeal_mp_cache_v1';

interface CachedMarketplace {
  at: number;
  categories: MarketplaceCategory[];
  listings: MarketplaceListing[];
  vault?: VaultItem[];
}

// Module-level memory cache keeps full products, logos & inline photos instant across tab switches
let memoryMarketplaceCache: CachedMarketplace | null = null;

function readMarketplaceCache(): CachedMarketplace | null {
  if (memoryMarketplaceCache && memoryMarketplaceCache.listings.length > 0) {
    return memoryMarketplaceCache;
  }
  try {
    const raw = localStorage.getItem(MP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMarketplace;
    if (!parsed || !Array.isArray(parsed.listings) || !Array.isArray(parsed.categories)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeMarketplaceCache(
  categories: MarketplaceCategory[],
  listings: MarketplaceListing[],
  vault?: VaultItem[],
) {
  memoryMarketplaceCache = {
    at: Date.now(),
    categories,
    listings,
    vault: vault ?? memoryMarketplaceCache?.vault,
  };
  try {
    localStorage.setItem(
      MP_CACHE_KEY,
      JSON.stringify({ at: Date.now(), categories, listings }),
    );
  } catch {
    // Strip oversized inline data-URI images on quota errors and retry lightweight cache
    try {
      const compactListings = listings.map((l) => ({
        ...l,
        imageUrl: l.imageUrl && l.imageUrl.startsWith('data:image') ? '' : l.imageUrl,
        logoUrl: l.logoUrl && l.logoUrl.startsWith('data:image') ? '' : l.logoUrl,
      }));
      localStorage.setItem(
        MP_CACHE_KEY,
        JSON.stringify({ at: Date.now(), categories, listings: compactListings }),
      );
    } catch {
      // Ignore if storage is disabled or still full
    }
  }
}

function mergeWithCatalogMedia(
  cached: MarketplaceListing[],
  catalogItems: MarketplaceListing[],
): MarketplaceListing[] {
  if (!catalogItems.length) return cached;
  const byId = new Map(catalogItems.map((c) => [c.id, c]));
  let changed = false;
  const merged = cached.map((item) => {
    const fresh = byId.get(item.id);
    if (!fresh) return item;
    const nextImage = item.imageUrl || fresh.imageUrl || '';
    const nextLogo = item.logoUrl || fresh.logoUrl || '';
    if (nextImage === (item.imageUrl || '') && nextLogo === (item.logoUrl || '')) {
      return item;
    }
    changed = true;
    return {
      ...item,
      imageUrl: nextImage,
      logoUrl: nextLogo,
    };
  });
  return changed ? merged : cached;
}

function ProductCoverBanner({
  title,
  imageUrl,
  popularTag,
  variant = 'compact',
  priority = false,
}: {
  title: string;
  imageUrl?: string;
  popularTag?: string;
  variant?: 'compact' | 'medium' | 'large' | 'card' | 'modal' | 'page';
  priority?: boolean;
}) {
  const heightClass =
    variant === 'page'
      ? 'h-52 sm:h-72 lg:h-80'
      : variant === 'modal'
        ? 'h-44 sm:h-52'
        : variant === 'large'
          ? 'h-40 sm:h-48'
          : variant === 'medium'
            ? 'h-32 sm:h-36 lg:h-40'
            : 'h-24 sm:h-28 lg:h-32';
  return (
    <div
      className={`relative w-full bg-slate-100 dark:bg-slate-800 overflow-hidden ${heightClass}`}
    >
      <SafeImage
        src={imageUrl || ''}
        alt={title}
        fallbackTitle={title}
        priority={priority}
        className="w-full h-full object-cover object-center block"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/15 via-transparent to-transparent pointer-events-none" />
      {popularTag && (
        <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase tracking-wide shadow-sm">
          {popularTag}
        </span>
      )}
    </div>
  );
}

function ProductInlineLogo({
  title,
  logoUrl,
  size = 'sm',
}: {
  title: string;
  logoUrl?: string;
  bounceLogo?: boolean;
  size?: 'sm' | 'md';
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const lower = title.toLowerCase();
  const isMd = size === 'md';
  const boxClass = isMd
    ? 'w-9 h-9 rounded-xl shrink-0 animate-logo-bounce'
    : 'w-6 h-6 sm:w-7 sm:h-7 rounded-lg shrink-0 animate-logo-bounce';

  if (logoUrl && !imgFailed) {
    return (
      <div
        className={`${boxClass} bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden`}
      >
        <img
          src={logoUrl}
          alt={`${title} logo`}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-center block"
        />
      </div>
    );
  }

  if (lower.includes('cliproxy')) {
    return (
      <div
        className={`${boxClass} bg-blue-50 dark:bg-blue-950/70 border border-blue-200/80 dark:border-blue-800 flex items-center justify-center`}
      >
        <svg viewBox="0 0 48 48" className={isMd ? 'w-4.5 h-4.5' : 'w-3.5 h-3.5'} aria-hidden="true">
          <defs>
            <linearGradient id="cliproxyInlineGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#1D4ED8" />
              <stop offset="100%" stopColor="#3B82F6" />
            </linearGradient>
          </defs>
          <path
            d="M28 10C18.6 10 11 17.6 11 27C11 33.6 15.2 38 22 38C27.4 38 32 34.9 35 30.8L29.2 27.6C27.5 29.8 25.2 31 22.6 31C18.8 31 16.5 28.6 16.5 24.8C16.5 20.1 20.4 16.4 26 16.4C29.4 16.4 32 17.5 34.4 19.6L38.2 14C35.3 11.4 31.8 10 28 10Z"
            fill="url(#cliproxyInlineGrad)"
          />
          <rect x="31" y="10" width="5" height="5" rx="1" fill="#60A5FA" />
        </svg>
      </div>
    );
  }

  if (lower.includes('9proxy')) {
    return (
      <div
        className={`${boxClass} bg-sky-500 text-white flex items-center justify-center shadow-xs`}
      >
        <span className={`font-display font-black leading-none ${isMd ? 'text-sm' : 'text-xs'}`}>9</span>
      </div>
    );
  }

  if (lower.includes('pia')) {
    return (
      <div
        className={`${boxClass} bg-emerald-600 text-white flex items-center justify-center shadow-xs`}
      >
        <ShieldCheck className={isMd ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
      </div>
    );
  }

  const initial = title.trim().charAt(0).toUpperCase() || 'S';
  return (
    <div
      className={`${boxClass} bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center font-display font-bold shadow-xs ${isMd ? 'text-xs' : 'text-[11px]'}`}
    >
      {initial}
    </div>
  );
}

export function MarketplacePanel({ onOpenOrders }: MarketplacePanelProps) {
  const { user, catalog, updateLocalBalance, notify, openLegal } = useApp();
  const siteName = catalog?.settings?.siteName || 'SureDeal Store';
  const symbol = catalog?.settings?.currencySymbol || '₦';
  const savedStorageKey = `suredeal_saved_${user?.id || 'guest'}`;

  const initialCache = useMemo(() => readMarketplaceCache(), []);
  const catalogCategories = catalog?.marketplaceCategories;
  const catalogListings = catalog?.marketplaceListings;
  const [tab, setTab] = useState<'store' | 'vault'>('store');
  const [categories, setCategories] = useState<MarketplaceCategory[]>(() =>
    initialCache?.categories?.length ? initialCache.categories : catalogCategories || [],
  );
  const [listings, setListings] = useState<MarketplaceListing[]>(() => {
    if (initialCache?.listings?.length) {
      return mergeWithCatalogMedia(initialCache.listings, catalogListings || []);
    }
    return catalogListings || [];
  });
  const [vault, setVault] = useState<VaultItem[]>(() => initialCache?.vault || []);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(
    () =>
      !(initialCache && initialCache.listings.length > 0) &&
      !(catalogListings && catalogListings.length > 0),
  );

  // Sync instantly from public catalog and restore any stripped images
  useEffect(() => {
    if (catalogCategories && catalogCategories.length > 0) {
      setCategories((prev) => (prev.length === 0 ? catalogCategories : prev));
    }
    if (catalogListings && catalogListings.length > 0) {
      setListings((prev) => {
        if (prev.length === 0) return catalogListings;
        return mergeWithCatalogMedia(prev, catalogListings);
      });
      setLoadingInitial(false);
    }
  }, [catalogCategories, catalogListings]);

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedChip, setSelectedChip] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'featured' | 'price_asc' | 'price_desc' | 'name_asc'>('featured');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(savedStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const toggleSaved = (id: string) => {
    setSavedIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(savedStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      notify(exists ? 'Removed from Saved items' : 'Saved for later!', 'info');
      return next;
    });
  };

  // Checkout / Buy Modal State
  const [checkoutItem, setCheckoutItem] = useState<MarketplaceListing | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [promoCode, setPromoCode] = useState('');
  const [buyingId, setBuyingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await apiFetch<{
        categories: MarketplaceCategory[];
        listings: MarketplaceListing[];
        vault: VaultItem[];
        defaultBuyWarning?: string;
      }>('/api/marketplace/listings');
      setCategories(res.categories);
      setListings(res.listings);
      setVault(res.vault);
      writeMarketplaceCache(res.categories, res.listings, res.vault);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load marketplace', 'error');
    } finally {
      setLoadingInitial(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!checkoutItem) return;
    setQuantity(1);
    setPromoCode('');
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCheckoutItem(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checkoutItem]);

  const popularChips = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const addTag = (raw?: string) => {
      const clean = (raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (key === 'all' || seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    listings.forEach((l) => {
      addTag(l.popularTag || l.category);
    });
    categories.forEach((c) => {
      addTag(c.name);
    });
    return list.slice(0, 12);
  }, [listings, categories]);

  useEffect(() => {
    if (
      selectedChip !== 'All' &&
      !popularChips.some((c) => c.toLowerCase() === selectedChip.toLowerCase())
    ) {
      setSelectedChip('All');
    }
  }, [popularChips, selectedChip]);

  const filteredListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = listings.filter((item) => {
      if (inStockOnly && item.stock <= 0) return false;
      if (savedOnly && !savedIds.includes(item.id)) return false;
      const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
      const matchesChip =
        selectedChip === 'All' ||
        item.popularTag?.toLowerCase() === selectedChip.toLowerCase() ||
        item.title.toLowerCase().includes(selectedChip.toLowerCase()) ||
        item.category.toLowerCase().includes(selectedChip.toLowerCase());
      const matchesQ =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.shortSpec.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCat && matchesChip && matchesQ;
    });

    if (sortOrder === 'price_asc') {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortOrder === 'price_desc') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    if (sortOrder === 'name_asc') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [listings, selectedCategory, selectedChip, search, sortOrder, inStockOnly, savedOnly, savedIds]);

  // Group filtered listings by category matching reference IMG_5841
  const groupedSections = useMemo(() => {
    const map = new Map<string, MarketplaceListing[]>();
    for (const item of filteredListings) {
      const group = map.get(item.category) || [];
      group.push(item);
      map.set(item.category, group);
    }
    return Array.from(map.entries());
  }, [filteredListings]);

  const handleConfirmPurchase = async (listing: MarketplaceListing) => {
    const safeQty = Math.max(1, Math.min(listing.stock || 1, Math.floor(quantity || 1)));
    setBuyingId(listing.id);
    try {
      const res = await apiFetch<{
        vaultItem: VaultItem;
        vaultItems?: VaultItem[];
        quantity?: number;
        listing: MarketplaceListing;
        balance: number;
      }>('/api/marketplace/purchase', {
        method: 'POST',
        body: JSON.stringify({
          listingId: listing.id,
          quantity: safeQty,
          promoCode: promoCode.trim() || undefined,
        }),
      });
      const added = res.vaultItems && res.vaultItems.length > 0 ? res.vaultItems : [res.vaultItem];
      setVault((prev) => [...added, ...prev]);
      setListings((prev) => prev.map((l) => (l.id === listing.id ? res.listing : l)));
      updateLocalBalance(res.balance);
      setCheckoutItem(null);
      setQuantity(1);
      setPromoCode('');
      notify(
        `${safeQty > 1 ? `${safeQty}× ` : ''}${listing.title} delivered to Orders & Vault!`,
        'success',
      );
      if (onOpenOrders) {
        onOpenOrders();
      } else {
        setTab('vault');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Purchase failed', 'error');
    } finally {
      setBuyingId(null);
    }
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    selectedCategory !== 'All' ||
    selectedChip !== 'All' ||
    inStockOnly ||
    savedOnly ||
    sortOrder !== 'featured';

  const activeBuyWarning = (checkoutItem?.buyWarning || '').trim();
  const activeWarningLevel =
    checkoutItem?.buyWarningLevel || catalog?.settings?.defaultBuyWarningLevel || 'serious';

  const marketplacePaused = catalog?.settings?.enableMarketplace === false;

  if (checkoutItem) {
    const flash = applyFlashSaleDiscount(checkoutItem.price, catalog?.settings, 'marketplace');
    const totalFinal = flash.finalAmount * Math.max(1, quantity);
    const totalRaw = checkoutItem.price * Math.max(1, quantity);

    return (
      <div className="space-y-6 pb-8">
        {/* Top Back Navigation & Breadcrumb */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setCheckoutItem(null)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 shadow-2xs transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Back to Marketplace
          </button>

          <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-full">
            Marketplace / <span className="font-semibold">{checkoutItem.category}</span> /{' '}
            <span className="text-slate-800 dark:text-slate-200 font-semibold">
              {checkoutItem.title}
            </span>
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => toggleSaved(checkoutItem.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                savedIds.includes(checkoutItem.id)
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400'
              }`}
            >
              <Bookmark
                className="w-3.5 h-3.5"
                fill={savedIds.includes(checkoutItem.id) ? 'currentColor' : 'none'}
              />
              {savedIds.includes(checkoutItem.id) ? 'Saved' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => {
                void copyText(
                  `${checkoutItem.title} — ${formatNaira(flash.finalAmount, symbol)} on ${siteName}\n${checkoutItem.shortSpec}`,
                );
                notify('Product summary copied to clipboard!', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-blue-400 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share
            </button>
          </div>
        </div>

        {marketplacePaused && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300">
            {getSectionCopy(catalog?.settings, 'marketplacePausedText', { symbol })}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Full Product Media & Details */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
              <ProductCoverBanner
                title={checkoutItem.title}
                imageUrl={checkoutItem.imageUrl}
                popularTag={
                  catalog?.settings?.showPopularBadges !== false
                    ? checkoutItem.popularTag
                    : undefined
                }
                variant="page"
                priority
              />

              <div className="p-5 sm:p-7 space-y-6">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-bold uppercase tracking-wider">
                      <Lock className="w-3 h-3" />
                      {checkoutItem.category} · {checkoutItem.deliveryType}
                    </span>
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${
                        checkoutItem.stock > 0
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {checkoutItem.stock > 0
                        ? `${checkoutItem.stock} in stock`
                        : 'Out of stock'}
                    </span>
                  </div>

                  <div className="flex items-center gap-3.5">
                    <ProductInlineLogo
                      title={checkoutItem.title}
                      logoUrl={checkoutItem.logoUrl}
                      bounceLogo={checkoutItem.bounceLogo}
                      size="md"
                    />
                    <div className="min-w-0">
                      <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight">
                        {checkoutItem.title}
                      </h1>
                      {checkoutItem.shortSpec && (
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                          {checkoutItem.shortSpec}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Product Description */}
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Product Description
                  </h2>
                  <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {checkoutItem.description || checkoutItem.shortSpec}
                  </p>
                </div>

                {/* Features */}
                {checkoutItem.features.length > 0 && (
                  <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      What&apos;s Included
                    </h2>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                      {checkoutItem.features.map((f, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800"
                        >
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Admin-Authored Buy Page Warning Box (hidden when blank) */}
                {activeBuyWarning && (
                  <div
                    className={`p-4 sm:p-5 rounded-2xl border space-y-1.5 ${
                      activeWarningLevel === 'info'
                        ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
                    }`}
                  >
                    <div
                      className={`flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider ${
                        activeWarningLevel === 'info'
                          ? 'text-sky-800 dark:text-sky-300'
                          : 'text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {activeWarningLevel === 'info' ? (
                        <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}
                      <span>
                        {activeWarningLevel === 'info'
                          ? 'Buyer Guide & Info'
                          : 'Important Buyer Warning'}
                      </span>
                    </div>
                    <p
                      className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                        activeWarningLevel === 'info'
                          ? 'text-sky-900 dark:text-sky-100'
                          : 'text-amber-900 dark:text-amber-100'
                      }`}
                    >
                      {activeBuyWarning}
                    </p>
                  </div>
                )}

                {/* Refund Guarantee — Non-Delivery Protection */}
                <div className="p-4 sm:p-5 rounded-2xl border bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/70 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Refund Guarantee · Non-Delivery Protection</span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-emerald-900 dark:text-emerald-100">
                    Every product on {siteName} is covered. If this product is not delivered or your
                    credentials fail to arrive in your Vault, you are entitled to a full refund back
                    to your wallet after review by our team.{' '}
                    <button
                      type="button"
                      onClick={() => openLegal('terms')}
                      className="font-bold underline hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer"
                    >
                      Read refund terms
                    </button>
                    .
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Sticky Order Summary & Checkout */}
          <div className="lg:col-span-5 lg:sticky lg:top-24">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
              <div className="space-y-1 pb-4 border-b border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Price per unit
                </p>
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span className="font-display text-3xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                    {formatNaira(flash.finalAmount, symbol)}
                  </span>
                  {flash.active && flash.finalAmount < checkoutItem.price && (
                    <>
                      <span className="font-mono text-sm line-through text-slate-400 tabular-nums">
                        {formatNaira(checkoutItem.price, symbol)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-sky-400 text-xs font-bold">
                        -{flash.discountPercent}% OFF
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Quantity Selector */}
              {checkoutItem.stock > 0 && (
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Select Quantity
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {checkoutItem.stock} available now
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={quantity <= 1}
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={checkoutItem.stock}
                        value={quantity}
                        onChange={(e) => {
                          const parsed = Math.floor(Number(e.target.value));
                          if (!Number.isFinite(parsed) || parsed < 1) {
                            setQuantity(1);
                          } else {
                            setQuantity(Math.min(checkoutItem.stock, parsed));
                          }
                        }}
                        className="w-14 h-9 text-center text-sm font-mono font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        aria-label="Purchase quantity"
                      />
                      <button
                        type="button"
                        disabled={quantity >= checkoutItem.stock}
                        onClick={() =>
                          setQuantity((q) => Math.min(checkoutItem.stock, q + 1))
                        }
                        className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {checkoutItem.stock > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 5, 10]
                        .filter((n) => n <= checkoutItem.stock)
                        .map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setQuantity(preset)}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              quantity === preset
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                            }`}
                          >
                            {preset}x
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* Promo Code Input */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Promo Code (Optional)
                </label>
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600">
                  <Tag className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SURE10"
                    className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-mono uppercase text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Total Payable */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">
                      Total Payable {quantity > 1 ? `(${quantity} units)` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                      {formatNaira(totalFinal, symbol)}
                    </p>
                    {flash.active && totalFinal < totalRaw && (
                      <span className="font-mono text-xs line-through text-slate-400 tabular-nums">
                        {formatNaira(totalRaw, symbol)}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={
                    buyingId === checkoutItem.id ||
                    checkoutItem.stock <= 0 ||
                    quantity < 1 ||
                    quantity > checkoutItem.stock ||
                    marketplacePaused
                  }
                  onClick={() => handleConfirmPurchase(checkoutItem)}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-700 hover:to-sky-600 disabled:opacity-50 rounded-2xl shadow-md shadow-blue-500/20 cursor-pointer transition-all"
                >
                  <Zap className="w-4 h-4" />
                  {marketplacePaused
                    ? 'Purchases Paused'
                    : checkoutItem.stock <= 0
                      ? 'Out of Stock'
                      : buyingId === checkoutItem.id
                        ? 'Delivering...'
                        : quantity > 1
                          ? `Buy ${quantity} Units Now`
                          : 'Confirm & Buy Now'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Instant Vault Delivery</span>
                </div>
                <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60">
                  <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Verified Credentials</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8 relative">
      {/* Header Row with Store / Vault toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {getSectionCopy(catalog?.settings, 'marketplaceTitle', { symbol })}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            {getSectionCopy(catalog?.settings, 'marketplaceSubtitle', { symbol })}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs">
          <button
            type="button"
            onClick={() => setTab('store')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'store'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            Store ({listings.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('vault')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === 'vault'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Vault ({vault.length})
          </button>
        </div>
      </div>

      {marketplacePaused && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-300">
          {getSectionCopy(catalog?.settings, 'marketplacePausedText', { symbol })}
        </div>
      )}

      {tab === 'store' ? (
        <>
          {/* Responsive Search, Filter & Sort Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="flex-1 min-w-0 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-white focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-500">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={getSectionCopy(catalog?.settings, 'marketplaceSearchPlaceholder')}
                  className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="p-0.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                    aria-label="Clear product search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="relative flex-1 sm:flex-none">
                  <select
                    value={sortOrder}
                    onChange={(e) =>
                      setSortOrder(
                        e.target.value as 'featured' | 'price_asc' | 'price_desc' | 'name_asc',
                      )
                    }
                    aria-label="Sort products"
                    className="w-full sm:w-auto appearance-none h-10 pl-3 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="name_asc">Name: A to Z</option>
                  </select>
                  <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-slate-400">
                    <ArrowUpDown className="w-3.5 h-3.5" />
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setInStockOnly((v) => !v)}
                  className={`h-10 px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    inStockOnly
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                  }`}
                >
                  In stock
                </button>

                <button
                  type="button"
                  onClick={() => setSavedOnly((v) => !v)}
                  className={`h-10 px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                    savedOnly
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" fill={savedOnly ? 'currentColor' : 'none'} />
                  Saved ({savedIds.length})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                Popular:
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedChip('All');
                  setSelectedCategory('All');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedChip === 'All' && selectedCategory === 'All'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70'
                }`}
              >
                All
              </button>
              {popularChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setSelectedChip(selectedChip === chip ? 'All' : chip)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    selectedChip === chip
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70'
                  }`}
                >
                  {chip}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-2 shrink-0 pl-2">
                <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap tabular-nums">
                  {filteredListings.length} item{filteredListings.length === 1 ? '' : 's'}
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setSelectedCategory('All');
                      setSelectedChip('All');
                      setInStockOnly(false);
                      setSavedOnly(false);
                      setSortOrder('featured');
                    }}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Category Filter Strip when more than 1 category */}
          {categories.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {['All', ...categories.map((c) => c.name)].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedCategory === cat
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {loadingInitial && listings.length === 0 ? (
            <div className="space-y-4">
              <div className="h-12 rounded-2xl bg-blue-100/70 dark:bg-blue-950/40 animate-pulse" />
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                  >
                    <div className="h-32 sm:h-36 bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    <div className="p-3 space-y-2">
                      <div className="h-3 w-1/3 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                      <div className="h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                      <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : groupedSections.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No products matched your current filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSelectedCategory('All');
                  setSelectedChip('All');
                  setInStockOnly(false);
                  setSortOrder('featured');
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-xl cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="space-y-8">
              {groupedSections.map(([categoryName, items]) => (
                <section key={categoryName} className="space-y-4">
                  {/* Clean Blue Gradient Category Header Bar */}
                  <div className="rounded-2xl bg-gradient-to-r from-blue-600 via-blue-500 to-sky-500 px-3.5 sm:px-5 py-3 sm:py-3.5 text-white flex items-center justify-between gap-2.5 sm:gap-3 shadow-sm shadow-blue-500/15">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Lock className="w-4 h-4 text-sky-100 shrink-0" />
                      <h2 className="font-display text-sm sm:text-base font-extrabold uppercase tracking-wide truncate">
                        {categoryName}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setSelectedCategory(
                          selectedCategory === categoryName ? 'All' : categoryName,
                        )
                      }
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white/20 hover:bg-white/30 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <span>{selectedCategory === categoryName ? 'Show All' : 'See More'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Responsive 3× Product Card Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                    {items.map((item) => {
                      const flash = applyFlashSaleDiscount(item.price, catalog?.settings, 'marketplace');
                      return (
                      <article
                        key={item.id}
                        onClick={() => setCheckoutItem(item)}
                        className={`interactive-card group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 transition-all flex flex-col cursor-pointer ${
                          item.stock <= 0 ? 'opacity-75' : ''
                        }`}
                      >
                        <ProductCoverBanner
                          title={item.title}
                          imageUrl={item.imageUrl}
                          variant="medium"
                          priority
                          popularTag={
                            catalog?.settings?.showPopularBadges !== false
                              ? item.popularTag
                              : undefined
                          }
                        />

                        <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              <Lock className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                              <span className="truncate">{item.category}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <ProductInlineLogo
                                title={item.title}
                                logoUrl={item.logoUrl}
                                bounceLogo={item.bounceLogo}
                              />
                              <h3 className="font-display text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white uppercase leading-snug line-clamp-2 min-w-0">
                                {item.title}
                              </h3>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                              {item.shortSpec}
                            </p>
                          </div>

                          <div className="pt-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-baseline gap-1 flex-wrap">
                                <span className="font-display text-sm sm:text-base font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                                  {formatNaira(flash.finalAmount, symbol)}
                                </span>
                                {flash.active && flash.finalAmount < item.price && (
                                  <span className="text-[10px] line-through text-slate-400 tabular-nums">
                                    {formatNaira(item.price, symbol)}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 flex items-center gap-1">
                                <span>{item.stock > 0 ? `${item.stock} left` : 'Out of stock'}</span>
                                {flash.active && (
                                  <span className="px-1 py-0.2 rounded bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-sky-400 font-bold text-[9px]">
                                    -{flash.discountPercent}%
                                  </span>
                                )}
                              </p>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSaved(item.id);
                                }}
                                className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                                  savedIds.includes(item.id)
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-blue-600 hover:border-blue-400'
                                }`}
                                title={savedIds.includes(item.id) ? 'Remove bookmark' : 'Save item'}
                                aria-label={savedIds.includes(item.id) ? `Unsave ${item.title}` : `Save ${item.title}`}
                              >
                                <Bookmark
                                  className="w-3 h-3"
                                  fill={savedIds.includes(item.id) ? 'currentColor' : 'none'}
                                />
                              </button>
                              <button
                                type="button"
                                disabled={item.stock <= 0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCheckoutItem(item);
                                }}
                                className="w-8 h-8 rounded-full bg-sky-100 hover:bg-blue-600 text-blue-600 hover:text-white dark:bg-blue-950/60 dark:text-blue-400 dark:hover:bg-blue-600 dark:hover:text-white flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 cursor-pointer"
                                title="Instant Buy"
                                aria-label={`Buy ${item.title}`}
                              >
                                <Zap className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );})}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          {vault.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Your Vault is empty. Purchased proxies, VPNs, and credentials appear here
                immediately.
              </p>
              <button
                type="button"
                onClick={() => setTab('store')}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
              >
                Browse Marketplace
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {vault.map((item) => {
                const parsedCred = parseAccountCredential(item.deliveredCredential);
                return (
                  <div key={item.id} className="py-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.category} · {new Date(item.createdAt).toLocaleString()} ·{' '}
                          <span className="font-mono">{formatNaira(item.price, symbol)}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await copyText(item.deliveredCredential);
                          notify('Credential copied from Vault', 'success');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 rounded-lg cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {parsedCred ? 'Copy All' : 'Copy Key'}
                      </button>
                    </div>
                    {parsedCred ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {[
                          { label: 'Login', value: parsedCred.login },
                          { label: 'Password', value: parsedCred.password },
                          { label: '2FA', value: parsedCred.twoFactor },
                        ].map((field) => (
                          <div
                            key={field.label}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                          >
                            <div className="min-w-0">
                              <p className="text-[10px] font-bold uppercase text-slate-400">
                                {field.label}
                              </p>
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
                              className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60 shrink-0 cursor-pointer"
                              aria-label={`Copy ${field.label}`}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 break-all">
                        {item.deliveredCredential}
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
      <RecentActivityFeed refreshKey={vault.length} />
    </div>
  );
}

export function CustomSectionPanel({ sectionId }: { sectionId: string }) {
  const { catalog, updateLocalBalance, notify, openLegal } = useApp();
  const siteName = catalog?.settings?.siteName || 'SureDeal Store';
  const symbol = catalog?.settings?.currencySymbol || '₦';
  const [section, setSection] = useState<CustomSection | null>(null);
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [selectedProd, setSelectedProd] = useState<CustomSectionProduct | null>(null);
  const [secQty, setSecQty] = useState(1);
  const [activeCategory, setActiveCategory] = useState<string>('All');

  useEffect(() => {
    setLoading(true);
    setActiveCategory('All');
    setSelectedProd(null);
    apiFetch<{ section: CustomSection }>(`/api/sections/${sectionId}`)
      .then((res) => setSection(res.section))
      .catch((err) => notify(err instanceof Error ? err.message : 'Failed to load section', 'error'))
      .finally(() => setLoading(false));
  }, [sectionId, notify]);

  useEffect(() => {
    if (!selectedProd) return;
    setSecQty(1);
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedProd(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedProd]);

  const handleBuy = async (prod: CustomSectionProduct) => {
    const safeQty = Math.max(1, Math.min(prod.stock || 1, Math.floor(secQty || 1)));
    setBuyingId(prod.id);
    try {
      const res = await apiFetch<{ product: CustomSectionProduct; balance: number }>(
        '/api/sections/purchase',
        {
          method: 'POST',
          body: JSON.stringify({ sectionId, productId: prod.id, quantity: safeQty }),
        },
      );
      updateLocalBalance(res.balance);
      setSection((prev) =>
        prev
          ? {
              ...prev,
              products: prev.products.map((p) => (p.id === prod.id ? res.product : p)),
            }
          : prev,
      );
      setSelectedProd(null);
      setSecQty(1);
      notify(
        `${safeQty > 1 ? `${safeQty}× ` : ''}${prod.title} delivered! Check your Orders section.`,
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Purchase failed', 'error');
    } finally {
      setBuyingId(null);
    }
  };

  if (loading) {
    return <div className="py-12 text-sm text-slate-500">Loading section...</div>;
  }
  if (!section) {
    return <div className="py-12 text-sm text-slate-500">Section unavailable.</div>;
  }

  if (selectedProd) {
    const flash = applyFlashSaleDiscount(selectedProd.price, catalog?.settings, 'marketplace');
    const warningLevel =
      selectedProd.buyWarningLevel ||
      section.defaultBuyWarningLevel ||
      catalog?.settings?.defaultBuyWarningLevel ||
      'serious';
    const warningText = (selectedProd.buyWarning || '').trim();

    return (
      <div className="space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedProd(null)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 shadow-2xs transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Back to {section.name}
          </button>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-full">
            {section.name} /{' '}
            <span className="text-slate-800 dark:text-slate-200 font-semibold">
              {selectedProd.title}
            </span>
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
            <ProductCoverBanner
              title={selectedProd.title}
              imageUrl={selectedProd.imageUrl}
              variant="page"
            />
            <div className="p-5 sm:p-7 space-y-5">
              <div className="space-y-2">
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-bold uppercase tracking-wider">
                  {section.name}
                </span>
                <div className="flex items-center gap-3.5">
                  <ProductInlineLogo
                    title={selectedProd.title}
                    logoUrl={selectedProd.logoUrl}
                    bounceLogo={selectedProd.bounceLogo}
                    size="md"
                  />
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight">
                    {selectedProd.title}
                  </h1>
                </div>
              </div>
              <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {selectedProd.description || selectedProd.shortSpec}
              </p>
              {warningText && (
                <div
                  className={`p-4 sm:p-5 rounded-2xl border space-y-1.5 ${
                    warningLevel === 'info'
                      ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
                  }`}
                >
                  <p
                    className={`text-xs font-extrabold uppercase flex items-center gap-1.5 ${
                      warningLevel === 'info'
                        ? 'text-sky-800 dark:text-sky-300'
                        : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {warningLevel === 'info' ? (
                      <Info className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    )}
                    {warningLevel === 'info' ? 'Buyer Guide & Info' : 'Important Buyer Warning'}
                  </p>
                  <p
                    className={`text-xs sm:text-sm whitespace-pre-line ${
                      warningLevel === 'info'
                        ? 'text-sky-900 dark:text-sky-100'
                        : 'text-amber-900 dark:text-amber-100'
                    }`}
                  >
                    {warningText}
                  </p>
                </div>
              )}

              {/* Refund Guarantee — Non-Delivery Protection */}
              <div className="p-4 sm:p-5 rounded-2xl border bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/70 space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Refund Guarantee · Non-Delivery Protection</span>
                </p>
                <p className="text-xs sm:text-sm leading-relaxed text-emerald-900 dark:text-emerald-100">
                  Every product on {siteName} is covered. If this product is not delivered or your
                  credentials fail to arrive, you are entitled to a full wallet refund after review
                  by our team.{' '}
                  <button
                    type="button"
                    onClick={() => openLegal('terms')}
                    className="font-bold underline hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer"
                  >
                    Read refund terms
                  </button>
                  .
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-24 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="pb-4 border-b border-slate-100 dark:border-slate-800">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Price per unit
              </p>
              <span className="font-display text-3xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                {formatNaira(flash.finalAmount, symbol)}
              </span>
            </div>

            {selectedProd.stock > 0 && (
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Quantity
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {selectedProd.stock} in stock
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={secQty <= 1}
                    onClick={() => setSecQty((q) => Math.max(1, q - 1))}
                    className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={selectedProd.stock}
                    value={secQty}
                    onChange={(e) => {
                      const parsed = Math.floor(Number(e.target.value));
                      if (!Number.isFinite(parsed) || parsed < 1) {
                        setSecQty(1);
                      } else {
                        setSecQty(Math.min(selectedProd.stock, parsed));
                      }
                    }}
                    className="w-14 h-9 text-center text-sm font-mono font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    aria-label="Purchase quantity"
                  />
                  <button
                    type="button"
                    disabled={secQty >= selectedProd.stock}
                    onClick={() => setSecQty((q) => Math.min(selectedProd.stock, q + 1))}
                    className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Total Payable {secQty > 1 ? `(${secQty} units)` : ''}
                </span>
                <span className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatNaira(flash.finalAmount * Math.max(1, secQty), symbol)}
                </span>
              </div>
              <button
                type="button"
                disabled={
                  buyingId === selectedProd.id ||
                  selectedProd.stock <= 0 ||
                  secQty < 1 ||
                  secQty > selectedProd.stock
                }
                onClick={() => handleBuy(selectedProd)}
                className="w-full py-3.5 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-700 hover:to-sky-600 disabled:opacity-50 rounded-2xl shadow-md cursor-pointer"
              >
                {buyingId === selectedProd.id
                  ? 'Delivering...'
                  : secQty > 1
                    ? `Buy ${secQty} Units Now`
                    : 'Confirm & Buy Now'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const SectionIcon = getSectionIconComponent(section.icon);
  const hasCustomGradient = Boolean(section.gradientFrom && section.gradientTo);
  const accentColor = section.accentColor || '#0077FF';
  const layoutStyle = section.layoutStyle || 'grid';
  const ctaLabel = section.ctaLabel || 'Buy Now';
  const highlights = Array.isArray(section.highlights) ? section.highlights : [];
  const infoBlocks = Array.isArray(section.infoBlocks) ? section.infoBlocks : [];
  const categories = Array.isArray(section.categories) ? section.categories : [];
  const blockOrder: Array<'hero' | 'notice' | 'categories' | 'products' | 'infoBlocks'> = (() => {
    const allowed: Array<'hero' | 'notice' | 'categories' | 'products' | 'infoBlocks'> = [
      'hero',
      'notice',
      'categories',
      'products',
      'infoBlocks',
    ];
    const incoming = Array.isArray(section.blockOrder) ? section.blockOrder : [];
    const seen = new Set<string>();
    const out: Array<'hero' | 'notice' | 'categories' | 'products' | 'infoBlocks'> = [];
    for (const b of incoming) {
      if (allowed.includes(b) && !seen.has(b)) {
        seen.add(b);
        out.push(b);
      }
    }
    for (const def of allowed) {
      if (!seen.has(def)) out.push(def);
    }
    return out;
  })();
  const hiddenSet = new Set(Array.isArray(section.hiddenBlocks) ? section.hiddenBlocks : []);
  const appCfg = {
    heroStyle: section.appearance?.heroStyle || 'gradient',
    cardAlign: section.appearance?.cardAlign || 'left',
    cardRadius: section.appearance?.cardRadius || 'xl',
    buttonStyle: section.appearance?.buttonStyle || 'solid',
    gridColumns: section.appearance?.gridColumns || 3,
    showHeroBadge: section.appearance?.showHeroBadge !== false,
    showStock: section.appearance?.showStock !== false,
    showHighlights: section.appearance?.showHighlights !== false,
  };
  const cardRadiusClass =
    appCfg.cardRadius === '2xl'
      ? 'rounded-[28px]'
      : appCfg.cardRadius === 'md'
        ? 'rounded-xl'
        : 'rounded-2xl';
  const btnShapeClass =
    appCfg.buttonStyle === 'pill'
      ? 'rounded-full'
      : 'rounded-xl';
  const gridColsClass =
    layoutStyle === 'compact'
      ? appCfg.gridColumns === 2
        ? 'grid grid-cols-2 gap-2.5 sm:gap-3'
        : appCfg.gridColumns === 4
          ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3'
          : 'grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3'
      : appCfg.gridColumns === 2
        ? 'grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4'
        : appCfg.gridColumns === 4
          ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
          : 'grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4';
  const visibleProducts =
    activeCategory === 'All'
      ? section.products
      : (() => {
          const kw = activeCategory.toLowerCase();
          const matched = section.products.filter(
            (p) =>
              p.title.toLowerCase().includes(kw) ||
              (p.shortSpec || '').toLowerCase().includes(kw) ||
              (p.description || '').toLowerCase().includes(kw),
          );
          return matched.length > 0 ? matched : section.products;
        })();

  const renderBlock = (blockKey: 'hero' | 'notice' | 'categories' | 'products' | 'infoBlocks') => {
    if (hiddenSet.has(blockKey)) return null;

    if (blockKey === 'hero') {
      const heroClasses =
        appCfg.heroStyle === 'soft'
          ? 'bg-gradient-to-b from-blue-50 via-sky-50/60 to-white dark:from-blue-950/45 dark:via-slate-900 dark:to-slate-900 border border-blue-200/80 dark:border-blue-800/60 text-slate-900 dark:text-white'
          : appCfg.heroStyle === 'minimal'
            ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white'
            : hasCustomGradient
              ? 'text-white'
              : 'bg-gradient-to-r from-blue-600 via-blue-500 to-sky-500 text-white';
      const isDarkText = appCfg.heroStyle === 'soft' || appCfg.heroStyle === 'minimal';

      return (
        <div
          key="hero"
          className={`${cardRadiusClass} p-5 sm:p-6 shadow-sm space-y-4 ${heroClasses}`}
          style={
            appCfg.heroStyle === 'gradient' && hasCustomGradient
              ? {
                  background: `linear-gradient(135deg, ${section.gradientFrom}, ${section.gradientTo})`,
                }
              : undefined
          }
        >
          <div className={appCfg.cardAlign === 'center' ? 'text-center' : ''}>
            {appCfg.showHeroBadge && (
              <div
                className={`inline-flex items-center gap-2 text-xs uppercase tracking-wider font-bold ${
                  isDarkText ? 'text-blue-600 dark:text-sky-400' : 'text-white/90'
                }`}
              >
                <SectionIcon className="w-4 h-4" />
                <span>{section.heroBadge || 'Featured Section'}</span>
                {section.badgeTag && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                      isDarkText ? 'bg-blue-100 dark:bg-blue-950/70' : 'bg-white/20'
                    }`}
                  >
                    {section.badgeTag}
                  </span>
                )}
              </div>
            )}
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold mt-1">
              {section.name}
            </h1>
            {(section.heroSubtitle || section.description) && (
              <p
                className={`text-sm mt-1 max-w-2xl leading-relaxed ${
                  appCfg.cardAlign === 'center' ? 'mx-auto' : ''
                } ${isDarkText ? 'text-slate-600 dark:text-slate-300' : 'text-white/90'}`}
              >
                {section.heroSubtitle || section.description}
              </p>
            )}
          </div>

          {appCfg.showHighlights && highlights.length > 0 && (
            <div
              className={`grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t ${
                isDarkText ? 'border-slate-200 dark:border-slate-800' : 'border-white/20'
              }`}
            >
              {highlights.map((h, i) => (
                <div
                  key={i}
                  className={`rounded-xl px-3 py-2 ${
                    isDarkText
                      ? 'bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700'
                      : 'bg-white/15 backdrop-blur-xs'
                  }`}
                >
                  <p
                    className={`text-[10px] uppercase tracking-wider font-semibold ${
                      isDarkText ? 'text-slate-500 dark:text-slate-400' : 'text-white/80'
                    }`}
                  >
                    {h.label}
                  </p>
                  <p
                    className={`text-xs sm:text-sm font-extrabold mt-0.5 truncate ${
                      isDarkText ? 'text-slate-900 dark:text-white' : 'text-white'
                    }`}
                  >
                    {h.value}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (blockKey === 'notice' && section.sectionNotice) {
      return (
        <div
          key="notice"
          className={`flex items-start gap-2.5 p-4 ${cardRadiusClass} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-200 shadow-2xs`}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: accentColor }} />
          <p className="leading-relaxed">{section.sectionNotice}</p>
        </div>
      );
    }

    if (blockKey === 'categories' && categories.length > 0) {
      return (
        <div key="categories" className="flex items-center gap-2 overflow-x-auto pb-1">
          {['All', ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3.5 py-1.5 ${btnShapeClass} text-xs font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                activeCategory === cat
                  ? 'text-white border-transparent shadow-2xs'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-400'
              }`}
              style={activeCategory === cat ? { backgroundColor: accentColor } : undefined}
            >
              {cat}
            </button>
          ))}
        </div>
      );
    }

    if (blockKey === 'products') {
      if (visibleProducts.length === 0) {
        return (
          <div
            key="products"
            className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} p-10 text-center text-sm text-slate-500`}
          >
            No active products in this section yet.
          </div>
        );
      }

      if (layoutStyle === 'spotlight') {
        const first = visibleProducts[0];
        const firstFlash = applyFlashSaleDiscount(first.price, catalog?.settings, 'marketplace');
        return (
          <div key="products" className="space-y-4">
            <article
              onClick={() => setSelectedProd(first)}
              className={`interactive-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} overflow-hidden cursor-pointer hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 transition-all grid grid-cols-1 md:grid-cols-12`}
            >
              <div className="md:col-span-5">
                <ProductCoverBanner
                  title={first.title}
                  imageUrl={first.imageUrl}
                  variant="page"
                />
              </div>
              <div
                className={`md:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4 ${
                  appCfg.cardAlign === 'center' ? 'text-center items-center' : ''
                }`}
              >
                <div className="space-y-2.5">
                  <span
                    className="inline-flex items-center px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider text-white"
                    style={{ backgroundColor: accentColor }}
                  >
                    Spotlight{appCfg.showStock ? ` · ${first.stock} left` : ''}
                  </span>
                  <div
                    className={`flex items-center gap-3 ${
                      appCfg.cardAlign === 'center' ? 'justify-center' : ''
                    }`}
                  >
                    <ProductInlineLogo
                      title={first.title}
                      logoUrl={first.logoUrl}
                      bounceLogo={first.bounceLogo}
                      size="md"
                    />
                    <h3 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white leading-tight">
                      {first.title}
                    </h3>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                    {first.description || first.shortSpec}
                  </p>
                </div>
                <div className="w-full pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2">
                    <span
                      className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums"
                      style={{ color: accentColor }}
                    >
                      {formatNaira(firstFlash.finalAmount, symbol)}
                    </span>
                    {firstFlash.active && firstFlash.finalAmount < first.price && (
                      <span className="text-xs line-through text-slate-400 tabular-nums">
                        {formatNaira(first.price, symbol)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={first.stock <= 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedProd(first);
                    }}
                    className={`inline-flex items-center gap-2 px-5 py-2.5 ${btnShapeClass} text-xs sm:text-sm font-bold shadow-xs disabled:opacity-50 cursor-pointer ${
                      appCfg.buttonStyle === 'soft' ? 'bg-blue-50 text-blue-700' : 'text-white'
                    }`}
                    style={
                      appCfg.buttonStyle === 'soft' ? undefined : { backgroundColor: accentColor }
                    }
                  >
                    <Zap className="w-4 h-4" />
                    {ctaLabel}
                  </button>
                </div>
              </div>
            </article>

            {visibleProducts.length > 1 && (
              <div className={gridColsClass}>
                {visibleProducts.slice(1).map((prod) => {
                  const flash = applyFlashSaleDiscount(prod.price, catalog?.settings, 'marketplace');
                  return (
                    <article
                      key={prod.id}
                      onClick={() => setSelectedProd(prod)}
                      className={`interactive-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} overflow-hidden flex flex-col cursor-pointer hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 transition-all ${
                        appCfg.cardAlign === 'center' ? 'text-center' : ''
                      }`}
                    >
                      <ProductCoverBanner
                        title={prod.title}
                        imageUrl={prod.imageUrl}
                        variant="medium"
                        priority
                      />
                      <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
                        <div>
                          {appCfg.showStock && (
                            <p className="text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                              {section.name} · {prod.stock} left
                            </p>
                          )}
                          <div
                            className={`flex items-center gap-2 mt-1 ${
                              appCfg.cardAlign === 'center' ? 'justify-center' : ''
                            }`}
                          >
                            <ProductInlineLogo
                              title={prod.title}
                              logoUrl={prod.logoUrl}
                              bounceLogo={prod.bounceLogo}
                            />
                            <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-white min-w-0 line-clamp-2">
                              {prod.title}
                            </h3>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-1">
                            {prod.shortSpec}
                          </p>
                        </div>
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span
                            className="font-display text-sm sm:text-base font-extrabold tabular-nums"
                            style={{ color: accentColor }}
                          >
                            {formatNaira(flash.finalAmount, symbol)}
                          </span>
                          <button
                            type="button"
                            disabled={prod.stock <= 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedProd(prod);
                            }}
                            className={`px-2.5 py-1 ${btnShapeClass} text-[10px] font-bold shrink-0 cursor-pointer disabled:opacity-40 ${
                              appCfg.buttonStyle === 'soft'
                                ? 'bg-blue-50 text-blue-700'
                                : 'text-white'
                            }`}
                            style={
                              appCfg.buttonStyle === 'soft'
                                ? undefined
                                : { backgroundColor: accentColor }
                            }
                          >
                            {ctaLabel}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      if (layoutStyle === 'list') {
        return (
          <div key="products" className="space-y-3">
            {visibleProducts.map((prod) => {
              const flash = applyFlashSaleDiscount(prod.price, catalog?.settings, 'marketplace');
              return (
                <article
                  key={prod.id}
                  onClick={() => setSelectedProd(prod)}
                  className={`interactive-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 transition-all`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <ProductInlineLogo
                      title={prod.title}
                      logoUrl={prod.logoUrl}
                      bounceLogo={prod.bounceLogo}
                      size="md"
                    />
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          {prod.title}
                        </h3>
                        {appCfg.showStock && (
                          <span className="text-[10px] font-bold uppercase text-slate-400">
                            {prod.stock} left
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                        {prod.description || prod.shortSpec}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className="font-display text-lg font-extrabold tabular-nums"
                        style={{ color: accentColor }}
                      >
                        {formatNaira(flash.finalAmount, symbol)}
                      </span>
                      {flash.active && flash.finalAmount < prod.price && (
                        <span className="text-[11px] line-through text-slate-400 tabular-nums">
                          {formatNaira(prod.price, symbol)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={prod.stock <= 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedProd(prod);
                      }}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 ${btnShapeClass} text-xs font-bold cursor-pointer disabled:opacity-40 ${
                        appCfg.buttonStyle === 'soft' ? 'bg-blue-50 text-blue-700' : 'text-white'
                      }`}
                      style={
                        appCfg.buttonStyle === 'soft' ? undefined : { backgroundColor: accentColor }
                      }
                    >
                      <Zap className="w-3.5 h-3.5" />
                      {ctaLabel}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        );
      }

      return (
        <div key="products" className={gridColsClass}>
          {visibleProducts.map((prod) => {
            const flash = applyFlashSaleDiscount(prod.price, catalog?.settings, 'marketplace');
            return (
              <article
                key={prod.id}
                onClick={() => setSelectedProd(prod)}
                className={`interactive-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} overflow-hidden flex flex-col cursor-pointer hover:shadow-md hover:border-blue-300 dark:hover:border-blue-700 transition-all ${
                  appCfg.cardAlign === 'center' ? 'text-center' : ''
                }`}
              >
                {layoutStyle !== 'compact' && (
                  <ProductCoverBanner
                    title={prod.title}
                    imageUrl={prod.imageUrl}
                    variant="medium"
                  />
                )}
                <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
                  <div>
                    {appCfg.showStock && (
                      <p className="text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                        {section.name} · {prod.stock} left
                      </p>
                    )}
                    <div
                      className={`flex items-center gap-2 mt-1 ${
                        appCfg.cardAlign === 'center' ? 'justify-center' : ''
                      }`}
                    >
                      <ProductInlineLogo
                        title={prod.title}
                        logoUrl={prod.logoUrl}
                        bounceLogo={prod.bounceLogo}
                      />
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-white min-w-0 line-clamp-2">
                        {prod.title}
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-1">
                      {prod.shortSpec}
                    </p>
                  </div>
                  <div
                    className={`pt-2 border-t border-slate-100 dark:border-slate-800 flex gap-2 ${
                      appCfg.cardAlign === 'center'
                        ? 'flex-col items-center'
                        : 'items-center justify-between'
                    }`}
                  >
                    <div className="flex items-baseline gap-1 flex-wrap min-w-0">
                      <span
                        className="font-display text-sm sm:text-base font-extrabold tabular-nums"
                        style={{ color: accentColor }}
                      >
                        {formatNaira(flash.finalAmount, symbol)}
                      </span>
                      {flash.active && flash.finalAmount < prod.price && (
                        <span className="text-[10px] line-through text-slate-400 tabular-nums">
                          {formatNaira(prod.price, symbol)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={prod.stock <= 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedProd(prod);
                      }}
                      className={`${
                        appCfg.cardAlign === 'center' ? 'w-full py-2' : 'px-2.5 h-8'
                      } ${btnShapeClass} flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer text-[11px] font-bold ${
                        appCfg.buttonStyle === 'soft'
                          ? 'bg-sky-100 hover:bg-blue-600 text-blue-600 hover:text-white'
                          : 'text-white hover:opacity-90'
                      }`}
                      style={
                        appCfg.buttonStyle === 'soft' ? undefined : { backgroundColor: accentColor }
                      }
                    >
                      <Zap className="w-3.5 h-3.5" />
                      {(layoutStyle === 'compact' || appCfg.cardAlign === 'center') && (
                        <span>{ctaLabel}</span>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      );
    }

    if (blockKey === 'infoBlocks' && infoBlocks.length > 0) {
      return (
        <div key="infoBlocks" className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
          {infoBlocks.map((block, i) => (
            <div
              key={i}
              className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} p-4 sm:p-5 space-y-1.5 shadow-2xs`}
            >
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                {block.title}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {block.body}
              </p>
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  return <div className="space-y-6">{blockOrder.map((bk) => renderBlock(bk))}</div>;
}
