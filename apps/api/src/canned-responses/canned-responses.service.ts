import {
  Injectable,
  OnModuleInit,
  NotFoundException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { isDemoSandboxEnforced } from '../common/utils/demo.util.js';
import { StartupTaskRegistry } from '../common/services/startup-task-registry.service.js';
import { INITIAL_CANNED_RESPONSES } from '../constants/canned-responses.constants.js';
import {
  CreateCannedResponseInput,
  UpdateCannedResponseInput,
  CannedResponseResponse,
} from './dto/canned-response.dto.js';
import {
  PaginatedResult,
  buildPaginatedResult,
  normalizePaginationParams,
} from '../common/pagination/pagination.util.js';

export const INITIAL_DEFAULT_TEMPLATES = INITIAL_CANNED_RESPONSES;

@Injectable()
export class CannedResponsesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly startupTaskRegistry?: StartupTaskRegistry,
  ) {}

  async onModuleInit() {
    if (this.startupTaskRegistry) {
      this.startupTaskRegistry.register('canned-responses-seed', () => this.seedDefaultsIfEmpty());
      return;
    }
    try {
      await this.seedDefaultsIfEmpty();
    } catch {
      // Non-blocking in case migration is running
    }
  }

  private async seedDefaultsIfEmpty(): Promise<void> {
    if (typeof this.prisma?.cannedResponse?.count !== 'function') return;
    const count = await this.prisma.cannedResponse.count();
    if (count === 0) {
      await Promise.all(
        INITIAL_CANNED_RESPONSES.map((template) =>
          this.prisma.cannedResponse.create({
            data: {
              category: template.category,
              label: template.label,
              content: template.content,
              createdById: null,
            },
          }),
        ),
      );
    }
  }

  async findAll(): Promise<CannedResponseResponse[]> {
    const list = await this.prisma.cannedResponse.findMany({
      orderBy: [{ category: 'asc' }, { label: 'asc' }],
    });

    return list.map((item) => this.mapRecord(item));
  }

  async findPaginated(params: {
    category?: string;
    search?: string;
    page?: unknown;
    limit?: unknown;
  }): Promise<PaginatedResult<CannedResponseResponse> & { categories: string[] }> {
    const { page, limit, skip } = normalizePaginationParams(
      params.page,
      params.limit,
    );

    const where: any = {};
    if (params.category && params.category !== 'ALL') {
      where.category = params.category;
    }

    const trimmedSearch = params.search?.trim();
    if (trimmedSearch) {
      where.OR = [
        { label: { contains: trimmedSearch, mode: 'insensitive' } },
        { content: { contains: trimmedSearch, mode: 'insensitive' } },
        { category: { contains: trimmedSearch, mode: 'insensitive' } },
      ];
    }

    const [list, total, distinctCategories] = await Promise.all([
      this.prisma.cannedResponse.findMany({
        where,
        orderBy: [{ category: 'asc' }, { label: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.cannedResponse.count({ where }),
      this.prisma.cannedResponse.findMany({
        distinct: ['category'],
        select: { category: true },
        orderBy: { category: 'asc' },
      }),
    ]);

    return {
      ...buildPaginatedResult(
        list.map((item) => this.mapRecord(item)),
        total,
        page,
        limit,
      ),
      categories: distinctCategories.map((c) => c.category),
    };
  }

  private mapRecord(item: any): CannedResponseResponse {
    return {
      id: item.id,
      category: item.category,
      label: item.label,
      content: item.content,
      isSystem: !item.createdById,
      createdById: item.createdById,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  async create(input: CreateCannedResponseInput, userId?: string): Promise<CannedResponseResponse> {
    const created = await this.prisma.cannedResponse.create({
      data: {
        category: input.category.trim(),
        label: input.label.trim(),
        content: input.content.trim(),
        createdById: userId || null,
      },
    });

    return {
      id: created.id,
      category: created.category,
      label: created.label,
      content: created.content,
      isSystem: !created.createdById,
      createdById: created.createdById,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async update(id: string, input: UpdateCannedResponseInput): Promise<CannedResponseResponse> {
    const existing = await this.prisma.cannedResponse.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Canned response template with ID ${id} not found`);
    }

    if (isDemoSandboxEnforced() && !existing.createdById) {
      throw new ForbiddenException(
        'System baseline canned response templates cannot be modified in Demo Mode.',
      );
    }

    const updated = await this.prisma.cannedResponse.update({
      where: { id },
      data: {
        ...(input.category ? { category: input.category.trim() } : {}),
        ...(input.label ? { label: input.label.trim() } : {}),
        ...(input.content ? { content: input.content.trim() } : {}),
      },
    });

    return {
      id: updated.id,
      category: updated.category,
      label: updated.label,
      content: updated.content,
      isSystem: !updated.createdById,
      createdById: updated.createdById,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async delete(id: string): Promise<{ success: boolean; id: string }> {
    const existing = await this.prisma.cannedResponse.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Canned response template with ID ${id} not found`);
    }

    if (!existing.createdById && isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'System baseline canned response templates cannot be deleted in Demo Mode.',
      );
    }

    await this.prisma.cannedResponse.delete({ where: { id } });
    return { success: true, id };
  }
}
