import { Injectable, ForbiddenException, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { RedisCacheService } from '../common/cache/redis-cache.service.js';
import { CreateIncidentBannerDto, UpdateIncidentBannerDto } from './dto/create-incident-banner.dto.js';
import {
  buildPaginatedResult,
  normalizePaginationParams,
} from '../common/pagination/pagination.util.js';
import {
  DEMO_BASELINE_BANNER_TITLE,
  isDemoSandboxEnforced,
} from '../common/utils/demo.util.js';

@Injectable()
export class IncidentBannersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly redisCache?: RedisCacheService,
  ) {}

  async findActive() {
    const loadActive = () =>
      this.prisma.incidentBanner.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        include: {
          createdBy: {
            select: { id: true, fullName: true, email: true },
          },
        },
      });

    if (this.redisCache) {
      return this.redisCache.remember('incident-banners:active', 30, loadActive);
    }

    return loadActive();
  }

  async findAll() {
    return this.prisma.incidentBanner.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });
  }

  async findPaginated(params: { page?: unknown; limit?: unknown }) {
    const { page, limit, skip } = normalizePaginationParams(
      params.page,
      params.limit,
    );

    const [items, total] = await Promise.all([
      this.prisma.incidentBanner.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          createdBy: {
            select: { id: true, fullName: true, email: true },
          },
        },
      }),
      this.prisma.incidentBanner.count(),
    ]);

    return buildPaginatedResult(items, total, page, limit);
  }

  async findOne(id: string) {
    const banner = await this.prisma.incidentBanner.findUnique({
      where: { id },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });
    if (!banner) {
      throw new NotFoundException(`Incident banner with ID "${id}" not found`);
    }
    return banner;
  }

  async create(dto: CreateIncidentBannerDto, authorId: string) {
    const banner = await this.prisma.incidentBanner.create({
      data: {
        title: dto.title,
        message: dto.message,
        severity: dto.severity || 'WARNING',
        isActive: dto.isActive !== undefined ? dto.isActive : true,
        affectedServices: dto.affectedServices || [],
        createdById: authorId,
      },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    this.broadcastBannerChange('CREATED', banner);
    return banner;
  }

  async update(id: string, dto: UpdateIncidentBannerDto) {
    const existing = await this.findOne(id);

    if (isDemoSandboxEnforced() && existing.title === DEMO_BASELINE_BANNER_TITLE) {
      const mutatesProtectedFields =
        (dto.title !== undefined && dto.title !== DEMO_BASELINE_BANNER_TITLE) ||
        dto.isActive === false ||
        (dto.message !== undefined && dto.message !== existing.message) ||
        (dto.severity !== undefined && dto.severity !== existing.severity);
      if (mutatesProtectedFields) {
        throw new ForbiddenException(
          'Baseline demo incident banner cannot be modified or deactivated in Demo Sandbox Mode.',
        );
      }
    }

    const banner = await this.prisma.incidentBanner.update({
      where: { id },
      data: {
        ...(dto.title ? { title: dto.title } : {}),
        ...(dto.message ? { message: dto.message } : {}),
        ...(dto.severity ? { severity: dto.severity } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.affectedServices ? { affectedServices: dto.affectedServices } : {}),
      },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    this.broadcastBannerChange('UPDATED', banner);
    return banner;
  }

  async delete(id: string) {
    const existing = await this.findOne(id);
    if (isDemoSandboxEnforced() && existing.title === DEMO_BASELINE_BANNER_TITLE) {
      throw new ForbiddenException(
        'Cannot delete baseline demo incident banner in Demo Sandbox Mode.',
      );
    }

    const deleted = await this.prisma.incidentBanner.delete({
      where: { id },
    });

    this.broadcastBannerChange('DELETED', deleted);
    return { success: true, deletedId: id };
  }

  private broadcastBannerChange(action: string, banner: any) {
    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'INCIDENT_BANNER_CHANGED' as any,
        payload: {
          action,
          banner,
        },
      });
    }
  }
}
