import type { ReactNode } from "react";

interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  /** A refetch is in flight: a progress bar runs along the top; the content stays as it is. */
  busy?: boolean;
}

export function Card({ title, subtitle, actions, footer, children, className = "", bodyClassName = "", id, busy }: CardProps) {
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-title` : undefined}
      aria-busy={busy || undefined}
      className={`relative flex min-w-0 flex-col rounded-lg border border-line bg-surface shadow-card ${className}`}
    >
      {busy && <div role="progressbar" aria-label="Loading" className="loading-bar" />}
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-lg border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            {title && (
              <h2 id={id ? `${id}-title` : undefined} className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                {title}
                {busy && <span className="text-[11px] font-normal text-ink-3">Loading…</span>}
              </h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={`min-h-0 flex-1 ${bodyClassName}`}>{children}</div>
      {footer && <footer className="border-t border-line px-4 py-2 text-xs text-ink-3">{footer}</footer>}
    </section>
  );
}
