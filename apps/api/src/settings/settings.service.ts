import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { UpdateOperationalSettingsDto } from './dto/settings.dto.js';

export interface SystemSettingsData {
  id: string;
  maxActiveTicketsPerAgent: number;
  autoAssignEnabled: boolean;
  offHoursSlaDeferralEnabled: boolean;
  autoEscalateOnBreachEnabled: boolean;
  discordEnabled: boolean;
  discordWebhookUrl: string | null;
  discordRedactPii: boolean;
  updatedAt: Date;
  createdAt: Date;
}

const DEFAULT_SETTINGS = {
  id: 'singleton',
  maxActiveTicketsPerAgent: 5,
  autoAssignEnabled: true,
  offHoursSlaDeferralEnabled: true,
  autoEscalateOnBreachEnabled: true,
  discordEnabled: false,
  discordWebhookUrl: null,
  discordRedactPii: false,
};

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getSettings(): Promise<SystemSettingsData> {
    const settings = await this.prisma.systemSettings.upsert({
      where: { id: 'singleton' },
      update: {},
      create: DEFAULT_SETTINGS,
    });
    return settings;
  }

  async updateSettings(
    dto: UpdateOperationalSettingsDto,
    actor: { id?: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER'; ip?: string },
  ): Promise<SystemSettingsData> {
    const current = await this.getSettings();

    const updated = await this.prisma.systemSettings.update({
      where: { id: 'singleton' },
      data: {
        ...(dto.maxActiveTicketsPerAgent !== undefined && {
          maxActiveTicketsPerAgent: dto.maxActiveTicketsPerAgent,
        }),
        ...(dto.autoAssignEnabled !== undefined && {
          autoAssignEnabled: dto.autoAssignEnabled,
        }),
        ...(dto.offHoursSlaDeferralEnabled !== undefined && {
          offHoursSlaDeferralEnabled: dto.offHoursSlaDeferralEnabled,
        }),
        ...(dto.autoEscalateOnBreachEnabled !== undefined && {
          autoEscalateOnBreachEnabled: dto.autoEscalateOnBreachEnabled,
        }),
        ...(dto.discordEnabled !== undefined && {
          discordEnabled: dto.discordEnabled,
        }),
        ...(dto.discordWebhookUrl !== undefined && {
          discordWebhookUrl: dto.discordWebhookUrl,
        }),
        ...(dto.discordRedactPii !== undefined && {
          discordRedactPii: dto.discordRedactPii,
        }),
      },
    });

    const changedFields: Record<string, { before: unknown; after: unknown }> = {};
    for (const key of Object.keys(dto) as Array<keyof UpdateOperationalSettingsDto>) {
      if (dto[key] !== undefined && dto[key] !== (current as any)[key]) {
        changedFields[key] = {
          before: (current as any)[key],
          after: dto[key],
        };
      }
    }

    if (Object.keys(changedFields).length > 0) {
      await this.auditService.record(this.prisma, {
        actorId: actor.id || null,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'UPDATE_SYSTEM_SETTINGS',
        entityType: 'SystemSettings',
        entityId: 'singleton',
        summary: `Updated operational settings: ${Object.keys(changedFields).join(', ')}`,
        changes: changedFields,
        ip: actor.ip || null,
      });
    }

    return updated;
  }
}
