import { IOSENSE } from "./config";
import { setToken } from "./auth";
import { latestReadings, runDownTime, testLogsPage } from "@/tests/fixtures/testLogs";
import { testPlansPage } from "@/tests/fixtures/testPlans";
import { resultPlanRows } from "@/tests/fixtures/resultPlans";

/**
 * Preview mode: the dashboard with made-up data, for working on it outside LG's network,
 * where IOsense cannot be reached. Turned on by `"preview": true` in dashboard-config.json
 * (our server's web server adds it when started with PREVIEW=1) or by `next dev`. Never at LG.
 *
 * Everything runs through the live IOsense code; only the answers are stand-ins: the made-up
 * rows the tests use (tests/fixtures/testLogs.ts), moved forward in time so today always has data.
 */
const DAY = 86_400_000;
/** "Now" in the made-up data: 31 Oct 2026, 06:45 IST. */
const FIXTURE_NOW = Date.parse("2026-10-31T01:15:00.000Z");

export function startPreview() {
  const shift = Math.round((Date.now() - FIXTURE_NOW) / DAY) * DAY;
  const back = (iso: string) => new Date(Date.parse(iso) - shift).toISOString();
  const forward = (iso: unknown) => (typeof iso === "string" && iso ? new Date(Date.parse(iso) + shift).toISOString() : iso);
  const reply = (json: unknown) => new Promise<Response>((resolve) => setTimeout(() => resolve(Response.json(json)), 150));

  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(IOSENSE.apiUrl)) return realFetch(input, init);
    const path = url.slice(IOSENSE.apiUrl.length);
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (path.startsWith("/api/retrieve-sso-token/")) return reply({ success: true, token: "Bearer eyJ.preview" });
    const logs = path.match(/\/LGEC\/testLogs\/(\d+)\/(\d+)$/);
    if (logs) {
      const page = testLogsPage({ ...body, startTime: back(body.startTime), endTime: back(body.endTime) }, Number(logs[1]), Number(logs[2]));
      const data = page.data.map((r) => ({ ...r, startDateTime: forward(r.startDateTime), endDateTime: forward(r.endDateTime), createdAt: forward(r.createdAt) }));
      return reply({ success: true, data: { ...page, data } });
    }
    if (path.endsWith("/LGEC/runTimeDownTime")) return reply({ success: true, data: runDownTime(body) });
    if (path.endsWith("/table/getRows3")) return reply({ success: true, data: resultPlanRows(body) });
    if (path.startsWith("/api/account/LGEC/testplans?")) {
      const q = new URLSearchParams(path.split("?")[1]);
      const page = testPlansPage(q.get("categoryId") ?? "", Number(q.get("skip")), Number(q.get("limit")));
      const data = page.data.map((p) => ({
        ...p,
        createdAt: forward(p.createdAt),
        testItems: p.testItems?.map((i) => ({
          ...i,
          suggestedChambers: i.suggestedChambers?.map((c) => ({
            ...c,
            startTime: forward(c.startTime),
            availableAt: forward(c.availableAt),
            runningTest: c.runningTest && { ...c.runningTest, endDateTime: forward(c.runningTest.endDateTime) },
          })),
        })),
      }));
      return reply({ ...page, data });
    }
    if (path.endsWith("/deviceData/lastDP")) {
      const r = latestReadings(body);
      const data = Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, Array.isArray(v) ? v : { ...v, time: forward(v.time) }]));
      return reply({ success: true, data: { ...r, data } });
    }
    return reply({ success: false, errors: [`Not available in preview: ${path}`] });
  };
  // Signed in from the start: there is no IOsense to hand out a token.
  setToken("Bearer eyJ.preview");
}
