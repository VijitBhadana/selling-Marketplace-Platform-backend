import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createPublicKey, type JsonWebKey } from 'crypto';

// Its own verifier: the app-wide JwtService carries JWT_SECRET, which @nestjs/jwt would use
// in place of Google's public key.
const googleJwt = new JwtService({});

// Verifies the Google ID token the mobile app gets from "Continue with Google", using
// Google's published signing keys — no extra dependency, the JWT library is already here.

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS: [string, ...string[]] = ['accounts.google.com', 'https://accounts.google.com'];
// The Web OAuth client of the DukanCloude Firebase project. Not a secret: it ships inside the
// app as well. GOOGLE_CLIENT_IDS (comma-separated) overrides it if the project ever changes.
const DEFAULT_CLIENT_IDS = '614538604831-blonegt47m2771ppmlp09plsfk5sf0vu.apps.googleusercontent.com';
const FALLBACK_CACHE_MS = 60 * 60 * 1000;

let cache: { keys: Map<string, string>; expiresAt: number } | null = null;

async function googleKeys(force = false): Promise<Map<string, string>> {
  if (!force && cache && cache.expiresAt > Date.now()) return cache.keys;
  let res: Response;
  try {
    res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ServiceUnavailableException('Could not reach Google to check the sign-in. Please try again.');
  }
  if (!res.ok) throw new ServiceUnavailableException('Could not reach Google to check the sign-in. Please try again.');
  const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  const keys = new Map<string, string>();
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid) continue;
    keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }).export({ type: 'spki', format: 'pem' }).toString());
  }
  // Google rotates these keys and says how long to cache them.
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1]);
  cache = { keys, expiresAt: Date.now() + (maxAge > 0 ? maxAge * 1000 : FALLBACK_CACHE_MS) };
  return keys;
}

export type GoogleProfile = { email: string; emailVerified: boolean; name: string; picture: string | null };

export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile> {
  const failed = () => new UnauthorizedException('Google sign-in failed. Please try again.');
  const decoded = googleJwt.decode(idToken, { complete: true }) as { header?: { kid?: string } } | null;
  const kid = decoded?.header?.kid;
  if (!kid) throw failed();

  let keys = await googleKeys();
  if (!keys.has(kid)) keys = await googleKeys(true); // a freshly rotated key
  const publicKey = keys.get(kid);
  if (!publicKey) throw failed();

  const audience = (process.env.GOOGLE_CLIENT_IDS || DEFAULT_CLIENT_IDS)
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean) as [string, ...string[]];
  let payload: { email?: string; email_verified?: boolean | string; name?: string; picture?: string };
  try {
    payload = googleJwt.verify(idToken, { publicKey, algorithms: ['RS256'], audience, issuer: ISSUERS });
  } catch {
    throw failed();
  }
  if (!payload.email) throw failed();
  return {
    email: payload.email,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    name: (payload.name ?? '').trim(),
    picture: payload.picture ?? null,
  };
}
