import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
  OnModuleInit,
  Logger,
  Optional,
} from '@nestjs/common';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import {
  buildPaginatedResult,
  normalizePaginationParams,
} from '../common/pagination/pagination.util.js';
import { MailService } from '../mail/mail.service.js';
import { MailQueueService } from '../mail/mail-queue.service.js';
import { EmailTemplateKey } from '../mail/templates/email-template.types.js';
import { SettingsService } from '../settings/settings.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  LoginDto,
  RegisterDto,
  AuthResponseDto,
  UserResponseDto,
  CreateInviteDto,
  AdminCreateUserDto,
  VerifyEmailDto,
  ResendVerificationDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  SecurityConfigResponseDto,
  RequestEmailChangeDto,
  VerifyEmailChangeDto,
  VerifyPasswordChangeDto,
  SecurityActionResponseDto,
  DeleteAccountDto,
} from './dto/index.js';
import { AuthMapper } from './mappers/auth.mapper.js';
import { getJwtSecret, verifyJwtToken as verifyJwtTokenUtil } from './strategies/jwt.strategy.js';
import { isDemoModeEnabled, isDemoSandboxEnforced } from '../common/utils/demo.util.js';
import { StartupTaskRegistry } from '../common/services/startup-task-registry.service.js';
import { formatNetworkError } from '../common/utils/error.util.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  BCRYPT_SALT_ROUNDS,
  OTP_COOLDOWN_SECONDS,
  OTP_TTL_MINUTES,
  REFRESH_ROTATION_GRACE_MS,
  REFRESH_TOKEN_PREFIX,
  REFRESH_TOKEN_TTL_MS,
  TURNSTILE_REPLAY_CACHE_MAX,
  TURNSTILE_TIMEOUT_MS,
  TURNSTILE_TOKEN_TTL_MS,
  TURNSTILE_VERIFY_URL,
} from '../constants/auth.constants.js';
import { CANONICAL_DEMO_EMAILS } from '../constants/sandbox.constants.js';

interface SeedAccountConfig {
  email: string;
  fullName: string;
  password: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  specialties?: string[];
}

export { CANONICAL_DEMO_EMAILS };

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private dummyPasswordHash?: string;
  private cachedSeedAccounts: SeedAccountConfig[] | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly settingsService: SettingsService,
    private readonly auditService: AuditService,
    @Optional() private readonly mailQueueService?: MailQueueService,
    @Optional() private readonly startupTaskRegistry?: StartupTaskRegistry,
  ) {}

  private async dispatchEmail(params: {
    to: string;
    templateKey: EmailTemplateKey;
    variables: Record<string, unknown>;
    userId?: string | null;
  }) {
    if (this.mailQueueService) {
      return this.mailQueueService.enqueueEmail({
        recipientEmail: params.to,
        templateKey: params.templateKey,
        variables: params.variables,
        userId: params.userId,
      });
    }

    if (params.templateKey === 'VERIFICATION_CODE') {
      return this.mailService.sendVerificationCodeEmail(
        params.to,
        String(params.variables.fullName || ''),
        String(params.variables.code || ''),
      );
    }

    if (params.templateKey === 'PASSWORD_RESET') {
      return this.mailService.sendPasswordResetCodeEmail(
        params.to,
        String(params.variables.fullName || ''),
        String(params.variables.code || ''),
      );
    }

    if (params.templateKey === 'STAFF_INVITE') {
      return this.mailService.sendStaffInviteEmail(
        params.to,
        String(params.variables.role || 'AGENT'),
        String(params.variables.inviteCode || ''),
        String(params.variables.invitedBy || 'Administrator'),
      );
    }
  }

  async onModuleInit() {
    if (typeof this.prisma?.user?.upsert !== 'function' && typeof this.prisma?.user?.findUnique !== 'function') {
      return;
    }

    if (this.startupTaskRegistry) {
      this.startupTaskRegistry.register('auth-seed-accounts', () => this.seedLocalAccounts());
      return;
    }

    try {
      await this.seedLocalAccounts();
    } catch (err) {
      this.logger.warn(`Local seed initialization skipped: ${formatNetworkError(err)}`);
    }
  }

  private async seedLocalAccounts(): Promise<void> {
    const seedAccounts = this.loadLocalSeedAccounts();
    if (seedAccounts.length === 0) {
      return;
    }

    // Hash CPU-bound passwords before opening the database transaction to avoid P2028 timeouts
    const preparedAccounts = await Promise.all(
      seedAccounts.map(async (account) => {
        const normalizedEmail = account.email.toLowerCase().trim();
        const passwordHash = await this.hashPassword(account.password);
        const defaultSpecialties =
          account.specialties ||
          (account.role === 'AGENT'
            ? ['NETWORK', 'IDENTITY', 'SOFTWARE']
            : account.role === 'ADMIN'
              ? ['NETWORK', 'IDENTITY', 'BILLING', 'HARDWARE', 'SOFTWARE']
              : []);
        const defaultDepartment =
          account.role === 'AGENT' || account.role === 'ADMIN'
            ? ('TECHNICAL_SUPPORT' as const)
            : undefined;
        return {
          account,
          normalizedEmail,
          passwordHash,
          defaultSpecialties,
          defaultDepartment,
        };
      }),
    );

    await this.runTransaction(async (tx) => {
      for (const {
        account,
        normalizedEmail,
        passwordHash,
        defaultSpecialties,
        defaultDepartment,
      } of preparedAccounts) {
        if (typeof tx.user.upsert === 'function') {
          await tx.user.upsert({
            where: { email: normalizedEmail },
            update: {
              fullName: account.fullName,
              role: account.role,
              passwordHash,
              specialties: defaultSpecialties,
              ...(defaultDepartment ? { department: defaultDepartment } : {}),
              emailVerified: true,
              emailVerifiedAt: new Date(),
              isDemo: true,
            },
            create: {
              email: normalizedEmail,
              fullName: account.fullName,
              passwordHash,
              role: account.role,
              specialties: defaultSpecialties,
              ...(defaultDepartment ? { department: defaultDepartment } : {}),
              emailVerified: true,
              emailVerifiedAt: new Date(),
              isDemo: true,
            },
          });
        } else {
          const existing = await tx.user.findUnique({
            where: { email: normalizedEmail },
          });
          if (!existing) {
            await tx.user.create({
              data: {
                email: normalizedEmail,
                fullName: account.fullName,
                passwordHash,
                role: account.role,
                specialties: defaultSpecialties,
                ...(defaultDepartment ? { department: defaultDepartment } : {}),
                emailVerified: true,
                emailVerifiedAt: new Date(),
                isDemo: true,
              },
            });
          }
        }
      }
    });
  }

  /**
   * Executes a callback inside an interactive Prisma transaction so any failure
   * automatically rolls back all database mutations within the unit of work.
   */
  protected async runTransaction<T>(
    fn: (tx: PrismaService) => Promise<T>,
  ): Promise<T> {
    if (typeof this.prisma.$transaction === 'function') {
      return this.prisma.$transaction(async (tx) => fn(tx as unknown as PrismaService));
    }
    return fn(this.prisma);
  }

  /**
   * Identifies whether an account is an exempt local development or demonstration user.
   */
  isDemoAccount(email?: string, user?: { isDemo?: boolean }): boolean {
    if (user?.isDemo === true) return true;
    if (!email) return false;
    const normalized = email.toLowerCase().trim();
    if (CANONICAL_DEMO_EMAILS.has(normalized)) return true;
    if (normalized.endsWith('@ticketsupport.local')) return true;

    const seedAccounts = this.loadLocalSeedAccounts();
    return seedAccounts.some((acc) => acc.email.toLowerCase().trim() === normalized);
  }

  /**
   * Loads optional local seed accounts from environment variables or a gitignored
   * `seed.local.json` file so dummy credentials are never committed to version control.
   */
  loadLocalSeedAccounts(): SeedAccountConfig[] {
    if (this.cachedSeedAccounts && process.env.NODE_ENV !== 'test') {
      return this.cachedSeedAccounts;
    }

    const accounts: SeedAccountConfig[] = [];

    const candidatePaths = [
      resolve(process.cwd(), 'seed.local.json'),
      resolve(process.cwd(), 'apps/api/seed.local.json'),
      resolve(process.cwd(), '../api/seed.local.json'),
    ];

    const localSeedPath = candidatePaths.find((p) => existsSync(p));
    if (localSeedPath && existsSync(localSeedPath)) {
      try {
        const parsed = JSON.parse(readFileSync(localSeedPath, 'utf-8'));
        if (Array.isArray(parsed)) {
          const seenEmails = new Set<string>();
          for (const item of parsed) {
            if (item?.email && item?.password && item?.role) {
              const email = String(item.email).toLowerCase().trim();
              if (!seenEmails.has(email)) {
                seenEmails.add(email);
                accounts.push({
                  email,
                  fullName: String(item.fullName || 'Local User').trim(),
                  password: String(item.password),
                  role: item.role,
                });
              }
            }
          }
          this.cachedSeedAccounts = accounts;
          return accounts;
        }
      } catch {
        // Ignore malformed local seed file
      }
    }

    const isPlaceholder = (val?: string) =>
      !val || val.includes('your_') || val.endsWith('@example.com');

    if (
      !isPlaceholder(process.env.SEED_ADMIN_EMAIL) &&
      !isPlaceholder(process.env.SEED_ADMIN_PASSWORD)
    ) {
      accounts.push({
        email: process.env.SEED_ADMIN_EMAIL!.toLowerCase().trim(),
        fullName: process.env.SEED_ADMIN_NAME || 'IT Administrator',
        password: process.env.SEED_ADMIN_PASSWORD!,
        role: 'ADMIN',
      });
    }
    if (
      !isPlaceholder(process.env.SEED_AGENT_EMAIL) &&
      !isPlaceholder(process.env.SEED_AGENT_PASSWORD)
    ) {
      accounts.push({
        email: process.env.SEED_AGENT_EMAIL!.toLowerCase().trim(),
        fullName: process.env.SEED_AGENT_NAME || 'Support Engineer',
        password: process.env.SEED_AGENT_PASSWORD!,
        role: 'AGENT',
      });
    }
    if (
      !isPlaceholder(process.env.SEED_CUSTOMER_EMAIL) &&
      !isPlaceholder(process.env.SEED_CUSTOMER_PASSWORD)
    ) {
      accounts.push({
        email: process.env.SEED_CUSTOMER_EMAIL!.toLowerCase().trim(),
        fullName: process.env.SEED_CUSTOMER_NAME || 'Demo Customer',
        password: process.env.SEED_CUSTOMER_PASSWORD!,
        role: 'CUSTOMER',
      });
    }

    this.cachedSeedAccounts = accounts;
    return accounts;
  }

  private readonly consumedTurnstileTokens = new Map<string, number>();

  /**
   * Cryptographically verifies Cloudflare Turnstile bot challenges when active.
   * Demo accounts are exempt when running in demo mode or when no challenge token is supplied.
   */
  async verifyTurnstileToken(
    token?: string,
    email?: string,
    clientIp?: string,
    expectedAction?: 'login' | 'register' | 'forgot-password',
  ): Promise<void> {
    if (this.isDemoAccount(email) && (!token || isDemoModeEnabled())) {
      return;
    }

    let settings: { turnstileEnabled?: boolean; turnstileSecretKey?: string | null } | null = null;
    try {
      settings = await this.settingsService.getRawSettings();
    } catch (err) {
      const envSecret = process.env.TURNSTILE_SECRET_KEY?.trim();
      if (!envSecret) {
        return;
      }
      this.logger.warn(
        `Settings store unavailable during Turnstile check (${formatNetworkError(err)}); failing closed via env fallback.`,
      );
      settings = { turnstileEnabled: true, turnstileSecretKey: envSecret };
    }

    const isEnabled = Boolean(settings?.turnstileEnabled);
    if (!isEnabled) {
      return;
    }

    const secretKey =
      settings?.turnstileSecretKey || process.env.TURNSTILE_SECRET_KEY;
    if (!secretKey) {
      this.logger.warn('Turnstile is enabled but secret key is not configured.');
      return;
    }

    if (!token || !token.trim()) {
      throw new BadRequestException('Bot verification challenge is required.');
    }

    const trimmedToken = token.trim();
    const isCloudflareDummyToken = trimmedToken === 'XXXX.DUMMY.TOKEN.XXXX';
    const tokenHash = createHash('sha256').update(trimmedToken).digest('hex');

    const now = Date.now();
    for (const [hash, exp] of this.consumedTurnstileTokens) {
      if (exp <= now) this.consumedTurnstileTokens.delete(hash);
    }
    if (!isCloudflareDummyToken && this.consumedTurnstileTokens.has(tokenHash)) {
      throw new BadRequestException(
        'Bot challenge has already been spent. Please complete the security check again.',
      );
    }

    // Reserve token before network call so concurrent duplicates cannot both verify
    if (!isCloudflareDummyToken) {
      if (this.consumedTurnstileTokens.size >= TURNSTILE_REPLAY_CACHE_MAX) {
        const oldestKey = this.consumedTurnstileTokens.keys().next().value;
        if (oldestKey) this.consumedTurnstileTokens.delete(oldestKey);
      }
      this.consumedTurnstileTokens.set(tokenHash, now + TURNSTILE_TOKEN_TTL_MS);
    }

    try {
      const searchParams = new URLSearchParams({
        secret: secretKey,
        response: trimmedToken,
        idempotency_key: randomUUID(),
      });
      if (clientIp && clientIp !== '::1' && clientIp !== '127.0.0.1' && !clientIp.startsWith('::ffff:127.')) {
        searchParams.append('remoteip', clientIp);
      }

      const response = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: searchParams,
        signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
      });

      if (response.ok === false) {
        this.consumedTurnstileTokens.delete(tokenHash);
        throw new ServiceUnavailableException(
          'Bot verification service is temporarily unavailable. Please try again.',
        );
      }

      const data = (await response.json()) as {
        success?: boolean;
        'error-codes'?: string[];
        action?: string;
        challenge_ts?: string;
      };

      if (!data.success) {
        this.logger.warn(`Turnstile validation rejected: ${JSON.stringify(data['error-codes'])}`);
        throw new BadRequestException(
          'Bot challenge verification failed. Please complete the security check and try again.',
        );
      }

      if (data.action && expectedAction && data.action !== expectedAction) {
        this.logger.warn(`Turnstile action mismatch: expected ${expectedAction}, got ${data.action}`);
        throw new BadRequestException(
          'Bot challenge verification context mismatch. Please try again.',
        );
      }

      if (data.challenge_ts) {
        const parsedChallengeTime = new Date(data.challenge_ts).getTime();
        if (
          Number.isNaN(parsedChallengeTime) ||
          Math.abs(now - parsedChallengeTime) > TURNSTILE_TOKEN_TTL_MS
        ) {
          throw new BadRequestException(
            'Bot challenge verification has expired. Please complete the security check again.',
          );
        }
      }
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof ServiceUnavailableException) {
        throw err;
      }
      this.consumedTurnstileTokens.delete(tokenHash);
      this.logger.error(`Failed to verify Turnstile challenge: ${formatNetworkError(err)}`);
      throw new BadRequestException(
        'Bot challenge verification failed. Please try again.',
      );
    }
  }

  /**
   * Helper to execute operations in an interactive transaction when available,
   * with graceful fallback for non-transactional mock environments in unit tests.
   */
  private async runInTx<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    if (typeof this.prisma?.$transaction === 'function') {
      return this.prisma.$transaction(fn);
    }
    return fn(this.prisma);
  }

  /**
   * Computes a domain-and-purpose-bound HMAC-SHA256 hash for a 6-digit OTP code.
   * Keyed with the server JWT secret to prevent precomputed 1M-entry rainbow table attacks.
   */
  computeOtpHash(
    rawCode: string,
    email: string,
    purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'EMAIL_CHANGE' = 'EMAIL_VERIFICATION',
  ): string {
    const secret = getJwtSecret();
    return createHmac('sha256', secret)
      .update(`${email.toLowerCase().trim()}:${purpose}:${rawCode.trim()}`)
      .digest('hex');
  }

  /**
   * Timing-safe OTP verification supporting both keyed HMAC-SHA256 and legacy plain SHA-256 hashes.
   */
  private matchesOtpHash(
    rawCode: string,
    storedHash: string,
    email: string,
    purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'EMAIL_CHANGE',
  ): boolean {
    const hmacCandidate = this.computeOtpHash(rawCode, email, purpose);
    if (
      hmacCandidate.length === storedHash.length &&
      timingSafeEqual(Buffer.from(hmacCandidate), Buffer.from(storedHash))
    ) {
      return true;
    }

    const legacyShaCandidate = createHash('sha256')
      .update(rawCode.trim())
      .digest('hex');
    return (
      legacyShaCandidate.length === storedHash.length &&
      timingSafeEqual(Buffer.from(legacyShaCandidate), Buffer.from(storedHash))
    );
  }

  /**
   * Unified 60-second OTP cooldown buffer and active code reuse helper.
   * Prevents invalidating active codes in flight while enforcing rate limits.
   */
  async issueOrReuseOtpToken(
    userId: string,
    email: string,
    purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'EMAIL_CHANGE',
    options: { strictCooldownThrow: boolean },
  ): Promise<{ issued: boolean; rawCode?: string; retryAfterSeconds: number }> {
    const normalizedEmail = email.toLowerCase().trim();
    const now = new Date();

    return this.runInTx(async (tx) => {
      if (typeof tx?.verificationToken?.findFirst === 'function') {
        const latestToken = await tx.verificationToken.findFirst({
          where: {
            userId,
            purpose,
            usedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (latestToken) {
          const elapsedMs = now.getTime() - latestToken.createdAt.getTime();
          const cooldownMs = OTP_COOLDOWN_SECONDS * 1000;

          if (elapsedMs < cooldownMs) {
            const remainingSeconds = Math.max(
              1,
              Math.ceil((cooldownMs - elapsedMs) / 1000),
            );

            if (options.strictCooldownThrow) {
              throw new BadRequestException(
                `Please wait ${remainingSeconds} seconds before requesting a new code.`,
              );
            }

            return { issued: false, retryAfterSeconds: remainingSeconds };
          }
        }

        // Buffer elapsed or no active token: prune prior tokens for this purpose
        await tx.verificationToken.deleteMany({
          where: { userId, purpose },
        });
      }

      const rawCode = String(randomInt(100000, 1000000));
      const codeHash = this.computeOtpHash(rawCode, normalizedEmail, purpose);
      const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

      if (typeof tx?.verificationToken?.create === 'function') {
        await tx.verificationToken.create({
          data: {
            userId,
            email: normalizedEmail,
            codeHash,
            purpose,
            expiresAt,
          },
        });
      }

      return {
        issued: true,
        rawCode,
        retryAfterSeconds: OTP_COOLDOWN_SECONDS,
      };
    });
  }

  async getSecurityConfig(): Promise<SecurityConfigResponseDto> {
    const config = await this.settingsService.getPublicSecurityConfig();
    if (process.env.NODE_ENV === 'development') {
      const devAccounts = this.loadLocalSeedAccounts().map((account) => ({
        email: account.email,
        fullName: account.fullName,
        role: account.role,
        password: account.password,
      }));
      return {
        ...config,
        ...(devAccounts.length > 0 ? { devAccounts } : {}),
      };
    }
    return config;
  }

  async register(
    dto: RegisterDto,
    clientIp?: string,
  ): Promise<AuthResponseDto> {
    if (isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'Self-registration is disabled in Demo Mode. Please use the pre-configured showcase personas.',
      );
    }

    await this.verifyTurnstileToken(dto.cfTurnstileToken, dto.email, clientIp, 'register');

    const validatedInput = AuthMapper.toRegisterInput(dto);
    const passwordHash = await this.hashPassword(validatedInput.password);
    const isDemo = this.isDemoAccount(validatedInput.email);

    // Path A: Demo accounts (@ticketsupport.local or seed accounts) or legacy unit test mocks without stagedRegistration
    if (isDemo || typeof (this.prisma as any)?.stagedRegistration?.upsert !== 'function') {
      const user = await this.runTransaction(async (tx) => {
        let resolvedRole: 'CUSTOMER' | 'AGENT' | 'ADMIN' = 'CUSTOMER';

        if (validatedInput.inviteCode) {
          if (typeof tx.invite?.findUnique !== 'function') {
            throw new BadRequestException('Invitations are not supported on this deployment');
          }

          const invite = await tx.invite.findUnique({
            where: { code: validatedInput.inviteCode.trim() },
          });

          if (!invite) {
            throw new BadRequestException('Invalid staff invitation code');
          }

          if (invite.accepted) {
            throw new BadRequestException('This staff invitation code has already been redeemed');
          }

          if (new Date() > new Date(invite.expiresAt)) {
            throw new BadRequestException('This staff invitation code has expired');
          }

          if (invite.email.toLowerCase().trim() !== validatedInput.email.toLowerCase().trim()) {
            throw new BadRequestException(
              `Registration email must match the invited email address (${invite.email})`,
            );
          }

          resolvedRole = invite.role as 'AGENT' | 'ADMIN';

          await tx.invite.update({
            where: { id: invite.id },
            data: { accepted: true, acceptedAt: new Date() },
          });
        } else {
          if (validatedInput.role && validatedInput.role !== 'CUSTOMER') {
            throw new ForbiddenException(
              'Public registration is restricted to customer accounts only. Support engineers and administrators must be invited by an IT administrator.',
            );
          }
          resolvedRole = 'CUSTOMER';
        }

        const existing = await tx.user.findUnique({
          where: { email: validatedInput.email },
        });

        if (existing) {
          throw new ConflictException('Email already registered');
        }

        try {
          return await tx.user.create({
            data: {
              email: validatedInput.email,
              fullName: validatedInput.fullName,
              passwordHash,
              role: resolvedRole,
              emailVerified: isDemo ? true : false,
            },
          });
        } catch (err: unknown) {
          if (
            typeof err === 'object' &&
            err !== null &&
            'code' in err &&
            (err as { code?: string }).code === 'P2002'
          ) {
            throw new ConflictException('Email already registered');
          }
          throw err;
        }
      });

      const sanitizedUser = AuthMapper.toUserResponseDto(user);

      if (isDemo) {
        const accessToken = this.generateAuthToken(
          sanitizedUser.id,
          sanitizedUser.email,
          sanitizedUser.role,
        );
        const { rawToken } = await this.generateRefreshToken(sanitizedUser.id);
        return {
          message: 'User registered successfully',
          user: sanitizedUser,
          accessToken,
          refreshToken: rawToken,
          requiresVerification: false,
        };
      }

      const otp = await this.issueOrReuseOtpToken(
        user.id,
        user.email,
        'EMAIL_VERIFICATION',
        { strictCooldownThrow: false },
      );

      if (otp.issued && otp.rawCode) {
        await this.dispatchEmail({
          to: user.email,
          templateKey: 'VERIFICATION_CODE',
          variables: { fullName: user.fullName, code: otp.rawCode },
          userId: user.id,
        });
      }

      return {
        message: 'Account created. Please check your email for the 6-digit verification code.',
        user: sanitizedUser,
        accessToken: '',
        requiresVerification: true,
        retryAfterSeconds: otp.retryAfterSeconds,
      };
    }

    // Path B: Pattern 2 Deferred Staged Registration (non-demo accounts)
    const now = new Date();
    const { staged, rawCode, retryAfterSeconds, issued } = await this.runTransaction(
      async (tx) => {
        // Opportunistic cleanup of expired staged records older than 1 hour
        if (typeof tx.stagedRegistration?.deleteMany === 'function') {
          await tx.stagedRegistration.deleteMany({
            where: { expiresAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } },
          });
        }

        let resolvedRole: 'CUSTOMER' | 'AGENT' | 'ADMIN' = 'CUSTOMER';
        let normalizedInviteCode: string | null = null;

        if (validatedInput.inviteCode) {
          if (typeof tx.invite?.findUnique !== 'function') {
            throw new BadRequestException('Invitations are not supported on this deployment');
          }

          normalizedInviteCode = validatedInput.inviteCode.trim();
          const invite = await tx.invite.findUnique({
            where: { code: normalizedInviteCode },
          });

          if (!invite) {
            throw new BadRequestException('Invalid staff invitation code');
          }

          if (invite.accepted) {
            throw new BadRequestException('This staff invitation code has already been redeemed');
          }

          if (now > new Date(invite.expiresAt)) {
            throw new BadRequestException('This staff invitation code has expired');
          }

          if (invite.email.toLowerCase().trim() !== validatedInput.email.toLowerCase().trim()) {
            throw new BadRequestException(
              `Registration email must match the invited email address (${invite.email})`,
            );
          }

          resolvedRole = invite.role as 'AGENT' | 'ADMIN';
          // Note: Invite is NOT marked accepted here; it is atomically claimed on verifyEmail!
        } else {
          if (validatedInput.role && validatedInput.role !== 'CUSTOMER') {
            throw new ForbiddenException(
              'Public registration is restricted to customer accounts only. Support engineers and administrators must be invited by an IT administrator.',
            );
          }
          resolvedRole = 'CUSTOMER';
        }

        const existingUser = await tx.user.findUnique({
          where: { email: validatedInput.email },
        });

        if (existingUser) {
          throw new ConflictException('Email already registered');
        }

        const existingStaged = await tx.stagedRegistration.findUnique({
          where: { email: validatedInput.email },
        });

        // Improvement 6.1: Anti-bombing cooldown & double-submit protection
        if (existingStaged && new Date(existingStaged.expiresAt) > now) {
          const elapsedMs =
            now.getTime() - new Date(existingStaged.lastSentAt).getTime();
          const cooldownMs = OTP_COOLDOWN_SECONDS * 1000;

          if (elapsedMs < cooldownMs) {
            const remainingSeconds = Math.max(
              1,
              Math.ceil((cooldownMs - elapsedMs) / 1000),
            );
            const updatedStaged = await tx.stagedRegistration.update({
              where: { email: validatedInput.email },
              data: {
                fullName: validatedInput.fullName,
                passwordHash,
                role: resolvedRole,
                inviteCode: normalizedInviteCode,
              },
            });

            return {
              staged: updatedStaged,
              rawCode: undefined,
              retryAfterSeconds: remainingSeconds,
              issued: false,
            };
          }
        }

        const generatedCode = String(randomInt(100000, 1000000));
        const codeHash = this.computeOtpHash(
          generatedCode,
          validatedInput.email,
          'EMAIL_VERIFICATION',
        );
        const expiresAt = new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000);

        const upsertedStaged = await tx.stagedRegistration.upsert({
          where: { email: validatedInput.email },
          create: {
            email: validatedInput.email,
            fullName: validatedInput.fullName,
            passwordHash,
            role: resolvedRole,
            inviteCode: normalizedInviteCode,
            codeHash,
            attempts: 0,
            lastSentAt: now,
            expiresAt,
          },
          update: {
            fullName: validatedInput.fullName,
            passwordHash,
            role: resolvedRole,
            inviteCode: normalizedInviteCode,
            codeHash,
            attempts: 0,
            lastSentAt: now,
            expiresAt,
          },
        });

        return {
          staged: upsertedStaged,
          rawCode: generatedCode,
          retryAfterSeconds: OTP_COOLDOWN_SECONDS,
          issued: true,
        };
      },
    );

    if (issued && rawCode) {
      await this.dispatchEmail({
        to: staged.email,
        templateKey: 'VERIFICATION_CODE',
        variables: { fullName: staged.fullName, code: rawCode },
      });
    }

    const sanitizedStagedUser = AuthMapper.toUserResponseDto({
      id: staged.id,
      email: staged.email,
      fullName: staged.fullName,
      role: staged.role,
      emailVerified: false,
      createdAt: staged.createdAt || now,
    });

    return {
      message: 'Account created. Please check your email for the 6-digit verification code.',
      user: sanitizedStagedUser,
      accessToken: '',
      requiresVerification: true,
      retryAfterSeconds,
    };
  }

  async login(dto: LoginDto, clientIp?: string): Promise<AuthResponseDto> {
    await this.verifyTurnstileToken(dto.cfTurnstileToken, dto.email, clientIp, 'login');

    const validatedInput = AuthMapper.toLoginInput(dto);

    const user = await this.prisma.user.findUnique({
      where: { email: validatedInput.email },
    });

    if (!user) {
      // Edge Case 7: Smart Login Handoff for active Staged Registrations
      if (typeof (this.prisma as any)?.stagedRegistration?.findUnique === 'function') {
        const staged = await (this.prisma as any).stagedRegistration.findUnique({
          where: { email: validatedInput.email },
        });

        if (staged && new Date(staged.expiresAt) > new Date()) {
          const stagedMatch = await this.verifyPassword(
            validatedInput.password,
            staged.passwordHash,
          );
          if (!stagedMatch) {
            throw new UnauthorizedException('Invalid email or password');
          }

          const now = new Date();
          const elapsedMs = now.getTime() - new Date(staged.lastSentAt).getTime();
          const cooldownMs = OTP_COOLDOWN_SECONDS * 1000;
          let retryAfterSeconds = OTP_COOLDOWN_SECONDS;

          if (elapsedMs >= cooldownMs && typeof (this.prisma as any).stagedRegistration.update === 'function') {
            const rawCode = String(randomInt(100000, 1000000));
            const codeHash = this.computeOtpHash(
              rawCode,
              staged.email,
              'EMAIL_VERIFICATION',
            );
            await (this.prisma as any).stagedRegistration.update({
              where: { email: staged.email },
              data: {
                codeHash,
                attempts: 0,
                lastSentAt: now,
                expiresAt: new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000),
              },
            });
            await this.dispatchEmail({
              to: staged.email,
              templateKey: 'VERIFICATION_CODE',
              variables: { fullName: staged.fullName, code: rawCode },
            });
          } else {
            retryAfterSeconds = Math.max(
              1,
              Math.ceil((cooldownMs - elapsedMs) / 1000),
            );
          }

          return {
            accessToken: '',
            user: AuthMapper.toUserResponseDto({
              id: staged.id,
              email: staged.email,
              fullName: staged.fullName,
              role: staged.role,
              emailVerified: false,
              createdAt: staged.createdAt || now,
            }),
            message: 'Please verify your email address to continue.',
            requiresVerification: true,
            retryAfterSeconds,
          };
        }
      }

      this.dummyPasswordHash ??= await this.hashPassword(
        randomBytes(32).toString('hex'),
      );
      await this.verifyPassword(validatedInput.password, this.dummyPasswordHash);
      throw new UnauthorizedException('Invalid email or password');
    }

    const isMatch = await this.verifyPassword(validatedInput.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const sanitizedUser = AuthMapper.toUserResponseDto(user);
    const isDemo = this.isDemoAccount(user.email, user);

    // Unverified user login gate (except demo accounts)
    if (!user.emailVerified && !isDemo) {
      const otp = await this.issueOrReuseOtpToken(
        user.id,
        user.email,
        'EMAIL_VERIFICATION',
        { strictCooldownThrow: false },
      );

      if (otp.issued && otp.rawCode) {
        await this.dispatchEmail({
          to: user.email,
          templateKey: 'VERIFICATION_CODE',
          variables: { fullName: user.fullName, code: otp.rawCode },
          userId: user.id,
        });
      }

      return {
        accessToken: '',
        user: sanitizedUser,
        message: 'Please verify your email address to continue.',
        requiresVerification: true,
        retryAfterSeconds: otp.retryAfterSeconds,
      };
    }

    const accessToken = this.generateAuthToken(
      sanitizedUser.id,
      sanitizedUser.email,
      sanitizedUser.role,
    );
    const { rawToken } = await this.generateRefreshToken(sanitizedUser.id);

    return {
      accessToken,
      user: sanitizedUser,
      message: 'Authenticated successfully',
      refreshToken: rawToken,
      requiresVerification: false,
    };
  }

  /**
   * Passwordless demo persona login for showcase evaluators.
   * Disabled when DEMO_MODE=false and restricted strictly to authorized demo accounts.
   */
  async demoLogin(email: string, clientIp?: string): Promise<AuthResponseDto> {
    if (!isDemoModeEnabled()) {
      throw new ForbiddenException('Interactive demo mode is disabled');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || user.isDemo !== true) {
      throw new ForbiddenException('Account is not an authorized demo persona');
    }

    const sanitizedUser = AuthMapper.toUserResponseDto(user);
    const accessToken = this.generateAuthToken(
      sanitizedUser.id,
      sanitizedUser.email,
      sanitizedUser.role,
    );
    const { rawToken } = await this.generateRefreshToken(sanitizedUser.id);

    if (this.auditService) {
      await this.auditService
        .recordEntry({
          actorId: user.id,
          actorEmail: user.email,
          actorRole: user.role as 'ADMIN' | 'AGENT' | 'CUSTOMER',
          action: 'USER_DEMO_SWITCH',
          entityType: 'USER',
          entityId: user.id,
          summary: `Switched active showcase persona to ${user.fullName}`,
          ip: clientIp || null,
        })
        .catch(() => {});
    }

    return {
      accessToken,
      user: sanitizedUser,
      message: 'Switched demo persona successfully',
      refreshToken: rawToken,
      requiresVerification: false,
    };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<AuthResponseDto> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const now = new Date();

    // Path 1: Check StagedRegistration (Pattern 2 Deferred Creation)
    if (typeof (this.prisma as any)?.stagedRegistration?.findUnique === 'function') {
      const stagedCheck = await (this.prisma as any).stagedRegistration.findUnique({
        where: { email: normalizedEmail },
      });

      if (stagedCheck) {
        const { createdUser, rawToken } = await this.runInTx(async (tx) => {
          const staged = await tx.stagedRegistration.findUnique({
            where: { email: normalizedEmail },
          });

          if (!staged || new Date(staged.expiresAt) < now) {
            throw new BadRequestException(
              'Verification code has expired or is invalid. Please request a new code.',
            );
          }

          if (staged.attempts >= 5) {
            throw new BadRequestException(
              'Too many invalid verification attempts. Please request a new code.',
            );
          }

          const isMatch = this.matchesOtpHash(
            dto.code,
            staged.codeHash,
            normalizedEmail,
            'EMAIL_VERIFICATION',
          );

          if (!isMatch) {
            const updated = await tx.stagedRegistration.updateMany({
              where: { id: staged.id, attempts: { lt: 5 } },
              data: { attempts: { increment: 1 } },
            });
            if (updated.count === 0) {
              throw new BadRequestException(
                'Too many invalid verification attempts. Please request a new code.',
              );
            }
            throw new BadRequestException('Invalid 6-digit verification code.');
          }

          // Atomic consumption lock on staged registration
          const delRes = await tx.stagedRegistration.deleteMany({
            where: { id: staged.id },
          });
          if (delRes.count === 0) {
            throw new BadRequestException('Verification code already used or expired.');
          }

          // Edge Cases 3 & 4: Deferred Invite Redemption inside atomic transaction
          if (staged.inviteCode) {
            const invite = await tx.invite.findUnique({
              where: { code: staged.inviteCode },
            });
            if (!invite || invite.accepted || now > new Date(invite.expiresAt)) {
              throw new BadRequestException(
                'This staff invitation code is no longer valid or has already been redeemed.',
              );
            }
            if (typeof tx.invite.updateMany === 'function') {
              const claimRes = await tx.invite.updateMany({
                where: { id: invite.id, accepted: false },
                data: { accepted: true, acceptedAt: now },
              });
              if (claimRes.count === 0) {
                throw new BadRequestException(
                  'This staff invitation code has already been redeemed.',
                );
              }
            } else {
              await tx.invite.update({
                where: { id: invite.id },
                data: { accepted: true, acceptedAt: now },
              });
            }
          }

          // Edge Case 2: In-flight admin provisioning collision check
          const existingUser = await tx.user.findUnique({
            where: { email: normalizedEmail },
          });

          const provisionedUser = existingUser
            ? await tx.user.update({
                where: { id: existingUser.id },
                data: { emailVerified: true, emailVerifiedAt: now },
              })
            : await tx.user.create({
                data: {
                  email: staged.email,
                  fullName: staged.fullName,
                  passwordHash: staged.passwordHash,
                  role: staged.role,
                  emailVerified: true,
                  emailVerifiedAt: now,
                },
              });

          await this.auditService.record(tx, {
            actorId: provisionedUser.id,
            actorEmail: provisionedUser.email,
            actorRole: provisionedUser.role as any,
            action: 'AUTH_EMAIL_VERIFIED',
            entityType: 'AUTH',
            entityId: provisionedUser.id,
            summary: `Account created and email verified for ${provisionedUser.email}`,
            changes: {
              emailVerified: { from: false, to: true },
              role: { from: null, to: provisionedUser.role },
            },
          });

          const { rawToken } = await this.generateRefreshToken(
            provisionedUser.id,
            undefined,
            tx,
          );
          return { createdUser: provisionedUser, rawToken };
        });

        const sanitizedUser = AuthMapper.toUserResponseDto(createdUser);
        const accessToken = this.generateAuthToken(
          sanitizedUser.id,
          sanitizedUser.email,
          sanitizedUser.role,
        );

        return {
          accessToken,
          user: sanitizedUser,
          message: 'Email verified successfully.',
          refreshToken: rawToken,
          requiresVerification: false,
        };
      }
    }

    // Path 2: Fallback for existing User rows
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      throw new BadRequestException('User not found.');
    }

    if (user.emailVerified) {
      const sanitizedUser = AuthMapper.toUserResponseDto(user);
      const accessToken = this.generateAuthToken(
        sanitizedUser.id,
        sanitizedUser.email,
        sanitizedUser.role,
      );
      const { rawToken } = await this.generateRefreshToken(sanitizedUser.id);
      return {
        accessToken,
        user: sanitizedUser,
        message: 'Email already verified.',
        refreshToken: rawToken,
        requiresVerification: false,
      };
    }

    const { updatedUser, rawToken } = await this.runInTx(async (tx) => {
      const tokenRecord = await tx.verificationToken.findFirst({
        where: {
          userId: user.id,
          purpose: 'EMAIL_VERIFICATION',
          usedAt: null,
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!tokenRecord || tokenRecord.expiresAt < now) {
        throw new BadRequestException(
          'Verification code has expired or is invalid. Please request a new code.',
        );
      }

      if (tokenRecord.attempts >= 5) {
        throw new BadRequestException(
          'Too many invalid verification attempts. Please request a new code.',
        );
      }

      const isMatch = this.matchesOtpHash(
        dto.code,
        tokenRecord.codeHash,
        normalizedEmail,
        'EMAIL_VERIFICATION',
      );

      if (!isMatch) {
        const updated = await tx.verificationToken.updateMany({
          where: { id: tokenRecord.id, usedAt: null, attempts: { lt: 5 } },
          data: { attempts: { increment: 1 } },
        });
        if (updated.count === 0) {
          throw new BadRequestException(
            'Too many invalid verification attempts. Please request a new code.',
          );
        }
        throw new BadRequestException('Invalid 6-digit verification code.');
      }

      const markRes = await tx.verificationToken.updateMany({
        where: { id: tokenRecord.id, usedAt: null },
        data: { usedAt: now },
      });
      if (markRes.count === 0) {
        throw new BadRequestException('Verification code already used or expired.');
      }

      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerified: true,
          emailVerifiedAt: now,
        },
      });

      await tx.verificationToken.deleteMany({
        where: { userId: user.id, purpose: 'EMAIL_VERIFICATION' },
      });

      await this.auditService.record(tx, {
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role as any,
        action: 'AUTH_EMAIL_VERIFIED',
        entityType: 'AUTH',
        entityId: user.id,
        summary: `Email address verified for ${user.email}`,
        changes: { emailVerified: { from: false, to: true } },
      });

      const { rawToken } = await this.generateRefreshToken(
        updatedUser.id,
        undefined,
        tx,
      );
      return { updatedUser, rawToken };
    });

    const sanitizedUser = AuthMapper.toUserResponseDto(updatedUser);
    const accessToken = this.generateAuthToken(
      sanitizedUser.id,
      sanitizedUser.email,
      sanitizedUser.role,
    );

    return {
      accessToken,
      user: sanitizedUser,
      message: 'Email verified successfully.',
      refreshToken: rawToken,
      requiresVerification: false,
    };
  }

  async resendVerification(
    dto: ResendVerificationDto,
  ): Promise<{ message: string; retryAfterSeconds: number }> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const now = new Date();

    if (typeof (this.prisma as any)?.stagedRegistration?.findUnique === 'function') {
      const staged = await (this.prisma as any).stagedRegistration.findUnique({
        where: { email: normalizedEmail },
      });

      if (staged) {
        const elapsedMs = now.getTime() - new Date(staged.lastSentAt).getTime();
        const cooldownMs = OTP_COOLDOWN_SECONDS * 1000;

        if (elapsedMs < cooldownMs) {
          const remainingSeconds = Math.max(
            1,
            Math.ceil((cooldownMs - elapsedMs) / 1000),
          );
          throw new BadRequestException(
            `Please wait ${remainingSeconds} seconds before requesting a new code.`,
          );
        }

        const rawCode = String(randomInt(100000, 1000000));
        const codeHash = this.computeOtpHash(
          rawCode,
          normalizedEmail,
          'EMAIL_VERIFICATION',
        );

        await (this.prisma as any).stagedRegistration.update({
          where: { email: normalizedEmail },
          data: {
            codeHash,
            attempts: 0,
            lastSentAt: now,
            expiresAt: new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000),
          },
        });

        await this.dispatchEmail({
          to: staged.email,
          templateKey: 'VERIFICATION_CODE',
          variables: { fullName: staged.fullName, code: rawCode },
        });

        return {
          message: 'A new 6-digit verification code has been sent to your email.',
          retryAfterSeconds: OTP_COOLDOWN_SECONDS,
        };
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || user.emailVerified) {
      return {
        message: 'If that email is registered and unverified, a new 6-digit verification code has been sent.',
        retryAfterSeconds: OTP_COOLDOWN_SECONDS,
      };
    }

    const otp = await this.issueOrReuseOtpToken(
      user.id,
      user.email,
      'EMAIL_VERIFICATION',
      { strictCooldownThrow: true },
    );

    if (otp.issued && otp.rawCode) {
      await this.dispatchEmail({
        to: user.email,
        templateKey: 'VERIFICATION_CODE',
        variables: { fullName: user.fullName, code: otp.rawCode },
        userId: user.id,
      });
    }

    return {
      message: 'A new 6-digit verification code has been sent to your email.',
      retryAfterSeconds: otp.retryAfterSeconds,
    };
  }

  async forgotPassword(
    dto: ForgotPasswordDto,
    clientIp?: string,
  ): Promise<{ message: string; retryAfterSeconds: number }> {
    await this.verifyTurnstileToken(dto.cfTurnstileToken, dto.email, clientIp, 'forgot-password');

    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (user && !this.isDemoAccount(user.email, user)) {
      const otp = await this.issueOrReuseOtpToken(
        user.id,
        user.email,
        'PASSWORD_RESET',
        { strictCooldownThrow: false },
      );

      if (otp.issued && otp.rawCode) {
        await this.dispatchEmail({
          to: user.email,
          templateKey: 'PASSWORD_RESET',
          variables: { fullName: user.fullName, code: otp.rawCode },
          userId: user.id,
        });
      }
    }

    // Always non-enumerating generic response
    return {
      message: 'If an account is registered with that email, a 6-digit password reset code has been sent.',
      retryAfterSeconds: OTP_COOLDOWN_SECONDS,
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || this.isDemoAccount(user.email, user)) {
      throw new BadRequestException('Invalid or expired password reset request.');
    }

    const now = new Date();

    await this.runInTx(async (tx) => {
      const tokenRecord = await tx.verificationToken.findFirst({
        where: {
          userId: user.id,
          purpose: 'PASSWORD_RESET',
          usedAt: null,
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!tokenRecord || tokenRecord.expiresAt < now) {
        throw new BadRequestException(
          'Password reset code has expired or is invalid. Please request a new code.',
        );
      }

      if (tokenRecord.attempts >= 5) {
        throw new BadRequestException(
          'Too many invalid reset attempts. Please request a new password reset code.',
        );
      }

      const isMatch = this.matchesOtpHash(
        dto.code,
        tokenRecord.codeHash,
        normalizedEmail,
        'PASSWORD_RESET',
      );

      if (!isMatch) {
        const updated = await tx.verificationToken.updateMany({
          where: { id: tokenRecord.id, usedAt: null, attempts: { lt: 5 } },
          data: { attempts: { increment: 1 } },
        });
        if (updated.count === 0) {
          throw new BadRequestException(
            'Too many invalid reset attempts. Please request a new password reset code.',
          );
        }
        throw new BadRequestException('Invalid 6-digit reset code.');
      }

      const markRes = await tx.verificationToken.updateMany({
        where: { id: tokenRecord.id, usedAt: null },
        data: { usedAt: now },
      });
      if (markRes.count === 0) {
        throw new BadRequestException('Password reset code already used or expired.');
      }

      const passwordHash = await this.hashPassword(dto.newPassword);

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          emailVerified: true,
          emailVerifiedAt: user.emailVerifiedAt || now,
        },
      });

      // Revoke all active refresh token families for security
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      // Clean up reset tokens
      await tx.verificationToken.deleteMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET' },
      });

      await this.auditService.record(tx, {
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role as any,
        action: 'AUTH_PASSWORD_RESET',
        entityType: 'AUTH',
        entityId: user.id,
        summary: `Password reset completed for ${user.email}`,
        changes: { sessionsRevoked: { from: false, to: true } },
      });
    });

    return {
      message: 'Password reset successfully. You can now sign in with your new password.',
    };
  }

  /**
   * Initiates a profile email change request with 6-digit OTP verification.
   */
  async requestEmailChange(
    userId: string,
    dto: RequestEmailChangeDto,
  ): Promise<SecurityActionResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User account not found');
    }

    if (this.isDemoAccount(user.email, user)) {
      throw new ForbiddenException(
        'Demonstration accounts are read-only and cannot change their email address.',
      );
    }

    const isPasswordValid = await bcrypt.compare(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('Current password does not match');
    }

    const normalizedNewEmail = dto.newEmail.toLowerCase().trim();
    if (normalizedNewEmail === user.email.toLowerCase().trim()) {
      throw new BadRequestException(
        'New email address must be different from current email address.',
      );
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email: normalizedNewEmail },
    });
    if (existingUser) {
      throw new ConflictException(
        'An account with this email address already exists.',
      );
    }

    // Guard against another concurrent account claiming the same pending email
    const conflictPending = await this.prisma.user.findFirst({
      where: {
        pendingEmail: normalizedNewEmail,
        id: { not: user.id },
      },
    });
    if (conflictPending) {
      throw new ConflictException(
        'Another account has an active email change request for this address.',
      );
    }

    if (typeof (this.prisma as any)?.stagedRegistration?.findUnique === 'function') {
      const staged = await (this.prisma as any).stagedRegistration.findUnique({
        where: { email: normalizedNewEmail },
      });
      if (staged) {
        throw new ConflictException(
          'An account registration with this email is currently pending verification.',
        );
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { pendingEmail: normalizedNewEmail },
    });

    const otpResult = await this.issueOrReuseOtpToken(
      user.id,
      normalizedNewEmail,
      'EMAIL_CHANGE',
      { strictCooldownThrow: true },
    );

    if (otpResult.rawCode) {
      await this.dispatchEmail({
        to: normalizedNewEmail,
        templateKey: 'VERIFICATION_CODE',
        variables: {
          fullName: user.fullName,
          code: otpResult.rawCode,
          expiresInMinutes: OTP_TTL_MINUTES,
        },
        userId: user.id,
      });
    }

    await this.auditService.record(this.prisma, {
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role as any,
      action: 'AUTH_EMAIL_CHANGE_REQUESTED',
      entityType: 'AUTH',
      entityId: user.id,
      summary: `Email change requested to ${normalizedNewEmail}`,
      changes: { pendingEmail: { from: user.pendingEmail, to: normalizedNewEmail } },
    });

    return {
      message: 'Verification code sent to your new email address.',
      retryAfterSeconds: otpResult.retryAfterSeconds,
    };
  }

  /**
   * Verifies the 6-digit OTP sent to the pending email and atomically switches the email address.
   * Hardened against race conditions, replay attacks, and brute-force attempts.
   */
  async verifyEmailChange(
    userId: string,
    dto: VerifyEmailChangeDto,
  ): Promise<AuthResponseDto> {
    const { updatedUser, rawToken } = await this.runInTx(async (tx) => {
      // Reload user inside interactive transaction to guard against concurrent mutations
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new NotFoundException('User account not found');
      }

      if (this.isDemoAccount(user.email, user)) {
        throw new ForbiddenException(
          'Demonstration accounts are read-only and cannot change their email address.',
        );
      }

      if (!user.pendingEmail) {
        throw new BadRequestException(
          'No pending email change found. Please submit an email change request first.',
        );
      }

      const pendingEmail = user.pendingEmail.toLowerCase().trim();
      const now = new Date();

      const latestToken = await tx.verificationToken.findFirst({
        where: {
          userId: user.id,
          purpose: 'EMAIL_CHANGE',
          usedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!latestToken) {
        throw new BadRequestException('Invalid or expired verification code');
      }

      // Brute-force protection: lock out after 5 invalid attempts
      if (latestToken.attempts >= 5) {
        throw new BadRequestException(
          'Too many invalid verification attempts. Please request a new code.',
        );
      }

      const isMatch = this.matchesOtpHash(
        dto.code,
        latestToken.codeHash,
        pendingEmail,
        'EMAIL_CHANGE',
      );

      if (!isMatch) {
        await tx.verificationToken.updateMany({
          where: { id: latestToken.id, usedAt: null, attempts: { lt: 5 } },
          data: { attempts: { increment: 1 } },
        });
        throw new BadRequestException('Invalid 6-digit verification code.');
      }

      // Concurrency & Replay Barrier: atomically consume the token in transaction
      const consumed = await tx.verificationToken.updateMany({
        where: { id: latestToken.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      if (consumed.count === 0) {
        throw new BadRequestException('Verification code already used or expired.');
      }

      const conflict = await tx.user.findUnique({
        where: { email: pendingEmail },
      });
      if (conflict && conflict.id !== user.id) {
        throw new ConflictException(
          'Email address is already in use by another user.',
        );
      }

      const updated = await tx.user.update({
        where: { id: user.id },
        data: {
          email: pendingEmail,
          pendingEmail: null,
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
      });

      // Prune all pending email change tokens for this user
      await tx.verificationToken.deleteMany({
        where: { userId: user.id, purpose: 'EMAIL_CHANGE' },
      });

      await this.auditService.record(tx, {
        actorId: user.id,
        actorEmail: updated.email,
        actorRole: user.role as any,
        action: 'AUTH_EMAIL_CHANGED',
        entityType: 'AUTH',
        entityId: user.id,
        summary: `Email changed from ${user.email} to ${updated.email}`,
        changes: { email: { from: user.email, to: updated.email } },
      });

      const { rawToken } = await this.generateRefreshToken(
        updated.id,
        undefined,
        tx,
      );

      return { updatedUser: updated, rawToken };
    });

    const sanitizedUser = AuthMapper.toUserResponseDto(updatedUser);
    const accessToken = this.generateAuthToken(
      sanitizedUser.id,
      sanitizedUser.email,
      sanitizedUser.role,
    );

    return {
      accessToken,
      user: sanitizedUser,
      refreshToken: rawToken,
      message: 'Email address updated successfully.',
      requiresVerification: false,
    };
  }

  /**
   * Cancels a pending profile email change and emits an audit event.
   */
  async cancelEmailChange(userId: string): Promise<SecurityActionResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User account not found');
    }

    if (this.isDemoAccount(user.email, user)) {
      throw new ForbiddenException(
        'Demonstration accounts cannot modify email change settings.',
      );
    }

    if (!user.pendingEmail) {
      return {
        message: 'No pending email change to cancel.',
      };
    }

    const previousPending = user.pendingEmail;
    await this.runInTx(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { pendingEmail: null },
      });

      await tx.verificationToken.deleteMany({
        where: { userId: user.id, purpose: 'EMAIL_CHANGE' },
      });

      await this.auditService.record(tx, {
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role as any,
        action: 'AUTH_EMAIL_CHANGE_CANCELLED',
        entityType: 'AUTH',
        entityId: user.id,
        summary: `Pending email change to ${previousPending} cancelled`,
        changes: { pendingEmail: { from: previousPending, to: null } },
      });
    });

    return {
      message: 'Pending email change cancelled.',
    };
  }

  /**
   * Initiates a profile password change request by sending a 6-digit OTP to current email.
   */
  async requestPasswordChange(userId: string): Promise<SecurityActionResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User account not found');
    }

    if (this.isDemoAccount(user.email, user)) {
      throw new ForbiddenException(
        'Demonstration accounts are read-only and cannot change password.',
      );
    }

    const otpResult = await this.issueOrReuseOtpToken(
      user.id,
      user.email,
      'PASSWORD_RESET',
      { strictCooldownThrow: true },
    );

    if (otpResult.rawCode) {
      await this.dispatchEmail({
        to: user.email,
        templateKey: 'PASSWORD_RESET',
        variables: {
          fullName: user.fullName,
          code: otpResult.rawCode,
          expiresInMinutes: OTP_TTL_MINUTES,
        },
        userId: user.id,
      });
    }

    await this.auditService.record(this.prisma, {
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role as any,
      action: 'AUTH_PASSWORD_CHANGE_REQUESTED',
      entityType: 'AUTH',
      entityId: user.id,
      summary: `Authenticated password change code requested for ${user.email}`,
    });

    return {
      message: 'Verification code sent to your email address.',
      retryAfterSeconds: otpResult.retryAfterSeconds,
    };
  }

  /**
   * Verifies the 6-digit OTP and updates the user's password while keeping active session valid.
   * Enforces brute-force limits, single-use token consumption, and password-difference validation.
   */
  async verifyPasswordChange(
    userId: string,
    dto: VerifyPasswordChangeDto,
  ): Promise<AuthResponseDto> {
    const { updatedUser, rawToken } = await this.runInTx(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new NotFoundException('User account not found');
      }

      if (this.isDemoAccount(user.email, user)) {
        throw new ForbiddenException(
          'Demonstration accounts are read-only and cannot change password.',
        );
      }

      const now = new Date();
      const latestToken = await tx.verificationToken.findFirst({
        where: {
          userId: user.id,
          purpose: 'PASSWORD_RESET',
          usedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!latestToken) {
        throw new BadRequestException('Invalid or expired verification code');
      }

      if (latestToken.attempts >= 5) {
        throw new BadRequestException(
          'Too many invalid reset attempts. Please request a new password reset code.',
        );
      }

      const isMatch = this.matchesOtpHash(
        dto.code,
        latestToken.codeHash,
        user.email,
        'PASSWORD_RESET',
      );

      if (!isMatch) {
        await tx.verificationToken.updateMany({
          where: { id: latestToken.id, usedAt: null, attempts: { lt: 5 } },
          data: { attempts: { increment: 1 } },
        });
        throw new BadRequestException('Invalid 6-digit verification code.');
      }

      // Check if new password is identical to current password
      const isSamePassword = await bcrypt.compare(
        dto.newPassword,
        user.passwordHash,
      );
      if (isSamePassword) {
        throw new BadRequestException(
          'New password must be different from your current password.',
        );
      }

      // Concurrency & Replay Barrier: atomically consume the token
      const consumed = await tx.verificationToken.updateMany({
        where: { id: latestToken.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      if (consumed.count === 0) {
        throw new BadRequestException('Verification code already used or expired.');
      }

      const newPasswordHash = await bcrypt.hash(dto.newPassword, 12);

      const updated = await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newPasswordHash,
          pendingEmail: null, // Cancel any pending unverified email change upon password change
        },
      });

      // Invalidate all tokens for this user
      await tx.verificationToken.deleteMany({
        where: { userId: user.id },
      });

      // Revoke prior refresh sessions
      await tx.refreshToken.deleteMany({
        where: { userId: user.id },
      });

      // Issue fresh refresh session for the current authenticated client
      const { rawToken } = await this.generateRefreshToken(
        user.id,
        undefined,
        tx,
      );

      await this.auditService.record(tx, {
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role as any,
        action: 'AUTH_PASSWORD_CHANGED',
        entityType: 'AUTH',
        entityId: user.id,
        summary: `Password changed successfully for ${user.email}`,
        changes: { password: { from: '***', to: '***' } },
      });

      return { updatedUser: updated, rawToken };
    });

    const sanitizedUser = AuthMapper.toUserResponseDto(updatedUser);
    const accessToken = this.generateAuthToken(
      sanitizedUser.id,
      sanitizedUser.email,
      sanitizedUser.role,
    );

    return {
      accessToken,
      user: sanitizedUser,
      refreshToken: rawToken,
      message: 'Password changed successfully.',
      requiresVerification: false,
    };
  }

  /**
   * Generates a new staff invitation with an expiration date and unique claim code.
   */
  async createInvite(
    dto: CreateInviteDto,
    actor?: { id: string; role: string; email: string },
  ) {
    if (isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'Staff invitations are disabled in Demo Mode. Please use the pre-configured showcase personas.',
      );
    }

    if (!actor || actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can issue staff invitations');
    }

    const code = `inv_${randomBytes(12).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const creatorId = actor.id;

    const invite = await this.prisma.invite.create({
      data: {
        email: dto.email.toLowerCase().trim(),
        role: dto.role,
        code,
        createdById: creatorId,
        expiresAt,
      },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    // Automated dispatch of invitation link via email
    await this.dispatchEmail({
      to: invite.email,
      templateKey: 'STAFF_INVITE',
      variables: {
        role: invite.role,
        inviteCode: invite.code,
        invitedBy: invite.createdBy?.fullName || actor.email,
      },
    });

    await this.auditService.record(this.prisma, {
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: 'ADMIN',
      action: 'USER_INVITED',
      entityType: 'INVITE',
      entityId: invite.id,
      summary: `Staff invitation issued to ${invite.email} (${invite.role})`,
      changes: {
        email: { from: null, to: invite.email },
        role: { from: null, to: invite.role },
      },
    });

    return {
      id: invite.id,
      email: invite.email,
      role: invite.role,
      code: invite.code,
      accepted: invite.accepted,
      acceptedAt: invite.acceptedAt ? invite.acceptedAt.toISOString() : null,
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt.toISOString(),
      createdById: invite.createdById,
      createdBy: invite.createdBy,
    };
  }

  /**
   * Resends an active invitation link to the recipient via email.
   */
  async resendInvite(
    inviteId: string,
    actor?: { id: string; role: string; email: string },
  ) {
    if (isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'Staff invitation actions are disabled in Demo Mode.',
      );
    }
    if (!actor || actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can resend staff invitations');
    }

    const invite = await this.prisma.invite.findUnique({
      where: { id: inviteId },
      include: {
        createdBy: { select: { fullName: true } },
      },
    });

    if (!invite) {
      throw new NotFoundException(`Invitation "${inviteId}" not found`);
    }

    if (invite.accepted) {
      throw new BadRequestException('This invitation has already been redeemed');
    }

    if (new Date() > new Date(invite.expiresAt)) {
      throw new BadRequestException('This invitation has expired. Please create a new invitation.');
    }

    await this.dispatchEmail({
      to: invite.email,
      templateKey: 'STAFF_INVITE',
      variables: {
        role: invite.role,
        inviteCode: invite.code,
        invitedBy: invite.createdBy?.fullName || actor.email,
      },
    });

    await this.auditService.record(this.prisma, {
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: 'ADMIN',
      action: 'INVITE_RESENT',
      entityType: 'INVITE',
      entityId: invite.id,
      summary: `Staff invitation email resent to ${invite.email} (${invite.role})`,
    });

    return { message: `Invitation email resent to ${invite.email}` };
  }

  /**
   * Lists all issued staff invitations ordered by creation date.
   */
  async listInvites(actor?: { id: string; role: string }) {
    if (actor && actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can view staff invitations');
    }

    const invites = await this.prisma.invite.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    return invites.map((invite) => this.mapInviteRecord(invite));
  }

  async listInvitesPaginated(
    actor?: { id: string; role: string },
    params?: { page?: unknown; limit?: unknown },
  ) {
    if (actor && actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can view staff invitations');
    }

    const { page, limit, skip } = normalizePaginationParams(
      params?.page,
      params?.limit,
    );

    const [invites, total] = await Promise.all([
      this.prisma.invite.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          createdBy: {
            select: { id: true, fullName: true, email: true },
          },
        },
      }),
      this.prisma.invite.count(),
    ]);

    return buildPaginatedResult(
      invites.map((invite) => this.mapInviteRecord(invite)),
      total,
      page,
      limit,
    );
  }

  private mapInviteRecord(invite: any) {
    return {
      id: invite.id,
      email: invite.email,
      role: invite.role,
      code: invite.code,
      accepted: invite.accepted,
      acceptedAt: invite.acceptedAt ? invite.acceptedAt.toISOString() : null,
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt.toISOString(),
      createdById: invite.createdById,
      createdBy: invite.createdBy,
    };
  }

  /**
   * Revokes an existing invitation by ID.
   */
  async revokeInvite(inviteId: string, actor?: { id: string; role: string; email: string }) {
    if (isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'Staff invitation actions are disabled in Demo Mode.',
      );
    }
    if (actor && actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can revoke staff invitations');
    }

    const existing = await this.prisma.invite.findUnique({
      where: { id: inviteId },
    });
    if (!existing) {
      throw new NotFoundException(`Invitation "${inviteId}" not found`);
    }

    await this.prisma.invite.delete({ where: { id: inviteId } });

    if (actor) {
      await this.auditService.record(this.prisma, {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: 'ADMIN',
        action: 'INVITE_REVOKED',
        entityType: 'INVITE',
        entityId: inviteId,
        summary: `Staff invitation revoked for ${existing.email} (${existing.role})`,
      });
    }

    return { message: 'Invitation revoked successfully' };
  }

  /**
   * Public check to verify an invitation code before completing registration.
   * Graceful unverified invite re-entry: If invite was redeemed but user is unverified,
   * signals pendingVerification so the frontend navigates straight to OTP.
   */
  async verifyInviteCode(code: string) {
    if (!code || !code.trim()) {
      return { valid: false, message: 'Invitation code required' };
    }

    const invite = await this.prisma.invite.findUnique({
      where: { code: code.trim() },
      include: {
        createdBy: { select: { fullName: true } },
      },
    });

    if (!invite) {
      return { valid: false, message: 'Invalid invitation code' };
    }

    if (invite.accepted) {
      // Graceful unverified invite re-entry check
      const user = await this.prisma.user.findUnique({
        where: { email: invite.email.toLowerCase().trim() },
      });

      if (user && !user.emailVerified) {
        return {
          valid: false,
          pendingVerification: true,
          email: invite.email,
          role: invite.role,
          message: 'Account created. Please verify the 6-digit code sent to your email.',
        };
      }

      return { valid: false, message: 'This invitation has already been redeemed' };
    }

    if (new Date() > new Date(invite.expiresAt)) {
      return { valid: false, message: 'This invitation has expired' };
    }

    return {
      valid: true,
      email: invite.email,
      role: invite.role,
      invitedBy: invite.createdBy?.fullName || 'Administrator',
    };
  }

  /**
   * Allows an administrator to directly create a staff account without an email invitation.
   */
  async adminCreateUser(
    dto: AdminCreateUserDto,
    actor?: { id: string; role: string; email: string },
  ) {
    if (isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'Staff provisioning is disabled in Demo Mode. Please use the pre-configured showcase personas.',
      );
    }

    if (actor && actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can directly provision staff accounts');
    }

    const normalizedEmail = dto.email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await this.hashPassword(dto.password);
    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        fullName: dto.fullName.trim(),
        passwordHash,
        role: dto.role,
        emailVerified: false,
      },
    });

    // Send verification code to the provisioned staff member
    const otp = await this.issueOrReuseOtpToken(
      user.id,
      user.email,
      'EMAIL_VERIFICATION',
      { strictCooldownThrow: false },
    );

    if (otp.issued && otp.rawCode) {
      await this.dispatchEmail({
        to: user.email,
        templateKey: 'VERIFICATION_CODE',
        variables: { fullName: user.fullName, code: otp.rawCode },
        userId: user.id,
      });
    }

    if (actor) {
      await this.auditService.record(this.prisma, {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: 'ADMIN',
        action: 'USER_CREATED',
        entityType: 'USER',
        entityId: user.id,
        summary: `User account provisioned for ${user.email} (${user.role})`,
        changes: {
          email: { from: null, to: user.email },
          role: { from: null, to: user.role },
        },
      });
    }

    return AuthMapper.toUserResponseDto(user);
  }

  async generateRefreshToken(
    userId: string,
    familyId?: string,
    tx?: any,
  ): Promise<{ rawToken: string; tokenRecord: any }> {
    const rawToken = `${REFRESH_TOKEN_PREFIX}${randomBytes(32).toString('hex')}`;
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const resolvedFamilyId = familyId || randomUUID();
    const client = tx || this.prisma;

    let tokenRecord: any;
    if (typeof client?.refreshToken?.create === 'function') {
      tokenRecord = await client.refreshToken.create({
        data: {
          tokenHash,
          familyId: resolvedFamilyId,
          userId,
          expiresAt,
        },
      });
    } else {
      tokenRecord = {
        id: 'mock-rt-id',
        tokenHash,
        familyId: resolvedFamilyId,
        userId,
        expiresAt,
      };
    }

    return { rawToken, tokenRecord };
  }

  async refreshSession(rawRefreshToken: string): Promise<{
    accessToken: string;
    user: UserResponseDto;
    refreshToken: string;
  }> {
    if (!rawRefreshToken || !rawRefreshToken.trim()) {
      throw new UnauthorizedException('Refresh token missing');
    }

    const tokenHash = createHash('sha256').update(rawRefreshToken.trim()).digest('hex');

    return this.runInTx(async (tx) => {
      const tokenRecord = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (!tokenRecord) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }

      const now = new Date();
      if (tokenRecord.revokedAt !== null) {
        const elapsedSinceRevoke = now.getTime() - new Date(tokenRecord.revokedAt).getTime();
        if (tokenRecord.replacedById && elapsedSinceRevoke <= REFRESH_ROTATION_GRACE_MS) {
          const replacement = await tx.refreshToken.findUnique({
            where: { id: tokenRecord.replacedById },
            include: { user: true },
          });

          if (replacement && replacement.revokedAt === null && new Date(replacement.expiresAt) > now) {
            const sanitizedReplacementUser = AuthMapper.toUserResponseDto(replacement.user);
            const accessToken = this.generateAuthToken(
              sanitizedReplacementUser.id,
              sanitizedReplacementUser.email,
              sanitizedReplacementUser.role,
            );

            return {
              accessToken,
              user: sanitizedReplacementUser,
              refreshToken: '',
            };
          }
        }

        await tx.refreshToken.updateMany({
          where: { familyId: tokenRecord.familyId },
          data: { revokedAt: now },
        });
        throw new UnauthorizedException('Session compromised. Please sign in again.');
      }

      if (tokenRecord.expiresAt < now) {
        await tx.refreshToken.update({
          where: { id: tokenRecord.id },
          data: { revokedAt: now },
        });
        throw new UnauthorizedException('Refresh token has expired. Please sign in again.');
      }

      const next = await this.generateRefreshToken(tokenRecord.userId, tokenRecord.familyId, tx);

      await tx.refreshToken.update({
        where: { id: tokenRecord.id },
        data: {
          revokedAt: now,
          replacedById: next.tokenRecord.id,
        },
      });

      const sanitizedUser = AuthMapper.toUserResponseDto(tokenRecord.user);
      const accessToken = this.generateAuthToken(
        sanitizedUser.id,
        sanitizedUser.email,
        sanitizedUser.role,
      );

      return {
        accessToken,
        user: sanitizedUser,
        refreshToken: next.rawToken,
      };
    });
  }

  async logout(rawRefreshToken?: string): Promise<{ message: string }> {
    if (rawRefreshToken && typeof this.prisma?.refreshToken?.updateMany === 'function') {
      try {
        const tokenHash = createHash('sha256').update(rawRefreshToken.trim()).digest('hex');
        await this.prisma.refreshToken.updateMany({
          where: { tokenHash, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      } catch {
        // Ignore revoke errors on logout
      }
    }

    return { message: 'Logged out successfully' };
  }

  async findAgents(): Promise<UserResponseDto[]> {
    const users = await this.prisma.user.findMany({
      where: {
        role: { in: ['ADMIN', 'AGENT'] },
      },
      distinct: ['email', 'fullName', 'role'],
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        createdAt: true,
        emailVerified: true,
      },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });

    return users.map((u) => AuthMapper.toUserResponseDto(u));
  }

  async findAgentsPaginated(params?: { page?: unknown; limit?: unknown }) {
    const { page, limit, skip } = normalizePaginationParams(
      params?.page,
      params?.limit,
    );

    const where = {
      role: { in: ['ADMIN' as const, 'AGENT' as const] },
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        distinct: ['email', 'fullName', 'role'],
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          createdAt: true,
          emailVerified: true,
        },
        orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return buildPaginatedResult(
      users.map((u) => AuthMapper.toUserResponseDto(u)),
      total,
      page,
      limit,
    );
  }

  protected async hashPassword(password: string): Promise<string> {
    const salt = await bcrypt.genSalt(BCRYPT_SALT_ROUNDS);
    return bcrypt.hash(password, salt);
  }

  protected async verifyPassword(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
  }

  protected generateAuthToken(
    userId: string,
    email = '',
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER' = 'CUSTOMER',
  ): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
      'base64url',
    );
    const now = Math.floor(Date.now() / 1000);
    const accessTokenTtlSeconds = ACCESS_TOKEN_TTL_SECONDS;
    const payload = Buffer.from(
      JSON.stringify({
        sub: userId,
        email,
        role,
        iat: now,
        exp: now + accessTokenTtlSeconds,
      }),
    ).toString('base64url');

    const signature = createHmac('sha256', getJwtSecret())
      .update(`${header}.${payload}`)
      .digest('base64url');

    return `${header}.${payload}.${signature}`;
  }

  verifyJwtToken(
    token: string,
  ): { sub: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER' } | null {
    return verifyJwtTokenUtil(token);
  }

  /**
   * Exports all personal data owned by the authenticated user (GDPR Art. 15/20).
   * Excludes internal staff-only notes for customers and never includes credential hashes.
   */
  async exportMyData(userId: string, clientIp?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        department: true,
        emailVerified: true,
        emailVerifiedAt: true,
        emailNotificationsEnabled: true,
        emailNotificationPreferences: true,
        isDemo: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User account not found');
    }

    const isCustomer = user.role === 'CUSTOMER';

    const [tickets, comments, notifications, articleFeedback] = await Promise.all([
      this.prisma.ticket.findMany({
        where: { creatorId: userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          department: true,
          csatRating: true,
          csatComment: true,
          csatRatedAt: true,
          createdAt: true,
          updatedAt: true,
          comments: {
            where: isCustomer ? { isInternal: false } : undefined,
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              content: true,
              isInternal: true,
              createdAt: true,
            },
          },
        },
      }),
      this.prisma.comment.findMany({
        where: {
          authorId: userId,
          ...(isCustomer ? { isInternal: false } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          ticketId: true,
          content: true,
          isInternal: true,
          createdAt: true,
        },
      }),
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          ticketId: true,
          type: true,
          title: true,
          message: true,
          read: true,
          createdAt: true,
        },
      }),
      this.prisma.articleFeedback.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          articleId: true,
          helpful: true,
          createdAt: true,
        },
      }),
    ]);

    await this.auditService?.recordEntry({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'USER_DATA_EXPORTED',
      entityType: 'USER',
      entityId: user.id,
      summary: `User ${user.email} exported personal data archive`,
      ip: clientIp || null,
    });

    return {
      exportedAt: new Date().toISOString(),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department ?? null,
        emailVerified: user.emailVerified,
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
        emailNotificationsEnabled: user.emailNotificationsEnabled,
        emailNotificationPreferences: user.emailNotificationPreferences ?? null,
        isDemo: user.isDemo,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      },
      tickets: tickets.map((t) => ({
        ...t,
        csatRatedAt: t.csatRatedAt ? t.csatRatedAt.toISOString() : null,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        comments: t.comments.map((c) => ({
          ...c,
          createdAt: c.createdAt.toISOString(),
        })),
      })),
      comments: comments.map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
      })),
      notifications: notifications.map((n) => ({
        ...n,
        createdAt: n.createdAt.toISOString(),
      })),
      articleFeedback: articleFeedback.map((f) => ({
        ...f,
        createdAt: f.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Right to Erasure / Account Anonymization (GDPR Art. 17).
   * Scrubs personal identifiers while preserving referential ticket & audit integrity.
   * Blocked for demonstration accounts.
   */
  async anonymizeMyAccount(
    userId: string,
    dto: DeleteAccountDto,
    clientIp?: string,
  ): Promise<SecurityActionResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User account not found');
    }

    if (this.isDemoAccount(user.email, user)) {
      throw new ForbiddenException(
        'Demonstration accounts are protected and cannot be deleted.',
      );
    }

    const passwordValid = await this.verifyPassword(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!passwordValid) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const anonymizedEmail = `deleted-${user.id}@anonymized.local`;
    const unguessableHash = await this.hashPassword(randomBytes(32).toString('hex'));
    const now = new Date();

    await this.runInTx(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          email: anonymizedEmail,
          fullName: 'Deleted User',
          pendingEmail: null,
          passwordHash: unguessableHash,
          emailVerified: false,
          emailVerifiedAt: null,
          emailNotificationsEnabled: false,
          emailNotificationPreferences: Prisma.JsonNull,
          specialties: [],
        },
      });

      if (typeof (tx as any)?.refreshToken?.updateMany === 'function') {
        await (tx as any).refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      if (typeof (tx as any)?.verificationToken?.deleteMany === 'function') {
        await (tx as any).verificationToken.deleteMany({
          where: { userId: user.id },
        });
      }

      if (typeof (tx as any)?.emailDeliveryLog?.updateMany === 'function') {
        await (tx as any).emailDeliveryLog.updateMany({
          where: { userId: user.id },
          data: {
            recipientEmail: '[REDACTED]',
            html: null,
            text: null,
            variables: Prisma.JsonNull,
          },
        });
      }

      await this.auditService?.record(tx as any, {
        actorId: user.id,
        actorEmail: anonymizedEmail,
        actorRole: user.role,
        action: 'USER_ANONYMIZED',
        entityType: 'USER',
        entityId: user.id,
        summary: `Account ${user.id} anonymized per user erasure request`,
        ip: clientIp || null,
      });
    });

    return {
      message: 'Your account and personal identifiers have been anonymized.',
    };
  }
}
