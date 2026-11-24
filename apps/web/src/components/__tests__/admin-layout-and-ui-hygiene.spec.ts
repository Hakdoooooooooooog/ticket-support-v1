import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatTicketDateTime,
  formatCommentTime,
  formatLastUpdatedTimestamp,
  detectUserTimezone,
  getDetectedTimezoneInfo,
  DISPLAY_TIMEZONE_ABBR,
  DISPLAY_TIMEZONE_LABEL,
} from '@lib/helpers';

describe('Admin layout, DOM hygiene, copy & timezone formatting (D-09, D-11, D-18, D-19, D-20, D-24, D-25, D-26)', () => {
  it('ensures AuthContainer returns null once authenticated and DemoShowcaseDock mounts panel lazily (D-09)', () => {
    const landingPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../../app/page.tsx'),
      'utf8',
    );
    expect(landingPageSrc).toContain('if (isSessionVerified && storedUser)');

    const dockSrc = fs.readFileSync(
      path.resolve(__dirname, '../demo/demo-showcase-dock.tsx'),
      'utf8',
    );
    expect(dockSrc).toContain('{isOpen && (');
    expect(dockSrc).not.toContain('login-email');
    expect(dockSrc).not.toContain('bottom-4 right-4');
    expect(dockSrc).toContain('ticketsupport:overlay-change');
    expect(dockSrc).toContain('variant?: "sidebar" | "header"');
  });

  it('renders a single Operational System Settings heading and single Save button (D-25)', () => {
    const adminPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../../app/admin/page.tsx'),
      'utf8',
    );
    expect(adminPageSrc).toContain('Operational System Settings');

    const settingsSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-operational-settings.tsx'),
      'utf8',
    );
    expect(settingsSrc).not.toContain('Operational System Settings');
    expect(settingsSrc).not.toContain('Save Operational Settings');
    expect(settingsSrc).not.toContain('Save Changes');
    const saveButtonMatches = settingsSrc.match(/data-testid="save-operational-settings-btn"/g) ?? [];
    expect(saveButtonMatches).toHaveLength(1);
  });

  it('swaps + icon for X when AdminIncidentBanners toggles to Cancel (D-26)', () => {
    const bannersSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-incident-banners.tsx'),
      'utf8',
    );
    const toggleBlock =
      bannersSrc.match(/data-testid="create-incident-banner-btn"[\s\S]*?<\/Button>/)?.[0] ?? '';
    expect(toggleBlock).toContain('showCreateForm ?');
    expect(toggleBlock).toContain('<X className="size-3.5" />');
    expect(toggleBlock).toContain('<Plus className="size-3.5" />');
    expect(toggleBlock).toMatch(/showCreateForm\s*\?\s*\([\s\S]*?<X[\s\S]*?Cancel[\s\S]*?\)\s*:\s*\([\s\S]*?<Plus/);
  });

  it('separates Customer reply and Details amended badges in TicketCommentThread (D-19)', () => {
    const threadSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-comment-thread.tsx'),
      'utf8',
    );
    const helpersSrc = fs.readFileSync(
      path.resolve(__dirname, '../../lib/helpers.ts'),
      'utf8',
    );
    expect(helpersSrc).toContain("kind: 'CUSTOMER_REPLY'");
    expect(helpersSrc).toContain("badgeLabel: 'Customer reply'");
    expect(helpersSrc).toContain("kind: 'AMENDMENT'");
    expect(helpersSrc).toContain("badgeLabel: 'Details amended'");
    expect(threadSrc).toContain("parsed.badgeLabel");
    expect(threadSrc).not.toContain('>Amendment<');
  });

  it('enforces sidebar flex-1 min-h-0 scrolling, drawer truncation, updated copy, custom filters, and PHT timestamps (D-11, D-18, D-19, D-20, D-24)', () => {
    const sidebarSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-sidebar.tsx'),
      'utf8',
    );
    expect(sidebarSrc).toContain('flex-1 min-h-0');
    expect(sidebarSrc).toContain('overflow-y-auto');
    expect(sidebarSrc).toContain('Sign out');
    expect(sidebarSrc).not.toContain('Sign Out');

    const mobileNavSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-mobile-nav.tsx'),
      'utf8',
    );
    expect(mobileNavSrc.match(/\bSign out\b/g) ?? []).toHaveLength(1);

    const authCardSrc = fs.readFileSync(
      path.resolve(__dirname, '../auth/auth-card.tsx'),
      'utf8',
    );
    expect(authCardSrc).toContain('Demo Sandbox · Auth Locked:');
    expect(authCardSrc).not.toContain('Read-Only Preview');

    const registerSrc = fs.readFileSync(
      path.resolve(__dirname, '../auth/register-form.tsx'),
      'utf8',
    );
    expect(registerSrc).not.toContain('Registration disabled in Demo Mode');

    const showcaseSrc = fs.readFileSync(
      path.resolve(__dirname, '../demo/landing-showcase-panel.tsx'),
      'utf8',
    );
    expect(showcaseSrc).not.toContain('enabled in full deployments');

    const appHeaderSrc = fs.readFileSync(
      path.resolve(__dirname, '../navigation/app-header.tsx'),
      'utf8',
    );
    expect(appHeaderSrc).toContain('New ticket');
    expect(appHeaderSrc).not.toContain('Report a ticket');

    const filtersSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-ticket-filters.tsx'),
      'utf8',
    );
    expect(filtersSrc).toContain('FilterSelect');
    expect(filtersSrc).not.toContain('<select');

    const iso = '2026-11-22T09:30:00.000Z';
    const tzInfo = getDetectedTimezoneInfo(new Date(iso));
    expect(tzInfo.timeZone).toBe(detectUserTimezone());
    expect(formatTicketDateTime(iso)).toContain(tzInfo.abbr);
    expect(formatCommentTime(iso)).toContain(tzInfo.abbr);
    expect(formatLastUpdatedTimestamp(iso)).toContain(DISPLAY_TIMEZONE_ABBR);
    expect(DISPLAY_TIMEZONE_LABEL).toContain('/ Local');
  });

  it('enforces pointer and disabled cursor states globally on interactive elements', () => {
    const globalsCss = fs.readFileSync(
      path.resolve(__dirname, '../../app/globals.css'),
      'utf8',
    );
    expect(globalsCss).toContain('button:not(:disabled)');
    expect(globalsCss).toContain('[role="button"]:not([aria-disabled="true"])');
    expect(globalsCss).toContain('cursor: pointer;');
    expect(globalsCss).toContain('button:disabled');
    expect(globalsCss).toContain('cursor: not-allowed;');

    const buttonSrc = fs.readFileSync(
      path.resolve(__dirname, '../ui/button.tsx'),
      'utf8',
    );
    expect(buttonSrc).toContain('cursor-pointer');
    expect(buttonSrc).toContain('disabled:cursor-not-allowed');
  });

  it('mounts BackToTopCta at the main layout root centered horizontally without per-component left offset math', () => {
    const providersSrc = fs.readFileSync(
      path.resolve(__dirname, '../../app/providers.tsx'),
      'utf8',
    );
    expect(providersSrc).toContain('<BackToTopCta />');

    const backToTopSrc = fs.readFileSync(
      path.resolve(__dirname, '../ui/back-to-top-cta.tsx'),
      'utf8',
    );
    expect(backToTopSrc).toContain('left-1/2');
    expect(backToTopSrc).toContain('Back to top');

    const paginationSrc = fs.readFileSync(
      path.resolve(__dirname, '../ui/pagination-bar.tsx'),
      'utf8',
    );
    expect(paginationSrc).not.toContain('floatingCta');
    expect(paginationSrc).not.toContain('Back to latest');
  });

  it('wraps resolved-ticket action rows on /portal and singularizes 1 ticket on /admin?tab=team (D-27)', () => {
    const drawerSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-detail-drawer.tsx'),
      'utf8',
    );
    expect(drawerSrc).toContain(
      'className="flex flex-wrap items-center justify-end gap-2 max-w-full self-end sm:self-center sm:shrink-0"',
    );

    const cardSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-card.tsx'),
      'utf8',
    );
    expect(cardSrc).not.toContain('enableInlineAccordion');
    expect(cardSrc).toContain('<TicketCardHeader');

    const csatSrc = fs.readFileSync(
      path.resolve(__dirname, '../csat-rating-widget.tsx'),
      'utf8',
    );
    expect(csatSrc).toContain('className="flex flex-wrap items-center justify-end gap-2"');

    const teamSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-team-management.tsx'),
      'utf8',
    );
    expect(teamSrc).toContain('{activeCount} {activeCount === 1 ? "ticket" : "tickets"}');
    expect(teamSrc).not.toContain('{activeCount} tickets');

    const demoShowcaseSrc = fs.readFileSync(
      path.resolve(__dirname, '../../lib/demo-showcase.ts'),
      'utf8',
    );
    expect(demoShowcaseSrc).toContain('/health/live');
  });

  it('prevents portal redirect workspace-sync cancellation and hides Agent-inaccurate sidebar pills', () => {
    const portalPageSrc = fs.readFileSync(
      path.resolve(__dirname, '../../app/portal/page.tsx'),
      'utf8',
    );
    expect(portalPageSrc).toContain(
      'enabled: isSessionVerified && Boolean(user) && user?.role !== "AGENT"',
    );

    const workspaceSyncSrc = fs.readFileSync(
      path.resolve(__dirname, '../../hooks/use-workspace-sync.ts'),
      'utf8',
    );
    expect(workspaceSyncSrc).toContain('queryFn: ({ signal: querySignal }) =>');
    expect(workspaceSyncSrc).toContain('isCanceledRequest(err) && !signal.aborted');
    expect(workspaceSyncSrc).toContain('queryClient.resetQueries({ queryKey: options.queryKey, exact: true })');

    const sidebarSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-sidebar.tsx'),
      'utf8',
    );
    expect(sidebarSrc).not.toContain('mine');
    expect(sidebarSrc).toContain('{user?.role === "ADMIN" && (');

    const mobileNavSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-mobile-nav.tsx'),
      'utf8',
    );
    expect(mobileNavSrc).not.toContain('mine');
  });
});
