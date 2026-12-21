import { createHmac, timingSafeEqual } from 'crypto';

// Minimal Razorpay REST client (https://razorpay.com/docs/api/) — plain fetch, no SDK.
//
// Env (backend .env locally, Render dashboard in production):
//   RAZORPAY_KEY_ID          rzp_test_… / rzp_live_…   (Dashboard → Account & Settings → API Keys)
//   RAZORPAY_KEY_SECRET      the secret shown once with the key id
//   RAZORPAY_WEBHOOK_SECRET  the secret typed in when adding the webhook
//                            (Dashboard → Webhooks → https://<backend>/api/payments/webhook,
//                            events: payment.captured, payment.authorized, payment.failed, order.paid)
// Without the key id + secret, online payment stays off and "Pay Online" behaves as before.

const API = 'https://api.razorpay.com/v1';

export function razorpayEnabled() {
  return Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim());
}

export function razorpayKeyId() {
  return process.env.RAZORPAY_KEY_ID?.trim() ?? '';
}

function keySecret() {
  return process.env.RAZORPAY_KEY_SECRET?.trim() ?? '';
}

export class RazorpayError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const auth = Buffer.from(`${razorpayKeyId()}:${keySecret()}`).toString('base64');
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new RazorpayError(0, `Could not reach Razorpay: ${(err as Error).message}`);
  }
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new RazorpayError(res.status, data?.error?.description || `Razorpay error ${res.status}`);
  return data as T;
}

export type RazorpayOrder = { id: string; amount: number; currency: string; status: string; receipt?: string };

export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  /** created | authorized | captured | refunded | failed */
  status: string;
  method?: string;
  error_description?: string | null;
};

/** Amount in paise. `receipt` is ours (max 40 chars). */
export function createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
  return call<RazorpayOrder>('POST', '/orders', { amount: amountPaise, currency: 'INR', receipt, notes });
}

export function fetchPayment(paymentId: string) {
  return call<RazorpayPayment>('GET', `/payments/${encodeURIComponent(paymentId)}`);
}

export function capturePayment(paymentId: string, amountPaise: number) {
  return call<RazorpayPayment>('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, {
    amount: amountPaise,
    currency: 'INR',
  });
}

function safeEqualHex(expected: string, given: string) {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(given ?? '', 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The checkout callback's signature: HMAC-SHA256(order_id|payment_id, key secret). */
export function checkoutSignatureValid(orderId: string, paymentId: string, signature: string) {
  const expected = createHmac('sha256', keySecret()).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}

/** A webhook's X-Razorpay-Signature: HMAC-SHA256(raw body, webhook secret). */
export function webhookSignatureValid(rawBody: Buffer, signature: string) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}

export function toPaise(rupees: number) {
  return Math.round(rupees * 100);
}
