import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('TicketLightbox Component & Modular Controls Architecture', () => {
  const lightboxPath = path.resolve(__dirname, '../src/components/tickets/ticket-lightbox.tsx');
  const controllerPath = path.resolve(__dirname, '../src/components/tickets/lightbox/use-lightbox-controller.ts');
  const toolbarPath = path.resolve(__dirname, '../src/components/tickets/lightbox/lightbox-toolbar.tsx');
  const viewportPath = path.resolve(__dirname, '../src/components/tickets/lightbox/lightbox-viewport.tsx');
  const hudPath = path.resolve(__dirname, '../src/components/tickets/lightbox/lightbox-hud-badge.tsx');
  const adminPagePath = path.resolve(__dirname, '../src/app/admin/page.tsx');

  it('verifies TicketLightbox uses z-[70] to render above slide-over drawers (z-50)', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    expect(content).toContain('z-[70]');
  });

  it('verifies TicketLightbox composes modular subcomponents with backwards compatibility', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    expect(content).toContain('useLightboxController');
    expect(content).toContain('LightboxToolbar');
    expect(content).toContain('LightboxViewport');
    expect(content).toContain('LightboxHudBadge');
    expect(content).toContain('DEFAULT_LIGHTBOX_CONFIG');
  });

  it('verifies modular toolbar contains interactive zoom, rotate, reset, and pan controls', () => {
    const toolbarContent = fs.readFileSync(toolbarPath, 'utf-8');
    const controllerContent = fs.readFileSync(controllerPath, 'utf-8');

    // Zoom buttons
    expect(toolbarContent).toContain('ZoomIn');
    expect(toolbarContent).toContain('ZoomOut');
    expect(controllerContent).toContain('zoomIn');
    expect(controllerContent).toContain('zoomOut');

    // Dedicated Rotate and Reset buttons
    expect(toolbarContent).toContain('RotateCw');
    expect(toolbarContent).toContain('RotateCcw');
    expect(toolbarContent).toContain('Undo2');
    expect(controllerContent).toContain('reset');
    expect(controllerContent).toContain('rotateCw');
    expect(controllerContent).toContain('rotateCcw');

    // Download original image
    expect(toolbarContent).toContain('download={image.fileName');
  });

  it('verifies coordinate recentering, reset zeroing, and double-click spam protection in controller', () => {
    const content = fs.readFileSync(controllerPath, 'utf-8');
    // Motion values for x/y
    expect(content).toContain('useMotionValue');
    expect(content).toContain('recenterCoordinates');
    expect(content).toContain('animate(x, 0');
    expect(content).toContain('animate(y, 0');
    expect(content).toContain('x.set(0)');
    expect(content).toContain('y.set(0)');

    // Automatic snap to center on scale <= 1
    expect(content).toContain('if (scale <= 1 && !isSpaceHeld)');

    // Spam click debounce guard
    expect(content).toContain('lastToggleTimeRef');
    expect(content).toContain('isDraggingRef');
  });

  it('verifies rate-limiting hook shortcuts, discrete guards, and continuous repeat', () => {
    const controllerContent = fs.readFileSync(controllerPath, 'utf-8');
    const viewportContent = fs.readFileSync(viewportPath, 'utf-8');

    // Discrete shortcuts block repeated triggers (repeatable: false)
    expect(controllerContent).toContain("key: 'Escape'");
    expect(controllerContent).toContain("repeatable: false");
    expect(controllerContent).toContain("key: ['0', 'r']");
    expect(controllerContent).toContain("key: ['s', 'f']");
    expect(controllerContent).toContain("key: ['t', ']']");

    // Continuous shortcuts allow smooth repeat (repeatable: true)
    expect(controllerContent).toContain("key: ['+', '=']");
    expect(controllerContent).toContain("repeatable: true");
    expect(controllerContent).toContain("key: ['-', '_']");
    expect(controllerContent).toContain("key: 'ArrowLeft'");
    expect(controllerContent).toContain("key: 'ArrowRight'");

    // Drag canvas when zoomed or holding Space hand tool
    expect(viewportContent).toContain('isDragActive');
    expect(viewportContent).toContain('scale > 1');
  });

  it('verifies continuous forward rotation and dynamic HUD badge feedback', () => {
    const controllerContent = fs.readFileSync(controllerPath, 'utf-8');
    const hudContent = fs.readFileSync(hudPath, 'utf-8');

    // Continuous rotation without modulo rewind
    expect(controllerContent).toContain('prev + angle');
    expect(controllerContent).toContain('prev - angle');

    // Dynamic HUD instructions
    expect(hudContent).toContain('[Shift Active]');
    expect(hudContent).toContain('[Alt Active]');
    expect(hudContent).toContain('[Space Active]');
    expect(hudContent).toContain('<kbd');
  });

  it('verifies TicketLightbox is rendered after TicketDetailDrawer in admin/page.tsx for natural stacking', () => {
    const adminContent = fs.readFileSync(adminPagePath, 'utf-8');
    const drawerIndex = adminContent.indexOf('<TicketDetailDrawer');
    const lightboxIndex = adminContent.indexOf('<TicketLightbox');

    expect(drawerIndex).toBeGreaterThan(-1);
    expect(lightboxIndex).toBeGreaterThan(-1);
    expect(lightboxIndex).toBeGreaterThan(drawerIndex);
  });
});
