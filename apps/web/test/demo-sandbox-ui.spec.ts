import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Demo Sandbox & Resilience UI Contracts', () => {
  it('lazy-loads Turnstile with dark-mode observer, timeout recovery, and form reset wiring', () => {
    const widgetSrc = readFileSync(
      resolve(__dirname, '../src/components/auth/turnstile-widget.tsx'),
      'utf8',
    );
    expect(widgetSrc).toContain("import dynamic from 'next/dynamic'");
    expect(widgetSrc).toContain("@marsidev/react-turnstile");
    expect(widgetSrc).toContain('TURNSTILE_LOAD_TIMEOUT_MS');
    expect(widgetSrc).toContain('MutationObserver');
    expect(widgetSrc).toContain('handleReset');

    const forgotSrc = readFileSync(
      resolve(__dirname, '../src/components/auth/forgot-password-form.tsx'),
      'utf8',
    );
    expect(forgotSrc).toContain('turnstileRef.current?.reset()');
    expect(forgotSrc).toContain('handleResendOtp');
    expect(forgotSrc).toContain('const requiresTurnstile = Boolean(turnstileEnabled && turnstileSiteKey)');

    const loginSrc = readFileSync(
      resolve(__dirname, '../src/components/auth/login-form.tsx'),
      'utf8',
    );
    expect(loginSrc).toContain('!isDemoMode && turnstileEnabled && turnstileSiteKey');

    const registerSrc = readFileSync(
      resolve(__dirname, '../src/components/auth/register-form.tsx'),
      'utf8',
    );
    expect(registerSrc).toContain('onSwitchToLogin');
    expect(registerSrc).toContain('turnstileRef.current?.reset()');
    expect(registerSrc).toContain('!isDemoMode && turnstileEnabled && turnstileSiteKey');
  });

  it('wires DraftGuideModal to real KB create and update API mutations', () => {
    const modalSrc = readFileSync(
      resolve(__dirname, '../src/components/portal/draft-guide-modal.tsx'),
      'utf8',
    );
    expect(modalSrc).toContain('createKnowledgeArticle');
    expect(modalSrc).toContain('updateKnowledgeArticle');
    expect(modalSrc).toContain('invalidateQueries');
    expect(modalSrc).not.toContain('// Call your API / mutation here');
  });

  it('isolates EmailPreviewDialog in a sandboxed iframe and separates floating dock/toaster/drawer corners', () => {
    const previewSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/email-preview-dialog.tsx'),
      'utf8',
    );
    expect(previewSrc).toContain('sandbox=""');
    expect(previewSrc).toContain('useSettingsControllerGetEmailLogDetail');

    const webhookSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/webhook-sandbox-panel.tsx'),
      'utf8',
    );
    expect(webhookSrc).toContain('useSettingsControllerGetDiscordSandboxFeed');
    expect(webhookSrc).toContain('useSettingsControllerSendTestDiscord');
    expect(webhookSrc).toContain('onToggleRedactPii');

    const toasterSrc = readFileSync(
      resolve(__dirname, '../src/components/ui/toaster.tsx'),
      'utf8',
    );
    expect(toasterSrc).toContain("from 'sonner'");
    expect(toasterSrc).toContain('position="bottom-right"');

    const dockSrc = readFileSync(
      resolve(__dirname, '../src/components/demo/demo-showcase-dock.tsx'),
      'utf8',
    );
    expect(dockSrc).toContain('data-testid="demo-showcase-toggle"');
    expect(dockSrc).not.toContain('bottom-4 left-4');

    const drawerSrc = readFileSync(
      resolve(__dirname, '../src/components/tickets/quick-report-drawer.tsx'),
      'utf8',
    );
    expect(drawerSrc).toContain('bottom-4 right-4');
  });
});
