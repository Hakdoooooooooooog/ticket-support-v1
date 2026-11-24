import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AuditService } from '../audit/audit.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { DiscordIntegrationService } from '../integrations/discord/discord-integration.service.js';
import { getSystemActorEmail } from '../common/utils/actor.util.js';
import {
  calculateTargetDate,
  isWithinWorkingWindow,
  calculateElapsedWorkingMinutes,
  CalendarConfig,
} from './sla-calculator.util.js';
import {
  UpdateSlaPolicyDto,
  CreateBusinessCalendarDto,
  UpdateBusinessCalendarDto,
  AddHolidayDto,
  ImportSlaWorkflowDto,
} from './dto/sla.dto.js';
import { Department, TicketPriority, TicketStatus } from '@prisma/client';
import { StartupTaskRegistry } from '../common/services/startup-task-registry.service.js';
import {
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
  reportDependencyRecovery,
} from '../common/utils/error.util.js';
import {
  DEFAULT_BUSINESS_CALENDAR,
  DEFAULT_SLA_POLICIES,
  OFFICIAL_2026_PH_HOLIDAYS,
  SLA_DEFAULT_WARN_PERCENT,
  SLA_SWEEP_BATCH_SIZE,
} from '../constants/sla.constants.js';
import {
  MAX_SLA_EXTENDING_PAUSES,
  PRIORITY_RANK,
} from '../constants/tickets.constants.js';

export { OFFICIAL_2026_PH_HOLIDAYS };

@Injectable()
export class SlaService implements OnModuleInit {
  private readonly logger = new Logger(SlaService.name);
  private isSweeping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly auditService: AuditService,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly settingsService?: SettingsService,
    @Optional() private readonly discordService?: DiscordIntegrationService,
    @Optional() private readonly startupTaskRegistry?: StartupTaskRegistry,
  ) {}

  async onModuleInit() {
    if (this.startupTaskRegistry) {
      this.startupTaskRegistry.register('sla-defaults', () => this.ensureSlaDefaults());
      return;
    }
    await this.seedDefaultsIfMissing();
  }

  private async ensureSlaDefaults(): Promise<void> {
    if (typeof this.prisma?.businessCalendar?.findFirst !== 'function') return;

    let phCalendar = await this.prisma.businessCalendar.findFirst({
      where: { name: DEFAULT_BUSINESS_CALENDAR.NAME },
    });

    if (!phCalendar) {
      phCalendar = await this.prisma.businessCalendar.create({
        data: {
          name: DEFAULT_BUSINESS_CALENDAR.NAME,
          timezone: DEFAULT_BUSINESS_CALENDAR.TIMEZONE,
          isDefault: true,
          workingWindows: {
            create: DEFAULT_BUSINESS_CALENDAR.WEEKDAYS.flatMap((weekday) => [
              { weekday, ...DEFAULT_BUSINESS_CALENDAR.MORNING_WINDOW },
              { weekday, ...DEFAULT_BUSINESS_CALENDAR.AFTERNOON_WINDOW },
            ]),
          },
          holidays: {
            create: OFFICIAL_2026_PH_HOLIDAYS.map((h) => ({
              date: h.date,
              name: h.name,
            })),
          },
        },
      });
      this.logger.log('Seeded default Philippines Standard business calendar with 2026 holidays');
    }

    const existingPoliciesCount = await this.prisma.slaPolicy.count();
    if (existingPoliciesCount === 0) {
      await this.prisma.slaPolicy.createMany({
        data: DEFAULT_SLA_POLICIES.map((policy) => ({
          ...policy,
          calendarId: policy.is24x7 ? null : phCalendar.id,
        })),
      });
      this.logger.log('Seeded default SLA policies for URGENT, HIGH, MEDIUM, LOW priorities');
    }
  }

  async seedDefaultsIfMissing() {
    if (typeof this.prisma?.businessCalendar?.findFirst !== 'function') return;

    try {
      await this.ensureSlaDefaults();
    } catch (err) {
      this.logger.warn(`Failed to seed SLA defaults: ${formatNetworkError(err)}`);
    }
  }

  /**
   * Retrieves active SLA policy for ticket based on priority and optional department.
   */
  async findPolicyForTicket(priority: TicketPriority, department?: Department | null) {
    if (department) {
      const deptPolicy = await this.prisma.slaPolicy.findFirst({
        where: { priority, department, enabled: true },
        include: {
          calendar: {
            include: { workingWindows: true, holidays: true },
          },
        },
      });
      if (deptPolicy) return deptPolicy;
    }

    return this.prisma.slaPolicy.findFirst({
      where: { priority, department: null, enabled: true },
      include: {
        calendar: {
          include: { workingWindows: true, holidays: true },
        },
      },
    });
  }

  /**
   * Calculates firstResponseDueAt and resolutionDueAt for a ticket given its creation time.
   */
  async calculateTicketDueDates(
    createdAt: Date,
    priority: TicketPriority,
    department?: Department | null,
  ): Promise<{ firstResponseDueAt: Date; resolutionDueAt: Date } | null> {
    const policy = await this.findPolicyForTicket(priority, department);
    if (!policy) {
      return null;
    }

    const is24x7 = Boolean(policy.is24x7);

    const calendarConfig: CalendarConfig = {
      timezone: policy.calendar?.timezone || 'Asia/Manila',
      workingWindows: policy.calendar?.workingWindows || [],
      holidays: policy.calendar?.holidays || [],
    };

    let effectiveStart = new Date(createdAt);

    if (!is24x7) {
      let offHoursDeferral = true;
      if (this.settingsService) {
        try {
          const s = await this.settingsService.getSettings();
          offHoursDeferral = s.offHoursSlaDeferralEnabled;
        } catch {
          // fallback to true
        }
      }

      if (offHoursDeferral) {
        const windowStatus = isWithinWorkingWindow(createdAt, calendarConfig, false);
        if (!windowStatus.isOpen && windowStatus.nextWindowStart) {
          effectiveStart = windowStatus.nextWindowStart;
        }
      }
    }

    const firstResponseDueAt = calculateTargetDate(
      effectiveStart,
      policy.firstResponseMinutes,
      calendarConfig,
      is24x7,
    );

    const resolutionDueAt = calculateTargetDate(
      effectiveStart,
      policy.resolutionMinutes,
      calendarConfig,
      is24x7,
    );

    return { firstResponseDueAt, resolutionDueAt };
  }

  /**
   * Called when a ticket is created or re-prioritized.
   */
  async applySlaToTicket(
    ticketId: string,
    priority: TicketPriority,
    department?: Department | null,
    createdAt: Date = new Date(),
    tx: PrismaService = this.prisma,
  ) {
    const dueDates = await this.calculateTicketDueDates(createdAt, priority, department);
    if (!dueDates) return null;

    return tx.ticket.update({
      where: { id: ticketId },
      data: {
        firstResponseDueAt: dueDates.firstResponseDueAt,
        resolutionDueAt: dueDates.resolutionDueAt,
      },
    });
  }

  /**
   * Recalculates SLA due dates on mid-flight priority change without causing
   * retroactive instant breaches on escalation or clearing historical breaches.
   */
  async recalculateSlaOnPriorityChange(
    ticketId: string,
    oldPriority: TicketPriority,
    newPriority: TicketPriority,
    existingTicket: {
      department?: Department | null;
      createdAt?: Date;
      firstRespondedAt?: Date | null;
      firstResponseDueAt?: Date | null;
      resolutionDueAt?: Date | null;
    },
    tx: PrismaService = this.prisma,
  ) {
    const now = new Date();
    const isEscalation = PRIORITY_RANK[newPriority] > PRIORITY_RANK[oldPriority];
    const baseDate = isEscalation ? now : new Date(existingTicket.createdAt || now);
    const dueDates = await this.calculateTicketDueDates(
      baseDate,
      newPriority,
      existingTicket.department,
    );
    if (!dueDates) return null;

    const updateData: Record<string, unknown> = {
      resolutionDueAt: isEscalation
        ? dueDates.resolutionDueAt
        : dueDates.resolutionDueAt.getTime() < now.getTime() &&
            existingTicket.resolutionDueAt &&
            new Date(existingTicket.resolutionDueAt).getTime() > now.getTime()
          ? existingTicket.resolutionDueAt
          : dueDates.resolutionDueAt,
    };

    if (!existingTicket.firstRespondedAt) {
      updateData.firstResponseDueAt = isEscalation
        ? dueDates.firstResponseDueAt
        : dueDates.firstResponseDueAt.getTime() < now.getTime() &&
            existingTicket.firstResponseDueAt &&
            new Date(existingTicket.firstResponseDueAt).getTime() > now.getTime()
          ? existingTicket.firstResponseDueAt
          : dueDates.firstResponseDueAt;
    }

    return tx.ticket.update({
      where: { id: ticketId },
      data: updateData,
    });
  }

  /**
   * Handles pause/resume SLA clock behavior during status transitions,
   * enforcing pause abuse caps and resetting resolution SLA on valid reopens.
   */
  async handleStatusChange(
    ticketId: string,
    oldStatus: TicketStatus,
    newStatus: TicketStatus,
    existingTicket: {
      priority?: TicketPriority;
      department?: Department | null;
      slaPausedAt?: Date | null;
      slaPauseCount?: number | null;
      slaPausedTotalMinutes?: number | null;
      firstResponseDueAt?: Date | null;
      firstRespondedAt?: Date | null;
      resolutionDueAt?: Date | null;
      resolutionBreachedAt?: Date | null;
      resolvedAt?: Date | null;
    },
    tx: PrismaService = this.prisma,
  ) {
    const now = new Date();
    const updateData: Record<string, unknown> = {};

    // 1. Entering NEEDS_INFO: increment pause count and pause clock up to MAX_SLA_EXTENDING_PAUSES
    if (newStatus === TicketStatus.NEEDS_INFO && oldStatus !== TicketStatus.NEEDS_INFO) {
      const currentPauseCount = existingTicket.slaPauseCount ?? 0;
      updateData.slaPauseCount = currentPauseCount + 1;
      const canExtendSla =
        currentPauseCount < MAX_SLA_EXTENDING_PAUSES &&
        !existingTicket.resolutionBreachedAt;
      if (canExtendSla && !existingTicket.slaPausedAt) {
        updateData.slaPausedAt = now;
      }
    }

    // 2. Leaving NEEDS_INFO: resume the SLA clock and push non-completed deadlines forward
    if (oldStatus === TicketStatus.NEEDS_INFO && newStatus !== TicketStatus.NEEDS_INFO) {
      if (existingTicket.slaPausedAt) {
        const pausedAt = new Date(existingTicket.slaPausedAt);
        const pausedMs = now.getTime() - pausedAt.getTime();
        let addedPausedMinutes = 0;

        if (pausedMs > 0) {
          const policy = await this.findPolicyForTicket(
            existingTicket.priority || TicketPriority.MEDIUM,
            existingTicket.department,
          );
          const is24x7 = Boolean(
            policy?.is24x7 ??
              (existingTicket.priority === TicketPriority.URGENT),
          );
          const calendarConfig: CalendarConfig = {
            timezone: policy?.calendar?.timezone || 'Asia/Manila',
            workingWindows: policy?.calendar?.workingWindows || [],
            holidays: policy?.calendar?.holidays || [],
          };
          const workingMinutesPaused = calculateElapsedWorkingMinutes(
            pausedAt,
            now,
            calendarConfig,
            is24x7,
          );

          if (workingMinutesPaused > 0) {
            addedPausedMinutes = workingMinutesPaused;
            if (existingTicket.firstResponseDueAt && !existingTicket.firstRespondedAt) {
              updateData.firstResponseDueAt = calculateTargetDate(
                new Date(existingTicket.firstResponseDueAt),
                workingMinutesPaused,
                calendarConfig,
                is24x7,
              );
            }
            if (existingTicket.resolutionDueAt) {
              updateData.resolutionDueAt = calculateTargetDate(
                new Date(existingTicket.resolutionDueAt),
                workingMinutesPaused,
                calendarConfig,
                is24x7,
              );
            }
          } else if (is24x7) {
            addedPausedMinutes = Math.max(1, Math.round(pausedMs / 60000));
            if (existingTicket.firstResponseDueAt && !existingTicket.firstRespondedAt) {
              updateData.firstResponseDueAt = new Date(
                new Date(existingTicket.firstResponseDueAt).getTime() + pausedMs,
              );
            }
            if (existingTicket.resolutionDueAt) {
              updateData.resolutionDueAt = new Date(
                new Date(existingTicket.resolutionDueAt).getTime() + pausedMs,
              );
            }
          }
        }

        if (addedPausedMinutes > 0) {
          updateData.slaPausedTotalMinutes =
            (existingTicket.slaPausedTotalMinutes ?? 0) + addedPausedMinutes;
        }
        updateData.slaPausedAt = null;
      }
    }

    // 3. Entering terminal state RESOLVED or CLOSED: stamp resolvedAt
    if (
      (newStatus === TicketStatus.RESOLVED || newStatus === TicketStatus.CLOSED) &&
      !existingTicket.resolvedAt
    ) {
      updateData.resolvedAt = now;
    }

    // 4. Reopening from RESOLVED or CLOSED: clear resolvedAt and grant fresh resolution window
    if (
      (oldStatus === TicketStatus.RESOLVED || oldStatus === TicketStatus.CLOSED) &&
      newStatus !== TicketStatus.RESOLVED &&
      newStatus !== TicketStatus.CLOSED
    ) {
      updateData.resolvedAt = null;
      const freshDueDates = await this.calculateTicketDueDates(
        now,
        existingTicket.priority || TicketPriority.MEDIUM,
        existingTicket.department,
      );
      if (freshDueDates) {
        updateData.resolutionDueAt = freshDueDates.resolutionDueAt;
        updateData.resolutionWarnedAt = null;
      }
    }

    if (Object.keys(updateData).length > 0) {
      return tx.ticket.update({
        where: { id: ticketId },
        data: updateData,
      });
    }

    return null;
  }

  /**
   * Handles first response timestamp when a staff member posts a public comment.
   */
  async handleStaffPublicComment(
    ticketId: string,
    existingFirstRespondedAt: Date | null,
    tx: PrismaService = this.prisma,
  ) {
    if (!existingFirstRespondedAt) {
      return tx.ticket.update({
        where: { id: ticketId },
        data: { firstRespondedAt: new Date() },
      });
    }
    return null;
  }

  /**
   * Background sweeper scheduled to run every 1 minute.
   * Checks open tickets for impending SLA warnings and breaches.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async sweepSlaDeadlines() {
    if (this.isSweeping) return;
    this.isSweeping = true;
    try {
      const activeTickets = await this.prisma.ticket.findMany({
        where: {
          status: {
            notIn: [TicketStatus.RESOLVED, TicketStatus.CLOSED, TicketStatus.NEEDS_INFO],
          },
          OR: [
            { firstResponseDueAt: { not: null }, firstRespondedAt: null },
            { resolutionDueAt: { not: null }, resolvedAt: null },
          ],
        },
        include: {
          assignee: true,
        },
        take: SLA_SWEEP_BATCH_SIZE,
      });

      reportDependencyRecovery(
        'database',
        this.logger,
        'Database reachable; SLA background sweep resumed.',
      );

      if (activeTickets.length === 0) return;

      const now = new Date();

      for (const ticket of activeTickets) {
        try {
          // Fetch policy warn threshold
          const policy = await this.findPolicyForTicket(ticket.priority, ticket.department);
          const warnPercent = (policy?.warnAtPercent || SLA_DEFAULT_WARN_PERCENT) / 100;

        // 1. First Response SLA
        if (ticket.firstResponseDueAt && !ticket.firstRespondedAt) {
          const totalMs = ticket.firstResponseDueAt.getTime() - ticket.createdAt.getTime();
          const warnMs = ticket.createdAt.getTime() + totalMs * warnPercent;

          // Check breach
          if (now.getTime() >= ticket.firstResponseDueAt.getTime() && !ticket.firstResponseBreachedAt) {
            let autoEscalated = false;
            let newPriority = ticket.priority;

            let autoEscalateEnabled = true;
            if (this.settingsService) {
              try {
                const s = await this.settingsService.getSettings();
                autoEscalateEnabled = s.autoEscalateOnBreachEnabled;
              } catch {}
            }

            if (autoEscalateEnabled) {
              if (ticket.priority === TicketPriority.LOW) {
                newPriority = TicketPriority.MEDIUM;
                autoEscalated = true;
              } else if (ticket.priority === TicketPriority.MEDIUM) {
                newPriority = TicketPriority.HIGH;
                autoEscalated = true;
              }
            }

            let newResolutionDueAt = ticket.resolutionDueAt;
            if (autoEscalated && newPriority !== ticket.priority) {
              const recalculated = await this.calculateTicketDueDates(ticket.createdAt, newPriority, ticket.department);
              if (recalculated) {
                newResolutionDueAt = recalculated.resolutionDueAt;
              }
            }

            const claim = await this.prisma.ticket.updateMany({
              where: { id: ticket.id, firstResponseBreachedAt: null },
              data: {
                firstResponseBreachedAt: now,
                ...(autoEscalated && {
                  priority: newPriority,
                  autoEscalated: true,
                  escalationReason: 'Auto-escalated: First response SLA deadline breached',
                  resolutionDueAt: newResolutionDueAt,
                }),
              },
            });

            if (claim.count === 1) {
              await this.triggerSlaAlert({
                ticketId: ticket.id,
                ticketTitle: ticket.title,
                priority: newPriority,
                department: ticket.department,
                assigneeId: ticket.assigneeId,
                assigneeName: ticket.assignee?.fullName || null,
                type: 'SLA_BREACHED',
                targetType: 'First Response',
                dueAt: ticket.firstResponseDueAt,
              });
            }
          }
          // Check warning
          else if (now.getTime() >= warnMs && !ticket.firstResponseWarnedAt && !ticket.firstResponseBreachedAt) {
            const claim = await this.prisma.ticket.updateMany({
              where: {
                id: ticket.id,
                firstResponseWarnedAt: null,
                firstResponseBreachedAt: null,
              },
              data: { firstResponseWarnedAt: now },
            });

            if (claim.count === 1) {
              await this.triggerSlaAlert({
                ticketId: ticket.id,
                ticketTitle: ticket.title,
                priority: ticket.priority,
                department: ticket.department,
                assigneeId: ticket.assigneeId,
                assigneeName: ticket.assignee?.fullName || null,
                type: 'SLA_WARNING',
                targetType: 'First Response',
                dueAt: ticket.firstResponseDueAt,
              });
            }
          }
        }

        // 2. Resolution SLA
        if (ticket.resolutionDueAt && !ticket.resolvedAt) {
          const totalMs = ticket.resolutionDueAt.getTime() - ticket.createdAt.getTime();
          const warnMs = ticket.createdAt.getTime() + totalMs * warnPercent;

          // Check breach
          if (now.getTime() >= ticket.resolutionDueAt.getTime() && !ticket.resolutionBreachedAt) {
            const claim = await this.prisma.ticket.updateMany({
              where: { id: ticket.id, resolutionBreachedAt: null },
              data: { resolutionBreachedAt: now },
            });

            if (claim.count === 1) {
              await this.triggerSlaAlert({
                ticketId: ticket.id,
                ticketTitle: ticket.title,
                priority: ticket.priority,
                department: ticket.department,
                assigneeId: ticket.assigneeId,
                assigneeName: ticket.assignee?.fullName || null,
                type: 'SLA_BREACHED',
                targetType: 'Resolution',
                dueAt: ticket.resolutionDueAt,
              });
            }
          }
          // Check warning
          else if (now.getTime() >= warnMs && !ticket.resolutionWarnedAt && !ticket.resolutionBreachedAt) {
            const claim = await this.prisma.ticket.updateMany({
              where: {
                id: ticket.id,
                resolutionWarnedAt: null,
                resolutionBreachedAt: null,
              },
              data: { resolutionWarnedAt: now },
            });

            if (claim.count === 1) {
              await this.triggerSlaAlert({
                ticketId: ticket.id,
                ticketTitle: ticket.title,
                priority: ticket.priority,
                department: ticket.department,
                assigneeId: ticket.assigneeId,
                assigneeName: ticket.assignee?.fullName || null,
                type: 'SLA_WARNING',
                targetType: 'Resolution',
                dueAt: ticket.resolutionDueAt,
              });
            }
          }
        }
        } catch (ticketErr) {
          this.logger.warn(
            `SLA evaluation skipped for ticket ${ticket.id}: ${formatNetworkError(ticketErr)}`,
          );
        }
      }
    } catch (err) {
      if (isTransientConnectionError(err)) {
        reportDependencyOutage(
          'database',
          this.logger,
          'Database unreachable; background SLA sweep paused until recovery.',
        );
      } else {
        this.logger.error(`Error during SLA sweep: ${formatNetworkError(err)}`);
      }
    } finally {
      this.isSweeping = false;
    }
  }

  private async triggerSlaAlert(params: {
    ticketId: string;
    ticketTitle: string;
    priority?: string;
    department?: string;
    assigneeId?: string | null;
    assigneeName?: string | null;
    type: 'SLA_WARNING' | 'SLA_BREACHED';
    targetType: 'First Response' | 'Resolution';
    dueAt: Date;
  }) {
    const isBreach = params.type === 'SLA_BREACHED';
    const alertTitle = isBreach
      ? `SLA Breached: ${params.targetType} on "${params.ticketTitle}"`
      : `SLA Warning: ${params.targetType} deadline nearing on "${params.ticketTitle}"`;

    const alertMessage = isBreach
      ? `The ${params.targetType.toLowerCase()} deadline (${params.dueAt.toISOString()}) was breached.`
      : `The ${params.targetType.toLowerCase()} deadline is approaching (${params.dueAt.toISOString()}).`;

    // 1. Notify Assignee if exists
    if (params.assigneeId) {
      await this.notificationsService.createNotification({
        userId: params.assigneeId,
        ticketId: params.ticketId,
        type: params.type,
        title: alertTitle,
        message: alertMessage,
        slaDeadline: params.dueAt.toISOString(),
      });
    }

    // 2. Notify Admins (suppress email if Discord is active to offload admin SLA alert emails)
    const discordConfig = this.discordService
      ? await this.discordService.getActiveConfig().catch(() => null)
      : null;
    const discordActive = Boolean(discordConfig?.enabled);

    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    for (const admin of admins) {
      if (admin.id !== params.assigneeId) {
        await this.notificationsService.createNotification({
          userId: admin.id,
          ticketId: params.ticketId,
          type: params.type,
          title: alertTitle,
          message: alertMessage,
          slaDeadline: params.dueAt.toISOString(),
          suppressEmail: discordActive,
        });
      }
    }

    // 3. Notify Discord Integration if enabled
    if (this.discordService) {
      this.discordService
        .notifySlaAlert({
          ticketId: params.ticketId,
          ticketTitle: params.ticketTitle,
          priority: params.priority || 'HIGH',
          department: params.department || 'TECHNICAL_SUPPORT',
          type: params.type,
          targetType: params.targetType,
          dueAt: params.dueAt,
          assigneeName: params.assigneeName || null,
        })
        .catch(() => {});
    }

    // 5. Record Audit Log
    try {
      await this.auditService.record(this.prisma, {
        actorId: null,
        actorEmail: getSystemActorEmail(),
        actorRole: 'ADMIN',
        action: isBreach ? 'SLA_BREACH_TRIGGERED' : 'SLA_WARNING_TRIGGERED',
        entityType: 'TICKET',
        entityId: params.ticketId,
        summary: alertTitle,
        changes: {
          targetType: params.targetType,
          dueAt: params.dueAt.toISOString(),
          type: params.type,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to write SLA audit log: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // --- CRUD API Methods for Admin Management ---

  async getAllPolicies() {
    return this.prisma.slaPolicy.findMany({
      include: {
        calendar: {
          include: { workingWindows: true, holidays: true },
        },
      },
      orderBy: [{ priority: 'asc' }, { department: 'asc' }],
    });
  }

  async updatePolicy(
    id: string,
    dto: UpdateSlaPolicyDto,
    actor?: { id?: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER' },
  ) {
    const existing = await this.prisma.slaPolicy.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`SLA Policy with ID "${id}" not found`);
    }

    const updated = await this.prisma.slaPolicy.update({
      where: { id },
      data: {
        firstResponseMinutes: dto.firstResponseMinutes,
        resolutionMinutes: dto.resolutionMinutes,
        warnAtPercent: dto.warnAtPercent,
        is24x7: dto.is24x7,
        enabled: dto.enabled,
        calendarId: dto.calendarId,
      },
      include: {
        calendar: {
          include: { workingWindows: true, holidays: true },
        },
      },
    });

    if (actor) {
      await this.auditService.record(this.prisma, {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SLA_POLICY_UPDATED',
        entityType: 'SLA',
        entityId: id,
        summary: `Updated SLA policy "${existing.name}"`,
        changes: { before: existing, after: updated },
      });
    }

    return updated;
  }

  async getAllCalendars() {
    return this.prisma.businessCalendar.findMany({
      include: {
        workingWindows: { orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] },
        holidays: { orderBy: { date: 'asc' } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createCalendar(dto: CreateBusinessCalendarDto) {
    return this.prisma.businessCalendar.create({
      data: {
        name: dto.name,
        timezone: dto.timezone || 'Asia/Manila',
        isDefault: dto.isDefault || false,
        workingWindows: {
          create: dto.workingWindows || [],
        },
      },
      include: {
        workingWindows: true,
        holidays: true,
      },
    });
  }

  async updateCalendar(id: string, dto: UpdateBusinessCalendarDto) {
    const existing = await this.prisma.businessCalendar.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Calendar with ID "${id}" not found`);
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.workingWindows) {
        await tx.businessWindow.deleteMany({ where: { calendarId: id } });
        await tx.businessWindow.createMany({
          data: dto.workingWindows.map((w) => ({ ...w, calendarId: id })),
        });
      }

      return tx.businessCalendar.update({
        where: { id },
        data: {
          name: dto.name,
          timezone: dto.timezone,
          isDefault: dto.isDefault,
        },
        include: {
          workingWindows: { orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] },
          holidays: { orderBy: { date: 'asc' } },
        },
      });
    });
  }

  async addHoliday(calendarId: string, dto: AddHolidayDto) {
    const existing = await this.prisma.businessCalendar.findUnique({ where: { id: calendarId } });
    if (!existing) {
      throw new NotFoundException(`Calendar with ID "${calendarId}" not found`);
    }

    return this.prisma.holiday.upsert({
      where: {
        calendarId_date: {
          calendarId,
          date: dto.date,
        },
      },
      create: {
        calendarId,
        date: dto.date,
        name: dto.name,
        isMovable: dto.isMovable || false,
      },
      update: {
        name: dto.name,
        isMovable: dto.isMovable || false,
      },
    });
  }

  async removeHoliday(calendarId: string, holidayId: string) {
    const holiday = await this.prisma.holiday.findFirst({
      where: { id: holidayId, calendarId },
    });
    if (!holiday) {
      throw new NotFoundException(`Holiday with ID "${holidayId}" not found in calendar`);
    }

    await this.prisma.holiday.delete({ where: { id: holidayId } });
    return { success: true };
  }

  /**
   * Atomically imports or applies an SLA & Business Calendar workflow bundle
   * (working windows, timezone, holidays, and priority SLA targets).
   */
  async importWorkflow(
    dto: ImportSlaWorkflowDto,
    actor?: { id?: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER' },
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      let calendar = await tx.businessCalendar.findFirst({
        where: { isDefault: true },
        include: { workingWindows: true, holidays: true },
      });

      if (!calendar) {
        calendar = await tx.businessCalendar.findFirst({
          include: { workingWindows: true, holidays: true },
        });
      }

      if (!calendar && dto.calendar) {
        calendar = await tx.businessCalendar.create({
          data: {
            name: dto.calendar.name || DEFAULT_BUSINESS_CALENDAR.NAME,
            timezone: dto.calendar.timezone || DEFAULT_BUSINESS_CALENDAR.TIMEZONE,
            isDefault: true,
          },
          include: { workingWindows: true, holidays: true },
        });
      }

      if (calendar && dto.calendar) {
        if (dto.calendar.workingWindows) {
          await tx.businessWindow.deleteMany({ where: { calendarId: calendar.id } });
          if (dto.calendar.workingWindows.length > 0) {
            await tx.businessWindow.createMany({
              data: dto.calendar.workingWindows.map((w) => ({
                ...w,
                calendarId: calendar!.id,
              })),
            });
          }
        }

        if (dto.calendar.replaceHolidays) {
          await tx.holiday.deleteMany({ where: { calendarId: calendar.id } });
        }

        if (dto.calendar.holidays && dto.calendar.holidays.length > 0) {
          for (const holiday of dto.calendar.holidays) {
            await tx.holiday.upsert({
              where: {
                calendarId_date: {
                  calendarId: calendar.id,
                  date: holiday.date,
                },
              },
              create: {
                calendarId: calendar.id,
                date: holiday.date,
                name: holiday.name,
                isMovable: Boolean(holiday.isMovable),
              },
              update: {
                name: holiday.name,
                isMovable: Boolean(holiday.isMovable),
              },
            });
          }
        }

        calendar = await tx.businessCalendar.update({
          where: { id: calendar.id },
          data: {
            ...(dto.calendar.name ? { name: dto.calendar.name } : {}),
            ...(dto.calendar.timezone ? { timezone: dto.calendar.timezone } : {}),
          },
          include: {
            workingWindows: { orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] },
            holidays: { orderBy: { date: 'asc' } },
          },
        });
      }

      if (dto.policies && dto.policies.length > 0) {
        for (const item of dto.policies) {
          const existingPolicy = await tx.slaPolicy.findFirst({
            where: {
              priority: item.priority,
              department: item.department ?? null,
            },
          });

          const targetCalendarId = item.is24x7 ? null : calendar?.id ?? null;

          if (existingPolicy) {
            await tx.slaPolicy.update({
              where: { id: existingPolicy.id },
              data: {
                ...(item.name ? { name: item.name } : {}),
                firstResponseMinutes: item.firstResponseMinutes,
                resolutionMinutes: item.resolutionMinutes,
                warnAtPercent: item.warnAtPercent,
                is24x7: item.is24x7,
                enabled: item.enabled,
                calendarId: targetCalendarId,
              },
            });
          } else {
            await tx.slaPolicy.create({
              data: {
                name: item.name || `${item.priority} Priority SLA`,
                priority: item.priority,
                department: item.department ?? null,
                firstResponseMinutes: item.firstResponseMinutes,
                resolutionMinutes: item.resolutionMinutes,
                warnAtPercent: item.warnAtPercent,
                is24x7: item.is24x7,
                enabled: item.enabled,
                calendarId: targetCalendarId,
              },
            });
          }
        }
      }

      const policies = await tx.slaPolicy.findMany({
        include: {
          calendar: {
            include: { workingWindows: true, holidays: true },
          },
        },
        orderBy: [{ priority: 'asc' }, { department: 'asc' }],
      });

      return { calendar, policies };
    });

    if (actor) {
      await this.auditService.record(this.prisma, {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SLA_WORKFLOW_IMPORTED',
        entityType: 'SLA',
        entityId: result.calendar?.id || 'workflow',
        summary: `Imported SLA & calendar workflow (${dto.policies?.length ?? 0} policies, ${dto.calendar?.holidays?.length ?? 0} holidays)`,
        changes: dto as unknown as Record<string, unknown>,
      });
    }

    return result;
  }

  /**
   * Returns current open/closed status of the default business calendar working window.
   */
  async getCurrentWorkingWindowStatus(now: Date = new Date()): Promise<{
    timezone: string;
    calendarName: string;
    isOpen: boolean;
    nextWindowStart: string | null;
  }> {
    const calendar = await this.prisma.businessCalendar
      .findFirst({
        where: { isDefault: true },
        include: { workingWindows: true, holidays: true },
      })
      .catch(() => null);

    if (!calendar) {
      return {
        timezone: 'Asia/Manila',
        calendarName: 'Philippines Standard (24/7 Fallback)',
        isOpen: true,
        nextWindowStart: null,
      };
    }

    const config: CalendarConfig = {
      timezone: calendar.timezone,
      workingWindows: calendar.workingWindows,
      holidays: calendar.holidays,
    };

    const status = isWithinWorkingWindow(now, config, false);
    return {
      timezone: calendar.timezone,
      calendarName: calendar.name,
      isOpen: status.isOpen,
      nextWindowStart: status.nextWindowStart
        ? status.nextWindowStart.toISOString()
        : null,
    };
  }
}
