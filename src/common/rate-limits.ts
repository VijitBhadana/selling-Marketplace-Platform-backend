import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import { clientIp } from './client-ip';

// Per visitor IP (see common/client-ip.ts — the real visitor behind Render and Cloudflare).
// Generous on purpose: a whole office / college Wi-Fi can share one IP, a signed-in tab
// polls chats and notifications every few seconds, and the website's server-side renders
// reach the API from Vercel's shared IPs. It stops floods and scripted scraping of the
// heavy public endpoints, not normal browsing. Each route is counted on its own.
export const GLOBAL_RATE_LIMIT: ThrottlerModuleOptions = {
  throttlers: [{ name: 'default', ttl: 60_000, limit: 600 }],
  getTracker: (req) => clientIp(req as Parameters<typeof clientIp>[0]),
};

// Sign-up, login, OTP and password-reset routes: on top of the per-email limits in
// AuthService, one IP gets at most 20 tries a minute across all emails.
export const AUTH_RATE_LIMIT = { default: { limit: 20, ttl: 60_000 } };
