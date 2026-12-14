import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'crypto';

// Delivery partners' Aadhaar and driving-licence photos are identity documents. They are
// kept in Supabase Storage's PRIVATE "kyc-docs" bucket — not in the database, and never
// in the public "media" bucket. The database stores only a reference ("storage://kyc-docs/
// <path>"), and the admin sees each photo through a signed link that expires in minutes.
//
// Rows saved before this change still hold the base64 data URL itself; those keep working
// (kycImageUrl returns them as they are) until prisma/migrate-kyc-docs.ts moves them.

export const KYC_BUCKET = 'kyc-docs';
const REF_PREFIX = `storage://${KYC_BUCKET}/`;
const DATA_URL = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/;
const MAX_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 10 * 60;
const TIMEOUT_MS = 20_000;

const logger = new Logger('KycStorage');

function storageConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}

export const kycStorageConfigured = () => storageConfig() !== null;
export const isKycStorageRef = (value: string | null | undefined): value is string => !!value?.startsWith(REF_PREFIX);

function headers(key: string, extra: Record<string, string> = {}) {
  return { apikey: key, Authorization: `Bearer ${key}`, ...extra };
}

/** Creates the private bucket the first time it is needed (idempotent). */
async function ensureBucket(url: string, key: string) {
  const res = await fetch(`${url}/storage/v1/bucket`, {
    method: 'POST',
    headers: headers(key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      id: KYC_BUCKET,
      name: KYC_BUCKET,
      public: false,
      file_size_limit: MAX_BYTES,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // 409 / "already exists" means another request created it first — fine.
  if (!res.ok && res.status !== 409 && !/already exists/i.test(await res.text().catch(() => ''))) {
    throw new Error(`Could not create the ${KYC_BUCKET} bucket (${res.status})`);
  }
}

/**
 * Uploads one KYC photo (a base64 image data URL) to the private bucket and returns the
 * reference to store. Without Supabase Storage configured (local dev), the data URL itself
 * is returned so sign-up still works — production must set SUPABASE_URL and
 * SUPABASE_SERVICE_ROLE_KEY.
 */
export async function storeKycImage(dataUrl: string, folder: string): Promise<string> {
  const config = storageConfig();
  if (!config) {
    logger.warn('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — KYC photo kept in the database.');
    return dataUrl;
  }
  const match = DATA_URL.exec(dataUrl);
  if (!match) throw new BadRequestException('Please upload a JPG, PNG or WebP photo.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length === 0 || bytes.length > MAX_BYTES) throw new BadRequestException('This photo is empty or larger than 5 MB.');

  const ext = match[1] === 'jpeg' || match[1] === 'jpg' ? 'jpg' : match[1];
  const contentType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  const path = `${folder}/${randomUUID()}.${ext}`;
  const upload = () =>
    fetch(`${config.url}/storage/v1/object/${KYC_BUCKET}/${path}`, {
      method: 'POST',
      headers: headers(config.key, { 'Content-Type': contentType, 'x-upsert': 'false' }),
      body: bytes,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  try {
    let res = await upload();
    if (!res.ok && /bucket not found/i.test(await res.clone().text().catch(() => ''))) {
      await ensureBucket(config.url, config.key);
      res = await upload();
    }
    if (!res.ok) throw new Error(`upload failed (${res.status})`);
  } catch (err) {
    logger.error(`Could not store a KYC photo: ${(err as Error).message}`);
    throw new ServiceUnavailableException('Could not upload your documents. Please try again.');
  }
  return `${REF_PREFIX}${path}`;
}

/** What the admin's browser can open: a short-lived signed link (or a legacy data URL). */
export async function kycImageUrl(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  if (!isKycStorageRef(value)) return value;
  const config = storageConfig();
  if (!config) return null;
  const path = value.slice(REF_PREFIX.length);
  try {
    const res = await fetch(`${config.url}/storage/v1/object/sign/${KYC_BUCKET}/${path}`, {
      method: 'POST',
      headers: headers(config.key, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: SIGNED_URL_TTL_SECONDS }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`sign failed (${res.status})`);
    const { signedURL } = (await res.json()) as { signedURL?: string };
    return signedURL ? `${config.url}/storage/v1${signedURL}` : null;
  } catch (err) {
    logger.error(`Could not sign a KYC photo link: ${(err as Error).message}`);
    return null;
  }
}

/** Deletes stored KYC photos (best effort — a leftover file is private and harmless). */
export async function removeKycImages(values: (string | null | undefined)[]) {
  const config = storageConfig();
  const paths = values.filter(isKycStorageRef).map((v) => v.slice(REF_PREFIX.length));
  if (!config || paths.length === 0) return;
  try {
    await fetch(`${config.url}/storage/v1/object/${KYC_BUCKET}`, {
      method: 'DELETE',
      headers: headers(config.key, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: paths }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    logger.warn(`Could not delete old KYC photos: ${(err as Error).message}`);
  }
}
