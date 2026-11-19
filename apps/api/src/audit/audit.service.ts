import {
  Injectable,
  ForbiddenException,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service.js';
import {
  AuditLogFilterDto,
  UpdateAuditSettingsDto,
} from './dto/audit-log.dto.js';
import { getSystemActorEmail } from '../common/utils/actor.util.js';
import { StartupTaskRegistry } from '../common/services/startup-task-registry.service.js';
import { isDemoSandboxEnforced } from '../common/utils/demo.util.js';
import {
  AUDIT_PURGE_BATCH_SIZE,
  AUDIT_PURGE_GUC_SQL,
  DEFAULT_AUDIT_RETENTION_DAYS,
  DEMO_MIN_AUDIT_RETENTION_DAYS,
  SINGLETON_RECORD_ID,
} from '../constants/system.constants.js';

export interface AuditActorContext {
  id?: string;
  email: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  ip?: string;
}

export interface RecordAuditEntryInput {
  actorId?: string | null;
  actorEmail: string;
  actorRole: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  changes?: Record<string, unknown> | null;
  ip?: string | null;
}

const REDACTED_KEYS =
  /^(password|passwordhash|token|refreshtoken|accesstoken|secret|apikey|ciphertext|attachmentcompressed|iv|ssn|creditcard|cvv|cvc|pin|privatekey|secretkey|jwt|turnstilesecretkey|smtppass)$/i;

/**
 * Masks the host portion of an IPv4 or IPv6 address before persisting to audit logs
 * to minimize PII retention while preserving subnet-level diagnostics.
 */
export function maskIpAddress(ip?: string | null): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  if (!trimmed) return null;

  const isMappedV4 = trimmed.startsWith('::ffff:');
  const candidate = isMappedV4 ? trimmed.slice(7) : trimmed;

  const ipv4Parts = candidate.split('.');
  if (ipv4Parts.length === 4 && ipv4Parts.every((p) => /^\d{1,3}$/.test(p))) {
    const maskedV4 = `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.0`;
    return isMappedV4 ? `::ffff:${maskedV4}` : maskedV4;
  }

  if (trimmed.includes(':')) {
    const hextets = trimmed.split(':').filter((h) => h.length > 0);
    if (hextets.length >= 2) {
      return `${hextets.slice(0, 4).join(':')}::`;
    }
    return '::';
  }

  return trimmed;
}

@Injectable()
export class AuditService implements OnModuleInit {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly startupTaskRegistry?: StartupTaskRegistry,
  ) {}

  async onModuleInit() {
    if (typeof this.prisma?.auditSettings?.upsert !== 'function') return;
    if (this.startupTaskRegistry) {
      this.startupTaskRegistry.register('audit-settings', () => this.ensureSettingsRow());
      return;
    }
    try {
      await this.ensureSettingsRow();
    } catch {
      // Ignore during initial migrations or test setup
    }
  }

  private async ensureSettingsRow(): Promise<void> {
    if (typeof this.prisma?.auditSettings?.upsert !== 'function') return;
    await this.prisma.auditSettings.upsert({
      where: { id: SINGLETON_RECORD_ID },
      update: {},
      create: { id: SINGLETON_RECORD_ID, retentionDays: DEFAULT_AUDIT_RETENTION_DAYS },
    });
  }

  /**
   * Sanitizes change tracking payload so credentials or sensitive secrets are never written.
   */
  sanitizeChanges(changes?: Record<string, unknown> | null): Record<string, unknown> | null {
    if (!changes || typeof changes !== 'object') return null;
    const clean: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(changes)) {
      if (REDACTED_KEYS.test(key)) {
        continue;
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        clean[key] = this.sanitizeChanges(value as Record<string, unknown>);
      } else if (typeof value === 'string' && value.length > 300) {
        clean[key] = `${value.slice(0, 280)}... [truncated ${value.length} chars]`;
      } else {
        clean[key] = value;
      }
    }
    return clean;
  }

  /**
   * Convenience helper to record an audit entry using the default PrismaService instance.
   */
  async recordEntry(input: RecordAuditEntryInput) {
    return this.record(this.prisma, input);
  }

  /**
   * Writes an immutable audit entry inside the provided interactive Prisma transaction client.
   */
  async record(tx: PrismaService, input: RecordAuditEntryInput) {
    const cleanChanges = this.sanitizeChanges(input.changes);

    return tx.auditLog.create({
      data: {
        actorId: input.actorId || null,
        actorEmail: input.actorEmail,
        actorRole: input.actorRole as any,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        summary: input.summary,
        changes: cleanChanges as any,
        ip: maskIpAddress(input.ip),
      },
    });
  }

  /**
   * Admin-only retrieval of audit trails with filtering and pagination.
   */
  async findAll(filters: AuditLogFilterDto, actor?: { id: string; role: string }) {
    if (!actor || actor.role !== 'ADMIN') {
      throw new ForbiddenException('Audit trails are strictly restricted to administrators');
    }

    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (filters.action) where.action = filters.action;
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.entityId) where.entityId = filters.entityId;
    if (filters.actorId) where.actorId = filters.actorId;
    if (filters.actorEmail) {
      where.actorEmail = { contains: filters.actorEmail, mode: 'insensitive' };
    }
    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {
        ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}),
        ...(filters.dateTo ? { lte: new Date(filters.dateTo) } : {}),
      };
    }

    const [total, records] = await Promise.all([
      this.prisma.auditLog.count({ where: Object.keys(where).length ? where : undefined }),
      this.prisma.auditLog.findMany({
        where: Object.keys(where).length ? where : undefined,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return {
      data: records.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async getSettings(actor?: { role: string }) {
    if (!actor || actor.role !== 'ADMIN') {
      throw new ForbiddenException('Audit settings are restricted to administrators');
    }
    const settings = await this.prisma.auditSettings.findFirst({
      where: { id: SINGLETON_RECORD_ID },
    });
    return settings || { id: SINGLETON_RECORD_ID, retentionDays: DEFAULT_AUDIT_RETENTION_DAYS };
  }

  async updateSettings(dto: UpdateAuditSettingsDto, actor: { id: string; email: string; role: string }) {
    if (!actor || actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators can update audit retention policies');
    }
    if (
      isDemoSandboxEnforced() &&
      dto.retentionDays !== null &&
      dto.retentionDays !== undefined &&
      dto.retentionDays < DEMO_MIN_AUDIT_RETENTION_DAYS
    ) {
      throw new ForbiddenException(
        `Audit log retention cannot be reduced below ${DEMO_MIN_AUDIT_RETENTION_DAYS} days in Demo Mode.`,
      );
    }

    const before = await this.prisma.auditSettings.findFirst({ where: { id: SINGLETON_RECORD_ID } });
    const updated = await this.prisma.auditSettings.upsert({
      where: { id: SINGLETON_RECORD_ID },
      update: { retentionDays: dto.retentionDays },
      create: { id: SINGLETON_RECORD_ID, retentionDays: dto.retentionDays },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: 'ADMIN',
        action: 'AUDIT_SETTINGS_UPDATED',
        entityType: 'SETTINGS',
        entityId: SINGLETON_RECORD_ID,
        summary: `Audit retention policy updated to ${dto.retentionDays ? `${dto.retentionDays} days` : 'indefinite'}`,
        changes: {
          retentionDays: {
            from: before?.retentionDays ?? null,
            to: dto.retentionDays,
          },
        },
      },
    });

    return updated;
  }

  /**
   * Purges audit logs older than configured retention period.
   * Executes inside a transaction setting `app.audit_purge = 'on'` to satisfy the DB immutability trigger.
   */
  async purgeOldLogs(): Promise<number> {
    const settings = await this.prisma.auditSettings.findFirst({ where: { id: SINGLETON_RECORD_ID } });
    if (!settings || !settings.retentionDays || settings.retentionDays <= 0) {
      return 0;
    }

    const cutoff = new Date(Date.now() - settings.retentionDays * 24 * 60 * 60 * 1000);

    return this.prisma.$transaction(async (tx) => {
      // 1. Authorize deletion specifically for this transaction block
      await tx.$executeRawUnsafe(AUDIT_PURGE_GUC_SQL);

      // 2. Identify candidate logs
      const oldLogs = await tx.auditLog.findMany({
        where: { createdAt: { lt: cutoff } },
        select: { id: true },
        take: AUDIT_PURGE_BATCH_SIZE,
      });

      if (oldLogs.length === 0) return 0;

      const ids = oldLogs.map((l) => l.id);

      // 3. Perform batch deletion
      await tx.auditLog.deleteMany({
        where: { id: { in: ids } },
      });

      // 4. Record summary of purge action
      await tx.auditLog.create({
        data: {
          actorEmail: getSystemActorEmail(),
          actorRole: 'ADMIN',
          action: 'AUDIT_LOGS_PURGED',
          entityType: 'SETTINGS',
          entityId: 'singleton',
          summary: `Retention compliance policy purged ${ids.length} audit records older than ${settings.retentionDays} days`,
          changes: { count: ids.length, cutoff: cutoff.toISOString() },
        },
      });

      return ids.length;
    });
  }

  /**
   * Daily midnight retention sweep:
   * 1. Purges aged AuditLog records when retentionDays is configured.
   * 2. Purges expired/revoked RefreshToken, expired/used VerificationToken,
   *    and expired StagedRegistration records older than 7 days.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async runScheduledRetentionSweep(): Promise<{
    auditLogsPurged: number;
    refreshTokensPurged: number;
    verificationTokensPurged: number;
    stagedRegistrationsPurged: number;
  }> {
    let auditLogsPurged = 0;
    try {
      auditLogsPurged = await this.purgeOldLogs();
    } catch (err: any) {
      this.logger.error(`Scheduled audit log purge failed: ${err?.message}`);
    }

    const settings = await this.prisma.auditSettings
      ?.findFirst?.({ where: { id: 'singleton' } })
      .catch(() => null);
    const tokenRetentionDays =
      settings?.retentionDays && settings.retentionDays > 0
        ? settings.retentionDays
        : 7;
    const tokenCutoff = new Date(
      Date.now() - tokenRetentionDays * 24 * 60 * 60 * 1000,
    );
    let refreshTokensPurged = 0;
    let verificationTokensPurged = 0;
    let stagedRegistrationsPurged = 0;

    try {
      if (typeof this.prisma?.refreshToken?.deleteMany === 'function') {
        const res = await this.prisma.refreshToken.deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: tokenCutoff } },
              { revokedAt: { lt: tokenCutoff } },
            ],
          },
        });
        refreshTokensPurged = res.count;
      }

      if (typeof this.prisma?.verificationToken?.deleteMany === 'function') {
        const res = await this.prisma.verificationToken.deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: tokenCutoff } },
              { usedAt: { lt: tokenCutoff } },
            ],
          },
        });
        verificationTokensPurged = res.count;
      }

      if (typeof (this.prisma as any)?.stagedRegistration?.deleteMany === 'function') {
        const res = await (this.prisma as any).stagedRegistration.deleteMany({
          where: { expiresAt: { lt: tokenCutoff } },
        });
        stagedRegistrationsPurged = res.count;
      }

      if (
        auditLogsPurged > 0 ||
        refreshTokensPurged > 0 ||
        verificationTokensPurged > 0 ||
        stagedRegistrationsPurged > 0
      ) {
        this.logger.log(
          `Retention sweep completed: audit=${auditLogsPurged}, refreshTokens=${refreshTokensPurged}, verificationTokens=${verificationTokensPurged}, stagedRegistrations=${stagedRegistrationsPurged}.`,
        );
      }
    } catch (err: any) {
      this.logger.error(`Scheduled token retention sweep failed: ${err?.message}`);
    }

    return {
      auditLogsPurged,
      refreshTokensPurged,
      verificationTokensPurged,
      stagedRegistrationsPurged,
    };
  }
}
