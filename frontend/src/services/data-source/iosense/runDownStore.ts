import type { MachineTimeFigures } from "@/types/domain";

/**
 * Runtime/downtime is slow in IOsense (it is computed on request: ~20 s per chamber for four
 * months, minutes when several run at once). So a range is asked for in pieces – calendar
 * months, with today on its own – and finished pieces are kept in this browser: they no
 * longer change. Only today's piece is asked every time. Kept figures are renewed after 30 days.
 */
const KEY = "chamberUtil.iosense.runDown.v1";
/** A piece is final once it ended this long ago (late readings have arrived). */
const SETTLED_AFTER_MS = 3_600_000;
const KEEP_MS = 30 * 86_400_000;

interface Entry {
  runHours: number;
  downHours: number;
  savedAt: number;
}

export interface Piece {
  from: number;
  to: number;
}

/**
 * [from, to) cut at local month starts and at the start of today:
 * 15 Jul – 20 Sep → 15 Jul – 1 Aug, August, 1 – 20 Sep; this month → 1st – today, today – end.
 */
export function runDownPieces(from: number, to: number, now: number): Piece[] {
  const n = new Date(now);
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const pieces: Piece[] = [];
  for (let start = from; start < to; ) {
    const d = new Date(start);
    let end = Math.min(new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(), to);
    if (start < today && today < end) end = today;
    pieces.push({ from: start, to: end });
    start = end;
  }
  return pieces;
}

const keyOf = (devID: string, p: Piece) => `${devID}|${p.from}|${p.to}`;

function read(): Record<string, Entry> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Entry>;
  } catch {
    return {};
  }
}

/** A kept figure for this chamber and piece, if the piece is finished and was read recently. */
export function keptRunDown(devID: string, piece: Piece, now: number): MachineTimeFigures | undefined {
  const e = read()[keyOf(devID, piece)];
  return e && now - e.savedAt < KEEP_MS ? { runHours: e.runHours, downHours: e.downHours } : undefined;
}

/** Keeps a figure when its piece is finished; today's is always asked again. */
export function keepRunDown(devID: string, piece: Piece, figures: MachineTimeFigures, now: number) {
  if (piece.to > now - SETTLED_AFTER_MS) return;
  try {
    const all = read();
    for (const [k, e] of Object.entries(all)) if (now - e.savedAt >= KEEP_MS) delete all[k];
    all[keyOf(devID, piece)] = { ...figures, savedAt: now };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable or full: the figure is simply asked for again next time */
  }
}
