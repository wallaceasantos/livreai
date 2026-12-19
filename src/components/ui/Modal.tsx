import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: React.ReactNode;
  panelClassName?: string;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function Modal({ open, onClose, labelledBy, children, panelClassName = 'max-w-lg' }: ModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const openRef = useRef(open);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const lastFocusedWhileClosedRef = useRef<HTMLElement | null>(null);
  const reduceMotion = useReducedMotion();

  onCloseRef.current = onClose;
  openRef.current = open;

  // Lock the page behind the dialog without causing a horizontal jump.
  useEffect(() => {
    if (!open) return;
    const { overflow, paddingRight } = document.body.style;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [open]);

  // Remember what had focus right before the dialog opened. Chrome moves focus
  // to the first autofocused field during commit, so we listen while closed.
  useEffect(() => {
    if (open) return;
    function handleFocusIn(event: FocusEvent) {
      // Ignore the autofocused field inside the dialog: this listener is
      // removed only after commit, after React has already moved focus.
      if (openRef.current) return;
      if (event.target instanceof HTMLElement) {
        lastFocusedWhileClosedRef.current = event.target;
      }
    }
    document.addEventListener('focusin', handleFocusIn);
    return () => document.removeEventListener('focusin', handleFocusIn);
  }, [open]);

  // Escape, focus trap, and focus restoration.
  useEffect(() => {
    if (!open) return;
    previouslyFocusedRef.current =
      lastFocusedWhileClosedRef.current ??
      (document.activeElement as HTMLElement | null);

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) {
        panel.focus({ preventScroll: true });
      }
    }, 30);

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const panel = panelRef.current;
      if (!panel) return;

      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) => element.getClientRects().length > 0 && !element.hasAttribute('inert'),
      );

      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;

      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      const previous = previouslyFocusedRef.current;
      if (previous && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-scrim fixed inset-0 z-[90] flex items-end justify-center overflow-y-auto p-3 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              onCloseRef.current();
            }
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            tabIndex={-1}
            className={`modal-surface ${panelClassName} focus:outline-none`}
            initial={{
              opacity: 0,
              transform: reduceMotion ? 'none' : 'translateY(12px) scale(0.97)',
            }}
            animate={{ opacity: 1, transform: 'translateY(0) scale(1)' }}
            exit={{
              opacity: 0,
              transform: reduceMotion ? 'none' : 'translateY(8px) scale(0.985)',
            }}
            transition={{
              duration: reduceMotion ? 0.2 : 0.38,
              ease: [0.23, 1, 0.32, 1],
            }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
