import { type NextRequest, NextResponse } from 'next/server';

/**
 * Per-request Content Security Policy. Scripts run only with this request's
 * nonce ('strict-dynamic' lets those scripts load the app's own chunks), so an
 * injected <script> or inline handler is refused. Next.js reads the nonce from
 * the request's CSP header and stamps it on its own scripts during rendering.
 *
 * Styles keep 'unsafe-inline': React `style` attributes (meme previews, crests,
 * progress bars) can't carry a nonce, and style injection is far lower risk.
 */
/**
 * Where the browser loads stored media from when it isn't this site and isn't
 * HTTPS — e.g. the local S3 emulator in Docker (http://localhost:9010). Only a
 * plain http(s) origin is accepted, so the setting can't add other directives.
 */
function mediaOrigin(): string {
  const raw = process.env.MEDIA_PUBLIC_ORIGIN?.trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? ` ${url.origin}` : '';
  } catch {
    return '';
  }
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === 'development';
  const media = mediaOrigin();
  const https = request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  const csp = [
    "default-src 'self'",
    // Dev needs eval for React's error overlay and fast refresh; production never does.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    // Media may come from S3/R2 presigned URLs (and, locally, an http storage emulator).
    `img-src 'self' data: blob: https:${media}`,
    `media-src 'self' blob: https:${media}`,
    "font-src 'self'",
    "connect-src 'self'",
    // 'strict-dynamic' makes browsers ignore 'self' for scripts, so allow our own service worker explicitly.
    "worker-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.chapa.co https://checkout.stripe.com",
    // Only over HTTPS: on http://localhost it would rewrite every asset to https.
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: the API, static assets and fonts don't render HTML.
      source: '/((?!api|_next/static|_next/image|fonts|icon.svg|icon-192.png|icon-512.png|manifest.webmanifest|sw.js|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
