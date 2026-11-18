import { describe, it, expect } from 'vitest';
import { buildVisiblePageNumbers } from '../ticket-pagination-bar';

describe('ticket-pagination-bar', () => {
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
});
