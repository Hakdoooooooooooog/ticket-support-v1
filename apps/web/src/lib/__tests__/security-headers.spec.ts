import { describe, it, expect, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { proxy } from '../../proxy';

describe('Security headers & auth route redirects (D-04, D-17)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.resetModules();
  });

  it('tightens production CSP in proxy.ts with per-request nonce and sets X-Frame-Options: DENY', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const req1 = new NextRequest('https://ticketsupport-helpdesk.netlify.app/');
    const req2 = new NextRequest('https://ticketsupport-helpdesk.netlify.app/');
    const res = proxy(req1);
    const res2 = proxy(req2);

    expect(res.headers.get('X-Frame-Options')).toBe('DENY');

    const csp = res.headers.get('Content-Security-Policy') || '';
    const csp2 = res2.headers.get('Content-Security-Policy') || '';
    expect(csp).not.toBe(csp2);

    const directives = Object.fromEntries(
      csp.split(';').map((part) => {
        const trimmed = part.trim();
        const spaceIdx = trimmed.indexOf(' ');
        return spaceIdx === -1
          ? [trimmed, '']
          : [trimmed.slice(0, spaceIdx), trimmed.slice(spaceIdx + 1)];
      }),
    );

    expect(directives['script-src']).toBeDefined();
    expect(directives['script-src']).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(directives['script-src']).toContain("'strict-dynamic'");
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
    expect(directives['script-src']).toContain('https://challenges.cloudflare.com');
    expect(directives['script-src']).toContain('https://va.vercel-scripts.com');

    expect(directives['img-src']).toBeDefined();
    expect(directives['img-src']).not.toMatch(/(?:^|\s)https:(?:\s|$)/);
    expect(directives['img-src']).toContain("'self'");
    expect(directives['img-src']).toContain('https://ticketsupport-api.onrender.com');

    expect(directives['connect-src']).toBeDefined();
    expect(directives['connect-src']).not.toMatch(/\bhttps:\b/);
    expect(directives['connect-src']).not.toMatch(/\bwss:\b/);
    expect(directives['connect-src']).toContain("'self'");
    expect(directives['connect-src']).toContain('https://challenges.cloudflare.com');
    expect(directives['connect-src']).toContain('https://ticketsupport-api.onrender.com');
    expect(directives['connect-src']).toContain('wss://ticketsupport-api.onrender.com');
    expect(directives['connect-src']).toContain('https://va.vercel-scripts.com');
    expect(directives['connect-src']).toContain('https://vitals.vercel-insights.com');
  });

  it('excludes /_vercel observability and /monitoring Sentry tunnel routes from proxy.ts matcher', async () => {
    const { config } = await import('../../proxy');
    expect(config.matcher[0]).toContain('_vercel');
    expect(config.matcher[0]).toContain('monitoring');
  });

  it('allows configured NEXT_PUBLIC_SENTRY_DSN origin in connect-src without wildcarding', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://public123@o456.ingest.us.sentry.io/789';
    const req = new NextRequest('https://ticketsupport.vercel.app/');
    const res = proxy(req);
    const csp = res.headers.get('Content-Security-Policy') || '';

    expect(csp).toContain('https://o456.ingest.us.sentry.io');
    expect(csp).not.toContain('*.sentry.io');
  });

  it('tightens netlify.toml CSP and preserves X-Frame-Options: DENY', () => {
    const netlifyToml = fs.readFileSync(
      path.resolve(process.cwd(), '../../netlify.toml'),
      'utf8',
    );
    expect(netlifyToml).toContain('X-Frame-Options = "DENY"');
    expect(netlifyToml).not.toContain("'unsafe-eval'");
    expect(netlifyToml).not.toContain("connect-src 'self' https: wss:");
    expect(netlifyToml).toContain(
      "connect-src 'self' https://challenges.cloudflare.com https://ticketsupport-api.onrender.com wss://ticketsupport-api.onrender.com",
    );
  });

  it(
    'configures Next.js redirects for /login -> / and /register -> /?tab=register and X-Frame-Options header',
    async () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      const { default: nextConfig } = await import('../../../next.config');

      expect(nextConfig.poweredByHeader).toBe(false);

      const redirects = await nextConfig.redirects?.();
      expect(redirects).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            source: '/login',
            destination: '/',
          }),
          expect.objectContaining({
            source: '/register',
            destination: '/?tab=register',
          }),
        ]),
      );

      const headers = await nextConfig.headers?.();
      expect(headers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            source: '/:path*',
            headers: expect.arrayContaining([
              { key: 'X-Frame-Options', value: 'DENY' },
            ]),
          }),
        ]),
      );
    },
    15_000,
  );

  it('configures apps/web/vercel.json with monorepo install/build commands, gated main deploys, and Edge security headers', () => {
    const vercelJsonPath = path.resolve(process.cwd(), 'vercel.json');
    const vercelConfig = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8')) as {
      framework?: string;
      git?: { deploymentEnabled?: Record<string, boolean> | boolean };
      installCommand?: string;
      buildCommand?: string;
      headers?: Array<{
        source: string;
        headers: Array<{ key: string; value: string }>;
      }>;
    };

    expect(vercelConfig.framework).toBe('nextjs');
    expect(vercelConfig.git).toEqual({ deploymentEnabled: { main: false } });
    expect(vercelConfig.installCommand).toBe('cd ../.. && npm ci');
    expect(vercelConfig.buildCommand).toBe('npm run build');

    const rootHeaders = vercelConfig.headers?.find((entry) => entry.source === '/(.*)')?.headers;
    expect(rootHeaders).toEqual(
      expect.arrayContaining([
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      ]),
    );
  });

  it(
    'omits standalone output on Vercel and compiles /api-proxy rewrite from NEXT_PUBLIC_WS_URL',
    async () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      process.env.VERCEL = '1';
      delete process.env.NETLIFY;
      delete process.env.API_PROXY_TARGET;
      process.env.NEXT_PUBLIC_API_URL = '/api-proxy';
      process.env.NEXT_PUBLIC_WS_URL = 'https://ticketsupport-api.onrender.com/';

      vi.resetModules();
      const { default: vercelNextConfig } = await import('../../../next.config');

      expect(vercelNextConfig.output).toBeUndefined();
      const rewrites = await vercelNextConfig.rewrites?.();
      expect(rewrites).toEqual([
        {
          source: '/api-proxy/:path*',
          destination: 'https://ticketsupport-api.onrender.com/:path*',
        },
      ]);
    },
    15_000,
  );

  it(
    'skips Next.js /api-proxy rewrite when NETLIFY=true so netlify.toml stays authoritative',
    async () => {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      delete process.env.VERCEL;
      process.env.NETLIFY = 'true';
      process.env.NEXT_PUBLIC_API_URL = '/api-proxy';
      process.env.NEXT_PUBLIC_WS_URL = 'https://ticketsupport-api.onrender.com';

      vi.resetModules();
      const { default: netlifyNextConfig } = await import('../../../next.config');

      expect(netlifyNextConfig.output).toBeUndefined();
      const rewrites = await netlifyNextConfig.rewrites?.();
      expect(rewrites).toEqual([]);
    },
    15_000,
  );
});
