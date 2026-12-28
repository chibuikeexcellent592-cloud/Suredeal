import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  Pin,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { SectionPinnedInfo, SectionPinnedTone } from '../types';

export const PIN_TONE_STYLES: Record<
  SectionPinnedTone,
  {
    label: string;
    container: string;
    badge: string;
    iconColor: string;
    button: string;
    Icon: typeof Info;
  }
> = {
  info: {
    label: 'Info',
    container:
      'bg-sky-50/95 dark:bg-sky-950/45 border-sky-200 dark:border-sky-800/80 text-sky-950 dark:text-sky-100',
    badge: 'bg-sky-600 text-white',
    iconColor: 'text-sky-600 dark:text-sky-400',
    button: 'bg-sky-600 hover:bg-sky-700 text-white',
    Icon: Info,
  },
  success: {
    label: 'Tip / Update',
    container:
      'bg-emerald-50/95 dark:bg-emerald-950/45 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100',
    badge: 'bg-emerald-600 text-white',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    button: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    Icon: CheckCircle2,
  },
  warning: {
    label: 'Warning',
    container:
      'bg-amber-50/95 dark:bg-amber-950/45 border-amber-300/80 dark:border-amber-800/80 text-amber-950 dark:text-amber-100',
    badge: 'bg-amber-500 text-slate-950',
    iconColor: 'text-amber-600 dark:text-amber-400',
    button: 'bg-amber-500 hover:bg-amber-600 text-slate-950',
    Icon: AlertTriangle,
  },
  urgent: {
    label: 'Urgent',
    container:
      'bg-rose-50/95 dark:bg-rose-950/45 border-rose-300/80 dark:border-rose-800/80 text-rose-950 dark:text-rose-100',
    badge: 'bg-rose-600 text-white',
    iconColor: 'text-rose-600 dark:text-rose-400',
    button: 'bg-rose-600 hover:bg-rose-700 text-white',
    Icon: AlertOctagon,
  },
  promo: {
    label: 'Promo',
    container:
      'bg-gradient-to-r from-blue-50 via-indigo-50 to-sky-50 dark:from-blue-950/55 dark:via-indigo-950/50 dark:to-sky-950/55 border-blue-200 dark:border-blue-800/80 text-slate-900 dark:text-blue-50',
    badge: 'bg-blue-600 text-white',
    iconColor: 'text-blue-600 dark:text-sky-400',
    button: 'bg-blue-600 hover:bg-blue-700 text-white',
    Icon: Sparkles,
  },
};

interface SectionPinnedBannerProps {
  sectionKey: string;
  pinOverride?: SectionPinnedInfo | null;
  onNavigate?: (tab: string) => void;
  className?: string;
  previewMode?: boolean;
}

export function SectionPinnedBanner({
  sectionKey,
  pinOverride,
  onNavigate,
  className = '',
  previewMode = false,
}: SectionPinnedBannerProps) {
  const { catalog } = useApp();
  const pin = pinOverride !== undefined ? pinOverride : catalog?.settings?.sectionPinnedInfos?.[sectionKey];

  const storageKey = pin ? `suredeal_pin_dismiss_${sectionKey}_${pin.updatedAt || 'v1'}` : '';
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (previewMode || !storageKey) {
      setDismissed(false);
      return;
    }
    try {
      setDismissed(sessionStorage.getItem(storageKey) === '1');
    } catch {
      setDismissed(false);
    }
  }, [storageKey, previewMode]);

  if (!pin || (!previewMode && !pin.enabled)) return null;
  if (!pin.title && !pin.message) return null;
  if (!previewMode && dismissed) return null;

  const tone = PIN_TONE_STYLES[pin.tone || 'info'] || PIN_TONE_STYLES.info;
  const ToneIcon = tone.Icon;

  const ctaUrl = (pin.ctaUrl || '').trim();
  const isInternalTab = ctaUrl.startsWith('tab:');
  const isExternalUrl = /^https?:\/\//i.test(ctaUrl);
  const canShowCta = Boolean(pin.ctaLabel?.trim() && (isInternalTab || isExternalUrl));

  const handleDismiss = () => {
    if (previewMode) return;
    setDismissed(true);
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleCta = () => {
    if (previewMode) return;
    if (isInternalTab && onNavigate) {
      onNavigate(ctaUrl.slice(4));
    }
  };

  return (
    <div
      role="region"
      aria-label={`Pinned notice for ${sectionKey}`}
      className={`rounded-2xl border p-3.5 sm:p-4 shadow-2xs transition-all ${tone.container} ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className={`w-8 h-8 rounded-xl bg-white/75 dark:bg-slate-900/60 border border-black/5 dark:border-white/10 flex items-center justify-center shrink-0 mt-0.5 ${tone.iconColor}`}>
          <ToneIcon className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider ${tone.badge}`}>
              <Pin className="w-2.5 h-2.5" />
              Pinned Info
            </span>
            {pin.title && (
              <p className="text-xs sm:text-sm font-extrabold leading-snug">
                {pin.title}
              </p>
            )}
          </div>

          {pin.message && (
            <p className="text-xs sm:text-[13px] opacity-90 leading-relaxed whitespace-pre-line">
              {pin.message}
            </p>
          )}

          {canShowCta && (
            <div className="pt-1.5">
              {isInternalTab ? (
                <button
                  type="button"
                  onClick={handleCta}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${tone.button}`}
                >
                  {pin.ctaLabel}
                  <ArrowRight className="w-3 h-3" />
                </button>
              ) : (
                <a
                  href={ctaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold transition-colors ${tone.button}`}
                >
                  {pin.ctaLabel}
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}
        </div>

        {(pin.dismissible !== false || previewMode) && (
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1.5 rounded-xl opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all shrink-0 cursor-pointer"
            aria-label="Dismiss pinned notice"
            title={pin.dismissible !== false ? 'Dismiss for this session' : 'Non-dismissible pin'}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
