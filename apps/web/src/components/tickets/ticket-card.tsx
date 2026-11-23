"use client";

import { Card } from "@ui/card";
import { computeTicketSlaStatus, DecryptedAttachmentResult } from "@lib/helpers";
import { Ticket } from "./ticket-types";
import {
  TicketCardHeader,
  getTicketCardBorderClasses,
} from "./ticket-card-header";

export interface TicketCardProps {
  ticket: Ticket;
  isExpanded?: boolean;
  isViewed?: boolean;
  isHighlighted?: boolean;
  onToggleExpand: (id: string) => void;
  onToggleViewed?: (id: string, currentViewed: boolean) => void;
  decryptedAttachments?: Record<string, DecryptedAttachmentResult>;
  onInspectImage?: (payload: DecryptedAttachmentResult) => void;
  showAssignee?: boolean;
  onAssignToMe?: () => void;
}

export function TicketCard({
  ticket,
  isExpanded = false,
  isViewed = true,
  isHighlighted = false,
  onToggleExpand,
  onToggleViewed,
  decryptedAttachments = {},
  onInspectImage,
  showAssignee = false,
  onAssignToMe,
}: TicketCardProps) {
  const slaStatus = computeTicketSlaStatus(ticket);

  return (
    <Card
      id={`ticket-${ticket.id}`}
      className={`overflow-hidden transition-all duration-150 ts-card ${getTicketCardBorderClasses(
        {
          isHighlighted,
          isViewed,
          status: ticket.status,
          priority: ticket.priority,
          isSlaBreached: slaStatus.isBreached,
          isSlaWarning: slaStatus.isWarning,
        },
      )}`}
    >
      <TicketCardHeader
        ticket={ticket}
        isExpanded={isExpanded}
        isViewed={isViewed}
        onToggleExpand={onToggleExpand}
        showAssignee={showAssignee}
        onAssignToMe={onAssignToMe}
        decryptedAttachments={decryptedAttachments}
        onInspectImage={onInspectImage}
      />
    </Card>
  );
}
