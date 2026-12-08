import type { ChamberReadings, LiveReadings, MachineTime, MachineTimeFigures, TestSuggestions, WorkloadDataset } from "@/types/domain";
import type { ChamberDataSource } from "../types";
import { AuthRequiredError } from "../errors";
import { CHAMBER_SENSORS, CHAMBERS, chamberPageUrl, IOSENSE, PLAN_CATEGORIES } from "./config";
import { toChamber, toPendingItems, toReadings, toResultReport, toTestRuns, type RawTestLog, type RawTestPlan } from "./adapter";
import { fetchLatestReadings, fetchResultPlanRows, fetchRunDownTime, fetchTestLogs, fetchTestPlans } from "./source";
import { signIn, takeSsoFromUrl } from "./auth";
import { keepRunDown, keptRunDown, runDownPieces } from "./runDownStore";

/** Set and actual temperature and humidity, as on LG's Overview cards. */
const READING_SENSORS = [CHAMBER_SENSORS.setTemperature, CHAMBER_SENSORS.actualTemperature, CHAMBER_SENSORS.setHumidity, CHAMBER_SENSORS.actualHumidity];

/** Runtime/downtime requests in flight at once. IOsense computes each on request and is LG's production server. */
const RUN_DOWN_AT_ONCE = 2;

/** Categories whose test plans are read at once: each page carries suggestions IOsense works out on request. */
const PLAN_CATEGORIES_AT_ONCE = 2;

/** "Runtime and downtime could not be loaded for Chamber 09, Chamber B: IOsense did not answer within 3 min." */
function failureNote(failed: { index: number; reason: string }[]): string | undefined {
  if (!failed.length) return undefined;
  const names = [...failed].sort((a, b) => a.index - b.index).map((f) => CHAMBERS[f.index].name).join(", ");
  const reasons = new Set(failed.map((f) => f.reason.trim().replace(/\.$/, "")));
  return reasons.size === 1 ? `Runtime and downtime could not be loaded for ${names}: ${[...reasons][0]}.` : `Runtime and downtime could not be loaded for ${names}.`;
}

/** Calls the IOsense API from the browser. Needs an SSO sign-in and the LG network. */
export const iosenseLiveSource: ChamberDataSource = {
  auth: {
    signIn,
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
  chamberPageUrl,
  async getReadings(options) {
    const results = await Promise.allSettled(CHAMBERS.map((d) => fetchLatestReadings(d.devID, READING_SENSORS, options?.signal)));
    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => r.reason);
    const stop = failures.find((e) => e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError"));
    if (stop) throw stop;
    const byChamber: Record<string, ChamberReadings | null> = {};
    const failed: string[] = [];
    results.forEach((r, i) => {
      byChamber[CHAMBERS[i].devID] = r.status === "fulfilled" ? toReadings(r.value) : null;
      if (r.status === "rejected") failed.push(CHAMBERS[i].name);
    });
    return { byChamber, note: failed.length ? `Temperature and humidity could not be loaded for ${failed.join(", ")}.` : undefined } satisfies LiveReadings;
  },
  async getResultReport(planId, options) {
    return toResultReport(await fetchResultPlanRows(planId, options?.signal), planId);
  },
  async getSuggestions(window, options) {
    const now = options?.asOf ?? Date.now();
    const plans: RawTestPlan[] = [];
    const failed: string[] = [];
    let next = 0;
    let stop: unknown = null;
    const worker = async () => {
      while (next < PLAN_CATEGORIES.length && !stop) {
        const category = PLAN_CATEGORIES[next++];
        try {
          plans.push(...(await fetchTestPlans(category.id, window.from, window.to, options?.signal)));
        } catch (e) {
          if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) stop ??= e;
          else failed.push(`${category.name} (${e instanceof Error ? e.message.replace(/\.$/, "") : String(e)})`);
        }
      }
    };
    await Promise.all(Array.from({ length: PLAN_CATEGORIES_AT_ONCE }, worker));
    if (stop) throw stop;
    if (failed.length === PLAN_CATEGORIES.length) throw new Error(`Test plans could not be loaded: ${failed.join("; ")}.`);
    return {
      window,
      items: toPendingItems(plans, new Set(CHAMBERS.map((c) => c.devID)), now),
      asOf: now,
      note: failed.length ? `Test plans could not be loaded for ${failed.join("; ")}.` : undefined,
    } satisfies TestSuggestions;
  },
  async getMachineTime(window, options) {
    const byChamber: Record<string, MachineTimeFigures | null> = {};
    const failed: { index: number; reason: string }[] = [];
    const result = (loading: boolean): MachineTime => ({ window: { from: window.from, to: window.to }, byChamber: { ...byChamber }, loading, note: failureNote(failed) });
    // One task per chamber and piece (calendar months, today on its own), chamber by chamber, so chambers complete in order.
    const now = options?.asOf ?? Date.now();
    const pieces = runDownPieces(window.from, window.to, now);
    const sums = CHAMBERS.map(() => ({ runHours: 0, downHours: 0, left: pieces.length, failed: false }));
    const tasks = CHAMBERS.flatMap((device, index) => pieces.map((piece) => ({ device, index, piece })));
    let next = 0;
    let stop: unknown = null;
    const worker = async () => {
      while (next < tasks.length && !stop) {
        const { device, index, piece } = tasks[next++];
        const sum = sums[index];
        if (sum.failed) continue;
        try {
          let figures = keptRunDown(device.devID, piece, now);
          if (!figures) {
            figures = await fetchRunDownTime(device.devID, piece.from, piece.to, options?.signal);
            keepRunDown(device.devID, piece, figures, now);
          }
          sum.runHours += figures.runHours;
          sum.downHours += figures.downHours;
          if (--sum.left > 0) continue;
          byChamber[device.devID] = { runHours: sum.runHours, downHours: sum.downHours };
        } catch (e) {
          if (e instanceof AuthRequiredError || (e instanceof DOMException && e.name === "AbortError")) {
            stop ??= e;
            return;
          }
          // Its other pieces may be in flight too: the chamber is named once.
          if (sum.failed) continue;
          sum.failed = true;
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
};
