import type {
  CustomPopupFrequency,
  CustomPopupIconKey,
  CustomPopupVariant,
  CustomSectionPopup,
  SectionExtraTextBlock,
  SectionTextPlacement,
  SectionTextStyle,
} from '../src/types.ts';
import { isSafePinUrl, PINNABLE_CORE_SECTIONS } from './sectionPins.ts';

export { isSafePinUrl, PINNABLE_CORE_SECTIONS };

export const POPUP_VARIANTS: {
  key: CustomPopupVariant;
  label: string;
  description: string;
}[] = [
  {
    key: 'announcement',
    label: 'Announcement / Promo',
    description: 'Badge pill, headline, message, primary CTA, Cancel & optional Don’t show again.',
  },
  {
    key: 'warning',
    label: 'Before You Buy / Guide',
    description: 'Top blue accent bar, warning icon + title, numbered checklist, acknowledge button.',
  },
  {
    key: 'welcome',
    label: 'Welcome / Channel Card',
    description: 'Close X, centered icon badge, bold welcome title, body text & full-width button.',
  },
];

export const POPUP_FREQUENCIES: {
  key: CustomPopupFrequency;
  label: string;
  description: string;
}[] = [
  {
    key: 'dismiss',
    label: 'Until dismissed',
    description: 'Shows again until user clicks "Don’t show again" (or closes it).',
  },
  {
    key: 'session',
    label: 'Once per visit',
    description: 'Shows once per browser session when the user opens that section.',
  },
  {
    key: 'always',
    label: 'Every visit',
    description: 'Shows each time the user enters the target section.',
  },
];

export const POPUP_ICON_OPTIONS: { key: CustomPopupIconKey; label: string }[] = [
  { key: 'megaphone', label: 'Megaphone' },
  { key: 'warning', label: 'Warning Triangle' },
  { key: 'message', label: 'Chat / WhatsApp' },
  { key: 'send', label: 'Paper Plane / Telegram' },
  { key: 'sparkles', label: 'Sparkles' },
  { key: 'bell', label: 'Bell' },
  { key: 'shield', label: 'Shield' },
  { key: 'gift', label: 'Gift' },
  { key: 'info', label: 'Info Circle' },
];

export const TEXT_PLACEMENTS: {
  key: SectionTextPlacement;
  label: string;
  description: string;
}[] = [
  { key: 'top', label: 'Top of Section', description: 'Appears above the main content.' },
  { key: 'bottom', label: 'Bottom of Section', description: 'Appears below the main content.' },
  {
    key: 'footer',
    label: 'Footer Area',
    description: 'Centered credit or extra note right above the footer.',
  },
];

export const TEXT_STYLES: {
  key: SectionTextStyle;
  label: string;
  description: string;
}[] = [
  {
    key: 'plain',
    label: 'Centered Text',
    description: 'Clean centered lines without a box (ideal for footer credits or notes).',
  },
  {
    key: 'card',
    label: 'Soft Card',
    description: 'Rounded white/dark card matching SureDeal Store borders and accents.',
  },
  {
    key: 'strip',
    label: 'Inline Strip',
    description: 'Compact horizontal bar with optional link or button.',
  },
];

const ALLOWED_VARIANTS = new Set<CustomPopupVariant>(['announcement', 'warning', 'welcome']);
const ALLOWED_FREQUENCIES = new Set<CustomPopupFrequency>(['always', 'session', 'dismiss']);
const ALLOWED_ICONS = new Set<CustomPopupIconKey>([
  'sparkles',
  'megaphone',
  'warning',
  'shield',
  'message',
  'send',
  'bell',
  'gift',
  'info',
]);
const ALLOWED_PLACEMENTS = new Set<SectionTextPlacement>(['top', 'bottom', 'footer']);
const ALLOWED_TEXT_STYLES = new Set<SectionTextStyle>(['plain', 'card', 'strip']);

export function sanitizeSectionTarget(raw: unknown): string {
  const key = String(raw || 'all').trim().slice(0, 80);
  if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') return 'all';
  if (key === 'all' || key === 'landing') return key;
  if (PINNABLE_CORE_SECTIONS.some((s) => s.key === key)) return key;
  if (/^section:[a-zA-Z0-9_-]{1,64}$/.test(key)) return key;
  return 'all';
}

function sanitizeId(raw: unknown, prefix: string, index: number): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return cleaned || `${prefix}_${Date.now()}_${index}`;
}

export function sanitizeCustomPopups(raw: unknown): CustomSectionPopup[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomSectionPopup[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(raw.length, 20); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title || '').trim().slice(0, 120);
    const body = String(obj.body || '').trim().slice(0, 1200);
    if (!title && !body) continue;

    let id = sanitizeId(obj.id, 'popup', i);
    while (seen.has(id)) id = `${id}_${i}`;
    seen.add(id);

    const rawVariant = String(obj.variant || 'announcement').toLowerCase() as CustomPopupVariant;
    const variant: CustomPopupVariant = ALLOWED_VARIANTS.has(rawVariant)
      ? rawVariant
      : 'announcement';

    const rawFreq = String(obj.frequency || 'dismiss').toLowerCase() as CustomPopupFrequency;
    const frequency: CustomPopupFrequency = ALLOWED_FREQUENCIES.has(rawFreq)
      ? rawFreq
      : 'dismiss';

    const rawIcon = String(obj.icon || '').toLowerCase() as CustomPopupIconKey;
    const icon: CustomPopupIconKey = ALLOWED_ICONS.has(rawIcon)
      ? rawIcon
      : variant === 'warning'
        ? 'warning'
        : variant === 'welcome'
          ? 'message'
          : 'megaphone';

    out.push({
      id,
      enabled: Boolean(obj.enabled),
      sectionKey: sanitizeSectionTarget(obj.sectionKey),
      variant,
      frequency,
      icon,
      badge: String(obj.badge || '').trim().slice(0, 32),
      title,
      subtitle: String(obj.subtitle || '').trim().slice(0, 120),
      body,
      primaryCtaLabel: String(obj.primaryCtaLabel || '').trim().slice(0, 48),
      primaryCtaUrl: isSafePinUrl(obj.primaryCtaUrl),
      secondaryCtaLabel: String(obj.secondaryCtaLabel || '').trim().slice(0, 32),
      showDontShowAgain: obj.showDontShowAgain !== false,
      updatedAt:
        typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt.trim()
          : new Date().toISOString(),
    });
  }
  return out;
}

export function sanitizeSectionExtraTexts(raw: unknown): SectionExtraTextBlock[] {
  if (!Array.isArray(raw)) return [];
  const out: SectionExtraTextBlock[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(raw.length, 30); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const title = String(obj.title || '').trim().slice(0, 120);
    const body = String(obj.body || '').trim().slice(0, 800);
    if (!title && !body) continue;

    let id = sanitizeId(obj.id, 'txt', i);
    while (seen.has(id)) id = `${id}_${i}`;
    seen.add(id);

    const rawPlacement = String(obj.placement || 'bottom').toLowerCase() as SectionTextPlacement;
    const placement: SectionTextPlacement = ALLOWED_PLACEMENTS.has(rawPlacement)
      ? rawPlacement
      : 'bottom';

    const rawStyle = String(obj.style || 'plain').toLowerCase() as SectionTextStyle;
    const style: SectionTextStyle = ALLOWED_TEXT_STYLES.has(rawStyle) ? rawStyle : 'plain';

    out.push({
      id,
      enabled: Boolean(obj.enabled),
      sectionKey: sanitizeSectionTarget(obj.sectionKey),
      placement,
      style,
      title,
      body,
      ctaLabel: String(obj.ctaLabel || '').trim().slice(0, 40),
      ctaUrl: isSafePinUrl(obj.ctaUrl),
      updatedAt:
        typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt.trim()
          : new Date().toISOString(),
    });
  }
  return out;
}

export function matchesSectionTarget(targetKey: string, activeKey: string): boolean {
  if (!targetKey) return false;
  if (targetKey === 'all') {
    return activeKey !== 'landing';
  }
  return targetKey === activeKey;
}
