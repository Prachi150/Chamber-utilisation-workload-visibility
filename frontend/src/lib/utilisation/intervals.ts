import type { DowntimeEvent, TestRun } from "@/types/domain";

export const HOUR_MS = 3_600_000;

export type SegmentKind = "actual" | "planned";

export interface Segment {
  start: number;
  end: number;
  kind: SegmentKind;
}

export const overlapMs = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

/**
 * Hours covered by the union of intervals – time is counted once even when
 * several tests share a chamber at the same moment.
 */
export function unionHours(intervals: { start: number; end: number }[]): number {
  if (!intervals.length) return 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  let total = 0;
  let { start, end } = sorted[0];
  for (const iv of sorted.slice(1)) {
    if (iv.start <= end) end = Math.max(end, iv.end);
    else {
      total += end - start;
      ({ start, end } = iv);
    }
  }
  return (total + end - start) / HOUR_MS;
}

export const overlapHours = (seg: { start: number; end: number }, start: number, end: number) =>
  overlapMs(seg.start, seg.end, start, end) / HOUR_MS;

/**
 * Physical chamber occupancy of a test. Elapsed time is "actual"; time after
 * `now` is "planned" (the current forecast). Never overlaps itself.
 */
export function occupancySegments(test: TestRun, now: number): Segment[] {
  switch (test.status) {
    case "completed":
      return test.actualStart != null && test.actualEnd != null
        ? [{ start: test.actualStart, end: test.actualEnd, kind: "actual" }]
        : [];
    // A cancelled test did not run as planned: it never counts as chamber use.
    case "cancelled":
      return [];
    // A test in downtime still holds the chamber.
    case "downtime":
    case "running": {
      const start = test.actualStart ?? test.plannedStart;
      const end = test.expectedEnd ?? test.plannedEnd;
      const segs: Segment[] = [{ start, end: Math.min(now, end), kind: "actual" }];
      if (end > now) segs.push({ start: now, end, kind: "planned" });
      return segs;
    }
    case "planned": {
      const start = Math.max(test.plannedStart, now);
      return test.plannedEnd > start ? [{ start, end: test.plannedEnd, kind: "planned" }] : [];
    }
  }
}

export function downtimeSegments(event: DowntimeEvent, now: number): Segment[] {
  if (event.end <= now) return [{ start: event.start, end: event.end, kind: "actual" }];
  if (event.start >= now) return [{ start: event.start, end: event.end, kind: "planned" }];
  return [
    { start: event.start, end: now, kind: "actual" },
    { start: now, end: event.end, kind: "planned" },
  ];
}

/** Span used for display (start → expected/actual end). */
export function displaySpan(test: TestRun) {
  const start = test.actualStart ?? test.plannedStart;
  const end = test.actualEnd ?? test.expectedEnd ?? test.plannedEnd;
  return { start, end };
}

/**
 * The stretches of [from, to) that none of `busy` covers: when a chamber held no test (and was not down).
 * Gaps shorter than `minMs` are dropped – a changeover between tests is not idle time worth showing.
 */
export function idleGaps(busy: { start: number; end: number }[], from: number, to: number, minMs = 0): { start: number; end: number }[] {
  if (to <= from) return [];
  const sorted = busy.filter((b) => b.end > from && b.start < to).sort((a, b) => a.start - b.start);
  const gaps: { start: number; end: number }[] = [];
  let cursor = from;
  for (const b of sorted) {
    if (b.start > cursor) gaps.push({ start: cursor, end: Math.min(b.start, to) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= to) break;
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });
  return gaps.filter((g) => g.end - g.start >= minMs);
}
