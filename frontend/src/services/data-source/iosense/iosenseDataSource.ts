import type { MachineTime, MachineTimeFigures, WorkloadDataset } from "@/types/domain";
import type { ChamberDataSource } from "../types";
import { AuthRequiredError } from "../errors";
import { CHAMBERS, IOSENSE } from "./config";
import { toChamber, toTestRuns, type RawTestLog } from "./adapter";
import { fetchRunDownTime, fetchTestLogs } from "./source";
import { clearToken, signIn, takeSsoFromUrl } from "./auth";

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
    const results = await Promise.allSettled(CHAMBERS.map((d) => fetchRunDownTime(d.devID, window.from, window.to, options?.signal)));
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason);
    const auth = failures.find((e) => e instanceof AuthRequiredError);
    if (auth) throw auth;
    const aborted = failures.find((e) => e instanceof DOMException && e.name === "AbortError");
    if (aborted) throw aborted;
    const byChamber: Record<string, MachineTimeFigures | null> = {};
    const failed: string[] = [];
    results.forEach((r, i) => {
      byChamber[CHAMBERS[i].devID] = r.status === "fulfilled" ? r.value : null;
      if (r.status === "rejected") failed.push(CHAMBERS[i].name);
    });
    return {
      window: { from: window.from, to: window.to },
      byChamber,
      note: failed.length ? `Runtime and downtime could not be loaded for ${failed.join(", ")}.` : undefined,
    } satisfies MachineTime;
  },
};
