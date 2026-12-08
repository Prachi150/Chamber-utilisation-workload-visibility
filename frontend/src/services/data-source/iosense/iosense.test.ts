import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEngine, chamberNow, chamberStats, type WorkloadFilters } from "@/lib/utilisation/aggregate";
import { toPendingItems, toReadings, toResultReport, toTestRun, type RawTestLog, type RawTestPlan } from "./adapter";
import { formatDaysHours } from "@/lib/format";
import { iosenseLiveSource } from "./iosenseDataSource";
import { setToken } from "./auth";
import { CHAMBERS, fillChamberPageUrl, PLAN_CATEGORIES, planCategoryId } from "./config";
import { AuthRequiredError } from "../errors";
import { CALL_TIMEOUT_MS, fetchTestPlans, RUN_DOWN_TIMEOUT_MS } from "./source";
import { IDLE_CHAMBER, latestReadings, READINGS_AT, runDownTime, testLogsPage } from "@/tests/fixtures/testLogs";
import { PLANS_NOW, testPlansPage } from "@/tests/fixtures/testPlans";
import { resultPlanRows } from "@/tests/fixtures/resultPlans";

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
  it("takes any wording with 'cancel' as Cancelled, however LG spells it", () => {
    for (const s of ["Cancelled", "Canceled", "CANCELLED ", "Cancel", "Test Cancelled"]) expect(toTestRun(row({ status: s }), NOW)!.status).toBe("cancelled");
  });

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
const ALL: WorkloadFilters = { chamberIds: [], testTypes: [], productCategories: [], testStatuses: [] };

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

describe("IOsense test plans (LGEC/testplans) → suggestions", () => {
  /** Answers GET testplans from `plans` (a category's plans, newest first); records each call. */
  function stubPlans(plansOf: (categoryId: string) => RawTestPlan[], opts: { fail?: string; expired?: boolean } = {}) {
    const calls: { url: URL; method?: string; body: unknown; headers: Record<string, string> }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const u = new URL(url);
        calls.push({ url: u, method: init.method, body: init.body, headers: init.headers as Record<string, string> });
        const reply = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
        if (opts.expired) return reply({ success: false, errors: ["Invalid Authorization Bearer! please login again"] });
        const id = u.searchParams.get("categoryId")!;
        if (id === opts.fail) return reply({ success: false, errors: ["Internal server error"] }, 500);
        const all = plansOf(id);
        const skip = Number(u.searchParams.get("skip"));
        return reply({ success: true, totalCount: all.length, data: all.slice(skip, skip + Number(u.searchParams.get("limit"))) });
      }),
    );
    return calls;
  }
  const fixturePlans = (id: string) => testPlansPage(id, 0, 1000).data as RawTestPlan[];
  // Current Week in the made-up data: Mon 26 Oct – Sun 1 Nov 2026 IST.
  const week = { from: Date.parse("2026-10-25T18:30:00.000Z"), to: Date.parse("2026-11-01T18:30:00.000Z") };

  it("reads each category with a GET, newest first, only as far back as the window", async () => {
    const WM = planCategoryId("WashingMachine");
    // 60 plans, one a day back from 30 Oct; the window holds the newest 30.
    const daily = Array.from({ length: 60 }, (_, k) => ({ planId: `P${k}`, categoryId: WM, createdAt: new Date(Date.parse("2026-10-30T06:00:00Z") - k * 86_400_000).toISOString(), testItems: [] }));
    const calls = stubPlans((id) => (id === WM ? daily : []));
    const from = Date.parse("2026-10-01T00:00:00Z");
    const plans = await fetchTestPlans(WM, from, Date.parse("2026-11-01T00:00:00Z"));
    expect(plans.map((p) => p.planId)).toEqual(daily.slice(0, 30).map((p) => p.planId));
    // Pages at 0 and 25; the second reaches back before 1 Oct, so the third is never asked for.
    expect(calls.map((c) => c.url.searchParams.get("skip"))).toEqual(["0", "25"]);
    const first = calls[0];
    expect(first.method).toBe("GET");
    expect(first.body).toBeUndefined();
    expect(first.url.pathname).toBe("/api/account/LGEC/testplans");
    expect(first.url.searchParams.get("limit")).toBe("25");
    expect(first.url.searchParams.get("categoryId")).toBe(WM);
    expect(first.headers.Authorization).toBe("Bearer eyJ.fake.session");
    expect(first.headers.organisation).toBe("http://10.102.120.46");
  });

  it("keeps Not Started items of approved plans created in the window, with dashboard chambers in LG's order", async () => {
    stubPlans(fixturePlans);
    const s = await iosenseLiveSource.getSuggestions!(week, { asOf: PLANS_NOW });
    // Plans 900 (30 Oct, approved, 2 items) and 899 (26 Oct, under approval: no suggestions).
    expect(s.items.map((i) => i.id)).toEqual(["LG_LG_REL_ACAIRCONDITIONER_900_1", "LG_LG_REL_ACAIRCONDITIONER_900_2"]);
    expect(s.note).toBeUndefined();
    const hotCold = s.items.find((i) => i.name === "Hot & Cold cycle test")!;
    expect(hotCold.plan).toMatchObject({ id: "LG_REL_ACAIRCONDITIONER_900", partName: "Drain hose" });
    expect(hotCold.suggestions.map((c) => c.fit)).toEqual([...hotCold.suggestions.map((c) => c.fit)].sort((a, b) => ["clubbing", "idle", "busy"].indexOf(a) - ["clubbing", "idle", "busy"].indexOf(b)));
    expect(hotCold.suggestions.some((c) => c.chamberId === "Non_Chamber_Tests")).toBe(false);
    expect(hotCold.suggestions).toHaveLength(CHAMBERS.length);
    const club = hotCold.suggestions[0];
    expect(club.fit).toBe("clubbing");
    expect(club.runningTest?.name).toBe("Hot & Cold cycle test");
    expect(club.runningTest?.endsAt).toBeGreaterThan(PLANS_NOW);
    const busy = hotCold.suggestions.find((c) => c.fit === "busy")!;
    expect(busy.from).toBeGreaterThan(PLANS_NOW);
  });

  it("skips items already under way, and says which category could not be loaded", async () => {
    stubPlans(fixturePlans, { fail: planCategoryId("REF - Refrigerator") });
    const s = await iosenseLiveSource.getSuggestions!({ from: Date.parse("2026-09-01T00:00:00Z"), to: week.to }, { asOf: PLANS_NOW });
    expect(s.items.every((i) => i.productCategory !== "REF - Refrigerator")).toBe(true);
    expect(s.items.some((i) => i.id === "LG_LG_REL_MWOMICROWAVE_895_1")).toBe(false); // In Progress
    expect(s.items.some((i) => i.id === "LG_LG_REL_MWOMICROWAVE_895_2")).toBe(true);
    expect(s.note).toMatch(/^Test plans could not be loaded for REF - Refrigerator \(/);
  });

  it("asks each of LG's seven product categories, never its test categories", async () => {
    const calls = stubPlans(fixturePlans);
    await iosenseLiveSource.getSuggestions!(week, { asOf: PLANS_NOW });
    const asked = calls.map((c) => c.url.searchParams.get("categoryId")).sort();
    expect(asked).toEqual(PLAN_CATEGORIES.map((c) => c.id).sort());
    expect(asked).toHaveLength(7);
    expect(asked).not.toContain("91e1b9da-774d-4bfa-b30f-3eb228d4cb9e"); // "Testing Category"
  });

  it("asks for sign-in again when the session has expired", async () => {
    stubPlans(fixturePlans, { expired: true });
    await expect(iosenseLiveSource.getSuggestions!(week, { asOf: PLANS_NOW })).rejects.toBeInstanceOf(AuthRequiredError);
  });

  it("reads LG's suggestion fields: clubbing's running test, busy's availableAt; plans awaiting approval get none", () => {
    const plan: RawTestPlan = {
      planId: "LG_REL_X_1",
      category: "WashingMachine",
      testPlanName: "FPA Test Plan- Hose",
      status: "Test Plan Approved",
      createdAt: "2026-11-19T09:31:36.514Z",
      testItems: [
        {
          itemId: "LG_LG_REL_X_1_1",
          itemName: "Salt spray test",
          itemType: "Reliability",
          sampleQuantity: 3,
          status: "Not Started",
          suggestedChambers: [
            { devID: "LGPLC_G1", category: "clubbing", reason: "Identical test running – 77h 27m remaining", startTime: "2026-11-20T08:09:35.708Z", runningTest: { testName: "Salt Spray Test ", endDateTime: "2026-11-23T13:37:00.000Z" } },
            { devID: "LGPLC_A1", category: "idle", reason: "Chamber is idle", startTime: "2026-11-20T08:09:35.708Z" },
            { devID: "Non_Chamber_Tests", category: "idle", reason: "Chamber is idle" },
            { devID: "LGPLC_K1", category: "busy", reason: "Running different test or clubbing time insufficient", availableAt: "2026-12-03T05:31:00.000Z", startTime: "2026-12-03T05:31:00.000Z" },
            { devID: "LGPLC_J1", category: "maybe", reason: "?" },
          ],
        },
        { itemId: "LG_LG_REL_X_1_2", itemName: "Aging Test", status: "In Progress" },
      ],
    };
    const [item, ...rest] = toPendingItems([plan], new Set(CHAMBERS.map((c) => c.devID)), Date.parse("2026-11-20T08:09:00Z"));
    expect(rest).toEqual([]);
    expect(item.suggestions).toEqual([
      { chamberId: "LGPLC_G1", fit: "clubbing", reason: "Identical test running – 77h 27m remaining", from: Date.parse("2026-11-20T08:09:35.708Z"), runningTest: { name: "Salt Spray Test", endsAt: Date.parse("2026-11-23T13:37:00.000Z") } },
      { chamberId: "LGPLC_A1", fit: "idle", reason: "Chamber is idle", from: Date.parse("2026-11-20T08:09:35.708Z") },
      { chamberId: "LGPLC_K1", fit: "busy", reason: "Running different test or clubbing time insufficient", from: Date.parse("2026-12-03T05:31:00.000Z") },
    ]);
    // LG lists suggestions for a plan still under approval, but it cannot be tested yet.
    expect(toPendingItems([{ ...plan, status: "Test Plan Under Approval :  RAC PL" }], new Set(CHAMBERS.map((c) => c.devID)), 0)).toEqual([]);
  });
});

describe("IOsense result reports (Result_Plan via table/getRows3)", () => {
  it("searches Result_Plan for the plan ID and takes the newest row whose plan ID is exactly it", async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        calls.push({ url, body });
        return new Response(JSON.stringify({ success: true, data: resultPlanRows(body) }), { headers: { "Content-Type": "application/json" } });
      }),
    );
    const r = await iosenseLiveSource.getResultReport!("LG_REL_REFREFRIGERATOR_976");
    expect(calls).toEqual([
      {
        url: "http://10.102.120.46:3002/api/account/table/getRows3",
        body: { devID: "Result_Plan", limit: 100, page: 1, rawData: true, search: { data: { D1: ["LG_REL_REFREFRIGERATOR_976"] } }, exactMatch: false },
      },
    ]);
    // v2 is newer than v1; the even newer row belongs to ..._9760, which only contains the ID.
    expect(r).toEqual({ url: "http://10.102.120.46:9000/faclonreports/LG_REL_REFREFRIGERATOR_976%20Result%20Report%20v2.xlsx", at: Date.parse("2026-10-20T10:00:00.000Z") });
    // A plan with only a near match has no report.
    expect(await iosenseLiveSource.getResultReport!("LG_REL_REFREFRIGERATOR_975")).toBeNull();
  });

  it("takes D2 only when it is a web address", () => {
    expect(toResultReport([{ data: { D1: "P1", D2: "  " } }], "P1")).toBeNull();
    expect(toResultReport([{ data: { D1: "P1", D2: "report.xlsx" } }], "P1")).toBeNull();
    expect(toResultReport([{ data: { D1: " P1 ", D2: " https://example.com/r.pdf " } }], "P1")).toEqual({ url: "https://example.com/r.pdf", at: null });
    expect(toResultReport([], "P1")).toBeNull();
  });
});
