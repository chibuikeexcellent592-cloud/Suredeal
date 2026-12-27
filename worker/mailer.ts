import { buildVerificationEmailTemplate } from '../shared/emailTemplates.ts';
import type { PlatformSettings } from '../src/types.ts';

export interface EmailSendResult {
  delivered: boolean;
  mode: 'resend' | 'unconfigured';
  error?: string;
}

const MAIL_TIMEOUT_MS = 12_000;

function parseProviderErrorWeb(rawBody: string, status: number): string {
  try {
    const parsed = JSON.parse(rawBody) as { message?: string; error?: { message?: string } | string };
    const msg =
      typeof parsed?.message === 'string'
        ? parsed.message
        : typeof parsed?.error === 'string'
          ? parsed.error
          : parsed?.error?.message;
    if (msg) {
      return `Resend delivery error (${status}): ${msg}`;
    }
  } catch {
    // ignore non-JSON body
  }
  return `Resend rejected request (${status}). Check your RESEND_API_KEY and verified sender domain.`;
}

export async function sendTransactionalEmailWeb(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  settings: PlatformSettings;
  envResendApiKey?: string;
  envResendFrom?: string;
}): Promise<EmailSendResult> {
  const siteName = params.settings.siteName || 'SureDeal Store';
  const resendKey = (params.settings.resendApiKey || params.envResendApiKey || '').trim();
  const from = (
    params.settings.smtpFrom ||
    params.envResendFrom ||
    (params.settings.smtpUser
      ? `${siteName} <${params.settings.smtpUser}>`
      : `${siteName} <onboarding@resend.dev>`)
  ).trim();

  if (!resendKey) {
    return {
      delivered: false,
      mode: 'unconfigured',
      error:
        'Email delivery provider is not configured on the server. Please configure RESEND_API_KEY to send verification emails.',
    };
  }

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
    });
    if (resp.ok) {
      return { delivered: true, mode: 'resend' };
    }
    const errBody = await resp.text();
    console.error('Worker Resend API error:', resp.status, errBody);
    return {
      delivered: false,
      mode: 'resend',
      error: parseProviderErrorWeb(errBody, resp.status),
    };
  } catch (err) {
    console.error('Worker Resend network error:', err);
    return {
      delivered: false,
      mode: 'resend',
      error: err instanceof Error ? err.message : 'Resend request failed',
    };
  }
}

export async function sendVerificationCodeEmailWeb(params: {
  to: string;
  name: string;
  code: string;
  expiresInMinutes: number;
  settings: PlatformSettings;
  envResendApiKey?: string;
  envResendFrom?: string;
}): Promise<EmailSendResult> {
  const rendered = buildVerificationEmailTemplate({
    siteName: params.settings.siteName || 'SureDeal Store',
    recipientName: params.name,
    code: params.code,
    expiresInMinutes: params.expiresInMinutes,
    supportEmail: params.settings.supportEmail || 'chibuikeexcellent592@gmail.com',
    logoUrl: params.settings.siteLogoUrl,
  });

  return sendTransactionalEmailWeb({
    to: params.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    settings: params.settings,
    envResendApiKey: params.envResendApiKey,
    envResendFrom: params.envResendFrom,
  });
}
