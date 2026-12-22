import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createHash } from 'crypto';

/**
 * Signed-out tokens. A JWT carries no server state, so logging out records the token's
 * fingerprint (a SHA-256, never the token itself) until the moment it would have expired
 * anyway; JwtStrategy and /auth/refresh refuse a fingerprint found here.
 */

const logger = new Logger('TokenRevocation');
let warnedMissingTable = false;

export const tokenFingerprint = (token: string) => createHash('sha256').update(token).digest('base64url');

/**
 * The revoked_tokens table not existing yet (code deployed before its migration ran) must
 * not lock every signed-in user out: say so in the log and carry on as before this feature.
 */
function missingTable(err: unknown) {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2021') return false;
  if (!warnedMissingTable) {
    warnedMissingTable = true;
    logger.error('Table revoked_tokens is missing — apply migration 20261222120000_revoked_tokens. Logout cannot end sessions until then.');
  }
  return true;
}

type Db = Pick<PrismaClient, 'revokedToken'>;

export async function isTokenRevoked(prisma: Db, token: string): Promise<boolean> {
  try {
    return (await prisma.revokedToken.findUnique({ where: { tokenHash: tokenFingerprint(token) }, select: { tokenHash: true } })) !== null;
  } catch (err) {
    if (missingTable(err)) return false;
    throw err;
  }
}

/** Revokes until `expiresAt`. Returns false when the table isn't there yet. */
export async function revokeToken(prisma: Db, token: string, expiresAt: Date): Promise<boolean> {
  const tokenHash = tokenFingerprint(token);
  try {
    await prisma.revokedToken.upsert({ where: { tokenHash }, create: { tokenHash, expiresAt }, update: {} });
    // Rows past their token's expiry protect nothing; dropping them keeps the table small.
    await prisma.revokedToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    return true;
  } catch (err) {
    if (missingTable(err)) return false;
    throw err;
  }
}
