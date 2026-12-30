import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { AdminPage } from './components/AdminPage';
import { AuthView } from './components/AuthView';
import { FloatingWhatsAppButton } from './components/FloatingWhatsAppButton';
import { LandingPage } from './components/LandingPage';
import { LegalPage } from './components/LegalPage';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { SeasonalOverlay } from './components/SeasonalEffects';
import { ToastContainer } from './components/ToastContainer';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import { AppProvider, useApp } from './context/AppContext';
import { resolveApiUrl } from './lib/api';
import { getCachedSiteLogo } from './lib/themeColor';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-[var(--site-bg)] text-slate-900 dark:text-slate-100">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-sm">
            <h1 className="font-display text-xl font-bold">SureDeal Store</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Something went wrong while rendering the page.
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type AppView = 'landing' | 'auth' | 'workspace' | 'admin' | 'terms' | 'privacy';

function readInitialView(): AppView {
  try {
    const pathname = window.location.pathname.toLowerCase();
    if (pathname === '/terms' || pathname === '/terms-of-service') return 'terms';
    if (pathname === '/privacy' || pathname === '/privacy-policy') return 'privacy';
    const params = new URLSearchParams(window.location.search);
    const urlView = (params.get('view') || '').trim();
    if (urlView === 'terms' || urlView === 'privacy') return urlView;
    if (params.get('paymonetra_ref') || params.get('tab')) return 'workspace';
    if (params.get('adminTab')) return 'admin';
    if (urlView === 'workspace' || urlView === 'admin' || urlView === 'auth' || urlView === 'landing') {
      return urlView;
    }
    const saved = window.localStorage.getItem('suredeal_last_view');
    if (saved === 'workspace' || saved === 'admin' || saved === 'landing') {
      return saved;
    }
  } catch {
    // ignore storage/URL errors
  }
  return 'landing';
}

function AppRouter() {
  const {
    user,
    authLoading,
    catalog,
    catalogLoading,
    impersonatingFromAdmin,
    exitImpersonation,
    legalModalTab,
    closeLegal,
  } = useApp();
  const [view, setView] = useState<AppView>(() => readInitialView());
  const [returnView, setReturnView] = useState<AppView>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [previewMaintenance, setPreviewMaintenance] = useState(false);

  // Redirect any openLegal('terms' | 'privacy') call directly to the dedicated full LegalPage
  useEffect(() => {
    if (!legalModalTab) return;
    if (view !== 'terms' && view !== 'privacy') {
      setReturnView(view);
    }
    setView(legalModalTab);
    closeLegal();
    try {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
  }, [legalModalTab, view, closeLegal]);

  useEffect(() => {
    try {
      if (view === 'landing' || view === 'workspace' || view === 'admin') {
        window.localStorage.setItem('suredeal_last_view', view);
      }
      const url = new URL(window.location.href);
      if (view === 'landing') {
        url.searchParams.delete('view');
        url.searchParams.delete('tab');
        url.searchParams.delete('adminTab');
      } else {
        url.searchParams.set('view', view);
        if (view !== 'admin') url.searchParams.delete('adminTab');
        if (view !== 'workspace') url.searchParams.delete('tab');
      }
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore history/storage errors
    }
  }, [view]);

  useEffect(() => {
    const name = catalog?.settings?.siteName || 'SureDeal Store';
    const tag = catalog?.settings?.siteTagline || 'Digital solutions for every market';
    const fullTitle = `${name} — ${tag}`;
    const desc = `${name}: Instant virtual SMS verification numbers, automated social media boosting campaigns, and a verified digital asset marketplace.`;
    document.title = fullTitle;

    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="application-name"]', name);
    setMeta('meta[name="apple-mobile-web-app-title"]', name);
    setMeta('meta[property="og:site_name"]', name);
    setMeta('meta[property="og:title"]', fullTitle);
    setMeta('meta[property="og:description"]', desc);
    setMeta('meta[name="twitter:title"]', fullTitle);
    setMeta('meta[name="twitter:description"]', desc);
    setMeta('meta[name="description"]', desc);
  }, [catalog?.settings?.siteName, catalog?.settings?.siteTagline]);

  useEffect(() => {
    const rawLogo =
      catalog?.settings?.siteLogoUrl !== undefined
        ? catalog.settings.siteLogoUrl.trim()
        : getCachedSiteLogo().trim();
    const existing = document.getElementById('dynamic-site-favicon') as HTMLLinkElement | null;
    if (rawLogo) {
      const link = existing || document.createElement('link');
      link.id = 'dynamic-site-favicon';
      link.rel = 'icon';
      link.href = resolveApiUrl(rawLogo);
      if (!existing) {
        document.head.appendChild(link);
      }
    } else if (existing) {
      existing.remove();
    }
  }, [catalog?.settings?.siteLogoUrl]);

  useEffect(() => {
    try {
      const lastPing = Number(sessionStorage.getItem('sd_visit_last_at') || '0');
      const now = Date.now();
      if (now - lastPing < 5 * 60 * 1000) return;

      let visitorId = sessionStorage.getItem('sd_visitor_id') || '';
      if (!visitorId) {
        visitorId = `vis_${now}_${Math.random().toString(36).slice(2, 8)}`;
        sessionStorage.setItem('sd_visitor_id', visitorId);
      }
      sessionStorage.setItem('sd_visit_last_at', String(now));

      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const device = /mobile|iphone|android|ipad/i.test(ua) ? 'Mobile Browser' : 'Desktop Browser';

      void fetch(resolveApiUrl('/api/public/visit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          path: typeof window !== 'undefined' ? window.location.pathname : '/',
          device,
          referrer: typeof document !== 'undefined' ? document.referrer : '',
        }),
      }).catch(() => {});
    } catch {
      // ignore storage or network failure
    }
  }, []);

  const isMaintenanceLocked =
    Boolean(catalog?.settings?.maintenanceMode) &&
    user?.role !== 'admin' &&
    !impersonatingFromAdmin;

  useEffect(() => {
    if (authLoading) return;
    if (!user && (view === 'workspace' || view === 'admin')) {
      try {
        window.localStorage.removeItem('suredeal_workspace_tab');
        window.localStorage.removeItem('suredeal_admin_tab');
      } catch {
        // ignore storage errors
      }
      setView('landing');
      return;
    }
    if (user && view === 'auth') {
      if (isMaintenanceLocked) {
        setView('landing');
      } else if (user.role === 'admin' && catalog?.settings?.maintenanceMode) {
        setView('admin');
      } else {
        setView('workspace');
      }
    }
  }, [authLoading, user, view, isMaintenanceLocked, catalog?.settings?.maintenanceMode]);

  useEffect(() => {
    if (authLoading) return;
    if (impersonatingFromAdmin && view === 'admin') {
      setView('workspace');
    } else if (view === 'admin' && user && user.role !== 'admin') {
      setView('workspace');
    }
  }, [authLoading, view, user, impersonatingFromAdmin]);

  useEffect(() => {
    if (user?.role !== 'admin' && previewMaintenance) {
      setPreviewMaintenance(false);
    }
  }, [user?.role, previewMaintenance]);

  if (authLoading || (!catalog && catalogLoading)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--site-bg)] text-sm text-slate-500">
        Loading {catalog?.settings?.siteName || 'SureDeal Store'}...
      </div>
    );
  }

  const showMaintenanceScreen =
    (isMaintenanceLocked || (user?.role === 'admin' && previewMaintenance)) &&
    view !== 'auth' &&
    view !== 'terms' &&
    view !== 'privacy';

  const handleReturnToOverwatch = async () => {
    if (impersonatingFromAdmin) {
      await exitImpersonation();
    }
    setView('admin');
  };

  return (
    <>
      {view === 'terms' || view === 'privacy' ? (
        <LegalPage
          activeTab={view}
          onSwitchTab={(next) => {
            setView(next);
            try {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch {
              window.scrollTo(0, 0);
            }
          }}
          onBack={() => {
            const target =
              returnView === 'workspace' && user
                ? 'workspace'
                : returnView === 'admin' && user?.role === 'admin'
                  ? 'admin'
                  : returnView === 'auth'
                    ? 'auth'
                    : user
                      ? 'workspace'
                      : 'landing';
            setView(target);
          }}
        />
      ) : showMaintenanceScreen ? (
        <MaintenanceScreen
          isPreview={user?.role === 'admin' && previewMaintenance}
          onExitPreview={() => setPreviewMaintenance(false)}
          onAdminSignIn={() => {
            setPreviewMaintenance(false);
            setAuthMode('login');
            setView('auth');
          }}
        />
      ) : isMaintenanceLocked ? (
        <AuthView
          initialMode="login"
          onBack={() => setView('landing')}
          onSuccess={(loggedUser) =>
            setView(loggedUser.role === 'admin' ? 'admin' : 'landing')
          }
        />
      ) : view === 'admin' && user?.role === 'admin' ? (
        <AdminPage
          onBackHome={() => setView('landing')}
          onOpenWorkspace={() => setView('workspace')}
          onPreviewMaintenance={() => setPreviewMaintenance(true)}
        />
      ) : view === 'workspace' && user ? (
        <WorkspaceLayout
          onBackHome={() => setView('landing')}
          onOpenAdmin={
            user.role === 'admin' || impersonatingFromAdmin
              ? () => {
                  void handleReturnToOverwatch();
                }
              : undefined
          }
        />
      ) : view === 'auth' ? (
        <AuthView
          initialMode={authMode}
          onBack={() => setView('landing')}
          onSuccess={(loggedUser) =>
            setView(loggedUser.role === 'admin' ? 'admin' : 'workspace')
          }
        />
      ) : (
        <LandingPage
          onNavigateAuth={(mode) => {
            setAuthMode(mode);
            setView('auth');
          }}
          onEnterWorkspace={() => {
            if (user) {
              setView('workspace');
            } else {
              setAuthMode('login');
              setView('auth');
            }
          }}
          onOpenAdmin={user?.role === 'admin' ? () => setView('admin') : undefined}
          onPreviewMaintenance={() => setPreviewMaintenance(true)}
        />
      )}
      {!showMaintenanceScreen && view !== 'terms' && view !== 'privacy' && <SeasonalOverlay />}
      {view !== 'admin' && view !== 'terms' && view !== 'privacy' && !showMaintenanceScreen && (
        <FloatingWhatsAppButton />
      )}
      <ToastContainer />
    </>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </AppErrorBoundary>
  );
}
