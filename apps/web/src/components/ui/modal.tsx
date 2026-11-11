"use client";

import { cn } from "@lib/helpers";
import { ButtonHTMLAttributes, forwardRef, HTMLAttributes } from "react";
import { motion, AnimatePresence, HTMLMotionProps } from "framer-motion";
import { useKeyHoldRateLimit } from "@hooks/use-key-hold-rate-limit";
import { useBodyScrollLock } from "@hooks/use-body-scroll-lock";

interface ModalProps extends HTMLAttributes<HTMLDivElement> {
  isOpen: boolean;
  onClose: () => void;
}

const Modal = forwardRef<HTMLDivElement, ModalProps>(
  ({ isOpen, onClose, className, children, ...props }, ref) => {
    // Lock body scroll with gutter preservation when modal is open
    useBodyScrollLock(isOpen);

    // Discrete Escape key dismissal with modal priority
    useKeyHoldRateLimit({
      enabled: isOpen,
      priority: "modal",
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
          <div
            ref={ref}
            role="dialog"
            aria-modal={true}
            className={cn(
              "fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4",
              className
            )}
            {...props}
            aria-hidden={!isOpen}
          >
            {children}
          </div>
        )}
      </AnimatePresence>
    );
  }
);

Modal.displayName = "Modal";

const ModalOverlay = forwardRef<
  HTMLDivElement,
  HTMLMotionProps<"div">
>(({ className, ...props }, ref) => (
  <motion.div
    ref={ref}
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.18 }}
    className={cn(
      "fixed inset-0 z-[-1] bg-black/70 backdrop-blur-xs",
      className
    )}
    {...props}
  />
));

ModalOverlay.displayName = "ModalOverlay";

const ModalContent = forwardRef<
  HTMLDivElement,
  HTMLMotionProps<"div">
>(({ className, ...props }, ref) => (
  <motion.div
    ref={ref}
    initial={{ opacity: 0, scale: 0.95, y: 8 }}
    animate={{ opacity: 1, scale: 1, y: 0 }}
    exit={{ opacity: 0, scale: 0.95, y: 8 }}
    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
    className={cn(
      "relative flex flex-col w-full max-h-[90vh] rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50 shadow-2xl overflow-hidden",
      className
    )}
    {...props}
  />
));
ModalContent.displayName = "ModalContent";

const ModalHeader = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex flex-col gap-1.5 px-6 pt-6 pb-4 border-b border-spruce-200 dark:border-spruce-800 shrink-0",
      className
    )}
    {...props}
  />
));
ModalHeader.displayName = "ModalHeader";

const ModalTitle = forwardRef<
  HTMLHeadingElement,
  HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h2
    ref={ref}
    className={cn(
      "text-xl font-semibold leading-none tracking-tight text-spruce-950 dark:text-white",
      className
    )}
    {...props}
  />
));
ModalTitle.displayName = "ModalTitle";

const ModalDescription = forwardRef<
  HTMLParagraphElement,
  HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-xs text-spruce-600 dark:text-spruce-400", className)}
    {...props}
  />
));
ModalDescription.displayName = "ModalDescription";

const ModalBody = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex-1 overflow-y-auto [overflow-y:overlay] px-6 py-4 space-y-5",
      className
    )}
    {...props}
  />
));
ModalBody.displayName = "ModalBody";

const ModalFooter = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex items-center justify-end gap-3 px-6 py-4 border-t border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-900/50 shrink-0",
      className
    )}
    {...props}
  />
));
ModalFooter.displayName = "ModalFooter";

const ModalClose = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    className={cn(
      "absolute right-6 top-6 rounded-sm text-xs font-medium text-spruce-500 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-white transition-colors focus:outline-none",
      className
    )}
    {...props}
  />
));
ModalClose.displayName = "ModalClose";

export { Modal, ModalOverlay, ModalContent, ModalHeader, ModalTitle, ModalDescription, ModalBody, ModalFooter, ModalClose };
