import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from '../../../src/mail/mail.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';

describe('MailService (SendGrid Web API v3, Dynamic Templates & Standard SMTP)', () => {
  let service: MailService;
  let prisma: {
    systemSettings: {
      findUnique: ReturnType<typeof vi.fn>;
    };
  };
  let configService: {
    get: ReturnType<typeof vi.fn>;
  };
  const originalFetch = global.fetch;

  beforeEach(() => {
    prisma = {
      systemSettings: {
        findUnique: vi.fn(),
      },
    };
    configService = {
      get: vi.fn().mockReturnValue(undefined),
    };
    service = new MailService(
      prisma as unknown as PrismaService,
      configService as unknown as ConfigService,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends SendGrid v3 Dynamic Template payload when emailProvider is sendgrid and templateId is configured', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      emailProvider: 'sendgrid',
      sendgridApiKey: 'SG.test_api_key_12345',
      smtpFrom: 'TicketSupport <verified@company.com>',
      sendgridVerifyTemplateId: 'd-1234567890abcdef1234567890abcdef',
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      headers: new Map([['x-message-id', 'sg-msg-001']]),
      text: vi.fn().mockResolvedValue(''),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await service.sendVerificationCodeEmail(
      'customer@company.com',
      'Alex Rivera',
      '482910',
    );

    expect(result.delivered).toBe(true);
    expect(result.transport).toBe('sendgrid-api');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, reqInit] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.sendgrid.com/v3/mail/send');
    expect(reqInit.method).toBe('POST');
    expect(reqInit.headers['Authorization']).toBe('Bearer SG.test_api_key_12345');

    const body = JSON.parse(reqInit.body);
    expect(body.from).toEqual({
      email: 'verified@company.com',
      name: 'TicketSupport',
    });
    expect(body.template_id).toBe('d-1234567890abcdef1234567890abcdef');
    expect(body.personalizations[0].to).toEqual([{ email: 'customer@company.com' }]);
    expect(body.personalizations[0].dynamic_template_data).toMatchObject({
      fullName: 'Alex Rivera',
      code: '482910',
      expiresInMinutes: 15,
      appName: 'TicketSupport',
    });
  });

  it('falls back to built-in HTML via SendGrid v3 API when emailProvider is sendgrid but templateId is blank', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      emailProvider: 'sendgrid',
      sendgridApiKey: 'SG.test_api_key_12345',
      smtpFrom: 'verified@company.com',
      sendgridVerifyTemplateId: null,
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 202,
      headers: new Map([['x-message-id', 'sg-msg-002']]),
      text: vi.fn().mockResolvedValue(''),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await service.sendVerificationCodeEmail(
      'customer@company.com',
      'Alex Rivera',
      '998877',
    );

    expect(result.delivered).toBe(true);
    expect(result.transport).toBe('sendgrid-api');

    const [, reqInit] = fetchMock.mock.calls[0];
    const body = JSON.parse(reqInit.body);
    expect(body.template_id).toBeUndefined();
    expect(body.subject).toContain('998877');
    expect(body.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'text/plain' }),
        expect.objectContaining({ type: 'text/html' }),
      ]),
    );
  });

  it('surfaces explicit SendGrid error message on sendTestEmail instead of silent console fallback', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      emailProvider: 'sendgrid',
      sendgridApiKey: 'SG.invalid_key',
      smtpFrom: 'TicketSupport <unverified@company.com>',
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: vi.fn().mockResolvedValue({
        errors: [
          {
            message: 'The from address does not match a verified Sender Identity.',
            field: 'from',
          },
        ],
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      service.sendTestEmail('admin@company.com', 'admin@company.com'),
    ).rejects.toThrow(/The from address does not match a verified Sender Identity/i);
  });

  it('rejects SendGrid dispatch if Sender Address (From) does not contain a valid email', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      emailProvider: 'sendgrid',
      sendgridApiKey: 'SG.valid_key',
      smtpFrom: 'TicketSupport', // Missing <email@domain.com>
    });

    await expect(
      service.sendTestEmail('admin@company.com', 'admin@company.com'),
    ).rejects.toThrow(BadRequestException);
  });

  it('skips network dispatch and uses console fallback when smtpEnabled is false', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      smtpEnabled: false,
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'test@example.com',
      smtpPass: 'secret',
      smtpFrom: 'support@example.com',
    });

    const result = await service.sendVerificationCodeEmail(
      'customer@company.com',
      'Jordan Lee',
      '998877',
    );
    expect(result.delivered).toBe(true);
    expect(result.transport).toBe('console-fallback');
  });

  it('rejects admin test email with BadRequestException when smtpEnabled is false', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      smtpEnabled: false,
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'test@example.com',
      smtpPass: 'secret',
      smtpFrom: 'support@example.com',
    });

    await expect(
      service.sendTestEmail('admin@company.com', 'admin@company.com'),
    ).rejects.toThrow(/Outbound email delivery is currently disabled/i);
  });

  it('includes RFC automated email headers and strips raw attachments > 5MB', async () => {
    prisma.systemSettings.findUnique.mockResolvedValue({
      id: 'singleton',
      emailProvider: 'sendgrid',
      sendgridApiKey: 'SG.valid_key',
      smtpFrom: 'TicketSupport <no-reply@company.com>',
      smtpEnabled: true,
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'sg-msg-123' },
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await service.sendMail({
      to: 'customer@company.com',
      subject: 'Ticket Update',
      text: 'Your ticket was updated.',
      html: '<p>Your ticket was updated.</p>',
      headers: {
        'In-Reply-To': '<init@ticketsupport>',
        References: '<init@ticketsupport>',
      },
      attachments: [
        {
          filename: 'huge-dump.zip',
          size: 6 * 1024 * 1024,
          downloadUrl: 'https://portal.company.com/tickets/123',
        },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, reqInit] = fetchMock.mock.calls[0];
    const body = JSON.parse(reqInit.body as string);
    expect(body.headers).toEqual({
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'OOF, AutoReply',
      Precedence: 'bulk',
      'In-Reply-To': '<init@ticketsupport>',
      References: '<init@ticketsupport>',
    });
    expect(body.content[0].value).toContain('Large attachments (> 5MB)');
    expect(body.content[0].value).toContain('https://portal.company.com/tickets/123');
  });

  it('sanitizes provider details on non-admin email failures in production', async () => {
    const origNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      prisma.systemSettings.findUnique.mockResolvedValue({
        id: 'singleton',
        emailProvider: 'sendgrid',
        sendgridApiKey: 'SG.invalid_key',
        smtpFrom: 'TicketSupport <unverified@company.com>',
      });

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: vi.fn().mockResolvedValue({
          errors: [{ message: 'Internal provider error detail' }],
        }),
      }) as unknown as typeof fetch;

      await expect(
        service.sendVerificationCodeEmail('realuser@company.com', 'Jane', '123456'),
      ).rejects.toThrow('Email delivery service is currently unavailable. Please try again later.');
    } finally {
      process.env.NODE_ENV = origNodeEnv;
    }
  });
});
