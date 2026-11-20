import type { RawSuggestedChamber, RawTestItem, RawTestPlan } from "@/services/data-source/iosense/adapter";
import { CHAMBERS, planCategoryId } from "@/services/data-source/iosense/config";
import { MP_TESTS, RELIABILITY_TESTS, TEST_LOGS } from "./testLogs";

/**
 * Made-up test plans in the shape GET LGEC/testplans returns – for tests and preview only.
 * Each Not Started item carries the chambers LG would suggest at PLANS_NOW, worked out from the
 * made-up test logs the way LG's own suggestions read: an identical test running → "clubbing",
 * nothing running → "idle", else "busy" until the running test ends.
 */

/** "Now" for the suggestions: 31 Oct 2026, 06:45 IST, as in the rest of the made-up data. */
export const PLANS_NOW = Date.parse("2026-10-31T01:15:00.000Z");

const DAY = 86_400_000;
/** The categories with plans here, named as in the made-up test logs so the Product category filter lines up. The others have none. */
const CATEGORIES = [
  { id: planCategoryId("AC - Air Conditioner"), name: "AC - Air Conditioner" },
  { id: planCategoryId("MWO - Microwave"), name: "MWO - Microwave" },
  { id: planCategoryId("REF - Refrigerator"), name: "REF - Refrigerator" },
  { id: planCategoryId("WashingMachine"), name: "WM - Washing Machine" },
];
const OTHER_TESTS = ["Cold resistance test", "Elongation test", "Alcohol resistance test", "Moisture resistance test"];
const PARTS = [
  ["Drain hose", "5214EU3001", "Supplier A"],
  ["Door gasket", "MDS6215301", "Supplier B"],
  ["Control panel cover", "ACQ8790112", "INHOUSE"],
  ["Fan motor bracket", "MJH6302411", "Supplier C"],
] as const;

const iso = (t: number) => new Date(t).toISOString();
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What each chamber is running at `now`, from the made-up logs. */
function runningAt(now: number) {
  return new Map(
    CHAMBERS.map((c) => [
      c.devID,
      TEST_LOGS.filter((r) => {
        const s = Date.parse(r.startDateTime ?? "");
        const e = Date.parse(r.endDateTime ?? "");
        return r.devID === c.devID && s <= now && now < e && !/completed|cancel/i.test(r.status ?? "");
      }).map((r) => ({ name: r.testName ?? "", end: Date.parse(r.endDateTime ?? "") })),
    ]),
  );
}

/** LG's list for one item: clubbing (longest remaining first), idle, then busy (soonest free first). */
export function suggestFor(itemName: string, now = PLANS_NOW): RawSuggestedChamber[] {
  const running = runningAt(now);
  const clubbing: RawSuggestedChamber[] = [];
  const idle: RawSuggestedChamber[] = [];
  const busy: RawSuggestedChamber[] = [];
  for (const c of CHAMBERS) {
    const tests = running.get(c.devID) ?? [];
    const twin = tests.find((t) => same(t.name, itemName));
    if (twin) {
      const left = twin.end - now;
      clubbing.push({
        devID: c.devID,
        devName: c.name,
        category: "clubbing",
        reason: `Identical test running – ${Math.floor(left / 3_600_000)}h ${Math.floor((left % 3_600_000) / 60_000)}m remaining`,
        remainingTimeMs: left,
        startTime: iso(now),
        runningTest: { planId: null, itemId: null, testName: twin.name, endDateTime: iso(twin.end) },
      });
    } else if (!tests.length) idle.push({ devID: c.devID, devName: c.name, category: "idle", reason: "Chamber is idle", startTime: iso(now) });
    else {
      const free = Math.max(...tests.map((t) => t.end));
      busy.push({ devID: c.devID, devName: c.name, category: "busy", reason: "Running different test or clubbing time insufficient", availableAt: iso(free), startTime: iso(free) });
    }
  }
  // LG lists this pseudo-device too; the dashboard leaves it out.
  idle.push({ devID: "Non_Chamber_Tests", devName: "Non_Chamber_Tests", category: "idle", reason: "Chamber is idle", startTime: iso(now) });
  clubbing.sort((a, b) => (b.remainingTimeMs ?? 0) - (a.remainingTimeMs ?? 0));
  busy.sort((a, b) => Date.parse(a.availableAt!) - Date.parse(b.availableAt!));
  return [...clubbing, ...idle, ...busy];
}

/** 18 plans, one every 3½ days back from 30 Oct, cycling through the categories. */
function generate(): RawTestPlan[] {
  const names = [...MP_TESTS, ...RELIABILITY_TESTS, ...OTHER_TESTS];
  return Array.from({ length: 18 }, (_, k) => {
    const category = CATEGORIES[k % CATEGORIES.length];
    const n = 900 - k;
    const planId = `LG_REL_${category.name.replace(/[^A-Z]/gi, "").toUpperCase()}_${n}`;
    const [partName, partNumber, supplier] = PARTS[k % PARTS.length];
    const testItems: RawTestItem[] = Array.from({ length: 2 + (k % 4) }, (_, j) => {
      const itemName = names[(k * 3 + j) % names.length];
      // A few items of older plans are already under way or done.
      const status = k > 4 && j === 0 ? (k % 2 ? "In Progress" : "Completed") : "Not Started";
      return {
        itemId: `LG_${planId}_${j + 1}`,
        itemName,
        itemType: "Reliability",
        condition: j % 2 ? "LG(ILN)-G1-1001" : "[DRWG]",
        specification: `After leaving it at ${60 + j * 5}±2℃ for ${24 * (j + 1)} hours, there should be no anomaly in appearance.\r\nJudgement: no cracks, swelling or discoloration.`,
        sampleQuantity: 2 + (j % 3),
        status,
        suggestedChambers: status === "Not Started" ? suggestFor(itemName) : [],
      };
    });
    return {
      _id: `plan-${n}`,
      planId,
      category: category.name,
      categoryId: category.id,
      testPlanName: `FPA Test Plan- ${partName} (Product - ${category.name.split(" - ")[0]})`,
      partName,
      partNumber,
      supplierName: supplier,
      status: k % 3 === 1 ? "Test Plan Under Approval :  RAC PL" : "Test Plan Approved",
      createdAt: iso(Date.parse("2026-10-30T09:30:00.000Z") - k * 3.5 * DAY),
      testItems,
    };
  });
}

export const TEST_PLANS: readonly RawTestPlan[] = generate();

/** One page of GET LGEC/testplans: a category's plans, newest first. */
export function testPlansPage(categoryId: string, skip: number, limit: number) {
  const all = TEST_PLANS.filter((p) => p.categoryId === categoryId).sort((a, b) => Date.parse(b.createdAt!) - Date.parse(a.createdAt!));
  return { success: true, totalCount: all.length, data: all.slice(skip, skip + limit) };
}
