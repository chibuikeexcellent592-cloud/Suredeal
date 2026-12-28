import { ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { SectionExtraTextBlock, SectionTextPlacement } from '../types';
import { isSafePinUrl, matchesSectionTarget } from '../../shared/popupsAndTexts';

interface SectionExtraTextsProps {
  sectionKey: string;
  placement: SectionTextPlacement;
  onNavigate?: (tabKey: string) => void;
  previewBlock?: SectionExtraTextBlock | null;
  className?: string;
}

export function SectionExtraTexts({
  sectionKey,
  placement,
  onNavigate,
  previewBlock,
  className = '',
}: SectionExtraTextsProps) {
  const { catalog } = useApp();

  const blocks = previewBlock
    ? [previewBlock]
    : (catalog?.settings?.sectionExtraTexts || []).filter(
        (b) =>
          b.enabled &&
          b.placement === placement &&
          matchesSectionTarget(b.sectionKey, sectionKey),
      );

  if (blocks.length === 0) return null;

  const renderCta = (block: SectionExtraTextBlock, compact = false) => {
    const label = block.ctaLabel?.trim();
    const safeUrl = isSafePinUrl(block.ctaUrl);
    if (!label || !safeUrl) return null;

    const btnClass = compact
      ? 'inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 dark:text-sky-400 dark:hover:text-sky-300 underline-offset-2 hover:underline cursor-pointer shrink-0'
      : 'inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-bold transition-colors cursor-pointer shrink-0';

    if (safeUrl.startsWith('tab:')) {
      const target = safeUrl.slice(4);
      return (
        <button
          type="button"
          onClick={() => onNavigate?.(target)}
          className={btnClass}
        >
          <span>{label}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      );
    }

    return (
      <a
        href={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={btnClass}
      >
        <span>{label}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </a>
    );
  };

  return (
    <div
      className={`space-y-3 ${
        placement === 'footer' ? 'px-4 py-4 max-w-4xl mx-auto w-full' : ''
      } ${className}`}
    >
      {blocks.map((block) => {
        if (block.style === 'plain') {
          return (
            <div key={block.id} className="text-center space-y-1 py-1.5 px-2">
              {block.title && (
                <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                  {block.title}
                </p>
              )}
              {block.body && (
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed max-w-2xl mx-auto">
                  {block.body}
                </p>
              )}
              {block.ctaLabel && isSafePinUrl(block.ctaUrl) && (
                <div className="pt-1 flex justify-center">{renderCta(block, true)}</div>
              )}
            </div>
          );
        }

        if (block.style === 'strip') {
          return (
            <div
              key={block.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-2xs"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                {block.title && (
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {block.title}
                  </p>
                )}
                {block.body && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                    {block.body}
                  </p>
                )}
              </div>
              {renderCta(block, true)}
            </div>
          );
        }

        return (
          <div
            key={block.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-2xs space-y-2.5"
          >
            {block.title && (
              <h4 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                {block.title}
              </h4>
            )}
            {block.body && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                {block.body}
              </p>
            )}
            {block.ctaLabel && isSafePinUrl(block.ctaUrl) && (
              <div className="pt-1">{renderCta(block, false)}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
