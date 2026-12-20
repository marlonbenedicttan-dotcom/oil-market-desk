// Optional external delivery for watchdog/freshness alerts. GitHub issues remain the source of truth.
// Configure any of these as GitHub Actions secrets:
//   ALERT_WEBHOOK_URL (or WEBHOOK_URL) — Slack/Discord/ntfy/Telegram/generic webhook
//   RESEND_API_KEY + DIGEST_TO (+ optional MAIL_FROM) — email via Resend
//   SMTP_USER + SMTP_PASS + DIGEST_TO (+ optional SMTP_HOST/SMTP_PORT/MAIL_FROM) — email via SMTP
// With none configured the script logs a skip and exits 0. Secrets are never printed.
import { readFileSync } from 'node:fs';
import { webhookPayload } from '../src/lib.js';
import { sendMail } from '../src/smtp.js';

const subject = process.env.ALERT_SUBJECT || 'Watchtower alert';
const url = process.env.ALERT_URL || '';
let text = process.env.ALERT_TEXT || '';
if (!text && process.env.ALERT_TEXT_FILE) {
  try { text = readFileSync(process.env.ALERT_TEXT_FILE, 'utf8'); } catch {}
}
const full = [text.trim(), url].filter(Boolean).join('\n\n');

async function sendEmail() {
  const to = (process.env.DIGEST_TO || '').trim();
  if (!to) return false;
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    const from = (process.env.MAIL_FROM || 'Watchtower Alerts <onboarding@resend.dev>').trim();
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text: full }),
    });
    if (!res.ok) console.warn(`[alert:resend] HTTP ${res.status}`);
    else console.log(`[alert:resend] sent to ${to.replace(/^(.).*(@.*)$/, '$1***$2')}`);
    return res.ok;
  }
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  if (!user || !pass) return false;
  try {
    const port = Number(process.env.SMTP_PORT || 465);
    await sendMail({
      host: (process.env.SMTP_HOST || 'smtp.gmail.com').trim(), port, secure: port === 465,
      user, pass, from: (process.env.MAIL_FROM || user).trim(), to, subject, text: full,
    });
    console.log(`[alert:smtp] sent to ${to.replace(/^(.).*(@.*)$/, '$1***$2')}`);
    return true;
  } catch (e) {
    console.warn(`[alert:smtp] ${e.message}`);
    return false;
  }
}

async function sendWebhook() {
  const target = (process.env.ALERT_WEBHOOK_URL || process.env.WEBHOOK_URL || '').trim();
  if (!target) return false;
  const payload = webhookPayload(target, subject, url ? `${text.trim()}\n\n${url}` : text.trim(), process.env.TELEGRAM_CHAT_ID);
  const headers = { 'content-type': 'application/json', ...(payload.headers || {}) };
  const body = payload.json ? JSON.stringify(payload.json) : payload.raw;
  try {
    const res = await fetch(target, { method: 'POST', headers, body });
    if (!res.ok) console.warn(`[alert:webhook] HTTP ${res.status}`);
    else console.log('[alert:webhook] sent');
    return res.ok;
  } catch (e) {
    console.warn(`[alert:webhook] ${e.message}`);
    return false;
  }
}

const configured = Boolean(
  (process.env.ALERT_WEBHOOK_URL || process.env.WEBHOOK_URL)
  || ((process.env.DIGEST_TO || '').trim() && ((process.env.RESEND_API_KEY || '').trim() || ((process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || '').trim())))
);
if (!configured) {
  console.log('[alert] no external channel configured — GitHub issue remains the alert');
} else {
  await Promise.allSettled([sendEmail(), sendWebhook()]);
}
