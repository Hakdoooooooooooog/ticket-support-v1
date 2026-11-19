import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Framer Motion Exit Animation Invariants', () => {
  const componentsDir = path.resolve(__dirname, '../src/components');

  it('verifies TicketDetailDrawer wraps conditional rendering within AnimatePresence without early returns', () => {
    const filePath = path.join(componentsDir, 'tickets/ticket-detail-drawer.tsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(content).toContain('AnimatePresence');
    expect(content).toContain('exit={{');

    // Ensure early return trap is eliminated: if (!isOpen || !ticket) return null; must NOT exist before AnimatePresence
    const indexOfReturnNull = content.indexOf('if (!isOpen || !ticket) return null;');
    expect(indexOfReturnNull).toBe(-1);

    // Ensure cachedTicket pattern is implemented
    expect(content).toContain('cachedTicket');
  });

  it('verifies QuickReportDrawer wraps conditional rendering within AnimatePresence without early returns', () => {
    const filePath = path.join(componentsDir, 'tickets/quick-report-drawer.tsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(content).toContain('AnimatePresence');
    expect(content).toContain('exit={{');

    // Ensure early return trap is eliminated
    const indexOfReturnNull = content.indexOf('if (!isOpen) return null;');
    expect(indexOfReturnNull).toBe(-1);
  });

  it('verifies Modal primitive uses AnimatePresence with exit animations on overlay and content', () => {
    const filePath = path.join(componentsDir, 'ui/modal.tsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(content).toContain('AnimatePresence');
    expect(content).toContain('motion.div');
    expect(content).toContain('exit={{');
  });

  it('verifies TicketLightbox uses AnimatePresence with exit animations and cached image state', () => {
    const filePath = path.join(componentsDir, 'tickets/ticket-lightbox.tsx');
    const content = fs.readFileSync(filePath, 'utf-8');

    expect(content).toContain('AnimatePresence');
    expect(content).toContain('cachedImage');
    expect(content).toContain('exit={{');
  });

  it('verifies dropdowns and popovers (NotificationCenter, ThemeToggle, CannedResponsesMenu) use AnimatePresence', () => {
    const notificationCenter = fs.readFileSync(
      path.join(componentsDir, 'notification-center.tsx'),
      'utf-8',
    );
    expect(notificationCenter).toContain('AnimatePresence');
    expect(notificationCenter).toContain('exit={{');

    const themeToggle = fs.readFileSync(
      path.join(componentsDir, 'theme-toggle.tsx'),
      'utf-8',
    );
    expect(themeToggle).toContain('AnimatePresence');
    expect(themeToggle).toContain('exit={{');

    const cannedMenu = fs.readFileSync(
      path.join(componentsDir, 'canned-responses-menu.tsx'),
      'utf-8',
    );
    expect(cannedMenu).toContain('AnimatePresence');
    expect(cannedMenu).toContain('exit={{');
  });

  it('verifies admin mobile drawers (AdminMobileNav, AdminBottomNav, AdminSlaPolicies) use AnimatePresence with exit transitions', () => {
    const mobileNav = fs.readFileSync(
      path.join(componentsDir, 'admin/admin-mobile-nav.tsx'),
      'utf-8',
    );
    expect(mobileNav).toContain('AnimatePresence');
    expect(mobileNav).toContain('exit={{');

    const bottomNav = fs.readFileSync(
      path.join(componentsDir, 'admin/admin-bottom-nav.tsx'),
      'utf-8',
    );
    expect(bottomNav).toContain('AnimatePresence');
    expect(bottomNav).toContain('exit={{');

    const slaPolicies = fs.readFileSync(
      path.join(componentsDir, 'admin/admin-sla-policies.tsx'),
      'utf-8',
    );
    expect(slaPolicies).toContain('AnimatePresence');
    expect(slaPolicies).toContain('cachedPolicy');
    expect(slaPolicies).toContain('exit={{');
  });

  it('verifies expandables and banners (GlobalIncidentBanner, PortalKnowledgeBase, TicketCard, TicketForm) use AnimatePresence', () => {
    const incidentBanner = fs.readFileSync(
      path.join(componentsDir, 'incident-banner.tsx'),
      'utf-8',
    );
    expect(incidentBanner).toContain('AnimatePresence');
    expect(incidentBanner).toContain('exit={{');

    const knowledgeBase = fs.readFileSync(
      path.join(componentsDir, 'portal/portal-knowledge-base.tsx'),
      'utf-8',
    );
    expect(knowledgeBase).toContain('AnimatePresence');
    expect(knowledgeBase).toContain('exit={{');

    const ticketCard = fs.readFileSync(
      path.join(componentsDir, 'tickets/ticket-card.tsx'),
      'utf-8',
    );
    expect(ticketCard).toContain('AnimatePresence');
    expect(ticketCard).toContain('exit={{');

    const ticketForm = fs.readFileSync(
      path.join(componentsDir, 'forms/ticket-form.tsx'),
      'utf-8',
    );
    expect(ticketForm).toContain('AnimatePresence');
    expect(ticketForm).toContain('exit={{');
  });

  it('verifies auth & feedback components (Toaster via Sonner, TurnstileWidget, VerifyEmailForm, ForgotPasswordForm, AdminOperationalSettings) render animated exit transitions', () => {
    const toaster = fs.readFileSync(
      path.join(componentsDir, 'ui/toaster.tsx'),
      'utf-8',
    );
    expect(toaster).toContain("from 'sonner'");
    expect(toaster).toContain('position="bottom-center"');

    const turnstileWidget = fs.readFileSync(
      path.join(componentsDir, 'auth/turnstile-widget.tsx'),
      'utf-8',
    );
    expect(turnstileWidget).toContain('AnimatePresence');
    expect(turnstileWidget).toContain('exit={{');

    const verifyEmailForm = fs.readFileSync(
      path.join(componentsDir, 'auth/verify-email-form.tsx'),
      'utf-8',
    );
    expect(verifyEmailForm).toContain('AnimatePresence');
    expect(verifyEmailForm).toContain('exit={{');

    const forgotPasswordForm = fs.readFileSync(
      path.join(componentsDir, 'auth/forgot-password-form.tsx'),
      'utf-8',
    );
    expect(forgotPasswordForm).toContain('AnimatePresence');
    expect(forgotPasswordForm).toContain('exit={{');

    const operationalSettings = fs.readFileSync(
      path.join(componentsDir, 'admin/admin-operational-settings.tsx'),
      'utf-8',
    );
    expect(operationalSettings).toContain('AnimatePresence');
    expect(operationalSettings).toContain('exit={{');

    const paginationBar = fs.readFileSync(
      path.join(componentsDir, 'ui/pagination-bar.tsx'),
      'utf-8',
    );
    expect(paginationBar).toContain('AnimatePresence');
    expect(paginationBar).toContain('motion.button');
    expect(paginationBar).toContain('exit=');
  });
});
