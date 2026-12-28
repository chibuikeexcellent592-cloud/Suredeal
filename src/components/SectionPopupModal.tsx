import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Gift,
  Info,
  Megaphone,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { CustomPopupIconKey, CustomSectionPopup } from '../types';
import { isSafePinUrl, matchesSectionTarget } from '../../shared/popupsAndTexts';

function getPopupIcon(icon?: CustomPopupIconKey) {
  switch (icon) {
    case 'warning':
      return AlertTriangle;
    case 'message':
      return MessageCircle;
    case 'send':
      return Send;
    case 'sparkles':
      return Sparkles;
    case 'bell':
      return Bell;
    case 'shield':
      return ShieldCheck;
    case 'gift':
      return Gift;
    case 'info':
      return Info;
    case 'megaphone':
    default:
      return Megaphone;
  }
}

function getStorageKey(popup: CustomSectionPopup): string {
  const stamp = popup.updatedAt || 'v1';
  return `sd_custom_popup_${popup.id}_${stamp}`;
}

function isPopupSuppressed(popup: CustomSectionPopup): boolean {
  if (popup.frequency === 'always') return false;
  const key = getStorageKey(popup);
  try {
    if (popup.frequency === 'dismiss') {
      return window.localStorage.getItem(key) === '1';
    }
    if (popup.frequency === 'session') {
      return window.sessionStorage.getItem(key) === '1';
    }
  } catch {
    return false;
  }
  return false;
}

function markPopupSuppressed(popup: CustomSectionPopup, forcePermanent = false): void {
  const key = getStorageKey(popup);
  try {
    if (forcePermanent) {
      window.localStorage.setItem(key, '1');
      return;
    }
    if (popup.frequency === 'session') {
      window.sessionStorage.setItem(key, '1');
    } else if (popup.frequency === 'dismiss') {
      window.sessionStorage.setItem(key, '1');
    }
  } catch {
    // ignore storage quota errors
  }
}

interface SectionPopupModalProps {
  sectionKey: string;
  onNavigate?: (tabKey: string) => void;
  previewPopup?: CustomSectionPopup | null;
  onClosePreview?: () => void;
}

export function SectionPopupModal({
  sectionKey,
  onNavigate,
  previewPopup,
  onClosePreview,
}: SectionPopupModalProps) {
  const { catalog } = useApp();
  const [closedIds, setClosedIds] = useState<string[]>([]);
  const isPreview = Boolean(previewPopup);

  const matchingPopup = useMemo(() => {
    if (previewPopup) return previewPopup;
    const list = catalog?.settings?.customPopups || [];
    if (!list.length) return null;
    // Prefer exact section match over "all"
    const exact = list.find(
      (p) =>
        p.enabled &&
        p.sectionKey === sectionKey &&
        !closedIds.includes(`${p.id}:${p.updatedAt || ''}`) &&
        !isPopupSuppressed(p),
    );
    if (exact) return exact;
    return (
      list.find(
        (p) =>
          p.enabled &&
          matchesSectionTarget(p.sectionKey, sectionKey) &&
          !closedIds.includes(`${p.id}:${p.updatedAt || ''}`) &&
          !isPopupSuppressed(p),
      ) || null
    );
  }, [previewPopup, catalog?.settings?.customPopups, sectionKey, closedIds]);

  useEffect(() => {
    setClosedIds([]);
  }, [sectionKey]);

  if (!matchingPopup) return null;

  const popup = matchingPopup;
  const Icon = getPopupIcon(popup.icon);
  const safeUrl = isSafePinUrl(popup.primaryCtaUrl);
  const isInternalTab = safeUrl.startsWith('tab:');
  const targetTab = isInternalTab ? safeUrl.slice(4) : '';

  const closePopup = (dontShowAgain = false) => {
    if (isPreview) {
      onClosePreview?.();
      return;
    }
    if (dontShowAgain) {
      markPopupSuppressed(popup, true);
    } else if (popup.frequency === 'session') {
      markPopupSuppressed(popup, false);
    }
    setClosedIds((prev) => [...prev, `${popup.id}:${popup.updatedAt || ''}`]);
  };

  const handlePrimaryClick = () => {
    if (isPreview) {
      onClosePreview?.();
      return;
    }
    if (isInternalTab && targetTab && onNavigate) {
      onNavigate(targetTab);
    }
    closePopup(false);
  };

  const renderPrimaryButton = (fullWidth = true, fallbackLabel = 'Continue') => {
    const label = popup.primaryCtaLabel?.trim() || fallbackLabel;
    const baseClass = `${
      fullWidth ? 'w-full' : ''
    } inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-extrabold text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.99] shadow-lg shadow-blue-600/25 transition-all cursor-pointer`;

    if (safeUrl && !isInternalTab && !isPreview) {
      return (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => closePopup(false)}
          className={baseClass}
        >
          <span>{label}</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </a>
      );
    }

    return (
      <button type="button" onClick={handlePrimaryClick} className={baseClass}>
        <span>{label}</span>
        {popup.variant !== 'warning' && safeUrl ? (
          <ArrowRight className="w-4 h-4 shrink-0" />
        ) : null}
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm animate-view-enter"
      role="dialog"
      aria-modal="true"
      aria-label={popup.title || 'Notice'}
      onClick={(e) => {
        if (e.target === e.currentTarget) closePopup(false);
      }}
    >
      {/* TEMPLATE 1: Announcement / Promo (SureDeal Blue Palette) */}
      {popup.variant === 'announcement' && (
        <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden p-6 sm:p-7 space-y-5">
          <div className="space-y-3">
            {popup.badge ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 border border-blue-200/80 dark:border-blue-800/70">
                <Icon className="w-3.5 h-3.5" />
                {popup.badge}
              </span>
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
            )}
            <div className="space-y-2">
              <h3 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
                {popup.title}
              </h3>
              {popup.subtitle && (
                <p className="text-sm font-semibold text-blue-600 dark:text-sky-400">
                  {popup.subtitle}
                </p>
              )}
              {popup.body && (
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
                  {popup.body}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            {renderPrimaryButton(true, 'Browse services')}
            <button
              type="button"
              onClick={() => closePopup(false)}
              className="w-full rounded-2xl px-5 py-3 text-sm font-bold text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 transition-colors cursor-pointer"
            >
              {popup.secondaryCtaLabel?.trim() || 'Cancel'}
            </button>
            {popup.showDontShowAgain !== false && (
              <button
                type="button"
                onClick={() => closePopup(true)}
                className="w-full rounded-2xl px-5 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 transition-colors cursor-pointer"
              >
                Don&apos;t show again
              </button>
            )}
          </div>
        </div>
      )}

      {/* TEMPLATE 2: Before You Buy / Warning Guide (SureDeal Blue Palette) */}
      {popup.variant === 'warning' && (
        <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
          <div className="h-1.5 w-full bg-gradient-to-r from-blue-600 via-sky-500 to-blue-600" />
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/70 dark:border-blue-800/70 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white leading-snug">
                  {popup.title}
                </h3>
                {popup.subtitle && (
                  <p className="text-xs font-semibold text-blue-600 dark:text-sky-400 mt-0.5">
                    {popup.subtitle}
                  </p>
                )}
              </div>
            </div>

            {popup.body && (
              <div className="max-h-[45vh] overflow-y-auto pr-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
                {popup.body}
              </div>
            )}

            <div className="space-y-2 pt-1">
              {renderPrimaryButton(true, 'I understand, continue')}
              {popup.showDontShowAgain === true && (
                <button
                  type="button"
                  onClick={() => closePopup(true)}
                  className="w-full py-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400 cursor-pointer"
                >
                  Don&apos;t show again
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TEMPLATE 3: Welcome / Community Card (SureDeal Blue Palette) */}
      {popup.variant === 'welcome' && (
        <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden p-6 sm:p-8 text-center">
          <button
            type="button"
            onClick={() => closePopup(false)}
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Close popup"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="space-y-4 pt-2">
            <div className="w-16 h-16 rounded-2xl mx-auto bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-xl shadow-blue-600/25 flex items-center justify-center">
              <Icon className="w-8 h-8" />
            </div>

            {popup.badge && (
              <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 border border-blue-200/80 dark:border-blue-800/70">
                {popup.badge}
              </span>
            )}

            <div className="space-y-1.5">
              <h3 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
                {popup.title}
              </h3>
              {popup.subtitle && (
                <p className="font-display text-base font-extrabold text-blue-600 dark:text-sky-400">
                  {popup.subtitle}
                </p>
              )}
            </div>

            {popup.body && (
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line max-w-sm mx-auto">
                {popup.body}
              </p>
            )}

            <div className="space-y-2.5 pt-2">
              {renderPrimaryButton(true, 'Continue')}
              {popup.showDontShowAgain !== false && (
                <button
                  type="button"
                  onClick={() => closePopup(true)}
                  className="w-full py-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-sky-400 cursor-pointer"
                >
                  Don&apos;t show again
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
