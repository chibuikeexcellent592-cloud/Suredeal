import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Info,
  LayoutGrid,
  List,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch, formatNaira } from '../../lib/api';
import { getSectionIconComponent } from '../../lib/sectionIcons';
import {
  ALLOWED_LAYOUT_STYLES,
  ALLOWED_SECTION_ICONS,
  DEFAULT_SECTION_APPEARANCE,
  DEFAULT_SECTION_BLOCK_ORDER,
  sanitizeAppearance,
  sanitizeBlockOrder,
  sanitizeHiddenBlocks,
  type AiSectionChatResponse,
  type AiSectionChatTurn,
  type AiSectionDraft,
  type AiSectionDraftProduct,
} from '../../../shared/aiSectionBuilder';
import type {
  CustomSection,
  CustomSectionAppearance,
  CustomSectionBlockType,
  CustomSectionChatMessage,
  CustomSectionLayoutStyle,
} from '../../types';
import type { AdminOverviewPayload } from './AdminCatalogAndCms';

interface AdminAiSectionStudioProps {
  data: AdminOverviewPayload;
  onRefresh: () => Promise<void>;
}

const STARTER_PROMPTS = [
  'Create a Gaming Top-Ups section with PUBG UC, Free Fire diamonds, and PlayStation gift cards using a compact layout.',
  'Design a VIP Streaming Bundles section with a spotlight layout, bold dark-blue gradient, highlights, and FAQ blocks.',
  'Build a Software Keys & Dev Tools section with setup guide tips, categories, and realistic starter licenses.',
  'Create a Creator Growth Packs section using a clean list layout with service tiers and delivery instructions.',
];

const REFINEMENT_CHIPS = [
  'Add 2 more realistic products',
  'Switch to spotlight layout',
  'Make the gradient bolder & modern',
  'Add helpful FAQ / how-it-works blocks',
];

const LAYOUT_META: Record<
  CustomSectionLayoutStyle,
  { label: string; desc: string }
> = {
  grid: { label: 'Grid', desc: 'Classic card grid' },
  spotlight: { label: 'Spotlight', desc: 'Featured hero card + grid' },
  list: { label: 'List', desc: 'Wide rows with full copy' },
  compact: { label: 'Compact', desc: 'Fast-scan dense grid' },
};

const BLOCK_LABELS: Record<CustomSectionBlockType, string> = {
  hero: 'Hero Banner',
  notice: 'Notice Strip',
  categories: 'Category Filter',
  products: 'Products / Items',
  infoBlocks: 'FAQ & Info Blocks',
};

function createEmptyDraft(): AiSectionDraft {
  return {
    name: 'New Section',
    icon: 'sparkles',
    description: 'Describe what this section should do in the AI chat to design it automatically.',
    badgeTag: '',
    accentColor: '#0077FF',
    heroBadge: 'Featured Section',
    heroSubtitle: '',
    layoutStyle: 'grid',
    gradientFrom: '#0077FF',
    gradientTo: '#0EA5E9',
    ctaLabel: 'Buy Now',
    sectionNotice: '',
    highlights: [],
    infoBlocks: [],
    categories: [],
    blockOrder: [...DEFAULT_SECTION_BLOCK_ORDER],
    hiddenBlocks: [],
    appearance: { ...DEFAULT_SECTION_APPEARANCE },
    defaultBuyWarning: '',
    defaultBuyWarningLevel: 'serious',
    aiNotes: '',
    active: true,
    products: [],
  };
}

function sectionToDraft(section: CustomSection): AiSectionDraft {
  return {
    name: section.name,
    icon: section.icon || 'sparkles',
    description: section.description || '',
    badgeTag: section.badgeTag || '',
    accentColor: section.accentColor || '#0077FF',
    heroBadge: section.heroBadge || 'Featured Section',
    heroSubtitle: section.heroSubtitle || '',
    layoutStyle: section.layoutStyle || 'grid',
    gradientFrom: section.gradientFrom || section.accentColor || '#0077FF',
    gradientTo: section.gradientTo || '#0EA5E9',
    ctaLabel: section.ctaLabel || 'Buy Now',
    sectionNotice: section.sectionNotice || '',
    highlights: Array.isArray(section.highlights) ? section.highlights.map((h) => ({ ...h })) : [],
    infoBlocks: Array.isArray(section.infoBlocks) ? section.infoBlocks.map((b) => ({ ...b })) : [],
    categories: Array.isArray(section.categories) ? [...section.categories] : [],
    blockOrder: sanitizeBlockOrder(section.blockOrder),
    hiddenBlocks: sanitizeHiddenBlocks(section.hiddenBlocks),
    appearance: sanitizeAppearance(section.appearance),
    defaultBuyWarning: section.defaultBuyWarning || '',
    defaultBuyWarningLevel: section.defaultBuyWarningLevel || 'serious',
    aiNotes: section.aiNotes || '',
    active: section.active !== false,
    products: (section.products || []).map((p) => ({
      id: p.id,
      title: p.title,
      shortSpec: p.shortSpec || '',
      description: p.description || '',
      buyWarning: p.buyWarning || '',
      buyWarningLevel: p.buyWarningLevel || 'serious',
      price: p.price,
      stock: p.stock,
      imageUrl: p.imageUrl || '',
      logoUrl: p.logoUrl || '',
      bounceLogo: Boolean(p.bounceLogo),
      credentialTemplate: p.credentialTemplate || 'ACCESS-{{KEY4}}-{{RAND4}}',
      active: p.active !== false,
    })),
  };
}

function createChatMessage(
  role: 'user' | 'assistant',
  content: string,
): CustomSectionChatMessage {
  return {
    role,
    content,
    createdAt: new Date().toISOString(),
  };
}

export function AdminAiSectionStudio({ data, onRefresh }: AdminAiSectionStudioProps) {
  const { notify, refreshCatalog } = useApp();
  const symbol = data.settings.currencySymbol || '₦';
  const sections = data.customSections || [];

  const [selectedId, setSelectedId] = useState<string>('new');
  const [draft, setDraft] = useState<AiSectionDraft>(createEmptyDraft);
  const [chatHistory, setChatHistory] = useState<CustomSectionChatMessage[]>([]);
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [chatError, setChatError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [lastModel, setLastModel] = useState('');
  const [rightTab, setRightTab] = useState<'preview' | 'customize'>('preview');
  const [mobilePane, setMobilePane] = useState<'chat' | 'preview'>('chat');
  const [previewCategory, setPreviewCategory] = useState<string>('All');
  const [categoryInput, setCategoryInput] = useState('');
  const [draggingBlock, setDraggingBlock] = useState<CustomSectionBlockType | null>(null);
  const [dragOverBlock, setDragOverBlock] = useState<CustomSectionBlockType | null>(null);
  const [draggingProdIdx, setDraggingProdIdx] = useState<number | null>(null);
  const [dragOverProdIdx, setDragOverProdIdx] = useState<number | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const selectedSection = useMemo(
    () => (selectedId === 'new' ? null : sections.find((s) => s.id === selectedId) || null),
    [sections, selectedId],
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatHistory.length, sending]);

  useEffect(() => {
    if (previewCategory !== 'All' && !draft.categories.includes(previewCategory)) {
      setPreviewCategory('All');
    }
  }, [draft.categories, previewCategory]);

  const selectNewSection = () => {
    setSelectedId('new');
    setDraft(createEmptyDraft());
    setChatHistory([]);
    setChatError('');
    setConfirmDelete(false);
    setDirty(false);
    setLastModel('');
    setPreviewCategory('All');
    setMobilePane('chat');
  };

  const selectExistingSection = (sec: CustomSection) => {
    setSelectedId(sec.id);
    setDraft(sectionToDraft(sec));
    setChatHistory(Array.isArray(sec.chatHistory) ? sec.chatHistory : []);
    setChatError('');
    setConfirmDelete(false);
    setDirty(false);
    setLastModel('');
    setPreviewCategory('All');
  };

  const updateDraft = <K extends keyof AiSectionDraft>(key: K, value: AiSectionDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const blockOrder = useMemo(
    () => sanitizeBlockOrder(draft.blockOrder),
    [draft.blockOrder],
  );
  const hiddenBlocks = useMemo(
    () => sanitizeHiddenBlocks(draft.hiddenBlocks),
    [draft.hiddenBlocks],
  );
  const hiddenSet = useMemo(() => new Set(hiddenBlocks), [hiddenBlocks]);
  const appearance = useMemo(
    () => sanitizeAppearance(draft.appearance),
    [draft.appearance],
  );

  const updateAppearance = (patch: Partial<CustomSectionAppearance>) => {
    setDraft((prev) => ({
      ...prev,
      appearance: { ...sanitizeAppearance(prev.appearance), ...patch },
    }));
    setDirty(true);
  };

  const reorderBlocks = (source: CustomSectionBlockType, target: CustomSectionBlockType) => {
    if (source === target) return;
    const next = [...blockOrder];
    const fromIdx = next.indexOf(source);
    const toIdx = next.indexOf(target);
    if (fromIdx === -1 || toIdx === -1) return;
    next.splice(fromIdx, 1);
    next.splice(toIdx, 0, source);
    updateDraft('blockOrder', next);
  };

  const moveBlock = (blockKey: CustomSectionBlockType, dir: -1 | 1) => {
    const next = [...blockOrder];
    const idx = next.indexOf(blockKey);
    const targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= next.length) return;
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    updateDraft('blockOrder', next);
  };

  const toggleBlockVisibility = (blockKey: CustomSectionBlockType) => {
    const next = hiddenSet.has(blockKey)
      ? hiddenBlocks.filter((b) => b !== blockKey)
      : [...hiddenBlocks, blockKey];
    updateDraft('hiddenBlocks', next);
  };

  const reorderProducts = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setDraft((prev) => {
      const next = [...prev.products];
      if (fromIdx >= next.length || toIdx >= next.length) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, products: next };
    });
    setDirty(true);
  };

  const handleSendChat = async (overrideText?: string) => {
    const prompt = (overrideText ?? messageInput).trim();
    if (!prompt || sending) return;

    const userMsg = createChatMessage('user', prompt);

    const historyPayload: AiSectionChatTurn[] = chatHistory.slice(-12).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setChatHistory((prev) => [...prev, userMsg]);
    if (!overrideText) setMessageInput('');
    setChatError('');
    setSending(true);

    try {
      const hasContent =
        chatHistory.length > 0 ||
        selectedId !== 'new' ||
        draft.products.length > 0 ||
        draft.name !== 'New Section';

      const res = await apiFetch<AiSectionChatResponse>('/api/admin/ai-sections/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: prompt,
          history: historyPayload,
          currentDraft: hasContent ? draft : undefined,
        }),
      });

      const assistantMsg = createChatMessage('assistant', res.reply);

      setChatHistory((prev) => [...prev, assistantMsg]);
      setDraft(res.draft);
      setLastModel(res.modelUsed || '');
      setDirty(true);
      setRightTab('preview');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not reach the AI section designer. Please try again.';
      setChatError(msg);
      // Remove the unsent user bubble if the API failed so the user can retry cleanly
      setChatHistory((prev) => prev.filter((m) => m !== userMsg));
      if (!overrideText) setMessageInput(prompt);
    } finally {
      setSending(false);
    }
  };

  const handleSave = async () => {
    if (!draft.name.trim()) {
      notify('Please give this section a name before saving.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...draft,
        name: draft.name.trim(),
        chatHistory: chatHistory.slice(-30),
        products: draft.products.map((p) => ({
          ...p,
          price: Math.max(50, Math.round(Number(p.price) || 0)),
          stock: Math.max(0, Math.floor(Number(p.stock) || 0)),
        })),
      };

      if (selectedId === 'new') {
        const res = await apiFetch<{ section: CustomSection }>('/api/admin/sections', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await Promise.all([onRefresh(), refreshCatalog()]);
        setSelectedId(res.section.id);
        setDraft(sectionToDraft(res.section));
        setChatHistory(res.section.chatHistory || chatHistory);
        setDirty(false);
        notify(`"${res.section.name}" published to your storefront!`, 'success');
      } else {
        const res = await apiFetch<{ section: CustomSection }>(
          `/api/admin/sections/${selectedId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        );
        await Promise.all([onRefresh(), refreshCatalog()]);
        setDraft(sectionToDraft(res.section));
        setChatHistory(res.section.chatHistory || chatHistory);
        setDirty(false);
        notify(`"${res.section.name}" updated.`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save section', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (selectedId === 'new') return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/sections/${selectedId}`, { method: 'DELETE' });
      await Promise.all([onRefresh(), refreshCatalog()]);
      notify('Section deleted.', 'success');
      selectNewSection();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete section', 'error');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const updateProduct = (index: number, patch: Partial<AiSectionDraftProduct>) => {
    setDraft((prev) => ({
      ...prev,
      products: prev.products.map((p, idx) => (idx === index ? { ...p, ...patch } : p)),
    }));
    setDirty(true);
  };

  const addEmptyProduct = () => {
    setDraft((prev) => ({
      ...prev,
      products: [
        ...prev.products,
        {
          title: `New Item #${prev.products.length + 1}`,
          shortSpec: 'Instant delivery',
          description: '',
          buyWarning: '',
          buyWarningLevel: 'serious',
          price: 2500,
          stock: 25,
          credentialTemplate: 'ACCESS-{{KEY4}}-{{RAND4}}',
          active: true,
        },
      ],
    }));
    setDirty(true);
  };

  const removeProduct = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      products: prev.products.filter((_, idx) => idx !== index),
    }));
    setDirty(true);
  };

  const addCategory = () => {
    const clean = categoryInput.trim().slice(0, 24);
    if (!clean) return;
    if (draft.categories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setCategoryInput('');
      return;
    }
    if (draft.categories.length >= 6) {
      notify('Maximum 6 categories per section.', 'error');
      return;
    }
    updateDraft('categories', [...draft.categories, clean]);
    setCategoryInput('');
  };

  const DraftIcon = getSectionIconComponent(draft.icon);
  const heroGradientStyle = {
    background: `linear-gradient(135deg, ${draft.gradientFrom || '#0077FF'}, ${draft.gradientTo || '#0EA5E9'})`,
  };

  const previewProducts = useMemo(() => {
    const activeOnes = draft.products.filter((p) => p.active !== false);
    if (previewCategory === 'All') return activeOnes;
    const kw = previewCategory.toLowerCase();
    const matched = activeOnes.filter(
      (p) =>
        p.title.toLowerCase().includes(kw) ||
        p.shortSpec.toLowerCase().includes(kw) ||
        p.description.toLowerCase().includes(kw),
    );
    return matched.length > 0 ? matched : activeOnes;
  }, [draft.products, previewCategory]);

  return (
    <div className="space-y-5 pb-8">
      {/* Studio Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Wand2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                AI Section Studio
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Drag and drop blocks &amp; cards to control how this section appears, style corners and colors live, or chat with AI to generate and refine content.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => updateDraft('active', !draft.active)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                draft.active
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {draft.active ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {draft.active ? 'Live' : 'Hidden'}
            </button>

            {selectedId !== 'new' && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}

            {selectedId !== 'new' && confirmDelete && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50">
                <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                  Remove?
                </span>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {deleting ? '...' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-700 hover:to-sky-600 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50 transition-all cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : selectedId === 'new' ? (
                <Sparkles className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {saving
                ? 'Saving...'
                : selectedId === 'new'
                  ? 'Publish Section'
                  : 'Save Changes'}
            </button>
          </div>
        </div>

        {/* Section Selector Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={selectNewSection}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
              selectedId === 'new'
                ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            New Section
          </button>

          {sections.map((sec) => {
            const Icon = getSectionIconComponent(sec.icon);
            const active = selectedId === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => selectExistingSection(sec)}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900 shadow-xs'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{sec.name}</span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                    active
                      ? 'bg-white/20 dark:bg-slate-900/15'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {(sec.products || []).length}
                </span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sec.active !== false ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {(dirty || lastModel || selectedSection) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <span>
                Mode:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {selectedSection ? `Editing "${selectedSection.name}"` : 'Creating new section'}
                </strong>
              </span>
              <span>·</span>
              <span>
                Layout:{' '}
                <strong className="text-slate-700 dark:text-slate-200 capitalize">
                  {draft.layoutStyle}
                </strong>
              </span>
              <span>·</span>
              <span>
                Items:{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {draft.products.length}
                </strong>
              </span>
              {lastModel && (
                <>
                  <span>·</span>
                  <span>Designed with {lastModel}</span>
                </>
              )}
            </div>
            {dirty && (
              <span className="font-bold text-amber-600 dark:text-amber-400">
                Unsaved changes — click {selectedId === 'new' ? 'Publish Section' : 'Save Changes'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Mobile Pane Switcher */}
      <div className="grid grid-cols-2 gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('chat')}
          className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
            mobilePane === 'chat'
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          AI Designer Chat
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('preview')}
          className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
            mobilePane === 'preview'
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <Eye className="w-4 h-4" />
          Preview & Edit
        </button>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: AI Design Chat */}
        <section
          className={`lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xs flex flex-col overflow-hidden h-[680px] ${
            mobilePane === 'chat' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  Section Designer AI
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Server-side powered · live preview updates automatically
                </p>
              </div>
            </div>
            {chatHistory.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setChatHistory([]);
                  setChatError('');
                }}
                title="Clear conversation"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {chatHistory.length === 0 ? (
              <div className="space-y-4 py-2">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Describe what this section should do
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Tell me the niche, tone, colors, layout style, and types of products or guides you want. You can keep chatting to refine anything before publishing.
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                    Starter ideas
                  </p>
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => handleSendChat(prompt)}
                      className="w-full text-left p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 text-xs text-slate-700 dark:text-slate-200 leading-relaxed transition-all cursor-pointer disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {chatHistory.map((msg, idx) => (
                  <div
                    key={`${msg.role}-${msg.createdAt}-${idx}`}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] px-3.5 py-2.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed whitespace-pre-line ${
                        msg.role === 'user'
                          ? 'bg-blue-600 text-white rounded-br-sm'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm'
                      }`}
                    >
                      {msg.content}
                    </div>
                  </div>
                ))}
              </>
            )}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-slate-100 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  Designing section & items...
                </div>
              </div>
            )}

            {chatError && (
              <div className="p-3 rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                {chatError}
              </div>
            )}

            {lastModel === 'built-in-template' && !sending && (
              <div className="p-3 rounded-2xl border border-sky-200 dark:border-sky-900/70 bg-sky-50/90 dark:bg-sky-950/40 text-[11px] text-sky-800 dark:text-sky-200 leading-relaxed">
                Using built-in template designer (works instantly without a key). For full live AI replies on Cloudflare Workers, add{' '}
                <strong className="font-mono">GEMINI_API_KEY</strong> under{' '}
                <strong>Workers &amp; Pages → suredeal → Settings → Variables and Secrets</strong>.
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0 bg-slate-50/60 dark:bg-slate-950/40">
            {chatHistory.length > 0 && !sending && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {REFINEMENT_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleSendChat(chip)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendChat();
                  }
                }}
                placeholder={
                  chatHistory.length === 0
                    ? 'e.g. Create a Gift Cards section with Apple, Steam, and Amazon cards...'
                    : 'Ask to change colors, layout, copy, or add/edit products...'
                }
                className="flex-1 resize-none rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <button
                type="button"
                disabled={sending || !messageInput.trim()}
                onClick={() => handleSendChat()}
                className="w-11 h-11 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                aria-label="Send message"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT PANE: Live Preview & Quick Customize */}
        <section
          className={`lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xs flex flex-col overflow-hidden min-h-[680px] ${
            mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setRightTab('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  rightTab === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <GripVertical className="w-3.5 h-3.5" />
                Drag &amp; Drop Builder
              </button>
              <button
                type="button"
                onClick={() => setRightTab('customize')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  rightTab === 'customize'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Fine-Tune Details
              </button>
            </div>

            <div className="flex items-center gap-1">
              {ALLOWED_LAYOUT_STYLES.map((style) => (
                <button
                  key={style}
                  type="button"
                  title={LAYOUT_META[style].desc}
                  onClick={() => updateDraft('layoutStyle', style)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                    draft.layoutStyle === style
                      ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                      : 'border-transparent text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {style === 'list' ? (
                    <List className="w-3 h-3" />
                  ) : (
                    <LayoutGrid className="w-3 h-3" />
                  )}
                  <span className="hidden sm:inline">{LAYOUT_META[style].label}</span>
                </button>
              ))}
            </div>
          </div>

          {rightTab === 'preview' ? (() => {
            const cardRadiusClass =
              appearance.cardRadius === '2xl'
                ? 'rounded-[28px]'
                : appearance.cardRadius === 'md'
                  ? 'rounded-xl'
                  : 'rounded-2xl';
            const btnShapeClass =
              appearance.buttonStyle === 'pill' ? 'rounded-full' : 'rounded-xl';
            const gridColsClass =
              draft.layoutStyle === 'compact'
                ? appearance.gridColumns === 2
                  ? 'grid grid-cols-2 gap-2.5'
                  : appearance.gridColumns === 4
                    ? 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'
                    : 'grid grid-cols-2 sm:grid-cols-3 gap-2.5'
                : appearance.gridColumns === 2
                  ? 'grid grid-cols-1 sm:grid-cols-2 gap-3.5'
                  : appearance.gridColumns === 4
                    ? 'grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3'
                    : 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5';

            const renderDraggableShell = (
              blockKey: CustomSectionBlockType,
              idx: number,
              content: React.ReactNode,
            ) => {
              const isHidden = hiddenSet.has(blockKey);
              if (isHidden) return null;
              const isOver = dragOverBlock === blockKey && draggingBlock !== blockKey;
              return (
                <div
                  key={blockKey}
                  draggable
                  onDragStart={(e) => {
                    // Do not start block drag when dragging an inner product card
                    if ((e.target as HTMLElement)?.closest?.('[data-prod-card="1"]')) return;
                    setDraggingBlock(blockKey);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', `block:${blockKey}`);
                  }}
                  onDragOver={(e) => {
                    if (!draggingBlock || draggingBlock === blockKey) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setDragOverBlock(blockKey);
                  }}
                  onDragLeave={() => {
                    if (dragOverBlock === blockKey) setDragOverBlock(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggingBlock && draggingBlock !== blockKey) {
                      reorderBlocks(draggingBlock, blockKey);
                    }
                    setDraggingBlock(null);
                    setDragOverBlock(null);
                  }}
                  onDragEnd={() => {
                    setDraggingBlock(null);
                    setDragOverBlock(null);
                  }}
                  className={`group relative rounded-2xl transition-all ${
                    isOver
                      ? 'ring-2 ring-dashed ring-blue-500 ring-offset-2 dark:ring-offset-slate-900 scale-[1.01]'
                      : draggingBlock === blockKey
                        ? 'opacity-50'
                        : ''
                  }`}
                >
                  {/* Drag Handle Bar */}
                  <div className="mb-1.5 flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 text-[10px] font-bold text-slate-500">
                    <span className="inline-flex items-center gap-1.5 cursor-grab active:cursor-grabbing select-none">
                      <GripVertical className="w-3.5 h-3.5 text-blue-600" />
                      <span className="uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        {BLOCK_LABELS[blockKey]}
                      </span>
                      <span className="hidden sm:inline font-normal text-slate-400">
                        · drag to reorder
                      </span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveBlock(blockKey, -1)}
                        className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        title="Move up"
                        aria-label={`Move ${BLOCK_LABELS[blockKey]} up`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === blockOrder.length - 1}
                        onClick={() => moveBlock(blockKey, 1)}
                        className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        title="Move down"
                        aria-label={`Move ${BLOCK_LABELS[blockKey]} down`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleBlockVisibility(blockKey)}
                        className="p-1 rounded-md hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 cursor-pointer"
                        title="Hide block"
                        aria-label={`Hide ${BLOCK_LABELS[blockKey]}`}
                      >
                        <EyeOff className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {content}
                </div>
              );
            };

            const renderProductCardProps = (globalIdx: number) => ({
              'data-prod-card': '1',
              draggable: true,
              onDragStart: (e: React.DragEvent) => {
                e.stopPropagation();
                setDraggingBlock(null);
                setDraggingProdIdx(globalIdx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', `prod:${globalIdx}`);
              },
              onDragOver: (e: React.DragEvent) => {
                if (draggingProdIdx === null || draggingProdIdx === globalIdx) return;
                e.preventDefault();
                e.stopPropagation();
                setDragOverProdIdx(globalIdx);
              },
              onDrop: (e: React.DragEvent) => {
                if (draggingProdIdx === null) return;
                e.preventDefault();
                e.stopPropagation();
                reorderProducts(draggingProdIdx, globalIdx);
                setDraggingProdIdx(null);
                setDragOverProdIdx(null);
              },
              onDragEnd: () => {
                setDraggingProdIdx(null);
                setDragOverProdIdx(null);
              },
            });

            const heroClasses =
              appearance.heroStyle === 'soft'
                ? 'bg-gradient-to-b from-blue-50 via-sky-50/60 to-white dark:from-blue-950/45 dark:via-slate-900 dark:to-slate-900 border border-blue-200/80 dark:border-blue-800/60 text-slate-900 dark:text-white'
                : appearance.heroStyle === 'minimal'
                  ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white'
                  : 'text-white';
            const heroDarkText =
              appearance.heroStyle === 'soft' || appearance.heroStyle === 'minimal';

            return (
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/70 dark:bg-slate-950/40">
                {/* Visual Appearance Bar */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2.5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Appearance Controls
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        updateDraft('blockOrder', [...DEFAULT_SECTION_BLOCK_ORDER]);
                        updateDraft('hiddenBlocks', []);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Order
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {/* Hero Style */}
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {(['gradient', 'soft', 'minimal'] as const).map((hs) => (
                        <button
                          key={hs}
                          type="button"
                          onClick={() => updateAppearance({ heroStyle: hs })}
                          className={`px-2 py-1 rounded-md font-bold capitalize cursor-pointer ${
                            appearance.heroStyle === hs
                              ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {hs}
                        </button>
                      ))}
                    </div>

                    {/* Alignment */}
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => updateAppearance({ cardAlign: 'left' })}
                        className={`p-1 rounded-md cursor-pointer ${
                          appearance.cardAlign === 'left'
                            ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                            : 'text-slate-500'
                        }`}
                        title="Align left"
                      >
                        <AlignLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAppearance({ cardAlign: 'center' })}
                        className={`p-1 rounded-md cursor-pointer ${
                          appearance.cardAlign === 'center'
                            ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                            : 'text-slate-500'
                        }`}
                        title="Align center"
                      >
                        <AlignCenter className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Corners */}
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {([['md', 'Crisp'], ['xl', 'Rounded'], ['2xl', 'Soft']] as const).map(([r, label]) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => updateAppearance({ cardRadius: r })}
                          className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                            appearance.cardRadius === r
                              ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {/* Button Style */}
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {(['solid', 'soft', 'pill'] as const).map((bs) => (
                        <button
                          key={bs}
                          type="button"
                          onClick={() => updateAppearance({ buttonStyle: bs })}
                          className={`px-2 py-1 rounded-md font-bold capitalize cursor-pointer ${
                            appearance.buttonStyle === bs
                              ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {bs}
                        </button>
                      ))}
                    </div>

                    {/* Grid Columns */}
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {([2, 3, 4] as const).map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => updateAppearance({ gridColumns: col })}
                          className={`px-2 py-1 rounded-md font-bold cursor-pointer ${
                            appearance.gridColumns === col
                              ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {col}×
                        </button>
                      ))}
                    </div>

                    {/* Toggles */}
                    {(
                      [
                        ['showHeroBadge', 'Badge'],
                        ['showHighlights', 'Highlights'],
                        ['showStock', 'Stock'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => updateAppearance({ [key]: !appearance[key] })}
                        className={`px-2 py-1 rounded-lg border font-bold cursor-pointer ${
                          appearance[key]
                            ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-sky-300'
                            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Hidden Blocks Restore Strip */}
                  {hiddenBlocks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
                        Hidden:
                      </span>
                      {hiddenBlocks.map((bk) => (
                        <button
                          key={bk}
                          type="button"
                          onClick={() => toggleBlockVisibility(bk)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 hover:text-blue-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          Show {BLOCK_LABELS[bk]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Ordered Draggable Blocks */}
                <div className="space-y-4">
                  {blockOrder.map((blockKey, bIdx) => {
                    if (blockKey === 'hero') {
                      return renderDraggableShell(
                        'hero',
                        bIdx,
                        <div
                          style={appearance.heroStyle === 'gradient' ? heroGradientStyle : undefined}
                          className={`${cardRadiusClass} p-5 sm:p-6 shadow-sm space-y-4 ${heroClasses}`}
                        >
                          <div className={appearance.cardAlign === 'center' ? 'text-center' : ''}>
                            <div className="space-y-2 max-w-xl mx-auto">
                              {appearance.showHeroBadge && (
                                <div
                                  className={`inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-bold ${
                                    heroDarkText ? 'text-blue-600 dark:text-sky-400' : 'text-white/90'
                                  }`}
                                >
                                  <DraftIcon className="w-4 h-4" />
                                  <span>{draft.heroBadge || 'Featured Section'}</span>
                                  {draft.badgeTag && (
                                    <span
                                      className={`ml-1 px-1.5 py-0.5 rounded text-[10px] ${
                                        heroDarkText ? 'bg-blue-100 dark:bg-blue-950/70' : 'bg-white/20'
                                      }`}
                                    >
                                      {draft.badgeTag}
                                    </span>
                                  )}
                                </div>
                              )}
                              <h2 className="font-display text-2xl font-extrabold leading-tight">
                                {draft.name || 'New Section'}
                              </h2>
                              {(draft.heroSubtitle || draft.description) && (
                                <p
                                  className={`text-xs sm:text-sm leading-relaxed ${
                                    heroDarkText ? 'text-slate-600 dark:text-slate-300' : 'text-white/90'
                                  }`}
                                >
                                  {draft.heroSubtitle || draft.description}
                                </p>
                              )}
                            </div>
                          </div>

                          {appearance.showHighlights && draft.highlights.length > 0 && (
                            <div
                              className={`grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t ${
                                heroDarkText ? 'border-slate-200 dark:border-slate-800' : 'border-white/20'
                              }`}
                            >
                              {draft.highlights.map((h, i) => (
                                <div
                                  key={i}
                                  className={`rounded-xl px-3 py-2 ${
                                    heroDarkText
                                      ? 'bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700'
                                      : 'bg-white/15 backdrop-blur-xs'
                                  }`}
                                >
                                  <p
                                    className={`text-[10px] uppercase tracking-wider font-semibold ${
                                      heroDarkText ? 'text-slate-500' : 'text-white/80'
                                    }`}
                                  >
                                    {h.label}
                                  </p>
                                  <p
                                    className={`text-xs sm:text-sm font-extrabold mt-0.5 truncate ${
                                      heroDarkText ? 'text-slate-900 dark:text-white' : 'text-white'
                                    }`}
                                  >
                                    {h.value}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>,
                      );
                    }

                    if (blockKey === 'notice') {
                      if (!draft.sectionNotice) {
                        return renderDraggableShell(
                          'notice',
                          bIdx,
                          <div className="p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-slate-400 text-center">
                            Notice Strip (empty — add text in Fine-Tune Details or hide)
                          </div>,
                        );
                      }
                      return renderDraggableShell(
                        'notice',
                        bIdx,
                        <div
                          className={`flex items-start gap-2.5 p-3.5 ${cardRadiusClass} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200`}
                        >
                          <Info
                            className="w-4 h-4 shrink-0 mt-0.5"
                            style={{ color: draft.accentColor || '#0077FF' }}
                          />
                          <p className="leading-relaxed">{draft.sectionNotice}</p>
                        </div>,
                      );
                    }

                    if (blockKey === 'categories') {
                      if (draft.categories.length === 0) {
                        return renderDraggableShell(
                          'categories',
                          bIdx,
                          <div className="p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-slate-400 text-center">
                            Category Filter (no tags yet — add tags in Fine-Tune Details or hide)
                          </div>,
                        );
                      }
                      return renderDraggableShell(
                        'categories',
                        bIdx,
                        <div className="flex items-center gap-2 overflow-x-auto pb-1">
                          {['All', ...draft.categories].map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setPreviewCategory(cat)}
                              className={`px-3 py-1.5 ${btnShapeClass} text-xs font-bold whitespace-nowrap shrink-0 border transition-all cursor-pointer ${
                                previewCategory === cat
                                  ? 'text-white border-transparent shadow-2xs'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                              style={
                                previewCategory === cat
                                  ? { backgroundColor: draft.accentColor || '#0077FF' }
                                  : undefined
                              }
                            >
                              {cat}
                            </button>
                          ))}
                        </div>,
                      );
                    }

                    if (blockKey === 'products') {
                      return renderDraggableShell(
                        'products',
                        bIdx,
                        previewProducts.length === 0 ? (
                          <div
                            className={`bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 ${cardRadiusClass} p-10 text-center space-y-2`}
                          >
                            <DraftIcon className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
                            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                              No items yet
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Chat with the AI designer on the left or switch to Fine-Tune Details to add items.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-[10px] font-semibold text-slate-400 px-1">
                              Tip: Drag any item card below to reorder how customers see it.
                            </p>
                            <div
                              className={
                                draft.layoutStyle === 'list'
                                  ? 'space-y-2.5'
                                  : draft.layoutStyle === 'spotlight'
                                    ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                                    : gridColsClass
                              }
                            >
                              {previewProducts.map((p, i) => {
                                const realIdx = draft.products.indexOf(p);
                                const safeIdx = realIdx >= 0 ? realIdx : i;
                                const isCardOver =
                                  dragOverProdIdx === safeIdx && draggingProdIdx !== safeIdx;
                                const isSpotlightFirst =
                                  draft.layoutStyle === 'spotlight' && i === 0;
                                return (
                                  <div
                                    key={p.id || `card-${safeIdx}`}
                                    {...renderProductCardProps(safeIdx)}
                                    className={`bg-white dark:bg-slate-900 border ${cardRadiusClass} cursor-grab active:cursor-grabbing transition-all flex ${
                                      draft.layoutStyle === 'list'
                                        ? 'flex-col sm:flex-row sm:items-center justify-between gap-3 p-4'
                                        : `flex-col justify-between gap-2.5 ${
                                            draft.layoutStyle === 'compact' ? 'p-3' : 'p-4'
                                          }`
                                    } ${isSpotlightFirst ? 'sm:col-span-2' : ''} ${
                                      appearance.cardAlign === 'center' &&
                                      draft.layoutStyle !== 'list'
                                        ? 'text-center'
                                        : ''
                                    } ${
                                      isCardOver
                                        ? 'border-blue-500 ring-2 ring-dashed ring-blue-400 scale-[1.01]'
                                        : draggingProdIdx === safeIdx
                                          ? 'opacity-45 border-slate-300'
                                          : 'border-slate-200 dark:border-slate-800 hover:border-blue-300'
                                    }`}
                                  >
                                    <div className="space-y-1 min-w-0">
                                      <div
                                        className={`flex items-center gap-1.5 text-[10px] font-bold uppercase text-slate-400 ${
                                          appearance.cardAlign === 'center' &&
                                          draft.layoutStyle !== 'list'
                                            ? 'justify-center'
                                            : ''
                                        }`}
                                      >
                                        <GripVertical className="w-3 h-3 text-slate-300 shrink-0" />
                                        {isSpotlightFirst && (
                                          <span
                                            className="px-1.5 py-0.5 rounded text-white text-[9px]"
                                            style={{ backgroundColor: draft.accentColor || '#0077FF' }}
                                          >
                                            Spotlight
                                          </span>
                                        )}
                                        {appearance.showStock && <span>{p.stock} left</span>}
                                      </div>
                                      <h4
                                        className={`font-display font-bold text-slate-900 dark:text-white line-clamp-2 ${
                                          draft.layoutStyle === 'compact' ? 'text-xs' : 'text-sm'
                                        }`}
                                      >
                                        {p.title}
                                      </h4>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                        {p.shortSpec}
                                      </p>
                                    </div>
                                    <div
                                      className={`flex gap-2 ${
                                        draft.layoutStyle === 'list'
                                          ? 'items-center shrink-0'
                                          : `pt-2 border-t border-slate-100 dark:border-slate-800 ${
                                              appearance.cardAlign === 'center'
                                                ? 'flex-col items-center'
                                                : 'items-center justify-between'
                                            }`
                                      }`}
                                    >
                                      <span
                                        className={`font-display font-extrabold tabular-nums ${
                                          draft.layoutStyle === 'compact' ? 'text-sm' : 'text-base'
                                        }`}
                                        style={{ color: draft.accentColor || '#0077FF' }}
                                      >
                                        {formatNaira(p.price, symbol)}
                                      </span>
                                      <span
                                        className={`${
                                          appearance.cardAlign === 'center' &&
                                          draft.layoutStyle !== 'list'
                                            ? 'w-full py-2'
                                            : 'px-3 py-1.5'
                                        } ${btnShapeClass} text-[10px] font-bold text-center shrink-0 flex items-center justify-center gap-1 ${
                                          appearance.buttonStyle === 'soft'
                                            ? 'bg-sky-100 text-blue-700'
                                            : 'text-white'
                                        }`}
                                        style={
                                          appearance.buttonStyle === 'soft'
                                            ? undefined
                                            : { backgroundColor: draft.accentColor || '#0077FF' }
                                        }
                                      >
                                        <Zap className="w-3 h-3" />
                                        {draft.ctaLabel || 'Buy Now'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ),
                      );
                    }

                    if (blockKey === 'infoBlocks') {
                      if (draft.infoBlocks.length === 0) {
                        return renderDraggableShell(
                          'infoBlocks',
                          bIdx,
                          <div className="p-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-slate-400 text-center">
                            FAQ &amp; Info Blocks (empty — ask AI to add FAQs or hide)
                          </div>,
                        );
                      }
                      return renderDraggableShell(
                        'infoBlocks',
                        bIdx,
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {draft.infoBlocks.map((block, i) => (
                            <div
                              key={i}
                              className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${cardRadiusClass} p-4 space-y-1`}
                            >
                              <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                                {block.title}
                              </p>
                              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                {block.body}
                              </p>
                            </div>
                          ))}
                        </div>,
                      );
                    }

                    return null;
                  })}
                </div>
              </div>
            );
          })() : (
            /* FINE-TUNE DETAILS TAB */
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              {/* Identity & Copy */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Section Name
                  </span>
                  <input
                    value={draft.name}
                    onChange={(e) => updateDraft('name', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Sidebar Label (optional)
                  </span>
                  <input
                    value={draft.badgeTag}
                    maxLength={12}
                    placeholder="NEW, HOT, VIP..."
                    onChange={(e) => updateDraft('badgeTag', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Hero Badge Text
                  </span>
                  <input
                    value={draft.heroBadge}
                    onChange={(e) => updateDraft('heroBadge', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Button Label
                  </span>
                  <input
                    value={draft.ctaLabel}
                    maxLength={24}
                    onChange={(e) => updateDraft('ctaLabel', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Hero Subtitle / Description
                  </span>
                  <textarea
                    rows={2}
                    value={draft.heroSubtitle || draft.description}
                    onChange={(e) => {
                      updateDraft('heroSubtitle', e.target.value);
                      updateDraft('description', e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Section Notice Strip (optional)
                  </span>
                  <input
                    value={draft.sectionNotice}
                    placeholder="Shown above the product grid"
                    onChange={(e) => updateDraft('sectionNotice', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              {/* Colors */}
              <div className="grid grid-cols-3 gap-3">
                {(
                  [
                    ['gradientFrom', 'Gradient Start'],
                    ['gradientTo', 'Gradient End'],
                    ['accentColor', 'Accent'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {label}
                    </span>
                    <div className="flex items-center gap-2 p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                      <input
                        type="color"
                        value={draft[key] || '#0077FF'}
                        onChange={(e) => updateDraft(key, e.target.value.toUpperCase())}
                        className="w-7 h-7 rounded-lg cursor-pointer border-0 bg-transparent shrink-0"
                      />
                      <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                        {draft[key]}
                      </span>
                    </div>
                  </label>
                ))}
              </div>

              {/* Icon Picker */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Section Icon
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ALLOWED_SECTION_ICONS.map((iconName) => {
                    const Icon = getSectionIconComponent(iconName);
                    const active = draft.icon === iconName;
                    return (
                      <button
                        key={iconName}
                        type="button"
                        title={iconName}
                        onClick={() => updateDraft('icon', iconName)}
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                          active
                            ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Categories */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Categories (optional)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {draft.categories.map((cat, idx) => (
                    <span
                      key={cat}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      {cat}
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(
                            'categories',
                            draft.categories.filter((_, i) => i !== idx),
                          )
                        }
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCategory();
                      }
                    }}
                    placeholder="Add category tag..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <button
                    type="button"
                    onClick={addCategory}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Products Editor */}
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Section Items ({draft.products.length})
                  </span>
                  <button
                    type="button"
                    onClick={addEmptyProduct}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold hover:bg-blue-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Item
                  </button>
                </div>

                <div className="space-y-3">
                  {draft.products.map((prod, idx) => (
                    <div
                      key={prod.id || `edit-${idx}`}
                      className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-400">
                          Item #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateProduct(idx, { active: !prod.active })}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer ${
                              prod.active !== false
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            {prod.active !== false ? (
                              <>
                                <Check className="w-2.5 h-2.5" /> Active
                              </>
                            ) : (
                              'Hidden'
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeProduct(idx)}
                            className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          value={prod.title}
                          onChange={(e) => updateProduct(idx, { title: e.target.value })}
                          placeholder="Item title"
                          className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          type="number"
                          min={50}
                          value={prod.price}
                          onChange={(e) =>
                            updateProduct(idx, { price: Number(e.target.value) || 0 })
                          }
                          placeholder="Price"
                          className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          value={prod.stock}
                          onChange={(e) =>
                            updateProduct(idx, { stock: Number(e.target.value) || 0 })
                          }
                          placeholder="Stock"
                          className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                        />
                        <input
                          value={prod.shortSpec}
                          onChange={(e) => updateProduct(idx, { shortSpec: e.target.value })}
                          placeholder="Short spec line"
                          className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          value={prod.credentialTemplate}
                          onChange={(e) =>
                            updateProduct(idx, { credentialTemplate: e.target.value })
                          }
                          placeholder="ACCESS-{{KEY4}}-{{RAND4}}"
                          className="sm:col-span-6 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
