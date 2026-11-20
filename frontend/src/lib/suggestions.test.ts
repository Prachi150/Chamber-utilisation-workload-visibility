import { describe, expect, it } from "vitest";
import type { ChamberSuggestion, PendingTestItem } from "@/types/domain";
import { filterItems, suggestionCount, suggestionsByChamber } from "./suggestions";

const NOW = Date.parse("2026-11-20T08:00:00Z");
const DAY = 86_400_000;

let n = 0;
function item(suggestions: ChamberSuggestion[], plan: Partial<PendingTestItem["plan"]> = {}, extra: Partial<PendingTestItem> = {}): PendingTestItem {
  n++;
  return {
    id: `item-${n}`,
    name: `Item ${n}`,
    type: "Reliability",
    productCategory: "WashingMachine",
    sampleQuantity: 3,
    plan: { id: `plan-${n}`, name: "Plan", partName: "", partNumber: "", supplier: "", createdAt: NOW - DAY, ...plan },
    suggestions,
    ...extra,
  };
}
const club = (chamberId: string, name: string, endsAt: number): ChamberSuggestion => ({ chamberId, fit: "clubbing", reason: "", from: NOW, runningTest: { name, endsAt } });
const idle = (chamberId: string): ChamberSuggestion => ({ chamberId, fit: "idle", reason: "", from: NOW });
const busy = (chamberId: string, from: number): ChamberSuggestion => ({ chamberId, fit: "busy", reason: "", from });

describe("suggestions by chamber", () => {
  it("puts each item under every chamber that can take it now: join a running twin, or start in a free chamber", () => {
    const salt = item([club("D", "Salt Spray Test", NOW + 5 * DAY), idle("A"), busy("K", NOW + 3 * DAY)]);
    const aging = item([idle("A"), busy("D", NOW + 9 * DAY), busy("K", NOW + 2 * DAY)]);
    const by = suggestionsByChamber([salt, aging], ["A", "D", "K", "N"]);

    expect(by.D.join.map((e) => e.item.id)).toEqual([salt.id]);
    expect(by.D.running).toEqual([{ name: "Salt Spray Test", endsAt: NOW + 5 * DAY }]);
    expect(by.D.busyUntil).toBe(NOW + 9 * DAY); // free for other tests then
    expect(by.A.start.map((e) => e.item.id)).toEqual([salt.id, aging.id]);
    expect(by.K.busyUntil).toBe(NOW + 2 * DAY); // the earliest it frees up
    expect(suggestionCount(by.K)).toBe(0);
    expect(suggestionCount(by.N)).toBe(0);
    // The other chambers where it could go in now; busy ones are not offered.
    expect(by.D.join[0]).toMatchObject({ joinElsewhere: [], freeElsewhere: ["A"] });
    expect(by.A.start[0]).toMatchObject({ joinElsewhere: ["D"], freeElsewhere: [] });
  });

  it("lists the plans waiting longest first", () => {
    const newer = item([idle("A")], { createdAt: NOW - DAY });
    const oldest = item([idle("A")], { createdAt: NOW - 9 * DAY });
    const older = item([idle("A")], { createdAt: NOW - 5 * DAY });
    const by = suggestionsByChamber([newer, oldest, older], ["A"]);
    expect(by.A.start.map((e) => e.item.id)).toEqual([oldest.id, older.id, newer.id]);
  });

  it("follows the dashboard's Product category and Test type filters", () => {
    const wm = item([idle("A")]);
    const ac = item([idle("A")], {}, { productCategory: "AC - Air Conditioner" });
    const mp = item([idle("A")], {}, { type: "MP" });
    expect(filterItems([wm, ac, mp], { productCategories: [], testTypes: [] })).toHaveLength(3);
    expect(filterItems([wm, ac, mp], { productCategories: ["WashingMachine"], testTypes: ["Reliability"] })).toEqual([wm]);
  });
});
