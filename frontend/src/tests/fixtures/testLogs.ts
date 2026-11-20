import type { RawTestLog } from "@/services/data-source/iosense/adapter";
import { CHAMBERS } from "@/services/data-source/iosense/config";

/**
 * Made-up test logs in the shape PUT LGEC/testLogs returns – for tests only. The dashboard
 * itself has no built-in data, and we cannot reach LG's IOsense from here.
 *
 * Every chamber except Chamber 08 runs tests from June to mid-December 2026. Chamber 12 runs
 * many short tests three at a time, as the real one does, so its months need several 100-row pages.
 */
export const RELIABILITY_TESTS = ["THB Test", "Durability", "Heat shock", "ON-OFF Cycle Test"];
export const MP_TESTS = ["Hot & Cold cycle test", "Salt spray experiment", "High temperature and humidity"];
/** Chamber 08 has no tests at all. */
export const IDLE_CHAMBER = "LGPLC_N1";

const CATEGORIES = ["AC - Air Conditioner", "REF - Refrigerator", "WM - Washing Machine"];
const PARTS = ["PCB Assembly", "Compressor", "Fan motor", "Door gasket", "Control panel"];
const SUPPLIERS = ["INHOUSE", "Supplier A", "Supplier B"];
const H = 3_600_000;
const FROM = Date.parse("2026-06-01T00:00:00Z");
const UNTIL = Date.parse("2026-12-15T00:00:00Z");
const iso = (t: number) => new Date(t).toISOString();

/** Small seeded generator (mulberry32), so every run sees the same rows. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Rows with known content, for checks on specific fields and statuses. */
export const KNOWN_ROWS = {
  /** Spans 31 Oct 2026: running then. */
  thb: {
    _id: "LGPLC_J1-THB",
    devID: "LGPLC_J1",
    planId: "PLAN-0001",
    testName: "THB",
    testType: "Reliability",
    productCategory: "REF - Refrigerator",
    partName: "Main PCB",
    partNumber: "EBR00000001",
    supplierName: "INHOUSE",
    inspector: "inspector.one@example.com",
    sampleQuantityTested: 3,
    sampleQuantityDestroyed: 0,
    startDateTime: "2026-10-20T04:30:00.000Z",
    endDateTime: "2026-11-10T04:30:00.000Z",
    plannedDuration: 504,
    status: "In Progress",
  },
  /** Still labelled "In Progress" although it ended on 10 Oct 2026. */
  staleInProgress: {
    _id: "LGPLC_L1-ADH",
    devID: "LGPLC_L1",
    testName: "Adhesion test",
    testType: "MP",
    productCategory: "AC - Air Conditioner",
    partName: "Door gasket",
    partNumber: "EBR00000002",
    supplierName: "Supplier A",
    startDateTime: "2026-10-08T03:30:00.000Z",
    endDateTime: "2026-10-10T03:30:00.000Z",
    plannedDuration: 48,
    status: "In Progress",
  },
  /** Stored "Cancelled": shown, but never chamber time. */
  cancelled: {
    _id: "LGPLC_K1-CXL",
    devID: "LGPLC_K1",
    testName: "Durability",
    testType: "Reliability",
    productCategory: "REF - Refrigerator",
    partName: "Compressor",
    partNumber: "EBR00000003",
    supplierName: "INHOUSE",
    startDateTime: "2026-10-20T04:30:00.000Z",
    endDateTime: "2026-10-25T04:30:00.000Z",
    plannedDuration: 120,
    status: "Cancelled",
  },
  /** Stored "Downtime" and still on at 31 Oct 2026: the chamber is stopped. */
  downtime: {
    _id: "LGPLC_H1-DWN",
    devID: "LGPLC_H1",
    testName: "THB Test",
    testType: "Reliability",
    productCategory: "WM - Washing Machine",
    partName: "Control panel",
    partNumber: "EBR00000004",
    supplierName: "INHOUSE",
    startDateTime: "2026-10-28T04:30:00.000Z",
    endDateTime: "2026-11-03T04:30:00.000Z",
    plannedDuration: 144,
    status: "Downtime",
  },
} satisfies Record<string, RawTestLog>;

/** Six samples tested together in Chamber 11, 12–16 Oct 2026 – more overlapping tests than a row shows at once. */
export const BURST_ROWS: RawTestLog[] = Array.from({ length: 6 }, (_, k) => ({
  _id: `LGPLC_L1-BURST-${k + 1}`,
  devID: "LGPLC_L1",
  testName: `Salt spray sample ${k + 1}`,
  testType: "MP",
  productCategory: "AC - Air Conditioner",
  partName: "Outdoor unit panel",
  partNumber: `EBR0000010${k}`,
  supplierName: "INHOUSE",
  startDateTime: "2026-10-12T04:00:00.000Z",
  endDateTime: "2026-10-16T04:00:00.000Z",
  plannedDuration: 96,
  status: "Completed",
}));

function generate(): RawTestLog[] {
  const rows: RawTestLog[] = [...Object.values(KNOWN_ROWS), ...BURST_ROWS];
  CHAMBERS.forEach((chamber, i) => {
    if (chamber.devID === IDLE_CHAMBER) return;
    const r = random(i + 1);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
    const busy = chamber.devID === "LGPLC_A1";
    let n = 0;
    for (let lane = 0; lane < (busy ? 3 : 1 + (i % 2)); lane++) {
      let start = FROM + Math.floor(r() * 48) * H;
      while (start < UNTIL) {
        const reliability = r() < 0.5;
        const hours = busy ? 6 + Math.floor(r() * 24) : 12 + Math.floor(r() * 24 * 9);
        const end = start + hours * H;
        rows.push({
          _id: `${chamber.devID}-${String(++n).padStart(3, "0")}`,
          devID: chamber.devID,
          planId: `PLAN-${1000 + i * 100 + (n % 100)}`,
          productCategory: pick(CATEGORIES),
          testType: reliability ? "Reliability" : "MP",
          testName: pick(reliability ? RELIABILITY_TESTS : MP_TESTS),
          partName: pick(PARTS),
          partNumber: `EBR${10_000_000 + Math.floor(r() * 89_999_999)}`,
          supplierName: pick(SUPPLIERS),
          inspector: `inspector${1 + Math.floor(r() * 4)}@example.com`,
          sampleQuantityTested: 1 + Math.floor(r() * 5),
          sampleQuantityDestroyed: r() < 0.2 ? 1 : 0,
          startDateTime: iso(start),
          endDateTime: iso(end),
          plannedDuration: hours,
          // LG's stored label lags behind the dates; the dashboard derives the status itself.
          status: end < Date.parse("2026-09-01T00:00:00Z") ? "Completed" : "Not Started",
          createdAt: iso(start - 24 * H),
        });
        start = end + Math.floor(r() * (busy ? 6 : 72)) * H;
      }
    }
  });
  return rows;
}

export const TEST_LOGS: readonly RawTestLog[] = generate();

/** What LGEC/testLogs answers: one chamber's logs overlapping [startTime, endTime], one page at a time. */
export function testLogsPage(body: { devID: string; startTime: string; endTime: string }, page: number, limit: number) {
  const from = Date.parse(body.startTime);
  const to = Date.parse(body.endTime);
  const all = TEST_LOGS.filter((row) => {
    if (row.devID !== body.devID) return false;
    const start = Date.parse(row.startDateTime!);
    const end = row.endDateTime ? Date.parse(row.endDateTime) : start + Number(row.plannedDuration ?? 0) * H;
    return start < to && end > from;
  });
  return { totalCount: all.length, data: all.slice((page - 1) * limit, page * limit) };
}

/** Runtime/downtime per chamber for October 2026 (IST), in seconds. Chamber 12's are the figures on LG's own page. */
export const RUN_DOWN_OCTOBER: Record<string, { runTime: number; downTime: number }> = {
  LGPLC_J1: { runTime: 360_000, downTime: 36_000 },
  LGPLC_A1: { runTime: 572_895, downTime: 488_923 },
};
const OCTOBER_S = 31 * 86_400;

/** What LGEC/runTimeDownTime answers, in seconds: the October rate over the window asked for (its end is inclusive). */
export function runDownTime(body: { devID: string; startTime: string; endTime: string }) {
  const rate = RUN_DOWN_OCTOBER[body.devID] ?? { runTime: 0, downTime: 0 };
  const seconds = (Date.parse(body.endTime) + 1 - Date.parse(body.startTime)) / 1000;
  return { runTime: (rate.runTime * seconds) / OCTOBER_S, downTime: (rate.downTime * seconds) / OCTOBER_S };
}

/**
 * What deviceData/lastDP answers: each sensor's latest reading, as text ([] when it has none).
 * As recorded on 31 Oct: Chamber 01 reports 85 °C / 85 % right now, Chamber 12 stopped reporting
 * on 28 Oct, and Chamber 11 has no readings. Others: 39.8 / 40 °C, 59.5 / 60 %.
 */
export const READINGS_AT = "2026-10-31T01:14:00.000Z"; // 06:44 IST
const READINGS: Record<string, { set: [number, number]; actual: [number, number]; time: string } | null> = {
  LGPLC_J1: { set: [85, 85], actual: [85, 85], time: READINGS_AT },
  LGPLC_A1: { set: [60, 90], actual: [60, 0], time: "2026-10-28T03:26:39.984Z" },
  LGPLC_L1: null,
  // The widest values seen on LG's cards, 8 days old.
  LGPLC_G1: { set: [-25, 0], actual: [-25, 100], time: "2026-10-23T04:13:00.000Z" },
};
/**
 * The Runtime signal (D20): 1 while a chamber runs, 0 when it is switched off. Chamber 08 (no tests)
 * and Chamber 05 (its THB Test in Downtime) are switched off; Chamber 11, with nothing running, is
 * switched on – idle. The rest run their tests.
 */
export const SWITCHED_OFF = ["LGPLC_N1", "LGPLC_H1"];
export function latestReadings(body: { devID: string; sensors: string[] }) {
  const r = body.devID in READINGS ? READINGS[body.devID] : { set: [40, 60] as [number, number], actual: [39.8, 59.5] as [number, number], time: READINGS_AT };
  const value: Record<string, string> = r ? { D0: String(r.set[0]), D1: String(r.actual[0]), D2: String(r.set[1]), D3: String(r.actual[1]) } : {};
  const point = (d: string) =>
    d === "D20" ? { time: READINGS_AT, value: SWITCHED_OFF.includes(body.devID) ? "0" : "1" } : r && value[d] != null ? { time: r.time, value: value[d] } : [];
  return { devID: body.devID, data: Object.fromEntries(body.sensors.map((d) => [d, point(d)])) };
}
