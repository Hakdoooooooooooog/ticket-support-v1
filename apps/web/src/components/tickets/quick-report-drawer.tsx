"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { X, PlusCircle, Minus, Maximize2, Minimize2, ChevronUp, GripHorizontal } from "lucide-react";
import { TicketForm } from "@components/forms/ticket-form";
import { useKeyHoldRateLimit } from "@hooks/use-key-hold-rate-limit";

export interface QuickReportDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  creatorId?: string;
}

export function QuickReportDrawer({
  isOpen,
  onClose,
  creatorId,
}: QuickReportDrawerProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const dragControls = useDragControls();

  // Lock body scroll on mobile or when drawer is open and not minimized
  useEffect(() => {
    if (!isOpen || isMinimized) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen, isMinimized]);

  useEffect(() => {
    if (!isOpen) {
      setIsMinimized(false);
      setIsExpanded(false);
    }
  }, [isOpen]);

  // Discrete Escape dismissal with drawer priority
  useKeyHoldRateLimit({
    enabled: isOpen,
    priority: "drawer",
    shortcuts: [
      {
        key: "Escape",
        repeatable: false,
        handler: () => onClose(),
      },
    ],
  });

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Mobile Backdrop Scrim (Transparent overlay without blur) */}
          <motion.div
            key="mobile-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/50 sm:hidden"
          />

      {/* Floating Minimized Pill (Desktop) */}
      {isMinimized ? (
        <motion.div
          key="minimized-pill"
          initial={{ opacity: 0, y: 20, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.95 }}
          transition={{ type: "spring", damping: 25, stiffness: 300 }}
          className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-50 flex items-center gap-2 p-1.5 pl-3 rounded-full bg-spruce-900 dark:bg-spruce-800 text-white shadow-2xl border border-spruce-700/80 hover:bg-spruce-950 transition-all select-none"
        >
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            className="flex items-center gap-2 text-xs font-semibold hover:text-spruce-200 cursor-pointer"
          >
            <PlusCircle className="size-4 text-spruce-300" />
            <span>Report ticket draft</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-spruce-700 text-spruce-200 font-mono flex items-center gap-1">
              <ChevronUp className="size-3" />
              <span>Restore</span>
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Discard ticket draft"
            aria-label="Discard ticket draft"
            className="p-1 rounded-full text-spruce-400 hover:text-white hover:bg-spruce-700/60 transition-colors ml-1"
          >
            <X className="size-3.5" />
          </button>
        </motion.div>
      ) : (
        /* Floating Smart Composer (Desktop) / Bottom Sheet (Mobile) */
        <motion.div
          key="composer-panel"
          drag="y"
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 80 || info.velocity.y > 350) {
              onClose();
            }
          }}
          initial={{ opacity: 0, y: 40, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 40, scale: 0.98 }}
          transition={{ type: "spring", damping: 28, stiffness: 280 }}
          className={`fixed z-50 bg-white dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800 shadow-2xl flex flex-col overflow-hidden transition-[width,height] duration-200 ${
            // Mobile: Bottom sheet
            "inset-x-0 bottom-0 max-h-[92vh] rounded-t-2xl sm:inset-x-auto sm:rounded-2xl " +
            // Desktop: Floating bottom-right corner dock (or expanded side panel)
            (isExpanded
              ? "sm:bottom-5 sm:right-5 sm:w-[680px] sm:max-w-[calc(100vw-2.5rem)] sm:h-[calc(100vh-3rem)]"
              : "sm:bottom-5 sm:right-5 sm:w-[540px] sm:max-w-[calc(100vw-2.5rem)] sm:max-h-[min(680px,calc(100vh-3rem))]")
          }`}
        >
          {/* Mobile Drag Pill & Handle (Interactive drag trigger) */}
          <div
            onPointerDown={(e) => dragControls.start(e)}
            className="w-full pt-2.5 pb-1 flex flex-col items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none sm:hidden"
            title="Drag down to close"
          >
            <div className="w-12 h-1.5 bg-spruce-300 dark:bg-spruce-700 rounded-full hover:bg-spruce-400 dark:hover:bg-spruce-600 transition-colors" />
          </div>

          {/* Composer Header (Also acts as drag handle on mobile) */}
          <div
            onPointerDown={(e) => {
              // Only start drag if on mobile and not clicking buttons
              if (window.innerWidth < 640) {
                const target = e.target as HTMLElement;
                if (!target.closest("button") && !target.closest("input")) {
                  dragControls.start(e);
                }
              }
            }}
            className="px-4 py-3 sm:px-5 sm:py-3.5 border-b border-spruce-200 dark:border-spruce-800 flex items-center justify-between gap-3 bg-white dark:bg-spruce-900 shrink-0 touch-none sm:touch-auto"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-1.5 rounded-lg bg-spruce-100 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200 shrink-0">
                <PlusCircle className="size-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-spruce-950 dark:text-spruce-50 truncate">
                  Report a ticket
                </h2>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
                  Fast-path issue submission
                </p>
              </div>
            </div>

            {/* Window Controls */}
            <div className="flex items-center gap-1 shrink-0">
              {/* Minimize to bottom pill (desktop only) */}
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                title="Minimize composer (keeps draft)"
                aria-label="Minimize composer"
                className="hidden sm:inline-flex p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-spruce-100 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
              >
                <Minus className="size-4" />
              </button>

              {/* Maximize / Restore Toggle (desktop only) */}
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                title={isExpanded ? "Collapse to compact dock" : "Expand composer window"}
                aria-label={isExpanded ? "Collapse to compact dock" : "Expand composer window"}
                className="hidden sm:inline-flex p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-spruce-100 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
              >
                {isExpanded ? (
                  <Minimize2 className="size-4" />
                ) : (
                  <Maximize2 className="size-4" />
                )}
              </button>

              {/* Close Button */}
              <button
                type="button"
                onClick={onClose}
                title="Close composer (Esc)"
                aria-label="Close composer (Esc)"
                className="p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-spruce-100 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
              >
                <X className="size-4.5" />
              </button>
            </div>
          </div>

          {/* Form Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <TicketForm creatorId={creatorId} onSuccess={onClose} isDrawer />
          </div>
        </motion.div>
      )}
      </>
      )}
    </AnimatePresence>
  );
}