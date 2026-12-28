import { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import {
  PINNABLE_CORE_SECTIONS,
  POPUP_FREQUENCIES,
  POPUP_ICON_OPTIONS,
  POPUP_VARIANTS,
  TEXT_PLACEMENTS,
  TEXT_STYLES,
} from '../../../shared/popupsAndTexts';
import type {
  CustomPopupFrequency,
  CustomPopupIconKey,
  CustomPopupVariant,
  CustomSectionPopup,
  SectionExtraTextBlock,
  SectionTextPlacement,
  SectionTextStyle,
} from '../../types';
import { SectionExtraTexts } from '../SectionExtraTexts';
import { SectionPopupModal } from '../SectionPopupModal';
import type { AdminOverviewPayload } from './AdminCatalogAndCms';

interface AdminPopupsTextsPanelProps {
  data: AdminOverviewPayload;
  onRefresh: () => Promise<void>;
}

const POPUP_STARTERS: Array<{
  label: string;
  preset: Omit<CustomSectionPopup, 'id' | 'updatedAt'>;
}> = [
  {
    label: 'Good News Promo',
    preset: {
      enabled: true,
      sectionKey: 'all',
      variant: 'announcement',
      frequency: 'dismiss',
      icon: 'megaphone',
      badge: 'GOOD NEWS',
      title: 'Boost services restocked',
      subtitle: '',
      body: 'Boosting balance has been topped up. Browse available services and place your order now.',
      primaryCtaLabel: 'Browse services',
      primaryCtaUrl: 'tab:boosting',
      secondaryCtaLabel: 'Cancel',
      showDontShowAgain: true,
    },
  },
  {
    label: 'Before You Buy Guide',
    preset: {
      enabled: true,
      sectionKey: 'sms',
      variant: 'warning',
      frequency: 'dismiss',
      icon: 'warning',
      badge: '',
      title: 'Before you buy a number — read this',
      subtitle: '',
      body: 'Having trouble receiving codes? Do this first:\n1. Turn on a good VPN connected to the same country as your number.\n2. Use a fresh copy of the app from the Play Store / App Store.\n3. Make sure your phone date and time are set to automatic.\n4. Enter the number, request the code once, and wait for it to arrive here.\n\nDo not request the code many times in a row. Wait a few minutes between tries.',
      primaryCtaLabel: 'I understand, continue',
      primaryCtaUrl: '',
      secondaryCtaLabel: '',
      showDontShowAgain: false,
    },
  },
  {
    label: 'Welcome Channel Card',
    preset: {
      enabled: true,
      sectionKey: 'overview',
      variant: 'welcome',
      frequency: 'dismiss',
      icon: 'message',
      badge: '',
      title: 'Welcome to SureDeal Store!',
      subtitle: 'Stay updated in real time',
      body: 'Join our official channel for instant restock alerts, new digital accounts, tips, and exclusive promo announcements.\n\nStay connected so you never miss important updates.',
      primaryCtaLabel: 'Join Our Channel',
      primaryCtaUrl: 'https://whatsapp.com/channel/',
      secondaryCtaLabel: '',
      showDontShowAgain: true,
    },
  },
];

const TEXT_STARTERS: Array<{
  label: string;
  preset: Omit<SectionExtraTextBlock, 'id' | 'updatedAt'>;
}> = [
  {
    label: 'Centered Footer Credit',
    preset: {
      enabled: true,
      sectionKey: 'all',
      placement: 'footer',
      style: 'plain',
      title: 'Need assistance or custom orders?',
      body: 'Message our verified support desk anytime for fast help.',
      ctaLabel: 'Open Support Desk',
      ctaUrl: 'tab:support',
    },
  },
  {
    label: 'Top Section Note',
    preset: {
      enabled: true,
      sectionKey: 'marketplace',
      placement: 'top',
      style: 'strip',
      title: 'Fresh Stock Notice',
      body: 'New verified accounts are added daily. Fund your wallet for instant checkout.',
      ctaLabel: 'Fund Wallet',
      ctaUrl: 'tab:wallet',
    },
  },
  {
    label: 'Bottom Info Card',
    preset: {
      enabled: true,
      sectionKey: 'orders',
      placement: 'bottom',
      style: 'card',
      title: 'How to protect your delivered accounts',
      body: 'Change the recovery email and password within 24 hours where allowed, and avoid sharing your order credentials.',
      ctaLabel: '',
      ctaUrl: '',
    },
  },
];

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function AdminPopupsTextsPanel({ data, onRefresh }: AdminPopupsTextsPanelProps) {
  const { refreshCatalog, catalog } = useApp();
  const [activeSubTab, setActiveSubTab] = useState<'popups' | 'texts'>('popups');

  const [popups, setPopups] = useState<CustomSectionPopup[]>(
    () => data.settings.customPopups || [],
  );
  const [texts, setTexts] = useState<SectionExtraTextBlock[]>(
    () => data.settings.sectionExtraTexts || [],
  );

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editingPopup, setEditingPopup] = useState<CustomSectionPopup | null>(null);
  const [previewPopup, setPreviewPopup] = useState<CustomSectionPopup | null>(null);

  const [editingText, setEditingText] = useState<SectionExtraTextBlock | null>(null);

  const sectionOptions = useMemo(() => {
    const customSecs = (catalog?.customSections || []).map((sec) => ({
      key: `section:${sec.id}`,
      label: `Custom: ${sec.name}`,
      group: 'Custom',
    }));
    return [
      { key: 'all', label: 'All Dashboard Sections', group: 'Global' },
      ...PINNABLE_CORE_SECTIONS.map((s) => ({
        key: s.key,
        label: s.label,
        group: s.group,
      })),
      ...customSecs,
    ];
  }, [catalog?.customSections]);

  const getSectionLabel = (key: string) =>
    sectionOptions.find((s) => s.key === key)?.label || key;

  const persistChanges = async (
    nextPopups: CustomSectionPopup[],
    nextTexts: SectionExtraTextBlock[],
    successMsg: string,
  ) => {
    setSaving(true);
    setNotice(null);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          customPopups: nextPopups,
          sectionExtraTexts: nextTexts,
        }),
      });
      await Promise.all([onRefresh(), refreshCatalog()]);
      setNotice({ type: 'success', text: successMsg });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save changes',
      });
    } finally {
      setSaving(false);
    }
  };

  const openNewPopup = (starter?: Omit<CustomSectionPopup, 'id' | 'updatedAt'>) => {
    setEditingPopup({
      id: makeLocalId('popup'),
      enabled: true,
      sectionKey: starter?.sectionKey || 'all',
      variant: starter?.variant || 'announcement',
      frequency: starter?.frequency || 'dismiss',
      icon: starter?.icon || 'megaphone',
      badge: starter?.badge || '',
      title: starter?.title || '',
      subtitle: starter?.subtitle || '',
      body: starter?.body || '',
      primaryCtaLabel: starter?.primaryCtaLabel || 'Continue',
      primaryCtaUrl: starter?.primaryCtaUrl || '',
      secondaryCtaLabel: starter?.secondaryCtaLabel || 'Cancel',
      showDontShowAgain: starter?.showDontShowAgain !== false,
      updatedAt: new Date().toISOString(),
    });
  };

  const savePopupDraft = async () => {
    if (!editingPopup) return;
    if (!editingPopup.title.trim() && !editingPopup.body.trim()) {
      setNotice({ type: 'error', text: 'Please enter a popup title or message.' });
      return;
    }
    const stampPopup: CustomSectionPopup = {
      ...editingPopup,
      title: editingPopup.title.trim(),
      subtitle: editingPopup.subtitle?.trim() || '',
      badge: editingPopup.badge?.trim() || '',
      body: editingPopup.body.trim(),
      primaryCtaLabel: editingPopup.primaryCtaLabel?.trim() || '',
      primaryCtaUrl: editingPopup.primaryCtaUrl?.trim() || '',
      secondaryCtaLabel: editingPopup.secondaryCtaLabel?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    const exists = popups.some((p) => p.id === stampPopup.id);
    const nextPopups = exists
      ? popups.map((p) => (p.id === stampPopup.id ? stampPopup : p))
      : [stampPopup, ...popups];
    setPopups(nextPopups);
    setEditingPopup(null);
    await persistChanges(nextPopups, texts, 'Popup saved and published.');
  };

  const togglePopupEnabled = async (id: string) => {
    const nextPopups = popups.map((p) =>
      p.id === id ? { ...p, enabled: !p.enabled, updatedAt: new Date().toISOString() } : p,
    );
    setPopups(nextPopups);
    await persistChanges(nextPopups, texts, 'Popup visibility updated.');
  };

  const deletePopup = async (id: string) => {
    const nextPopups = popups.filter((p) => p.id !== id);
    setPopups(nextPopups);
    if (editingPopup?.id === id) setEditingPopup(null);
    await persistChanges(nextPopups, texts, 'Popup removed.');
  };

  const openNewText = (starter?: Omit<SectionExtraTextBlock, 'id' | 'updatedAt'>) => {
    setEditingText({
      id: makeLocalId('txt'),
      enabled: true,
      sectionKey: starter?.sectionKey || 'all',
      placement: starter?.placement || 'footer',
      style: starter?.style || 'plain',
      title: starter?.title || '',
      body: starter?.body || '',
      ctaLabel: starter?.ctaLabel || '',
      ctaUrl: starter?.ctaUrl || '',
      updatedAt: new Date().toISOString(),
    });
  };

  const saveTextDraft = async () => {
    if (!editingText) return;
    if (!editingText.title?.trim() && !editingText.body.trim()) {
      setNotice({ type: 'error', text: 'Please enter text content or a heading.' });
      return;
    }
    const stampText: SectionExtraTextBlock = {
      ...editingText,
      title: editingText.title?.trim() || '',
      body: editingText.body.trim(),
      ctaLabel: editingText.ctaLabel?.trim() || '',
      ctaUrl: editingText.ctaUrl?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    const exists = texts.some((t) => t.id === stampText.id);
    const nextTexts = exists
      ? texts.map((t) => (t.id === stampText.id ? stampText : t))
      : [stampText, ...texts];
    setTexts(nextTexts);
    setEditingText(null);
    await persistChanges(popups, nextTexts, 'Extra section text saved.');
  };

  const toggleTextEnabled = async (id: string) => {
    const nextTexts = texts.map((t) =>
      t.id === id ? { ...t, enabled: !t.enabled, updatedAt: new Date().toISOString() } : t,
    );
    setTexts(nextTexts);
    await persistChanges(popups, nextTexts, 'Text block visibility updated.');
  };

  const deleteText = async (id: string) => {
    const nextTexts = texts.filter((t) => t.id !== id);
    setTexts(nextTexts);
    if (editingText?.id === id) setEditingText(null);
    await persistChanges(popups, nextTexts, 'Text block removed.');
  };

  const activePopupCount = popups.filter((p) => p.enabled).length;
  const activeTextCount = texts.filter((t) => t.enabled).length;

  return (
    <div className="space-y-6">
      {/* Header Card (SureDeal Blue Palette Only) */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/70 text-blue-700 dark:text-sky-300 text-[11px] font-bold">
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Popups &amp; Section Texts</span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Custom Popups &amp; Extra Section Text
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Show announcement, warning guide, or welcome popups and add extra text blocks anywhere (top, bottom, or footer) using your existing store colors.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab('popups')}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
              activeSubTab === 'popups'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Popups ({activePopupCount}/{popups.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('texts')}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
              activeSubTab === 'texts'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Extra Texts ({activeTextCount}/{texts.length})
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold border ${
            notice.type === 'success'
              ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-sky-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            {notice.text}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: POPUPS & MODALS */}
      {activeSubTab === 'popups' && (
        <div className="space-y-5">
          {/* Starter Templates */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                Quick Popup Templates
              </p>
              <button
                type="button"
                onClick={() => openNewPopup()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                New Popup
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {POPUP_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  onClick={() => openNewPopup(starter.preset)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-sky-600 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-3 transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                    + {starter.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                    {starter.preset.title}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Popup Editor Form */}
          {editingPopup && (
            <div className="rounded-3xl border-2 border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  {popups.some((p) => p.id === editingPopup.id) ? 'Edit Popup' : 'Create Popup'}
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewPopup(editingPopup)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-sky-300 px-3 py-2 text-xs font-bold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPopup(null)}
                    className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {POPUP_VARIANTS.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() =>
                      setEditingPopup((prev) =>
                        prev
                          ? {
                              ...prev,
                              variant: v.key as CustomPopupVariant,
                              icon:
                                v.key === 'warning'
                                  ? 'warning'
                                  : v.key === 'welcome'
                                    ? 'message'
                                    : 'megaphone',
                            }
                          : null,
                      )
                    }
                    className={`text-left rounded-2xl border p-3.5 transition-colors cursor-pointer space-y-1 ${
                      editingPopup.variant === v.key
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {v.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {v.description}
                    </p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Target Section
                  </span>
                  <select
                    value={editingPopup.sectionKey}
                    onChange={(e) =>
                      setEditingPopup({ ...editingPopup, sectionKey: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {sectionOptions.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Show Frequency
                  </span>
                  <select
                    value={editingPopup.frequency}
                    onChange={(e) =>
                      setEditingPopup({
                        ...editingPopup,
                        frequency: e.target.value as CustomPopupFrequency,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {POPUP_FREQUENCIES.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Icon
                  </span>
                  <select
                    value={editingPopup.icon || 'megaphone'}
                    onChange={(e) =>
                      setEditingPopup({
                        ...editingPopup,
                        icon: e.target.value as CustomPopupIconKey,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {POPUP_ICON_OPTIONS.map((i) => (
                      <option key={i.key} value={i.key}>
                        {i.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Headline Title
                  </span>
                  <input
                    type="text"
                    value={editingPopup.title}
                    onChange={(e) => setEditingPopup({ ...editingPopup, title: e.target.value })}
                    placeholder="e.g. Boost services restocked"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Small Badge (optional)
                  </span>
                  <input
                    type="text"
                    value={editingPopup.badge || ''}
                    onChange={(e) => setEditingPopup({ ...editingPopup, badge: e.target.value })}
                    placeholder="e.g. GOOD NEWS"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Highlighted Subtitle (optional)
                </span>
                <input
                  type="text"
                  value={editingPopup.subtitle || ''}
                  onChange={(e) => setEditingPopup({ ...editingPopup, subtitle: e.target.value })}
                  placeholder="e.g. Stay updated in real time"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Message / Checklist Body
                </span>
                <textarea
                  rows={5}
                  value={editingPopup.body}
                  onChange={(e) => setEditingPopup({ ...editingPopup, body: e.target.value })}
                  placeholder="Write plain text or numbered steps (press Enter for new lines)..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white leading-relaxed"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Primary Button Label
                  </span>
                  <input
                    type="text"
                    value={editingPopup.primaryCtaLabel || ''}
                    onChange={(e) =>
                      setEditingPopup({ ...editingPopup, primaryCtaLabel: e.target.value })
                    }
                    placeholder="e.g. Browse services"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Button Link (tab:boosting or https://)
                  </span>
                  <input
                    type="text"
                    value={editingPopup.primaryCtaUrl || ''}
                    onChange={(e) =>
                      setEditingPopup({ ...editingPopup, primaryCtaUrl: e.target.value })
                    }
                    placeholder="tab:boosting or https://..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Secondary Button (Cancel)
                  </span>
                  <input
                    type="text"
                    value={editingPopup.secondaryCtaLabel || ''}
                    onChange={(e) =>
                      setEditingPopup({ ...editingPopup, secondaryCtaLabel: e.target.value })
                    }
                    placeholder="Cancel"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPopup.enabled}
                    onChange={(e) =>
                      setEditingPopup({ ...editingPopup, enabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  Active immediately
                </label>
                <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingPopup.showDontShowAgain !== false}
                    onChange={(e) =>
                      setEditingPopup({ ...editingPopup, showDontShowAgain: e.target.checked })
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  Show &ldquo;Don&apos;t show again&rdquo;
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingPopup(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={savePopupDraft}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Popup
                </button>
              </div>
            </div>
          )}

          {/* Popup List */}
          {popups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                No custom popups yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pick a starter template above or click New Popup to create your first modal.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {popups.map((popup) => (
                <div
                  key={popup.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 border border-blue-200/70 dark:border-blue-800/70">
                          {popup.variant}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {getSectionLabel(popup.sectionKey)}
                        </span>
                        {!popup.enabled && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-500">
                            Hidden
                          </span>
                        )}
                      </div>
                      <h4 className="font-display text-base font-extrabold text-slate-900 dark:text-white truncate">
                        {popup.title}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {popup.body}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setPreviewPopup(popup)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-sky-300 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPopup(popup)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => togglePopupEnabled(popup.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {popup.enabled ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {popup.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => deletePopup(popup.id)}
                      className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: EXTRA SECTION TEXT BLOCKS */}
      {activeSubTab === 'texts' && (
        <div className="space-y-5">
          {/* Starter Templates */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                Quick Text Block Templates
              </p>
              <button
                type="button"
                onClick={() => openNewText()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Text Block
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {TEXT_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  onClick={() => openNewText(starter.preset)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-sky-600 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-3 transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                    + {starter.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {starter.preset.placement} · {starter.preset.style}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Text Block Editor */}
          {editingText && (
            <div className="rounded-3xl border-2 border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  {texts.some((t) => t.id === editingText.id)
                    ? 'Edit Section Text'
                    : 'Add Section Text'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingText(null)}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Target Section
                  </span>
                  <select
                    value={editingText.sectionKey}
                    onChange={(e) =>
                      setEditingText({ ...editingText, sectionKey: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {sectionOptions.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Placement
                  </span>
                  <select
                    value={editingText.placement}
                    onChange={(e) =>
                      setEditingText({
                        ...editingText,
                        placement: e.target.value as SectionTextPlacement,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {TEXT_PLACEMENTS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Display Style
                  </span>
                  <select
                    value={editingText.style}
                    onChange={(e) =>
                      setEditingText({
                        ...editingText,
                        style: e.target.value as SectionTextStyle,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {TEXT_STYLES.map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Line 1 / Bold Heading (optional)
                </span>
                <input
                  type="text"
                  value={editingText.title || ''}
                  onChange={(e) => setEditingText({ ...editingText, title: e.target.value })}
                  placeholder="e.g. Edited by SureDeal Team"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Extra Text Content
                </span>
                <textarea
                  rows={4}
                  value={editingText.body}
                  onChange={(e) => setEditingText({ ...editingText, body: e.target.value })}
                  placeholder="Add one or more lines of text to display in this section..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white leading-relaxed"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Optional Link / Button Label
                  </span>
                  <input
                    type="text"
                    value={editingText.ctaLabel || ''}
                    onChange={(e) => setEditingText({ ...editingText, ctaLabel: e.target.value })}
                    placeholder="e.g. Message Support"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Link URL (tab:support or https://)
                  </span>
                  <input
                    type="text"
                    value={editingText.ctaUrl || ''}
                    onChange={(e) => setEditingText({ ...editingText, ctaUrl: e.target.value })}
                    placeholder="tab:support or https://..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              {/* Inline Live Preview */}
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-300 dark:border-slate-700 p-4 space-y-2">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Live Preview ({editingText.placement} · {editingText.style})
                </p>
                <SectionExtraTexts
                  sectionKey={editingText.sectionKey}
                  placement={editingText.placement}
                  previewBlock={editingText}
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingText.enabled}
                  onChange={(e) => setEditingText({ ...editingText, enabled: e.target.checked })}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
                Visible on storefront
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingText(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={saveTextDraft}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Text Block
                </button>
              </div>
            </div>
          )}

          {/* Text Blocks List */}
          {texts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                No extra section text blocks yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add custom notes, footer credits, or notices to any section and choose Top, Bottom, or Footer placement.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {texts.map((block) => (
                <div
                  key={block.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-2xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300 border border-blue-200/70 dark:border-blue-800/70">
                        {block.placement}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {block.style}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {getSectionLabel(block.sectionKey)}
                      </span>
                      {!block.enabled && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-500">
                          Hidden
                        </span>
                      )}
                    </div>
                    {block.title && (
                      <h4 className="font-display text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {block.title}
                      </h4>
                    )}
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 whitespace-pre-line">
                      {block.body}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setEditingText(block)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => toggleTextEnabled(block.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {block.enabled ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {block.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => deleteText(block.id)}
                      className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Live Preview Modal */}
      {previewPopup && (
        <SectionPopupModal
          sectionKey={previewPopup.sectionKey}
          previewPopup={previewPopup}
          onClosePreview={() => setPreviewPopup(null)}
        />
      )}
    </div>
  );
}
