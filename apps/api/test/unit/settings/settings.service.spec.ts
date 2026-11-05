import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SettingsService } from '../../../src/settings/settings.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { AuditService } from '../../../src/audit/audit.service.js';

describe('SettingsService', () => {
  let service: SettingsService;
  let prisma: PrismaService;
  let auditService: AuditService;

  const mockSettings = {
    id: 'singleton',
    maxActiveTicketsPerAgent: 5,
    autoAssignEnabled: true,
    offHoursSlaDeferralEnabled: true,
    autoEscalateOnBreachEnabled: true,
    discordEnabled: false,
    discordWebhookUrl: null,
    discordRedactPii: false,
    updatedAt: new Date(),
    createdAt: new Date(),
  };

  beforeEach(() => {
    prisma = {
      systemSettings: {
        upsert: vi.fn().mockResolvedValue(mockSettings),
        update: vi.fn(),
      },
    } as unknown as PrismaService;

    auditService = {
      record: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    } as unknown as AuditService;

    service = new SettingsService(prisma, auditService);
  });

  it('retrieves singleton settings via upsert', async () => {
    const result = await service.getSettings();
    expect(prisma.systemSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'singleton' } }),
    );
    expect(result.maxActiveTicketsPerAgent).toBe(5);
  });

  it('updates settings and records an audit log entry', async () => {
    const updatedMock = { ...mockSettings, maxActiveTicketsPerAgent: 8, discordEnabled: true };
    vi.mocked(prisma.systemSettings.update).mockResolvedValue(updatedMock as any);

    const result = await service.updateSettings(
      { maxActiveTicketsPerAgent: 8, discordEnabled: true },
      { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' },
    );

    expect(prisma.systemSettings.update).toHaveBeenCalledWith({
      where: { id: 'singleton' },
      data: expect.objectContaining({ maxActiveTicketsPerAgent: 8, discordEnabled: true }),
    });

    expect(auditService.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        action: 'UPDATE_SYSTEM_SETTINGS',
        actorEmail: 'admin@example.com',
        entityId: 'singleton',
      }),
    );

    expect(result.maxActiveTicketsPerAgent).toBe(8);
  });
});
