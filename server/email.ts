import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

function getAppUrl(): string {
  return (process.env['APP_URL']?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
}

function isSmtpConfigured(): boolean {
  return Boolean(process.env['SMTP_HOST']?.trim());
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (transporter) return transporter;
  const host = process.env['SMTP_HOST']?.trim();
  if (!host) return null;

  const port = Number(process.env['SMTP_PORT'] || 587);
  const user = process.env['SMTP_USER']?.trim();
  const pass = process.env['SMTP_PASS']?.trim();

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass } : undefined,
  });
  return transporter;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendMail(message: MailMessage): Promise<boolean> {
  const from =
    process.env['SMTP_FROM']?.trim() ||
    process.env['SMTP_USER']?.trim() ||
    'LivreAI <no-reply@livreai.com.br>';

  const transport = getTransporter();
  if (!transport) {
    console.warn(
      `[Email] SMTP não configurado. E-mail não enviado para ${message.to} (${message.subject}).\n${message.text}`,
    );
    return false;
  }

  await transport.sendMail({
    from,
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
  });
  return true;
}

export interface EmailLinkResult {
  link: string;
  delivered: boolean;
}

export async function sendVerificationEmail(
  user: { email: string; name: string },
  token: string,
): Promise<EmailLinkResult> {
  const link = `${getAppUrl()}/verificar-email?token=${encodeURIComponent(token)}`;
  const delivered = await sendMail({
    to: user.email,
    subject: 'Confirme seu e-mail — LivreAI',
    text: `Olá, ${user.name}!\n\nConfirme seu e-mail acessando o link abaixo:\n${link}\n\nO link expira em 24 horas.`,
    html: `<p>Olá, ${escapeHtml(user.name)}!</p>
<p>Confirme seu e-mail clicando no link abaixo:</p>
<p><a href="${link}">${link}</a></p>
<p>O link expira em 24 horas.</p>`,
  });
  return { link, delivered };
}

export async function sendPasswordResetEmail(
  user: { email: string; name: string },
  token: string,
): Promise<EmailLinkResult> {
  const link = `${getAppUrl()}/redefinir-senha?token=${encodeURIComponent(token)}`;
  const delivered = await sendMail({
    to: user.email,
    subject: 'Redefinir sua senha — LivreAI',
    text: `Olá, ${user.name}!\n\nPara redefinir sua senha, acesse o link abaixo:\n${link}\n\nO link expira em 1 hora. Se você não solicitou, ignore este e-mail.`,
    html: `<p>Olá, ${escapeHtml(user.name)}!</p>
<p>Para redefinir sua senha, acesse o link abaixo:</p>
<p><a href="${link}">${link}</a></p>
<p>O link expira em 1 hora. Se você não solicitou a redefinição, ignore este e-mail.</p>`,
  });
  return { link, delivered };
}
