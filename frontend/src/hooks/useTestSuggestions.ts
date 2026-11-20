"use client";

import { useEffect, useState } from "react";
import type { TestSuggestions } from "@/types/domain";
import type { Range } from "@/lib/utilisation/periods";
import { fetchSuggestions } from "@/services/workloadService";

/**
 * Test items not started yet from plans created in the period, with LG's suggested chambers.
 * Reloaded when the period changes and on Refresh (`asOf`, `attempt`); the last answer stays on
 * screen, marked `loading`, while the next one is on its way.
 */
export function useTestSuggestions(period: Range | null, asOf: number | null, attempt: number) {
  const [state, setState] = useState<{ key: string; data?: TestSuggestions; loading: boolean }>({ key: "", loading: false });
  const start = period?.start;
  const end = period?.end;

  useEffect(() => {
    if (start == null || end == null || asOf == null) return;
    const ac = new AbortController();
    const key = `${start}-${end}`;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- request lifecycle state.
    setState((prev) => ({ key, data: prev.key === key ? prev.data : undefined, loading: true }));
    fetchSuggestions({ start, end }, { asOf, signal: ac.signal })
      .then((data) => {
        if (!ac.signal.aborted) setState({ key, data, loading: false });
      })
      .catch(() => {
        // Not signed in yet, or cancelled: the workload load handles sign-in, then retries.
        if (!ac.signal.aborted) setState((prev) => ({ ...prev, loading: false }));
      });
    return () => ac.abort();
  }, [start, end, asOf, attempt]);

  return { suggestions: state.data, loading: state.loading };
}
