"use client";

import { useEffect, useState } from "react";
import type { ResultReport } from "@/types/domain";
import { fetchResultReport } from "@/services/workloadService";

type State = { status: "idle" } | { status: "loading" } | { status: "ready"; report: ResultReport | null } | { status: "error"; error: string };

/** A test plan's latest result report, looked up when asked for (a completed test's panel opens). */
export function useResultReport(planId: string | undefined): State {
  const [state, setState] = useState<{ planId?: string; value: State }>({ value: { status: "idle" } });

  useEffect(() => {
    if (!planId) return;
    const ac = new AbortController();
    fetchResultReport(planId, { signal: ac.signal })
      .then((report) => {
        if (!ac.signal.aborted) setState({ planId, value: { status: "ready", report } });
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted || (e instanceof DOMException && e.name === "AbortError")) return;
        setState({ planId, value: { status: "error", error: e instanceof Error ? e.message : String(e) } });
      });
    return () => ac.abort();
  }, [planId]);

  if (!planId) return { status: "idle" };
  // Until this plan's answer is in, an earlier plan's answer is not shown.
  return state.planId === planId ? state.value : { status: "loading" };
}
