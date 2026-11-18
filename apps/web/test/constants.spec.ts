import { describe, it, expect, vi, afterEach } from 'vitest';

describe('Web Mandatory Environment Constants', () => {
  const origApiUrl = process.env.NEXT_PUBLIC_API_URL;
  const origWsUrl = process.env.NEXT_PUBLIC_WS_URL;
  const origAttachmentKey = process.env.NEXT_PUBLIC_ATTACHMENT_KEY;

  afterEach(() => {
    vi.resetModules();
    if (origApiUrl === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = origApiUrl;

    if (origWsUrl === undefined) delete process.env.NEXT_PUBLIC_WS_URL;
    else process.env.NEXT_PUBLIC_WS_URL = origWsUrl;

    if (origAttachmentKey === undefined) delete process.env.NEXT_PUBLIC_ATTACHMENT_KEY;
    else process.env.NEXT_PUBLIC_ATTACHMENT_KEY = origAttachmentKey;
  });

  it('throws and logs an error when NEXT_PUBLIC_API_URL is missing', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.NEXT_PUBLIC_API_URL;
    try {
      await expect(import('../src/lib/constants')).rejects.toThrow(/NEXT_PUBLIC_API_URL/);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('throws and logs an error when NEXT_PUBLIC_ATTACHMENT_KEY is shorter than 32 chars', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.NEXT_PUBLIC_ATTACHMENT_KEY = 'too-short';
    try {
      await expect(import('../src/lib/constants')).rejects.toThrow(/NEXT_PUBLIC_ATTACHMENT_KEY/);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('resolves WS base URL from absolute NEXT_PUBLIC_API_URL or explicit NEXT_PUBLIC_WS_URL', async () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://ticketsupport-api.onrender.com';
    delete process.env.NEXT_PUBLIC_WS_URL;
    vi.resetModules();
    const mod1 = await import('../src/lib/constants');
    expect(mod1.getWsBaseUrl()).toBe('https://ticketsupport-api.onrender.com');

    process.env.NEXT_PUBLIC_API_URL = '/api-proxy';
    process.env.NEXT_PUBLIC_WS_URL = 'https://ws.ticketsupport.onrender.com/';
    vi.resetModules();
    const mod2 = await import('../src/lib/constants');
    expect(mod2.getWsBaseUrl()).toBe('https://ws.ticketsupport.onrender.com');
  });

  it('throws in getWsBaseUrl when API URL is relative and NEXT_PUBLIC_WS_URL is unset', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.NEXT_PUBLIC_API_URL = '/api-proxy';
    delete process.env.NEXT_PUBLIC_WS_URL;
    vi.resetModules();
    try {
      const mod = await import('../src/lib/constants');
      expect(() => mod.getWsBaseUrl()).toThrow(/NEXT_PUBLIC_WS_URL/);
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
