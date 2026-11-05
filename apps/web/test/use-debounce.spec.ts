import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { debounce } from '../src/hooks/use-debounce';

describe('Debounce Functionality & Search Component Adoption', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('debounces rapid calls and only triggers the last invocation after the delay', () => {
    const fn = vi.fn();
    const debouncedFn = debounce(fn, 300);

    debouncedFn('call 1');
    debouncedFn('call 2');
    debouncedFn('call 3');

    expect(fn).not.toHaveBeenCalled();

    // Advance 200ms (not yet 300ms)
    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();

    // Advance remaining 100ms
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('call 3');
  });

  it('cancels scheduled debounced execution when cancel() is called', () => {
    const fn = vi.fn();
    const debouncedFn = debounce(fn, 300);

    debouncedFn('will cancel');
    vi.advanceTimersByTime(150);
    debouncedFn.cancel();
    vi.advanceTimersByTime(200);

    expect(fn).not.toHaveBeenCalled();
  });

  it('verifies all search components in apps/web adopt useDebounce', () => {
    const componentsToCheck = [
      'components/admin/admin-audit-logs.tsx',
      'components/admin/admin-canned-responses.tsx',
      'components/admin/admin-knowledge-base.tsx',
      'components/admin/admin-ticket-filters.tsx',
      'components/portal/portal-knowledge-base.tsx',
      'components/ticket-list.tsx',
      'components/notifications/notification-filters.tsx',
      'app/admin/page.tsx',
    ];

    for (const relPath of componentsToCheck) {
      const fullPath = path.resolve(__dirname, '../src', relPath);
      const content = fs.readFileSync(fullPath, 'utf-8');
      expect(
        content,
        `Expected ${relPath} to import and use useDebounce`,
      ).toContain('useDebounce');
    }
  });
});
