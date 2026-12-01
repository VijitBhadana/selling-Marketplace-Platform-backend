// Push notifications to the mobile app through Firebase Cloud Messaging (HTTP v1 API).
//
// Turned on by the FIREBASE_SERVICE_ACCOUNT env var — the Firebase service-account key JSON
// (as-is, or base64-encoded). Without it every call is a quiet no-op, so the website and the
// in-app notification list work exactly the same either way. No firebase-admin dependency:
// the key signs a short JWT that Google trades for an access token.

import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { PrismaClient } from '@prisma/client';

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

export type PushMessage = {
  title: string;
  body: string;
  /** Where a tap takes the app: type, orderId, jobId, listingId, conversationId... */
  data?: Record<string, string | null | undefined>;
};

const logger = new Logger('Push');
const signer = new JwtService({});
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

let account: ServiceAccount | null | undefined;
let accessToken: { value: string; expiresAt: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  account = null;
  if (!raw) return account;
  try {
    const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(json);
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      account = { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key };
    } else {
      logger.warn('FIREBASE_SERVICE_ACCOUNT is missing project_id / client_email / private_key — push is off.');
    }
  } catch {
    logger.warn('FIREBASE_SERVICE_ACCOUNT is not valid JSON — push is off.');
  }
  return account;
}

export function pushEnabled() {
  return serviceAccount() !== null;
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  if (accessToken && accessToken.expiresAt > Date.now() + 60_000) return accessToken.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signer.sign(
    { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: TOKEN_URL, iat: now, exp: now + 3600 },
    { privateKey: sa.private_key, algorithm: 'RS256' },
  );
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  });
  if (!res.ok) throw new Error(`Google token request failed (${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  accessToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return accessToken.value;
}

/**
 * Sends one notification to every phone the users are signed in on. Never throws — a failed
 * push must not break the order / application / chat that triggered it. Tokens Google says
 * are gone (app uninstalled, signed out) are removed.
 */
export async function sendPush(prisma: PrismaClient, userIds: string[], msg: PushMessage): Promise<number> {
  const sa = serviceAccount();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!sa || ids.length === 0) return 0;
  try {
    const devices = await prisma.deviceToken.findMany({ where: { userId: { in: ids } }, select: { token: true } });
    if (devices.length === 0) return 0;
    const bearer = await getAccessToken(sa);
    const data = Object.fromEntries(Object.entries(msg.data ?? {}).filter(([, v]) => v != null && v !== '')) as Record<string, string>;
    let sent = 0;
    await Promise.all(
      devices.map(async ({ token }) => {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: msg.title, body: msg.body.slice(0, 240) },
              data,
              android: { priority: 'high', notification: { channel_id: 'default', color: '#007AFF' } },
            },
          }),
        }).catch(() => null);
        if (res?.ok) {
          sent++;
          return;
        }
        if (res && (res.status === 404 || res.status === 400)) {
          const text = await res.text().catch(() => '');
          if (res.status === 404 || text.includes('UNREGISTERED') || text.includes('registration token')) {
            await prisma.deviceToken.deleteMany({ where: { token } }).catch(() => {});
          }
        }
      }),
    );
    return sent;
  } catch (err) {
    logger.warn(`Push failed: ${err instanceof Error ? err.message : err}`);
    return 0;
  }
}

/** Test hook: forget the cached key and token (the env var is read once). */
export function resetPushForTests() {
  account = undefined;
  accessToken = null;
}
