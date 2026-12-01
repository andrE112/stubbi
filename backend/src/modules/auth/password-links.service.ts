// "Set your password" links by email (ADR-012). One mechanism for three cases: a new
// account, a reset by an admin, and "Forgot your password?" on the login page.
//
// A link carries a random token; only its SHA-256 hash is stored (table PasswordToken),
// like a refresh token's, so someone who reads the database can't use an open link. The
// token sits after the "#" in the link, so it never reaches the server's logs.
//
// Choosing a password with a link never touches two-factor login (ADR-010): the
// authenticator secret and the recovery codes are not read or changed here, and the person
// is not logged in by it, so the next login still asks for their code.
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { HttpError } from '../../lib/errors.ts';
import { logger } from '../../lib/logger.ts';
import { sendEmail } from '../../lib/mailer.ts';
import { hashPassword } from '../../lib/password.ts';
import { revokeAllTokensForUser } from '../../lib/tokens.ts';
import type { PasswordTokenKind } from '../../generated/prisma/client.ts';

/** How long a link works: one hour when people ask themselves, a day when an admin sends it. */
const LIFETIME_MS: Record<PasswordTokenKind, number> = {
  FORGOTTEN: 60 * 60 * 1000,
  ADMIN_RESET: 24 * 60 * 60 * 1000,
  NEW_ACCOUNT: 24 * 60 * 60 * 1000,
};

/** The same answer for an unknown, expired, used or voided link, so none can be told apart. */
const LINK_NOT_VALID = 'This link is no longer valid. Ask for a new one.';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Makes a new link for this person and voids their earlier open links of the same group.
 * A forgot-password link only voids earlier forgot-password links, never one an admin
 * sent, so a stranger who asks with someone's email can't cancel the link they are waiting
 * for (ADR-012). An admin's link voids earlier admin and new-account links.
 * Returns the token (only ever put into the email) and when it expires.
 */
async function createToken(userId: number, kind: PasswordTokenKind, createdById: number | null) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + LIFETIME_MS[kind]);
  const sameGroup: PasswordTokenKind[] =
    kind === 'FORGOTTEN' ? ['FORGOTTEN'] : ['ADMIN_RESET', 'NEW_ACCOUNT'];

  const created = await prisma.$transaction(async (tx) => {
    await tx.passwordToken.updateMany({
      where: { userId, kind: { in: sameGroup }, usedAt: null, voidedAt: null },
      data: { voidedAt: new Date() },
    });
    return tx.passwordToken.create({
      data: { userId, kind, tokenHash: hashToken(token), expiresAt, createdById },
    });
  });
  return { token, expiresAt, id: created.id };
}

/** The link in the email: the app's own address, the token after "#". */
function linkFor(token: string): string {
  return `${config.appOrigin}/set-password#token=${token}`;
}

function emailFor(
  kind: PasswordTokenKind,
  fullName: string,
  link: string,
): { subject: string; text: string } {
  const greeting = `Hello ${fullName},`;
  const footer =
    'The link works once. Your two-factor login (if you use it) stays as it is: after setting the password you log in with your code as usual.';
  if (kind === 'NEW_ACCOUNT') {
    return {
      subject: 'Your Stubbi account: choose your password',
      text: `${greeting}\n\nAn admin created a Stubbi account for you. Choose your password here (the link works for 24 hours):\n\n${link}\n\n${footer}\n`,
    };
  }
  if (kind === 'ADMIN_RESET') {
    return {
      subject: 'Stubbi: choose a new password',
      text: `${greeting}\n\nAn admin reset your Stubbi password, so your old password no longer works. Choose a new one here (the link works for 24 hours):\n\n${link}\n\n${footer}\n`,
    };
  }
  return {
    subject: 'Stubbi: reset your password',
    text: `${greeting}\n\nSomeone (hopefully you) asked to reset your Stubbi password on the login page. Choose a new one here (the link works for 1 hour):\n\n${link}\n\nIf you didn't ask for this, ignore this email: your password stays the same.\n\n${footer}\n`,
  };
}

/**
 * Sends a link to this person. Throws if the email couldn't be sent; the link that was
 * made for it is then voided at once, so no unsent link stays open.
 */
export async function sendPasswordLink(
  user: { id: number; email: string; fullName: string },
  kind: PasswordTokenKind,
  createdById: number | null,
): Promise<void> {
  const { token, id } = await createToken(user.id, kind, createdById);
  const { subject, text } = emailFor(kind, user.fullName, linkFor(token));
  try {
    await sendEmail({ to: user.email, subject, text });
  } catch (err) {
    await prisma.passwordToken.update({ where: { id }, data: { voidedAt: new Date() } });
    throw err;
  }
}

/**
 * "Forgot your password?" (ADR-012). Says nothing about whether the email belongs to an
 * account: the route always answers the same. Only an active account gets an email, and
 * asking changes nothing about the account: the old password, the sessions and two-factor
 * login stay as they are until someone actually sets a new password with the link.
 */
export async function requestForgottenPassword(email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) return;
  try {
    await sendPasswordLink(user, 'FORGOTTEN', null);
  } catch (err) {
    // The person sees the same message either way; the failure is for whoever runs the server.
    logger.error('password link email could not be sent', {
      userId: user.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Sets a new password with a link (ADR-012). The link must be open (not used, not voided,
 * not expired) and the account active. Then, in one transaction: the password is set, the
 * forced password change is cleared, this link is used and every other open link of the
 * person is voided, and any half-finished two-factor login is dropped. Afterwards every
 * session ends. Two-factor login itself is left exactly as it was.
 */
export async function setPasswordWithLink(token: string, newPassword: string): Promise<void> {
  const now = new Date();
  const link = await prisma.passwordToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (
    !link ||
    link.usedAt !== null ||
    link.voidedAt !== null ||
    link.expiresAt <= now ||
    !link.user.isActive
  ) {
    throw new HttpError(400, 'PASSWORD_LINK_INVALID', LINK_NOT_VALID);
  }

  const passwordHash = hashPassword(newPassword);
  // The update only counts if the link is still unused right now, so two requests with the
  // same link at the same moment can't both set a password.
  const claimed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.passwordToken.updateMany({
      where: { id: link.id, usedAt: null, voidedAt: null },
      data: { usedAt: now },
    });
    if (count === 0) return false;
    await tx.passwordToken.updateMany({
      where: { userId: link.userId, id: { not: link.id }, usedAt: null, voidedAt: null },
      data: { voidedAt: now },
    });
    await tx.user.update({
      where: { id: link.userId },
      data: { passwordHash, mustChangePassword: false },
    });
    await tx.loginChallenge.deleteMany({ where: { userId: link.userId } });
    return true;
  });
  if (!claimed) throw new HttpError(400, 'PASSWORD_LINK_INVALID', LINK_NOT_VALID);

  await revokeAllTokensForUser(link.userId);
  await recordAudit({
    actorId: link.userId,
    action: 'PASSWORD_SET_WITH_LINK',
    entityType: 'User',
    entityId: link.userId,
    details: { kind: link.kind },
  });
}
