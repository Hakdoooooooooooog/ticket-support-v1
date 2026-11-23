import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import {
  CreateTicketDto,
  UpdateTicketDto,
  CreateCsatDto,
  TicketResponseDto,
  type TicketSummaryCounts,
} from './dto/index.js';
import { TicketMapper } from './mappers/ticket.mapper.js';
import {
  decompressPlainAttachment,
  OnDemandAttachmentResponse,
} from './attachment-crypto.util.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { StorageService } from '../storage/storage.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SlaService } from '../sla/sla.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { DiscordIntegrationService } from '../integrations/discord/discord-integration.service.js';
import { MailQueueService } from '../mail/mail-queue.service.js';
import { getAdminActorEmail, getDefaultUserActorEmail } from '../common/utils/actor.util.js';
import {
  DEMO_BASELINE_TICKET_TITLES,
  enforceDemoTicketFifoCap,
  isDemoSandboxEnforced,
} from '../common/utils/demo.util.js';
import { isS3Configured } from '../common/utils/env.util.js';
import { StartupTaskRegistry } from '../common/services/startup-task-registry.service.js';
import { RedisCacheService } from '../common/cache/redis-cache.service.js';
import {
  ACTIVE_TICKET_STATUSES,
  COMMENT_PREFIXES,
  CUSTOMER_REOPEN_WINDOW_DAYS,
  CUSTOMER_TICKET_BURST_LIMIT,
  CUSTOMER_TICKET_BURST_WINDOW_MS,
  DEFAULT_MAX_ACTIVE_TICKETS_PER_AGENT,
  DEFAULT_MAX_ACTIVE_TICKETS_PER_CUSTOMER,
  MAX_CUSTOMER_REOPENS,
  PRIORITY_RANK,
  SPECIALTY_PATTERNS,
  URGENCY_CRITICAL_KEYWORDS,
  URGENCY_NEGATION_PREFIX,
  WORKFLOW_MIN_LENGTHS,
} from '../constants/tickets.constants.js';

export interface TicketActorContext {
  id: string;
  email?: string;
  fullName?: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
}

export interface TicketQueryFilters {
  priority?: string;
  department?: string;
  assignment?: string;
  search?: string;
  actor?: TicketActorContext;
  page?: number;
  limit?: number;
}

export interface PaginatedTicketsResponse {
  items: TicketResponseDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  summary: TicketSummaryCounts;
}

@Injectable()
export class TicketsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly auditService?: AuditService,
    @Optional() private readonly slaService?: SlaService,
    @Optional() private readonly settingsService?: SettingsService,
    @Optional() private readonly discordService?: DiscordIntegrationService,
    @Optional() private readonly mailQueueService?: MailQueueService,
    @Optional() private readonly startupTaskRegistry?: StartupTaskRegistry,
    @Optional() private readonly redisCache?: RedisCacheService,
  ) {}

  /**
   * Migrates any legacy ticket-level attachment that was uploaded during a
   * [CUSTOMER AMENDMENT] or [FOLLOW-UP REQUESTED] event onto that specific Comment
   * record so existing tickets display the image inside the message that sent it.
   */
  async onModuleInit() {
    if (
      typeof this.prisma?.ticket?.findMany !== 'function' ||
      typeof this.prisma?.comment?.update !== 'function'
    ) {
      return;
    }
    if (this.startupTaskRegistry) {
      this.startupTaskRegistry.register('legacy-attachment-migration', () =>
        this.migrateLegacyAttachments(),
      );
      return;
    }
    try {
      await this.migrateLegacyAttachments();
    } catch {
      // Ignore if schema migration is not yet pushed in unit test environment
    }
  }

  private async migrateLegacyAttachments(): Promise<void> {
    if (
      typeof this.prisma?.ticket?.findMany !== 'function' ||
      typeof this.prisma?.comment?.update !== 'function'
    ) {
      return;
    }

    const batchSize = 50;
    while (true) {
      const ticketsWithAttachments = await this.prisma.ticket.findMany({
        where: {
          attachmentCompressed: { not: null },
        },
        include: {
          comments: {
            orderBy: { createdAt: 'desc' },
          },
        },
        take: batchSize,
      });

      if (ticketsWithAttachments.length === 0) {
        break;
      }

      let migratedInBatch = 0;
      for (const t of ticketsWithAttachments) {
        const targetComment = t.comments.find(
          (c) =>
            !c.attachmentCompressed &&
            (c.content.startsWith(COMMENT_PREFIXES.CUSTOMER_AMENDMENT) ||
              c.content.startsWith(COMMENT_PREFIXES.FOLLOW_UP)),
        );

        if (targetComment) {
          migratedInBatch += 1;
          await this.runTransaction(async (tx) => {
            await tx.comment.update({
              where: { id: targetComment.id },
              data: {
                attachmentName: t.attachmentName,
                attachmentMimeType: t.attachmentMimeType,
                attachmentCompressed: t.attachmentCompressed,
                attachmentOriginalSize: t.attachmentOriginalSize,
                attachmentCompressedSize: t.attachmentCompressedSize,
              },
            });
            await tx.ticket.update({
              where: { id: t.id },
              data: {
                attachmentName: null,
                attachmentMimeType: null,
                attachmentCompressed: null,
                attachmentOriginalSize: null,
                attachmentCompressedSize: null,
              },
            });
          });
        }
      }

      if (ticketsWithAttachments.length < batchSize || migratedInBatch === 0) {
        break;
      }
    }
  }

  /**
   * Executes a database unit of work inside an interactive Prisma transaction
   * so any validation failure, constraint error, or exception rolls back all writes.
   */
  protected async runTransaction<T>(
    fn: (tx: PrismaService) => Promise<T>,
  ): Promise<T> {
    if (typeof this.prisma.$transaction === 'function') {
      return this.prisma.$transaction(async (tx) => fn(tx as unknown as PrismaService));
    }
    return fn(this.prisma);
  }

  protected assertCustomerOwnership(
    ticket: { creatorId?: string | null },
    actor?: TicketActorContext,
    actionLabel = 'access this ticket',
  ): void {
    if (
      actor?.role === 'CUSTOMER' &&
      ticket.creatorId &&
      ticket.creatorId !== actor.id
    ) {
      throw new ForbiddenException(`You do not have permission to ${actionLabel}`);
    }
  }

  private buildWhereClause(
    status?: string,
    filters?: TicketQueryFilters,
  ): Record<string, unknown> | undefined {
    const where: Record<string, unknown> = {};

    if (status && status !== 'ALL') {
      where.status = status;
    }

    if (filters?.priority && filters.priority !== 'ALL') {
      where.priority = filters.priority;
    }

    if (filters?.department && filters.department !== 'ALL') {
      where.department = filters.department;
    }

    if (filters?.assignment === 'UNASSIGNED') {
      where.assigneeId = null;
    } else if (filters?.assignment === 'ASSIGNED') {
      where.assigneeId = { not: null };
    }

    if (filters?.actor?.role === 'CUSTOMER') {
      where.creatorId = filters.actor.id;
    } else if (filters?.actor?.role === 'AGENT') {
      where.OR = [{ assigneeId: filters.actor.id }, { assigneeId: null }];
    }

    const trimmedSearch = filters?.search?.trim();
    if (trimmedSearch) {
      const idQuery = trimmedSearch.replace(/^#/, '');
      const searchConditions = [
        ...(idQuery ? [{ id: { contains: idQuery, mode: 'insensitive' } }] : []),
        { title: { contains: trimmedSearch, mode: 'insensitive' } },
        { description: { contains: trimmedSearch, mode: 'insensitive' } },
        { creator: { fullName: { contains: trimmedSearch, mode: 'insensitive' } } },
        { creator: { email: { contains: trimmedSearch, mode: 'insensitive' } } },
      ];

      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: searchConditions }];
        delete where.OR;
      } else {
        where.OR = searchConditions;
      }
    }

    return Object.keys(where).length > 0 ? where : undefined;
  }

  async findAll(
    status?: string,
    filters?: TicketQueryFilters,
  ): Promise<TicketResponseDto[]> {
    const where = this.buildWhereClause(status, filters);

    const rawLimit = filters?.limit;
    const rawPage = filters?.page;
    const hasPagination =
      typeof rawLimit === 'number' && !Number.isNaN(rawLimit) && rawLimit > 0;
    const take = hasPagination ? Math.min(Math.floor(rawLimit), 100) : undefined;
    const page =
      typeof rawPage === 'number' && !Number.isNaN(rawPage) && rawPage >= 1
        ? Math.floor(rawPage)
        : 1;
    const skip = take !== undefined ? (page - 1) * take : undefined;

    const records = await this.prisma.ticket.findMany({
      where: where as any,
      include: this.standardTicketInclude,
      orderBy: { createdAt: 'desc' },
      ...(take !== undefined ? { take } : {}),
      ...(skip !== undefined && skip > 0 ? { skip } : {}),
    });

    return records.map((record) => this.presentTicket(record, filters?.actor));
  }

  private buildActorScopeWhere(
    actor?: TicketActorContext,
  ): Record<string, unknown> | undefined {
    if (actor?.role === 'CUSTOMER') {
      return { creatorId: actor.id };
    }
    if (actor?.role === 'AGENT') {
      return { OR: [{ assigneeId: actor.id }, { assigneeId: null }] };
    }
    return undefined;
  }

  async findPaginated(
    status?: string,
    filters?: TicketQueryFilters,
  ): Promise<PaginatedTicketsResponse> {
    const where = this.buildWhereClause(status, filters);
    const scopeWhere = this.buildActorScopeWhere(filters?.actor);
    const page =
      typeof filters?.page === 'number' && !Number.isNaN(filters.page) && filters.page >= 1
        ? Math.floor(filters.page)
        : 1;
    const limit =
      typeof filters?.limit === 'number' && !Number.isNaN(filters.limit) && filters.limit >= 1
        ? Math.min(Math.floor(filters.limit), 100)
        : 25;
    const skip = (page - 1) * limit;

    const unratedResolvedWhere = {
      ...scopeWhere,
      status: 'RESOLVED',
      csatRating: null,
    };

    const [records, total, statusGroups, unratedResolvedCount] = await Promise.all([
      this.prisma.ticket.findMany({
        where: where as any,
        include: this.standardTicketInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.ticket.count({
        where: where as any,
      }),
      typeof (this.prisma.ticket as any).groupBy === 'function'
        ? (this.prisma.ticket as any).groupBy({
            by: ['status'],
            where: scopeWhere as any,
            _count: { _all: true },
          })
        : Promise.resolve([]),
      typeof (this.prisma.ticket as any).groupBy === 'function'
        ? this.prisma.ticket.count({
            where: unratedResolvedWhere as any,
          })
        : Promise.resolve(0),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const group of statusGroups as Array<{
      status: string;
      _count: { _all: number };
    }>) {
      statusCounts[group.status] = group._count?._all ?? 0;
    }

    const open = statusCounts.OPEN ?? 0;
    const inProgress = statusCounts.IN_PROGRESS ?? 0;
    const needsInfo = statusCounts.NEEDS_INFO ?? 0;
    const resolved = statusCounts.RESOLVED ?? 0;
    const closed = statusCounts.CLOSED ?? 0;
    const summaryTotal = open + inProgress + needsInfo + resolved + closed;
    const unratedResolved = Math.min(resolved, unratedResolvedCount || 0);

    const summary: TicketSummaryCounts = {
      total: summaryTotal,
      open,
      inProgress,
      needsInfo,
      resolved,
      closed,
      active: open + inProgress,
      actionNeeded: needsInfo + unratedResolved,
      resolvedAndClosed: Math.max(0, resolved - unratedResolved) + closed,
    };

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items: records.map((record) => this.presentTicket(record, filters?.actor)),
      total,
      page,
      limit,
      totalPages,
      hasMore: page * limit < total,
      summary,
    };
  }

  async findOne(id: string, actor?: TicketActorContext): Promise<TicketResponseDto> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      include: this.standardTicketInclude,
    });

    if (!ticket) {
      throw new NotFoundException(`Ticket with ID "${id}" not found`);
    }

    if (actor?.role === 'CUSTOMER') {
      this.assertCustomerOwnership(ticket as { creatorId?: string }, actor, 'view this ticket');
    } else if (actor?.role === 'AGENT') {
      if (ticket.assigneeId && ticket.assigneeId !== actor.id) {
        throw new ForbiddenException('You do not have permission to view this ticket');
      }
    }

    return this.presentTicket(ticket, actor);
  }

  private stripKnownCommentPrefix(note?: string | null): string {
    if (!note) return '';
    return note
      .trim()
      .replace(
        /^\[(?:FOLLOW-UP[^\]]*|CUSTOMER [A-Z-]+|HANDOFF|ESCALATION OVERRIDE|ADMIN CLOSED)\]\s*/i,
        '',
      )
      .trim();
  }

  private async getActiveTicketCountForCreator(
    creatorId: string,
    tx: any,
  ): Promise<number> {
    if (typeof tx?.ticket?.count !== 'function') return 0;
    return tx.ticket.count({
      where: {
        creatorId,
        status: { in: [...ACTIVE_TICKET_STATUSES] },
      },
    });
  }

  private async getActiveTicketCountForAssignee(
    assigneeId: string,
    tx: any,
  ): Promise<number> {
    if (typeof tx?.ticket?.count !== 'function') return 0;
    return tx.ticket.count({
      where: {
        assigneeId,
        status: { in: [...ACTIVE_TICKET_STATUSES] },
      },
    });
  }

  detectUrgency(title: string, description: string): { isUrgent: boolean; reason: string | null } {
    const text = `${title} ${description}`.toLowerCase();
    const negationRegex = new RegExp(`${URGENCY_NEGATION_PREFIX}$`, 'i');

    for (const kw of URGENCY_CRITICAL_KEYWORDS) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const kwRegex = new RegExp(`\\b${escaped}\\b`, 'gi');
      let match: RegExpExecArray | null;
      while ((match = kwRegex.exec(text)) !== null) {
        const prefixWindow = text.slice(Math.max(0, match.index - 32), match.index);
        if (!negationRegex.test(prefixWindow)) {
          return {
            isUrgent: true,
            reason: `Auto-escalated: High-severity keyword detected ("${kw}")`,
          };
        }
      }
    }

    return { isUrgent: false, reason: null };
  }

  detectSpecialty(title: string, description: string): string | null {
    const text = `${title} ${description}`.toLowerCase();
    for (const { specialty, pattern } of SPECIALTY_PATTERNS) {
      if (pattern.test(text)) {
        return specialty;
      }
    }
    return null;
  }

  /**
   * Selects an eligible agent for a department using skill-based routing with fair round-robin fallback.
   * Priority:
   * 1. Specialist: Active AGENTs with matching specialty in their specialties list (ordered by lastAssignedAt ASC).
   * 2. Active AGENTs belonging specifically to the target department (ordered by lastAssignedAt ASC, createdAt ASC).
   * 3. Any active AGENT (general pool).
   * 4. Fallback: Any active ADMIN.
   */
  async selectNextRoundRobinAgent(
    department: 'TECHNICAL_SUPPORT' | 'GENERAL',
    tx: any,
    specialty?: string | null,
    excludeUserId?: string | null,
  ): Promise<{ id: string; fullName: string; email: string } | null> {
    if (!tx?.user?.findFirst && !tx?.user?.findMany) {
      return null;
    }

    try {
      let maxActiveTickets = DEFAULT_MAX_ACTIVE_TICKETS_PER_AGENT;
      let autoAssignEnabled = true;

      if (this.settingsService) {
        try {
          const settings = await this.settingsService.getSettings();
          maxActiveTickets = settings.maxActiveTicketsPerAgent;
          autoAssignEnabled = settings.autoAssignEnabled;
        } catch {
          // fallback to defaults
        }
      }

      if (!autoAssignEnabled) {
        return null;
      }

      const activeStatuses = [...ACTIVE_TICKET_STATUSES];

      const pickLeastLoaded = (candidates: any[]) => {
        if (!candidates || candidates.length === 0) return null;

        const eligible = candidates.filter((c) => {
          if (excludeUserId && c.id === excludeUserId) return false;
          const load = c._count?.assignedTickets ?? 0;
          return load < maxActiveTickets;
        });

        if (eligible.length === 0) return null;

        eligible.sort((a, b) => {
          const loadA = a._count?.assignedTickets ?? 0;
          const loadB = b._count?.assignedTickets ?? 0;
          if (loadA !== loadB) return loadA - loadB;
          const timeA = a.lastAssignedAt ? new Date(a.lastAssignedAt).getTime() : 0;
          const timeB = b.lastAssignedAt ? new Date(b.lastAssignedAt).getTime() : 0;
          if (timeA !== timeB) return timeA - timeB;
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });

        return {
          id: eligible[0].id,
          fullName: eligible[0].fullName,
          email: eligible[0].email,
        };
      };

      const selectFields = {
        id: true,
        fullName: true,
        email: true,
        lastAssignedAt: true,
        createdAt: true,
        _count: {
          select: {
            assignedTickets: {
              where: { status: { in: activeStatuses } },
            },
          },
        },
      };

      if (typeof tx.user.findMany === 'function') {
        const excludeFilter = excludeUserId ? { id: { not: excludeUserId } } : {};
        // 1. Skill-based specialist
        if (specialty) {
          const specialists = await tx.user.findMany({
            where: {
              role: 'AGENT',
              specialties: { has: specialty },
              ...excludeFilter,
            },
            select: selectFields,
          });
          const chosen = pickLeastLoaded(specialists);
          if (chosen) return chosen;
        }

        // 2. Department-specific agent
        const deptAgents = await tx.user.findMany({
          where: {
            role: 'AGENT',
            department,
            ...excludeFilter,
          },
          select: selectFields,
        });
        const chosenDept = pickLeastLoaded(deptAgents);
        if (chosenDept) return chosenDept;

        // 3. General pool active AGENTs
        const generalAgents = await tx.user.findMany({
          where: { role: 'AGENT', ...excludeFilter },
          select: selectFields,
        });
        const chosenGeneral = pickLeastLoaded(generalAgents);
        if (chosenGeneral) return chosenGeneral;

        // 4. Fallback: Any active ADMIN
        const admins = await tx.user.findMany({
          where: { role: 'ADMIN', ...excludeFilter },
          select: selectFields,
        });
        return pickLeastLoaded(admins);
      } else {
        // Fallback for mock environments
        const notCreator = excludeUserId ? { id: { not: excludeUserId } } : {};
        if (specialty) {
          const specialist = await tx.user.findFirst({
            where: {
              role: 'AGENT',
              specialties: { has: specialty },
              ...notCreator,
            },
            orderBy: [{ lastAssignedAt: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, fullName: true, email: true },
          });
          if (specialist && specialist.id !== excludeUserId) return specialist;
        }

        let nextAgent = await tx.user.findFirst({
          where: { role: 'AGENT', department, ...notCreator },
          orderBy: [{ lastAssignedAt: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, fullName: true, email: true },
        });

        if (!nextAgent) {
          nextAgent = await tx.user.findFirst({
            where: { role: 'AGENT', ...notCreator },
            orderBy: [{ lastAssignedAt: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, fullName: true, email: true },
          });
        }

        if (!nextAgent) {
          nextAgent = await tx.user.findFirst({
            where: { role: 'ADMIN', ...notCreator },
            orderBy: [{ lastAssignedAt: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, fullName: true, email: true },
          });
        }

        return nextAgent && nextAgent.id !== excludeUserId ? nextAgent : null;
      }
    } catch {
      return null;
    }
  }

  private assertUploadsEnabled(attachment: unknown): void {
    if (!attachment) return;
    const enabled = this.storageService
      ? this.storageService.isEnabled()
      : isS3Configured();
    if (!enabled) {
      throw new ServiceUnavailableException(
        'Attachment uploads are currently disabled.',
      );
    }
  }

  async create(
    dto: CreateTicketDto,
    creatorId?: string,
    actor?: TicketActorContext,
  ): Promise<TicketResponseDto> {
    if (actor?.role === 'AGENT') {
      throw new ForbiddenException(
        'Support agents cannot submit tickets on their own behalf.',
      );
    }
    this.assertUploadsEnabled(dto.encryptedAttachment);
    const { record, user, assignedAgent } = await this.runTransaction(async (tx) => {
      const effectiveCreatorId = actor?.id || creatorId || dto.creatorId;
      const user = await this.resolveCreatorUser(effectiveCreatorId, tx);
      if (user.role === 'AGENT' && !actor) {
        throw new ForbiddenException(
          'Support agents cannot submit tickets on their own behalf.',
        );
      }
      const createData = TicketMapper.toCreateInput(dto, user.id);

      if (typeof tx.ticket.findFirst === 'function') {
        const duplicateActiveTicket = await tx.ticket.findFirst({
          where: {
            creatorId: user.id,
            title: { equals: createData.title.replace(/\s+/g, ' ').trim(), mode: 'insensitive' },
            status: { in: [...ACTIVE_TICKET_STATUSES] },
          },
          select: { id: true },
        });

        if (duplicateActiveTicket) {
          throw new ConflictException(
            'An active ticket with this title already exists for this user',
          );
        }
      }

      if (user.role === 'CUSTOMER' && typeof tx.ticket.count === 'function') {
        let maxCustomerActive = DEFAULT_MAX_ACTIVE_TICKETS_PER_CUSTOMER;
        if (this.settingsService) {
          try {
            const settings = await this.settingsService.getSettings();
            maxCustomerActive =
              (settings as any).maxActiveTicketsPerCustomer ??
              DEFAULT_MAX_ACTIVE_TICKETS_PER_CUSTOMER;
          } catch {
            // fallback to default
          }
        }

        const activeCount = await this.getActiveTicketCountForCreator(user.id, tx);
        if (activeCount >= maxCustomerActive) {
          throw new BadRequestException(
            `You already have ${activeCount} active tickets (maximum ${maxCustomerActive}). Please resolve or close an existing ticket before opening another.`,
          );
        }

        const burstCutoff = new Date(Date.now() - CUSTOMER_TICKET_BURST_WINDOW_MS);
        const recentCount = await tx.ticket.count({
          where: {
            creatorId: user.id,
            createdAt: { gte: burstCutoff },
          },
        });
        if (recentCount >= CUSTOMER_TICKET_BURST_LIMIT) {
          throw new BadRequestException(
            'Too many tickets submitted in a short period. Please wait a few minutes or update an existing ticket.',
          );
        }
      }

      // Automated urgency auto-escalation based on critical keywords
      const urgency = this.detectUrgency(createData.title, createData.description);
      if (urgency.isUrgent) {
        (createData as any).priority = 'URGENT';
        (createData as any).autoEscalated = true;
        (createData as any).escalationReason = urgency.reason;
      }

      // Automated skill-based or round-robin assignment if assigneeId is not manually provided
      const detectedSpecialty = this.detectSpecialty(createData.title, createData.description);
      let assignedAgent: { id: string; fullName: string; email: string } | null = null;
      if (!(createData as any).assigneeId) {
        assignedAgent = await this.selectNextRoundRobinAgent(
          (createData as any).department || 'TECHNICAL_SUPPORT',
          tx,
          detectedSpecialty,
          user.id,
        );
        if (assignedAgent) {
          (createData as any).assigneeId = assignedAgent.id;
          if (typeof tx.user.update === 'function') {
            await tx.user.update({
              where: { id: assignedAgent.id },
              data: { lastAssignedAt: new Date() },
            });
          }
        }
      }

      if (this.slaService) {
        const slaDueDates = await this.slaService.calculateTicketDueDates(
          new Date(),
          (createData as any).priority || 'MEDIUM',
          (createData as any).department,
        );
        if (slaDueDates) {
          (createData as any).firstResponseDueAt = slaDueDates.firstResponseDueAt;
          (createData as any).resolutionDueAt = slaDueDates.resolutionDueAt;
        }
      }

      const record = await tx.ticket.create({
        data: createData,
        include: this.standardTicketInclude,
      });

      if (this.auditService) {
        await this.auditService.record(tx, {
          actorId: actor?.id || user.id,
          actorEmail: actor?.email || user.email,
          actorRole: actor?.role || (user.role as any) || 'CUSTOMER',
          action: 'TICKET_CREATED',
          entityType: 'TICKET',
          entityId: record.id,
          summary: `Ticket created: "${record.title.slice(0, 50)}"`,
          changes: {
            title: record.title,
            priority: record.priority,
            department: record.department,
            status: record.status,
            assigneeId: record.assigneeId,
          },
        });
      }

      return { record, user, assignedAgent };
    });

    if (this.notificationsService) {
      const creatorName = user.fullName || user.email || 'Customer';
      const effectiveAssigneeId = assignedAgent?.id || record.assigneeId;

      // 1. Notify IT administrators (excluding creator or assignee to avoid duplicate notifications)
      const excludeAdminIds = [user.id, ...(effectiveAssigneeId ? [effectiveAssigneeId] : [])];
      const notificationTasks: Promise<unknown>[] = [
        this.notificationsService.notifyAdmins({
          ticketId: record.id,
          type: 'TICKET_CREATED',
          title: `New Ticket: ${record.title.slice(0, 40)}`,
          message: `A new ticket #${record.id.slice(-6)} was submitted by ${creatorName} in ${record.department}.`,
          actorName: creatorName,
          excludeUserIds: excludeAdminIds,
        }),
        this.notificationsService.createNotification({
          userId: user.id,
          ticketId: record.id,
          type: 'TICKET_CREATED',
          title: `Ticket Created: ${record.title.slice(0, 40)}`,
          message: `Your ticket #${record.id.slice(-6)} has been received and logged into our queue.`,
          actorName: 'TicketSupport Helpdesk',
        }),
      ];

      if (effectiveAssigneeId && effectiveAssigneeId !== user.id) {
        notificationTasks.push(
          this.notificationsService.createNotification({
            userId: effectiveAssigneeId,
            ticketId: record.id,
            type: 'TICKET_ASSIGNED',
            title: `Ticket Assigned: ${record.title.slice(0, 40)}`,
            message: assignedAgent
              ? `Ticket #${record.id.slice(-6)} in ${record.department} was automatically assigned to you via round-robin.`
              : `Ticket #${record.id.slice(-6)} in ${record.department} was assigned to you.`,
            actorName: creatorName,
          }),
        );
      }

      await Promise.all(notificationTasks);
    }

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'TICKET_CREATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        payload: {
          id: record.id,
          ticketId: record.id,
          title: record.title,
          priority: record.priority,
          status: record.status,
          department: record.department,
          creatorId: record.creatorId,
          creatorName: user.fullName || user.email || 'Customer',
          assigneeId: record.assigneeId,
          assigneeName: record.assignee?.fullName || null,
          createdAt: record.createdAt.toISOString(),
        },
      });
    }

    if (this.discordService) {
      this.discordService
        .notifyTicketCreated({
          id: record.id,
          title: record.title,
          description: record.description,
          status: record.status,
          priority: record.priority,
          department: record.department,
          creatorEmail: user.email,
          creatorName: user.fullName,
          assigneeName: assignedAgent?.fullName || null,
          attachmentName: (record as any).attachmentName || null,
        })
        .catch(() => {});
    }

    await enforceDemoTicketFifoCap(this.prisma, record.id);

    return this.presentTicket(record, actor);
  }

  async autoAssignTicket(
    id: string,
    actor?: TicketActorContext,
  ): Promise<TicketResponseDto> {
    if (actor?.role === 'CUSTOMER') {
      throw new ForbiddenException('Customers cannot assign tickets');
    }

    const txResult = await this.runTransaction(async (tx) => {
      const existing = await tx.ticket.findUnique({
        where: { id },
        include: this.standardTicketInclude,
      });

      if (!existing) {
        throw new NotFoundException(`Ticket with ID "${id}" not found`);
      }

      const specialty = this.detectSpecialty(existing.title, existing.description);
      const assignedAgent = await this.selectNextRoundRobinAgent(
        (existing as any).department || 'TECHNICAL_SUPPORT',
        tx,
        specialty,
        (existing as any).creatorId,
      );

      if (!assignedAgent) {
        throw new BadRequestException('No eligible agents available for round-robin assignment');
      }

      if (typeof tx.user.update === 'function') {
        await tx.user.update({
          where: { id: assignedAgent.id },
          data: { lastAssignedAt: new Date() },
        });
      }

      const updatedTicket = await tx.ticket.update({
        where: { id },
        data: { assigneeId: assignedAgent.id },
        include: this.standardTicketInclude,
      });

      return {
        updatedTicket,
        assignedAgent,
        previousAssigneeId: existing.assigneeId,
        creatorId: (existing as any).creatorId,
      };
    });

    const { updatedTicket, assignedAgent, previousAssigneeId, creatorId } = txResult;

    if (this.notificationsService) {
      const notificationTasks: Promise<unknown>[] = [
        this.notificationsService.createNotification({
          userId: assignedAgent.id,
          ticketId: updatedTicket.id,
          type: 'TICKET_ASSIGNED',
          title: `Ticket Assigned: ${updatedTicket.title.slice(0, 40)}`,
          message: `Ticket #${updatedTicket.id.slice(-6)} in ${updatedTicket.department} was assigned to you via round-robin.`,
          actorName: actor?.fullName || 'IT Administration',
        }),
      ];

      if (previousAssigneeId && previousAssigneeId !== assignedAgent.id) {
        notificationTasks.push(
          this.notificationsService.createNotification({
            userId: previousAssigneeId,
            ticketId: updatedTicket.id,
            type: 'TICKET_ASSIGNED',
            title: `Ticket Reassigned: ${updatedTicket.title.slice(0, 40)}`,
            message: `Ticket #${updatedTicket.id.slice(-6)} has been reassigned to ${assignedAgent.fullName}.`,
            actorName: actor?.fullName || 'IT Administration',
          }),
        );
      }

      if (creatorId && creatorId !== assignedAgent.id) {
        notificationTasks.push(
          this.notificationsService.createNotification({
            userId: creatorId,
            ticketId: updatedTicket.id,
            type: 'TICKET_ASSIGNED',
            title: `Specialist Assigned to Ticket`,
            message: `An IT support engineer (${assignedAgent.fullName}) has been assigned to ticket "${updatedTicket.title.slice(0, 30)}".`,
            actorName: assignedAgent.fullName,
          }),
        );
      }

      await Promise.all(notificationTasks);
    }

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'TICKET_UPDATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        recipientUserIds: updatedTicket.creatorId ? [updatedTicket.creatorId] : [],
        payload: {
          id: updatedTicket.id,
          ticketId: updatedTicket.id,
          assigneeId: updatedTicket.assigneeId,
          assigneeName: assignedAgent.fullName,
          department: updatedTicket.department,
          updatedAt: updatedTicket.updatedAt.toISOString(),
        },
      });
    }

    return this.presentTicket(updatedTicket, actor);
  }

  async addComment(
    ticketId: string,
    content: string,
    authorId?: string,
    encryptedAttachment?: any,
    actor?: TicketActorContext,
    isInternal = false,
  ): Promise<TicketResponseDto> {
    if (isInternal && !this.isStaff(actor)) {
      throw new ForbiddenException('Only support staff can post internal notes');
    }
    this.assertUploadsEnabled(encryptedAttachment);

    const trimmedContent = content.trim();
    const commentAttachment = encryptedAttachment
      ? TicketMapper.toCommentAttachmentInput(encryptedAttachment)
      : {};

    const txResult = await this.runTransaction(async (tx) => {
      const existingTicket = await tx.ticket.findUnique({
        where: { id: ticketId },
        include: this.standardTicketInclude,
      });

      if (!existingTicket) {
        throw new NotFoundException(`Ticket with ID "${ticketId}" not found`);
      }

      this.assertCustomerOwnership(
        existingTicket as { creatorId?: string },
        actor,
        'comment on this ticket',
      );

      if ((existingTicket as { status?: string }).status === 'CLOSED') {
        throw new BadRequestException(
          'Resolution notes cannot be added to a closed ticket. The ticket must be reopened first.',
        );
      }

      const currentAssigneeId = (existingTicket as { assigneeId?: string | null })
        .assigneeId;
      if (!currentAssigneeId && this.isStaff(actor) && !isInternal) {
        throw new BadRequestException(
          'Ticket must be assigned to an IT agent or administrator before posting resolution notes',
        );
      }

      // If actor is an agent, they can only comment if assigned to them or unassigned (after claiming)
      if (
        actor?.role === 'AGENT' &&
        currentAssigneeId &&
        currentAssigneeId !== actor.id
      ) {
        throw new ForbiddenException(
          'Only the assigned support engineer or an administrator can post resolution notes on this ticket',
        );
      }

      const author = await this.resolveCreatorUser(actor?.id || authorId, tx);

      if (!encryptedAttachment && typeof tx.comment?.findFirst === 'function') {
        const duplicateComment = await tx.comment.findFirst({
          where: {
            ticketId,
            authorId: author.id,
            content: { equals: trimmedContent, mode: 'insensitive' },
          },
          select: { id: true },
        });

        if (duplicateComment) {
          throw new ConflictException('Duplicate comment already posted on this ticket');
        }
      }

      const newComment = await tx.comment.create({
        data: {
          ticketId,
          content: trimmedContent,
          isInternal,
          authorId: author.id,
          ...commentAttachment,
        },
      });

      if (!isInternal && (author.role === 'ADMIN' || author.role === 'AGENT') && this.slaService) {
        await this.slaService.handleStaffPublicComment(
          ticketId,
          (existingTicket as any).firstRespondedAt,
          tx,
        );
      }

      // Auto-resume NEEDS_INFO when customer replies via comment endpoint
      if (
        !isInternal &&
        author.role === 'CUSTOMER' &&
        (existingTicket as any).status === 'NEEDS_INFO'
      ) {
        const resumedStatus = currentAssigneeId ? 'IN_PROGRESS' : 'OPEN';
        await tx.ticket.update({
          where: { id: ticketId },
          data: { status: resumedStatus },
        });
        if (this.slaService) {
          await this.slaService.handleStatusChange(
            ticketId,
            'NEEDS_INFO',
            resumedStatus as any,
            existingTicket as any,
            tx,
          );
        }
      }

      // Auto-advance OPEN -> IN_PROGRESS when assigned staff posts a public reply
      if (
        !isInternal &&
        (author.role === 'ADMIN' || author.role === 'AGENT') &&
        (existingTicket as any).status === 'OPEN' &&
        currentAssigneeId
      ) {
        await tx.ticket.update({
          where: { id: ticketId },
          data: { status: 'IN_PROGRESS' },
        });
      }

      const updatedTicket = await tx.ticket.findUnique({
        where: { id: ticketId },
        include: this.standardTicketInclude,
      });

      return {
        updatedTicket,
        newComment,
        creatorId: (existingTicket as any).creatorId,
        assigneeId: (existingTicket as any).assigneeId,
        author,
      };
    });

    // Post-commit notifications and realtime broadcasts
    if (this.notificationsService) {
      const notificationTasks: Promise<unknown>[] = [];

      if (isInternal) {
        if (txResult.assigneeId && txResult.assigneeId !== txResult.author.id) {
          notificationTasks.push(
            this.notificationsService.createNotification({
              userId: txResult.assigneeId,
              ticketId,
              type: 'TICKET_NOTE_POSTED',
              title: 'Internal Note Added',
              message: `${txResult.author.fullName || 'Support Engineer'} added an internal note: "${trimmedContent.slice(0, 100)}${trimmedContent.length > 100 ? '...' : ''}"`,
              actorName: txResult.author.fullName,
            }),
          );
        }
        notificationTasks.push(
          this.notificationsService.notifyAdmins({
            ticketId,
            title: 'Internal Note Added',
            message: `${txResult.author.fullName || 'Support Engineer'} posted internal note: "${trimmedContent.slice(0, 80)}"`,
            effectiveType: 'TICKET_NOTE_POSTED',
            excludeUserIds: [txResult.author.id, ...(txResult.assigneeId ? [txResult.assigneeId] : [])],
            actorName: txResult.author.fullName,
          }),
        );
      } else {
        const isStaff = txResult.author.role === 'ADMIN' || txResult.author.role === 'AGENT';
        if (txResult.creatorId && txResult.creatorId !== txResult.author.id) {
          // Staff replied: notify customer
          notificationTasks.push(
            this.notificationsService.createNotification({
              userId: txResult.creatorId,
              ticketId,
              type: 'TICKET_NOTE_POSTED',
              title: isStaff ? 'Support Note Posted' : 'New Comment on Ticket',
              message: `${txResult.author.fullName || 'IT Support'}: "${trimmedContent.slice(0, 100)}${trimmedContent.length > 100 ? '...' : ''}"`,
              actorName: txResult.author.fullName,
            }),
          );

          // If staff replied on another engineer's assigned ticket, notify assigned engineer
          if (
            txResult.assigneeId &&
            txResult.assigneeId !== txResult.author.id &&
            txResult.assigneeId !== txResult.creatorId
          ) {
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: txResult.assigneeId,
                ticketId,
                type: 'TICKET_NOTE_POSTED',
                title: 'Staff Comment on Assigned Ticket',
                message: `${txResult.author.fullName || 'Staff'}: "${trimmedContent.slice(0, 100)}${trimmedContent.length > 100 ? '...' : ''}"`,
                actorName: txResult.author.fullName,
              }),
            );
          }
        } else if (txResult.creatorId === txResult.author.id) {
          const isAuthorCustomer = txResult.author.role === 'CUSTOMER';
          const replyTitle = isAuthorCustomer ? 'Customer Replied' : 'Support Replied';
          const unassignedTitle = isAuthorCustomer
            ? 'Customer Replied on Unassigned Ticket'
            : 'Support Replied on Unassigned Ticket';
          // Creator commented: notify assigned agent, or admins if unassigned
          if (txResult.assigneeId) {
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: txResult.assigneeId,
                ticketId,
                type: 'TICKET_NOTE_POSTED',
                title: replyTitle,
                message: `${txResult.author.fullName || (isAuthorCustomer ? 'Customer' : 'Staff')}: "${trimmedContent.slice(0, 100)}${trimmedContent.length > 100 ? '...' : ''}"`,
                actorName: txResult.author.fullName,
              }),
            );
          } else {
            notificationTasks.push(
              this.notificationsService.notifyAdmins({
                ticketId,
                title: unassignedTitle,
                message: `${txResult.author.fullName || (isAuthorCustomer ? 'Customer' : 'Staff')} posted: "${trimmedContent.slice(0, 80)}"`,
                effectiveType: 'TICKET_NOTE_POSTED',
                excludeUserIds: [txResult.author.id],
                actorName: txResult.author.fullName,
              }),
            );
          }
        }
      }

      if (notificationTasks.length > 0) {
        await Promise.all(notificationTasks);
      }
    }

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'COMMENT_ADDED',
        recipientRoles: ['ADMIN', 'AGENT'],
        ...(isInternal ? {} : { recipientUserIds: txResult.creatorId ? [txResult.creatorId] : [] }),
        payload: {
          id: ticketId,
          ticketId,
          commentId: txResult.newComment.id,
          isInternal,
          authorId: txResult.author.id,
          authorName: txResult.author.fullName || 'Support Engineer',
          authorRole: txResult.author.role,
          preview: trimmedContent.slice(0, 100),
        },
      });
    }

    if (this.discordService && txResult.updatedTicket) {
      const t = txResult.updatedTicket as any;
      this.discordService
        .notifyTicketComment({
          ticket: {
            id: t.id,
            title: t.title,
            status: t.status,
            priority: t.priority,
            department: t.department,
            discordThreadId: t.discordThreadId,
            assigneeName: t.assignee?.fullName || null,
          },
          authorName:
            txResult.author.fullName || txResult.author.email || 'Support Engineer',
          authorRole: txResult.author.role,
          snippet: trimmedContent,
          isInternal,
          attachmentName: (txResult.newComment as any).attachmentName || null,
        })
        .catch(() => {});
    }

    return this.presentTicket(txResult.updatedTicket!, actor);
  }

  async update(
    id: string,
    dto: UpdateTicketDto,
    actor?: TicketActorContext,
  ): Promise<TicketResponseDto> {
    this.assertUploadsEnabled(dto.encryptedAttachment);
    const txResult = await this.runTransaction(async (tx) => {
      const existingTicket = await tx.ticket.findUnique({
        where: { id },
        include: this.standardTicketInclude,
      });

      if (!existingTicket) {
        throw new NotFoundException(`Ticket with ID "${id}" not found`);
      }

      this.assertCustomerOwnership(
        existingTicket as { creatorId?: string },
        actor,
        'modify this ticket',
      );

      if (actor?.role === 'CUSTOMER') {
        if (dto.assigneeId !== undefined) {
          throw new ForbiddenException('Customers are not permitted to assign tickets');
        }
        if (
          dto.priority !== undefined &&
          dto.priority !== (existingTicket as any).priority
        ) {
          throw new ForbiddenException(
            'Customers cannot change ticket priority after submission. Add a follow-up note if urgency has changed.',
          );
        }
        if (
          dto.status !== undefined &&
          dto.status !== 'CLOSED' &&
          dto.status !== 'OPEN' &&
          dto.status !== 'IN_PROGRESS'
        ) {
          throw new ForbiddenException(
            'Customers can only confirm resolution or reopen their own tickets',
          );
        }
      }

      if (dto.assigneeId !== undefined && dto.assigneeId !== null) {
        if (dto.assigneeId === (existingTicket as any).creatorId) {
          throw new ForbiddenException(
            'Staff members cannot be assigned to tickets they created.',
          );
        }

        const assignee = await tx.user.findUnique({
          where: { id: dto.assigneeId },
          select: { id: true, role: true },
        });

        if (!assignee) {
          throw new BadRequestException(`Assignee with ID "${dto.assigneeId}" does not exist`);
        }

        if (assignee.role !== 'ADMIN' && assignee.role !== 'AGENT') {
          throw new ForbiddenException(
            'Tickets can only be assigned to ADMIN or AGENT personnel',
          );
        }
      }

      const updateData = TicketMapper.toUpdateInput(dto) as Record<string, unknown>;
      const commentAttachment = dto.encryptedAttachment
        ? TicketMapper.toCommentAttachmentInput(dto.encryptedAttachment)
        : {};

      const currentStatus = (existingTicket as { status?: string }).status;
      const existingAssigneeId = (existingTicket as { assigneeId?: string | null })
        .assigneeId;
      const effectiveAssigneeId =
        dto.assigneeId !== undefined ? dto.assigneeId : existingAssigneeId;
      const hasCsatRating =
        (existingTicket as { csatRating?: number | null }).csatRating != null;

      const isCustomerAction =
        actor?.role === 'CUSTOMER' ||
        Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER AMENDMENT]')) ||
        Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER CANCELLED]')) ||
        Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER RE-OPEN]')) ||
        Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER CONFIRMATION]'));

      // Closed tickets are finalized and cannot be modified by staff (Admin or Agent)
      if (currentStatus === 'CLOSED' && !isCustomerAction) {
        throw new BadRequestException(
          'Closed tickets cannot be modified. Only the customer can reopen this ticket.',
        );
      }

      if (actor?.role === 'AGENT') {
        // Support agents can only assign tickets to themselves or unassign themselves
        if (dto.assigneeId !== undefined && dto.assigneeId !== null && dto.assigneeId !== actor.id) {
          throw new ForbiddenException(
            'Support agents can only claim tickets for themselves. Only administrators can assign tickets to other team members.',
          );
        }

        // Support agents cannot modify status or priority of tickets assigned to other staff
        const isClaiming = dto.assigneeId === actor.id;
        if (isClaiming && existingAssigneeId && existingAssigneeId !== actor.id) {
          throw new ConflictException(
            'This ticket has already been claimed by another team member.',
          );
        }
        if (existingAssigneeId && existingAssigneeId !== actor.id && !isClaiming) {
          throw new ForbiddenException(
            'Only the assigned support engineer or an administrator can update this ticket.',
          );
        }

        // Enforce per-agent active workload cap on manual self-claim
        if (isClaiming && existingAssigneeId !== actor.id) {
          let maxActive = DEFAULT_MAX_ACTIVE_TICKETS_PER_AGENT;
          if (this.settingsService) {
            try {
              const s = await this.settingsService.getSettings();
              maxActive = s.maxActiveTicketsPerAgent;
            } catch {}
          }
          const agentLoad = await this.getActiveTicketCountForAssignee(actor.id, tx);
          if (agentLoad >= maxActive) {
            throw new BadRequestException(
              `You already have ${agentLoad} active tickets (maximum ${maxActive}). Resolve or hand off an existing ticket before claiming another.`,
            );
          }
          if (dto.status === undefined && currentStatus === 'OPEN') {
            updateData.status = 'IN_PROGRESS';
          }
        }

        // Balanced agent unassignment guard
        if (dto.assigneeId === null && existingAssigneeId === actor.id) {
          const isProtectedUrgentOrBreached =
            (existingTicket as any).priority === 'URGENT' ||
            Boolean((existingTicket as any).autoEscalated) ||
            Boolean((existingTicket as any).firstResponseBreachedAt) ||
            Boolean((existingTicket as any).resolutionBreachedAt);
          if (isProtectedUrgentOrBreached) {
            throw new ForbiddenException(
              'Urgent, auto-escalated, or SLA-breached tickets cannot be unassigned by agents. Contact an administrator for reassignment.',
            );
          }
          const cleanHandoff = this.stripKnownCommentPrefix(dto.handoffReason);
          if (cleanHandoff.length < WORKFLOW_MIN_LENGTHS.HANDOFF_REASON) {
            throw new BadRequestException(
              `Please provide a handoff reason of at least ${WORKFLOW_MIN_LENGTHS.HANDOFF_REASON} characters before releasing this ticket.`,
            );
          }
        }

        // Agents cannot downgrade ticket priority
        if (
          dto.priority &&
          PRIORITY_RANK[dto.priority] <
            PRIORITY_RANK[(existingTicket as any).priority as keyof typeof PRIORITY_RANK]
        ) {
          throw new ForbiddenException(
            'Support agents cannot downgrade ticket priority. Contact an administrator if reprioritization is needed.',
          );
        }

        // Agents cannot close tickets directly — must mark RESOLVED first
        if (dto.status === 'CLOSED') {
          throw new ForbiddenException(
            'Support agents cannot close tickets directly. Mark the ticket as Resolved with a resolution note so the customer can verify.',
          );
        }
      }

      // Admin Escalation Override Safeguard
      let isEscalationOverride = false;
      if (
        dto.priority &&
        PRIORITY_RANK[dto.priority] <
          PRIORITY_RANK[(existingTicket as any).priority as keyof typeof PRIORITY_RANK] &&
        ((existingTicket as any).autoEscalated ||
          (existingTicket as any).priority === 'URGENT')
      ) {
        const cleanOverrideReason = this.stripKnownCommentPrefix(dto.overrideReason);
        if (
          !dto.confirmEscalationOverride ||
          cleanOverrideReason.length < WORKFLOW_MIN_LENGTHS.ESCALATION_OVERRIDE_REASON
        ) {
          throw new BadRequestException(
            `Downgrading an urgent or auto-escalated ticket requires explicit confirmation and a justification of at least ${WORKFLOW_MIN_LENGTHS.ESCALATION_OVERRIDE_REASON} characters.`,
          );
        }
        isEscalationOverride = true;
        updateData.autoEscalated = false;
        updateData.escalationOverriddenAt = new Date();
        updateData.escalationOverriddenById = actor?.id || null;
        updateData.escalationOverrideReason = cleanOverrideReason;
      }

      if (!isCustomerAction && !effectiveAssigneeId) {
        if (
          (dto.status && dto.status !== 'OPEN') ||
          Boolean(dto.amendmentNote?.trim().startsWith('[FOLLOW-UP'))
        ) {
          throw new BadRequestException(
            'Ticket must be assigned to an IT agent or administrator before updating status or requesting a follow-up',
          );
        }
      }

      // NEEDS_INFO loophole guards: require follow-up prompt & customer reply between pauses
      const targetStatusCandidate = (updateData.status as string | undefined) || dto.status;
      if (targetStatusCandidate === 'NEEDS_INFO' && currentStatus !== 'NEEDS_INFO') {
        const cleanFollowUp = this.stripKnownCommentPrefix(dto.amendmentNote);
        if (cleanFollowUp.length < WORKFLOW_MIN_LENGTHS.FOLLOW_UP_NOTE) {
          throw new BadRequestException(
            `Transitioning to Needs Info requires a follow-up prompt of at least ${WORKFLOW_MIN_LENGTHS.FOLLOW_UP_NOTE} characters explaining what details are needed.`,
          );
        }

        const commentsList = Array.isArray((existingTicket as any).comments)
          ? ((existingTicket as any).comments as Array<{
              content?: string;
              author?: { role?: string } | null;
            }>)
          : [];
        let lastFollowUpIdx = -1;
        for (let i = commentsList.length - 1; i >= 0; i--) {
          if (commentsList[i]?.content?.startsWith(COMMENT_PREFIXES.FOLLOW_UP)) {
            lastFollowUpIdx = i;
            break;
          }
        }
        if (lastFollowUpIdx >= 0) {
          const hasCustomerReplySince = commentsList
            .slice(lastFollowUpIdx + 1)
            .some(
              (c) =>
                c.author?.role === 'CUSTOMER' ||
                c.content?.startsWith(COMMENT_PREFIXES.CUSTOMER_REPLY) ||
                c.content?.startsWith(COMMENT_PREFIXES.CUSTOMER_AMENDMENT),
            );
          if (!hasCustomerReplySince) {
            throw new BadRequestException(
              'Cannot re-enter Needs Info until the customer has replied to the previous follow-up request.',
            );
          }
        }
      }

      // RESOLVED guard: require public resolution note (inline or prior staff public comment since creation/reopen)
      if (targetStatusCandidate === 'RESOLVED' && currentStatus !== 'RESOLVED') {
        const inlineResNote = dto.resolutionNote?.trim() || '';
        const hasValidInlineNote =
          inlineResNote.length >= WORKFLOW_MIN_LENGTHS.RESOLUTION_NOTE;
        const commentsList = Array.isArray((existingTicket as any).comments)
          ? ((existingTicket as any).comments as Array<{
              content?: string;
              isInternal?: boolean;
              createdAt?: Date | string;
              author?: { role?: string } | null;
            }>)
          : [];
        const baselineTs = (existingTicket as any).lastReopenedAt
          ? new Date((existingTicket as any).lastReopenedAt).getTime()
          : 0;
        const hasPriorPublicStaffNote = commentsList.some((c) => {
          if (c.isInternal) return false;
          const isStaffAuthor =
            c.author?.role === 'ADMIN' || c.author?.role === 'AGENT';
          if (!isStaffAuthor) return false;
          if (
            c.content?.startsWith(COMMENT_PREFIXES.FOLLOW_UP) ||
            c.content?.startsWith(COMMENT_PREFIXES.HANDOFF) ||
            c.content?.startsWith(COMMENT_PREFIXES.ESCALATION_OVERRIDE)
          ) {
            return false;
          }
          if (baselineTs > 0 && c.createdAt) {
            return new Date(c.createdAt).getTime() >= baselineTs;
          }
          return true;
        });

        if (!hasValidInlineNote && !hasPriorPublicStaffNote) {
          throw new BadRequestException(
            `Please provide a public resolution note (at least ${WORKFLOW_MIN_LENGTHS.RESOLUTION_NOTE} characters) explaining how the issue was resolved before marking this ticket Resolved.`,
          );
        }

        updateData.resolvedById = actor?.id || effectiveAssigneeId || null;
      }

      // Admin force-close guard (closing directly without RESOLVED)
      let isAdminForceClose = false;
      if (
        !isCustomerAction &&
        targetStatusCandidate === 'CLOSED' &&
        currentStatus !== 'RESOLVED' &&
        currentStatus !== 'CLOSED'
      ) {
        const cleanCloseReason = this.stripKnownCommentPrefix(dto.amendmentNote);
        if (cleanCloseReason.length < WORKFLOW_MIN_LENGTHS.FORCE_CLOSE_REASON) {
          throw new BadRequestException(
            `Closing an unresolved ticket directly requires a reason of at least ${WORKFLOW_MIN_LENGTHS.FORCE_CLOSE_REASON} characters.`,
          );
        }
        isAdminForceClose = true;
      }

      // If an agent or admin unassigns an active ticket without specifying status, reset status to OPEN
      if (
        dto.assigneeId === null &&
        dto.status === undefined &&
        (currentStatus === 'IN_PROGRESS' || currentStatus === 'NEEDS_INFO')
      ) {
        updateData.status = 'OPEN';
      }

      // If a customer amends a ticket that was waiting on NEEDS_INFO or RESOLVED or CLOSED, automatically reopen it
      const isCustomerAmendment =
        !dto.status &&
        (dto.title !== undefined ||
          dto.description !== undefined ||
          dto.encryptedAttachment !== undefined ||
          dto.amendmentNote !== undefined);

      const isCustomerCancellingNow =
        isCustomerAction &&
        (dto.status === 'CLOSED' ||
          Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER CANCELLED]'))) &&
        Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER CANCELLED]'));

      if (isCustomerCancellingNow) {
        if (currentStatus !== 'OPEN' || Boolean((existingTicket as any).firstRespondedAt)) {
          throw new BadRequestException(
            'Tickets that are already in progress or have a staff response cannot be cancelled. Please reply or confirm resolution instead.',
          );
        }
      }

      if (
        isCustomerAction &&
        (isCustomerAmendment || dto.status === 'OPEN' || dto.status === 'IN_PROGRESS') &&
        (currentStatus === 'NEEDS_INFO' || currentStatus === 'RESOLVED' || currentStatus === 'CLOSED')
      ) {
        if (currentStatus === 'RESOLVED' || currentStatus === 'CLOSED') {
          const wasCancelled = (existingTicket as any).comments?.some((c: any) =>
            c.content?.startsWith(COMMENT_PREFIXES.CUSTOMER_CANCELLED),
          );
          if (wasCancelled) {
            throw new BadRequestException(
              'Cancelled tickets cannot be reopened. Please submit a new ticket.',
            );
          }
          if (hasCsatRating) {
            throw new BadRequestException(
              'Tickets that have already received a satisfaction rating are finalized and cannot be reopened. Please open a new ticket if you need further assistance.',
            );
          }
          const currentReopens = (existingTicket as any).reopenCount ?? 0;
          if (currentReopens >= MAX_CUSTOMER_REOPENS) {
            throw new BadRequestException(
              `This ticket has reached the maximum of ${MAX_CUSTOMER_REOPENS} reopens. Please open a new ticket referencing this request.`,
            );
          }
          const resolvedAtRaw = (existingTicket as any).resolvedAt;
          if (resolvedAtRaw) {
            const ageDays =
              (Date.now() - new Date(resolvedAtRaw).getTime()) / (24 * 60 * 60 * 1000);
            if (ageDays > CUSTOMER_REOPEN_WINDOW_DAYS) {
              throw new BadRequestException(
                `Resolved tickets can only be reopened within ${CUSTOMER_REOPEN_WINDOW_DAYS} days. Please submit a new ticket.`,
              );
            }
          }
          const cleanReopenReason = this.stripKnownCommentPrefix(dto.amendmentNote);
          if (cleanReopenReason.length < WORKFLOW_MIN_LENGTHS.REOPEN_REASON) {
            throw new BadRequestException(
              `Please provide a reason of at least ${WORKFLOW_MIN_LENGTHS.REOPEN_REASON} characters explaining why this ticket needs to be reopened.`,
            );
          }
          updateData.reopenCount = currentReopens + 1;
          updateData.lastReopenedAt = new Date();
        }
        updateData.status = existingAssigneeId ? 'IN_PROGRESS' : 'OPEN';
      }

      if (dto.status === 'CLOSED' && !(existingTicket as any).resolvedAt) {
        updateData.resolvedAt = new Date();
      }

      // Create inline public resolution note atomically if supplied
      if (
        dto.resolutionNote &&
        dto.resolutionNote.trim().length >= WORKFLOW_MIN_LENGTHS.RESOLUTION_NOTE &&
        typeof tx.comment?.create === 'function'
      ) {
        const resActor = await this.resolveCreatorUser(
          actor?.id || dto.actorId || effectiveAssigneeId || (existingTicket as any).creatorId,
          tx,
        );
        await tx.comment.create({
          data: {
            ticketId: id,
            content: dto.resolutionNote.trim(),
            isInternal: false,
            authorId: resActor.id,
          },
        });
        if (
          (resActor.role === 'ADMIN' || resActor.role === 'AGENT') &&
          !(existingTicket as any).firstRespondedAt
        ) {
          updateData.firstRespondedAt = new Date();
        }
      }

      // Record internal audit comments for Escalation Override / Handoff
      if (isEscalationOverride && typeof tx.comment?.create === 'function') {
        const overrideActor = await this.resolveCreatorUser(
          actor?.id || (existingTicket as any).creatorId,
          tx,
        );
        await tx.comment.create({
          data: {
            ticketId: id,
            content: `${COMMENT_PREFIXES.ESCALATION_OVERRIDE} Priority changed from ${(existingTicket as any).priority} to ${dto.priority}: ${this.stripKnownCommentPrefix(dto.overrideReason)}`,
            isInternal: true,
            authorId: overrideActor.id,
          },
        });
      }

      const isHandoffOrUnassign =
        dto.assigneeId !== undefined &&
        dto.assigneeId !== existingAssigneeId &&
        Boolean(existingAssigneeId) &&
        Boolean(dto.handoffReason?.trim());

      if (isHandoffOrUnassign && typeof tx.comment?.create === 'function') {
        const handoffActor = await this.resolveCreatorUser(
          actor?.id || (existingTicket as any).creatorId,
          tx,
        );
        await tx.comment.create({
          data: {
            ticketId: id,
            content: `${COMMENT_PREFIXES.HANDOFF} ${this.stripKnownCommentPrefix(dto.handoffReason)}`,
            isInternal: true,
            authorId: handoffActor.id,
          },
        });
      }

      const hasCommentPayload = Boolean(dto.amendmentNote || dto.encryptedAttachment);
      if (hasCommentPayload && typeof tx.comment?.create === 'function') {
        const commentActor = await this.resolveCreatorUser(
          actor?.id || dto.actorId || (existingTicket as { creatorId?: string }).creatorId,
          tx,
        );

        const fieldChanges: string[] = [];
        const prevTitle = (existingTicket as { title?: string }).title;
        const prevPriority = (existingTicket as { priority?: string }).priority;
        const prevDesc = (existingTicket as { description?: string }).description;

        if (dto.title && prevTitle && dto.title.trim() !== prevTitle.trim()) {
          fieldChanges.push(`Title changed from "${prevTitle}" to "${dto.title.trim()}"`);
        }
        if (dto.priority && prevPriority && dto.priority !== prevPriority) {
          fieldChanges.push(`Priority changed from ${prevPriority} to ${dto.priority}`);
        }
        if (dto.description && prevDesc && dto.description.trim() !== prevDesc.trim()) {
          fieldChanges.push(`Description updated`);
        }

        let noteContent =
          dto.amendmentNote?.trim() ||
          '[CUSTOMER AMENDMENT] Attached screenshot update.';
        if (isAdminForceClose && !noteContent.startsWith(COMMENT_PREFIXES.ADMIN_CLOSED)) {
          noteContent = `${COMMENT_PREFIXES.ADMIN_CLOSED} ${this.stripKnownCommentPrefix(noteContent)}`;
        }
        if (fieldChanges.length > 0) {
          noteContent = `${noteContent} (${fieldChanges.join(' · ')})`;
        }

        await tx.comment.create({
          data: {
            ticketId: id,
            content: noteContent,
            authorId: commentActor.id,
            ...commentAttachment,
          },
        });
      }

      let updated = await tx.ticket.update({
        where: { id },
        data: updateData as any,
        include: this.standardTicketInclude,
      });

      if (this.slaService) {
        const newStatus = (updateData.status as any) || (dto.status as any);
        if (newStatus && newStatus !== (existingTicket as any).status) {
          const slaUpdated = await this.slaService.handleStatusChange(
            id,
            (existingTicket as any).status,
            newStatus,
            existingTicket as any,
            tx,
          );
          if (slaUpdated) {
            updated = { ...updated, ...slaUpdated };
          }
        }

        if (dto.priority && dto.priority !== (existingTicket as any).priority) {
          const reprioritized =
            typeof this.slaService.recalculateSlaOnPriorityChange === 'function'
              ? await this.slaService.recalculateSlaOnPriorityChange(
                  id,
                  (existingTicket as any).priority,
                  dto.priority as any,
                  existingTicket as any,
                  tx,
                )
              : await this.slaService.applySlaToTicket(
                  id,
                  dto.priority as any,
                  (existingTicket as any).department,
                  (existingTicket as any).createdAt,
                  tx,
                );
          if (reprioritized) {
            updated = { ...updated, ...reprioritized };
          }
        }
      }

      if (this.auditService) {
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        if (dto.status !== undefined && dto.status !== (existingTicket as any).status) {
          changes.status = { from: (existingTicket as any).status, to: dto.status };
        }
        if (dto.priority !== undefined && dto.priority !== (existingTicket as any).priority) {
          changes.priority = { from: (existingTicket as any).priority, to: dto.priority };
        }
        if (dto.assigneeId !== undefined && dto.assigneeId !== (existingTicket as any).assigneeId) {
          changes.assigneeId = { from: (existingTicket as any).assigneeId, to: dto.assigneeId };
        }
        if (dto.department !== undefined && dto.department !== (existingTicket as any).department) {
          changes.department = { from: (existingTicket as any).department, to: dto.department };
        }
        if (dto.title !== undefined && dto.title !== (existingTicket as any).title) {
          changes.title = { from: (existingTicket as any).title, to: dto.title };
        }

        if (Object.keys(changes).length > 0 || hasCommentPayload || dto.resolutionNote) {
          await this.auditService.record(tx, {
            actorId: actor?.id || (existingTicket as any).creatorId,
            actorEmail: actor?.email || (existingTicket as any).creator?.email || getDefaultUserActorEmail(),
            actorRole: actor?.role || 'CUSTOMER',
            action: isEscalationOverride
              ? 'ESCALATION_OVERRIDE'
              : isAdminForceClose
                ? 'TICKET_FORCE_CLOSED'
                : dto.assigneeId === null && existingAssigneeId
                  ? 'TICKET_UNASSIGNED'
                  : 'TICKET_UPDATED',
            entityType: 'TICKET',
            entityId: id,
            summary: isEscalationOverride
              ? `Escalation overridden (${(existingTicket as any).priority} → ${dto.priority}): ${this.stripKnownCommentPrefix(dto.overrideReason).slice(0, 80)}`
              : isAdminForceClose
                ? `Ticket force-closed from ${currentStatus}: ${this.stripKnownCommentPrefix(dto.amendmentNote).slice(0, 80)}`
                : `Ticket updated (${Object.keys(changes).join(', ') || 'note added'})`,
            changes: {
              ...changes,
              ...(isEscalationOverride
                ? {
                    originalEscalationReason: (existingTicket as any).escalationReason,
                    overrideReason: this.stripKnownCommentPrefix(dto.overrideReason),
                  }
                : {}),
              ...(isHandoffOrUnassign
                ? { handoffReason: this.stripKnownCommentPrefix(dto.handoffReason) }
                : {}),
            },
          });
        }
      }

      const isCustomerCancelled =
        isCustomerAction &&
        (updateData.status === 'CLOSED' || dto.status === 'CLOSED') &&
        (Boolean(dto.amendmentNote?.trim().startsWith('[CUSTOMER CANCELLED]')) || currentStatus === 'OPEN');

      return {
        updated,
        existingTicket,
        creatorId: (existingTicket as any).creatorId,
        ticketTitle: (existingTicket as any).title || 'Ticket',
        effectiveAssigneeId,
        existingAssigneeId,
        currentStatus,
        isCustomerAction,
        isCustomerAmendment,
        isCustomerCancelled,
      };
    });

    // Post-commit notifications and events
    if (this.notificationsService) {
      const {
        creatorId,
        ticketTitle,
        effectiveAssigneeId,
        existingAssigneeId,
        currentStatus,
        isCustomerAction,
        isCustomerCancelled,
      } = txResult;
      const actualNewStatus = txResult.updated.status;
      const statusChanged = actualNewStatus !== currentStatus;
      const priorityChanged =
        txResult.updated.priority !== (txResult.existingTicket as any).priority;
      const isFollowUpRequest = Boolean(dto.amendmentNote?.startsWith('[FOLLOW-UP'));
      const actorName =
        actor?.fullName ||
        (isCustomerAction
          ? (txResult.existingTicket as any).creator?.fullName || 'Customer'
          : 'Support Engineer');

      const notificationTasks: Promise<unknown>[] = [];

      // 1. Follow-up requested by staff
      if (isFollowUpRequest && creatorId && creatorId !== actor?.id) {
        const prompt = dto.amendmentNote?.replace(/^\[FOLLOW-UP[^\]]*\]\s*/, '') || '';
        notificationTasks.push(
          this.notificationsService.createNotification({
            userId: creatorId,
            ticketId: id,
            type: 'TICKET_FOLLOW_UP_REQUESTED',
            title: `Action Required: Info Requested for "${ticketTitle.slice(0, 30)}"`,
            message: prompt
              ? `"${prompt.slice(0, 120)}${prompt.length > 120 ? '...' : ''}"`
              : 'Support requested additional details for your ticket.',
            actorName,
          }),
        );
      }

      // 2. Customer amended / replied (when not cancelling/closing)
      if (
        isCustomerAction &&
        !isCustomerCancelled &&
        actualNewStatus !== 'CLOSED' &&
        (txResult.isCustomerAmendment || (dto.amendmentNote && !isFollowUpRequest))
      ) {
        if (effectiveAssigneeId && effectiveAssigneeId !== actor?.id) {
          notificationTasks.push(
            this.notificationsService.createNotification({
              userId: effectiveAssigneeId,
              ticketId: id,
              type: 'TICKET_CUSTOMER_AMENDED',
              title: `Customer Responded to "${ticketTitle.slice(0, 30)}"`,
              message: `${actorName} provided follow-up details or attachments.`,
              actorName,
            }),
          );
        } else if (!effectiveAssigneeId) {
          notificationTasks.push(
            this.notificationsService.notifyAdmins({
              ticketId: id,
              title: `Customer Responded to Unassigned Ticket`,
              message: `${actorName} updated ticket "${ticketTitle.slice(0, 30)}".`,
              effectiveType: 'TICKET_CUSTOMER_AMENDED',
              excludeUserIds: actor?.id ? [actor.id] : [],
              actorName,
            }),
          );
        }
      }

      // 3. Reassignment & Assignment
      if (dto.assigneeId !== undefined && dto.assigneeId !== existingAssigneeId) {
        // A. If newly assigned to someone
        if (dto.assigneeId) {
          if (dto.assigneeId !== actor?.id) {
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: dto.assigneeId,
                ticketId: id,
                type: 'TICKET_ASSIGNED',
                title: `Assigned to Ticket "${ticketTitle.slice(0, 30)}"`,
                message: `You were assigned as the primary support engineer on this ticket.`,
                actorName: actor?.fullName || 'IT Administration',
              }),
            );
          }
          // Notify customer when specialist assigned / claimed
          if (creatorId && creatorId !== actor?.id && creatorId !== dto.assigneeId) {
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: creatorId,
                ticketId: id,
                type: 'TICKET_ASSIGNED',
                title: `Specialist Assigned to Ticket`,
                message: `A support specialist has been assigned to ticket "${ticketTitle.slice(0, 30)}".`,
                actorName: actor?.fullName || 'IT Support',
              }),
            );
          }
        }
        // B. If previously assigned agent was reassigned or unassigned
        if (
          existingAssigneeId &&
          existingAssigneeId !== dto.assigneeId &&
          existingAssigneeId !== actor?.id
        ) {
          notificationTasks.push(
            this.notificationsService.createNotification({
              userId: existingAssigneeId,
              ticketId: id,
              type: 'TICKET_ASSIGNED',
              title: `Ticket Reassigned: "${ticketTitle.slice(0, 30)}"`,
              message: dto.assigneeId
                ? `Ticket has been reassigned to another engineer.`
                : `Ticket has been unassigned and returned to the queue.`,
              actorName: actor?.fullName || 'IT Administration',
            }),
          );
        }
      }

      // 4. Status changed
      if (statusChanged && !isFollowUpRequest) {
        if (isCustomerAction) {
          const actionTitle = isCustomerCancelled
            ? 'Ticket Cancelled by Customer'
            : actualNewStatus === 'CLOSED'
              ? 'Ticket Closed by Customer'
              : 'Ticket Reopened by Customer';
          const actionMsg = isCustomerCancelled
            ? `${actorName} cancelled ticket "${ticketTitle.slice(0, 30)}".`
            : actualNewStatus === 'CLOSED'
              ? `${actorName} confirmed resolution and closed ticket "${ticketTitle.slice(0, 30)}".`
              : `${actorName} reopened ticket "${ticketTitle.slice(0, 30)}".`;

          if (effectiveAssigneeId && effectiveAssigneeId !== actor?.id) {
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: effectiveAssigneeId,
                ticketId: id,
                type: 'TICKET_STATUS_CHANGED',
                title: actionTitle,
                message: actionMsg,
                actorName,
              }),
            );
          } else {
            notificationTasks.push(
              this.notificationsService.notifyAdmins({
                ticketId: id,
                title: actionTitle,
                message: actionMsg,
                effectiveType: 'TICKET_STATUS_CHANGED',
                excludeUserIds: actor?.id ? [actor.id] : [],
                actorName,
              }),
            );
          }
        } else {
          // Staff action: notify customer
          if (creatorId && creatorId !== actor?.id) {
            const isResolvedOrClosed =
              actualNewStatus === 'RESOLVED' || actualNewStatus === 'CLOSED';
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: creatorId,
                ticketId: id,
                type: 'TICKET_STATUS_CHANGED',
                title: isResolvedOrClosed
                  ? `Ticket ${actualNewStatus === 'RESOLVED' ? 'Resolved' : 'Closed'}`
                  : `Ticket Status Updated: ${actualNewStatus}`,
                message: isResolvedOrClosed
                  ? `Your ticket "${ticketTitle.slice(0, 30)}" has been marked as ${actualNewStatus.toLowerCase()}. Please check the resolution notes.`
                  : `Your ticket "${ticketTitle.slice(0, 30)}" status was changed to ${actualNewStatus}.`,
                actorName,
              }),
            );
          }
          // If Admin changed status of an Agent's ticket, notify the assigned agent
          if (
            effectiveAssigneeId &&
            effectiveAssigneeId !== actor?.id &&
            effectiveAssigneeId !== creatorId
          ) {
            notificationTasks.push(
              this.notificationsService.createNotification({
                userId: effectiveAssigneeId,
                ticketId: id,
                type: 'TICKET_STATUS_CHANGED',
                title: `Ticket Status Updated: ${actualNewStatus}`,
                message: `Ticket "${ticketTitle.slice(0, 30)}" was updated to ${actualNewStatus} by ${actorName}.`,
                actorName,
              }),
            );
          }
        }
      }

      // 5. Priority changed
      if (priorityChanged) {
        if (creatorId && creatorId !== actor?.id) {
          notificationTasks.push(
            this.notificationsService.createNotification({
              userId: creatorId,
              ticketId: id,
              type: 'TICKET_STATUS_CHANGED',
              title: `Priority Updated: ${txResult.updated.priority}`,
              message: `The priority of ticket "${ticketTitle.slice(0, 30)}" was changed to ${txResult.updated.priority}.`,
              actorName,
            }),
          );
        }
        if (
          effectiveAssigneeId &&
          effectiveAssigneeId !== actor?.id &&
          effectiveAssigneeId !== creatorId
        ) {
          notificationTasks.push(
            this.notificationsService.createNotification({
              userId: effectiveAssigneeId,
              ticketId: id,
              type: 'TICKET_STATUS_CHANGED',
              title: `Priority Updated: ${txResult.updated.priority}`,
              message: `Ticket "${ticketTitle.slice(0, 30)}" priority was changed to ${txResult.updated.priority}.`,
              actorName,
            }),
          );
        }
      }

      if (notificationTasks.length > 0) {
        await Promise.all(notificationTasks);
      }
    }

    if (this.realtimeService) {
      const creatorId = (txResult.existingTicket as any).creatorId;
      this.realtimeService.emit({
        type: 'TICKET_UPDATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        recipientUserIds: creatorId ? [creatorId] : [],
        payload: {
          id,
          ticketId: id,
          status: txResult.updated.status,
          priority: txResult.updated.priority,
          assigneeId: txResult.updated.assigneeId,
          updatedBy: actor?.id,
        },
      });
    }

    if (
      dto.status === 'RESOLVED' &&
      (txResult.existingTicket as any).status !== 'RESOLVED' &&
      this.discordService
    ) {
      this.discordService
        .notifyTicketResolved(
          {
            id: txResult.updated.id,
            title: txResult.updated.title,
            description: txResult.updated.description,
            status: txResult.updated.status,
            priority: txResult.updated.priority,
            department: txResult.updated.department,
            discordThreadId: (txResult.existingTicket as any).discordThreadId,
          },
          {
            fullName:
              actor?.role === 'CUSTOMER'
                ? (txResult.existingTicket as any).creator?.fullName
                : actor?.email,
            email: actor?.email,
          },
        )
        .catch(() => {});
    } else if (
      dto.status !== undefined &&
      dto.status !== (txResult.existingTicket as any).status &&
      this.discordService
    ) {
      this.discordService
        .notifyTicketStatusChanged(
          {
            id: txResult.updated.id,
            title: txResult.updated.title,
            status: txResult.updated.status,
            priority: txResult.updated.priority,
            department: txResult.updated.department,
            discordThreadId: (txResult.existingTicket as any).discordThreadId,
            assigneeName: (txResult.updated as any).assignee?.fullName || null,
          },
          (txResult.existingTicket as any).status,
          txResult.updated.status,
          actor?.fullName || actor?.email || 'Support Desk',
        )
        .catch(() => {});
    }

    if (
      dto.assigneeId !== undefined &&
      dto.assigneeId !== (txResult.existingTicket as any).assigneeId &&
      this.discordService
    ) {
      this.discordService
        .notifyTicketAssigned(
          {
            id: txResult.updated.id,
            title: txResult.updated.title,
            status: txResult.updated.status,
            priority: txResult.updated.priority,
            department: txResult.updated.department,
            discordThreadId: (txResult.existingTicket as any).discordThreadId,
            assigneeName: (txResult.updated as any).assignee?.fullName || null,
          },
          actor?.fullName || actor?.email || 'Support Desk',
        )
        .catch(() => {});
    }

    if (
      (txResult.isCustomerAmendment || dto.amendmentNote) &&
      this.discordService
    ) {
      this.discordService
        .notifyTicketComment({
          ticket: {
            id: txResult.updated.id,
            title: txResult.updated.title,
            status: txResult.updated.status,
            priority: txResult.updated.priority,
            department: txResult.updated.department,
            discordThreadId: (txResult.existingTicket as any).discordThreadId,
            assigneeName: (txResult.updated as any).assignee?.fullName || null,
          },
          authorName:
            (txResult.existingTicket as any).creator?.fullName ||
            actor?.email ||
            'Customer',
          authorRole: 'CUSTOMER',
          snippet: dto.amendmentNote || 'Customer updated ticket details or uploaded an attachment.',
          isInternal: false,
          attachmentName:
            (txResult.updated as any).attachmentName ||
            (dto as any).attachmentName ||
            null,
        })
        .catch(() => {});
    }

    return this.presentTicket(txResult.updated, actor);
  }

  async listTicketEmailLogs(ticketId: string, actor?: TicketActorContext) {
    if (actor?.role === 'CUSTOMER') {
      throw new ForbiddenException('Only support staff can inspect email delivery logs');
    }
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      select: { id: true, assigneeId: true },
    });
    if (!ticket) {
      throw new NotFoundException(`Ticket with ID "${ticketId}" not found`);
    }
    if (actor?.role === 'AGENT' && ticket.assigneeId && ticket.assigneeId !== actor.id) {
      throw new ForbiddenException('You do not have permission to view email logs for this ticket');
    }
    if (!this.mailQueueService) {
      return [];
    }
    return this.mailQueueService.getTicketDeliveryLogs(ticketId);
  }

  async retryTicketEmail(ticketId: string, logId: string) {
    if (!this.mailQueueService) {
      throw new BadRequestException('Email queue service is not available');
    }
    const log = await this.prisma.emailDeliveryLog.findFirst({
      where: { id: logId, ticketId },
    });
    if (!log) {
      throw new NotFoundException(`Email delivery record ${logId} not found for ticket ${ticketId}`);
    }
    return this.mailQueueService.retrySingleDelivery(logId);
  }

  async submitCsat(
    id: string,
    dto: CreateCsatDto,
    actor?: TicketActorContext,
  ): Promise<TicketResponseDto> {
    const commitResult = await this.runTransaction(async (tx) => {
      const existingTicket = await tx.ticket.findUnique({
        where: { id },
        include: this.standardTicketInclude,
      });

      if (!existingTicket) {
        throw new NotFoundException(`Ticket with ID "${id}" not found`);
      }

      if (actor && actor.role !== 'CUSTOMER') {
        throw new ForbiddenException(
          'Support engineers and administrators are not permitted to submit satisfaction ratings. CSAT feedback is strictly reserved for the customer.',
        );
      }

      const ticketCreatorId = (existingTicket as { creatorId?: string | null }).creatorId;
      if (ticketCreatorId) {
        if (!actor || actor.role !== 'CUSTOMER' || actor.id !== ticketCreatorId) {
          throw new ForbiddenException(
            'Only the customer who reported this ticket can submit satisfaction feedback.',
          );
        }
      } else if (actor && actor.role !== 'CUSTOMER') {
        throw new ForbiddenException(
          'Only customer accounts can submit satisfaction ratings.',
        );
      }

      const status = (existingTicket as { status?: string }).status;
      if (status !== 'RESOLVED' && status !== 'CLOSED') {
        throw new BadRequestException(
          'Satisfaction feedback can only be submitted for resolved or closed tickets',
        );
      }

      const isCancelledByCustomer = (existingTicket as any).comments?.some((c: any) =>
        c.content?.startsWith('[CUSTOMER CANCELLED]'),
      );
      if (isCancelledByCustomer) {
        throw new BadRequestException(
          'Customer satisfaction surveys are not applicable to cancelled tickets.',
        );
      }

      if (
        (existingTicket as any).csatRating !== null &&
        (existingTicket as any).csatRating !== undefined
      ) {
        throw new BadRequestException(
          'A customer satisfaction rating has already been recorded for this ticket and cannot be modified.',
        );
      }

      const hasStaffComment = Boolean(
        (existingTicket as any).comments?.some(
          (c: any) =>
            !c.isInternal &&
            (c.author?.role === 'AGENT' || c.author?.role === 'ADMIN'),
        ),
      );
      const hasStaffAssistance = Boolean(
        (existingTicket as any).assigneeId ||
          (existingTicket as any).resolvedById ||
          hasStaffComment,
      );
      if (!hasStaffAssistance) {
        throw new BadRequestException(
          'Satisfaction ratings can only be submitted on tickets assisted by support staff.',
        );
      }

      const shouldAutoClose = status === 'RESOLVED';
      const updated = await tx.ticket.update({
        where: { id },
        data: {
          csatRating: dto.rating,
          csatResponseRating: dto.responseRating ?? null,
          csatCommunicationRating: dto.communicationRating ?? null,
          csatResolutionRating: dto.resolutionRating ?? null,
          csatComment: dto.comment?.trim() || null,
          csatRatedAt: new Date(),
          ...(shouldAutoClose
            ? {
                status: 'CLOSED',
                resolvedAt: (existingTicket as any).resolvedAt || new Date(),
              }
            : {}),
        },
        include: this.standardTicketInclude,
      });

      if (this.auditService) {
        await this.auditService.record(tx, {
          actorId: actor?.id ?? null,
          actorEmail: actor?.email || getDefaultUserActorEmail(),
          actorRole: actor?.role || 'CUSTOMER',
          action: 'CSAT_SUBMITTED',
          entityType: 'Ticket',
          entityId: id,
          summary: `Customer submitted ${dto.rating}/5 CSAT feedback on "${(existingTicket as any).title || id}"`,
          changes: {
            csatRating: dto.rating,
            csatResponseRating: dto.responseRating ?? null,
            csatCommunicationRating: dto.communicationRating ?? null,
            csatResolutionRating: dto.resolutionRating ?? null,
          },
        });
      }

      return { existingTicket, updated, shouldAutoClose };
    });

    await this.redisCache?.evict(['reports:summary']).catch(() => undefined);

    const { existingTicket, updated, shouldAutoClose } = commitResult;
    const assigneeId = (existingTicket as { assigneeId?: string | null }).assigneeId;
    const customerName = (existingTicket as any).creator?.fullName || 'Customer';

    if (this.notificationsService) {
      const ratingTitle = `Customer Rated Ticket (${dto.rating}/5)`;
      const ratingMessage = dto.comment
        ? `${customerName} submitted a ${dto.rating}/5 rating: "${dto.comment.trim().slice(0, 100)}"`
        : `${customerName} rated ticket "${(existingTicket as any).title?.slice(0, 30) || id}" with ${dto.rating} out of 5 stars.`;

      if (assigneeId) {
        await Promise.resolve(
          this.notificationsService.createNotification({
            userId: assigneeId,
            ticketId: id,
            type: 'TICKET_STATUS_CHANGED',
            title: ratingTitle,
            message: ratingMessage,
            actorName: customerName,
          }),
        ).catch(() => undefined);
      } else {
        await Promise.resolve(
          this.notificationsService.notifyAdmins({
            ticketId: id,
            title: ratingTitle,
            message: ratingMessage,
            effectiveType: 'TICKET_STATUS_CHANGED',
            excludeUserIds: actor?.id ? [actor.id] : [],
            actorName: customerName,
          }),
        ).catch(() => undefined);
      }
    }

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'CSAT_SUBMITTED',
        recipientRoles: ['ADMIN', 'AGENT'],
        payload: {
          id,
          ticketId: id,
          rating: dto.rating,
          comment: dto.comment,
          creatorId: (existingTicket as any).creatorId,
          status: updated.status,
        },
      });

      if (shouldAutoClose) {
        const creatorId = (existingTicket as any).creatorId;
        this.realtimeService.emit({
          type: 'TICKET_UPDATED',
          recipientRoles: ['ADMIN', 'AGENT'],
          recipientUserIds: creatorId ? [creatorId] : [],
          payload: {
            id,
            ticketId: id,
            status: 'CLOSED',
            updatedBy: actor?.id,
          },
        });
      }
    }

    return this.presentTicket(updated, actor);
  }

  async getAttachment(
    id: string,
    actor?: TicketActorContext,
  ): Promise<OnDemandAttachmentResponse> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      select: {
        id: true,
        creatorId: true,
        attachmentName: true,
        attachmentMimeType: true,
        attachmentCompressed: true,
        attachmentOriginalSize: true,
        attachmentStorageKey: true,
        attachmentStorageType: true,
        comments: {
          where: {
            ...(this.isStaff(actor) ? {} : { isInternal: false }),
            OR: [
              { attachmentCompressed: { not: null } },
              { attachmentStorageKey: { not: null } },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            attachmentName: true,
            attachmentMimeType: true,
            attachmentCompressed: true,
            attachmentOriginalSize: true,
            attachmentStorageKey: true,
            attachmentStorageType: true,
          },
        },
      },
    });

    if (!ticket) {
      throw new NotFoundException(`Ticket with ID "${id}" not found`);
    }

    this.assertCustomerOwnership(ticket, actor, 'access this attachment');

    const source = (ticket.attachmentCompressed || ticket.attachmentStorageKey)
      ? ticket
      : ticket.comments?.[0];

    if (!source || (!source.attachmentCompressed && !source.attachmentStorageKey)) {
      throw new NotFoundException(`Ticket "${id}" does not have an image attachment`);
    }

    if (source.attachmentStorageType === 'S3' && source.attachmentStorageKey && this.storageService) {
      const { downloadUrl } = await this.storageService.generatePresignedDownloadUrl(
        source.attachmentStorageKey,
      );
      return {
        ticketId: ticket.id,
        storageType: 'S3',
        storageKey: source.attachmentStorageKey,
        downloadUrl,
        fileName: source.attachmentName || 'attachment.webp',
        mimeType: source.attachmentMimeType || 'image/webp',
        originalSize: source.attachmentOriginalSize || 0,
      };
    }

    if (!source.attachmentCompressed) {
      throw new NotFoundException(`Attachment data not available`);
    }

    const { dataUrl, decompressedSize } = decompressPlainAttachment(
      source.attachmentCompressed,
    );

    return {
      ticketId: ticket.id,
      storageType: 'BASE64',
      fileName: source.attachmentName || 'attachment.webp',
      mimeType: source.attachmentMimeType || 'image/webp',
      originalSize: source.attachmentOriginalSize || decompressedSize,
      dataUrl,
    };
  }

  async getCommentAttachment(
    ticketId: string,
    commentId: string,
    actor?: TicketActorContext,
  ): Promise<OnDemandAttachmentResponse> {
    const commentSelect = {
      id: true,
      ticketId: true,
      attachmentName: true,
      attachmentMimeType: true,
      attachmentCompressed: true,
      attachmentOriginalSize: true,
      attachmentStorageKey: true,
      attachmentStorageType: true,
    } as const;

    let comment: {
      id: string;
      ticketId: string;
      attachmentName: string | null;
      attachmentMimeType: string | null;
      attachmentCompressed: string | null;
      attachmentOriginalSize: number | null;
      attachmentStorageKey: string | null;
      attachmentStorageType: string | null;
    } | null;

    if (actor?.role === 'CUSTOMER') {
      const [parentTicket, fetchedComment] = await Promise.all([
        this.prisma.ticket.findUnique({
          where: { id: ticketId },
          select: { id: true, creatorId: true },
        }),
        this.prisma.comment.findFirst({
          where: {
            id: commentId,
            ticketId,
            isInternal: false,
          },
          select: commentSelect,
        }),
      ]);

      if (!parentTicket) {
        throw new NotFoundException(`Ticket with ID "${ticketId}" not found`);
      }
      this.assertCustomerOwnership(parentTicket, actor, 'access this attachment');
      comment = fetchedComment;
    } else {
      comment = await this.prisma.comment.findFirst({
        where: {
          id: commentId,
          ticketId,
          ...(this.isStaff(actor) ? {} : { isInternal: false }),
        },
        select: commentSelect,
      });
    }

    if (!comment || (!comment.attachmentCompressed && !comment.attachmentStorageKey)) {
      throw new NotFoundException(`Comment attachment not found`);
    }

    if (comment.attachmentStorageType === 'S3' && comment.attachmentStorageKey && this.storageService) {
      const { downloadUrl } = await this.storageService.generatePresignedDownloadUrl(
        comment.attachmentStorageKey,
      );
      return {
        ticketId: comment.ticketId,
        storageType: 'S3',
        storageKey: comment.attachmentStorageKey,
        downloadUrl,
        fileName: comment.attachmentName || 'attachment.webp',
        mimeType: comment.attachmentMimeType || 'image/webp',
        originalSize: comment.attachmentOriginalSize || 0,
      };
    }

    if (!comment.attachmentCompressed) {
      throw new NotFoundException(`Comment attachment payload not available`);
    }

    const { dataUrl, decompressedSize } = decompressPlainAttachment(
      comment.attachmentCompressed,
    );

    return {
      ticketId: comment.ticketId,
      storageType: 'BASE64',
      fileName: comment.attachmentName || 'attachment.webp',
      mimeType: comment.attachmentMimeType || 'image/webp',
      originalSize: comment.attachmentOriginalSize || decompressedSize,
      dataUrl,
    };
  }

  async remove(id: string, actor?: TicketActorContext): Promise<void> {
    if (actor && actor.role !== 'ADMIN') {
      throw new ForbiddenException('Only administrators are permitted to delete tickets');
    }

    const deletedTicket = await this.runTransaction(async (tx) => {
      const existingTicket = await tx.ticket.findUnique({
        where: { id },
        include: this.standardTicketInclude,
      });

      if (!existingTicket) {
        throw new NotFoundException(`Ticket with ID "${id}" not found`);
      }

      if (
        isDemoSandboxEnforced() &&
        DEMO_BASELINE_TICKET_TITLES.includes((existingTicket as { title?: string }).title || '')
      ) {
        throw new ForbiddenException(
          'Baseline showcase tickets cannot be deleted in Demo Mode.',
        );
      }

      if (this.auditService) {
        await this.auditService.record(tx, {
          actorId: actor?.id,
          actorEmail: actor?.email || getAdminActorEmail(),
          actorRole: actor?.role || 'ADMIN',
          action: 'TICKET_DELETED',
          entityType: 'TICKET',
          entityId: id,
          summary: `Ticket deleted: "${(existingTicket as any).title?.slice(0, 50)}"`,
          changes: {
            title: (existingTicket as any).title,
            status: (existingTicket as any).status,
            priority: (existingTicket as any).priority,
          },
        });
      }

      await tx.ticket.delete({
        where: { id },
      });

      return existingTicket;
    });

    if (this.realtimeService) {
      const creatorId = (deletedTicket as any).creatorId;
      this.realtimeService.emit({
        type: 'TICKET_DELETED',
        recipientRoles: ['ADMIN', 'AGENT'],
        recipientUserIds: creatorId ? [creatorId] : [],
        payload: {
          id,
          ticketId: id,
          deletedBy: actor?.id,
        },
      });
    }
  }

  /**
   * Staff (ADMIN/AGENT) are the only actors allowed to see or post internal notes.
   * A missing actor is treated as non-staff so visibility fails closed.
   */
  protected isStaff(actor?: TicketActorContext): boolean {
    return actor?.role === 'ADMIN' || actor?.role === 'AGENT';
  }

  /**
   * Single exit point for every ticket returned to a client. Removes internal
   * notes unless the actor is staff, then maps to the response DTO.
   */
  protected presentTicket(
    record: unknown,
    actor?: TicketActorContext,
  ): TicketResponseDto {
    if (!this.isStaff(actor) && record && typeof record === 'object') {
      const entity = record as { comments?: Array<{ isInternal?: boolean }> };
      if (Array.isArray(entity.comments)) {
        return TicketMapper.toResponseDto({
          ...entity,
          comments: entity.comments.filter((c) => !c?.isInternal),
        });
      }
    }
    return TicketMapper.toResponseDto(record);
  }

  /**
   * Resolves the author/creator User model within the active transaction.
   * Throws BadRequestException if no valid user is found.
   */
  protected async resolveCreatorUser(
    creatorId?: string,
    tx: PrismaService = this.prisma,
  ) {
    if (creatorId) {
      const user = await tx.user.findUnique({ where: { id: creatorId } });
      if (user) return user;
    }

    throw new BadRequestException('A valid authenticated user is required');
  }

  /**
   * Reusable Prisma relations include clause for consistent serialization.
   */
  protected get standardTicketInclude() {
    return {
      creator: {
        select: { id: true, email: true, fullName: true, role: true },
      },
      assignee: {
        select: { id: true, email: true, fullName: true, role: true },
      },
      comments: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          author: { select: { id: true, fullName: true, email: true, role: true } },
        },
      },
    };
  }
}
