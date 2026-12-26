import { useEffect, useRef, useState } from 'react';
import { Copy, Megaphone, Send, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { copyText } from '../lib/api';

export const WELCOME_MODAL_DISMISSED_KEY = 'suredeal_welcome_modal_seen';

export function clearWelcomeModalSeen(): void {
  try {
    sessionStorage.removeItem(WELCOME_MODAL_DISMISSED_KEY);
  } catch {
    // ignore storage errors
  }
}

interface WelcomeAnnouncementModalProps {
  forceOpen?: boolean;
  onForceClose?: () => void;
}

export function WelcomeAnnouncementModal({
  forceOpen = false,
  onForceClose,
}: WelcomeAnnouncementModalProps) {
  const { user, catalog, notify, impersonatingFromAdmin } = useApp();
  const [open, setOpen] = useState(false);
  const leftAtRef = useRef<number | null>(null);

  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const enabled = settings?.welcomeModalEnabled !== false;

  const badge = settings?.welcomeModalBadge?.trim() || 'ANNOUNCEMENT';
  const title = settings?.welcomeModalTitle?.trim() || `Welcome to ${siteName}`;
  const message =
    settings?.welcomeModalMessage?.trim() ||
    'Every purchase is paid straight from your wallet and delivered instantly. Fund your wallet, buy in one tap, and your credentials appear in your Vault immediately.';
  const primaryLabel = settings?.welcomeModalPrimaryLabel?.trim() || 'Join Community';
  const copyLabel = settings?.welcomeModalCopyLabel?.trim() || 'Copy Link';
  const dismissLabel = settings?.welcomeModalDismissLabel?.trim() || 'Got it';

  const whatsappDisplay =
    settings?.supportWhatsapp || settings?.adminNotifyPhone || '+2347031537390';
  const whatsappDigits = whatsappDisplay.replace(/[^\d]/g, '') || '2347031537390';
  const fallbackUrl = `https://wa.me/${whatsappDigits}`;
  const rawLink = (
    settings?.welcomeModalUrl?.trim() ||
    settings?.communityChannelUrl?.trim() ||
    fallbackUrl
  ).trim();
  const targetUrl = /^https?:\/\//i.test(rawLink) ? rawLink : fallbackUrl;

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
      return;
    }
    if (!user || !enabled || impersonatingFromAdmin) {
      setOpen(false);
      return;
    }
    try {
      const seenFor = sessionStorage.getItem(WELCOME_MODAL_DISMISSED_KEY);
      if (seenFor !== user.id) {
        setOpen(true);
      }
    } catch {
      setOpen(true);
    }
  }, [user, enabled, impersonatingFromAdmin, forceOpen]);

  // Also reopen once whenever the user leaves the tab/app and returns
  useEffect(() => {
    if (forceOpen || !user || !enabled || impersonatingFromAdmin) return;
    const markLeft = () => {
      leftAtRef.current = Date.now();
    };
    const handleReturn = () => {
      if (leftAtRef.current && Date.now() - leftAtRef.current >= 3000) {
        leftAtRef.current = null;
        clearWelcomeModalSeen();
        setOpen(true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        markLeft();
      } else if (document.visibilityState === 'visible') {
        handleReturn();
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        clearWelcomeModalSeen();
        setOpen(true);
      } else {
        handleReturn();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', markLeft);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', markLeft);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [user, enabled, impersonatingFromAdmin, forceOpen]);

  const handleClose = () => {
    setOpen(false);
    if (forceOpen && onForceClose) {
      onForceClose();
      return;
    }
    if (user) {
      try {
        sessionStorage.setItem(WELCOME_MODAL_DISMISSED_KEY, user.id);
      } catch {
        // ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="animate-modal-pop relative w-full max-w-sm sm:max-w-[400px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[28px] p-6 sm:p-8 shadow-2xl text-center space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Close announcement"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center space-y-3.5 pt-1">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <Megaphone className="w-6 h-6" />
          </div>

          <p className="text-[11px] font-extrabold tracking-[0.18em] uppercase text-blue-600 dark:text-blue-400">
            {badge}
          </p>

          <h2 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white leading-tight">
            {title}
          </h2>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line max-w-[32ch]">
            {message}
          </p>
        </div>

        <div className="space-y-3 pt-1">
          <a
            href={targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleClose}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-md shadow-blue-600/25 transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>{primaryLabel}</span>
          </a>

          <button
            type="button"
            onClick={async () => {
              const copied = await copyText(targetUrl);
              notify(
                copied ? 'Community link copied!' : 'Could not copy link automatically',
                copied ? 'success' : 'error',
              );
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-white text-sm font-bold transition-colors cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>{copyLabel}</span>
          </button>

          <button
            type="button"
            onClick={handleClose}
            className="w-full py-2 text-sm font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors cursor-pointer"
          >
            {dismissLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
