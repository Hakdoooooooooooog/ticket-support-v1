import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TEXT_LIMITS } from '@constants/limits.constants';

describe('Textarea limits, ExpandableText truncation, and top-3 recent replies', () => {
  it('aligns frontend TEXT_LIMITS with backend DTO Zod constraints', () => {
    const createTicketDto = fs.readFileSync(
      path.resolve(__dirname, '../../../../api/src/tickets/dto/create-ticket.dto.ts'),
      'utf8',
    );
    expect(createTicketDto).toContain(`.max(${TEXT_LIMITS.TICKET_DESCRIPTION_MAX}`);

    const updateTicketDto = fs.readFileSync(
      path.resolve(__dirname, '../../../../api/src/tickets/dto/update-ticket.dto.ts'),
      'utf8',
    );
    expect(updateTicketDto).toContain(`.max(${TEXT_LIMITS.TICKET_DESCRIPTION_MAX})`);
    expect(updateTicketDto).toContain(`.max(${TEXT_LIMITS.AMENDMENT_NOTE_MAX})`);
    expect(updateTicketDto).toContain(`.max(${TEXT_LIMITS.TICKET_COMMENT_MAX}`);

    const csatDto = fs.readFileSync(
      path.resolve(__dirname, '../../../../api/src/tickets/dto/create-csat.dto.ts'),
      'utf8',
    );
    expect(csatDto).toContain(`.max(${TEXT_LIMITS.CSAT_COMMENT_MAX}`);

    const bannerDto = fs.readFileSync(
      path.resolve(__dirname, '../../../../api/src/incident-banners/dto/create-incident-banner.dto.ts'),
      'utf8',
    );
    expect(bannerDto).toContain(`.max(${TEXT_LIMITS.INCIDENT_BANNER_MESSAGE_MAX})`);

    const cannedDto = fs.readFileSync(
      path.resolve(__dirname, '../../../../api/src/canned-responses/dto/canned-response.dto.ts'),
      'utf8',
    );
    expect(cannedDto).toContain(`.max(${TEXT_LIMITS.CANNED_RESPONSE_CONTENT_MAX}`);

    const mailTypes = fs.readFileSync(
      path.resolve(__dirname, '../../../../api/src/mail/templates/email-template.types.ts'),
      'utf8',
    );
    expect(mailTypes).toContain(`.max(${TEXT_LIMITS.EMAIL_TEMPLATE_BODY_MAX})`);
  });

  it('wires maxLength counters across all textarea components', () => {
    const textareaSrc = fs.readFileSync(
      path.resolve(__dirname, '../ui/textarea.tsx'),
      'utf8',
    );
    expect(textareaSrc).toContain('maxLength={maxLength}');
    expect(textareaSrc).toContain('{currentLength} / {maxLength}');

    const filesExpectingMaxLength = [
      '../forms/ticket-form.tsx',
      '../tickets/ticket-detail-drawer.tsx',
      '../tickets/ticket-amendment-form.tsx',
      '../csat-rating-widget.tsx',
      '../admin/admin-incident-banners.tsx',
      '../admin/canned-response-modal.tsx',
      '../portal/draft-guide-modal.tsx',
      '../admin/email-templates-customizer.tsx',
    ];

    for (const rel of filesExpectingMaxLength) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
      expect(src).toContain('maxLength={TEXT_LIMITS.');
    }

    const csatSrc = fs.readFileSync(
      path.resolve(__dirname, '../csat-rating-widget.tsx'),
      'utf8',
    );
    expect(csatSrc).not.toContain('<textarea');
  });

  it('uses ExpandableText across long-text rendering surfaces and shows top 3 recent replies', () => {
    const expandableSrc = fs.readFileSync(
      path.resolve(__dirname, '../ui/expandable-text.tsx'),
      'utf8',
    );
    expect(expandableSrc).toContain('See more');
    expect(expandableSrc).toContain('Show less');

    const threadSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-comment-thread.tsx'),
      'utf8',
    );
    expect(threadSrc).toContain('const RECENT_VISIBLE_COUNT = 3;');
    expect(threadSrc).toContain('comments.slice(0, -RECENT_VISIBLE_COUNT)');
    expect(threadSrc).toContain('comments.slice(-RECENT_VISIBLE_COUNT)');
    expect(threadSrc).toContain('<ExpandableText');

    const filesUsingExpandableText = [
      '../tickets/ticket-detail-drawer.tsx',
      '../tickets/ticket-card.tsx',
      '../csat-rating-widget.tsx',
      '../admin/admin-incident-banners.tsx',
      '../admin/admin-canned-responses.tsx',
      '../notifications/notification-item.tsx',
      '../portal/portal-knowledge-base.tsx',
    ];

    for (const rel of filesUsingExpandableText) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
      expect(src).toContain('<ExpandableText');
    }
  });
});
