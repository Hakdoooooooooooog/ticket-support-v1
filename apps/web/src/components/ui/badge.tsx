import { cva, type VariantProps } from "class-variance-authority";
import { cn, getStatusTagMeta, getPriorityTagMeta, getDepartmentTagMeta, computeTicketSlaStatus } from "@lib/helpers";
import { HTMLAttributes, ReactNode } from "react";
import {
  Send,
  Loader2,
  Eye,
  BadgeCheck,
  Clock,
  AlertOctagon,
  AlertTriangle,
  SlidersHorizontal,
  ArrowDownCircle,
  Wrench,
  Layers,
  ShieldCheck,
  XCircle,
  PauseCircle,
  HelpCircle,
} from "lucide-react";
import type { Ticket } from "../ticket-list";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors select-none shrink-0",
  {
    variants: {
      variant: {
        default:
          "ts-tag-neutral",
        secondary:
          "ts-tag-neutral",
        destructive:
          "ts-tag-failed",
        outline:
          "ts-tag-outline",
        success:
          "ts-tag-success",
        warning:
          "ts-tag-pending",
        info:
          "ts-tag-submitted",
        // Semantic tag variants directly inspired by clean SaaS helpdesk
        submitted:
          "ts-tag-submitted",
        progress:
          "ts-tag-progress",
        pending:
          "ts-tag-pending",
        failed:
          "ts-tag-failed",
        neutral:
          "ts-tag-neutral",
      },
      size: {
        sm: "px-2 py-0.5 text-[11px] gap-1",
        md: "px-2.5 py-1 text-xs gap-1.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  icon?: ReactNode;
}

function Badge({ className, variant, size, icon, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {icon && <span className="shrink-0 flex items-center justify-center [&>svg]:size-3.5">{icon}</span>}
      {children}
    </div>
  );
}

export interface StatusTagProps extends HTMLAttributes<HTMLDivElement> {
  status: string;
  size?: "sm" | "md";
  showIcon?: boolean;
}

export function StatusTag({ status, size = "md", showIcon = true, className, ...props }: StatusTagProps) {
  const meta = getStatusTagMeta(status);
  let IconComponent = HelpCircle;

  switch (status) {
    case "OPEN":
      IconComponent = Send;
      break;
    case "IN_PROGRESS":
      IconComponent = Loader2;
      break;
    case "NEEDS_INFO":
      IconComponent = Eye;
      break;
    case "RESOLVED":
      IconComponent = BadgeCheck;
      break;
    case "CLOSED":
      IconComponent = Clock;
      break;
  }

  return (
    <Badge
      variant={meta.variant}
      size={size}
      icon={showIcon ? <IconComponent className={cn("size-3.5", status === "IN_PROGRESS" && "animate-spin")} /> : undefined}
      className={className}
      {...props}
    >
      {meta.label}
    </Badge>
  );
}

export interface PriorityTagProps extends HTMLAttributes<HTMLDivElement> {
  priority: string;
  size?: "sm" | "md";
  showIcon?: boolean;
}

export function PriorityTag({ priority, size = "md", showIcon = true, className, ...props }: PriorityTagProps) {
  const meta = getPriorityTagMeta(priority);
  let IconComponent = ArrowDownCircle;

  switch (priority) {
    case "URGENT":
      IconComponent = AlertOctagon;
      break;
    case "HIGH":
      IconComponent = AlertTriangle;
      break;
    case "MEDIUM":
      IconComponent = SlidersHorizontal;
      break;
    case "LOW":
      IconComponent = ArrowDownCircle;
      break;
  }

  return (
    <Badge
      variant={meta.variant}
      size={size}
      icon={showIcon ? <IconComponent className="size-3.5" /> : undefined}
      className={className}
      {...props}
    >
      {meta.label}
    </Badge>
  );
}

export interface DepartmentTagProps extends HTMLAttributes<HTMLDivElement> {
  department?: string | null;
  size?: "sm" | "md";
  showIcon?: boolean;
}

export function DepartmentTag({ department, size = "md", showIcon = true, className, ...props }: DepartmentTagProps) {
  const dept = department || "GENERAL";
  const meta = getDepartmentTagMeta(dept);
  const IconComponent = dept === "TECHNICAL_SUPPORT" ? Wrench : Layers;

  return (
    <Badge
      variant={meta.variant}
      size={size}
      icon={showIcon ? <IconComponent className="size-3.5" /> : undefined}
      className={className}
      {...props}
    >
      {meta.label}
    </Badge>
  );
}

export interface SlaTagProps extends HTMLAttributes<HTMLDivElement> {
  ticket: Ticket;
  size?: "sm" | "md";
}

export function SlaTag({ ticket, size = "sm", className, ...props }: SlaTagProps) {
  const slaStatus = computeTicketSlaStatus(ticket);
  if (!slaStatus.hasSla) return null;

  let variant: "success" | "pending" | "failed" | "neutral" | "progress" = "neutral";
  let IconComponent = Clock;
  let label = slaStatus.remainingFormatted || "SLA active";

  if (slaStatus.isResolved && slaStatus.isBreached) {
    variant = "pending";
    IconComponent = AlertTriangle;
    label = "Resolved late";
  } else if (slaStatus.isBreached) {
    variant = "failed";
    IconComponent = XCircle;
    label = "SLA breached";
  } else if (slaStatus.isPaused) {
    variant = "neutral";
    IconComponent = PauseCircle;
    label = "SLA paused";
  } else if (slaStatus.isMet) {
    variant = "success";
    IconComponent = ShieldCheck;
    label = "SLA met";
  } else if (slaStatus.isWarning) {
    variant = "pending";
    IconComponent = AlertTriangle;
    label = `${slaStatus.remainingFormatted} left`;
  } else {
    variant = "progress";
    IconComponent = Clock;
    label = `${slaStatus.remainingFormatted} left`;
  }

  return (
    <Badge
      variant={variant}
      size={size}
      icon={<IconComponent className="size-3.5" />}
      className={className}
      {...props}
    >
      {label}
    </Badge>
  );
}

export { Badge, badgeVariants };
