import { Mail, MessageCircle, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from './BrandLogo';

interface SiteFooterProps {
  className?: string;
  onNavigate?: (tab: string) => void;
  onAuth?: (mode: 'login' | 'signup') => void;
  onBackHome?: () => void;
}

const DEFAULT_FOOTER_BG = '#132E63';

function getSafeHref(raw?: string, fallback = ''): string {
  const trimmed = (raw || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return fallback;
}

function normalizeHex(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return DEFAULT_FOOTER_BG;
}

function isLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.52;
}

export function SiteFooter({
  className = '',
  onNavigate,
  onAuth,
  onBackHome,
}: SiteFooterProps) {
  const { user, catalog, openLegal } = useApp();
  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const siteTagline = settings?.siteTagline || 'Your one-stop digital store';
  const footerTagline =
    settings?.footerTagline?.trim() || 'Your one-stop plug for digital products & services.';
  const creatorName = settings?.creatorName?.trim() || 'Excellent';
  const creatorUrl = getSafeHref(settings?.creatorUrl);

  const bgHex = normalizeHex(settings?.footerBgColor);
  const light = isLightColor(bgHex);

  const whatsappDisplay =
    settings?.supportWhatsapp || settings?.adminNotifyPhone || '+2347031537390';
  const whatsappDigits = whatsappDisplay.replace(/[^\d]/g, '') || '2347031537390';
  const whatsappHref = `https://wa.me/${whatsappDigits}`;

  const communityPlatform = settings?.communityChannelPlatform || 'whatsapp';
  const communityHref = getSafeHref(settings?.communityChannelUrl, whatsappHref);
  const telegramRaw = settings?.supportTelegram?.trim() || '';
  const telegramHref = telegramRaw
    ? getSafeHref(telegramRaw, `https://t.me/${telegramRaw.replace(/^@/, '')}`)
    : communityHref;
  const supportEmail = settings?.supportEmail?.trim() || 'support@suredealstore.com';

  const handleNav = (tab: string) => {
    if (onNavigate) {
      onNavigate(tab);
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        window.scrollTo(0, 0);
      }
      return;
    }
    if (onAuth) {
      onAuth('login');
      return;
    }
    if (onBackHome) {
      onBackHome();
    }
  };

  const titleClass = light ? 'text-slate-900' : 'text-white';
  const taglineClass = light ? 'text-slate-500' : 'text-white/75';
  const bodyClass = light ? 'text-slate-600' : 'text-white/80';
  const iconBtnClass = light
    ? 'bg-slate-900/6 hover:bg-slate-900/12 text-slate-700 border border-slate-200/80'
    : 'bg-white/10 hover:bg-white/20 text-white';
  const linkClass = light
    ? 'text-slate-800 hover:text-blue-600'
    : 'text-white/95 hover:text-sky-300';
  const dividerClass = light ? 'border-slate-200' : 'border-white/15';
  const noticeClass = light ? 'text-slate-500' : 'text-white/70';
  const creatorClass = light
    ? 'font-semibold text-blue-600 hover:text-blue-700'
    : 'font-semibold text-white hover:text-sky-300';
  const borderTopClass = light ? 'border-t border-slate-200' : '';

  return (
    <footer
      style={{ backgroundColor: bgHex }}
      className={`w-full transition-colors ${borderTopClass} ${className}`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-8 space-y-8">
        {/* Brand Row */}
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              if (onBackHome) {
                onBackHome();
              } else if (onNavigate) {
                onNavigate('overview');
              }
            }}
            className="flex items-center gap-3 text-left cursor-pointer max-w-full"
          >
            <BrandLogo
              logoUrl={settings?.siteLogoUrl}
              siteName={siteName}
              size="md"
              shape="rounded"
            />
            <div className="min-w-0">
              <p className={`font-display text-lg font-extrabold leading-tight truncate ${titleClass}`}>
                {siteName}
              </p>
              <p className={`text-xs leading-tight truncate ${taglineClass}`}>
                {siteTagline}
              </p>
            </div>
          </button>

          <p className={`text-sm max-w-md leading-relaxed ${bodyClass}`}>
            {footerTagline}
          </p>

          {/* Circular Social / Support Icons */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp support"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${iconBtnClass}`}
            >
              <MessageCircle className="w-5 h-5" />
            </a>
            <a
              href={telegramHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={communityPlatform === 'telegram' ? 'Telegram community' : 'Community channel'}
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${iconBtnClass}`}
            >
              <Send className="w-5 h-5" />
            </a>
            <a
              href={`mailto:${supportEmail}`}
              aria-label="Email support"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${iconBtnClass}`}
            >
              <Mail className="w-5 h-5" />
            </a>
          </div>
        </div>

        {/* Two-Column Quick Links */}
        <div className="grid grid-cols-2 gap-x-6 sm:gap-x-10 gap-y-3.5 max-w-lg text-sm font-medium">
          <button
            type="button"
            onClick={() => handleNav('marketplace')}
            className={`text-left transition-colors cursor-pointer ${linkClass}`}
          >
            Marketplace
          </button>
          <button
            type="button"
            onClick={() => handleNav('support')}
            className={`text-left transition-colors cursor-pointer ${linkClass}`}
          >
            Contact support
          </button>
          <button
            type="button"
            onClick={() => handleNav('sms')}
            className={`text-left transition-colors cursor-pointer ${linkClass}`}
          >
            Buy Number
          </button>
          <a
            href={communityHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`text-left transition-colors ${linkClass}`}
          >
            {communityPlatform === 'telegram' ? 'Telegram community' : 'WhatsApp community'}
          </a>
          <button
            type="button"
            onClick={() => handleNav('tutorials')}
            className={`text-left transition-colors cursor-pointer ${linkClass}`}
          >
            Tutorials
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => handleNav('orders')}
              className={`text-left transition-colors cursor-pointer ${linkClass}`}
            >
              My Orders
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (onAuth) {
                  onAuth('signup');
                } else if (onBackHome) {
                  onBackHome();
                }
              }}
              className={`text-left transition-colors cursor-pointer ${linkClass}`}
            >
              Create account
            </button>
          )}
        </div>

        {/* Bottom Copyright, Verification Notice & Legal Links */}
        <div className={`pt-6 border-t flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs ${dividerClass} ${noticeClass}`}>
          <div className="space-y-1.5">
            <p>
              &copy; {new Date().getFullYear()} {siteName}. All rights reserved. Made by{' '}
              {creatorUrl ? (
                <a
                  href={creatorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${creatorClass} underline-offset-2 hover:underline`}
                >
                  {creatorName}
                </a>
              ) : (
                <span className={creatorClass}>{creatorName}</span>
              )}
              .
            </p>
            <p>Wallet funds are credited only after team verification.</p>
          </div>
          <div className="flex flex-wrap items-center gap-4 shrink-0 font-medium">
            <button
              type="button"
              onClick={() => openLegal('terms')}
              className={`transition-colors cursor-pointer ${linkClass}`}
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => openLegal('privacy')}
              className={`transition-colors cursor-pointer ${linkClass}`}
            >
              Privacy Policy
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
