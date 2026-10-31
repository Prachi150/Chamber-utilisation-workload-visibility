import { format, isSameDay, isSameYear } from "date-fns";

const nf0 = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export const NA = "N/A";

/** "1,467 h"; one decimal below 10 h so small values don't round to 0. */
export function formatHours(h: number | null | undefined, unit = " h"): string {
  if (h == null || Number.isNaN(h)) return NA;
  if (h > 0 && h < 10) return `${nf1.format(h)}${unit}`;
  return `${nf0.format(h)}${unit}`;
}

export function formatPct(p: number | null | undefined, digits = 1): string {
  if (p == null || Number.isNaN(p)) return NA;
  return `${p.toFixed(digits)}%`;
}

export function formatPoints(delta: number): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  return `${sign}${Math.abs(delta).toFixed(1)} pts`;
}

/** "05 Oct, 11:00" – year added only when it differs from now. */
export function formatDateTime(ms: number | null | undefined, now = Date.now()): string {
  if (ms == null) return "—";
  return format(ms, isSameYear(ms, now) ? "dd MMM, HH:mm" : "dd MMM yyyy, HH:mm");
}

/** Relative-friendly: "Today 14:00", "Tomorrow 09:00", else date-time. */
export function formatWhen(ms: number | null | undefined, now: number): string {
  if (ms == null) return "—";
  if (isSameDay(ms, now)) return `Today, ${format(ms, "HH:mm")}`;
  if (isSameDay(ms, now + 86_400_000)) return `Tomorrow, ${format(ms, "HH:mm")}`;
  return formatDateTime(ms, now);
}

/** "3d 4h", "18h", "45m". */
export function formatDuration(hours: number | null | undefined): string {
  if (hours == null || Number.isNaN(hours)) return "—";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  const total = Math.round(hours);
  const d = Math.floor(total / 24);
  const h = total % 24;
  if (!d) return `${h}h`;
  return h ? `${d}d ${h}h` : `${d}d`;
}

/**
 * "6 days 15 hrs" (or compact "6d 15h"). Whole hours rounded down, which is how
 * LG's IOsense chamber page shows runtime and downtime, so the numbers match it.
 */
export function formatDaysHours(hours: number | null | undefined, compact = false): string {
  if (hours == null || !Number.isFinite(hours)) return "—";
  const total = Math.floor(hours + 1e-9);
  const d = Math.floor(total / 24);
  const h = total % 24;
  if (compact) return d ? `${d}d ${h}h` : `${h}h`;
  return [d ? `${d} day${d === 1 ? "" : "s"}` : "", `${h} hr${h === 1 ? "" : "s"}`].filter(Boolean).join(" ");
}

/** "in 2d 4h" / "2d 4h ago". */
/** How long ago, in words: "20 minutes", "3 hours", "8 days", "9 months". */
export function formatAge(ms: number, now: number): string {
  const min = Math.max(0, (now - ms) / 60_000);
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (min < 60) return say(Math.floor(min), "minute");
  if (min < 48 * 60) return say(Math.floor(min / 60), "hour");
  if (min < 60 * 24 * 60) return say(Math.floor(min / (24 * 60)), "day");
  return say(Math.floor(min / (30 * 24 * 60)), "month");
}

/** A climate value as LG's Overview shows it: one decimal ("85.0"). */
export const formatReading = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(1));

export function formatRelative(ms: number, now: number): string {
  const diffH = (ms - now) / 3_600_000;
  if (Math.abs(diffH) < 1 / 60) return "now";
  return diffH > 0 ? `in ${formatDuration(diffH)}` : `${formatDuration(-diffH)} ago`;
}
