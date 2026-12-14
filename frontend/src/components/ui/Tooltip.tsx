"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface TooltipState {
  content: ReactNode;
  x: number;
  y: number;
}

/**
 * One floating tooltip per chart. Follows the pointer, or anchors to the
 * focused element for keyboard users, and is clamped to the viewport.
 */
export function useFloatingTooltip() {
  const [state, setState] = useState<TooltipState | null>(null);

  const showAtPointer = useCallback((e: { clientX: number; clientY: number }, content: ReactNode) => {
    setState({ content, x: e.clientX, y: e.clientY });
  }, []);

  const showAtElement = useCallback((el: Element, content: ReactNode) => {
    const r = el.getBoundingClientRect();
    setState({ content, x: r.left + r.width / 2, y: r.top });
  }, []);

  const hide = useCallback(() => setState(null), []);

  const node = state ? <FloatingTooltip {...state} /> : null;
  return { showAtPointer, showAtElement, hide, node };
}

/** The CSS zoom on the page: below 1 on laptop screens (globals.css), else 1. */
function pageZoom(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
}

function FloatingTooltip({ content, x, y }: TooltipState) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + 14, top: y + 14 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const pad = 8;
    let left = x + 14;
    let top = y + 14;
    if (left + width + pad > window.innerWidth) left = x - width - 14;
    if (top + height + pad > window.innerHeight) top = y - height - 14;
    // Worked out in screen pixels; the tooltip itself sits inside the page's zoom (globals.css).
    const zoom = pageZoom();
    setPos({ left: Math.max(pad, left) / zoom, top: Math.max(pad, top) / zoom });
  }, [x, y, content]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      style={{ left: pos.left, top: pos.top }}
      className="pointer-events-none fixed z-50 min-w-48 max-w-80 rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink shadow-[0_4px_16px_rgb(15_23_42/0.08)]"
    >
      {content}
    </div>,
    document.body,
  );
}

/** Standard tooltip body: heading + label/value rows (values lead visually). */
export function TooltipBody({
  title,
  subtitle,
  rows,
  footer,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  rows: { label: ReactNode; value: ReactNode; key?: ReactNode }[];
  footer?: ReactNode;
}) {
  return (
    <div>
      <div className="font-semibold text-ink">{title}</div>
      {subtitle && <div className="text-[11px] text-ink-3">{subtitle}</div>}
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
        {rows.map((r, i) => (
          <div key={i} className="contents">
            <dt className="flex items-center gap-1.5 text-ink-3">
              {r.key}
              {r.label}
            </dt>
            <dd className="tabular text-right font-semibold text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
      {footer && <div className="mt-1.5 border-t border-line pt-1.5 text-[11px] text-ink-3">{footer}</div>}
    </div>
  );
}
