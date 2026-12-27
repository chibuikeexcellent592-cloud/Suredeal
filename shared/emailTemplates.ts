export interface VerificationEmailTemplateInput {
  siteName: string;
  recipientName: string;
  code: string;
  expiresInMinutes: number;
  supportEmail: string;
  logoUrl?: string;
}

export interface RenderedEmailTemplate {
  subject: string;
  text: string;
  html: string;
}

export function escapeEmailHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildVerificationEmailTemplate(
  params: VerificationEmailTemplateInput,
): RenderedEmailTemplate {
  const siteName = (params.siteName || 'SureDeal Store').trim();
  const recipientName = (params.recipientName || 'Customer').trim();
  const supportEmail = (params.supportEmail || 'chibuikeexcellent592@gmail.com').trim();
  const expiresInMinutes = Math.max(1, Math.round(params.expiresInMinutes || 10));
  const year = new Date().getFullYear();

  const safeSite = escapeEmailHtml(siteName);
  const safeName = escapeEmailHtml(recipientName);
  const safeCode = escapeEmailHtml(params.code);
  const safeSupport = escapeEmailHtml(supportEmail);
  const validLogo =
    params.logoUrl && /^https?:\/\//i.test(params.logoUrl.trim()) ? params.logoUrl.trim() : '';

  const subject = `${params.code} is your ${siteName} verification code`;

  const text = [
    `Hello ${recipientName},`,
    '',
    `Welcome to ${siteName}. Enter the 6-digit verification code below to verify your email address and activate your account:`,
    '',
    `Verification Code: ${params.code}`,
    '',
    `This code expires in ${expiresInMinutes} minutes. Never share this code with anyone.`,
    '',
    `If you did not request this registration, you can safely ignore this email.`,
    '',
    `Need help? Contact ${supportEmail}`,
    `© ${year} ${siteName}. All rights reserved.`,
  ].join('\n');

  const logoBlock = validLogo
    ? `<img src="${escapeEmailHtml(validLogo)}" alt="${safeSite}" width="40" height="40" style="display:block;border-radius:10px;object-fit:cover;" />`
    : `<div style="width:40px;height:40px;border-radius:10px;background:#0077FF;color:#FFFFFF;font-size:20px;font-weight:800;line-height:40px;text-align:center;">S</div>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F5F9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#0077FF 0%,#0055CC 100%);padding:22px 28px;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="padding-right:12px;vertical-align:middle;">${logoBlock}</td>
                  <td style="vertical-align:middle;">
                    <div style="font-size:16px;font-weight:800;color:#FFFFFF;letter-spacing:-0.01em;">${safeSite}</div>
                    <div style="font-size:12px;color:#DBEAFE;margin-top:2px;">Email Verification</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:22px;font-weight:800;color:#0F172A;letter-spacing:-0.02em;">
                Verify your email address
              </h1>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.65;color:#475569;">
                Hello <strong>${safeName}</strong>, thank you for registering with ${safeSite}. Enter the 6-digit verification code below on the signup page to activate your account:
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 22px;">
                <tr>
                  <td align="center" style="background-color:#EFF6FF;border:1.5px solid #BFDBFE;border-radius:14px;padding:20px 16px;">
                    <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#1D4ED8;margin-bottom:8px;">
                      Verification Code
                    </div>
                    <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:0.26em;color:#0077FF;padding-left:0.26em;">
                      ${safeCode}
                    </div>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#334155;">
                This code expires in <strong>${expiresInMinutes} minutes</strong>.
              </p>
              <div style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px 14px;margin:0 0 20px;font-size:12px;line-height:1.55;color:#64748B;">
                <strong style="color:#334155;">Security tip:</strong> ${safeSite} will never ask you for this code over chat, WhatsApp, or phone. If you did not create this account, you can safely ignore this email.
              </div>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748B;">
                Need help? Contact our team at <a href="mailto:${safeSupport}" style="color:#0077FF;text-decoration:none;font-weight:600;">${safeSupport}</a>.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F8FAFC;border-top:1px solid #E2E8F0;padding:16px 28px;text-align:center;">
              <p style="margin:0;font-size:11px;color:#94A3B8;">
                &copy; ${year} ${safeSite}. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}
