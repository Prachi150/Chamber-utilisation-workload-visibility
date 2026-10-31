"use client";

import { useState } from "react";
import { ExternalLink, KeyRound, Loader2 } from "lucide-react";

interface Props {
  /** Why sign-in is needed (no session yet, or the session expired). */
  reason: string | null;
  onSignIn: (token: string) => Promise<void>;
  /** IOsense web app, where users generate the token. */
  portalUrl?: string;
}

/** IOsense sign-in with an SSO token. The token never leaves this browser tab's session storage. */
export function SignInPanel({ reason, onSignIn, portalUrl }: Props) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSignIn(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-10 max-w-md rounded-md border border-line bg-surface p-6 shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <KeyRound size={16} aria-hidden />
        </span>
        <h2 className="text-[15px] font-semibold text-ink">Sign in to IOsense</h2>
      </div>
      <p className="mt-3 text-[13px] text-ink-2">
        In IOsense, open <b className="font-semibold">Profile → Generate Token</b> and copy the <b className="font-semibold">SSO token</b>, then paste it here.
      </p>
      {portalUrl && (
        <a
          href={portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-600 hover:underline"
        >
          Open IOsense <ExternalLink size={13} aria-hidden />
        </a>
      )}
      {reason && <p className="mt-2 text-xs text-ink-3">{reason}</p>}
      <form onSubmit={submit} className="mt-4 space-y-3">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium uppercase tracking-wide text-ink-3">SSO token</span>
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="h-9 rounded border border-line px-2.5 font-mono text-[13px] outline-none focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-100"
          />
        </label>
        {error && (
          <p role="alert" className="text-xs text-[#b42318]">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !token.trim()}
          className="inline-flex h-9 w-full items-center justify-center gap-2 rounded bg-nav text-[13px] font-semibold text-white hover:bg-nav-2 disabled:opacity-50"
        >
          {busy && <Loader2 size={14} className="animate-spin" />} Sign in
        </button>
      </form>
      <p className="mt-3 text-[11px] text-ink-3">Works only inside the LG network. The session is kept for this browser tab and cleared when you close it.</p>
    </div>
  );
}
