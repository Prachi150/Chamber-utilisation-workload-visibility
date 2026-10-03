"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkloadDataset } from "@/types/domain";
import type { Period } from "@/lib/utilisation/periods";
import { fetchWorkloadForPeriod } from "@/services/workloadService";

/**
 * Reference clock. Pinned via `?now=2026-10-01T10:00` for demos and tests,
 * otherwise the browser clock rounded to the minute.
 */
export function useReferenceClock() {
  const [now, setNow] = useState<number | null>(null);
  const read = useCallback(() => {
    const pinned = new URLSearchParams(window.location.search).get("now");
    const parsed = pinned ? Date.parse(pinned) : NaN;
    const base = Number.isNaN(parsed) ? Date.now() : parsed;
    return Math.floor(base / 60_000) * 60_000;
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clock is client-only to avoid hydration drift.
    setNow(read());
  }, [read]);
  const refresh = useCallback(() => setNow(read()), [read]);
  return { now, refresh };
}

type Status = "idle" | "loading" | "ready" | "error";

/**
 * Loads the dataset for a period. Previous data is kept while a new request
 * is in flight so charts hold their frame instead of flashing.
 */
export function useWorkloadData(period: Pick<Period, "start" | "end" | "previous"> | null, asOf: number | null) {
  const [data, setData] = useState<WorkloadDataset | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);

  const start = period?.start;
  const end = period?.end;
  const prevStart = period?.previous.start;
  const prevEnd = period?.previous.end;

  useEffect(() => {
    if (start == null || end == null || prevStart == null || prevEnd == null || asOf == null) return;
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- request lifecycle state.
    setStatus("loading");
    setError(null);
    fetchWorkloadForPeriod({ start, end, previous: { start: prevStart, end: prevEnd } }, { asOf, signal: ac.signal })
      .then((d) => {
        if (ac.signal.aborted) return;
        setData(d);
        setStatus("ready");
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted || (e instanceof DOMException && e.name === "AbortError")) return;
        setError(e instanceof Error ? e.message : "Unable to load chamber workload.");
        setStatus("error");
      });
    return () => ac.abort();
  }, [start, end, prevStart, prevEnd, asOf, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return {
    data,
    status,
    error,
    isInitialLoad: status === "loading" && data == null,
    isRefreshing: status === "loading" && data != null,
    retry,
  };
}
