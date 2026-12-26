import { Mail, MessageCircle, Send } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from './BrandLogo';

interface SiteFooterProps {
  className?: string;
  onNavigate?: (tab: string) => void;
  onAuth?: (mode: 'login' | 'signup') => void;
  onBackHome?: () => void;
}

function getSafeHref(raw?: string, fallback = ''): string {
  const trimmed = (raw || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return fallback;
}

export function SiteFooter({
  className = '',
  onNavigate,
  onAuth,
  onBackHome,
}: SiteFooterProps) {
  const { user, catalog } = useApp();
  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const siteTagline = settings?.siteTagline || 'Your one-stop digital store';
  const footerTagline =
    settings?.footerTagline?.trim() || 'Your one-stop plug for digital products & services.';
  const creatorName = settings?.creatorName?.trim() || 'Excellent';
  const creatorUrl = getSafeHref(settings?.creatorUrl);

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

  return (
    <footer
      className={`w-full bg-[#132E63] dark:bg-[#0B1C3E] text-white ${className}`}
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 pt-10 pb-8 space-y-8">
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
            className="flex items-center gap-3 text-left cursor-pointer"
          >
            <BrandLogo
              logoUrl={settings?.siteLogoUrl}
              siteName={siteName}
              size="md"
              shape="rounded"
            />
            <div className="min-w-0">
              <p className="font-display text-lg font-extrabold text-white leading-tight truncate">
                {siteName}
              </p>
              <p className="text-xs text-blue-200/80 leading-tight truncate">
                {siteTagline}
              </p>
            </div>
          </button>

          <p className="text-sm text-blue-100/85 max-w-md leading-relaxed">
            {footerTagline}
          </p>

          {/* Circular Social / Support Icons */}
          <div className="flex items-center gap-3 pt-1">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp support"
              className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <MessageCircle className="w-5 h-5" />
            </a>
            <a
              href={telegramHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={communityPlatform === 'telegram' ? 'Telegram community' : 'Community channel'}
              className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <Send className="w-5 h-5" />
            </a>
            <a
              href={`mailto:${supportEmail}`}
              aria-label="Email support"
              className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <Mail className="w-5 h-5" />
            </a>
          </div>
        </div>

        {/* Two-Column Quick Links */}
        <div className="grid grid-cols-2 gap-x-8 gap-y-3.5 max-w-lg text-sm font-medium text-white/95">
          <button
            type="button"
            onClick={() => handleNav('marketplace')}
            className="text-left hover:text-sky-300 transition-colors cursor-pointer"
          >
            Marketplace
          </button>
          <button
            type="button"
            onClick={() => handleNav('support')}
            className="text-left hover:text-sky-300 transition-colors cursor-pointer"
          >
            Contact support
          </button>
          <button
            type="button"
            onClick={() => handleNav('sms')}
            className="text-left hover:text-sky-300 transition-colors cursor-pointer"
          >
            Buy Number
          </button>
          <a
            href={communityHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-left hover:text-sky-300 transition-colors"
          >
            {communityPlatform === 'telegram' ? 'Telegram community' : 'WhatsApp community'}
          </a>
          <button
            type="button"
            onClick={() => handleNav('tutorials')}
            className="text-left hover:text-sky-300 transition-colors cursor-pointer"
          >
            Tutorials
          </button>
          {user ? (
            <button
              type="button"
              onClick={() => handleNav('orders')}
              className="text-left hover:text-sky-300 transition-colors cursor-pointer"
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
              className="text-left hover:text-sky-300 transition-colors cursor-pointer"
            >
              Create account
            </button>
          )}
        </div>

        {/* Bottom Copyright & Verification Notice */}
        <div className="pt-6 border-t border-white/15 space-y-1.5 text-xs text-blue-100/75">
          <p>
            &copy; {new Date().getFullYear()} {siteName}. All rights reserved. Made by{' '}
            {creatorUrl ? (
              <a
                href={creatorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-white hover:text-sky-300 underline-offset-2 hover:underline"
              >
                {creatorName}
              </a>
            ) : (
              <span className="font-semibold text-white">{creatorName}</span>
            )}
            .
          </p>
          <p>Wallet funds are credited only after admin verification.</p>
        </div>
      </div>
    </footer>
  );
}
