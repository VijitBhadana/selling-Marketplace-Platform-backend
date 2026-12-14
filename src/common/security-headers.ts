import type { NextFunction, Request, Response } from 'express';

// Browser hardening headers for every API response (what helmet would set, without the
// dependency). The API only ever answers JSON, so its CSP allows nothing at all — except
// the Swagger UI page (dev / ENABLE_SWAGGER only), which needs its own scripts and styles.
const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (!(req.originalUrl ?? req.url).startsWith('/api/docs')) {
    res.setHeader('Content-Security-Policy', API_CSP);
  }
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}
