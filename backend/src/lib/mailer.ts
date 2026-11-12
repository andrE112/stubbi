// Sends emails over SMTP with nodemailer (F-15, docs/architecture.md §3).
//
// In development and the demo the SMTP server is Mailpit: it accepts every email and shows
// it in a web page (http://localhost:8025) instead of delivering it. Emails are plain text.
import nodemailer from 'nodemailer';
import { config } from '../config.ts';

export type Email = { to: string; subject: string; text: string };

// A "transport" is nodemailer's connection settings for one mail server. Created once and
// reused for every email. Mailpit needs no login and no encryption; a real mail server
// would need both added here.
const transport = config.smtpHost
  ? nodemailer.createTransport({ host: config.smtpHost, port: config.smtpPort, secure: false })
  : null;

/** True when emails can be sent at all (SMTP_HOST is set). */
export const emailEnabled = transport !== null;

/**
 * Sends one email. Does nothing when no SMTP_HOST is configured (as in the automated
 * tests). Throws if the mail server can't be reached; the caller decides what that means.
 */
export async function sendEmail(email: Email): Promise<void> {
  if (!transport) return;
  await transport.sendMail({ from: config.mailFrom, ...email });
}
