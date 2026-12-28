import type { SectionPinnedInfo, SectionPinnedTone } from '../src/types.ts';

export interface PinnableSectionMeta {
  key: string;
  label: string;
  description: string;
  group: 'Storefront' | 'Core' | 'Account' | 'Custom';
}

export const PINNABLE_CORE_SECTIONS: PinnableSectionMeta[] = [
  { key: 'landing', label: 'Landing Page', description: 'Top of public storefront home', group: 'Storefront' },
  { key: 'overview', label: 'Dashboard', description: 'User dashboard overview home', group: 'Core' },
  { key: 'marketplace', label: 'Marketplace', description: 'Main digital products store', group: 'Core' },
  { key: 'sms', label: 'Buy Number (SMS)', description: 'Virtual OTP number rental page', group: 'Core' },
  { key: 'boosting', label: 'Social Boosting', description: 'Engagement & growth campaigns', group: 'Core' },
  { key: 'orders', label: 'Orders & Vault', description: 'Delivered credentials & orders', group: 'Account' },
  { key: 'transactions', label: 'Transaction History', description: 'Deposits, debits & ledger', group: 'Account' },
  { key: 'wallet', label: 'Wallet & Fund', description: 'Bank transfer & receipt upload', group: 'Account' },
  { key: 'referral', label: 'Refer & Earn', description: 'Invite link & commission rewards', group: 'Account' },
  { key: 'notifications', label: 'Notifications', description: 'Broadcasts & alerts inbox', group: 'Account' },
  { key: 'tutorials', label: 'Tutorials', description: 'Guides & walkthrough videos', group: 'Account' },
  { key: 'support', label: 'Support Desk', description: 'Tickets & contact channels', group: 'Account' },
  { key: 'settings', label: 'Settings', description: 'Profile, avatar & security', group: 'Account' },
];

export const ALLOWED_PIN_TONES: SectionPinnedTone[] = [
  'info',
  'success',
  'warning',
  'urgent',
  'promo',
];

const INTERNAL_TAB_KEYS = new Set([
  'overview',
  'marketplace',
  'sms',
  'boosting',
  'orders',
  'transactions',
  'wallet',
  'referral',
  'notifications',
  'tutorials',
  'support',
  'settings',
]);

export function isSafePinUrl(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 400);
  if (trimmed.startsWith('tab:')) {
    const target = trimmed.slice(4).trim();
    if (INTERNAL_TAB_KEYS.has(target) || /^section:[a-zA-Z0-9_-]{1,64}$/.test(target)) {
      return `tab:${target}`;
    }
  }
  return '';
}

export function sanitizeSinglePinnedInfo(raw: unknown): SectionPinnedInfo | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const message = String(obj.message || '').trim().slice(0, 600);
  const title = String(obj.title || '').trim().slice(0, 90);
  if (!message && !title) return null;

  const rawTone = String(obj.tone || 'info').trim().toLowerCase() as SectionPinnedTone;
  const tone: SectionPinnedTone = ALLOWED_PIN_TONES.includes(rawTone) ? rawTone : 'info';

  return {
    enabled: Boolean(obj.enabled),
    title,
    message,
    tone,
    dismissible: obj.dismissible !== false,
    ctaLabel: String(obj.ctaLabel || '').trim().slice(0, 32),
    ctaUrl: isSafePinUrl(obj.ctaUrl),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
  };
}

export function sanitizePinnedInfos(raw: unknown): Record<string, SectionPinnedInfo> {
  const out: Record<string, SectionPinnedInfo> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(rawKey || '').trim().slice(0, 80);
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const clean = sanitizeSinglePinnedInfo(rawVal);
    if (clean) {
      out[key] = clean;
    }
  }
  return out;
}

export function sanitizeChangelogItems(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 10)
    .map((item) => String(item || '').trim().slice(0, 140))
    .filter(Boolean);
}

export const DEFAULT_V2_CHANGELOG_ITEMS: string[] = [
  'Pinned section notices across every page — stay updated right where you shop or manage orders.',
  'Quick Jump Search (Ctrl+K) to hop instantly to any section, wallet, or order.',
  'Save favorite products in Marketplace with the new Saved filter chip.',
  'Buyer Tier progress badge & faster shortcut grid right on your Dashboard.',
  'Upgraded Team/Admin Command Deck with 7-day activity chart, CSV exports & AI Section Studio.',
];
