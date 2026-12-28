import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

interface LiquidGlassModalProps {
  open: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
  zIndexClass?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  usePortal?: boolean;
  backdropClassName?: string;
  panelClassName?: string;
}

/**
 * Tier-1 iOS 26 Liquid Glass modal wrapper (real backdrop blur + refractive rim + spring pop).
 * Automatically respects `.hnue-reduce-glass` and `prefers-reduced-motion`.
 */
export const LiquidGlassModal: React.FC<LiquidGlassModalProps> = ({
  open,
  onClose,
  children,
  maxWidthClass = 'max-w-lg',
  zIndexClass = 'z-50',
  ariaLabel,
  ariaLabelledBy,
  usePortal = false,
  backdropClassName = '',
  panelClassName = '',
}) => {
  useEffect(() => {
    if (!open || !onClose) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const content = (
    <div
      onClick={(e) => {
        if (onClose && e.target === e.currentTarget) onClose();
      }}
      className={`hnue-liquid-backdrop fixed inset-0 ${zIndexClass} flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 print:hidden ${backdropClassName}`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        onClick={(e) => e.stopPropagation()}
        className={`hnue-liquid-modal relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-3xl border ${maxWidthClass} ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );

  if (usePortal && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};
