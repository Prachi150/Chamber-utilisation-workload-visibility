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
  /** Dims content while a refetch is in flight (keeps layout stable). */
  busy?: boolean;
}

export function Card({ title, subtitle, actions, footer, children, className = "", bodyClassName = "", id, busy }: CardProps) {
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-title` : undefined}
      aria-busy={busy || undefined}
      className={`flex min-w-0 flex-col rounded-md border border-line bg-surface shadow-[0_1px_2px_rgb(16_24_40/0.04)] ${className}`}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            {title && (
              <h2 id={id ? `${id}-title` : undefined} className="text-[13px] font-semibold text-ink">
                {title}
              </h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={`min-h-0 flex-1 transition-opacity ${busy ? "opacity-60" : ""} ${bodyClassName}`}>{children}</div>
      {footer && <footer className="border-t border-line px-4 py-2 text-xs text-ink-3">{footer}</footer>}
    </section>
  );
}
