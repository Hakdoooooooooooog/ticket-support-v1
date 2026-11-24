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
  showCreator?: boolean;
  isKeyboardFocused?: boolean;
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
  showCreator = true,
  isKeyboardFocused = false,
  onAssignToMe,
}: TicketCardProps) {
  const slaStatus = computeTicketSlaStatus(ticket);

  return (
    <Card
      id={`ticket-${ticket.id}`}
      className={`overflow-hidden transition-all duration-150 ts-card ${
        isKeyboardFocused
          ? "ring-2 ring-spruce-500 dark:ring-spruce-300 ring-offset-1 ring-offset-white dark:ring-offset-spruce-950"
          : ""
      } ${getTicketCardBorderClasses(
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
        showCreator={showCreator}
        onAssignToMe={onAssignToMe}
        decryptedAttachments={decryptedAttachments}
        onInspectImage={onInspectImage}
      />
    </Card>
  );
}
