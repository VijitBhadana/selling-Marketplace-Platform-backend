// JSON body size limits. Only the routes that carry photos or scanned papers as base64
// data URLs may send a large body; everything else is capped small, so nobody can push
// megabytes of junk through a login, chat message or search.

export const LARGE_BODY_LIMIT = '15mb';
export const SMALL_BODY_LIMIT = '1mb';

const ID = '[^/?#]+';

// [method, path] — paths are matched without the query string.
const LARGE_BODY_ROUTES: [string, RegExp][] = [
  ['POST', /^\/api\/auth\/register$/], // delivery partners' Aadhaar + licence photos
  ['POST', /^\/api\/uploads\/image$/], // profile photos (mobile app)
  ['PATCH', /^\/api\/users\/me$/], // avatarUrl
  ['POST', /^\/api\/listings$/], // shop photos + licence / certificate
  ['PATCH', new RegExp(`^/api/listings/${ID}$`)],
  ['POST', new RegExp(`^/api/listings/${ID}/products$`)], // product photo, doctor's certificate
  ['PATCH', new RegExp(`^/api/products/${ID}$`)],
  ['POST', new RegExp(`^/api/jobs/${ID}/apply$`)], // resume
  ['POST', new RegExp(`^/api/finance/products/${ID}/apply$`)], // scanned documents
  ['POST', new RegExp(`^/api/cart/${ID}$`)], // rent documents in booking details
  ['POST', /^\/api\/admin\/advertisements$/], // advertisement image
];

export function acceptsLargeBody(method: string, url: string) {
  const path = url.split('?')[0].replace(/\/+$/, '');
  return LARGE_BODY_ROUTES.some(([m, pattern]) => m === method.toUpperCase() && pattern.test(path));
}
