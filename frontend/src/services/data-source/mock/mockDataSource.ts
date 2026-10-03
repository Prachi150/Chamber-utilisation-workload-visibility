import type { WorkloadDataset } from "@/types/domain";
import type { ChamberDataSource } from "../types";
import { generateMockWorkload } from "./generator";

const cache = new Map<number, WorkloadDataset>();

function snapshot(asOf: number) {
  const key = Math.floor(asOf / 60_000) * 60_000;
  let data = cache.get(key);
  if (!data) {
    data = generateMockWorkload(key);
    cache.clear();
    cache.set(key, data);
  }
  return data;
}

const LATENCY_MS = 220;

/** Synthetic provider. Behaves like a remote API: async, abortable, window-filtered. */
export const mockDataSource: ChamberDataSource = {
  id: "mock",
  isSynthetic: true,
  getWorkload(query, options) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        try {
          const all = snapshot(options?.asOf ?? Date.now());
          const overlaps = (start: number, end: number) => start < query.to && end > query.from;
          resolve({
            ...all,
            tests: all.tests.filter((t) => {
              const start = t.actualStart ?? t.plannedStart;
              const end = t.actualEnd ?? t.expectedEnd ?? t.plannedEnd;
              return overlaps(Math.min(start, t.plannedStart), Math.max(end, t.plannedEnd));
            }),
            downtime: all.downtime.filter((d) => overlaps(d.start, d.end)),
          });
        } catch (error) {
          reject(error);
        }
      }, LATENCY_MS);
      options?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
  },
};
