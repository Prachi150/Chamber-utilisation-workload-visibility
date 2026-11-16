import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEngine, chamberNow, chamberStats, type WorkloadFilters } from "@/lib/utilisation/aggregate";
import { toReadings, toTestRun, type RawTestLog } from "./adapter";
import { formatDaysHours } from "@/lib/format";
import { iosenseLiveSource } from "./iosenseDataSource";
import { setToken } from "./auth";
import { CHAMBERS, fillChamberPageUrl } from "./config";
import { AuthRequiredError } from "../errors";
import { CALL_TIMEOUT_MS, RUN_DOWN_TIMEOUT_MS } from "./source";
import { IDLE_CHAMBER, latestReadings, READINGS_AT, runDownTime, testLogsPage } from "@/tests/fixtures/testLogs";

const NOW = Date.parse("2026-10-31T06:45:00Z");
const row = (over: Partial<RawTestLog>): RawTestLog => ({
  _id: "x",
  devID: "LGPLC_L1",
  testName: "Hot & Cold",
  testType: "MP",
  productCategory: "AC - Air Conditioner",
  startDateTime: "2026-10-10T06:47:00.000Z",
  endDateTime: "2026-10-10T21:47:00.000Z",
  status: "In Progress",
  ...over,
});

describe("IOsense test log → TestRun", () => {
  it("trusts 'Completed'", () => {
    const t = toTestRun(row({ status: "Completed" }), NOW)!;
    expect(t.status).toBe("completed");
    expect(t.actualEnd).toBe(Date.parse("2026-10-10T21:47:00.000Z"));
  });

  it("an 'In Progress' test whose end date has passed is completed – as LG's own pages show it", () => {
    expect(toTestRun(row({ status: "In Progress" }), NOW)!.status).toBe("completed");
  });

  it("'Not Started' rows follow their dates (LG shows past ones as Completed)", () => {
    expect(toTestRun(row({ status: "Not Started" }), NOW)!.status).toBe("completed");
    const t = toTestRun(row({ status: "Not Started", startDateTime: "2026-10-30T00:00:00Z", endDateTime: "2026-11-02T00:00:00Z" }), NOW)!;
    expect(t.status).toBe("running");
    expect(t.expectedEnd).toBe(Date.parse("2026-11-02T00:00:00Z"));
  });

  it("future work is planned; planned duration (hours) sets the planned end", () => {
    const t = toTestRun(row({ status: "Not Started", startDateTime: "2026-11-05T00:00:00Z", endDateTime: null, plannedDuration: 48 }), NOW)!;
    expect(t.status).toBe("planned");
    expect(t.plannedEnd - t.plannedStart).toBe(48 * 3_600_000);
  });

  it("every logged test counts, however short", () => {
    const blip = toTestRun(row({ status: "Not Started", startDateTime: "2026-10-01T09:03:48Z", endDateTime: "2026-10-01T09:03:54Z" }), NOW)!;
    expect(blip.status).toBe("completed");
    expect(blip.actualEnd! - blip.actualStart!).toBe(6_000);
  });

  it("trusts 'Cancelled' always and 'Downtime' while the test is still on", () => {
    expect(toTestRun(row({ status: "Cancelled" }), NOW)!.status).toBe("cancelled");
    expect(toTestRun(row({ status: "Cancelled", startDateTime: "2026-11-05T00:00:00Z", endDateTime: "2026-11-06T00:00:00Z" }), NOW)!.status).toBe("cancelled");
    const on = { startDateTime: "2026-10-30T00:00:00Z", endDateTime: "2026-11-02T00:00:00Z" };
    expect(toTestRun(row({ status: "Downtime", ...on }), NOW)!.status).toBe("downtime");
    expect(toTestRun(row({ status: "Downtime" }), NOW)!.status).toBe("completed"); // ended 10 Oct
  });

  it("a cancelled test is listed but is not chamber time; a test in downtime still is", async () => {
    stubIOsense();
    const data = await iosenseLiveSource.getWorkload(october, { asOf: NOW });
    const engine = createEngine(data, ALL);
    const k1 = chamberStats(engine, engine.byId.get("LGPLC_K1")!, { start: Date.parse("2026-10-20T04:30:00Z"), end: Date.parse("2026-10-25T04:30:00Z") }, true);
    expect(k1.tests.some((t) => t.id === "LGPLC_K1-CXL")).toBe(true);
    const h1 = engine.byId.get("LGPLC_H1")!;
    expect(chamberNow(engine, h1).state).toBe("down");
  });

  it("cleans whitespace and drops rows without a start date", () => {
    expect(toTestRun(row({ testName: "Oil Test \n(Olive oil)  ", partName: " PCB Assembly,Main  " }), NOW)).toMatchObject({ testName: "Oil Test (Olive oil)", partName: "PCB Assembly,Main" });
    expect(toTestRun(row({ startDateTime: null }), NOW)).toBeNull();
  });
});

/** Stands in for LG's IOsense behind fetch, answering with the made-up rows in tests/fixtures. */
function stubIOsense(opts: { fail?: string[]; expired?: boolean; hang?: string[] } = {}) {
  const calls: { url: string; body: { devID: string; startTime: string; endTime: string }; headers: Record<string, string> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ url, body, headers: init.headers as Record<string, string> });
      const reply = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
      if (opts.expired) return reply({ success: false, errors: ["Invalid Authorization Bearer! please login again"] });
      if (opts.fail?.includes(body.devID)) return reply({ success: false, errors: ["Internal server error"] }, 500);
      // Never answers; gives up only when the request is aborted.
      if (opts.hang?.includes(body.devID)) return new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
      if (url.endsWith("/deviceData/lastDP")) return reply({ success: true, data: latestReadings(body) });
      const logs = url.match(/\/LGEC\/testLogs\/(\d+)\/(\d+)$/);
      return reply({ success: true, data: logs ? testLogsPage(body, Number(logs[1]), Number(logs[2])) : runDownTime(body) });
    }),
  );
  return calls;
}

const memoryStorage = () => {
  const store = new Map<string, string>();
  return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
};

beforeEach(() => {
  vi.stubGlobal("sessionStorage", memoryStorage());
  vi.stubGlobal("localStorage", memoryStorage());
  setToken("Bearer eyJ.fake.session");
});

// "This Month" on LG's pages = 1–31 Oct IST.
const october = { from: Date.parse("2026-09-30T18:30:00.000Z"), to: Date.parse("2026-10-31T18:30:00.000Z") };
const ALL: WorkloadFilters = { chamberIds: [], testType: "all", productCategory: "all", testStatus: "all" };

describe("IOsense live source (LGEC/testLogs)", () => {
  it("lists all 12 chambers as named on the Overview, and pages through every chamber's logs", async () => {
    const calls = stubIOsense();
    const data = await iosenseLiveSource.getWorkload(october, { asOf: NOW });
    expect(data.chambers.map((c) => c.name)).toEqual([
      "Chamber 01", "Chamber 04", "Chamber 05", "Chamber 07", "Chamber 08", "Chamber 09",
      "Chamber 11", "Chamber 12", "Chamber B", "Chamber C", "Chamber D", "Chamber F",
    ]);
    expect(data.chambers.map((c) => c.id)).toEqual(CHAMBERS.map((c) => c.devID));
    expect(data.chambers.find((c) => c.name === "Chamber 09")?.id).toBe("LGPLC_M1"); // Overview link: devID=LGPLC_M1
    // Chamber 12 has more than one page of logs; all of them arrive.
    const window = { devID: "LGPLC_A1", startTime: new Date(october.from).toISOString(), endTime: new Date(october.to).toISOString() };
    expect(testLogsPage(window, 1, 100).totalCount).toBeGreaterThan(100);
    expect(data.tests.filter((t) => t.chamberId === "LGPLC_A1")).toHaveLength(testLogsPage(window, 1, 100).totalCount);
    expect(calls.some((c) => c.body.devID === "LGPLC_A1" && c.url.endsWith("/testLogs/2/100"))).toBe(true);
    // Every call carries the session and LG's headers; nothing but the two read-only calls is made.
    for (const c of calls) {
      expect(c.headers).toMatchObject({ Authorization: "Bearer eyJ.fake.session", organisation: "http://10.102.120.46", "ngsw-bypass": "true" });
      expect(c.url).toMatch(/^http:\/\/10\.102\.120\.46:3002\/api\/account\/LGEC\/testLogs\/\d+\/100$/);
    }
    expect(data.notices).toEqual([]);
  });

  it("an idle chamber reads 0%; a chamber that failed to load shows no data, never 0%", async () => {
    stubIOsense({ fail: ["LGPLC_M1"] });
    const data = await iosenseLiveSource.getWorkload(october, { asOf: NOW });
    expect(data.coverage.byChamber?.LGPLC_M1).toBeNull();
    expect(data.notices?.join(" ")).toMatch(/^Chamber 09 could not be loaded: Internal server error/);
    const engine = createEngine(data, ALL);
    const m1 = chamberStats(engine, engine.byId.get("LGPLC_M1")!, { start: october.from, end: october.to });
    expect(m1.hasData).toBe(false);
    expect(m1.utilisation).toBeNull();
    const idle = chamberStats(engine, engine.byId.get(IDLE_CHAMBER)!, { start: october.from, end: october.to });
    expect(idle.hasData).toBe(true);
    expect(idle.utilisation).toBe(0);
  });

  it("a chamber IOsense never answers for is given up after the time limit and named; the rest load", async () => {
    vi.useFakeTimers();
    try {
      stubIOsense({ hang: ["LGPLC_M1"] });
      const loading = iosenseLiveSource.getWorkload(october, { asOf: NOW });
      await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS);
      const data = await loading;
      expect(data.coverage.byChamber?.LGPLC_M1).toBeNull();
      expect(data.notices).toEqual(["Chamber 09 could not be loaded: IOsense did not answer within 1 min."]);
      expect(data.tests.some((t) => t.chamberId === "LGPLC_A1")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancelling a load (a new range picked) cancels its calls without an error notice", async () => {
    stubIOsense({ hang: CHAMBERS.map((c) => c.devID) });
    const ac = new AbortController();
    const loading = iosenseLiveSource.getWorkload(october, { asOf: NOW, signal: ac.signal });
    ac.abort();
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  });

  it("a rejected session asks for sign-in again instead of showing an error", async () => {
    stubIOsense({ expired: true });
    await expect(iosenseLiveSource.getWorkload(october, { asOf: NOW })).rejects.toBeInstanceOf(AuthRequiredError);
  });

  it("derives statuses from the dates: Chamber 01's THB runs on 31 Oct; a stale 'In Progress' is completed", async () => {
    stubIOsense();
    const data = await iosenseLiveSource.getWorkload(october, { asOf: NOW });
    expect(data.tests.find((t) => t.id === "LGPLC_J1-THB")?.status).toBe("running");
    expect(data.tests.find((t) => t.id === "LGPLC_L1-ADH")?.status).toBe("completed");
  });

  it("parallel tests never push a chamber over 100%", async () => {
    stubIOsense();
    const engine = createEngine(await iosenseLiveSource.getWorkload(october, { asOf: NOW }), ALL);
    const stats = engine.chambersInScope.map((idx) => chamberStats(engine, idx, { start: october.from, end: october.to }));
    expect(stats.every((s) => s.hasData)).toBe(true);
    for (const s of stats) {
      expect(s.utilisation!).toBeGreaterThanOrEqual(0);
      expect(s.utilisation!).toBeLessThanOrEqual(100);
    }
  });
});

describe("IOsense runtime / downtime (LGEC/runTimeDownTime)", () => {
  /** After October: the whole month is finished. */
  const LATER = Date.parse("2026-11-15T00:00:00Z");

  it("covers exactly the selected range with LG's inclusive ends, today asked on its own", async () => {
    const calls = stubIOsense();
    await iosenseLiveSource.getMachineTime!(october, { asOf: NOW }); // 31 Oct, 12:15 IST
    expect(calls).toHaveLength(24);
    for (const c of calls) expect(c.url).toBe("http://10.102.120.46:3002/api/account/LGEC/runTimeDownTime");
    expect(calls.filter((c) => c.body.devID === "LGPLC_A1").map((c) => c.body)).toEqual([
      { devID: "LGPLC_A1", startTime: "2026-09-30T18:30:00.000Z", endTime: "2026-10-30T18:29:59.999Z", search: {} },
      { devID: "LGPLC_A1", startTime: "2026-10-30T18:30:00.000Z", endTime: "2026-10-31T18:29:59.999Z", search: {} },
    ]);
  });

  it("figures are seconds: Chamber 12 for October reads exactly as LG's page (6 days 15 hrs / 5 days 15 hrs)", async () => {
    stubIOsense();
    const a1 = (await iosenseLiveSource.getMachineTime!(october, { asOf: NOW })).byChamber.LGPLC_A1!;
    expect(formatDaysHours(a1.runHours)).toBe("6 days 15 hrs");
    expect(formatDaysHours(a1.downHours)).toBe("5 days 15 hrs");
    expect(formatDaysHours(a1.runHours, true)).toBe("6d 15h");
  });

  it("a chamber whose figures fail is named, and shows no figure rather than zero", async () => {
    stubIOsense({ fail: ["LGPLC_M1"] });
    const m = await iosenseLiveSource.getMachineTime!(october, { asOf: NOW });
    expect(m.byChamber.LGPLC_M1).toBeNull();
    expect(m.byChamber.LGPLC_K1).toEqual({ runHours: 0, downHours: 0 });
    expect(m.note).toBe("Runtime and downtime could not be loaded for Chamber 09: Internal server error.");
  });

  it("asks two at a time and reports each chamber as it arrives", async () => {
    vi.useFakeTimers();
    try {
      let inFlight = 0;
      let most = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          inFlight++;
          most = Math.max(most, inFlight);
          await new Promise((r) => setTimeout(r, 1000)); // IOsense computing
          inFlight--;
          return new Response(JSON.stringify({ success: true, data: runDownTime(JSON.parse(String(init.body))) }), { status: 200 });
        }),
      );
      const seen: number[] = [];
      const loading = iosenseLiveSource.getMachineTime!(october, { asOf: LATER, onProgress: (m) => seen.push(Object.keys(m.byChamber).length) });
      await vi.advanceTimersByTimeAsync(6000);
      const m = await loading;
      expect(most).toBe(2);
      expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(m.loading).toBe(false);
      expect(Object.keys(m.byChamber)).toHaveLength(12);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives each chamber the full time limit from when its own call starts, then names the slow ones and why", async () => {
    vi.useFakeTimers();
    try {
      stubIOsense({ hang: CHAMBERS.map((c) => c.devID) });
      const loading = iosenseLiveSource.getMachineTime!(october, { asOf: LATER });
      // Two at a time: 12 chambers take six rounds of the limit.
      await vi.advanceTimersByTimeAsync(6 * RUN_DOWN_TIMEOUT_MS);
      const m = await loading;
      expect(Object.values(m.byChamber).every((v) => v === null)).toBe(true);
      expect(m.note).toBe(`Runtime and downtime could not be loaded for ${CHAMBERS.map((c) => c.name).join(", ")}: IOsense did not answer within 3 min.`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks one calendar month at a time and adds the months up", async () => {
    const calls = stubIOsense();
    const julyToOctober = { from: Date.parse("2026-06-30T18:30:00.000Z"), to: Date.parse("2026-10-31T18:30:00.000Z") };
    const m = await iosenseLiveSource.getMachineTime!(julyToOctober, { asOf: LATER });
    const a1 = calls.filter((c) => c.body.devID === "LGPLC_A1").map((c) => [c.body.startTime, c.body.endTime]);
    expect(a1).toEqual([
      ["2026-06-30T18:30:00.000Z", "2026-07-31T18:29:59.999Z"],
      ["2026-07-31T18:30:00.000Z", "2026-08-31T18:29:59.999Z"],
      ["2026-08-31T18:30:00.000Z", "2026-09-30T18:29:59.999Z"],
      ["2026-09-30T18:30:00.000Z", "2026-10-31T18:29:59.999Z"],
    ]);
    // The stand-in runs Chamber 12 at its October rate, so 123 days add up to 123/31 of October.
    expect(m.byChamber.LGPLC_A1!.runHours).toBeCloseTo((572_895 * 123) / 31 / 3600, 6);
  });

  it("keeps finished pieces in this browser; only today's is asked every time", async () => {
    const calls = stubIOsense();
    const september = { from: Date.parse("2026-08-31T18:30:00.000Z"), to: Date.parse("2026-09-30T18:30:00.000Z") };
    await iosenseLiveSource.getMachineTime!(september, { asOf: NOW });
    const again = await iosenseLiveSource.getMachineTime!(september, { asOf: NOW });
    expect(calls).toHaveLength(12);
    expect(formatDaysHours(again.byChamber.LGPLC_A1!.runHours)).toBe(formatDaysHours((572_895 * 30) / 31 / 3600));
    // October: 1st – 30th is finished; 31 Oct (today) is asked again on every load.
    await iosenseLiveSource.getMachineTime!(october, { asOf: NOW });
    expect(calls).toHaveLength(12 + 24);
    const twice = await iosenseLiveSource.getMachineTime!(october, { asOf: NOW });
    expect(calls).toHaveLength(12 + 24 + 12);
    expect(calls.slice(-12).every((c) => c.body.startTime === "2026-10-30T18:30:00.000Z")).toBe(true);
    expect(formatDaysHours(twice.byChamber.LGPLC_A1!.downHours)).toBe("5 days 15 hrs");
  });
});

describe("IOsense latest readings (deviceData/lastDP)", () => {
  it("reads set and actual temperature and humidity (D0–D3) and when they were taken", () => {
    const r = toReadings({
      D0: { time: "2026-10-31T06:25:04.057Z", value: "85" },
      D1: { time: "2026-10-31T06:25:04.057Z", value: "84.6" },
      D2: { time: "2026-10-31T06:20:00.000Z", value: "85" },
      D3: [],
    });
    expect(r).toEqual({ setTemp: 85, actualTemp: 84.6, setHumidity: 85, actualHumidity: null, at: Date.parse("2026-10-31T06:25:04.057Z") });
    expect(toReadings({})).toEqual({ setTemp: null, actualTemp: null, setHumidity: null, actualHumidity: null, at: null });
  });

  it("asks each chamber for D0–D3 only; a chamber that fails is named", async () => {
    const calls = stubIOsense({ fail: ["LGPLC_M1"] });
    const r = await iosenseLiveSource.getReadings!();
    expect(calls).toHaveLength(12);
    for (const c of calls) {
      expect(c.url).toBe("http://10.102.120.46:3002/api/account/deviceData/lastDP");
      expect(c.body).toEqual({ devID: expect.any(String), sensors: ["D0", "D1", "D2", "D3"] });
    }
    expect(r.byChamber.LGPLC_J1).toEqual({ setTemp: 85, actualTemp: 85, setHumidity: 85, actualHumidity: 85, at: Date.parse(READINGS_AT) });
    expect(r.byChamber.LGPLC_L1).toMatchObject({ actualTemp: null, at: null });
    expect(r.byChamber.LGPLC_M1).toBeNull();
    expect(r.note).toBe("Temperature and humidity could not be loaded for Chamber 09.");
  });
});

describe("chamber page links", () => {
  it("fills the chamber and, when the address takes them, the range", () => {
    const window = { from: Date.parse("2026-09-30T18:30:00.000Z"), to: Date.parse("2026-10-31T18:30:00.000Z") };
    expect(fillChamberPageUrl("http://10.102.120.46/devices/lg_env_chmbr_tst?devID={devID}", "LGPLC_J1", window)).toBe(
      "http://10.102.120.46/devices/lg_env_chmbr_tst?devID=LGPLC_J1",
    );
    expect(fillChamberPageUrl("http://x/c?d={devID}&s={from}&e={toMs}", "LGPLC_A1", window)).toBe(
      "http://x/c?d=LGPLC_A1&s=2026-09-30T18%3A30%3A00.000Z&e=1793471400000",
    );
  });

  it("accepts only web addresses", () => {
    expect(fillChamberPageUrl("javascript:alert({devID})", "LGPLC_J1", { from: 0, to: 1 })).toBeNull();
  });
});
