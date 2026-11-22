import { useEffect } from "react";

let lockCount = 0;
let originalOverflow = "";
let originalPaddingRight = "";

/**
 * Locks document body scrolling and compensates for scrollbar disappearance
 * to prevent layout jumping/stuttering when dialogs, modals, or drawers open.
 */
export function lockBodyScroll(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  if (lockCount === 0) {
    const scrollbarWidth =
      window.innerWidth - document.documentElement.clientWidth;
    originalOverflow = document.body.style.overflow;
    originalPaddingRight = document.body.style.paddingRight;

    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    if (document.documentElement?.dataset) {
      document.documentElement.dataset.overlayOpen = "true";
    }
    if (
      typeof window.dispatchEvent === "function" &&
      typeof CustomEvent === "function"
    ) {
      window.dispatchEvent(
        new CustomEvent("ticketsupport:overlay-change", {
          detail: { isOpen: true },
        }),
      );
    }
  }
  lockCount++;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = originalOverflow;
      document.body.style.paddingRight = originalPaddingRight;
      if (document.documentElement?.dataset) {
        delete document.documentElement.dataset.overlayOpen;
      }
      if (
        typeof window.dispatchEvent === "function" &&
        typeof CustomEvent === "function"
      ) {
        window.dispatchEvent(
          new CustomEvent("ticketsupport:overlay-change", {
            detail: { isOpen: false },
          }),
        );
      }
    }
  };
}

/**
 * Hook to lock body scroll while `enabled` is true, preserving scrollbar gutter
 * to eliminate layout stuttering.
 */
export function useBodyScrollLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    return lockBodyScroll();
  }, [enabled]);
}
