import { describe, it, expect, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { proxy } from '../../proxy';

describe('Security headers & auth route redirects (D-04, D-17)', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
  });

  it('tightens production CSP in proxy.ts and sets X-Frame-Options: DENY', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const req = new NextRequest('https://ticketsupport-helpdesk.netlify.app/');
    const res = proxy(req);

    expect(res.headers.get('X-Frame-Options')).toBe('DENY');

    const csp = res.headers.get('Content-Security-Policy') || '';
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
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
    expect(directives['script-src']).toContain('https://challenges.cloudflare.com');

    expect(directives['connect-src']).toBeDefined();
    expect(directives['connect-src']).not.toMatch(/\bhttps:\b/);
    expect(directives['connect-src']).not.toMatch(/\bwss:\b/);
    expect(directives['connect-src']).toContain("'self'");
    expect(directives['connect-src']).toContain('https://challenges.cloudflare.com');
    expect(directives['connect-src']).toContain('https://ticketsupport-api.onrender.com');
    expect(directives['connect-src']).toContain('wss://ticketsupport-api.onrender.com');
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

  it('configures Next.js redirects for /login -> / and /register -> /?tab=register and X-Frame-Options header', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const { default: nextConfig } = await import('../../../next.config');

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
  });
});
