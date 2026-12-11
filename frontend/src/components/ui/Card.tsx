import type { ReactNode } from "react";

interface CardProps {
  title?: ReactNode;
  /** Name for screen readers when the card shows no title. */
  label?: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  /** A refetch is in flight: a progress bar runs along the top; the content stays as it is. */
  busy?: boolean;
  /** Controls at the start of the header, before the title. */
  toolbar?: ReactNode;
  /**
   * Clip the content to the rounded corners (default). Off lets the header's pop-overs reach past the
   * card; the body must then clip itself.
   */
  clip?: boolean;
}

export function Card({ title, label, subtitle, actions, footer, children, className = "", bodyClassName = "", id, busy, toolbar, clip = true }: CardProps) {
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-title` : undefined}
      aria-label={title ? undefined : label}
      aria-busy={busy || undefined}
      className={`relative flex min-w-0 flex-col ${clip ? "overflow-clip" : ""} rounded-2xl border border-line/80 bg-surface shadow-card ${className}`}
    >
      {busy && <div role="progressbar" aria-label="Loading" className="loading-bar" />}
      {(title || actions || toolbar) && (
        <header className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 ${title || subtitle ? "pb-4 pt-5" : "py-3"}`}>
          {toolbar && <div className="flex min-w-0 flex-wrap items-center gap-2">{toolbar}</div>}
          {(title || subtitle) && (
            <div className="min-w-0">
              {title && (
                <h2 id={id ? `${id}-title` : undefined} className="flex items-center gap-2 text-base font-bold text-ink">
                  {title}
                  {busy && <span className="text-xs font-normal text-ink-3">Loading…</span>}
                </h2>
              )}
              {subtitle && <p className="mt-0.5 text-[13px] text-ink-3">{subtitle}</p>}
            </div>
          )}
          {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={`min-h-0 flex-1 ${bodyClassName}`}>{children}</div>
      {footer && <footer className="border-t border-line px-4 py-2 text-xs text-ink-3">{footer}</footer>}
    </section>
  );
}
