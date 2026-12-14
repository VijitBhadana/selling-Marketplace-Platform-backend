import type { ThrottlerModuleOptions } from '@nestjs/throttler';

// Per client IP (req.ip — the real visitor behind Render's proxy; see `trust proxy` in
// main.ts). Generous on purpose: a whole office / college Wi-Fi can share one IP, a
// signed-in tab polls chats and notifications every few seconds, and the website's
// server-side renders reach the API from Vercel's shared IPs. It stops floods and
// scripted scraping of the heavy public endpoints, not normal browsing.
export const GLOBAL_RATE_LIMIT: ThrottlerModuleOptions = [{ name: 'default', ttl: 60_000, limit: 600 }];

// Sign-up, login, OTP and password-reset routes: on top of the per-email limits in
// AuthService, one IP gets at most 20 tries a minute across all emails.
export const AUTH_RATE_LIMIT = { default: { limit: 20, ttl: 60_000 } };
