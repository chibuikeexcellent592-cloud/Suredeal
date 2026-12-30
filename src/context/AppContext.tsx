import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, getStoredToken, resolveApiUrl, setStoredToken } from '../lib/api';
import {
  applyCachedPalette,
  applyWebsitePalette,
  setCachedSiteLogo,
} from '../lib/themeColor';
import type { PublicCatalogResponse, PublicUser } from '../types';
import { clearWelcomeModalSeen } from '../components/WelcomeAnnouncementModal';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  text: string;
  kind: ToastKind;
}

export interface SignupResult {
  user?: PublicUser;
  requiresVerification?: boolean;
  email?: string;
  sessionId?: string;
  expiresAt?: number;
  cooldownSeconds?: number;
  mailSent?: boolean;
  message?: string;
}

export interface ImpersonationSessionInfo {
  backupToken: string;
  adminName: string;
  adminEmail: string;
  targetName: string;
}

interface AppContextValue {
  user: PublicUser | null;
  authLoading: boolean;
  catalog: PublicCatalogResponse | null;
  catalogLoading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (next: 'light' | 'dark') => void;
  toasts: ToastMessage[];
  notify: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: string) => void;
  login: (email: string, password: string) => Promise<PublicUser>;
  signup: (
    name: string,
    email: string,
    password: string,
    referralCode?: string,
  ) => Promise<SignupResult>;
  verifySignupCode: (email: string, code: string, sessionId: string) => Promise<PublicUser>;
  resendSignupCode: (
    email: string,
    sessionId: string,
  ) => Promise<{
    ok: boolean;
    mailSent?: boolean;
    expiresAt?: number;
    cooldownSeconds?: number;
    message?: string;
    error?: string;
  }>;
  googleAuth: (credential: string, referralCode?: string) => Promise<PublicUser>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  refreshCatalog: () => Promise<void>;
  checkMaintenanceStatus: () => Promise<{
    maintenanceMode: boolean;
    maintenanceHeadline?: string;
    maintenanceMessage?: string;
    error?: string;
  }>;
  updateLocalBalance: (nextBalance: number) => void;
  impersonatingFromAdmin: { adminName: string; adminEmail: string; targetName: string } | null;
  startImpersonatingUser: (userId: string) => Promise<PublicUser>;
  exitImpersonation: () => Promise<void>;
  legalModalTab: 'terms' | 'privacy' | null;
  openLegal: (tab: 'terms' | 'privacy') => void;
  closeLegal: () => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

const THEME_KEY = 'suredeal_theme';
const PUBLIC_CATALOG_CACHE_KEY = 'suredeal_public_catalog_cache_v1';

const preloadedImageUrls = new Set<string>();

export function preloadCatalogImages(data: PublicCatalogResponse | null): void {
  if (typeof window === 'undefined' || !data) return;
  const urls: string[] = [];
  for (const item of data.marketplaceListings || []) {
    if (item.imageUrl) urls.push(item.imageUrl);
    if (item.logoUrl) urls.push(item.logoUrl);
  }
  for (const sec of data.customSections || []) {
    for (const prod of sec.products || []) {
      if (prod.imageUrl) urls.push(prod.imageUrl);
      if (prod.logoUrl) urls.push(prod.logoUrl);
    }
  }
  for (const banner of data.settings?.dashboardBanners || []) {
    if (banner.imageUrl) urls.push(banner.imageUrl);
  }
  if (data.settings?.siteLogoUrl) urls.push(data.settings.siteLogoUrl);

  for (const raw of urls) {
    const resolved = raw.startsWith('data:') ? raw : resolveApiUrl(raw);
    if (!resolved || preloadedImageUrls.has(resolved)) continue;
    preloadedImageUrls.add(resolved);
    const img = new Image();
    img.decoding = 'async';
    img.src = resolved;
  }
}

function readCachedCatalog(): PublicCatalogResponse | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicCatalogResponse;
    if (parsed && typeof parsed === 'object' && parsed.settings && typeof parsed.settings === 'object') {
      applyWebsitePalette(parsed.settings);
      setCachedSiteLogo(parsed.settings.siteLogoUrl || '');
      preloadCatalogImages(parsed);
      return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function writeCachedCatalog(data: PublicCatalogResponse): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUBLIC_CATALOG_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Fallback if oversized data URL images exceed localStorage quota: strip large base64 images
    try {
      const stripDataUrl = (u?: string) => (u && u.startsWith('data:') && u.length > 4096 ? '' : u || '');
      const slim: PublicCatalogResponse = {
        ...data,
        settings: {
          ...data.settings,
          siteLogoUrl: stripDataUrl(data.settings.siteLogoUrl),
          dashboardBanners: (data.settings.dashboardBanners || []).map((b) => ({
            ...b,
            imageUrl: stripDataUrl(b.imageUrl),
          })),
          landingShowcaseCards: (data.settings.landingShowcaseCards || []).map((c) => ({
            ...c,
            imageUrl: stripDataUrl(c.imageUrl),
          })),
        },
        marketplaceListings: (data.marketplaceListings || []).map((l) => ({
          ...l,
          imageUrl: stripDataUrl(l.imageUrl),
          logoUrl: stripDataUrl(l.logoUrl),
        })),
        customSections: (data.customSections || []).map((s) => ({
          ...s,
          products: (s.products || []).map((p) => ({
            ...p,
            imageUrl: stripDataUrl(p.imageUrl),
            logoUrl: stripDataUrl(p.logoUrl),
          })),
        })),
      };
      window.localStorage.setItem(PUBLIC_CATALOG_CACHE_KEY, JSON.stringify(slim));
    } catch {
      // ignore storage quota errors
    }
  }
}

applyCachedPalette();

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [catalog, setCatalog] = useState<PublicCatalogResponse | null>(() => readCachedCatalog());
  const [catalogLoading, setCatalogLoading] = useState(() => !readCachedCatalog());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [impersonationMeta, setImpersonationMeta] = useState<ImpersonationSessionInfo | null>(null);
  const [legalModalTab, setLegalModalTab] = useState<'terms' | 'privacy' | null>(null);
  const openLegal = useCallback((tab: 'terms' | 'privacy') => setLegalModalTab(tab), []);
  const closeLegal = useCallback(() => setLegalModalTab(null), []);
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const setTheme = useCallback((next: 'light' | 'dark') => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((text: string, kind: ToastKind = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, text, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const prevMaintenanceRef = useRef<boolean | undefined>(undefined);
  const lastMaintenanceSyncRef = useRef<number>(0);

  const refreshCatalog = useCallback(async () => {
    try {
      const data = await apiFetch<PublicCatalogResponse>('/api/public/catalog');
      if (data && typeof data === 'object' && data.settings && typeof data.settings === 'object') {
        setCatalog(data);
        applyWebsitePalette(data.settings);
        setCachedSiteLogo(data.settings.siteLogoUrl || '');
        writeCachedCatalog(data);
        preloadCatalogImages(data);
      }
    } catch (err) {
      console.error('Failed to load catalog:', err);
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setAuthLoading(false);
      return;
    }
    try {
      const res = await apiFetch<{ user: PublicUser; maintenanceMode?: boolean }>('/api/auth/me');
      if (res && typeof res === 'object' && res.user) {
        setUser(res.user);
      } else {
        setStoredToken('');
        setUser(null);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setStoredToken('');
        setUser(null);
      }
      // On 503 or network hiccup, avoid triggering another loop; periodic sync/Check Again handles it
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const checkMaintenanceStatus = useCallback(async () => {
    try {
      const status = await apiFetch<{
        maintenanceMode: boolean;
        maintenanceHeadline: string;
        maintenanceMessage: string;
        siteName?: string;
        siteLogoUrl?: string;
        siteNameColorMode?: 'solid' | 'split' | 'gradient';
        siteNameColor1?: string;
        siteNameColor2?: string;
        siteNameSplitRule?: 'words' | 'sure_prefix';
        siteNameThemeTarget?: 'first' | 'second' | 'both' | 'custom';
        siteNameAutoTheme?: boolean;
        seasonalTheme?:
          | 'none'
          | 'christmas'
          | 'new_year'
          | 'valentine'
          | 'ramadan_eid'
          | 'black_friday'
          | 'easter'
          | 'custom';
        seasonalBannerEnabled?: boolean;
        seasonalHeadline?: string;
        seasonalEffectsEnabled?: boolean;
        seasonalCustomEmoji?: string;
        seasonalCustomColor?: string;
        supportEmail?: string;
        supportWhatsapp?: string;
      }>('/api/public/maintenance-status');

      if (typeof status.siteLogoUrl === 'string') {
        setCachedSiteLogo(status.siteLogoUrl);
      }

      setCatalog((prev) =>
        prev
          ? {
              ...prev,
              settings: {
                ...prev.settings,
                siteName: status.siteName ?? prev.settings.siteName,
                siteLogoUrl:
                  typeof status.siteLogoUrl === 'string'
                    ? status.siteLogoUrl
                    : prev.settings.siteLogoUrl,
                siteNameColorMode: status.siteNameColorMode ?? prev.settings.siteNameColorMode,
                siteNameColor1: status.siteNameColor1 ?? prev.settings.siteNameColor1,
                siteNameColor2: status.siteNameColor2 ?? prev.settings.siteNameColor2,
                siteNameSplitRule: status.siteNameSplitRule ?? prev.settings.siteNameSplitRule,
                siteNameThemeTarget:
                  status.siteNameThemeTarget ?? prev.settings.siteNameThemeTarget,
                siteNameAutoTheme: status.siteNameAutoTheme ?? prev.settings.siteNameAutoTheme,
                seasonalTheme: status.seasonalTheme ?? prev.settings.seasonalTheme,
                seasonalBannerEnabled:
                  status.seasonalBannerEnabled ?? prev.settings.seasonalBannerEnabled,
                seasonalHeadline: status.seasonalHeadline ?? prev.settings.seasonalHeadline,
                seasonalEffectsEnabled:
                  status.seasonalEffectsEnabled ?? prev.settings.seasonalEffectsEnabled,
                seasonalCustomEmoji:
                  status.seasonalCustomEmoji ?? prev.settings.seasonalCustomEmoji,
                seasonalCustomColor:
                  status.seasonalCustomColor ?? prev.settings.seasonalCustomColor,
                maintenanceMode: Boolean(status.maintenanceMode),
                maintenanceHeadline:
                  status.maintenanceHeadline ?? prev.settings.maintenanceHeadline,
                maintenanceMessage: status.maintenanceMessage ?? prev.settings.maintenanceMessage,
              },
            }
          : prev,
      );

      if (!status.maintenanceMode) {
        await Promise.all([refreshCatalog(), refreshUser()]);
      }

      return {
        maintenanceMode: Boolean(status.maintenanceMode),
        maintenanceHeadline: status.maintenanceHeadline,
        maintenanceMessage: status.maintenanceMessage,
      };
    } catch (err) {
      return {
        maintenanceMode: true,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to reach server right now. Please try again in a moment.',
      };
    }
  }, [refreshCatalog, refreshUser]);

  useEffect(() => {
    void refreshCatalog();
    void refreshUser();

    const intervalId = window.setInterval(() => {
      void refreshCatalog();
    }, 20_000);

    const onFocus = () => {
      void refreshCatalog();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshCatalog();
      }
    };
    const onMaintenanceEvent = () => {
      const now = Date.now();
      if (now - lastMaintenanceSyncRef.current < 3000) return;
      lastMaintenanceSyncRef.current = now;
      void checkMaintenanceStatus();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('suredeal:maintenance', onMaintenanceEvent);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('suredeal:maintenance', onMaintenanceEvent);
    };
  }, [refreshCatalog, refreshUser, checkMaintenanceStatus]);

  useEffect(() => {
    const isMaint = catalog?.settings?.maintenanceMode;
    if (prevMaintenanceRef.current === true && isMaint === false && getStoredToken()) {
      void refreshUser();
    }
    prevMaintenanceRef.current = isMaint;
  }, [catalog?.settings?.maintenanceMode, refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    clearWelcomeModalSeen();
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(
    async (name: string, email: string, password: string, referralCode?: string) => {
      const res = await apiFetch<{
        token?: string;
        user?: PublicUser;
        requiresVerification?: boolean;
        email?: string;
        sessionId?: string;
        expiresAt?: number;
        cooldownSeconds?: number;
        mailSent?: boolean;
        message?: string;
      }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, referralCode }),
      });
      if (res.token && res.user) {
        clearWelcomeModalSeen();
        setStoredToken(res.token);
        setUser(res.user);
        return { user: res.user };
      }
      return {
        requiresVerification: Boolean(res.requiresVerification),
        email: res.email || email,
        sessionId: res.sessionId,
        expiresAt: res.expiresAt,
        cooldownSeconds: res.cooldownSeconds,
        mailSent: res.mailSent,
        message: res.message,
      };
    },
    [],
  );

  const verifySignupCode = useCallback(
    async (email: string, code: string, sessionId: string) => {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/signup/verify', {
        method: 'POST',
        body: JSON.stringify({ email, code, sessionId }),
      });
      clearWelcomeModalSeen();
      setStoredToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const resendSignupCode = useCallback(async (email: string, sessionId: string) => {
    return apiFetch<{
      ok: boolean;
      mailSent?: boolean;
      expiresAt?: number;
      cooldownSeconds?: number;
      message?: string;
      error?: string;
    }>('/api/auth/signup/resend', {
      method: 'POST',
      body: JSON.stringify({ email, sessionId }),
    });
  }, []);

  const googleAuth = useCallback(async (credential: string, referralCode?: string) => {
    const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential, referralCode }),
    });
    clearWelcomeModalSeen();
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    clearWelcomeModalSeen();
    setImpersonationMeta(null);
    setStoredToken('');
    setUser(null);
  }, []);

  const updateLocalBalance = useCallback((nextBalance: number) => {
    setUser((prev) => (prev ? { ...prev, balance: nextBalance } : prev));
  }, []);

  const startImpersonatingUser = useCallback(
    async (userId: string) => {
      const currentToken = getStoredToken();
      if (!currentToken || !user || user.role !== 'admin') {
        throw new Error('Team session is required to open a live user account.');
      }
      const res = await apiFetch<{ token: string; user: PublicUser }>(
        `/api/admin/users/${encodeURIComponent(userId)}/impersonate`,
        { method: 'POST' },
      );
      setImpersonationMeta((prev) => ({
        backupToken: prev?.backupToken || currentToken,
        adminName: prev?.adminName || user.name,
        adminEmail: prev?.adminEmail || user.email,
        targetName: res.user.name,
      }));
      setStoredToken(res.token);
      setUser(res.user);
      await refreshCatalog();
      return res.user;
    },
    [user, refreshCatalog],
  );

  const exitImpersonation = useCallback(async () => {
    const backup = impersonationMeta?.backupToken;
    setImpersonationMeta(null);
    if (backup) {
      setStoredToken(backup);
      await Promise.all([refreshUser(), refreshCatalog()]);
    }
  }, [impersonationMeta, refreshUser, refreshCatalog]);

  const impersonatingFromAdmin = impersonationMeta
    ? {
        adminName: impersonationMeta.adminName,
        adminEmail: impersonationMeta.adminEmail,
        targetName: impersonationMeta.targetName,
      }
    : null;

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        catalog,
        catalogLoading,
        theme,
        toggleTheme,
        setTheme,
        toasts,
        notify,
        dismissToast,
        login,
        signup,
        verifySignupCode,
        resendSignupCode,
        googleAuth,
        logout,
        refreshUser,
        refreshCatalog,
        checkMaintenanceStatus,
        updateLocalBalance,
        impersonatingFromAdmin,
        startImpersonatingUser,
        exitImpersonation,
        legalModalTab,
        openLegal,
        closeLegal,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
