"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkloadDataset } from "@/types/domain";
import type { Range } from "@/lib/utilisation/periods";
import { fetchWorkloadForPeriod } from "@/services/workloadService";
import { AuthRequiredError } from "@/services/data-source";

/**
 * Reference clock: `?now=2026-10-01T10:00` when given (tests), else the browser clock.
 * Rounded to the minute. Starts once `ready` (the site's settings are loaded), so the first
 * request already goes to the right IOsense address.
 */
export function useReferenceClock(ready: boolean) {
  const [now, setNow] = useState<number | null>(null);
  const read = useCallback(() => {
    const pinned = new URLSearchParams(window.location.search).get("now");
    const parsed = pinned ? Date.parse(pinned) : NaN;
    const base = Number.isNaN(parsed) ? Date.now() : parsed;
    return Math.floor(base / 60_000) * 60_000;
  }, []);
  useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clock is client-only to avoid hydration drift.
    setNow(read());
  }, [ready, read]);
  const refresh = useCallback(() => setNow(read()), [read]);
  return { now, refresh };
}

type Status = "idle" | "loading" | "ready" | "error" | "signin";

/**
 * Loads the dataset for a period. While a new period loads, the previous dataset stays on
 * screen together with the period it belongs to (`loadedPeriod`), so the page never mixes
 * a new date axis with old data.
 */
export function useWorkloadData<P extends Range>(period: P | null, asOf: number | null) {
  const [loaded, setLoaded] = useState<{ data: WorkloadDataset; period: P } | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);
  // The latest period object for the start/end being loaded (granularity changes alter it without a reload).
  // Updated before the load effect below runs, so a finished load stores the period it was for.
  const latest = useRef(period);
  useEffect(() => {
    latest.current = period;
  });

  const start = period?.start;
  const end = period?.end;

  useEffect(() => {
    if (start == null || end == null || asOf == null) return;
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- request lifecycle state.
    setStatus("loading");
    setError(null);
    fetchWorkloadForPeriod({ start, end }, { asOf, signal: ac.signal })
      .then((data) => {
        if (ac.signal.aborted || !latest.current) return;
        setLoaded({ data, period: latest.current });
        setStatus("ready");
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted || (e instanceof DOMException && e.name === "AbortError")) return;
        setError(e instanceof Error ? e.message : "Unable to load chamber workload.");
        // A missing or rejected session asks for sign-in instead of showing an error.
        setStatus(e instanceof AuthRequiredError ? "signin" : "error");
      });
    return () => ac.abort();
  }, [start, end, asOf, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const data = loaded?.data ?? null;
  // The current period object once its own data is in (picks up granularity changes); else the one the data was loaded for.
  const loadedPeriod = loaded && period && loaded.period.start === period.start && loaded.period.end === period.end ? period : (loaded?.period ?? null);

  return {
    data,
    loadedPeriod,
    status,
    error,
    isInitialLoad: status === "loading" && data == null,
    isRefreshing: status === "loading" && data != null,
    retry,
  };
}
