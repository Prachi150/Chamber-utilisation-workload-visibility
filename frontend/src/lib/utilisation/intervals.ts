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
