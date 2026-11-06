import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('TicketLightbox Component & Zoom Functionality', () => {
  const lightboxPath = path.resolve(__dirname, '../src/components/tickets/ticket-lightbox.tsx');
  const adminPagePath = path.resolve(__dirname, '../src/app/admin/page.tsx');

  it('verifies TicketLightbox uses z-[70] to render above slide-over drawers (z-50)', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    expect(content).toContain('z-[70]');
  });

  it('verifies TicketLightbox contains interactive zoom, rotate, reset, and pan capabilities', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    // Zoom in and Zoom out buttons
    expect(content).toContain('ZoomIn');
    expect(content).toContain('ZoomOut');
    expect(content).toContain('handleZoomIn');
    expect(content).toContain('handleZoomOut');

    // Reset and rotate controls
    expect(content).toContain('handleReset');
    expect(content).toContain('handleRotate');
    expect(content).toContain('RotateCw');
    expect(content).toContain('RotateCcw');
    expect(content).toContain('handleScaleToggle');

    // Pan drag functionality when zoomed in
    expect(content).toContain('drag={scale > 1}');
    expect(content).toContain('onWheel={handleWheel}');

    // Download original image
    expect(content).toContain('download={activeImage.fileName');
  });

  it('verifies coordinate recentering, reset zeroing, and double-click spam protection', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    // Motion values for x/y
    expect(content).toContain('useMotionValue');
    expect(content).toContain('recenterCoordinates');
    expect(content).toContain('animate(x, 0');
    expect(content).toContain('animate(y, 0');
    expect(content).toContain('x.set(0)');
    expect(content).toContain('y.set(0)');

    // Automatic snap to center on scale <= 1
    expect(content).toContain('if (scale <= 1)');

    // Spam click debounce guard
    expect(content).toContain('lastToggleTimeRef');
    expect(content).toContain('isDraggingRef');
  });

  it('verifies comprehensive keyboard shortcut keys and browser event protection', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    // Zoom in shortcuts (+, =)
    expect(content).toContain("key === '+'");
    expect(content).toContain("key === '='");

    // Zoom out shortcuts (-, _)
    expect(content).toContain("key === '-'");
    expect(content).toContain("key === '_'");

    // Reset shortcuts (0, R)
    expect(content).toContain("key === '0'");
    expect(content).toContain("key.toLowerCase() === 'r'");

    // Scale shortcuts (S, F, Space)
    expect(content).toContain("key.toLowerCase() === 's'");
    expect(content).toContain("key.toLowerCase() === 'f'");
    expect(content).toContain("key === ' '");

    // Rotate shortcut (T)
    expect(content).toContain("key.toLowerCase() === 't'");

    // Escape and Arrow key panning
    expect(content).toContain("key === 'Escape'");
    expect(content).toContain("key === 'ArrowLeft'");
    expect(content).toContain("key === 'ArrowRight'");

    // Event default prevention so browser page does not zoom or scroll
    expect(content).toContain('e.preventDefault()');
  });

  it('verifies continuous forward rotation without reverse unwinding and visible shortcut helper hints', () => {
    const content = fs.readFileSync(lightboxPath, 'utf-8');
    // Forward rotation without modulo rewind
    expect(content).toContain('setRotation((prev) => prev + 90)');
    expect(content).toContain('handleRotateCcw');

    // Shortcut helper badges & HUD
    expect(content).toContain('<kbd');
    expect(content).toContain('Scale');
    expect(content).toContain('0 / R');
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
