import type {
  CustomSectionAppearance,
  CustomSectionBlockType,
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

export const DEFAULT_SECTION_BLOCK_ORDER: CustomSectionBlockType[] = [
  'hero',
  'notice',
  'categories',
  'products',
  'infoBlocks',
];

export const DEFAULT_SECTION_APPEARANCE: Required<CustomSectionAppearance> = {
  heroStyle: 'gradient',
  cardAlign: 'left',
  cardRadius: 'xl',
  buttonStyle: 'solid',
  gridColumns: 3,
  showHeroBadge: true,
  showStock: true,
  showHighlights: true,
};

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
  blockOrder?: CustomSectionBlockType[];
  hiddenBlocks?: CustomSectionBlockType[];
  appearance?: CustomSectionAppearance;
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

export function sanitizeBlockOrder(value: unknown): CustomSectionBlockType[] {
  const allowed = new Set<CustomSectionBlockType>(DEFAULT_SECTION_BLOCK_ORDER);
  if (!Array.isArray(value)) return [...DEFAULT_SECTION_BLOCK_ORDER];
  const seen = new Set<CustomSectionBlockType>();
  const out: CustomSectionBlockType[] = [];
  for (const raw of value) {
    const key = String(raw || '').trim() as CustomSectionBlockType;
    if (allowed.has(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  for (const def of DEFAULT_SECTION_BLOCK_ORDER) {
    if (!seen.has(def)) out.push(def);
  }
  return out;
}

export function sanitizeHiddenBlocks(value: unknown): CustomSectionBlockType[] {
  const allowed = new Set<CustomSectionBlockType>(DEFAULT_SECTION_BLOCK_ORDER);
  if (!Array.isArray(value)) return [];
  const seen = new Set<CustomSectionBlockType>();
  const out: CustomSectionBlockType[] = [];
  for (const raw of value) {
    const key = String(raw || '').trim() as CustomSectionBlockType;
    if (allowed.has(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export function sanitizeAppearance(
  value: unknown,
  fallback?: CustomSectionAppearance,
): Required<CustomSectionAppearance> {
  const obj = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const fb = fallback || {};
  const heroStyle = obj.heroStyle === 'soft' || obj.heroStyle === 'minimal' || obj.heroStyle === 'gradient'
    ? obj.heroStyle
    : fb.heroStyle || 'gradient';
  const cardAlign = obj.cardAlign === 'center' || obj.cardAlign === 'left'
    ? obj.cardAlign
    : fb.cardAlign || 'left';
  const cardRadius = obj.cardRadius === 'md' || obj.cardRadius === 'xl' || obj.cardRadius === '2xl'
    ? obj.cardRadius
    : fb.cardRadius || 'xl';
  const buttonStyle = obj.buttonStyle === 'soft' || obj.buttonStyle === 'pill' || obj.buttonStyle === 'solid'
    ? obj.buttonStyle
    : fb.buttonStyle || 'solid';
  const colsNum = Number(obj.gridColumns);
  const gridColumns: 2 | 3 | 4 =
    colsNum === 2 || colsNum === 3 || colsNum === 4
      ? colsNum
      : fb.gridColumns === 2 || fb.gridColumns === 3 || fb.gridColumns === 4
        ? fb.gridColumns
        : 3;
  return {
    heroStyle,
    cardAlign,
    cardRadius,
    buttonStyle,
    gridColumns,
    showHeroBadge: typeof obj.showHeroBadge === 'boolean' ? obj.showHeroBadge : fb.showHeroBadge !== false,
    showStock: typeof obj.showStock === 'boolean' ? obj.showStock : fb.showStock !== false,
    showHighlights: typeof obj.showHighlights === 'boolean' ? obj.showHighlights : fb.showHighlights !== false,
  };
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
    blockOrder:
      raw.blockOrder !== undefined
        ? sanitizeBlockOrder(raw.blockOrder)
        : sanitizeBlockOrder(fallback?.blockOrder),
    hiddenBlocks:
      raw.hiddenBlocks !== undefined
        ? sanitizeHiddenBlocks(raw.hiddenBlocks)
        : sanitizeHiddenBlocks(fallback?.hiddenBlocks),
    appearance: sanitizeAppearance(raw.appearance, fallback?.appearance),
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

interface TemplatePreset {
  keywords: string[];
  draft: Omit<AiSectionDraft, 'active' | 'defaultBuyWarning' | 'defaultBuyWarningLevel' | 'aiNotes'>;
}

const SMART_SECTION_PRESETS: TemplatePreset[] = [
  {
    keywords: ['game', 'gaming', 'pubg', 'uc', 'free fire', 'diamond', 'codm', 'playstation', 'psn', 'xbox', 'roblox', 'steam'],
    draft: {
      name: 'Gaming Top-Ups',
      icon: 'gamepad',
      description: 'Instant game credits, UC, diamonds, and console gift cards delivered to your Orders vault.',
      badgeTag: 'HOT',
      accentColor: '#2563EB',
      heroBadge: 'Instant Game Codes',
      heroSubtitle: 'Top up your favorite games and consoles in seconds with automated wallet delivery.',
      layoutStyle: 'compact',
      gradientFrom: '#1E3A8A',
      gradientTo: '#0EA5E9',
      ctaLabel: 'Top Up',
      sectionNotice: 'Double-check your game region or console store before redeeming any code.',
      highlights: [
        { label: 'Delivery', value: 'Instant PIN' },
        { label: 'Regions', value: 'Global / US' },
        { label: 'Coverage', value: 'Refund Backed' },
        { label: 'Stock', value: 'Live Auto' },
      ],
      infoBlocks: [
        {
          title: 'How do I redeem my code?',
          body: 'After checkout, open your Orders tab to copy your code or PIN and redeem it directly inside the game or store.',
        },
        {
          title: 'Non-delivery protection',
          body: 'If a code fails to arrive in your Orders vault, contact Support for a fast wallet refund after team review.',
        },
      ],
      categories: ['PUBG UC', 'Free Fire', 'PlayStation', 'Gift Cards'],
      products: [
        {
          title: 'PUBG Mobile 60 UC',
          shortSpec: 'Global digital code · instant',
          description: 'Redeem 60 UC on PUBG Mobile via official redemption portal with instant PIN delivery.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 1800,
          stock: 60,
          credentialTemplate: 'PUBG-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Free Fire 100 Diamonds',
          shortSpec: 'Fast diamond top-up voucher',
          description: 'Direct voucher for 100 Free Fire diamonds delivered immediately to your Orders tab.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 2200,
          stock: 50,
          credentialTemplate: 'FFDM-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'PlayStation Store $10 Card',
          shortSpec: 'US PSN Wallet Gift Card',
          description: 'Add $10 credit to any US PlayStation Network account for games, DLC, and PS Plus.',
          buyWarning: 'Works on US PSN region accounts only.',
          buyWarningLevel: 'info',
          price: 16500,
          stock: 25,
          credentialTemplate: 'PSN-{{KEY4}}-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Roblox 400 Robux Code',
          shortSpec: 'Global redeem PIN',
          description: 'Unlock avatar items, passes, and upgrades with a digital Robux gift code.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 8500,
          stock: 30,
          credentialTemplate: 'RBX-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    },
  },
  {
    keywords: ['stream', 'streaming', 'netflix', 'spotify', 'youtube', 'disney', 'prime', 'iptv', 'vip', 'bundle', 'movie', 'music'],
    draft: {
      name: 'VIP Streaming Bundles',
      icon: 'tv',
      description: 'Premium entertainment subscriptions and curated streaming bundles with quick activation.',
      badgeTag: 'VIP',
      accentColor: '#1D4ED8',
      heroBadge: 'Entertainment Pass',
      heroSubtitle: 'Stream movies, series, and ad-free music across your devices at budget-friendly rates.',
      layoutStyle: 'spotlight',
      gradientFrom: '#0F172A',
      gradientTo: '#1D4ED8',
      ctaLabel: 'Unlock',
      sectionNotice: 'Please follow the login guidelines inside your Orders tab and avoid changing shared profile passwords.',
      highlights: [
        { label: 'Quality', value: 'HD / 4K' },
        { label: 'Access', value: 'Instant' },
        { label: 'Devices', value: 'Multi-Screen' },
        { label: 'Support', value: '24/7 Team' },
      ],
      infoBlocks: [
        {
          title: 'What do I receive after payment?',
          body: 'Access credentials or activation details appear immediately inside your Orders tab with simple setup steps.',
        },
        {
          title: 'Need help logging in?',
          body: 'Reach our team anytime through the Support Desk if a profile needs refresh or replacement.',
        },
      ],
      categories: ['Video', 'Music', 'Bundles'],
      products: [
        {
          title: 'All-in-One VIP Streaming Bundle',
          shortSpec: '30-day entertainment combo pack',
          description: 'Our flagship streaming pack combining HD movies, shows, and ad-free music access for 30 days.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 12500,
          stock: 20,
          credentialTemplate: 'VIPB-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: '4K Cinema Monthly Pass',
          shortSpec: 'Private profile · 30 days',
          description: 'Smooth Ultra HD playback on TV, phone, or laptop with fast instant delivery.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 5500,
          stock: 35,
          credentialTemplate: 'CINE-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Ad-Free Music Premium',
          shortSpec: '30-day listening access',
          description: 'Enjoy offline downloads, playlists, and uninterrupted streaming with zero ads.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 3800,
          stock: 40,
          credentialTemplate: 'MUSC-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    },
  },
  {
    keywords: ['software', 'dev', 'code', 'key', 'license', 'windows', 'office', 'canva', 'adobe', 'tool', 'api', 'chatgpt'],
    draft: {
      name: 'Software Keys & Dev Tools',
      icon: 'code',
      description: 'Verified software licenses, productivity passes, and creator tool keys ready to activate.',
      badgeTag: 'PRO',
      accentColor: '#0284C7',
      heroBadge: 'Verified Licenses',
      heroSubtitle: 'Upgrade your workflow with genuine activation keys, design apps, and setup tips.',
      layoutStyle: 'grid',
      gradientFrom: '#0C4A6E',
      gradientTo: '#0284C7',
      ctaLabel: 'Get Key',
      sectionNotice: 'Copy your activation key directly from Orders and follow the product guide for quick activation.',
      highlights: [
        { label: 'Format', value: 'License Key' },
        { label: 'Setup', value: 'Guided Steps' },
        { label: 'Delivery', value: 'Instant Vault' },
        { label: 'Warranty', value: 'Team Backed' },
      ],
      infoBlocks: [
        {
          title: 'Quick activation checklist',
          body: 'Download the official installer first, paste your license key carefully without extra spaces, and save a backup copy.',
        },
        {
          title: 'Safe replacement policy',
          body: 'Undelivered or invalid keys qualify for quick review and wallet refund through Support Desk.',
        },
      ],
      categories: ['OS & Office', 'Design', 'Dev Tools'],
      products: [
        {
          title: 'Windows 11 Pro License Key',
          shortSpec: '1 PC · digital activation key',
          description: 'Genuine digital activation key for Windows 11 Pro with clear setup instructions.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 11500,
          stock: 30,
          credentialTemplate: 'WIN11-{{KEY4}}-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Canva Pro Team Access',
          shortSpec: 'Design suite · instant invite',
          description: 'Unlock premium templates, Magic Resize, Brand Kit, and background remover tools.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 4500,
          stock: 45,
          credentialTemplate: 'CNVA-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Office 365 Productivity Pack',
          shortSpec: 'Word, Excel, PowerPoint + cloud',
          description: 'Full productivity suite ready for desktop, web, and mobile devices.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 9000,
          stock: 25,
          credentialTemplate: 'OFF365-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    },
  },
  {
    keywords: ['creator', 'growth', 'pack', 'social', 'followers', 'agency', 'marketing', 'brand', 'content', 'tier'],
    draft: {
      name: 'Creator Growth Packs',
      icon: 'trophy',
      description: 'Structured growth packages, brand kits, and campaign tiers built for active creators.',
      badgeTag: 'NEW',
      accentColor: '#0F766E',
      heroBadge: 'Growth Tiers',
      heroSubtitle: 'Scale your reach with curated service tiers, clear deliverables, and fast team handling.',
      layoutStyle: 'list',
      gradientFrom: '#0F172A',
      gradientTo: '#0F766E',
      ctaLabel: 'Select Pack',
      sectionNotice: 'Keep your profile set to public during fulfillment so orders process smoothly.',
      highlights: [
        { label: 'Tiers', value: 'Starter–VIP' },
        { label: 'Start Time', value: 'Fast Queue' },
        { label: 'Support', value: 'Dedicated' },
        { label: 'Tracking', value: 'Orders Tab' },
      ],
      infoBlocks: [
        {
          title: 'How fulfillment works',
          body: 'After selecting a growth pack, your confirmation code and delivery instructions appear instantly in Orders.',
        },
        {
          title: 'Best results tip',
          body: 'Pair regular posting with steady engagement tiers for the most natural audience growth.',
        },
      ],
      categories: ['Starter', 'Growth', 'Agency'],
      products: [
        {
          title: 'Starter Creator Kickoff Pack',
          shortSpec: 'Ideal for new pages & channels',
          description: 'Balanced engagement kickoff package plus bio optimization checklist for emerging creators.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 6500,
          stock: 40,
          credentialTemplate: 'GROW-ST-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Pro Creator Momentum Tier',
          shortSpec: 'Weekly push & content hooks',
          description: 'Enhanced reach tier designed to lift discovery and engagement on key campaign posts.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 15000,
          stock: 25,
          credentialTemplate: 'GROW-PR-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Agency Brand Scale Bundle',
          shortSpec: 'Multi-channel priority handling',
          description: 'Full-service growth bundle tailored for brands, agencies, and high-volume launches.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 32000,
          stock: 15,
          credentialTemplate: 'GROW-AG-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    },
  },
  {
    keywords: ['gift', 'card', 'apple', 'itunes', 'amazon', 'google play', 'voucher'],
    draft: {
      name: 'Digital Gift Cards',
      icon: 'gift',
      description: 'Global digital gift cards and store vouchers delivered immediately to your Orders vault.',
      badgeTag: 'INSTANT',
      accentColor: '#7C3AED',
      heroBadge: 'Verified Vouchers',
      heroSubtitle: 'Purchase Apple, Amazon, Steam, and Google Play gift cards with instant code delivery.',
      layoutStyle: 'grid',
      gradientFrom: '#4C1D95',
      gradientTo: '#2563EB',
      ctaLabel: 'Buy Card',
      sectionNotice: 'Check the card currency and country tag carefully before checkout.',
      highlights: [
        { label: 'Delivery', value: 'Instant Code' },
        { label: 'Currency', value: 'USD / Global' },
        { label: 'Security', value: 'Checked PIN' },
        { label: 'Protection', value: 'Refund Backed' },
      ],
      infoBlocks: [
        {
          title: 'Where do I find my code?',
          body: 'Your voucher code is saved privately inside your Orders tab right after payment.',
        },
        {
          title: 'Region check reminder',
          body: 'Most gift cards are region-locked (for example, US cards work on US store accounts only).',
        },
      ],
      categories: ['Apple', 'Amazon', 'Steam', 'Google Play'],
      products: [
        {
          title: 'Apple / iTunes $10 Gift Card',
          shortSpec: 'US Region · instant PIN',
          description: 'Fund your US Apple ID for App Store apps, iCloud storage, and subscriptions.',
          buyWarning: 'Works on US Apple ID accounts only.',
          buyWarningLevel: 'info',
          price: 16500,
          stock: 30,
          credentialTemplate: 'APL-{{KEY4}}-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Amazon $15 eGift Card',
          shortSpec: 'US Store digital balance',
          description: 'Shop millions of items on Amazon US with an instant redeemable digital balance code.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 24500,
          stock: 20,
          credentialTemplate: 'AMZ-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: 'Steam Wallet $10 Code',
          shortSpec: 'PC gaming digital voucher',
          description: 'Add funds to your Steam wallet to purchase PC games, DLC, and community items.',
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 16500,
          stock: 25,
          credentialTemplate: 'STM-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    },
  },
];

const COLOR_PALETTES: Array<{ words: string[]; from: string; to: string; accent: string; label: string }> = [
  { words: ['dark', 'black', 'midnight', 'bold', 'slate'], from: '#0F172A', to: '#1E3A8A', accent: '#2563EB', label: 'dark midnight blue' },
  { words: ['purple', 'violet', 'indigo'], from: '#4C1D95', to: '#7C3AED', accent: '#7C3AED', label: 'royal purple' },
  { words: ['green', 'emerald', 'teal', 'mint'], from: '#064E3B', to: '#10B981', accent: '#059669', label: 'emerald green' },
  { words: ['red', 'rose', 'crimson', 'fire'], from: '#881337', to: '#E11D48', accent: '#E11D48', label: 'crimson rose' },
  { words: ['orange', 'amber', 'gold', 'warm'], from: '#92400E', to: '#F59E0B', accent: '#D97706', label: 'warm amber gold' },
  { words: ['blue', 'sky', 'ocean', 'cyan'], from: '#1D4ED8', to: '#0EA5E9', accent: '#0284C7', label: 'electric blue' },
];

export function buildSmartSectionTemplateResponse(params: {
  message: string;
  currentDraft?: Partial<AiSectionDraft> | null;
}): AiSectionChatResponse {
  const rawMsg = params.message.trim();
  const lower = rawMsg.toLowerCase();
  const hasExisting =
    Boolean(params.currentDraft) &&
    Boolean(params.currentDraft?.name) &&
    params.currentDraft?.name !== 'New Section';

  // Detect matched preset when creating or switching topic
  const matchedPreset = SMART_SECTION_PRESETS.find((p) =>
    p.keywords.some((kw) => lower.includes(kw)),
  );

  // If refining an existing draft without requesting a whole new niche preset
  const isRefinementOnly =
    hasExisting &&
    !lower.startsWith('create ') &&
    !lower.startsWith('build ') &&
    !lower.startsWith('design ') &&
    !matchedPreset;

  let draft: AiSectionDraft;
  const changes: string[] = [];

  if (isRefinementOnly && params.currentDraft) {
    draft = sanitizeSectionDraft(params.currentDraft as Record<string, unknown>);
  } else if (matchedPreset) {
    draft = sanitizeSectionDraft({
      ...matchedPreset.draft,
      active: true,
      defaultBuyWarning: '',
      defaultBuyWarningLevel: 'serious',
      aiNotes: 'Created with Built-In Template Designer',
    });
    changes.push(`designed the "${draft.name}" section with ${draft.products.length} starter items`);
  } else {
    // Derive a clean section name from the admin's prompt
    const cleanedTitle = rawMsg
      .replace(/^(create|design|build|make|add)\s+(a|an|the)?\s*/i, '')
      .replace(/\s+section.*$/i, '')
      .trim()
      .slice(0, 36);
    const sectionName = cleanedTitle
      ? cleanedTitle.replace(/\b\w/g, (c) => c.toUpperCase())
      : 'Featured Digital Deals';
    draft = sanitizeSectionDraft({
      name: sectionName,
      icon: 'sparkles',
      description: `Curated ${sectionName} offers with instant wallet delivery and refund protection.`,
      badgeTag: 'NEW',
      accentColor: '#0077FF',
      heroBadge: 'Featured Collection',
      heroSubtitle: `Explore verified ${sectionName.toLowerCase()} options delivered straight to your Orders vault.`,
      layoutStyle: 'grid',
      gradientFrom: '#1D4ED8',
      gradientTo: '#0EA5E9',
      ctaLabel: 'Buy Now',
      sectionNotice: 'All items in this section include non-delivery refund protection.',
      highlights: [
        { label: 'Delivery', value: 'Instant' },
        { label: 'Payment', value: 'Wallet Pay' },
        { label: 'Coverage', value: 'Protected' },
        { label: 'Support', value: '24/7 Team' },
      ],
      infoBlocks: [
        {
          title: 'How ordering works',
          body: 'Pick an item, confirm quantity using your wallet balance, and access your delivery inside Orders.',
        },
        {
          title: 'Need assistance?',
          body: 'Open a ticket in the Support Desk anytime if you have questions before or after buying.',
        },
      ],
      categories: ['Featured', 'Popular', 'Starter'],
      active: true,
      products: [
        {
          title: `${sectionName} — Starter Pack`,
          shortSpec: 'Entry tier · instant delivery',
          description: `Great starting option for ${sectionName.toLowerCase()} with quick automated delivery.`,
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 3500,
          stock: 40,
          credentialTemplate: 'ST-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: `${sectionName} — Pro Pack`,
          shortSpec: 'Best value popular tier',
          description: `Expanded ${sectionName.toLowerCase()} package built for regular buyers.`,
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 8500,
          stock: 25,
          credentialTemplate: 'PR-{{KEY4}}-{{RAND4}}',
          active: true,
        },
        {
          title: `${sectionName} — VIP Bundle`,
          shortSpec: 'Top tier priority access',
          description: `Complete ${sectionName.toLowerCase()} bundle with maximum value and priority team support.`,
          buyWarning: '',
          buyWarningLevel: 'info',
          price: 18000,
          stock: 15,
          credentialTemplate: 'VP-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    });
    changes.push(`built a custom "${draft.name}" section with 3 starter items`);
  }

  // Apply explicit layout requests
  if (lower.includes('spotlight')) {
    draft.layoutStyle = 'spotlight';
    changes.push('switched layout to spotlight');
  } else if (lower.includes('compact')) {
    draft.layoutStyle = 'compact';
    changes.push('switched layout to compact');
  } else if (lower.includes('list')) {
    draft.layoutStyle = 'list';
    changes.push('switched layout to list');
  } else if (lower.includes('grid')) {
    draft.layoutStyle = 'grid';
    changes.push('switched layout to grid');
  }

  // Apply explicit color/theme requests
  const matchedColor = COLOR_PALETTES.find((pal) =>
    pal.words.some((w) => lower.includes(w)),
  );
  if (matchedColor) {
    draft.gradientFrom = matchedColor.from;
    draft.gradientTo = matchedColor.to;
    draft.accentColor = matchedColor.accent;
    changes.push(`updated colors to ${matchedColor.label}`);
  }

  // Apply "add more items / products" request
  if (/(add|more)\s+\d*\s*(item|product|card|tier|pack)/i.test(lower)) {
    const countMatch = lower.match(/\b([1-4])\b/);
    const addCount = countMatch ? Number(countMatch[1]) : 2;
    const baseIdx = draft.products.length;
    for (let i = 0; i < addCount && draft.products.length < 12; i++) {
      const n = baseIdx + i + 1;
      draft.products.push({
        title: `${draft.name} — Option #${n}`,
        shortSpec: 'Instant digital delivery',
        description: `Additional ${draft.name.toLowerCase()} option ready to customize with your own pricing and stock.`,
        buyWarning: '',
        buyWarningLevel: 'info',
        price: 2500 + n * 1500,
        stock: 25,
        credentialTemplate: `ITEM-${n}-{{KEY4}}-{{RAND4}}`,
        active: true,
      });
    }
    changes.push(`added ${addCount} more item(s)`);
  }

  // Apply FAQ / how-it-works request
  if (lower.includes('faq') || lower.includes('how it works') || lower.includes('guide') || lower.includes('block')) {
    if (draft.infoBlocks.length < 4) {
      draft.infoBlocks.push(
        {
          title: 'Fast delivery & tracking',
          body: 'Every purchase appears immediately in your Orders vault and is covered by our refund guarantee.',
        },
        {
          title: 'Safe payment via wallet',
          body: 'Top up your wallet once and check out in one tap across every section of the store.',
        },
      );
      draft.infoBlocks = draft.infoBlocks.slice(0, 4);
      changes.push('added helpful FAQ & guide blocks');
    }
  }

  const summary =
    changes.length > 0
      ? `Done! I ${changes.join(', ')}. Review the live preview and click Publish / Save Changes whenever ready.`
      : `I refreshed your "${draft.name}" section using the built-in template designer. You can keep asking for layout, color, FAQ, or item updates, or fine-tune everything directly.`;

  return {
    reply: summary,
    draft,
    modelUsed: 'built-in-template',
  };
}

