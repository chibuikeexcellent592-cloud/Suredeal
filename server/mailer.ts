import nodemailer from 'nodemailer';
import { buildVerificationEmailTemplate } from '../shared/emailTemplates.ts';
import type { PlatformSettings } from '../src/types.ts';

export interface EmailSendResult {
  delivered: boolean;
  mode: 'resend' | 'smtp' | 'unconfigured';
  error?: string;
}

const MAIL_TIMEOUT_MS = 12_000;

function parseProviderError(rawBody: string, status: number): string {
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

function buildSenderAddress(params: {
  siteName: string;
  configuredFrom?: string;
  smtpUser?: string;
  preferResendSandbox: boolean;
}): string {
  const from = (params.configuredFrom || '').trim();
  if (from) return from;
  if (params.smtpUser) return `${params.siteName} <${params.smtpUser}>`;
  return params.preferResendSandbox
    ? `${params.siteName} <onboarding@resend.dev>`
    : `${params.siteName} <no-reply@suredealstore.com>`;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  settings: PlatformSettings;
}): Promise<EmailSendResult> {
  const siteName = params.settings.siteName || 'SureDeal Store';
  const resendKey = (params.settings.resendApiKey || process.env.RESEND_API_KEY || '').trim();
  const smtpHost = (params.settings.smtpHost || process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(params.settings.smtpPort || process.env.SMTP_PORT || 587);
  const smtpUser = (params.settings.smtpUser || process.env.SMTP_USER || '').trim();
  const smtpPass = (params.settings.smtpPass || process.env.SMTP_PASS || '').trim();
  const configuredFrom =
    params.settings.smtpFrom || process.env.RESEND_FROM || process.env.SMTP_FROM || '';

  // 1. Prefer Resend API if configured
  if (resendKey) {
    const from = buildSenderAddress({
      siteName,
      configuredFrom,
      smtpUser,
      preferResendSandbox: true,
    });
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
      console.error('Resend API error:', resp.status, errBody);
      return {
        delivered: false,
        mode: 'resend',
        error: parseProviderError(errBody, resp.status),
      };
    } catch (err) {
      console.error('Resend network error:', err);
      return {
        delivered: false,
        mode: 'resend',
        error: err instanceof Error ? err.message : 'Resend request failed',
      };
    }
  }

  // 2. Otherwise use SMTP via Nodemailer if configured
  if (smtpHost && smtpUser && smtpPass) {
    const from = buildSenderAddress({
      siteName,
      configuredFrom,
      smtpUser,
      preferResendSandbox: false,
    });
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        connectionTimeout: MAIL_TIMEOUT_MS,
        greetingTimeout: MAIL_TIMEOUT_MS,
        socketTimeout: MAIL_TIMEOUT_MS,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      return { delivered: true, mode: 'smtp' };
    } catch (err) {
      console.error('SMTP email send failed:', err);
      return {
        delivered: false,
        mode: 'smtp',
        error: err instanceof Error ? err.message : 'SMTP delivery failed',
      };
    }
  }

  // 3. No mail credentials configured — fail honestly rather than simulating delivery
  return {
    delivered: false,
    mode: 'unconfigured',
    error:
      'Email delivery provider is not configured on the server. Please configure RESEND_API_KEY (or SMTP credentials) to send verification emails.',
  };
}

export async function sendVerificationCodeEmail(params: {
  to: string;
  name: string;
  code: string;
  expiresInMinutes: number;
  settings: PlatformSettings;
}): Promise<EmailSendResult> {
  const rendered = buildVerificationEmailTemplate({
    siteName: params.settings.siteName || 'SureDeal Store',
    recipientName: params.name,
    code: params.code,
    expiresInMinutes: params.expiresInMinutes,
    supportEmail: params.settings.supportEmail || 'chibuikeexcellent592@gmail.com',
    logoUrl: params.settings.siteLogoUrl,
  });

  return sendTransactionalEmail({
    to: params.to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    settings: params.settings,
  });
}
