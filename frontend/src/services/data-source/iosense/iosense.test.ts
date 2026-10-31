import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEngine, chamberStats, type WorkloadFilters } from "@/lib/utilisation/aggregate";
import { toTestRun, type RawTestLog } from "./adapter";
import { formatDaysHours } from "@/lib/format";
import { iosenseLiveSource } from "./iosenseDataSource";
import { setToken } from "./auth";
import { CHAMBERS } from "./config";
import { AuthRequiredError } from "../errors";
import { CALL_TIMEOUT_MS, RUN_DOWN_TIMEOUT_MS } from "./source";
import { IDLE_CHAMBER, runDownTime, testLogsPage } from "@/tests/fixtures/testLogs";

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
      const logs = url.match(/\/LGEC\/testLogs\/(\d+)\/(\d+)$/);
      return reply({ success: true, data: logs ? testLogsPage(body, Number(logs[1]), Number(logs[2])) : runDownTime(body.devID) });
    }),
  );
  return calls;
}

beforeEach(() => {
  iosenseLiveSource.clearCache?.();
  const store = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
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
  it("asks for exactly the selected range, with LG's inclusive end", async () => {
    const calls = stubIOsense();
    await iosenseLiveSource.getMachineTime!(october);
    expect(calls).toHaveLength(12);
    for (const c of calls) {
      expect(c.url).toBe("http://10.102.120.46:3002/api/account/LGEC/runTimeDownTime");
      expect(c.body).toMatchObject({ startTime: "2026-09-30T18:30:00.000Z", endTime: "2026-10-31T18:29:59.999Z", search: {} });
    }
  });

  it("figures are seconds: Chamber 12 for October reads exactly as LG's page (6 days 15 hrs / 5 days 15 hrs)", async () => {
    stubIOsense();
    const a1 = (await iosenseLiveSource.getMachineTime!(october)).byChamber.LGPLC_A1!;
    expect(formatDaysHours(a1.runHours)).toBe("6 days 15 hrs");
    expect(formatDaysHours(a1.downHours)).toBe("5 days 15 hrs");
    expect(formatDaysHours(a1.runHours, true)).toBe("6d 15h");
  });

  it("a chamber whose figures fail is named, and shows no figure rather than zero", async () => {
    stubIOsense({ fail: ["LGPLC_M1"] });
    const m = await iosenseLiveSource.getMachineTime!(october);
    expect(m.byChamber.LGPLC_M1).toBeNull();
    expect(m.byChamber.LGPLC_K1).toEqual({ runHours: 0, downHours: 0 });
    expect(m.note).toBe("Runtime and downtime could not be loaded for Chamber 09: Internal server error.");
  });

  it("asks four chambers at a time and reports each as it arrives", async () => {
    vi.useFakeTimers();
    try {
      let inFlight = 0;
      let most = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          const { devID } = JSON.parse(String(init.body));
          inFlight++;
          most = Math.max(most, inFlight);
          await new Promise((r) => setTimeout(r, 1000)); // IOsense computing
          inFlight--;
          return new Response(JSON.stringify({ success: true, data: runDownTime(devID) }), { status: 200 });
        }),
      );
      const seen: number[] = [];
      const loading = iosenseLiveSource.getMachineTime!(october, { onProgress: (m) => seen.push(Object.keys(m.byChamber).length) });
      await vi.advanceTimersByTimeAsync(3000);
      const m = await loading;
      expect(most).toBe(4);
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
      const loading = iosenseLiveSource.getMachineTime!(october);
      // Four at a time: 12 chambers take three rounds of the limit.
      await vi.advanceTimersByTimeAsync(3 * RUN_DOWN_TIMEOUT_MS);
      const m = await loading;
      expect(Object.values(m.byChamber).every((v) => v === null)).toBe(true);
      expect(m.note).toBe(`Runtime and downtime could not be loaded for ${CHAMBERS.map((c) => c.name).join(", ")}: IOsense did not answer within 3 min.`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("remembers figures for past ranges until Refresh clears them; the current range is always asked again", async () => {
    const calls = stubIOsense();
    const september = { from: Date.parse("2026-08-31T18:30:00.000Z"), to: Date.parse("2026-09-30T18:30:00.000Z") };
    const future = { from: Date.now() - 86_400_000, to: Date.now() + 86_400_000 };
    await iosenseLiveSource.getMachineTime!(september);
    await iosenseLiveSource.getMachineTime!(september);
    expect(calls).toHaveLength(12);
    iosenseLiveSource.clearCache!();
    await iosenseLiveSource.getMachineTime!(september);
    expect(calls).toHaveLength(24);
    await iosenseLiveSource.getMachineTime!(future);
    await iosenseLiveSource.getMachineTime!(future);
    expect(calls).toHaveLength(48);
  });
});
