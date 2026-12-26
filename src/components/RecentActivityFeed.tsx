import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { apiFetch } from '../lib/api';

export interface RecentActivityItem {
  id: string;
  buyer: string;
  item: string;
  kind: 'marketplace' | 'sms' | 'boosting' | 'section';
  createdAt: string;
}

function formatRelativeTime(isoDate: string, nowMs: number): string {
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 'recently';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return '1 minute ago';
  if (diffMin < 60) return `${diffMin} minutes ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr === 1) return 'about 1 hour ago';
  if (diffHr < 24) return `about ${diffHr} hours ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return '1 day ago';
  if (diffDay < 30) return `${diffDay} days ago`;
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo === 1) return '1 month ago';
  return `${diffMo} months ago`;
}

interface RecentActivityFeedProps {
  title?: string;
  limit?: number;
  refreshKey?: number;
}

export function RecentActivityFeed({
  title = 'Recent activity',
  limit = 8,
  refreshKey = 0,
}: RecentActivityFeedProps) {
  const [items, setItems] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    const fetchFeed = () => {
      apiFetch<{ activities: RecentActivityItem[] }>('/api/public/recent-activity')
        .then((res) => {
          if (!active) return;
          setItems(Array.isArray(res.activities) ? res.activities.slice(0, limit) : []);
          setNowMs(Date.now());
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    fetchFeed();
    const poll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchFeed();
    }, 25000);

    const onVisibility = () => {
      if (!document.hidden) fetchFeed();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [limit, refreshKey]);

  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex items-center gap-2">
        <Activity className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
        <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          {title}
        </h2>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/95 overflow-hidden shadow-2xs divide-y divide-slate-100 dark:divide-slate-800/80">
        {loading ? (
          <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Loading live activity...
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No recent activity yet. Completed purchases will appear here live.
          </div>
        ) : (
          items.map((entry) => (
            <div
              key={entry.id}
              className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
            >
              <p className="min-w-0 truncate text-slate-800 dark:text-slate-100">
                <span className="font-semibold text-slate-900 dark:text-white">{entry.buyer}</span>{' '}
                <span className="text-slate-500 dark:text-slate-400">bought</span>{' '}
                <span className="font-semibold text-blue-600 dark:text-blue-400">{entry.item}</span>
              </p>
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                {formatRelativeTime(entry.createdAt, nowMs)}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
