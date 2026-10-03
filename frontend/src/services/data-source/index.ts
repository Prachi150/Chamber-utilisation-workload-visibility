import type { ChamberDataSource } from "./types";
import { mockDataSource } from "./mock/mockDataSource";

export type { ChamberDataSource } from "./types";

/**
 * Resolves the active workload provider.
 *
 * NEXT_PUBLIC_WORKLOAD_SOURCE=mock (default) uses synthetic data. When the
 * on-prem adapter exists, register it here under its own key.
 */
const SOURCES: Record<string, ChamberDataSource> = {
  mock: mockDataSource,
};

export function getDataSource(): ChamberDataSource {
  const key = process.env.NEXT_PUBLIC_WORKLOAD_SOURCE ?? "mock";
  const source = SOURCES[key];
  if (!source) {
    throw new Error(`Unknown workload source "${key}". Expected one of: ${Object.keys(SOURCES).join(", ")}`);
  }
  return source;
}
