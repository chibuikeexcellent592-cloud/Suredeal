import { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Pin,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import {
  ALLOWED_PIN_TONES,
  DEFAULT_V2_CHANGELOG_ITEMS,
  PINNABLE_CORE_SECTIONS,
  type PinnableSectionMeta,
} from '../../../shared/sectionPins';
import type { SectionPinnedInfo, SectionPinnedTone } from '../../types';
import { PIN_TONE_STYLES, SectionPinnedBanner } from '../SectionPinnedBanner';
import type { AdminOverviewPayload } from './AdminCatalogAndCms';

interface AdminPinnedInfoPanelProps {
  data: AdminOverviewPayload;
  onRefresh: () => Promise<void>;
}

const PIN_PRESETS: Array<{
  label: string;
  tone: SectionPinnedTone;
  title: string;
  message: string;
  ctaLabel?: string;
  ctaUrl?: string;
}> = [
  {
    label: 'Delivery Tip',
    tone: 'success',
    title: 'Fast Automated Delivery',
    message: 'All purchases are paid directly from your wallet and delivered instantly to Orders.',
    ctaLabel: 'Open Orders',
    ctaUrl: 'tab:orders',
  },
  {
    label: 'Flash Promo',
    tone: 'promo',
    title: 'Limited-Time Discount Active',
    message: 'Grab selected digital accounts and services at reduced rates before the promo ends.',
    ctaLabel: 'Browse Deals',
    ctaUrl: 'tab:marketplace',
  },
  {
    label: 'Important Warning',
    tone: 'warning',
    title: 'Please Read Before Ordering',
    message: 'Double-check your links, country selection, and requirements before confirming your purchase.',
  },
  {
    label: 'Urgent Notice',
    tone: 'urgent',
    title: 'Temporary Delay Notice',
    message: 'Our team is monitoring high order volume. Most deliveries still complete within minutes.',
    ctaLabel: 'Contact Support',
    ctaUrl: 'tab:support',
  },
];

function createBlankPin(): SectionPinnedInfo {
  return {
    enabled: true,
    title: '',
    message: '',
    tone: 'info',
    dismissible: true,
    ctaLabel: '',
    ctaUrl: '',
    updatedAt: new Date().toISOString(),
  };
}

export function AdminPinnedInfoPanel({ data, onRefresh }: AdminPinnedInfoPanelProps) {
  const { notify, refreshCatalog } = useApp();

  const allSections: PinnableSectionMeta[] = useMemo(() => {
    const customMetas: PinnableSectionMeta[] = (data.customSections || []).map((sec) => ({
      key: `section:${sec.id}`,
      label: sec.name,
      description: `Custom section (${(sec.products || []).length} items)`,
      group: 'Custom',
    }));
    return [...PINNABLE_CORE_SECTIONS, ...customMetas];
  }, [data.customSections]);

  const savedPins = data.settings.sectionPinnedInfos || {};

  const [selectedKey, setSelectedKey] = useState<string>('overview');
  const [filterMode, setFilterMode] = useState<'all' | 'pinned' | 'unpinned'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState<SectionPinnedInfo>(
    () => savedPins.overview || createBlankPin(),
  );
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmBroadcastAll, setConfirmBroadcastAll] = useState(false);

  // Version 2.0 Release & What's New editor
  const [versionLabel, setVersionLabel] = useState(data.settings.versionLabel || 'v2.0');
  const [changelogEnabled, setChangelogEnabled] = useState(
    data.settings.v2ChangelogEnabled !== false,
  );
  const [changelogTitle, setChangelogTitle] = useState(
    data.settings.v2ChangelogTitle || "What's New in Version 2.0",
  );
  const [changelogItems, setChangelogItems] = useState<string[]>(() =>
    Array.isArray(data.settings.v2ChangelogItems) && data.settings.v2ChangelogItems.length > 0
      ? data.settings.v2ChangelogItems
      : DEFAULT_V2_CHANGELOG_ITEMS,
  );
  const [newChangelogLine, setNewChangelogLine] = useState('');
  const [savingRelease, setSavingRelease] = useState(false);

  const selectedMeta =
    allSections.find((s) => s.key === selectedKey) || PINNABLE_CORE_SECTIONS[1];

  const activePinCount = useMemo(
    () =>
      Object.values(savedPins).filter((p) => p?.enabled && (p.title || p.message)).length,
    [savedPins],
  );

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSections.filter((sec) => {
      const pin = savedPins[sec.key];
      const isPinned = Boolean(pin?.enabled && (pin.title || pin.message));
      if (filterMode === 'pinned' && !isPinned) return false;
      if (filterMode === 'unpinned' && isPinned) return false;
      if (!q) return true;
      return (
        sec.label.toLowerCase().includes(q) ||
        sec.description.toLowerCase().includes(q) ||
        sec.key.toLowerCase().includes(q)
      );
    });
  }, [allSections, savedPins, filterMode, searchQuery]);

  const handleSelectSection = (key: string) => {
    setSelectedKey(key);
    setConfirmClear(false);
    setConfirmBroadcastAll(false);
    const existing = savedPins[key];
    setDraft(existing ? { ...existing } : createBlankPin());
  };

  const persistPinsMap = async (nextMap: Record<string, SectionPinnedInfo>, toastMsg: string) => {
    setSaving(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ sectionPinnedInfos: nextMap }),
      });
      await Promise.all([onRefresh(), refreshCatalog()]);
      notify(toastMsg, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save pinned info', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePin = async () => {
    if (!draft.title.trim() && !draft.message.trim()) {
      notify('Please add a title or message before pinning.', 'error');
      return;
    }
    const nextMap = { ...savedPins };
    nextMap[selectedKey] = {
      ...draft,
      title: draft.title.trim(),
      message: draft.message.trim(),
      ctaLabel: (draft.ctaLabel || '').trim(),
      ctaUrl: (draft.ctaUrl || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    await persistPinsMap(nextMap, `Pinned info saved for "${selectedMeta.label}"`);
  };

  const handleClearPin = async () => {
    const nextMap = { ...savedPins };
    delete nextMap[selectedKey];
    setConfirmClear(false);
    setDraft(createBlankPin());
    await persistPinsMap(nextMap, `Pinned info removed from "${selectedMeta.label}"`);
  };

  const handleBroadcastAllCore = async () => {
    if (!draft.title.trim() && !draft.message.trim()) {
      notify('Write a title or message first to pin across sections.', 'error');
      return;
    }
    const stamped: SectionPinnedInfo = {
      ...draft,
      enabled: true,
      title: draft.title.trim(),
      message: draft.message.trim(),
      ctaLabel: (draft.ctaLabel || '').trim(),
      ctaUrl: (draft.ctaUrl || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    const nextMap = { ...savedPins };
    for (const sec of allSections) {
      nextMap[sec.key] = { ...stamped };
    }
    setConfirmBroadcastAll(false);
    await persistPinsMap(nextMap, `Pinned notice applied to all ${allSections.length} sections!`);
  };

  const handleSaveReleaseMeta = async () => {
    setSavingRelease(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          versionLabel: versionLabel.trim() || 'v2.0',
          v2ChangelogEnabled: changelogEnabled,
          v2ChangelogTitle: changelogTitle.trim() || "What's New in Version 2.0",
          v2ChangelogItems: changelogItems.map((l) => l.trim()).filter(Boolean),
        }),
      });
      await Promise.all([onRefresh(), refreshCatalog()]);
      notify('Version 2.0 release info updated!', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save release info', 'error');
    } finally {
      setSavingRelease(false);
    }
  };

  const addChangelogItem = () => {
    const clean = newChangelogLine.trim();
    if (!clean) return;
    if (changelogItems.length >= 10) {
      notify('Maximum 10 changelog highlights.', 'error');
      return;
    }
    setChangelogItems((prev) => [...prev, clean]);
    setNewChangelogLine('');
  };

  const hasExistingPin = Boolean(savedPins[selectedKey]);

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Pin className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Pinned Section Info
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
              Pin important notices, tips, warnings, or promo updates to the top of any section — including Landing Page, Marketplace, Buy Number, Wallet, and every custom AI section.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs font-extrabold text-blue-700 dark:text-blue-300">
          <Pin className="w-3.5 h-3.5" />
          {activePinCount} Active Pin{activePinCount === 1 ? '' : 's'}
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: All Sections Picker */}
        <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-xs space-y-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find a section..."
              className="flex-1 min-w-0 bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
            {(['all', 'pinned', 'unpinned'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`py-1.5 rounded-lg capitalize transition-colors cursor-pointer ${
                  filterMode === mode
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
            {filteredSections.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">No matching sections.</p>
            ) : (
              filteredSections.map((sec) => {
                const pin = savedPins[sec.key];
                const isPinned = Boolean(pin?.enabled && (pin.title || pin.message));
                const active = selectedKey === sec.key;
                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() => handleSelectSection(sec.key)}
                    className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-2 ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                        : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200/80 dark:border-slate-800 hover:border-blue-400 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {sec.group === 'Custom' && (
                          <Layers className="w-3 h-3 opacity-80 shrink-0" />
                        )}
                        <p className="text-xs font-extrabold truncate">{sec.label}</p>
                      </div>
                      <p
                        className={`text-[10px] mt-0.5 truncate ${
                          active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {sec.description}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                        isPinned
                          ? active
                            ? 'bg-white/25 text-white'
                            : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : active
                            ? 'bg-white/10 text-blue-100'
                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isPinned ? 'Pinned' : 'Empty'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right: Pin Editor + Live Preview */}
        <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Editing Pin · {selectedMeta.group}
              </p>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {selectedMeta.label}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft((p) => ({ ...p, enabled: !p.enabled }))}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                  draft.enabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                {draft.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {draft.enabled ? 'Visible' : 'Hidden'}
              </button>

              {hasExistingPin && !confirmClear && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Unpin
                </button>
              )}

              {hasExistingPin && confirmClear && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/50">
                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                    Clear?
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleClearPin}
                    className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    No
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Live Preview */}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Live Preview
            </p>
            {draft.title.trim() || draft.message.trim() ? (
              <SectionPinnedBanner
                sectionKey={selectedKey}
                pinOverride={draft}
                previewMode
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-400">
                Write a headline or message below to preview how your pinned info looks in{' '}
                <strong>{selectedMeta.label}</strong>.
              </div>
            )}
          </div>

          {/* Quick Templates */}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Quick Presets
            </p>
            <div className="flex flex-wrap gap-2">
              {PIN_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      enabled: true,
                      tone: preset.tone,
                      title: preset.title,
                      message: preset.message,
                      ctaLabel: preset.ctaLabel || '',
                      ctaUrl: preset.ctaUrl || '',
                    }))
                  }
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Form Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Headline (optional)
              </span>
              <input
                value={draft.title}
                maxLength={90}
                placeholder="e.g. Fast Delivery Active or Important Notice"
                onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Pinned Message
              </span>
              <textarea
                rows={3}
                value={draft.message}
                maxLength={600}
                placeholder="Write the exact info users should see pinned at the top of this section..."
                onChange={(e) => setDraft((p) => ({ ...p, message: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white resize-y"
              />
            </label>

            <div className="space-y-1.5 sm:col-span-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Banner Style
              </span>
              <div className="flex flex-wrap gap-2">
                {ALLOWED_PIN_TONES.map((tone) => {
                  const style = PIN_TONE_STYLES[tone];
                  const active = draft.tone === tone;
                  return (
                    <button
                      key={tone}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, tone }))}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        active
                          ? 'bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900 shadow-xs'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                      }`}
                    >
                      <style.Icon className="w-3.5 h-3.5" />
                      {style.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Action Button Label (optional)
              </span>
              <input
                value={draft.ctaLabel || ''}
                maxLength={32}
                placeholder="e.g. Open Wallet"
                onChange={(e) => setDraft((p) => ({ ...p, ctaLabel: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Button Link or tab:section (optional)
              </span>
              <input
                value={draft.ctaUrl || ''}
                placeholder="tab:wallet or https://..."
                onChange={(e) => setDraft((p) => ({ ...p, ctaUrl: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-mono text-slate-900 dark:text-white"
              />
            </label>

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.dismissible !== false}
                  onChange={(e) => setDraft((p) => ({ ...p, dismissible: e.target.checked }))}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                Allow users to dismiss until next update
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {!confirmBroadcastAll ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmBroadcastAll(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Pin to All Sections
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40">
                    <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200">
                      Apply to all {allSections.length}?
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleBroadcastAllCore}
                      className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-extrabold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBroadcastAll(false)}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSavePin}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-700 hover:to-sky-600 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Save Pinned Info
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Version 2.0 Release & What's New Card Manager */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                Version 2.0 Release Card &amp; What&apos;s New
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Control the version badge and the What&apos;s New highlight card displayed on user dashboards.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setChangelogEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                changelogEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              {changelogEnabled ? <Check className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {changelogEnabled ? 'Showing to Users' : 'Hidden'}
            </button>
            <button
              type="button"
              disabled={savingRelease}
              onClick={handleSaveReleaseMeta}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {savingRelease ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Release Info
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Version Tag
            </span>
            <input
              value={versionLabel}
              maxLength={16}
              onChange={(e) => setVersionLabel(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold"
            />
          </label>
          <label className="space-y-1 sm:col-span-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Card Title
            </span>
            <input
              value={changelogTitle}
              maxLength={80}
              onChange={(e) => setChangelogTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
            />
          </label>
        </div>

        <div className="space-y-2">
          {changelogItems.map((item, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                value={item}
                onChange={(e) =>
                  setChangelogItems((prev) =>
                    prev.map((v, i) => (i === idx ? e.target.value : v)),
                  )
                }
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs"
              />
              <button
                type="button"
                onClick={() => setChangelogItems((prev) => prev.filter((_, i) => i !== idx))}
                className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                aria-label="Remove highlight"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <input
              value={newChangelogLine}
              onChange={(e) => setNewChangelogLine(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addChangelogItem();
                }
              }}
              placeholder="Add a new highlight line..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <button
              type="button"
              onClick={addChangelogItem}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
            <button
              type="button"
              onClick={() => setChangelogItems(DEFAULT_V2_CHANGELOG_ITEMS)}
              title="Reset to default v2.0 highlights"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
