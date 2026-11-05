"use client";

import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, PlusCircle } from "lucide-react";
import { TicketForm } from "@components/forms/ticket-form";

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
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="ts-drawer-backdrop"
        />

        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 28, stiffness: 280 }}
          className="relative w-full max-w-xl h-full ts-drawer-panel flex flex-col z-10 shadow-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-spruce-200 dark:border-spruce-800 flex items-center justify-between gap-3 bg-white/95 dark:bg-spruce-900/95 backdrop-blur-md shrink-0">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-spruce-100 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200">
                <PlusCircle className="size-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-spruce-950 dark:text-spruce-50">
                  Report a ticket
                </h2>
                <p className="text-xs text-spruce-500 dark:text-spruce-400">
                  Fast-path issue submission
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-spruce-100 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
            >
              <X className="size-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <TicketForm creatorId={creatorId} onSuccess={onClose} isDrawer />
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
