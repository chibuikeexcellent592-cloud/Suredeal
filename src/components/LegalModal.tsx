import { useEffect } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function LegalModal() {
  const { legalModalTab, openLegal, closeLegal, catalog } = useApp();
  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const supportEmail = settings?.supportEmail?.trim() || 'support@suredealstore.com';
  const creatorName = settings?.creatorName?.trim() || 'Excellent';
  const year = new Date().getFullYear();

  useEffect(() => {
    if (!legalModalTab) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLegal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [legalModalTab, closeLegal]);

  if (!legalModalTab) return null;

  const isTerms = legalModalTab === 'terms';

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={closeLegal}
      role="dialog"
      aria-modal="true"
      aria-label={isTerms ? 'Terms of Service' : 'Privacy Policy'}
    >
      <div
        className="animate-modal-pop w-full max-w-3xl max-h-[88vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {isTerms ? (
              <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                {isTerms ? 'Terms of Service' : 'Privacy Policy'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {siteName} · Last updated {year}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeLegal}
            aria-label="Close legal document"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 shrink-0 bg-slate-50/60 dark:bg-slate-950/40">
          <button
            type="button"
            onClick={() => openLegal('terms')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              isTerms
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-400'
            }`}
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => openLegal('privacy')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              !isTerms
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-400'
            }`}
          >
            Privacy Policy
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {isTerms ? (
            <>
              <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  Marketplace Refund Guarantee
                </p>
                <p className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-100">
                  Every product sold in the {siteName} marketplace is protected. If a purchased
                  product is not delivered or your credentials do not arrive, you are entitled to a
                  full refund back to your wallet once verified by our team.
                </p>
              </div>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  1. Acceptance of Terms
                </h3>
                <p>
                  By creating an account, browsing, funding your wallet, or purchasing any service on{' '}
                  {siteName}, you agree to follow these Terms of Service and our Privacy Policy. If
                  you do not agree with any part of these terms, please discontinue use of the
                  platform.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  2. Accounts &amp; Security
                </h3>
                <p>
                  You are responsible for keeping your login email, password, and active device
                  sessions confidential. Notify our team immediately if you suspect unauthorized
                  access to your account or wallet. We may temporarily restrict accounts showing
                  fraudulent, abusive, or suspicious activity to protect the community.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  3. Wallet Funding &amp; Team Verification
                </h3>
                <p>
                  All wallet top-ups must come from legitimate payment sources matching the amount
                  and reference you submit. Wallet funds are credited strictly after review and
                  verification by our team. Submitting edited, duplicate, or fraudulent payment
                  receipts may result in permanent account suspension without credit.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  4. Marketplace Products &amp; Non-Delivery Refunds
                </h3>
                <p>
                  Digital tools, proxies, VPNs, keys, and verified accounts are delivered straight to
                  your Vault and Orders history. If any marketplace product is <strong>not delivered</strong>{' '}
                  after payment is deducted, or fails to arrive in your Vault, you qualify for a full
                  wallet refund. Simply reach out via Support Desk with your order ID and our team
                  will verify the delivery record and process either prompt replacement or a full
                  refund to your {siteName} wallet.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  5. Virtual SMS Verification Numbers
                </h3>
                <p>
                  Rented virtual numbers are for legitimate one-time verification (OTP) use within
                  the active session window. Once a code is received, that order is marked complete
                  and additional codes cannot be requested on the same order. If no OTP arrives
                  before the timer expires—or you cancel before receiving a code—the charged amount
                  is automatically refunded to your wallet.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  6. Social Media Boosting Campaigns
                </h3>
                <p>
                  Ensure target links, usernames, and accounts are public and correctly formatted
                  before submitting an order. Orders placed with invalid or private targets cannot be
                  reversed once fulfillment begins. If a campaign cannot be fulfilled due to a service
                  issue on our side, our team will issue a wallet refund or replacement.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  7. Acceptable &amp; Prohibited Use
                </h3>
                <p>
                  {siteName} provides digital tools solely for lawful and legitimate purposes. You
                  agree not to use purchased numbers, proxies, accounts, or boosting services for
                  scams, phishing, harassment, identity theft, spam, or any illegal activity. You
                  bear full responsibility for how you use tools obtained through the store.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  8. Availability &amp; Updates
                </h3>
                <p>
                  We continuously work to keep {siteName} fast, reliable, and available across all
                  devices. Occasional maintenance windows may pause ordering temporarily while all
                  existing wallet balances, receipts, and Vault items remain safe. We may update
                  these terms periodically; continued use of {siteName} confirms acceptance of the
                  updated terms.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  1. Information We Collect
                </h3>
                <p>
                  When you register and use {siteName}, we collect only what is needed to operate
                  your account and fulfill orders: your name, email address, securely hashed
                  password, optional referral code, wallet transaction history, uploaded payment
                  receipts, order details, support messages, and basic device/browser preference data.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  2. How We Use Your Data
                </h3>
                <p>
                  We use your information to authenticate your account, verify wallet deposits
                  through our team, deliver digital products and OTP codes, track referral rewards,
                  resolve refund requests and support tickets, prevent fraud, and improve platform
                  reliability across mobile and desktop devices.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  3. Privacy in Public Activity
                </h3>
                <p>
                  Recent purchase activity shown on the storefront displays only masked initials
                  (never your full name, email address, phone number, or credentials). Your Vault
                  items, wallet balance, and private support threads remain strictly accessible only
                  to your account and our authorized support team.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  4. Receipts &amp; Verification Data
                </h3>
                <p>
                  Uploaded transfer receipts are used exclusively by our team to confirm legitimate
                  deposits, audit duplicate references, and credit your wallet accurately. We do not
                  sell, rent, or publicly expose your payment proofs.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  5. Local Storage &amp; Preferences
                </h3>
                <p>
                  Your browser stores minimal preferences locally—such as dark/light theme, session
                  authentication tokens, welcome popup state, and preferred marketplace card size—to
                  keep your experience fast and responsive when you return.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  6. Data Security &amp; Protection
                </h3>
                <p>
                  We use modern authentication controls, strict input validation, and protected
                  server endpoints to safeguard your data. No online service can guarantee absolute
                  immunity from all risks, so we recommend using a strong, unique password and
                  logging out on shared devices.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  7. Data Retention &amp; Your Choices
                </h3>
                <p>
                  We retain account and transaction records as long as your account remains active or
                  as required to resolve disputes, refunds, and accounting integrity. You may update
                  your profile details in Settings or contact our team anytime to request account
                  review or deletion assistance.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  8. Contact Our Team
                </h3>
                <p>
                  If you have questions about these terms, a non-delivery refund claim, or how your
                  personal data is handled, reach our team at{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {supportEmail}
                  </a>{' '}
                  or via the Support Desk inside your dashboard.
                </p>
              </section>
            </>
          )}
        </div>

        {/* Bottom Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0 bg-slate-50/60 dark:bg-slate-950/40">
          <span>
            &copy; {year} {siteName}, all rights reserved · made by {creatorName}
          </span>
          <button
            type="button"
            onClick={closeLegal}
            className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
