import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Mobile layout & Demo Guide accessibility invariants', () => {
  it('allows DemoShowcaseDock clicks inside overlay drawers and portals panel on compact viewports', () => {
    const dockSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/demo/demo-showcase-dock.tsx'),
      'utf8',
    );
    expect(dockSrc).toContain('allowInsideOverlay?: boolean;');
    expect(dockSrc).toContain('createPortal(');
    expect(dockSrc).toContain('isOverlayOpen && !allowInsideOverlay');
    expect(dockSrc).toContain('fixed inset-x-3 bottom-4 z-[80]');
    expect(dockSrc).toContain('aria-label="Demo Guide"');
  });

  it('mounts DemoShowcaseDock safely inside AdminMobileNav bar and overlay footer', () => {
    const mobileNavSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/admin/admin-mobile-nav.tsx'),
      'utf8',
    );
    expect(mobileNavSrc).toContain('<DemoShowcaseDock variant="header" />');
    expect(mobileNavSrc).toContain('<DemoShowcaseDock variant="sidebar" allowInsideOverlay />');
  });

  it('keeps AppHeader sticky without conflicting relative positioning and bounds mobile NotificationCenter', () => {
    const headerSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/navigation/app-header.tsx'),
      'utf8',
    );
    expect(headerSrc).toContain(
      '<header className="sticky top-0 z-30 border-b border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-950 px-3 sm:px-6 lg:px-8 h-16 flex items-center">',
    );

    const notifSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/notification-center.tsx'),
      'utf8',
    );
    expect(notifSrc).toContain('fixed inset-x-3 top-16 sm:inset-x-auto sm:top-full sm:absolute sm:right-0');
  });
});
