import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  Mail,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { copyText } from '../lib/api';
import { BrandLogo } from './BrandLogo';
import { BrandNameText } from './BrandNameText';

interface LegalPageProps {
  activeTab: 'terms' | 'privacy';
  onSwitchTab: (tab: 'terms' | 'privacy') => void;
  onBack: () => void;
}

interface LegalSection {
  id: string;
  heading: string;
  body: string;
}

function parseCustomSections(raw: string): LegalSection[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const blocks = trimmed
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  if (!blocks.length) return null;

  return blocks.map((block, idx) => {
    const lines = block.split('\n');
    const first = lines[0]?.trim() || '';
    const hasHeading = lines.length > 1 || /^\d+\.\s/.test(first);
    if (hasHeading && lines.length > 1) {
      return {
        id: `custom-${idx + 1}`,
        heading: first.replace(/^#+\s*/, ''),
        body: lines.slice(1).join('\n').trim(),
      };
    }
    return {
      id: `custom-${idx + 1}`,
      heading: `Section ${idx + 1}`,
      body: block,
    };
  });
}

export function LegalPage({ activeTab, onSwitchTab, onBack }: LegalPageProps) {
  const { catalog, notify } = useApp();
  const [copiedLink, setCopiedLink] = useState(false);

  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const supportEmail = settings?.supportEmail?.trim() || 'support@suredealstore.com';
  const creatorName = settings?.creatorName?.trim() || 'Excellent';
  const effectiveDate = settings?.legalEffectiveDate?.trim() || `December ${new Date().getFullYear()}`;
  const isTerms = activeTab === 'terms';

  const sections = useMemo<LegalSection[]>(() => {
    const customRaw = isTerms
      ? settings?.termsCustomText || ''
      : settings?.privacyCustomText || '';
    const parsedCustom = parseCustomSections(customRaw);
    if (parsedCustom) return parsedCustom;

    if (isTerms) {
      return [
        {
          id: 'acceptance',
          heading: '1. Acceptance of Terms',
          body: `By creating an account, browsing, funding your wallet, or purchasing any digital service on ${siteName}, you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree with any section, please discontinue use of the platform.`,
        },
        {
          id: 'accounts',
          heading: '2. Accounts & Security',
          body: `You are responsible for keeping your login email, password, and active device sessions secure. Notify our support team immediately if you suspect unauthorized access to your account or wallet. We may restrict accounts showing fraudulent, abusive, or suspicious behavior to protect the community.`,
        },
        {
          id: 'funding',
          heading: '3. Wallet Funding (Payrep MFB & Backup Transfer)',
          body: `Your personal dedicated Payrep MFB virtual account credits your ${siteName} wallet automatically within seconds once a legitimate transfer settles. If you use the backup Manual Bank Transfer option, funds are credited after review and verification by our team. Submitting edited, duplicate, or fraudulent payment receipts may result in permanent suspension without credit.`,
        },
        {
          id: 'marketplace',
          heading: '4. Marketplace Products & Non-Delivery Guarantee',
          body: `Digital tools, proxies, VPN licenses, keys, and verified accounts are delivered straight to your Vault and Orders history. If any marketplace product is not delivered after wallet deduction, or fails to arrive in your Vault, you qualify for a full refund back to your ${siteName} wallet once our team verifies the delivery record.`,
        },
        {
          id: 'numbers',
          heading: '5. Virtual OTP Numbers (Buy Number)',
          body: `Virtual numbers purchased through ${siteName} are intended for legitimate one-time verification (OTP) use. Once a verification code is received, the order completes. If no OTP arrives before expiration—or if you cancel before receiving a code—the charged amount is automatically refunded to your wallet balance.`,
        },
        {
          id: 'boosting',
          heading: '6. Social Media Boosting Services',
          body: `Our Social Media Boosting engine is currently under active development and upgrade. Previously placed boosting orders remain visible in your order history while new upgrades are prepared.`,
        },
        {
          id: 'prohibited',
          heading: '7. Acceptable & Lawful Use',
          body: `${siteName} provides digital tools strictly for lawful and legitimate purposes. You agree not to use virtual numbers, proxies, accounts, or other products obtained through this store for scams, phishing, harassment, identity theft, spam, or any illegal activity.`,
        },
        {
          id: 'availability',
          heading: '8. Platform Availability & Updates',
          body: `We continuously improve ${siteName} to stay fast, reliable, and accessible across desktop and mobile devices. Occasional maintenance windows may briefly pause new orders while existing wallet balances, Vault items, and order records remain safe. Continued use after updates confirms acceptance of the revised terms.`,
        },
      ];
    }

    return [
      {
        id: 'collection',
        heading: '1. Information We Collect',
        body: `When you register and use ${siteName}, we collect only what is needed to run your account and deliver your orders: your name, email address, securely hashed password, optional referral code, wallet transaction records, dedicated virtual funding account reference, uploaded backup payment receipts, order history, and support messages.`,
      },
      {
        id: 'usage',
        heading: '2. How We Use Your Information',
        body: `Your information is used solely to authenticate your account, automatically match and credit Payrep MFB wallet transfers, verify backup transfer receipts, deliver Marketplace credentials and virtual OTP codes, track referral rewards, prevent fraud, and resolve support requests.`,
      },
      {
        id: 'activity',
        heading: '3. Privacy in Public Storefront Activity',
        body: `Any recent activity displayed publicly on the storefront uses masked initials only—never your full name, email address, phone number, or purchased credentials. Your Vault items, wallet balance, and support threads are strictly private to your account and authorized support staff.`,
      },
      {
        id: 'payments',
        heading: '4. Payment & Receipt Data Protection',
        body: `Automatic Payrep MFB webhook events are verified using cryptographic signatures before crediting wallets. Backup transfer screenshots are inspected solely by our team to prevent duplicate references and confirm legitimate deposits. We never sell, rent, or publicly expose your payment information.`,
      },
      {
        id: 'storage',
        heading: '5. Browser Storage & Fast-Load Caching',
        body: `Your browser stores minimal local preferences—such as light/dark theme, active tab position, authentication token, and lightweight catalog caches—so ${siteName} loads rapidly and keeps your place even on slower mobile networks.`,
      },
      {
        id: 'security',
        heading: '6. Security Measures',
        body: `We apply strict server-side input validation, authenticated API access checks, role-scoped admin permissions, and signed webhook verification. For your safety, we recommend using a strong, unique password and signing out on shared devices.`,
      },
      {
        id: 'retention',
        heading: '7. Data Retention & Your Rights',
        body: `Account and transaction records are retained while your account remains active and as required for refund verification, dispute resolution, and accounting integrity. You may update profile details anytime inside Settings or contact our team for account review or deletion assistance.`,
      },
      {
        id: 'contact',
        heading: '8. Contact & Support',
        body: `If you have questions about these policies, a refund review, or your personal data, email ${supportEmail} or open a ticket through the Support Desk inside your ${siteName} dashboard.`,
      },
    ];
  }, [isTerms, settings?.termsCustomText, settings?.privacyCustomText, siteName, supportEmail]);

  const handleCopyLink = async () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', activeTab);
      url.searchParams.delete('tab');
      url.searchParams.delete('adminTab');
      await copyText(url.toString());
      setCopiedLink(true);
      notify('Page link copied!', 'success');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      notify('Could not copy page link', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--site-bg)] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Professional Navigation Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Back</span>
          </button>

          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
          >
            <BrandLogo logoUrl={settings?.siteLogoUrl} siteName={siteName} size="sm" shape="rounded" />
            <span className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              <BrandNameText settings={settings} />
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{copiedLink ? 'Copied' : 'Copy Link'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </header>

      {/* Hero Band */}
      <section className="border-b border-slate-200 dark:border-slate-800 bg-gradient-to-br from-blue-600 via-blue-600 to-sky-500 text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-xs text-[11px] font-bold uppercase tracking-wider">
            {isTerms ? <FileText className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Official Legal Documentation · {siteName}
          </div>

          <div className="space-y-2 max-w-2xl">
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight">
              {isTerms ? 'Terms of Service' : 'Privacy Policy'}
            </h1>
            <p className="text-sm sm:text-base text-blue-50 leading-relaxed">
              {isTerms
                ? `Clear, fair rules covering wallet funding, instant digital deliveries, virtual OTP numbers, and refund guarantees on ${siteName}.`
                : `How ${siteName} collects, protects, and respects your personal account, payment, and order data.`}
            </p>
            <p className="text-xs font-semibold text-blue-100">
              Effective Date: {effectiveDate}
            </p>
          </div>

          {/* Document Switcher */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSwitchTab('terms')}
              className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                isTerms
                  ? 'bg-white text-blue-700 shadow-md'
                  : 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
              }`}
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('privacy')}
              className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                !isTerms
                  ? 'bg-white text-blue-700 shadow-md'
                  : 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
              }`}
            >
              Privacy Policy
            </button>
          </div>
        </div>
      </section>

      {/* Main Content with Sticky Table of Contents */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Desktop Table of Contents */}
          <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 sticky top-24">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                On this page
              </p>
              <nav className="space-y-1">
                {sections.map((sec) => (
                  <a
                    key={sec.id}
                    href={`#${sec.id}`}
                    className="block px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-sky-300 transition-colors"
                  >
                    {sec.heading}
                  </a>
                ))}
              </nav>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <a
                  href={`mailto:${supportEmail}`}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline break-all"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  {supportEmail}
                </a>
              </div>
            </div>
          </aside>

          {/* Article Body */}
          <article className="lg:col-span-8 xl:col-span-9 space-y-6">
            {isTerms && (
              <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    Buyer Protection &amp; Refund Guarantee
                  </p>
                  <p className="text-sm text-emerald-900 dark:text-emerald-100 leading-relaxed">
                    Every Marketplace order and virtual OTP number on {siteName} is protected. Undelivered Marketplace items or unreceived OTP codes qualify for a full wallet refund.
                  </p>
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
              {sections.map((sec) => (
                <section key={sec.id} id={sec.id} className="py-6 first:pt-0 last:pb-0 scroll-mt-24 space-y-2.5">
                  <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                    {sec.heading}
                  </h2>
                  <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {sec.body}
                  </p>
                </section>
              ))}
            </div>

            <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/60 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Questions about our {isTerms ? 'Terms' : 'Privacy Policy'}?
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Reach our team at{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-bold text-blue-600 dark:text-sky-400 hover:underline"
                  >
                    {supportEmail}
                  </a>{' '}
                  or via Support Desk in your workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
              >
                Return to {siteName}
              </button>
            </div>
          </article>
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            &copy; {new Date().getFullYear()} {siteName}, all rights reserved made by{' '}
            <strong className="text-slate-700 dark:text-slate-200">{creatorName}</strong>
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onSwitchTab('terms')}
              className={`font-semibold cursor-pointer hover:text-blue-600 dark:hover:text-sky-400 ${
                isTerms ? 'text-blue-600 dark:text-sky-400' : ''
              }`}
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('privacy')}
              className={`font-semibold cursor-pointer hover:text-blue-600 dark:hover:text-sky-400 ${
                !isTerms ? 'text-blue-600 dark:text-sky-400' : ''
              }`}
            >
              Privacy Policy
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
