import { describe, it, expect } from 'vitest';
import { isValidElement } from 'react';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DemoAccountsBar } from '../src/components/auth/demo-accounts-bar';
import { useTicketsStore } from '../src/store/tickets.store';
import {
  DEMO_ACTION_COOLDOWN_MS,
  DEMO_PERSONAS,
  isDemoActionCoolingDown,
  releaseDemoActionLock,
  resetDemoActionLockForTests,
  tryAcquireDemoActionLock,
} from '../src/lib/demo-showcase';

describe('Demo Accounts Showcase Security Guard', () => {
  it('returns null when neither runtime demo mode nor local dev accounts are active', () => {
    const element = DemoAccountsBar({ isDemoMode: false, onSelectAccount: () => {} });
    expect(element).toBeNull();
  });

  it('returns a valid React element wrapping passwordless options when runtime demo mode or local dev accounts are active', () => {
    const demoElement = DemoAccountsBar({ isDemoMode: true });
    expect(demoElement).not.toBeNull();
    expect(isValidElement(demoElement)).toBe(true);

    const devQuickFillElement = DemoAccountsBar({
      isDemoMode: false,
      onSelectAccount: () => {},
      devAccounts: [{ email: 'admin@ticketsupport.local', role: 'ADMIN' }],
    });
    expect(devQuickFillElement).not.toBeNull();
    expect(isValidElement(devQuickFillElement)).toBe(true);
  });

  it('derives sandbox visibility strictly from backend runtime config without static NEXT_PUBLIC_HIDE_DEMO_MODE flags', () => {
    const demoShowcaseSrc = readFileSync(
      resolve(__dirname, '../src/lib/demo-showcase.ts'),
      'utf8',
    );
    expect(demoShowcaseSrc).not.toContain('NEXT_PUBLIC_HIDE_DEMO_MODE');
    expect(demoShowcaseSrc).toContain('demoModeEnabled');
  });

  it('resetTicketsStore flushes all cached tickets and attachment memory', () => {
    useTicketsStore.getState().setTickets([
      {
        id: 'ticket-demo-sec-1',
        ticketNumber: 404,
        title: 'Confidential Customer Data',
        status: 'OPEN',
        priority: 'HIGH',
        category: 'BILLING',
        customerName: 'Sensitive User',
        customerEmail: 'user@domain.com',
        description: 'Confidential payload',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as any,
    ]);

    expect(useTicketsStore.getState().tickets.length).toBe(1);

    useTicketsStore.getState().resetTicketsStore();

    expect(useTicketsStore.getState().tickets.length).toBe(0);
    expect(useTicketsStore.getState().hasLoadedTickets).toBe(false);
    expect(Object.keys(useTicketsStore.getState().decryptedAttachments).length).toBe(0);
  });

  it('never embeds passwords or credential secrets in client-side persona definitions', () => {
    for (const persona of DEMO_PERSONAS) {
      expect('password' in persona).toBe(false);
      expect(JSON.stringify(persona).toLowerCase()).not.toContain('password123');
    }
  });

  it('prevents rapid back-to-back demo actions during execution and cooldown window', () => {
    resetDemoActionLockForTests();

    const startTime = 1_000_000;
    expect(isDemoActionCoolingDown(startTime)).toBe(false);
    expect(tryAcquireDemoActionLock(startTime)).toBe(true);

    // Rapid second click while in-flight is rejected synchronously
    expect(tryAcquireDemoActionLock(startTime + 25)).toBe(false);
    expect(isDemoActionCoolingDown(startTime + 25)).toBe(true);

    // Fast API response finishes 60ms later; remaining cooldown stays locked
    const remainingMs = releaseDemoActionLock(startTime + 60);
    expect(remainingMs).toBe(DEMO_ACTION_COOLDOWN_MS - 60);
    expect(isDemoActionCoolingDown(startTime + 100)).toBe(true);
    expect(tryAcquireDemoActionLock(startTime + 100)).toBe(false);

    // Still blocked 1ms before cooldown ends
    expect(tryAcquireDemoActionLock(startTime + DEMO_ACTION_COOLDOWN_MS - 1)).toBe(false);

    // Allowed again once full cooldown has elapsed
    expect(isDemoActionCoolingDown(startTime + DEMO_ACTION_COOLDOWN_MS)).toBe(false);
    expect(tryAcquireDemoActionLock(startTime + DEMO_ACTION_COOLDOWN_MS)).toBe(true);

    resetDemoActionLockForTests();
  });

  it('verifies AdminTeamManagement implements demo mode lockouts and persona switching', () => {
    const teamManagementSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/admin-team-management.tsx'),
      'utf8',
    );
    expect(teamManagementSrc).toContain('useSandboxMode');
    expect(teamManagementSrc).toContain('useSwitchDemoPersona');
    expect(teamManagementSrc).toContain('Demo Showcase Sandbox Active');
    expect(teamManagementSrc).toContain('Staff invitations are locked in Demo Mode');
    expect(teamManagementSrc).toContain('Direct account provisioning is locked in Demo Mode');
    expect(teamManagementSrc).toContain('Invitations Locked (Demo Mode)');
    expect(teamManagementSrc).toContain('Provisioning Locked (Demo Mode)');
    expect(teamManagementSrc).toContain('Switch to Persona');
    expect(teamManagementSrc).toContain('Current Persona');
    expect(teamManagementSrc).toContain('disabled={isDemoMode}');
  });

  it('verifies incident banners, canned responses, and knowledge base protect baseline records without alert/confirm popups', () => {
    const bannersSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/admin-incident-banners.tsx'),
      'utf8',
    );
    expect(bannersSrc).toContain('useSandboxMode');
    expect(bannersSrc).toContain('DEMO_BASELINE_BANNER_TITLE');
    expect(bannersSrc).not.toContain('confirm(');
    expect(bannersSrc).not.toContain('alert(');

    const cannedSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/admin-canned-responses.tsx'),
      'utf8',
    );
    expect(cannedSrc).toContain('!template.isSystem');
    expect(cannedSrc).toContain('toast.error');
    expect(cannedSrc).not.toContain('alert(');
    expect(cannedSrc).not.toContain('confirm(');

    const kbSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/admin-knowledge-base.tsx'),
      'utf8',
    );
    expect(kbSrc).toContain('DEMO_BASELINE_KB_SLUGS');
    expect(kbSrc).not.toContain('confirm(');
    expect(kbSrc).not.toContain('alert(');
  });

  it('verifies profile security protects demo credentials without intrusive header pills', () => {
    const profileSrc = readFileSync(
      resolve(__dirname, '../src/components/profile/profile-security-settings.tsx'),
      'utf8',
    );
    expect(profileSrc).toContain('useSandboxMode');
    expect(profileSrc).toContain('DEMO_PERSONAS');
    expect(profileSrc).toContain('Demo Account Credentials Protected');
  });
});
