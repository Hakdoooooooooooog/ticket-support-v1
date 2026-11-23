import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { AppModule } from '../../src/app.module.js';
import { ZodValidationPipe } from '../../src/common/pipes/zod-validation.pipe.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import { MailService } from '../../src/mail/mail.service.js';
import { MailQueueService } from '../../src/mail/mail-queue.service.js';
import { ThrottlerStorage } from '@nestjs/throttler';

describe('TicketSupport API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let createdTicketId: string;
  let customerToken: string;
  let customerRefreshToken: string;
  let otherCustomerToken: string;
  let adminToken: string;
  let agentToken: string;
  let originalTurnstileEnabled: boolean | null = null;
  const testEmail = `e2e.user.${Date.now()}@example.com`;
  const otherCustomerEmail = `e2e.other.${Date.now()}@example.com`;

  function extractCookies(res: request.Response): string[] {
    const raw = res.headers['set-cookie'];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') return [raw];
    return [];
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: vi.fn().mockResolvedValue({
          totalHits: 0,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(MailService)
      .useValue({
        sendVerificationCodeEmail: vi.fn().mockResolvedValue({ delivered: true, transport: 'e2e-mock' }),
        sendPasswordResetCodeEmail: vi.fn().mockResolvedValue({ delivered: true, transport: 'e2e-mock' }),
        sendStaffInviteEmail: vi.fn().mockResolvedValue({ delivered: true, transport: 'e2e-mock' }),
        sendTestEmail: vi.fn().mockResolvedValue({ delivered: true, transport: 'e2e-mock' }),
        sendMail: vi.fn().mockResolvedValue({ delivered: true, transport: 'e2e-mock' }),
        getSmtpConfig: vi.fn().mockResolvedValue({ host: 'smtp.example.com', port: 587, user: 'test' }),
      })
      .overrideProvider(MailQueueService)
      .useValue({
        enqueueEmail: vi.fn().mockResolvedValue({ id: 'e2e-mock-log-id' }),
        listDeliveryLogs: vi.fn().mockResolvedValue({
          summary: {
            sentCount: 0,
            retryingCount: 0,
            failedRetryableCount: 0,
            failedPermanentCount: 0,
            totalFailedCount: 0,
          },
          items: [],
          total: 0,
          limit: 20,
          offset: 0,
        }),
        getTicketDeliveryLogs: vi.fn().mockResolvedValue([]),
        retrySingleDelivery: vi.fn().mockResolvedValue({ id: 'e2e-mock-log-id', status: 'QUEUED' }),
        replayFailedDeliveries: vi.fn().mockResolvedValue({ replayedCount: 0, failedCount: 0, results: [] }),
        purgeEmailLogs: vi.fn().mockResolvedValue({ count: 0 }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ZodValidationPipe());
    prisma = app.get<PrismaService>(PrismaService);
    await app.init();

    const existingSettings = await prisma.systemSettings.findUnique({
      where: { id: 'singleton' },
    });
    originalTurnstileEnabled = existingSettings ? existingSettings.turnstileEnabled : null;

    await prisma.systemSettings.upsert({
      where: { id: 'singleton' },
      update: { turnstileEnabled: false },
      create: { id: 'singleton', turnstileEnabled: false },
    });

    const adminPasswordHash = await bcrypt.hash('AdminPassword123!', 10);
    await prisma.user.upsert({
      where: { email: 'e2e.admin@ticketsupport.local' },
      update: { role: 'ADMIN', passwordHash: adminPasswordHash },
      create: {
        email: 'e2e.admin@ticketsupport.local',
        fullName: 'IT Administrator',
        passwordHash: adminPasswordHash,
        role: 'ADMIN',
      },
    });

    const agentPasswordHash = await bcrypt.hash('AgentPassword123!', 10);
    await prisma.user.upsert({
      where: { email: 'e2e.agent@ticketsupport.local' },
      update: { role: 'AGENT', passwordHash: agentPasswordHash },
      create: {
        email: 'e2e.agent@ticketsupport.local',
        fullName: 'E2E Support Agent',
        passwordHash: agentPasswordHash,
        role: 'AGENT',
      },
    });

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'e2e.admin@ticketsupport.local',
        password: 'AdminPassword123!',
      });
    adminToken = adminLogin.body.accessToken;

    const agentLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'e2e.agent@ticketsupport.local',
        password: 'AgentPassword123!',
      });
    agentToken = agentLogin.body.accessToken;
  });

  afterAll(async () => {
    if (createdTicketId) {
      await prisma.ticket.deleteMany({ where: { id: createdTicketId } });
    }
    await prisma.user.deleteMany({
      where: {
        email: { in: [testEmail, otherCustomerEmail, 'e2e.admin@ticketsupport.local', 'e2e.agent@ticketsupport.local'] },
      },
    });
    if (originalTurnstileEnabled !== null) {
      await prisma.systemSettings.update({
        where: { id: 'singleton' },
        data: { turnstileEnabled: originalTurnstileEnabled },
      });
    }
    await app.close();
  });

  describe('Root Health Check', () => {
    it('GET / -> should return Hello World!', () => {
      return request(app.getHttpServer())
        .get('/')
        .expect(200)
        .expect('Hello World!');
    });
  });

  describe('Authentication & Session Flow (/auth)', () => {
    it('POST /auth/register -> should reject invalid payload with 400 and field errors', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ fullName: 'A', email: 'not-an-email', password: '123' })
        .expect(400);

      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.errors)).toBe(true);
      expect(res.body.errors.length).toBeGreaterThanOrEqual(3);
    });

    it('POST /auth/register -> should stage a new customer registration without creating User row until verified', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          fullName: '  E2E Test Customer  ',
          email: `  ${testEmail.toUpperCase()}  `,
          password: 'SecurePassword123!',
        })
        .expect(201);

      expect(res.body.message).toBe('Account created. Please check your email for the 6-digit verification code.');
      expect(res.body.user.email).toBe(testEmail);
      expect(res.body.user.fullName).toBe('E2E Test Customer');
      expect(res.body.user.role).toBe('CUSTOMER');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(res.body.requiresVerification).toBe(true);

      // Invariant: User row must NOT exist in users table prior to OTP verification
      const unverifiedUserRow = await prisma.user.findUnique({
        where: { email: testEmail },
      });
      expect(unverifiedUserRow).toBeNull();

      const stagedRow = await prisma.stagedRegistration.findUnique({
        where: { email: testEmail },
      });
      expect(stagedRow).not.toBeNull();
    });

    it('POST /auth/login -> should gate staged unverified user from logging in and prompt verification', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: testEmail,
          password: 'SecurePassword123!',
        })
        .expect(200);

      expect(res.body.requiresVerification).toBe(true);
      expect(res.body.message).toBe('Please verify your email address to continue.');
      expect(res.body.accessToken).toBeFalsy();
    });

    it('POST /auth/verify-email -> should verify customer email with 6-digit OTP and atomically create User row', async () => {
      const code = '123456';
      const codeHash = createHash('sha256').update(code).digest('hex');
      await prisma.stagedRegistration.update({
        where: { email: testEmail },
        data: {
          codeHash,
          attempts: 0,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      const res = await request(app.getHttpServer())
        .post('/auth/verify-email')
        .send({
          email: testEmail,
          code,
        })
        .expect(200);

      expect(res.body.user.emailVerified).toBe(true);
      expect(res.body.requiresVerification).toBe(false);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.message).toContain('Email verified successfully');

      // Invariant: Staged row is deleted and User row now exists with emailVerified: true
      const stagedAfter = await prisma.stagedRegistration.findUnique({
        where: { email: testEmail },
      });
      expect(stagedAfter).toBeNull();

      const verifiedUserRow = await prisma.user.findUnique({
        where: { email: testEmail },
      });
      expect(verifiedUserRow?.emailVerified).toBe(true);
    });

    it('POST /auth/register -> should return 409 Conflict on already-verified email', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          fullName: 'Duplicate User',
          email: testEmail,
          password: 'SecurePassword123!',
        })
        .expect(409);
    });

    it('POST /auth/login -> should authenticate and return 15m accessToken and set httpOnly rt cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: testEmail,
          password: 'SecurePassword123!',
        })
        .expect(200);

      expect(res.body.accessToken).toBeDefined();
      customerToken = res.body.accessToken;
      expect(res.body.user.email).toBe(testEmail);
      expect(res.body.user.passwordHash).toBeUndefined();

      const cookies = extractCookies(res);
      expect(cookies.length).toBeGreaterThan(0);
      const rtCookie = cookies.find((c: string) => c.startsWith('rt='));
      expect(rtCookie).toBeDefined();
      customerRefreshToken = rtCookie!.split(';')[0]; // e.g. "rt=rt_..."

      // Register second customer for cross-tenant isolation testing
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          fullName: 'Other Customer',
          email: otherCustomerEmail,
          password: 'OtherPassword123!',
        })
        .expect(201);

      const otherCode = '654321';
      await prisma.stagedRegistration.update({
        where: { email: otherCustomerEmail },
        data: {
          codeHash: createHash('sha256').update(otherCode).digest('hex'),
          attempts: 0,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      const otherVerifyRes = await request(app.getHttpServer())
        .post('/auth/verify-email')
        .send({
          email: otherCustomerEmail,
          code: otherCode,
        })
        .expect(200);
      otherCustomerToken = otherVerifyRes.body.accessToken;

      const meRes = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(200);

      expect(meRes.body.email).toBe(testEmail);

      await request(app.getHttpServer())
        .get('/auth/me')
        .expect(401);
    });

    it('POST /auth/refresh -> should rotate session with rt cookie and issue fresh access token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', [customerRefreshToken])
        .expect(200);

      expect(res.body.accessToken).toBeDefined();
      expect(res.body.user.email).toBe(testEmail);

      const cookies = extractCookies(res);
      expect(cookies.length).toBeGreaterThan(0);
      const newRtCookie = cookies.find((c: string) => c.startsWith('rt='));
      expect(newRtCookie).toBeDefined();
      customerRefreshToken = newRtCookie!.split(';')[0];
    });

    it('GET /auth/agents -> should forbid customer from reading staff personnel directory', async () => {
      await request(app.getHttpServer())
        .get('/auth/agents')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });
  });

  describe('Strict Authentication & Role Guards (/tickets)', () => {
    it('POST /tickets -> should reject unauthenticated creation with 401', async () => {
      await request(app.getHttpServer())
        .post('/tickets')
        .send({
          title: 'Unauthenticated Ticket',
          description: 'Should be rejected immediately',
        })
        .expect(401);
    });

    it('POST /tickets -> should create a ticket with authenticated customer ownership', async () => {
      const res = await request(app.getHttpServer())
        .post('/tickets')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          title: '  E2E Automated Verification Ticket  ',
          description: '  Verifying end-to-end ticket creation through NestJS, Zod, and Prisma 7.  ',
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
      createdTicketId = res.body.id;
      expect(res.body.title).toBe('E2E Automated Verification Ticket');
      expect(res.body.priority).toBe('MEDIUM');
      expect(res.body.status).toBe('OPEN');
      expect(typeof res.body.createdAt).toBe('string');
    });

    it('GET /tickets -> should reject unauthenticated requests with 401', async () => {
      await request(app.getHttpServer())
        .get('/tickets')
        .expect(401);
    });

    it('GET /tickets -> should scope list to authenticated customer only', async () => {
      // Customer 1 sees their ticket
      const res = await request(app.getHttpServer())
        .get('/tickets')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      const found = res.body.find((t: any) => t.id === createdTicketId);
      expect(found).toBeDefined();

      // Customer 2 does NOT see Customer 1's ticket
      const otherRes = await request(app.getHttpServer())
        .get('/tickets')
        .set('Authorization', `Bearer ${otherCustomerToken}`)
        .expect(200);

      const crossTenantLeak = otherRes.body.find((t: any) => t.id === createdTicketId);
      expect(crossTenantLeak).toBeUndefined();
    });

    it('GET /tickets/:id -> should reject unauthenticated with 401 and other customer with 403', async () => {
      // 1. Unauthenticated gets 401
      await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}`)
        .expect(401);

      // 2. Other customer gets 403 Forbidden
      await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${otherCustomerToken}`)
        .expect(403);

      // 3. Creator customer gets 200 OK
      const res = await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(res.body.id).toBe(createdTicketId);
    });

    it('POST /tickets/:id/comments -> should allow customer to append comment on their unassigned ticket', async () => {
      // Ensure ticket is unassigned
      await prisma.ticket.update({
        where: { id: createdTicketId },
        data: { assigneeId: null },
      });

      const res = await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/comments`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          content: 'Customer adding more context while waiting for agent claim.',
        })
        .expect(201);

      expect(res.body.comments.length).toBeGreaterThanOrEqual(1);
    });

    it('PATCH /tickets/:id -> should require staff assignment before status update, and update once assigned', async () => {
      // Ensure ticket is unassigned
      await prisma.ticket.update({
        where: { id: createdTicketId },
        data: { assigneeId: null },
      });

      // Unassigned status change by staff is rejected with 400 Bad Request
      await request(app.getHttpServer())
        .patch(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'IN_PROGRESS' })
        .expect(400);

      // Retrieve IT Agent created in beforeAll
      const agent = await prisma.user.findUniqueOrThrow({
        where: { email: 'e2e.agent@ticketsupport.local' },
      });

      // Assign ticket and transition to IN_PROGRESS
      const res = await request(app.getHttpServer())
        .patch(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          assigneeId: agent.id,
          status: 'IN_PROGRESS',
          priority: 'HIGH',
        })
        .expect(200);

      expect(res.body.status).toBe('IN_PROGRESS');
      expect(res.body.assigneeId).toBe(agent.id);
    });

    it('POST /tickets/:id/comments -> should allow staff to append resolution comment', async () => {
      const res = await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/comments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          content: 'Investigating database pool limits and scaling PgBouncer.',
        })
        .expect(201);

      expect(res.body.comments.length).toBeGreaterThanOrEqual(2);
      expect(res.body.comments.some((c: any) => c.content?.includes('Investigating database pool limits'))).toBe(true);
    });

    it('POST /tickets/:id/comments -> should allow staff internal note and hide it from customer', async () => {
      // Staff posts internal note
      await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/comments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          content: 'Confidential staff note: investigated server cluster metrics.',
          isInternal: true,
        })
        .expect(201);

      // Staff view sees the internal note
      const staffView = await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(staffView.body.comments.some((c: any) => c.content?.includes('Confidential staff note'))).toBe(true);

      // Customer view strips the internal note
      const customerView = await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(customerView.body.comments.some((c: any) => c.content?.includes('Confidential staff note'))).toBe(false);
    });

    it('PATCH /tickets/:id & GET /tickets/:id/attachment -> should support follow-up and encrypted customer amendment', async () => {
      // 1. Staff requests follow-up
      await request(app.getHttpServer())
        .patch(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          status: 'NEEDS_INFO',
          amendmentNote: '[FOLLOW-UP REQUESTED] Please attach a screenshot of the error.',
        })
        .expect(200);

      // 2. Customer amends ticket with encrypted attachment
      const secret =
        process.env.ATTACHMENT_ENCRYPTION_KEY ||
        process.env.SETTINGS_ENCRYPTION_KEY ||
        'default-test-key-32-chars-long!!';
      const key = createHash('sha256').update(secret, 'utf8').digest();
      const iv = randomBytes(12);
      const sampleDataUrl = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(Buffer.from(sampleDataUrl, 'utf8')), cipher.final()]);
      const authTag = cipher.getAuthTag();
      const ciphertext = Buffer.concat([encrypted, authTag]).toString('base64');

      const amendRes = await request(app.getHttpServer())
        .patch(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          description: 'Updated description with requested reproduction steps and encrypted screenshot.',
          amendmentNote: '[CUSTOMER AMENDMENT] Attached error screenshot.',
          encryptedAttachment: {
            ciphertext,
            iv: iv.toString('base64'),
            fileName: 'error-screenshot.webp',
            mimeType: 'image/webp',
            originalSize: sampleDataUrl.length,
          },
        })
        .expect(200);

      expect(amendRes.body.status).toBe('IN_PROGRESS');
      const latestComment = amendRes.body.comments[amendRes.body.comments.length - 1];

      // 3. Unauthenticated attachment retrieval must get 401
      await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}/comments/${latestComment.id}/attachment`)
        .expect(401);

      // 4. Authorized customer retrieval gets 200
      const attachRes = await request(app.getHttpServer())
        .get(`/tickets/${createdTicketId}/comments/${latestComment.id}/attachment`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(attachRes.body.ticketId).toBe(createdTicketId);
      expect(attachRes.body.fileName).toBe('error-screenshot.webp');
    });

    it('POST /tickets/:id/csat -> should enforce customer ownership and reject staff rating', async () => {
      // 1. Mark ticket as RESOLVED by staff
      await request(app.getHttpServer())
        .patch(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'RESOLVED' })
        .expect(200);

      // 2. Reject unauthenticated rating
      await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/csat`)
        .send({ rating: 5, comment: 'Anonymous attempt' })
        .expect(401);

      // 3. Reject staff member rating (RolesGuard blocks non-customers with 403)
      await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/csat`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ rating: 5, comment: 'Illegal agent self-rating' })
        .expect(403);

      // 4. Submit valid CSAT as reporting customer (auto-closes ticket to CLOSED)
      const csatRes = await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/csat`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          rating: 5,
          comment: 'Outstanding support experience! Fixed quickly.',
        })
        .expect(200);

      expect(csatRes.body.csatRating).toBe(5);
      expect(csatRes.body.status).toBe('CLOSED');

      // 5. Attempting to reopen a rated closed ticket must be rejected with 400
      await request(app.getHttpServer())
        .patch(`/tickets/${createdTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ status: 'OPEN' })
        .expect(400);

      // 6. Submitting a duplicate CSAT rating on an already rated ticket is rejected with 400
      await request(app.getHttpServer())
        .post(`/tickets/${createdTicketId}/csat`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 4, comment: 'Trying to change rating' })
        .expect(400);
    });

    it('PATCH /tickets/:id -> should allow customer to cancel an open ticket and forbid CSAT on cancelled ticket', async () => {
      // 1. Create a fresh ticket for cancellation
      const createRes = await request(app.getHttpServer())
        .post('/tickets')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          title: 'Ticket to be cancelled by user',
          description: 'No longer needed, figured it out myself.',
          priority: 'LOW',
        })
        .expect(201);

      const cancelTicketId = createRes.body.id;

      // 2. Customer cancels the open ticket
      const cancelRes = await request(app.getHttpServer())
        .patch(`/tickets/${cancelTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          status: 'CLOSED',
          amendmentNote: '[CUSTOMER CANCELLED] Ticket cancelled by customer.',
        })
        .expect(200);

      expect(cancelRes.body.status).toBe('CLOSED');

      // 3. CSAT rating on a customer-cancelled ticket is rejected
      await request(app.getHttpServer())
        .post(`/tickets/${cancelTicketId}/csat`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ rating: 5, comment: 'Should fail' })
        .expect(400);

      // Clean up
      if (cancelTicketId) {
        await prisma.ticket.deleteMany({ where: { id: cancelTicketId } });
      }
    });

    it('PATCH /tickets/:id -> should allow customer to reopen an unrated closed ticket', async () => {
      // 1. Create a fresh ticket
      const createRes = await request(app.getHttpServer())
        .post('/tickets')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          title: 'Unrated closed ticket to reopen',
          description: 'Initial inquiry',
          priority: 'MEDIUM',
        })
        .expect(201);

      const unratedTicketId = createRes.body.id;

      // Assign and resolve ticket via staff
      const agent = await prisma.user.findUniqueOrThrow({
        where: { email: 'e2e.agent@ticketsupport.local' },
      });

      await request(app.getHttpServer())
        .patch(`/tickets/${unratedTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          assigneeId: agent.id,
          status: 'RESOLVED',
          resolutionNote: 'Verified fix and confirmed service restoration for E2E.',
        })
        .expect(200);

      // Customer reopens ticket without rating it (assigned ticket moves to IN_PROGRESS)
      const reopenRes = await request(app.getHttpServer())
        .patch(`/tickets/${unratedTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          status: 'OPEN',
          amendmentNote: '[CUSTOMER RE-OPEN] Issue is still occurring after restart.',
        })
        .expect(200);

      expect(['OPEN', 'IN_PROGRESS']).toContain(reopenRes.body.status);
      expect(reopenRes.body.status).not.toBe('RESOLVED');
      expect(reopenRes.body.status).not.toBe('CLOSED');

      // Clean up
      if (unratedTicketId) {
        await prisma.ticket.deleteMany({ where: { id: unratedTicketId } });
      }
    });

    it('DELETE /tickets/:id -> should forbid customer from deleting ticket and allow admin', async () => {
      let targetTicketId = createdTicketId;
      if (!targetTicketId) {
        const createRes = await request(app.getHttpServer())
          .post('/tickets')
          .set('Authorization', `Bearer ${customerToken}`)
          .send({
            title: 'Dedicated Ticket for Delete Test',
            description: 'Created to test DELETE endpoint permissions',
            priority: 'LOW',
          });
        targetTicketId = createRes.body.id;
      }

      // 1. Unauthenticated gets 401
      await request(app.getHttpServer())
        .delete(`/tickets/${targetTicketId}`)
        .expect(401);

      // 2. Customer gets 403 Forbidden
      await request(app.getHttpServer())
        .delete(`/tickets/${targetTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      // 3. Admin gets 204 No Content
      await request(app.getHttpServer())
        .delete(`/tickets/${targetTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      createdTicketId = '';
    });
  });

  describe('Database-Backed Knowledge Base (/knowledge-base)', () => {
    let createdArticleId: string;

    it('GET /knowledge-base -> should return published articles', async () => {
      const res = await request(app.getHttpServer())
        .get('/knowledge-base')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      expect(res.body.every((a: any) => a.status === 'PUBLISHED')).toBe(true);
    });

    it('POST /knowledge-base -> should allow staff to draft an article and reject customer', async () => {
      // Customer gets 403
      await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          title: 'Docker Engine Memory Optimization',
          summary: 'Guide to tune memory limits on WSL2 Docker containers.',
          department: 'TECHNICAL_SUPPORT',
        })
        .expect(403);

      // Admin drafts successfully
      const res = await request(app.getHttpServer())
        .post('/knowledge-base')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Docker Engine Memory Optimization',
          summary: 'Guide to tune memory limits on WSL2 Docker containers.',
          body: 'Detailed steps for docker memory limits...',
          steps: ['Open .wslconfig', 'Set memory=4GB', 'Restart LxssManager'],
          department: 'TECHNICAL_SUPPORT',
          tags: ['Docker', 'Memory', 'WSL'],
          keywords: ['docker', 'memory', 'wsl', 'ram'],
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe('DRAFT');
      createdArticleId = res.body.id;
    });

    it('GET /knowledge-base/:id -> should hide draft from customer and allow admin', async () => {
      // Customer gets 404
      await request(app.getHttpServer())
        .get(`/knowledge-base/${createdArticleId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(404);

      // Admin gets 200
      const res = await request(app.getHttpServer())
        .get(`/knowledge-base/${createdArticleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.id).toBe(createdArticleId);
      expect(res.body.status).toBe('DRAFT');
    });

    it('POST /knowledge-base/:id/publish -> should allow admin to publish article and then customer can view it', async () => {
      // Publish as admin
      const publishRes = await request(app.getHttpServer())
        .post(`/knowledge-base/${createdArticleId}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(201);

      expect(publishRes.body.status).toBe('PUBLISHED');

      // Now customer can view it
      const viewRes = await request(app.getHttpServer())
        .get(`/knowledge-base/${createdArticleId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(viewRes.body.id).toBe(createdArticleId);
    });

    it('POST /knowledge-base/:id/feedback -> should record customer helpful vote', async () => {
      const res = await request(app.getHttpServer())
        .post(`/knowledge-base/${createdArticleId}/feedback`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ helpful: true })
        .expect(201);

      expect(res.body.helpfulCount).toBeGreaterThanOrEqual(1);
    });

    it('DELETE /knowledge-base/:id -> should allow admin to clean up article', async () => {
      await request(app.getHttpServer())
        .delete(`/knowledge-base/${createdArticleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });

  describe('Reports & Export Flow (/reports)', () => {
    it('GET /reports/summary -> should reject customer access with 403 and return metrics for staff', async () => {
      // Customer gets 403 Forbidden
      await request(app.getHttpServer())
        .get('/reports/summary')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);

      // Staff gets 200 OK
      const res = await request(app.getHttpServer())
        .get('/reports/summary')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body.kpis).toBeDefined();
      expect(typeof res.body.kpis.totalTickets).toBe('number');
      expect(res.body.departments).toBeDefined();
    });
  });

  describe('Role Scope & RBAC Separation (Agent vs Admin)', () => {
    it('GET /settings/operational/email-logs -> should forbid agent and allow admin', async () => {
      // Agent gets 403 Forbidden (preventing client-side error in shared portal)
      await request(app.getHttpServer())
        .get('/settings/operational/email-logs')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403);

      // Admin gets 200 OK
      const res = await request(app.getHttpServer())
        .get('/settings/operational/email-logs')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(Array.isArray(res.body.items)).toBe(true);
      expect(typeof res.body.total).toBe('number');
    });

    it('GET /settings/operational -> should forbid agent and allow admin', async () => {
      // Agent gets 403 Forbidden
      await request(app.getHttpServer())
        .get('/settings/operational')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403);

      // Admin gets 200 OK
      const res = await request(app.getHttpServer())
        .get('/settings/operational')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body).toHaveProperty('smtpEnabled');
    });

    it('POST /settings/operational/test-discord & PATCH /settings/operational -> should test and toggle Discord webhook in mock mode', async () => {
      const dummyUrl = 'https://discord.com/api/webhooks/000000000000000000/mock-e2e-token';
      const initialRow = await prisma.systemSettings.findUnique({
        where: { id: 'singleton' },
        select: {
          discordEnabled: true,
          discordWebhookUrl: true,
          discordChannelId: true,
          discordRedactPii: true,
        },
      });

      try {
        await request(app.getHttpServer())
          .post('/settings/operational/test-discord')
          .set('Authorization', `Bearer ${agentToken}`)
          .send({ webhookUrl: dummyUrl })
          .expect(403);

        const testRes = await request(app.getHttpServer())
          .post('/settings/operational/test-discord')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ webhookUrl: dummyUrl })
          .expect(201);

        expect(testRes.body.success).toBe(true);
        expect(testRes.body.mocked).toBe(true);

        const patchRes = await request(app.getHttpServer())
          .patch('/settings/operational')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            discordEnabled: true,
            discordWebhookUrl: dummyUrl,
            discordRedactPii: true,
          })
          .expect(200);

        expect(patchRes.body.discordEnabled).toBe(true);
        expect(patchRes.body.discordRedactPii).toBe(true);
      } finally {
        if (initialRow) {
          await prisma.systemSettings.update({
            where: { id: 'singleton' },
            data: {
              discordEnabled: initialRow.discordEnabled,
              discordWebhookUrl: initialRow.discordWebhookUrl,
              discordChannelId: initialRow.discordChannelId,
              discordRedactPii: initialRow.discordRedactPii,
            },
          });
        }
      }
    });

    it('POST /canned-responses -> should forbid agent from mutating templates and allow admin', async () => {
      // Agent gets 403 Forbidden (templates are admin-only managed)
      await request(app.getHttpServer())
        .post('/canned-responses')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({
          label: 'Agent Attempted Template',
          content: 'Should be rejected by RBAC check',
          category: 'GENERAL',
        })
        .expect(403);

      // Admin gets 201 Created
      const adminRes = await request(app.getHttpServer())
        .post('/canned-responses')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          label: 'Admin Created Template',
          content: 'Hello {{customerName}}, this is verified.',
          category: 'GENERAL',
        })
        .expect(201);

      expect(adminRes.body.label).toBe('Admin Created Template');

      // Both Agent and Admin can read templates (GET is accessible)
      const listRes = await request(app.getHttpServer())
        .get('/canned-responses')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(200);

      expect(Array.isArray(listRes.body)).toBe(true);

      // Clean up
      await request(app.getHttpServer())
        .delete(`/canned-responses/${adminRes.body.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });

  describe('Notification Preferences & Toggle Lifecycle (/notifications)', () => {
    it('GET & PATCH /notifications/preferences -> should retrieve and update user preferences', async () => {
      // 1. Get initial preferences for agent
      const initialRes = await request(app.getHttpServer())
        .get('/notifications/preferences')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(200);

      expect(initialRes.body).toHaveProperty('emailNotificationsEnabled');
      expect(initialRes.body).toHaveProperty('preferences');

      // 2. Update preferences: toggle master email off and toggle specific events
      const updatedRes = await request(app.getHttpServer())
        .patch('/notifications/preferences')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({
          emailNotificationsEnabled: false,
          preferences: {
            TICKET_ASSIGNED: false,
            SLA_BREACHED: true,
          },
        })
        .expect(200);

      expect(updatedRes.body.emailNotificationsEnabled).toBe(false);
      expect(updatedRes.body.preferences.TICKET_ASSIGNED).toBe(false);
      expect(updatedRes.body.preferences.SLA_BREACHED).toBe(true);

      // 3. Customer preferences retrieve and toggle
      const customerPref = await request(app.getHttpServer())
        .get('/notifications/preferences')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);

      expect(customerPref.body).toHaveProperty('emailNotificationsEnabled');

      const updatedCustomerPref = await request(app.getHttpServer())
        .patch('/notifications/preferences')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          emailNotificationsEnabled: true,
          preferences: {
            TICKET_STATUS_CHANGED: true,
          },
        })
        .expect(200);

      expect(updatedCustomerPref.body.emailNotificationsEnabled).toBe(true);
      expect(updatedCustomerPref.body.preferences.TICKET_STATUS_CHANGED).toBe(true);
    });
  });
});
