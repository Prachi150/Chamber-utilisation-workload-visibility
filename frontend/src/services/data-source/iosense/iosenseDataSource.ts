import type { MachineTime, MachineTimeFigures, WorkloadDataset } from "@/types/domain";
import type { ChamberDataSource } from "../types";
import { AuthRequiredError } from "../errors";
import { CHAMBERS, IOSENSE } from "./config";
import { toChamber, toTestRuns, type RawTestLog } from "./adapter";
import { fetchRunDownTime, fetchTestLogs } from "./source";
import { clearToken, signIn, takeSsoFromUrl } from "./auth";

/** Runtime/downtime requests in flight at once. */
const RUN_DOWN_AT_ONCE = 4;
/** Runtime/downtime already read for past windows, by chamber and window. */
const runDownCache = new Map<string, MachineTimeFigures>();

/** "Runtime and downtime could not be loaded for Chamber 09, Chamber B: IOsense did not answer within 3 min." */
function failureNote(failed: { index: number; reason: string }[]): string | undefined {
  if (!failed.length) return undefined;
  const names = [...failed].sort((a, b) => a.index - b.index).map((f) => CHAMBERS[f.index].name).join(", ");
  const reasons = new Set(failed.map((f) => f.reason.trim().replace(/\.$/, "")));
  return reasons.size === 1 ? `Runtime and downtime could not be loaded for ${names}: ${[...reasons][0]}.` : `Runtime and downtime could not be loaded for ${names}.`;
}

/** Calls the IOsense API from the browser. Needs an SSO sign-in and the LG network. */
export const iosenseLiveSource: ChamberDataSource = {
  label: "IOsense live",
  auth: {
    signIn,
    signOut: clearToken,
    takeTokenFromUrl: takeSsoFromUrl,
    get portalUrl() {
      return IOSENSE.organisation;
    },
  },
  async getWorkload(query, options) {
    const now = options?.asOf ?? Date.now();
    // One chamber failing must not blank the page; a rejected session still signs the user out.
    const results = await Promise.allSettled(CHAMBERS.map((d) => fetchTestLogs(d.devID, query.from, query.to, options?.signal)));
    const rows: RawTestLog[] = [];
    const notices: string[] = [];
    // A chamber that failed to load shows "No data", never an idle 0%.
    const byChamber: Record<string, null> = {};
    results.forEach((r, i) => {
      if (r.status === "fulfilled") rows.push(...r.value);
      else {
        byChamber[CHAMBERS[i].devID] = null;
        notices.push(`${CHAMBERS[i].name} could not be loaded: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
      }
    });
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason);
    const auth = failures.find((e) => e instanceof AuthRequiredError);
    if (auth) throw auth;
    const aborted = failures.find((e) => e instanceof DOMException && e.name === "AbortError");
    if (aborted) throw aborted;
    if (failures.length === CHAMBERS.length) throw failures[0];

    const converted = toTestRuns(rows, now);
    return {
      asOf: now,
      chambers: CHAMBERS.map(toChamber),
      tests: converted.tests,
      downtime: [],
      coverage: { historyFrom: query.from, planningHorizon: query.to, byChamber },
      notices: [...notices, ...converted.notices],
    } satisfies WorkloadDataset;
  },
  async getMachineTime(window, options) {
    const byChamber: Record<string, MachineTimeFigures | null> = {};
    const failed: { index: number; reason: string }[] = [];
    // Figures for a window wholly in the past do not change; asked for again only after Refresh.
    const settled = window.to <= Date.now();
    const result = (loading: boolean): MachineTime => ({ window: { from: window.from, to: window.to }, byChamber: { ...byChamber }, loading, note: failureNote(failed) });
    let next = 0;
    let stop: unknown = null;
    // A few chambers at a time: each answer can take many seconds, and the browser has only six connections per server.
    const worker = async () => {
      while (next < CHAMBERS.length && !stop) {
        const index = next++;
        const device = CHAMBERS[index];
        const key = `${device.devID}|${window.from}|${window.to}`;
        try {
          let figures = runDownCache.get(key);
          if (!figures) {
            figures = await fetchRunDownTime(device.devID, window.from, window.to, options?.signal);
            if (settled) runDownCache.set(key, figures);
          }
          byChamber[device.devID] = figures;
        } catch (e) {
          if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) {
            stop ??= e;
            return;
          }
          byChamber[device.devID] = null;
          failed.push({ index, reason: e instanceof Error ? e.message : String(e) });
        }
        if (!stop) options?.onProgress?.(result(true));
      }
    };
    await Promise.all(Array.from({ length: RUN_DOWN_AT_ONCE }, worker));
    if (stop) throw stop;
    return result(false);
  },
  clearCache() {
    runDownCache.clear();
  },
};
