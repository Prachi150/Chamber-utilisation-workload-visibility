import type { ChamberSuggestion, PendingTestItem } from "@/types/domain";
import type { WorkloadFilters } from "@/lib/utilisation/aggregate";

/** A pending item as one chamber sees it. */
export interface SuggestedItem {
  item: PendingTestItem;
  suggestion: ChamberSuggestion;
  /** Other chambers running an identical test it could run alongside now. */
  joinElsewhere: string[];
  /** Other chambers free for it now. */
  freeElsewhere: string[];
}

/** What one chamber could take, in LG's ranking. */
export interface ChamberSuggestions {
  chamberId: string;
  /** Clubbing: items that can run alongside an identical test already running here. */
  join: SuggestedItem[];
  /** Items that can start now: the chamber is idle. */
  start: SuggestedItem[];
  /** The chamber runs a different test until then; null when no item said so. */
  busyUntil: number | null;
  /** The tests running here that items can run alongside. */
  running: { name: string; endsAt?: number }[];
}

export const canGoInNow = (s: ChamberSuggestion) => s.fit === "clubbing" || s.fit === "idle";

export const suggestionCount = (c: ChamberSuggestions | undefined) => (c ? c.join.length + c.start.length : 0);

/** The items the dashboard's Product category and Test type filters let through. */
export function filterItems(items: PendingTestItem[], f: Pick<WorkloadFilters, "productCategories" | "testTypes">) {
  return items.filter(
    (i) => (f.productCategories.length === 0 || f.productCategories.includes(i.productCategory)) && (f.testTypes.length === 0 || f.testTypes.includes(i.type)),
  );
}

/** The plans waiting longest first. */
const byPriority = (a: SuggestedItem, b: SuggestedItem) => a.item.plan.createdAt - b.item.plan.createdAt;

/** Every chamber's suggestions, keyed by chamber id; chambers no item mentions get empty lists. */
export function suggestionsByChamber(items: PendingTestItem[], chamberIds: string[]): Record<string, ChamberSuggestions> {
  const out: Record<string, ChamberSuggestions> = Object.fromEntries(
    chamberIds.map((id) => [id, { chamberId: id, join: [], start: [], busyUntil: null, running: [] } satisfies ChamberSuggestions]),
  );
  for (const item of items) {
    const where = (fit: ChamberSuggestion["fit"]) => item.suggestions.filter((s) => s.fit === fit).map((s) => s.chamberId);
    const joinable = where("clubbing");
    const free = where("idle");
    for (const suggestion of item.suggestions) {
      const c = out[suggestion.chamberId];
      if (!c) continue;
      const other = (id: string) => id !== suggestion.chamberId;
      const entry = { item, suggestion, joinElsewhere: joinable.filter(other), freeElsewhere: free.filter(other) };
      if (suggestion.fit === "clubbing") {
        c.join.push(entry);
        const t = suggestion.runningTest;
        if (t && !c.running.some((r) => r.name.toLowerCase() === t.name.toLowerCase())) c.running.push(t);
      } else if (suggestion.fit === "idle") c.start.push(entry);
      else c.busyUntil = c.busyUntil == null ? suggestion.from : Math.min(c.busyUntil, suggestion.from);
    }
  }
  for (const c of Object.values(out)) {
    c.join.sort(byPriority);
    c.start.sort(byPriority);
  }
  return out;
}
