import { describe, expect, it } from "vitest";
import type { Chamber, ChamberReadings, TestRun, TestStatus } from "@/types/domain";
import { chamberStates } from "./chamberState";

const chamber = (id: string) => ({ id, name: id, inServiceFrom: 0 }) as Chamber;
const test = (chamberId: string, status: TestStatus) => ({ id: `${chamberId}-${status}`, chamberId, status }) as TestRun;
const signal = (running: boolean | null): ChamberReadings => ({ setTemp: null, actualTemp: null, setHumidity: null, actualHumidity: null, at: null, running, runningAt: running == null ? null : 1 });

describe("chamber status from the Runtime signal (D20) and the test logs", () => {
  const chambers = ["A", "B", "C", "D", "E", "F"].map(chamber);
  const tests = [test("A", "running"), test("B", "planned"), test("B", "completed"), test("C", "running"), test("D", "downtime"), test("F", "running")];
  const states = chamberStates(chambers, tests, {
    byChamber: { A: signal(true), B: signal(true), C: signal(false), D: signal(true), E: signal(null), F: null },
  })!;

  it("running = switched on with a test In Progress or in Downtime", () => {
    expect(states.A.state).toBe("running");
    expect(states.D.state).toBe("running");
  });

  it("idle = switched on with nothing running, however much is booked", () => {
    expect(states.B).toMatchObject({ state: "idle", tests: [] });
  });

  it("inactive = switched off, even when a test is logged In Progress", () => {
    expect(states.C.state).toBe("inactive");
    expect(states.C.tests.map((t) => t.id)).toEqual(["C-running"]);
  });

  it("leaves out chambers without a Runtime signal, and waits for the readings", () => {
    expect(Object.keys(states).sort()).toEqual(["A", "B", "C", "D"]);
    expect(chamberStates(chambers, tests, undefined)).toBeUndefined();
  });
});
