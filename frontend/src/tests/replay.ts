import { expect, type Page, type Route } from "@playwright/test";
import { latestReadings, runDownTime, testLogsPage } from "./fixtures/testLogs";
import { testPlansPage } from "./fixtures/testPlans";
import { resultPlanRows } from "./fixtures/resultPlans";

/**
 * Stand-in for LG's IOsense API, which cannot be reached from here. It follows the contract
 * recorded from the real one: SSO exchange, paged LGEC/testLogs, LGEC/runTimeDownTime, open
 * CORS, and the "Invalid Authorization Bearer" reply (HTTP 200) for an expired session.
 * It answers with the made-up rows in fixtures/testLogs.ts.
 */
export const API = "http://10.102.120.46:3002";
export const SESSION = "eyJ.fake.session";
/** The SSO token the stand-in accepts. */
export const GOOD_SSO = "good-sso";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE" };

export interface ReplayCall {
  path: string;
  body: unknown;
  auth: string | null;
}

export async function replayIOsense(page: Page, opts: { fail?: string[] } = {}) {
  const calls: ReplayCall[] = [];
  let expired = false;
  let delayMs = 0;
  let signInDelayMs = 0;
  let runDownDelayMs = 0;
  let runDownInFlight = 0;
  let mostRunDownAtOnce = 0;
  await page.route(`${API}/**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = new URL(req.url()).pathname;
    const reply = (json: unknown, status = 200) =>
      route.fulfill({ status, headers: { ...cors, "Content-Type": "application/json" }, body: JSON.stringify(json) });

    const sso = path.match(/^\/api\/retrieve-sso-token\/(.+)$/);
    if (sso) {
      calls.push({ path, body: null, auth: null });
      if (req.headers()["organisation"] !== "http://10.102.120.46") return reply({ success: false, errors: ["organisation header missing"] });
      if (signInDelayMs) await new Promise((resolve) => setTimeout(resolve, signInDelayMs));
      return sso[1] === GOOD_SSO ? reply({ success: true, token: `Bearer ${SESSION}`, organisation: "x", userId: "u" }) : reply({ success: false, errors: ["Invalid SSO token"] });
    }

    if (path === "/api/account/deviceData/lastDP" && req.method() === "PUT") {
      const body = req.postDataJSON() as { devID: string; sensors: string[] };
      const auth = req.headers()["authorization"] ?? null;
      calls.push({ path, body, auth });
      if (auth !== `Bearer ${SESSION}` || expired) return reply({ success: false, errors: ["Invalid Authorization Bearer! please login again"] });
      return reply({ success: true, data: latestReadings(body) });
    }

    if (path === "/api/account/table/getRows3" && req.method() === "PUT") {
      const body = req.postDataJSON() as Parameters<typeof resultPlanRows>[0];
      const auth = req.headers()["authorization"] ?? null;
      calls.push({ path, body, auth });
      if (auth !== `Bearer ${SESSION}` || expired) return reply({ success: false, errors: ["Invalid Authorization Bearer! please login again"] });
      return reply({ success: true, data: resultPlanRows(body) });
    }

    if (path === "/api/account/LGEC/testplans" && req.method() === "GET") {
      const q = new URL(req.url()).searchParams;
      const auth = req.headers()["authorization"] ?? null;
      calls.push({ path: `${path}?${q}`, body: null, auth });
      if (auth !== `Bearer ${SESSION}` || expired) return reply({ success: false, errors: ["Invalid Authorization Bearer! please login again"] });
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      return reply(testPlansPage(q.get("categoryId") ?? "", Number(q.get("skip")), Number(q.get("limit"))));
    }

    const logs = path.match(/^\/api\/account\/LGEC\/testLogs\/(\d+)\/(\d+)$/);
    const runDown = path === "/api/account/LGEC/runTimeDownTime";
    if ((logs || runDown) && req.method() === "PUT") {
      const body = req.postDataJSON() as { devID: string; startTime: string; endTime: string };
      const auth = req.headers()["authorization"] ?? null;
      calls.push({ path, body, auth });
      if (auth !== `Bearer ${SESSION}` || expired) return reply({ success: false, errors: ["Invalid Authorization Bearer! please login again"] });
      if (opts.fail?.includes(body.devID)) return reply({ success: false, errors: ["Internal server error"] }, 500);
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (runDown && runDownDelayMs) {
        mostRunDownAtOnce = Math.max(mostRunDownAtOnce, ++runDownInFlight);
        await new Promise((resolve) => setTimeout(resolve, runDownDelayMs));
        runDownInFlight--;
      }
      return reply({ success: true, data: logs ? testLogsPage(body, Number(logs[1]), Number(logs[2])) : runDownTime(body) });
    }
    return route.fulfill({ status: 404, headers: cors, body: "{}" });
  });
  return {
    calls,
    /** From now on every call is rejected as an expired session. */
    expire: () => {
      expired = true;
    },
    /** From now on IOsense takes this long to check an SSO token. */
    slowSignIn: (ms: number) => {
      signInDelayMs = ms;
    },
    /** From now on IOsense takes this long to answer each data call. */
    slowDown: (ms: number) => {
      delayMs = ms;
    },
    /** From now on IOsense takes this long for each runtime/downtime call, as it does on long ranges. */
    slowRunDown: (ms: number) => {
      runDownDelayMs = ms;
    },
    /** Most runtime/downtime calls in progress at once while slowed down. */
    mostRunDownAtOnce: () => mostRunDownAtOnce,
  };
}

/**
 * Opens the dashboard signed in through a `?token=` link (call replayIOsense first).
 * `query` is the URL query, e.g. "now=2026-10-01T10:00&range=today".
 */
export async function openSignedIn(page: Page, query: string) {
  await page.goto(`/?${query}&token=${GOOD_SSO}`);
  await expect(page.locator("#test-timeline")).toBeVisible();
}
