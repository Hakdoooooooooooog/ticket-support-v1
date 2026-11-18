import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_BACKEND_PAGE_SIZE,
  MAX_BACKEND_PAGE_SIZE,
  buildPaginatedResult,
  normalizePaginationParams,
} from '../../../src/common/pagination/pagination.util.js';
import { KnowledgeBaseService } from '../../../src/knowledge-base/knowledge-base.service.js';
import { CannedResponsesService } from '../../../src/canned-responses/canned-responses.service.js';
import { IncidentBannersService } from '../../../src/incident-banners/incident-banners.service.js';
import { NotificationsService } from '../../../src/notifications/notifications.service.js';

describe('Backend Pagination Utility & Services', () => {
  describe('normalizePaginationParams', () => {
    it('defaults to page=1 and limit=5 for general collections', () => {
      expect(DEFAULT_BACKEND_PAGE_SIZE).toBe(5);
      expect(normalizePaginationParams()).toEqual({ page: 1, limit: 5, skip: 0 });
      expect(normalizePaginationParams('0', '-3')).toEqual({ page: 1, limit: 5, skip: 0 });
      expect(normalizePaginationParams('abc', 'NaN')).toEqual({ page: 1, limit: 5, skip: 0 });
    });

    it('calculates skip and caps limit at MAX_BACKEND_PAGE_SIZE', () => {
      expect(normalizePaginationParams('3', '5')).toEqual({
        page: 3,
        limit: 5,
        skip: 10,
      });
      expect(normalizePaginationParams(2, 999)).toEqual({
        page: 2,
        limit: MAX_BACKEND_PAGE_SIZE,
        skip: MAX_BACKEND_PAGE_SIZE,
      });
    });
  });

  describe('buildPaginatedResult', () => {
    it('computes totalPages and hasMore accurately', () => {
      expect(buildPaginatedResult(['a', 'b', 'c', 'd', 'e'], 12, 1, 5)).toEqual({
        items: ['a', 'b', 'c', 'd', 'e'],
        total: 12,
        page: 1,
        limit: 5,
        totalPages: 3,
        hasMore: true,
      });

      expect(buildPaginatedResult(['k', 'l'], 12, 3, 5)).toEqual({
        items: ['k', 'l'],
        total: 12,
        page: 3,
        limit: 5,
        totalPages: 3,
        hasMore: false,
      });
    });
  });

  it('paginates KnowledgeBaseService at database level with department counts', async () => {
    const mockPrisma: any = {
      knowledgeArticle: {
        findMany: vi.fn(async () => [
          {
            id: 'kb-1',
            slug: 'vpn-guide',
            title: 'VPN Guide',
            summary: 'Fix VPN',
            body: 'Body',
            steps: ['Step 1'],
            department: 'TECHNICAL_SUPPORT',
            tags: ['vpn'],
            keywords: ['vpn'],
            status: 'PUBLISHED',
            authorId: 'u-1',
            author: { id: 'u-1', fullName: 'Admin', role: 'ADMIN' },
            helpfulCount: 3,
            unhelpfulCount: 0,
            deflectionCount: 2,
            createdAt: new Date('2026-10-01T00:00:00Z'),
            updatedAt: new Date('2026-10-01T00:00:00Z'),
          },
        ]),
        count: vi.fn(async () => 11),
        groupBy: vi.fn(async () => [
          { department: 'TECHNICAL_SUPPORT', _count: { _all: 7 } },
          { department: 'GENERAL', _count: { _all: 4 } },
        ]),
      },
    };

    const kbService = new KnowledgeBaseService(mockPrisma);
    const res = await kbService.findPaginated({
      page: 2,
      limit: 5,
      department: 'TECHNICAL_SUPPORT',
      actor: { id: 'cust-1', role: 'CUSTOMER' },
    });

    expect(mockPrisma.knowledgeArticle.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 5,
        take: 5,
        where: expect.objectContaining({
          status: 'PUBLISHED',
          department: 'TECHNICAL_SUPPORT',
        }),
      }),
    );
    expect(res.total).toBe(11);
    expect(res.page).toBe(2);
    expect(res.limit).toBe(5);
    expect(res.totalPages).toBe(3);
    expect(res.hasMore).toBe(true);
    expect(res.departmentCounts).toEqual({
      total: 11,
      technicalSupport: 7,
      general: 4,
    });
  });

  it('paginates CannedResponsesService and returns category list', async () => {
    const now = new Date('2026-10-01T00:00:00Z');
    const mockPrisma: any = {
      cannedResponse: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: 'cr-1',
              category: 'Troubleshooting',
              label: 'Flush DNS',
              content: 'Run ipconfig /flushdns',
              createdById: null,
              createdAt: now,
              updatedAt: now,
            },
          ])
          .mockResolvedValueOnce([
            { category: 'Resolution' },
            { category: 'Troubleshooting' },
          ]),
        count: vi.fn(async () => 9),
      },
    };

    const crService = new CannedResponsesService(mockPrisma);
    const res = await crService.findPaginated({ page: 1, limit: 5 });

    expect(mockPrisma.cannedResponse.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ skip: 0, take: 5 }),
    );
    expect(res.total).toBe(9);
    expect(res.totalPages).toBe(2);
    expect(res.categories).toEqual(['Resolution', 'Troubleshooting']);
  });

  it('paginates IncidentBannersService via skip and take', async () => {
    const mockPrisma: any = {
      incidentBanner: {
        findMany: vi.fn(async () => [{ id: 'b-1', title: 'Maintenance' }]),
        count: vi.fn(async () => 6),
      },
    };

    const bannerService = new IncidentBannersService(mockPrisma);
    const res = await bannerService.findPaginated({ page: 2, limit: 5 });

    expect(mockPrisma.incidentBanner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 5, take: 5 }),
    );
    expect(res.total).toBe(6);
    expect(res.page).toBe(2);
    expect(res.totalPages).toBe(2);
    expect(res.hasMore).toBe(false);
  });

  it('paginates NotificationsService for a scoped user', async () => {
    const now = new Date('2026-10-01T00:00:00Z');
    const mockPrisma: any = {
      notification: {
        findMany: vi.fn(async () => [
          {
            id: 'n-1',
            userId: 'u-1',
            ticketId: 't-1',
            type: 'TICKET_ASSIGNED',
            title: 'Assigned',
            message: 'You were assigned a ticket',
            read: false,
            readAt: null,
            createdAt: now,
          },
        ]),
        count: vi
          .fn()
          .mockResolvedValueOnce(8)
          .mockResolvedValueOnce(3)
          .mockResolvedValueOnce(14),
      },
    };

    const notifService = new NotificationsService(mockPrisma);
    const res = await notifService.getPaginatedForUser('u-1', {
      page: 1,
      limit: 5,
      filter: 'UNREAD',
    });

    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-1', read: false },
        skip: 0,
        take: 5,
      }),
    );
    expect(res.total).toBe(8);
    expect(res.totalPages).toBe(2);
    expect(res.unreadCount).toBe(3);
    expect(res.totalCount).toBe(14);
  });
});
