import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { PublicUser } from '../types';
import { BrandLogo } from './BrandLogo';
import { BrandNameText } from './BrandNameText';
import { CompactFooter } from './CompactFooter';

interface AuthViewProps {
  initialMode: 'login' | 'signup';
  onBack: () => void;
  onSuccess: (user: PublicUser) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function AuthView({ initialMode, onBack, onSuccess }: AuthViewProps) {
  const { catalog, login, signup, verifySignupCode, resendSignupCode, googleAuth, notify } =
    useApp();
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Email verification step state
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null);
  const [verifySessionId, setVerifySessionId] = useState<string>('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [verifyInfo, setVerifyInfo] = useState('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [expirySecondsLeft, setExpirySecondsLeft] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const settings = catalog?.settings;
  const siteName = settings?.siteName || 'SureDeal Store';
  const maintenance = Boolean(settings?.maintenanceMode);
  const otpRequired = settings?.requireEmailVerification !== false;
  const otpCode = otpDigits.join('');
  const googleEnabled = Boolean(
    !maintenance && !verifyEmail && settings?.googleAuthEnabled && settings?.googleClientId?.trim(),
  );
  const googleClientId = settings?.googleClientId?.trim() || '';

  useEffect(() => {
    setMode(initialMode);
    setErrorMsg('');
    setVerifyEmail(null);
    setVerifySessionId('');
    setOtpDigits(['', '', '', '', '', '']);
    setExpiresAt(null);
    setExpirySecondsLeft(0);
  }, [initialMode]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref');
      if (ref) setReferralCode(ref);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (!verifyEmail || !expiresAt) {
      setExpirySecondsLeft(0);
      return;
    }
    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setExpirySecondsLeft(remaining);
    };
    updateRemaining();
    const interval = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(interval);
  }, [verifyEmail, expiresAt]);

  useEffect(() => {
    if (verifyEmail) {
      const focusTimer = window.setTimeout(() => otpInputRefs.current[0]?.focus(), 80);
      return () => window.clearTimeout(focusTimer);
    }
  }, [verifyEmail]);

  useEffect(() => {
    if (!googleEnabled || !googleClientId || !googleBtnRef.current) return;

    let cancelled = false;
    const renderGoogleButton = () => {
      if (cancelled || !googleBtnRef.current || !window.google?.accounts?.id) return;
      try {
        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: async (response: { credential?: string }) => {
            if (!response.credential) {
              setErrorMsg('Google did not return a credential token. Please try again.');
              return;
            }
            setErrorMsg('');
            setGoogleBusy(true);
            try {
              const loggedUser = await googleAuth(
                response.credential,
                referralCode.trim() || undefined,
              );
              notify(`Signed in with Google as ${loggedUser.name}`, 'success');
              onSuccess(loggedUser);
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed');
            } finally {
              setGoogleBusy(false);
            }
          },
        });
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'outline',
          size: 'large',
          width: 340,
          text: mode === 'signup' ? 'signup_with' : 'signin_with',
          shape: 'pill',
        });
      } catch {
        // ignore rendering error
      }
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src="https://accounts.google.com/gsi/client"]',
      );
      if (existingScript) {
        existingScript.addEventListener('load', renderGoogleButton);
        return () => {
          cancelled = true;
          existingScript.removeEventListener('load', renderGoogleButton);
        };
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = renderGoogleButton;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
    };
  }, [googleEnabled, googleClientId, mode, referralCode, googleAuth, notify, onSuccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      if (mode === 'login' || maintenance) {
        const loggedUser = await login(email.trim(), password);
        notify(`Welcome back, ${loggedUser.name}`, 'success');
        onSuccess(loggedUser);
      } else {
        const res = await signup(
          name.trim(),
          email.trim(),
          password,
          referralCode.trim() || undefined,
        );
        if (res.user) {
          notify(`Welcome to ${siteName}, ${res.user.name}!`, 'success');
          onSuccess(res.user);
        } else if (res.requiresVerification && res.sessionId && res.mailSent !== false) {
          const targetEmail = res.email || email.trim().toLowerCase();
          setVerifyEmail(targetEmail);
          setVerifySessionId(res.sessionId);
          setOtpDigits(['', '', '', '', '', '']);
          setExpiresAt(res.expiresAt || Date.now() + 10 * 60 * 1000);
          setResendCooldown(res.cooldownSeconds ?? 60);
          setVerifyInfo(
            res.message || 'We’ve sent a 6-digit verification code to your email address.',
          );
          notify('We’ve sent a 6-digit verification code to your email address.', 'info');
        } else {
          setErrorMsg(
            res.message ||
              'Email delivery could not be completed. Please try again shortly.',
          );
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpDigitChange = (index: number, rawValue: string) => {
    const digitsOnly = rawValue.replace(/\D/g, '');
    if (!digitsOnly) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (digitsOnly.length > 1) {
      // Handle paste or OS autofill into a single box
      setOtpDigits((prev) => {
        const next = [...prev];
        for (let offset = 0; offset < digitsOnly.length && index + offset < 6; offset += 1) {
          next[index + offset] = digitsOnly[offset];
        }
        return next;
      });
      const targetIdx = Math.min(5, index + digitsOnly.length);
      otpInputRefs.current[targetIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digitsOnly;
      return next;
    });
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (otpDigits[index]) {
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        otpInputRefs.current[index - 1]?.focus();
        setOtpDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
      e.preventDefault();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setOtpDigits(next);
    const focusIdx = Math.min(5, pasted.length - 1);
    otpInputRefs.current[focusIdx]?.focus();
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyEmail || !verifySessionId) return;
    setErrorMsg('');
    const cleaned = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setErrorMsg('Please enter all 6 digits of the verification code sent to your email.');
      return;
    }
    setVerifying(true);
    try {
      const verifiedUser = await verifySignupCode(verifyEmail, cleaned, verifySessionId);
      notify(`Email verified! Welcome to ${siteName}, ${verifiedUser.name}`, 'success');
      onSuccess(verifiedUser);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setVerifying(false);
    }
  };

  const handleResendCode = async () => {
    if (!verifyEmail || !verifySessionId || resending || resendCooldown > 0) return;
    setErrorMsg('');
    setResending(true);
    try {
      const res = await resendSignupCode(verifyEmail, verifySessionId);
      if (res.mailSent === false) {
        setResendCooldown(res.cooldownSeconds ?? 10);
        setErrorMsg(res.error || 'Email delivery failed. Please try again.');
        return;
      }
      setOtpDigits(['', '', '', '', '', '']);
      setExpiresAt(res.expiresAt || Date.now() + 10 * 60 * 1000);
      setResendCooldown(res.cooldownSeconds ?? 60);
      setVerifyInfo(
        res.message || 'We’ve sent a 6-digit verification code to your email address.',
      );
      notify(`A new 6-digit code was sent to ${verifyEmail}`, 'success');
      window.setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend verification code');
    } finally {
      setResending(false);
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--site-bg)]">
      <div className="flex-1 flex flex-col justify-center items-center px-6 py-12">
      <div className="w-full max-w-md">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to {siteName}
        </button>

        <div className="mb-6">
          <div className="mb-4 inline-flex items-center gap-3">
            <BrandLogo
              logoUrl={settings?.siteLogoUrl}
              siteName={siteName}
              size="lg"
              shape="rounded"
            />
            <span className="font-display text-sm font-extrabold uppercase tracking-wide text-slate-800 dark:text-slate-200">
              <BrandNameText settings={settings} />
            </span>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {verifyEmail
              ? 'Verify your email'
              : maintenance
                ? 'Authorized Team Access'
                : mode === 'login'
                  ? 'Sign in to your account'
                  : 'Create your account'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
            {verifyEmail
              ? 'Enter the code below to finish creating your account.'
              : maintenance
                ? 'Protected Maintenance Mode is enabled. Only our team can sign in right now.'
                : mode === 'login'
                  ? 'Access your SMS verification numbers, boosting campaigns, and digital vault.'
                  : 'Register for instant virtual numbers, proxies, boosting, and automated Naira wallet funding.'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-7 shadow-xs">
          {maintenance && (
            <div className="mb-5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Maintenance Mode active · Team credentials required</span>
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {verifyEmail ? (
            <form onSubmit={handleVerifyCode} className="space-y-5">
              <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
                <Mail className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-sky-400" />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {verifyInfo || 'We’ve sent a 6-digit verification code to your email address.'}
                  </p>
                  <p className="mt-1 opacity-85 break-all">
                    Sent to <span className="font-semibold">{verifyEmail}</span>
                    {expiresAt ? (
                      <>
                        {' · '}
                        <span
                          className={
                            expirySecondsLeft <= 60
                              ? 'font-semibold text-rose-600 dark:text-rose-400'
                              : 'font-medium'
                          }
                        >
                          {expirySecondsLeft > 0
                            ? `Expires in ${formatTimer(expirySecondsLeft)}`
                            : 'Code expired'}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5 text-center">
                  Enter 6-Digit Verification Code
                </label>
                <div
                  className="grid grid-cols-6 gap-2 sm:gap-2.5"
                  role="group"
                  aria-label="6-digit verification code"
                >
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        otpInputRefs.current[index] = el;
                      }}
                      id={index === 0 ? 'auth-otp' : `auth-otp-${index}`}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Verification code digit ${index + 1}`}
                      value={digit}
                      onChange={(e) => handleOtpDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(index, e)}
                      onPaste={handleOtpPaste}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full h-12 sm:h-14 text-center text-xl sm:text-2xl font-mono font-extrabold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors tabular-nums"
                    />
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center mt-2">
                  Check your inbox and spam/junk folder. Codes expire after 10 minutes.
                </p>
              </div>

              <button
                type="submit"
                disabled={verifying || otpCode.length !== 6 || (expiresAt !== null && expirySecondsLeft <= 0)}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{verifying ? 'Verifying...' : 'Verify'}</span>
              </button>

              <div className="flex items-center justify-between pt-2 text-xs gap-2">
                <button
                  type="button"
                  disabled={resending || resendCooldown > 0}
                  onClick={() => void handleResendCode()}
                  className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-sky-400 hover:underline disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                  <span>
                    {resendCooldown > 0
                      ? `Resend Code (${resendCooldown}s)`
                      : resending
                        ? 'Sending...'
                        : 'Resend Code'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVerifyEmail(null);
                    setVerifySessionId('');
                    setOtpDigits(['', '', '', '', '', '']);
                    setExpiresAt(null);
                    setExpirySecondsLeft(0);
                    setErrorMsg('');
                  }}
                  className="font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Change email
                </button>
              </div>
            </form>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && !maintenance && (
                  <div>
                    <label
                      htmlFor="auth-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 focus-within:ring-2 focus-within:ring-blue-600 focus-within:border-blue-600">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="flex-1 min-w-0 py-0.5 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="inline-flex items-center justify-center p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'signup' && !maintenance && (
                  <div>
                    <label
                      htmlFor="auth-referral"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Referral Code (Optional)
                    </label>
                    <input
                      id="auth-referral"
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value)}
                      placeholder="e.g. SD4A8F1C"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 font-mono uppercase"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleBusy}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting
                    ? mode === 'login' || maintenance
                      ? 'Signing in...'
                      : otpRequired
                        ? 'Sending verification code...'
                        : 'Creating account...'
                    : mode === 'login' || maintenance
                      ? 'Sign In'
                      : otpRequired
                        ? 'Continue'
                        : 'Create Account'}
                </button>
              </form>

              {googleEnabled && (
                <div className="mt-4 space-y-3">
                  <div className="relative flex items-center justify-center">
                    <span className="w-full border-t border-slate-200 dark:border-slate-800" />
                    <span className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 bg-white dark:bg-slate-900 shrink-0">
                      Or continue with
                    </span>
                    <span className="w-full border-t border-slate-200 dark:border-slate-800" />
                  </div>
                  <div className="flex flex-col items-center justify-center">
                    <div ref={googleBtnRef} className="min-h-[42px] flex items-center justify-center" />
                    {googleBusy && (
                      <p className="text-xs text-slate-500 mt-1.5">Verifying Google session...</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {!maintenance && !verifyEmail && (
            <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-600 dark:text-slate-400">
              {mode === 'login' ? (
                <>
                  New to {siteName}?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setMode('signup');
                    }}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Create a free account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setMode('login');
                    }}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
      <CompactFooter />
    </div>
  );
}
