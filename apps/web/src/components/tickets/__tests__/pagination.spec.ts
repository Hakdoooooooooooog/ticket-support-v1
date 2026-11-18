import { describe, it, expect } from 'vitest';
import { buildVisiblePageNumbers } from '../ticket-pagination-bar';
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
  computeClientPaginationSlice,
} from '../../../hooks/use-client-pagination';

describe('pagination controls & slicing', () => {
  it('returns sequential page numbers when totalPages <= 7', () => {
    expect(buildVisiblePageNumbers(1, 1)).toEqual([1]);
    expect(buildVisiblePageNumbers(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildVisiblePageNumbers(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('inserts ellipsis cleanly for large page counts', () => {
    expect(buildVisiblePageNumbers(1, 12)).toEqual([1, 2, 'ellipsis', 12]);
    expect(buildVisiblePageNumbers(6, 12)).toEqual([1, 'ellipsis', 5, 6, 7, 'ellipsis', 12]);
    expect(buildVisiblePageNumbers(12, 12)).toEqual([1, 'ellipsis', 11, 12]);
  });

  it('uses a minimum page size of 5 for non-ticket collections', () => {
    expect(DEFAULT_COLLECTION_PAGE_SIZE).toBe(5);
    expect(COLLECTION_PAGE_SIZE_OPTIONS[0]).toBe(5);
    expect(COLLECTION_PAGE_SIZE_OPTIONS).toEqual([5, 10, 25, 50]);
  });

  it('slices items per page and clamps out-of-range page numbers when filters narrow results', () => {
    const sample = Array.from({ length: 12 }, (_, idx) => `item-${idx + 1}`);

    const page1 = computeClientPaginationSlice(sample, 1, 5);
    expect(page1.total).toBe(12);
    expect(page1.totalPages).toBe(3);
    expect(page1.page).toBe(1);
    expect(page1.paginatedItems).toEqual(['item-1', 'item-2', 'item-3', 'item-4', 'item-5']);

    const page3 = computeClientPaginationSlice(sample, 3, 5);
    expect(page3.paginatedItems).toEqual(['item-11', 'item-12']);

    // Simulate filtering from 12 items down to 3 while sitting on page 3
    const narrowed = sample.slice(0, 3);
    const clamped = computeClientPaginationSlice(narrowed, 3, 5);
    expect(clamped.page).toBe(1);
    expect(clamped.totalPages).toBe(1);
    expect(clamped.paginatedItems).toEqual(['item-1', 'item-2', 'item-3']);
  });
});
