import { AuthRequiredError } from "../errors";
import { getToken, iosenseError } from "./auth";
import { ENDPOINTS, IOSENSE, PLANS_PAGE_SIZE, RESULT_PLAN } from "./config";
import type { RawReading, RawTableRow, RawTestLog, RawTestPlan } from "./adapter";
import type { MachineTimeFigures } from "@/types/domain";

/**
 * A call IOsense has not answered by then fails, so one stuck chamber cannot hold up the page.
 * Runtime/downtime is computed on the spot and is slow on long ranges (about 20 s for four months).
 */
export const CALL_TIMEOUT_MS = 60_000;
export const RUN_DOWN_TIMEOUT_MS = 180_000;

const duration = (ms: number) => (ms >= 60_000 ? `${ms / 60_000} min` : `${ms / 1000} s`);

/** One authenticated PUT. Every failure becomes an Error; a rejected session becomes AuthRequiredError. */
const put = <T,>(path: string, body: unknown, signal?: AbortSignal, timeoutMs = CALL_TIMEOUT_MS) => request<T>("PUT", path, body, signal, timeoutMs);

/** One authenticated GET, handled as PUT is. */
const get = <T,>(path: string, signal?: AbortSignal, timeoutMs = CALL_TIMEOUT_MS) => request<T>("GET", path, undefined, signal, timeoutMs);

async function request<T>(method: "GET" | "PUT", path: string, body: unknown, signal: AbortSignal | undefined, timeoutMs: number): Promise<T> {
  const token = getToken();
  if (!token) throw new AuthRequiredError("This page was opened without an IOsense sign-in token.");
  // Aborts on the caller's signal or after timeoutMs, whichever comes first.
  const call = new AbortController();
  const timer = setTimeout(() => call.abort(), timeoutMs);
  const cancel = () => call.abort();
  if (signal?.aborted) call.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const failed = (e: unknown) => {
    if (signal?.aborted) return e instanceof DOMException && e.name === "AbortError" ? e : new DOMException("Aborted", "AbortError");
    if (call.signal.aborted) return new Error(`IOsense did not answer within ${duration(timeoutMs)}.`);
    return new Error(`Could not reach IOsense at ${IOSENSE.apiUrl}. It is only reachable inside the LG network.`);
  };
  let res: Response;
  let json: { success?: boolean; data?: T } | null;
  try {
    res = await fetch(`${IOSENSE.apiUrl}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(method === "PUT" ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        organisation: IOSENSE.organisation,
        "ngsw-bypass": "true",
      },
      body: method === "PUT" ? JSON.stringify(body) : undefined,
      signal: call.signal,
    });
    json = await res.json().catch((e: unknown) => {
      if (call.signal.aborted) throw e;
      return null;
    });
  } catch (e) {
    throw failed(e);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
  const error = iosenseError(json, `IOsense ${path} returned HTTP ${res.status}`);
  // An expired session can come back as HTTP 200 with {"success":false,"errors":["Invalid Authorization Bearer! …"]}.
  if (res.status === 401 || res.status === 403 || /authori[sz]ation|authentication|log+ing-?in/i.test(error)) {
    throw new AuthRequiredError(`Your IOsense session has expired or was rejected (${error}). Open the dashboard from IOsense again.`);
  }
  if (!res.ok || !json || json.success === false || json.data === undefined) throw new Error(error);
  return json.data;
}

/** Every test log of one chamber overlapping [from, to). Page 1 gives the total; the rest follow 4 at a time. */
export async function fetchTestLogs(devID: string, from: number, to: number, signal?: AbortSignal): Promise<RawTestLog[]> {
  const limit = IOSENSE.pageSize;
  const body = { startTime: new Date(from).toISOString(), endTime: new Date(to).toISOString(), devID, search: {} };
  const page = (n: number) => put<{ totalCount: number; data: RawTestLog[] }>(ENDPOINTS.testLogs(n, limit), body, signal);
  const first = await page(1);
  const pages = Math.ceil((first.totalCount ?? 0) / limit);
  const rows = [...(first.data ?? [])];
  for (let p = 2; p <= pages; p += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => page(p + i)));
    for (const b of batch) rows.push(...(b.data ?? []));
  }
  return rows;
}

/**
 * One category's test plans created in [from, to). Plans come newest first, so pages are read
 * until one reaches back before `from` (or runs out).
 */
export async function fetchTestPlans(categoryId: string, from: number, to: number, signal?: AbortSignal): Promise<RawTestPlan[]> {
  const limit = PLANS_PAGE_SIZE;
  const plans: RawTestPlan[] = [];
  // At most 2,000 plans: a guard against a server that ignores `skip`, not a real limit.
  for (let skip = 0; skip < 2000; skip += limit) {
    const page = (await get<RawTestPlan[]>(ENDPOINTS.testPlans(categoryId, skip, limit), signal)) ?? [];
    const created = page.map((p) => Date.parse(p.createdAt ?? ""));
    plans.push(...page.filter((_, i) => created[i] >= from && created[i] < to));
    if (page.length < limit || Math.min(...created.filter(Number.isFinite)) < from) break;
  }
  return plans;
}

/** Result_Plan rows found for a plan ID, as LG's search box finds them (near matches included). */
export async function fetchResultPlanRows(planId: string, signal?: AbortSignal): Promise<RawTableRow[]> {
  const body = { devID: RESULT_PLAN.devID, limit: 100, page: 1, rawData: true, search: { data: { [RESULT_PLAN.planId]: [planId] } }, exactMatch: false };
  const d = await put<{ totalCount?: number; rows?: RawTableRow[] }>(ENDPOINTS.tableRows, body, signal);
  return d.rows ?? [];
}

/** The latest reading of each of these sensors on one chamber. */
export async function fetchLatestReadings(devID: string, sensors: readonly string[], signal?: AbortSignal): Promise<Record<string, RawReading>> {
  const d = await put<{ devID?: string; data?: Record<string, RawReading> }>(ENDPOINTS.lastDP, { devID, sensors }, signal);
  return d.data ?? {};
}

/** Runtime and downtime one chamber reported for exactly [from, to) – the figures on its IOsense page. */
export async function fetchRunDownTime(devID: string, from: number, to: number, signal?: AbortSignal): Promise<MachineTimeFigures> {
  const body = { startTime: new Date(from).toISOString(), endTime: new Date(to - 1).toISOString(), devID, search: {} };
  const d = await put<{ runTime?: unknown; downTime?: unknown }>(ENDPOINTS.runTimeDownTime, body, signal, RUN_DOWN_TIMEOUT_MS);
  const run = Number(d.runTime);
  const down = Number(d.downTime);
  if (!Number.isFinite(run) || !Number.isFinite(down)) throw new Error("IOsense returned no runtime/downtime figures.");
  return { runHours: run / 3600, downHours: down / 3600 };
}
