import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { BlockList, isIP } from 'net';
import { isProduction } from './env';

/**
 * The visitor's real IP address, which every rate limit counts by.
 *
 * Production runs on Render, behind Cloudflare. Neither `req.ip` with `trust proxy 1` nor the
 * left end of X-Forwarded-For works there:
 * - the right end of X-Forwarded-For is one of Render's own proxies, so every visitor showed up
 *   as one of the same few addresses and all of them shared one set of limits;
 * - the left end is whatever the client typed, because Render appends to that header.
 *
 * Cloudflare writes the address that connected to it into CF-Connecting-IP, and refuses a request
 * that sends that header itself, so a client can't fake it. When it is missing, X-Forwarded-For is
 * read from the right, skipping the addresses of Cloudflare and of private networks (Render's
 * internal hops); the first address that belongs to neither is the visitor.
 */

// Cloudflare's published ranges (cloudflare.com/ips-v4 and /ips-v6, December 2026).
const CLOUDFLARE_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];
const CLOUDFLARE_V6 = ['2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32'];
// Loopback, private, link-local and carrier-grade NAT: never a visitor's public address.
const INTERNAL_V4 = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '100.64.0.0/10'];
const INTERNAL_V6 = ['::1/128', 'fc00::/7', 'fe80::/10'];

const proxyHops = new BlockList();
for (const range of [...CLOUDFLARE_V4, ...INTERNAL_V4]) addRange(range, 'ipv4');
for (const range of [...CLOUDFLARE_V6, ...INTERNAL_V6]) addRange(range, 'ipv6');

function addRange(range: string, type: 'ipv4' | 'ipv6') {
  const [network, prefix] = range.split('/');
  proxyHops.addSubnet(network, Number(prefix), type);
}

/** A bare, valid IP ("::ffff:1.2.3.4" becomes "1.2.3.4"), or null. */
function normalize(value: string | undefined | null): string | null {
  if (!value) return null;
  let ip = value.trim();
  if (ip.startsWith('[')) ip = ip.slice(1, ip.indexOf(']')); // "[2001:db8::1]:443"
  if (ip.toLowerCase().startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  return isIP(ip) ? ip : null;
}

const isProxyHop = (ip: string) => proxyHops.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

type RequestLike = {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  ip?: string;
};

function header(req: RequestLike, name: string) {
  const value = req.headers[name];
  return Array.isArray(value) ? value.join(',') : value;
}

/** `behindProxy` is true in production; locally the browser connects straight to the API. */
export function clientIp(req: RequestLike, behindProxy = isProduction()): string {
  const socketIp = normalize(req.socket?.remoteAddress) ?? normalize(req.ip) ?? 'unknown';
  if (!behindProxy) return socketIp;

  const cloudflare = normalize(header(req, 'cf-connecting-ip')?.split(',')[0]);
  if (cloudflare) return cloudflare;

  // Nearest hop first: the socket, then X-Forwarded-For from right to left.
  const forwarded = (header(req, 'x-forwarded-for') ?? '').split(',').filter((part) => part.trim());
  let nearest = socketIp;
  for (const raw of [socketIp, ...forwarded.reverse()]) {
    const hop = normalize(raw);
    if (!hop) break; // junk can only come from the client's own part of the header
    if (!isProxyHop(hop)) return hop;
    nearest = hop;
  }
  return nearest;
}

/** The visitor's IP in a controller, e.g. `login(@ClientIp() ip: string)`. */
export const ClientIp = createParamDecorator((_data: unknown, ctx: ExecutionContext) => clientIp(ctx.switchToHttp().getRequest()));
