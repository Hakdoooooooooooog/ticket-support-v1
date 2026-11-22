import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import {
  KnowledgeArticle,
  KnowledgeBaseStats,
  PaginatedKnowledgeArticlesResponse,
  CreateArticleDto,
  UpdateArticleDto,
} from './knowledge-base.types.js';
import {
  buildPaginatedResult,
  normalizePaginationParams,
} from '../common/pagination/pagination.util.js';
import { INITIAL_KNOWLEDGE_ARTICLES } from '../constants/knowledge-base.constants.js';
import { isDemoSandboxEnforced } from '../common/utils/demo.util.js';
import { StartupTaskRegistry } from '../common/services/startup-task-registry.service.js';

@Injectable()
export class KnowledgeBaseService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly startupTaskRegistry?: StartupTaskRegistry,
  ) {}

  async onModuleInit() {
    if (typeof this.prisma?.knowledgeArticle?.count !== 'function') {
      return;
    }
    if (this.startupTaskRegistry) {
      this.startupTaskRegistry.register('knowledge-base-seed', () => this.seedArticlesIfEmpty());
      return;
    }
    try {
      await this.seedArticlesIfEmpty();
    } catch {
      // Non-blocking in test / migration environments
    }
  }

  private static readonly KB_STOPWORDS = new Set([
    'to',
    'in',
    'on',
    'at',
    'by',
    'of',
    'is',
    'it',
    'or',
    'as',
    'an',
    'be',
    'do',
    'my',
    'no',
    'so',
    'up',
    'the',
    'and',
    'for',
    'with',
    'not',
    'from',
    'this',
    'that',
    'into',
    'your',
    'can',
    'are',
    'was',
    'how',
    'why',
    'what',
    'when',
    'where',
    'after',
    'before',
    'unable',
    'help',
    'please',
  ]);

  private tokenizeSearchQuery(rawQuery: string): string[] {
    const rawTokens = rawQuery
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/[\s-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !KnowledgeBaseService.KB_STOPWORDS.has(t));
    return Array.from(new Set(rawTokens));
  }

  private scoreArticleRelevance(
    article: KnowledgeArticle,
    allArticles: KnowledgeArticle[],
    tokens: string[],
    normalizedPhrase: string,
  ): number {
    if (tokens.length === 0) return 0;

    const titleLower = article.title.toLowerCase();
    const summaryLower = article.summary.toLowerCase();
    const bodyLower = (article.body || '').toLowerCase();
    const stepsLower = (article.steps || []).join(' ').toLowerCase();
    const tagsLower = article.tags.map((t) => t.toLowerCase());
    const keywordsLower = article.keywords.map((k) => k.toLowerCase());

    const titleWords = new Set(titleLower.split(/[^a-z0-9]+/).filter(Boolean));
    const corpusSize = Math.max(1, allArticles.length);

    let weightedSum = 0;
    let matchedTokenCount = 0;

    for (const token of tokens) {
      let df = 0;
      for (const candidate of allArticles) {
        const hay = `${candidate.title} ${candidate.summary} ${candidate.tags.join(' ')} ${candidate.keywords.join(' ')}`.toLowerCase();
        if (hay.includes(token)) {
          df += 1;
        }
      }
      const idf = 1 + Math.log((corpusSize + 1) / (df + 0.5));

      let tokenScore = 0;
      if (titleWords.has(token)) {
        tokenScore += 12;
      } else if (titleLower.includes(token)) {
        tokenScore += 7;
      }

      if (keywordsLower.some((k) => k === token)) {
        tokenScore += 10;
      } else if (keywordsLower.some((k) => k.includes(token))) {
        tokenScore += 6;
      }

      if (tagsLower.some((t) => t === token)) {
        tokenScore += 7;
      } else if (tagsLower.some((t) => t.includes(token))) {
        tokenScore += 4;
      }

      if (summaryLower.includes(token)) {
        tokenScore += 4;
      } else if (stepsLower.includes(token) || bodyLower.includes(token)) {
        tokenScore += 2;
      }

      if (tokenScore > 0) {
        matchedTokenCount += 1;
        weightedSum += tokenScore * idf;
      }
    }

    if (matchedTokenCount === 0) {
      return 0;
    }

    if (normalizedPhrase.length >= 4) {
      if (titleLower.includes(normalizedPhrase)) {
        weightedSum += 24;
      } else if (summaryLower.includes(normalizedPhrase)) {
        weightedSum += 12;
      }
    }

    const coverage = matchedTokenCount / tokens.length;
    return Number((weightedSum * (0.35 + 0.65 * coverage)).toFixed(2));
  }

  private async seedArticlesIfEmpty(): Promise<void> {
    if (typeof this.prisma?.knowledgeArticle?.count !== 'function') {
      return;
    }
    const existing =
      typeof this.prisma.knowledgeArticle.findMany === 'function'
        ? await this.prisma.knowledgeArticle.findMany({ select: { slug: true } })
        : [];
    const existingSlugs = new Set(
      (existing || []).map((row: { slug?: string }) => row.slug).filter(Boolean),
    );
    const missing = INITIAL_KNOWLEDGE_ARTICLES.filter(
      (article) => !existingSlugs.has(article.slug),
    );
    if (missing.length === 0) {
      return;
    }

    let systemAuthor = await this.prisma.user.findFirst({
      where: { role: 'ADMIN' },
    });

    if (!systemAuthor) {
      systemAuthor = await this.prisma.user.create({
        data: {
          email: 'system.kb@ticketsupport.local',
          fullName: 'Knowledge Base System',
          passwordHash: '$2a$10$eO0...disabled...',
          role: 'ADMIN',
        },
      });
    }

    await Promise.all(
      missing.map((initial) =>
        this.prisma.knowledgeArticle.create({
          data: {
            slug: initial.slug,
            title: initial.title,
            summary: initial.summary,
            body: initial.summary,
            steps: initial.steps || [],
            department: initial.department,
            tags: initial.tags || [],
            keywords: initial.keywords || [],
            status: 'PUBLISHED',
            authorId: systemAuthor.id,
            publishedById: systemAuthor.id,
            publishedAt: new Date(),
            helpfulCount: initial.helpfulCount || 0,
            unhelpfulCount: initial.unhelpfulCount || 0,
            deflectionCount: initial.deflectionCount || 0,
          },
        }),
      ),
    );
  }

  async findAll(
    query?: string,
    department?: string,
    actor?: { id: string; role: string },
    statusFilter?: string,
  ): Promise<KnowledgeArticle[]> {
    const isStaff = actor && (actor.role === 'ADMIN' || actor.role === 'AGENT');
    const where: any = {};

    if (isStaff && statusFilter && statusFilter !== 'ALL') {
      where.status = statusFilter;
    } else if (!isStaff) {
      where.status = 'PUBLISHED';
    }

    if (department && department !== 'ALL') {
      where.department = department;
    }

    if (typeof this.prisma?.knowledgeArticle?.findMany !== 'function') {
      return [];
    }

    const records = await this.prisma.knowledgeArticle.findMany({
      where,
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        publishedBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
    });

    let mapped = records.map((r) => this.mapRecord(r));

    if (query && query.trim().length > 0) {
      const tokens = this.tokenizeSearchQuery(query);
      const normalizedPhrase = query.trim().toLowerCase();

      if (tokens.length > 0) {
        const scored = mapped.map((article) => ({
          article,
          score: this.scoreArticleRelevance(article, mapped, tokens, normalizedPhrase),
        }));

        mapped = scored
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((item) => item.article);
      }
    }

    return mapped;
  }

  async findPaginated(params: {
    search?: string;
    department?: string;
    status?: string;
    page?: unknown;
    limit?: unknown;
    actor?: { id: string; role: string };
  }): Promise<PaginatedKnowledgeArticlesResponse> {
    const { page, limit, skip } = normalizePaginationParams(
      params.page,
      params.limit,
    );
    const isStaff =
      params.actor &&
      (params.actor.role === 'ADMIN' || params.actor.role === 'AGENT');

    const roleScopedWhere: any = {};
    if (isStaff && params.status && params.status !== 'ALL') {
      roleScopedWhere.status = params.status;
    } else if (!isStaff) {
      roleScopedWhere.status = 'PUBLISHED';
    }

    const where: any = { ...roleScopedWhere };
    if (params.department && params.department !== 'ALL') {
      where.department = params.department;
    }

    const trimmedSearch = params.search?.trim();
    if (trimmedSearch) {
      const tokens = this.tokenizeSearchQuery(trimmedSearch);
      const tagVariants = Array.from(
        new Set(
          tokens.flatMap((t) => [
            t,
            t.toUpperCase(),
            t.charAt(0).toUpperCase() + t.slice(1),
          ]),
        ),
      );
      where.OR = [
        { title: { contains: trimmedSearch, mode: 'insensitive' } },
        { summary: { contains: trimmedSearch, mode: 'insensitive' } },
        { slug: { contains: trimmedSearch, mode: 'insensitive' } },
        ...tokens.map((t) => ({ title: { contains: t, mode: 'insensitive' } })),
        ...tokens.map((t) => ({ summary: { contains: t, mode: 'insensitive' } })),
        ...(tagVariants.length > 0
          ? [{ tags: { hasSome: tagVariants } }, { keywords: { hasSome: tokens } }]
          : []),
      ];
    }

    if (typeof this.prisma?.knowledgeArticle?.findMany !== 'function') {
      return {
        ...buildPaginatedResult<KnowledgeArticle>([], 0, page, limit),
        departmentCounts: { total: 0, technicalSupport: 0, general: 0 },
      };
    }

    const [records, total, deptGroups] = await Promise.all([
      this.prisma.knowledgeArticle.findMany({
        where,
        include: {
          author: { select: { id: true, fullName: true, role: true } },
          publishedBy: { select: { id: true, fullName: true } },
        },
        orderBy: [{ updatedAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.knowledgeArticle.count({ where }),
      typeof this.prisma.knowledgeArticle.groupBy === 'function'
        ? this.prisma.knowledgeArticle.groupBy({
            by: ['department'],
            where: roleScopedWhere,
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

    let technicalSupport = 0;
    let general = 0;
    for (const row of deptGroups as Array<{
      department: string;
      _count: { _all: number };
    }>) {
      if (row.department === 'TECHNICAL_SUPPORT') {
        technicalSupport = row._count._all;
      } else if (row.department === 'GENERAL') {
        general = row._count._all;
      }
    }

    const mapped = records.map((r) => this.mapRecord(r));
    return {
      ...buildPaginatedResult(mapped, total, page, limit),
      departmentCounts: {
        total: technicalSupport + general,
        technicalSupport,
        general,
      },
    };
  }

  async findByIdOrSlug(
    idOrSlug: string,
    actor?: { id: string; role: string },
  ): Promise<KnowledgeArticle> {
    if (typeof this.prisma?.knowledgeArticle?.findFirst !== 'function') {
      throw new NotFoundException(`Knowledge base article '${idOrSlug}' not found.`);
    }

    const record = await this.prisma.knowledgeArticle.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        publishedBy: { select: { id: true, fullName: true } },
      },
    });

    if (!record) {
      throw new NotFoundException(`Knowledge base article '${idOrSlug}' not found.`);
    }

    const isStaff = actor && (actor.role === 'ADMIN' || actor.role === 'AGENT');
    if (record.status !== 'PUBLISHED' && !isStaff) {
      throw new NotFoundException(`Knowledge base article '${idOrSlug}' not found.`);
    }

    return this.mapRecord(record);
  }

  async create(dto: CreateArticleDto, authorId: string): Promise<KnowledgeArticle> {
    const baseSlug = (dto.title || 'guide')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const slug = `${baseSlug}-${Date.now().toString().slice(-5)}`;

    const created = await this.prisma.knowledgeArticle.create({
      data: {
        slug,
        title: dto.title.trim(),
        summary: dto.summary.trim(),
        body: dto.body?.trim() || dto.summary.trim(),
        steps: dto.steps || [],
        department: dto.department,
        tags: dto.tags || [],
        keywords: dto.keywords || [],
        status: 'DRAFT',
        authorId,
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
      },
    });

    return this.mapRecord(created);
  }

  async update(
    id: string,
    dto: UpdateArticleDto,
    actor: { id: string; role: string },
  ): Promise<KnowledgeArticle> {
    const existing = await this.prisma.knowledgeArticle.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException(`Knowledge base article '${id}' not found.`);
    }

    if (
      isDemoSandboxEnforced() &&
      INITIAL_KNOWLEDGE_ARTICLES.some((a) => a.slug === existing.slug)
    ) {
      throw new ForbiddenException(
        'Baseline showcase knowledge base articles cannot have their titles or content modified in Demo Mode.',
      );
    }

    if (actor.role === 'AGENT' && existing.authorId !== actor.id) {
      throw new ForbiddenException('Support agents can only edit their own draft articles.');
    }

    if (actor.role === 'AGENT' && existing.status === 'PUBLISHED') {
      throw new ForbiddenException('Only administrators can modify published articles.');
    }

    const updated = await this.prisma.knowledgeArticle.update({
      where: { id },
      data: {
        ...(dto.title ? { title: dto.title.trim() } : {}),
        ...(dto.summary ? { summary: dto.summary.trim() } : {}),
        ...(dto.body !== undefined ? { body: dto.body.trim() } : {}),
        ...(dto.steps ? { steps: dto.steps } : {}),
        ...(dto.department ? { department: dto.department } : {}),
        ...(dto.tags ? { tags: dto.tags } : {}),
        ...(dto.keywords ? { keywords: dto.keywords } : {}),
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        publishedBy: { select: { id: true, fullName: true } },
      },
    });

    return this.mapRecord(updated);
  }

  async publish(id: string, publisherId: string): Promise<KnowledgeArticle> {
    const existing = await this.prisma.knowledgeArticle.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Knowledge base article '${id}' not found.`);
    }

    if (
      isDemoSandboxEnforced() &&
      INITIAL_KNOWLEDGE_ARTICLES.some((a) => a.slug === existing.slug)
    ) {
      throw new ForbiddenException(
        'Baseline showcase knowledge base articles cannot have their publication status modified in Demo Mode.',
      );
    }

    const updated = await this.prisma.knowledgeArticle.update({
      where: { id },
      data: {
        status: 'PUBLISHED',
        publishedById: publisherId,
        publishedAt: new Date(),
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        publishedBy: { select: { id: true, fullName: true } },
      },
    });

    return this.mapRecord(updated);
  }

  async archive(id: string): Promise<KnowledgeArticle> {
    const existing = await this.prisma.knowledgeArticle.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Knowledge base article '${id}' not found.`);
    }

    if (
      isDemoSandboxEnforced() &&
      INITIAL_KNOWLEDGE_ARTICLES.some((a) => a.slug === existing.slug)
    ) {
      throw new ForbiddenException(
        'Baseline showcase knowledge base articles cannot be archived in Demo Mode.',
      );
    }

    const updated = await this.prisma.knowledgeArticle.update({
      where: { id },
      data: {
        status: 'ARCHIVED',
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        publishedBy: { select: { id: true, fullName: true } },
      },
    });

    return this.mapRecord(updated);
  }

  async delete(id: string): Promise<{ success: boolean; id: string }> {
    const existing = await this.prisma.knowledgeArticle.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Knowledge base article '${id}' not found.`);
    }

    const isBaseline = INITIAL_KNOWLEDGE_ARTICLES.some(
      (article) => article.slug === existing.slug,
    );
    if (isBaseline && isDemoSandboxEnforced()) {
      throw new ForbiddenException(
        'Baseline showcase knowledge base articles cannot be deleted in Demo Mode.',
      );
    }

    await this.prisma.knowledgeArticle.delete({ where: { id } });
    return { success: true, id };
  }

  async recordFeedback(
    idOrSlug: string,
    helpful: boolean,
    userId: string,
  ): Promise<KnowledgeArticle> {
    const article = await this.findByIdOrSlug(idOrSlug);

    if (
      typeof this.prisma?.$transaction !== 'function' ||
      typeof this.prisma?.articleFeedback?.findUnique !== 'function'
    ) {
      if (helpful) article.helpfulCount += 1;
      else article.unhelpfulCount += 1;
      article.updatedAt = new Date().toISOString();
      return article;
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.articleFeedback.findUnique({
        where: {
          articleId_userId: {
            articleId: article.id,
            userId,
          },
        },
      });

      if (existing) {
        if (existing.helpful === helpful) {
          // No-op if user voted the same way again
          return article;
        }

        await tx.articleFeedback.update({
          where: {
            articleId_userId: {
              articleId: article.id,
              userId,
            },
          },
          data: { helpful },
        });

        const updated = await tx.knowledgeArticle.update({
          where: { id: article.id },
          data: helpful
            ? {
                helpfulCount: { increment: 1 },
                unhelpfulCount: { decrement: 1 },
              }
            : {
                helpfulCount: { decrement: 1 },
                unhelpfulCount: { increment: 1 },
              },
          include: {
            author: { select: { id: true, fullName: true, role: true } },
            publishedBy: { select: { id: true, fullName: true } },
          },
        });

        return this.mapRecord(updated);
      }

      await tx.articleFeedback.create({
        data: {
          articleId: article.id,
          userId,
          helpful,
        },
      });

      const updated = await tx.knowledgeArticle.update({
        where: { id: article.id },
        data: helpful
          ? { helpfulCount: { increment: 1 } }
          : { unhelpfulCount: { increment: 1 } },
        include: {
          author: { select: { id: true, fullName: true, role: true } },
          publishedBy: { select: { id: true, fullName: true } },
        },
      });

      return this.mapRecord(updated);
    });
  }

  async recordDeflection(idOrSlug: string, userId?: string): Promise<KnowledgeArticle> {
    const article = await this.findByIdOrSlug(idOrSlug);

    const deflectionPromise = typeof this.prisma?.articleDeflection?.create === 'function'
      ? this.prisma.articleDeflection.create({
          data: {
            articleId: article.id,
            userId: userId || null,
          },
        })
      : Promise.resolve(null);

    const updatePromise = typeof this.prisma?.knowledgeArticle?.update === 'function'
      ? this.prisma.knowledgeArticle.update({
          where: { id: article.id },
          data: {
            deflectionCount: { increment: 1 },
          },
          include: {
            author: { select: { id: true, fullName: true, role: true } },
            publishedBy: { select: { id: true, fullName: true } },
          },
        })
      : Promise.resolve(null);

    const [, updated] = await Promise.all([deflectionPromise, updatePromise]);

    if (updated) {
      return this.mapRecord(updated);
    }

    article.deflectionCount += 1;
    article.updatedAt = new Date().toISOString();
    return article;
  }

  async getStats(): Promise<KnowledgeBaseStats> {
    if (typeof this.prisma?.knowledgeArticle?.count !== 'function') {
      return {
        totalArticles: 0,
        technicalArticles: 0,
        generalArticles: 0,
        totalHelpfulVotes: 0,
        totalDeflections: 0,
      };
    }

    const [totalArticles, technicalArticles, generalArticles, aggregates] = await Promise.all([
      this.prisma.knowledgeArticle.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.knowledgeArticle.count({
        where: { status: 'PUBLISHED', department: 'TECHNICAL_SUPPORT' },
      }),
      this.prisma.knowledgeArticle.count({
        where: { status: 'PUBLISHED', department: 'GENERAL' },
      }),
      this.prisma.knowledgeArticle.aggregate({
        _sum: {
          helpfulCount: true,
          deflectionCount: true,
        },
        where: { status: 'PUBLISHED' },
      }),
    ]);

    return {
      totalArticles,
      technicalArticles,
      generalArticles,
      totalHelpfulVotes: aggregates._sum.helpfulCount || 0,
      totalDeflections: aggregates._sum.deflectionCount || 0,
    };
  }

  private mapRecord(record: any): KnowledgeArticle {
    return {
      id: record.id,
      slug: record.slug,
      title: record.title,
      department: record.department,
      summary: record.summary,
      body: record.body || record.summary,
      steps: record.steps || [],
      tags: record.tags || [],
      keywords: record.keywords || [],
      status: record.status,
      authorId: record.authorId,
      authorName: record.author?.fullName || 'Staff Member',
      publishedById: record.publishedById,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
      helpfulCount: record.helpfulCount,
      unhelpfulCount: record.unhelpfulCount,
      deflectionCount: record.deflectionCount,
      readTime: `${Math.max(1, Math.ceil((record.steps?.length || 1) * 0.5 + 1))} min read`,
      createdAt: record.createdAt ? record.createdAt.toISOString() : undefined,
      updatedAt: record.updatedAt ? record.updatedAt.toISOString() : new Date().toISOString(),
    };
  }
}
