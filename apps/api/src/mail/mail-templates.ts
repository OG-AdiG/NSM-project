/** Wspólny wygląd maili NSM — kompatybilny z klientami poczty (tabele + inline CSS). */

export type MailTone = 'neutral' | 'success' | 'warning' | 'danger';

export type MailContent = {
  preheader?: string;
  eyebrow?: string;
  title: string;
  intro?: string;
  paragraphs?: string[];
  /** Blok wyróżniony (cytat, powód, dane). HTML już bezpieczny / escaped. */
  callout?: { label?: string; body: string; tone?: MailTone };
  details?: Array<{ label: string; value: string }>;
  cta?: { label: string; url: string };
  secondaryNote?: string;
  footerNote?: string;
};

const TONE_BORDER: Record<MailTone, string> = {
  neutral: '#c8c2b8',
  success: '#3d5a4c',
  warning: '#8b6914',
  danger: '#8b3a3a',
};

const TONE_BG: Record<MailTone, string> = {
  neutral: '#f7f4ef',
  success: '#eef4f0',
  warning: '#faf6eb',
  danger: '#f8eeee',
};

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function plainFromHtml(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/(h\d|li|div)>/gi, '\n')
    .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderMail(content: MailContent): { html: string; text: string } {
  const preheader = escapeHtml(content.preheader ?? content.intro ?? content.title);
  const eyebrow = content.eyebrow
    ? `<p style="margin:0 0 8px;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#8a847a;">${escapeHtml(content.eyebrow)}</p>`
    : '';
  const intro = content.intro
    ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#3a3630;">${escapeHtml(content.intro)}</p>`
    : '';
  const paragraphs = (content.paragraphs ?? [])
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#3a3630;">${escapeHtml(p)}</p>`,
    )
    .join('');

  let callout = '';
  if (content.callout) {
    const tone = content.callout.tone ?? 'neutral';
    const label = content.callout.label
      ? `<p style="margin:0 0 6px;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#6b6560;">${escapeHtml(content.callout.label)}</p>`
      : '';
    callout = `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
        <tr>
          <td style="padding:14px 16px;border-left:3px solid ${TONE_BORDER[tone]};background:${TONE_BG[tone]};border-radius:2px;">
            ${label}
            <p style="margin:0;font-size:15px;line-height:1.5;color:#2a2622;">${content.callout.body}</p>
          </td>
        </tr>
      </table>`;
  }

  let details = '';
  if (content.details?.length) {
    const rows = content.details
      .map(
        (d) => `
        <tr>
          <td style="padding:8px 0;font-size:13px;color:#8a847a;width:38%;vertical-align:top;">${escapeHtml(d.label)}</td>
          <td style="padding:8px 0;font-size:14px;color:#1f1c18;font-weight:600;vertical-align:top;">${escapeHtml(d.value)}</td>
        </tr>`,
      )
      .join('');
    details = `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid #e8e2d8;border-bottom:1px solid #e8e2d8;">
        ${rows}
      </table>`;
  }

  const cta = content.cta
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;">
        <tr>
          <td style="border-radius:4px;background:#1f1c18;">
            <a href="${escapeHtml(content.cta.url)}"
               style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#f7f4ef;text-decoration:none;letter-spacing:0.02em;">
              ${escapeHtml(content.cta.label)}
            </a>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 18px;font-size:12px;line-height:1.45;color:#8a847a;word-break:break-all;">
        Jeśli przycisk nie działa, otwórz:<br/>
        <a href="${escapeHtml(content.cta.url)}" style="color:#3d5a4c;">${escapeHtml(content.cta.url)}</a>
      </p>`
    : '';

  const secondary = content.secondaryNote
    ? `<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b6560;">${escapeHtml(content.secondaryNote)}</p>`
    : '';

  const footerNote = content.footerNote
    ? escapeHtml(content.footerNote)
    : 'Wiadomość wygenerowana automatycznie przez system NSM Studio.';

  const html = `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(content.title)}</title>
</head>
<body style="margin:0;padding:0;background:#efeae2;font-family:Georgia,'Times New Roman',serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efeae2;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffdf9;border:1px solid #ddd5c8;border-radius:6px;overflow:hidden;">
          <tr>
            <td style="padding:22px 28px 16px;border-bottom:1px solid #e8e2d8;background:#fffdf9;">
              <p style="margin:0;font-size:20px;letter-spacing:0.18em;text-transform:uppercase;color:#1f1c18;font-weight:700;">NSM</p>
              <p style="margin:4px 0 0;font-size:12px;color:#8a847a;letter-spacing:0.04em;">Studio tatuażu</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 8px;">
              ${eyebrow}
              <h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#1f1c18;font-weight:700;">${escapeHtml(content.title)}</h1>
              ${intro}
              ${paragraphs}
              ${callout}
              ${details}
              ${cta}
              ${secondary}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 24px;border-top:1px solid #e8e2d8;background:#f7f4ef;">
              <p style="margin:0;font-size:12px;line-height:1.5;color:#8a847a;">${footerNote}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { html, text: plainFromHtml(html) };
}
