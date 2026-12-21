import { createHmac, timingSafeEqual } from 'crypto';
import { HttpException, HttpStatus } from '@nestjs/common';
import { requireSecret } from '../../common/env';

/**
 * Pickup code: a 4-digit code the buyer tells the shop at the counter, which the seller
 * types in to complete the order — so the buyer never has to tap "Mark as received".
 *
 * Nothing is stored: the code is an HMAC of the order id under the server's secret, so
 * it can't be worked out from the order id (or anything else the browser sees), and it
 * is only ever sent to that order's buyer (GET /orders/mine). The seller never receives
 * it — they can only submit a guess, which is limited below.
 */
export const PICKUP_CODE_LENGTH = 4;

let secret: string | null = null;
function pickupSecret() {
  secret ??= requireSecret('JWT_SECRET', 'dev-secret');
  return secret;
}

/** Orders handed over in person get a code; delivery orders are completed by the delivery partner. */
export function usesPickupCode(order: { channel: string }) {
  return order.channel !== 'DELIVERY';
}

export function pickupCodeFor(orderId: string): string {
  const digest = createHmac('sha256', pickupSecret()).update(`order-pickup-code:v1:${orderId}`).digest();
  return String(digest.readUInt32BE(0) % 10 ** PICKUP_CODE_LENGTH).padStart(PICKUP_CODE_LENGTH, '0');
}

/** Constant-time compare, so response timing gives nothing away. */
export function pickupCodeMatches(orderId: string, code: string): boolean {
  const expected = Buffer.from(pickupCodeFor(orderId));
  const given = Buffer.from(code);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Wrong-guess limits. 4 digits is only 10,000 codes, so a seller can't be allowed to just
// try them all: 5 wrong codes lock that order for 15 minutes, and 20 wrong codes across
// all of a seller's orders lock that seller out of code entry for an hour. Kept in memory
// (no database change); a server restart clears the counts.
const ORDER_MAX_WRONG = 5;
const ORDER_LOCK_MS = 15 * 60_000;
const SELLER_MAX_WRONG = 20;
const SELLER_LOCK_MS = 60 * 60_000;

type Window = { count: number; resetAt: number };
const wrongGuesses = new Map<string, Window>();

function current(key: string, now: number) {
  const w = wrongGuesses.get(key);
  if (w && w.resetAt <= now) {
    wrongGuesses.delete(key);
    return undefined;
  }
  return w;
}

function prune(now: number) {
  if (wrongGuesses.size < 5000) return;
  for (const [key, w] of wrongGuesses) if (w.resetAt <= now) wrongGuesses.delete(key);
}

function tooMany(resetAt: number, now: number): never {
  const minutes = Math.max(1, Math.ceil((resetAt - now) / 60_000));
  throw new HttpException(
    `Too many wrong pickup codes. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

export function assertPickupAttemptAllowed(orderId: string, sellerId: string, now = Date.now()) {
  const seller = current(`seller:${sellerId}`, now);
  if (seller && seller.count >= SELLER_MAX_WRONG) tooMany(seller.resetAt, now);
  const order = current(`order:${orderId}`, now);
  if (order && order.count >= ORDER_MAX_WRONG) tooMany(order.resetAt, now);
}

/** Counts a wrong code; returns how many tries that order has left. */
export function recordWrongPickupCode(orderId: string, sellerId: string, now = Date.now()) {
  prune(now);
  const bump = (key: string, lockMs: number) => {
    const w = current(key, now) ?? { count: 0, resetAt: now + lockMs };
    w.count += 1;
    wrongGuesses.set(key, w);
    return w.count;
  };
  bump(`seller:${sellerId}`, SELLER_LOCK_MS);
  return Math.max(0, ORDER_MAX_WRONG - bump(`order:${orderId}`, ORDER_LOCK_MS));
}

export function clearPickupAttempts(orderId: string) {
  wrongGuesses.delete(`order:${orderId}`);
}
