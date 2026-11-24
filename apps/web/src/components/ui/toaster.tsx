'use client';

import { useEffect, useState } from 'react';
import { Toaster as SonnerToaster } from 'sonner';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { MAX_VISIBLE_TOASTS } from '../../store/toast.store';

function resolveThemeFromDom(): 'light' | 'dark' {
  if (typeof document === 'undefined') {
    return 'light';
  }
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function Toaster() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const syncTheme = () => setTheme(resolveThemeFromDom());
    const rafId = window.requestAnimationFrame(syncTheme);

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  return (
    <SonnerToaster
      theme={theme}
      position="bottom-right"
      visibleToasts={MAX_VISIBLE_TOASTS}
      duration={3000}
      richColors
      closeButton
      expand={false}
      offset={16}
      icons={{
        success: <CheckCircle2 className="size-4 shrink-0" />,
        error: <AlertCircle className="size-4 shrink-0" />,
        warning: <AlertTriangle className="size-4 shrink-0" />,
        info: <Info className="size-4 shrink-0" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            'font-sans text-xs rounded-xl shadow-lg border backdrop-blur-md',
          title: 'text-xs font-semibold leading-tight',
          description: 'text-[11px] leading-snug opacity-90',
        },
      }}
    />
  );
}
