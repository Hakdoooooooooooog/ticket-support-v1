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

    // Pan drag functionality when zoomed in
    expect(content).toContain('drag={scale > 1}');
    expect(content).toContain('onWheel={handleWheel}');

    // Download original image
    expect(content).toContain('download={activeImage.fileName');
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
