import { useApp } from '../context/AppContext';

interface CompactFooterProps {
  className?: string;
}

function getSafeHref(raw?: string): string {
  const trimmed = (raw || '').trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

export function CompactFooter({ className = '' }: CompactFooterProps) {
  const { catalog, openLegal } = useApp();
  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const creatorName = settings?.creatorName?.trim() || 'Excellent';
  const creatorUrl = getSafeHref(settings?.creatorUrl);
  const versionLabel = settings?.versionLabel?.trim() || 'v2.0';

  return (
    <footer
      className={`w-full border-t border-slate-200/80 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/50 backdrop-blur-xs ${className}`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 text-center sm:text-left">
        <p className="leading-relaxed">
          &copy; {new Date().getFullYear()} {siteName}, all rights reserved made by{' '}
          {creatorUrl ? (
            <a
              href={creatorUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              {creatorName}
            </a>
          ) : (
            <span className="font-semibold text-slate-700 dark:text-slate-200">{creatorName}</span>
          )}{' '}
          <span className="inline-flex items-center ml-1 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 text-[10px] font-extrabold tracking-wide">
            {versionLabel}
          </span>
        </p>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => openLegal('terms')}
            className="hover:text-blue-600 dark:hover:text-blue-400 font-medium transition-colors cursor-pointer"
          >
            Terms of Service
          </button>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            •
          </span>
          <button
            type="button"
            onClick={() => openLegal('privacy')}
            className="hover:text-blue-600 dark:hover:text-blue-400 font-medium transition-colors cursor-pointer"
          >
            Privacy Policy
          </button>
        </div>
      </div>
    </footer>
  );
}
