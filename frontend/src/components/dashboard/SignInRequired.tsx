"use client";

import { ExternalLink, KeyRound } from "lucide-react";

interface Props {
  /** Why there is no session: no token in the link, a rejected token, or an expired session. */
  reason: string | null;
  /** IOsense web app, where users open the dashboard from. */
  portalUrl?: string;
}

/**
 * Shown when there is no IOsense session. The dashboard signs in only from the `?token=` its
 * link carries – IOsense adds it when it opens the dashboard – so there is nothing to type here.
 */
export function SignInRequired({ reason, portalUrl }: Props) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-lg border border-line bg-surface p-6 shadow-card">
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <KeyRound size={16} aria-hidden />
        </span>
        <h2 className="text-[15px] font-semibold text-ink">Open this dashboard from IOsense</h2>
      </div>
      <p className="mt-3 text-[13px] text-ink-2">You are signed in automatically when IOsense opens it.</p>
      {reason && <p className="mt-2 text-xs text-ink-3">{reason}</p>}
      {portalUrl && (
        <a
          href={portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-600 hover:underline"
        >
          Open IOsense <ExternalLink size={13} aria-hidden />
        </a>
      )}
    </div>
  );
}
