import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({ title, description, icon, action, compact }: EmptyStateProps) {
  return (
    <div
      role="status"
      className={`flex flex-col items-center justify-center text-center ${compact ? "gap-1 px-4 py-6" : "gap-2 px-6 py-12"}`}
    >
      <div className="flex size-9 items-center justify-center rounded-full bg-surface-2 text-ink-3">
        {icon ?? <Inbox size={18} aria-hidden />}
      </div>
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {description && <p className="max-w-sm text-xs text-ink-3">{description}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
