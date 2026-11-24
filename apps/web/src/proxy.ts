import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Next.js Edge Middleware
 * 1. Protects private application routes (/admin, /portal) on the server/edge level.
 * 2. Injects enterprise-grade security headers across all matched routes.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

  // Only enforce edge-level cookie gating when the API shares the site host/origin;
  // cross-origin API deployments store the httpOnly refresh cookie on the API domain.
  const canReadRefreshCookieAtEdge = (() => {
    if (!apiUrl || apiUrl.startsWith('/')) return true;
    try {
      const parsedApi = new URL(apiUrl);
      return (
        parsedApi.origin === request.nextUrl.origin ||
        parsedApi.hostname === request.nextUrl.hostname
      );
    } catch {
      return false;
    }
  })();

  // 1. Edge-Level Route Guarding
  const isProtectedPath =
    pathname.startsWith('/admin') ||
    pathname.startsWith('/portal') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/notifications');

  if (isProtectedPath && canReadRefreshCookieAtEdge) {
    const hasRefreshToken = request.cookies.has('rt');
    if (!hasRefreshToken) {
      const isPrefetch =
        request.headers.get('next-router-prefetch') === '1' ||
        Boolean(request.headers.get('next-router-segment-prefetch')) ||
        request.headers.get('purpose') === 'prefetch' ||
        Boolean(request.headers.get('sec-purpose')?.includes('prefetch'));

      if (isPrefetch) {
        return new NextResponse(null, {
          status: 401,
          headers: { 'Cache-Control': 'no-store' },
        });
      }

      const loginUrl = new URL('/', request.url);
      loginUrl.searchParams.set('redirect', `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // 2. Attach Edge Security Headers with per-request cryptographic nonce CSP
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = btoa(String.fromCharCode(...nonceBytes));

  // Resolve S3 / MinIO, CDN, WebSocket, and API origins for CSP directives
  const isProduction = process.env.NODE_ENV === 'production';
  const s3Endpoint = process.env.S3_ENDPOINT?.trim();
  const cdnUrl = process.env.NEXT_PUBLIC_CDN_URL?.trim();
  const wsUrl = process.env.NEXT_PUBLIC_WS_URL?.trim();
  const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

  const connectSources = new Set<string>([
    "'self'",
    'https://challenges.cloudflare.com',
    'https://ticketsupport-api.onrender.com',
    'wss://ticketsupport-api.onrender.com',
    'https://va.vercel-scripts.com',
    'https://vitals.vercel-insights.com',
    ...(isProduction
      ? []
      : [
          'http://localhost:3001',
          'http://127.0.0.1:3001',
          'ws://localhost:3001',
          'ws://127.0.0.1:3001',
          'http://localhost:9000',
          'http://127.0.0.1:9000',
        ]),
  ]);

  if (s3Endpoint) {
    try {
      const s3Url = new URL(s3Endpoint);
      connectSources.add(s3Url.origin);
    } catch {}
  }

  for (const candidate of [apiUrl, wsUrl]) {
    if (candidate) {
      try {
        const parsed = new URL(candidate);
        connectSources.add(parsed.origin);
        connectSources.add(parsed.origin.replace(/^http/, 'ws'));
      } catch {}
    }
  }

  if (sentryDsn) {
    try {
      const parsedSentry = new URL(sentryDsn);
      connectSources.add(parsedSentry.origin);
    } catch {}
  }

  const imgSources = new Set<string>([
    "'self'",
    'data:',
    'blob:',
    'https://ticketsupport-api.onrender.com',
    ...(isProduction
      ? []
      : [
          'http://localhost:9000',
          'http://127.0.0.1:9000',
          'http://localhost:3001',
          'http://127.0.0.1:3001',
        ]),
  ]);

  for (const candidate of [s3Endpoint, apiUrl, cdnUrl]) {
    if (candidate) {
      try {
        const parsed = new URL(candidate);
        imgSources.add(parsed.origin);
      } catch {}
    }
  }

  const scriptSrc = isProduction
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://challenges.cloudflare.com https://va.vercel-scripts.com`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' https://challenges.cloudflare.com https://va.vercel-scripts.com`;

  const cspHeader = [
    "default-src 'self'",
    scriptSrc,
    "frame-src 'self' https://challenges.cloudflare.com",
    `connect-src ${Array.from(connectSources).join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${Array.from(imgSources).join(' ')}`,
    `media-src ${Array.from(imgSources).join(' ')}`,
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', cspHeader);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set('Content-Security-Policy', cspHeader);
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=()',
  );

  return response;
}

export const middleware = proxy;
export default proxy;

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * 1. /api and /monitoring routes (API & Sentry tunnel)
     * 2. /_next/static (static build artifacts)
     * 3. /_next/image (image optimization cache)
     * 4. /_vercel (Vercel Web Analytics & Speed Insights endpoints)
     * 5. Static public & metadata assets (favicon, icon, manifest, robots, sitemap, social thumbnails)
     */
    '/((?!api|monitoring|_next/static|_next/image|_vercel|favicon\\.ico|icon\\.svg|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|og-thumbnail\\.png|og-thumbnail\\.jpg|og-light\\.jpg|og-dark\\.jpg).*)',
  ],
};
