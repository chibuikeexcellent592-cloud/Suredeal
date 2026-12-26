import { useApp } from '../context/AppContext';

interface SiteFooterProps {
  className?: string;
}

export function SiteFooter({ className = '' }: SiteFooterProps) {
  const { catalog } = useApp();
  const siteName = catalog?.settings?.siteName || 'SureDeal Store';

  return (
    <footer
      className={`w-full border-t border-slate-200/80 dark:border-slate-800/80 bg-white/60 dark:bg-slate-950/60 px-4 sm:px-6 py-4 text-center ${className}`}
    >
      <p className="text-xs text-slate-500 dark:text-slate-400">
        &copy; {new Date().getFullYear()} {siteName}. All rights reserved.
      </p>
    </footer>
  );
}
