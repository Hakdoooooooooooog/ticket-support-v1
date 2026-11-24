'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUp } from 'lucide-react';

const SCROLL_THRESHOLD_PX = 320;

export function BackToTopCta() {
  const pathname = usePathname() || '/';
  const prefersReducedMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsOverlayOpen(Boolean(document.documentElement.dataset.overlayOpen));

    let rafId: number | null = null;
    const evaluateScroll = () => {
      rafId = null;
      const isLongPage =
        document.documentElement.scrollHeight > window.innerHeight * 1.75;
      const shouldShow = isLongPage && window.scrollY > SCROLL_THRESHOLD_PX;
      setVisible((prev) => (prev === shouldShow ? prev : shouldShow));
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateScroll);
    };

    const onOverlayChange = (event: Event) => {
      const custom = event as CustomEvent<{ isOpen?: boolean }>;
      setIsOverlayOpen(
        typeof custom.detail?.isOpen === 'boolean'
          ? custom.detail.isOpen
          : Boolean(document.documentElement.dataset.overlayOpen),
      );
    };

    evaluateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('ticketsupport:overlay-change', onOverlayChange);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('ticketsupport:overlay-change', onOverlayChange);
    };
  }, [pathname]);

  const isAdminRoute = pathname.startsWith('/admin');
  const bottomOffsetClass = isAdminRoute ? 'bottom-20 lg:bottom-6' : 'bottom-6';
  const horizontalCenterClass = isAdminRoute
    ? 'left-1/2 lg:left-[calc(50%+8rem)]'
    : 'left-1/2';

  const handleScrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  };

  return (
    <AnimatePresence>
      {visible && !isOverlayOpen && (
        <motion.button
          key="main-layout-back-to-top"
          type="button"
          onClick={handleScrollToTop}
          aria-label="Back to top"
          data-testid="back-to-top-cta"
          initial={
            prefersReducedMotion
              ? { opacity: 0, x: '-50%' }
              : { opacity: 0, y: 18, scale: 0.92, x: '-50%' }
          }
          animate={
            prefersReducedMotion
              ? { opacity: 1, x: '-50%' }
              : { opacity: 1, y: 0, scale: 1, x: '-50%' }
          }
          exit={
            prefersReducedMotion
              ? { opacity: 0, x: '-50%' }
              : { opacity: 0, y: 16, scale: 0.92, x: '-50%' }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0.14 }
              : { type: 'spring', damping: 24, stiffness: 320, mass: 0.7 }
          }
          whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.03 }}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
          className={`fixed ${bottomOffsetClass} ${horizontalCenterClass} z-30 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/95 dark:bg-spruce-800/95 text-spruce-900 dark:text-white text-xs font-semibold shadow-xl border border-spruce-300 dark:border-spruce-600 backdrop-blur-md hover:bg-spruce-50 dark:hover:bg-spruce-700 transition-colors cursor-pointer whitespace-nowrap`}
        >
          <ArrowUp className="size-3.5" />
          <span>Back to top</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
