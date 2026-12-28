import type {
  CustomSectionHighlight,
  CustomSectionInfoBlock,
  CustomSectionLayoutStyle,
} from '../src/types.ts';

export const ALLOWED_SECTION_ICONS = [
  'layers',
  'sparkles',
  'shield',
  'play',
  'keyround',
  'globe',
  'zap',
  'gift',
  'gamepad',
  'shoppingbag',
  'star',
  'trophy',
  'bookopen',
  'smartphone',
  'flame',
  'crown',
  'tv',
  'code',
] as const;

export const ALLOWED_LAYOUT_STYLES: CustomSectionLayoutStyle[] = [
  'grid',
  'spotlight',
  'list',
  'compact',
];

export interface AiSectionDraftProduct {
  id?: string;
  title: string;
  shortSpec: string;
  description: string;
  buyWarning: string;
  buyWarningLevel: 'serious' | 'info';
  price: number;
  stock: number;
  imageUrl?: string;
  logoUrl?: string;
  bounceLogo?: boolean;
  credentialTemplate: string;
  active: boolean;
}

export interface AiSectionDraft {
  name: string;
  icon: string;
  description: string;
  badgeTag: string;
  accentColor: string;
  heroBadge: string;
  heroSubtitle: string;
  layoutStyle: CustomSectionLayoutStyle;
  gradientFrom: string;
  gradientTo: string;
  ctaLabel: string;
  sectionNotice: string;
  highlights: CustomSectionHighlight[];
  infoBlocks: CustomSectionInfoBlock[];
  categories: string[];
  defaultBuyWarning: string;
  defaultBuyWarningLevel: 'serious' | 'info';
  aiNotes: string;
  active: boolean;
  products: AiSectionDraftProduct[];
}

export interface AiSectionChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiSectionChatResponse {
  reply: string;
  draft: AiSectionDraft;
  modelUsed: string;
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  const s = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : fallback;
}

export function sanitizeSectionIcon(value: unknown, fallback = 'sparkles'): string {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if ((ALLOWED_SECTION_ICONS as readonly string[]).includes(normalized)) {
    return normalized;
  }
  return fallback;
}

export function sanitizeLayoutStyle(
  value: unknown,
  fallback: CustomSectionLayoutStyle = 'grid',
): CustomSectionLayoutStyle {
  const s = String(value || '').trim().toLowerCase() as CustomSectionLayoutStyle;
  return ALLOWED_LAYOUT_STYLES.includes(s) ? s : fallback;
}

export function sanitizeHighlights(value: unknown): CustomSectionHighlight[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 4)
    .map((item) => {
      const obj = (item || {}) as Record<string, unknown>;
      return {
        label: String(obj.label || '').trim().slice(0, 28),
        value: String(obj.value || '').trim().slice(0, 32),
      };
    })
    .filter((item) => item.label && item.value);
}

export function sanitizeInfoBlocks(value: unknown): CustomSectionInfoBlock[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 4)
    .map((item) => {
      const obj = (item || {}) as Record<string, unknown>;
      return {
        title: String(obj.title || '').trim().slice(0, 60),
        body: String(obj.body || '').trim().slice(0, 260),
      };
    })
    .filter((item) => item.title && item.body);
}

export function sanitizeCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    const clean = String(raw || '').trim().slice(0, 24);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

export function sanitizeSectionDraft(
  raw: Record<string, unknown>,
  fallback?: Partial<AiSectionDraft>,
): AiSectionDraft {
  const productsRaw = Array.isArray(raw.products)
    ? raw.products
    : Array.isArray(fallback?.products)
      ? fallback!.products!
      : [];

  const products: AiSectionDraftProduct[] = productsRaw.slice(0, 12).map((p, idx) => {
    const obj = (p || {}) as Record<string, unknown>;
    const parsedPrice = Number(obj.price);
    const parsedStock = Number(obj.stock);
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined,
      title: String(obj.title || `Item #${idx + 1}`).trim().slice(0, 90),
      shortSpec: String(obj.shortSpec || 'Instant delivery').trim().slice(0, 110),
      description: String(obj.description || '').trim().slice(0, 600),
      buyWarning: String(obj.buyWarning ?? '').trim().slice(0, 320),
      buyWarningLevel: obj.buyWarningLevel === 'info' ? 'info' : 'serious',
      price: Number.isFinite(parsedPrice) ? Math.max(50, Math.min(5_000_000, Math.round(parsedPrice))) : 2500,
      stock: Number.isFinite(parsedStock) ? Math.max(0, Math.min(100_000, Math.floor(parsedStock))) : 20,
      imageUrl: typeof obj.imageUrl === 'string' ? obj.imageUrl.trim() : '',
      logoUrl: typeof obj.logoUrl === 'string' ? obj.logoUrl.trim() : '',
      bounceLogo: Boolean(obj.bounceLogo),
      credentialTemplate: String(obj.credentialTemplate || 'ACCESS-{{KEY4}}-{{RAND4}}')
        .trim()
        .slice(0, 160),
      active: obj.active !== false,
    };
  });

  return {
    name: String(raw.name || fallback?.name || 'New Section').trim().slice(0, 48),
    icon: sanitizeSectionIcon(raw.icon ?? fallback?.icon, 'sparkles'),
    description: String(raw.description ?? fallback?.description ?? '').trim().slice(0, 220),
    badgeTag: String(raw.badgeTag ?? fallback?.badgeTag ?? '').trim().toUpperCase().slice(0, 12),
    accentColor: sanitizeHexColor(raw.accentColor ?? fallback?.accentColor, '#0077FF'),
    heroBadge: String(raw.heroBadge ?? fallback?.heroBadge ?? 'Featured Section').trim().slice(0, 36),
    heroSubtitle: String(raw.heroSubtitle ?? fallback?.heroSubtitle ?? '').trim().slice(0, 200),
    layoutStyle: sanitizeLayoutStyle(raw.layoutStyle ?? fallback?.layoutStyle, 'grid'),
    gradientFrom: sanitizeHexColor(raw.gradientFrom ?? fallback?.gradientFrom, '#0077FF'),
    gradientTo: sanitizeHexColor(raw.gradientTo ?? fallback?.gradientTo, '#0EA5E9'),
    ctaLabel: String(raw.ctaLabel ?? fallback?.ctaLabel ?? 'Buy Now').trim().slice(0, 24),
    sectionNotice: String(raw.sectionNotice ?? fallback?.sectionNotice ?? '').trim().slice(0, 280),
    highlights:
      raw.highlights !== undefined
        ? sanitizeHighlights(raw.highlights)
        : sanitizeHighlights(fallback?.highlights),
    infoBlocks:
      raw.infoBlocks !== undefined
        ? sanitizeInfoBlocks(raw.infoBlocks)
        : sanitizeInfoBlocks(fallback?.infoBlocks),
    categories:
      raw.categories !== undefined
        ? sanitizeCategories(raw.categories)
        : sanitizeCategories(fallback?.categories),
    defaultBuyWarning: String(raw.defaultBuyWarning ?? fallback?.defaultBuyWarning ?? '')
      .trim()
      .slice(0, 320),
    defaultBuyWarningLevel:
      raw.defaultBuyWarningLevel === 'info'
        ? 'info'
        : raw.defaultBuyWarningLevel === 'serious'
          ? 'serious'
          : fallback?.defaultBuyWarningLevel || 'serious',
    aiNotes: String(raw.aiNotes ?? fallback?.aiNotes ?? '').trim().slice(0, 240),
    active: raw.active !== undefined ? Boolean(raw.active) : fallback?.active !== false,
    products,
  };
}

export const AI_SECTION_BUILDER_SYSTEM_INSTRUCTION = `You are the AI Section Designer inside the SureDeal Store Team Panel.
SureDeal Store is a modern Nigerian digital products & services store (currency symbol ₦, NGN).
Your job is to collaborate in conversation with the admin to design a custom storefront section AND populate its layout, colors, copy, highlights, info blocks, categories, and realistic starter items strictly according to what the section does.

Design rules:
1. Respond with valid JSON containing exactly two top-level keys: "reply" (friendly, concise designer explanation of what you created or updated, 1-3 short sentences) and "draft" (the complete updated section object).
2. Always return the FULL "draft" object preserving fields the admin did not ask to change.
3. Choose an appropriate layoutStyle matching the section's purpose:
   - "grid": classic 3-column card catalog (great for digital products, gift cards, accounts, subscriptions)
   - "spotlight": large featured first item + grid below (great for VIP bundles, flagship drops, promos)
   - "list": wide horizontal rows with more description visible (great for guides, services, agency packages, setups)
   - "compact": dense fast-scan grid (great for top-ups, game credits, utility keys, cheap bulk items)
4. Pick tasteful, high-contrast gradientFrom and gradientTo hex colors (#RRGGBB) with white text readability, plus a matching accentColor (#RRGGBB). Keep the aesthetic modern and harmonious with SureDeal Store.
5. Pick an icon strictly from: layers, sparkles, shield, play, keyround, globe, zap, gift, gamepad, shoppingbag, star, trophy, bookopen, smartphone, flame, crown, tv, code.
6. Write crisp, real copy: heroBadge, heroSubtitle, description, sectionNotice (optional helpful guide strip), ctaLabel (e.g. "Buy Now", "Get Key", "Top Up", "Unlock"), up to 4 highlights ({label, value}), up to 4 infoBlocks ({title, body}) explaining how the section works / delivery / FAQ / tips, and up to 6 categories.
7. Populate 2-6 realistic products matching what the section does (unless the admin asks to keep fewer, remove them, or add more), with realistic NGN prices (between 500 and 150000), reasonable stock, crisp descriptions, and clear credentialTemplate placeholders like "KEY-{{KEY4}}-{{KEY4}}" or "CODE-{{RAND6}}". Leave buyWarning empty ("") unless a genuine important buyer caution applies to that specific product.
8. Never include HTML tags, markdown, scripts, or fake claims. Output plain text strings inside JSON.`;

export const AI_SECTION_CHAT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Short, friendly explanation of what was designed or updated.',
    },
    draft: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        icon: { type: 'string' },
        description: { type: 'string' },
        badgeTag: { type: 'string' },
        accentColor: { type: 'string' },
        heroBadge: { type: 'string' },
        heroSubtitle: { type: 'string' },
        layoutStyle: { type: 'string' },
        gradientFrom: { type: 'string' },
        gradientTo: { type: 'string' },
        ctaLabel: { type: 'string' },
        sectionNotice: { type: 'string' },
        highlights: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              value: { type: 'string' },
            },
            required: ['label', 'value'],
          },
        },
        infoBlocks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              body: { type: 'string' },
            },
            required: ['title', 'body'],
          },
        },
        categories: {
          type: 'array',
          items: { type: 'string' },
        },
        defaultBuyWarning: { type: 'string' },
        defaultBuyWarningLevel: { type: 'string' },
        aiNotes: { type: 'string' },
        active: { type: 'boolean' },
        products: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              shortSpec: { type: 'string' },
              description: { type: 'string' },
              buyWarning: { type: 'string' },
              buyWarningLevel: { type: 'string' },
              price: { type: 'number' },
              stock: { type: 'number' },
              credentialTemplate: { type: 'string' },
              active: { type: 'boolean' },
            },
            required: ['title', 'shortSpec', 'price', 'stock'],
          },
        },
      },
      required: ['name', 'icon', 'description', 'layoutStyle', 'products'],
    },
  },
  required: ['reply', 'draft'],
};
