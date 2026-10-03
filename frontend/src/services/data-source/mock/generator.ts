import type {
  Chamber,
  DowntimeEvent,
  DowntimeReason,
  ProductCategory,
  TestRun,
  TestType,
  WorkloadDataset,
} from "@/types/domain";
import { CHAMBER_SPECS, PARTS_BY_CATEGORY, SUPPLIERS, TEST_TEMPLATES } from "./catalog";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Days of history and planning the synthetic plant carries. */
const HISTORY_DAYS = 800; // covers "Previous Year" plus its comparison year
const PLANNING_DAYS = 42;

/** Deterministic PRNG so a given day always produces the same plant. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const pick = <T,>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)];
const between = (rng: Rng, min: number, max: number) => min + rng() * (max - min);
const intBetween = (rng: Rng, min: number, max: number) => Math.floor(between(rng, min, max + 1));
const roundToHour = (ms: number) => Math.round(ms / HOUR) * HOUR;

/** Exponential sample – realistic for "time until the next booking". */
const expSample = (rng: Rng, mean: number) => -Math.log(1 - rng() * 0.999) * mean;

interface RawTest {
  template: (typeof TEST_TEMPLATES)[number];
  plannedHours: number;
  plannedStart: number;
  actualStart: number;
  actualEnd: number;
}

interface RawDowntime {
  reason: DowntimeReason;
  start: number;
  end: number;
}

const CATEGORIES = Object.keys(PARTS_BY_CATEGORY) as ProductCategory[];

function startOfLocalDay(ms: number) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Builds one chamber's timeline as a single non-overlapping chain of
 * downtime → test → changeover/idle → … so that, for any window,
 * occupied + downtime + idle == in-service hours.
 */
function buildChain(rng: Rng, supported: TestType[], targetLoad: number, from: number, to: number, now: number) {
  const templates = TEST_TEMPLATES.filter((t) => supported.includes(t.type));
  const meanDuration = templates.reduce((s, t) => s + t.durations.reduce((a, b) => a + b, 0) / t.durations.length, 0) / templates.length;
  const tests: RawTest[] = [];
  const downtime: RawDowntime[] = [];

  let t = roundToHour(from + between(rng, 0, 72) * HOUR);
  while (t < to) {
    // Downtime between tests: preventive maintenance, calibration, or a breakdown.
    if (rng() < 0.08) {
      const roll = rng();
      const reason: DowntimeReason = roll < 0.55 ? "maintenance" : roll < 0.75 ? "calibration" : "breakdown";
      const hours = reason === "maintenance" ? intBetween(rng, 6, 16) : reason === "calibration" ? intBetween(rng, 4, 8) : intBetween(rng, 10, 90);
      downtime.push({ reason, start: t, end: t + hours * HOUR });
      t += (hours + intBetween(rng, 1, 3)) * HOUR;
    }

    const template = pick(rng, templates);
    const plannedHours = pick(rng, template.durations);
    const plannedStart = t;
    // Loading / sample-availability slippage: usually small, sometimes most of a shift.
    const delayHours = rng() < 0.3 ? intBetween(rng, 5, 16) : intBetween(rng, 0, 3);
    const actualStart = plannedStart + delayHours * HOUR;
    // Most tests run close to plan; some are extended (re-test) or stopped early.
    const roll = rng();
    const factor = roll < 0.1 ? between(rng, 1.1, 1.25) : roll < 0.16 ? between(rng, 0.55, 0.85) : between(rng, 0.96, 1.04);
    const actualEnd = actualStart + roundToHour(plannedHours * factor * HOUR);
    tests.push({ template, plannedHours, plannedStart, actualStart, actualEnd });

    // Bookings thin out further into the future – the plan is less complete there.
    const outlook = t > now + 14 * DAY ? between(rng, 1.6, 3.2) : 1;
    const idleMean = (meanDuration * (1 - targetLoad)) / targetLoad;
    const gapHours = intBetween(rng, 2, 6) + expSample(rng, idleMean) * outlook;
    t = roundToHour(Math.max(actualEnd, actualStart + plannedHours * HOUR) + gapHours * HOUR);
  }
  return { tests, downtime };
}

/** Removes anything overlapping [start, end) – used to stage specific scenarios. */
function clearWindow(chain: { tests: RawTest[]; downtime: RawDowntime[] }, start: number, end: number) {
  chain.tests = chain.tests.filter((x) => x.actualEnd <= start || x.plannedStart >= end);
  chain.downtime = chain.downtime.filter((x) => x.end <= start || x.start >= end);
}

export function generateMockWorkload(now: number): WorkloadDataset {
  const today = startOfLocalDay(now);
  const historyFrom = today - HISTORY_DAYS * DAY;
  const planningHorizon = today + PLANNING_DAYS * DAY;

  const chambers: Chamber[] = [];
  const tests: TestRun[] = [];
  const downtime: DowntimeEvent[] = [];

  CHAMBER_SPECS.forEach((spec, index) => {
    const id = `CH-${String(index + 1).padStart(2, "0")}`;
    const rng = mulberry32(0x5eed + index * 7919);

    // Chamber 13 was commissioned recently – no history before that point.
    const inServiceFrom = index === 12 ? today - 9 * DAY : historyFrom;
    chambers.push({
      id,
      name: `Chamber ${String(index + 1).padStart(2, "0")}`,
      model: spec.model,
      volumeM3: spec.volumeM3,
      bay: spec.bay,
      supportedTestTypes: spec.supported,
      inServiceFrom,
    });

    const chain = buildChain(rng, spec.supported, spec.targetLoad, inServiceFrom, planningHorizon, now);

    // Staged scenarios so every UI state is demonstrable.
    if (index === 9) {
      // Chamber 10: breakdown in progress.
      const start = roundToHour(now - 30 * HOUR);
      const end = roundToHour(now + 18 * HOUR);
      clearWindow(chain, start - 4 * HOUR, end + 6 * HOUR);
      chain.downtime.push({ reason: "breakdown", start, end });
    }
    if (index === 4) {
      // Chamber 05: idle now.
      clearWindow(chain, roundToHour(now - 20 * HOUR), roundToHour(now + 46 * HOUR));
    }
    if (index === 18) {
      // Chamber 19: idle with nothing booked.
      clearWindow(chain, roundToHour(now - 36 * HOUR), planningHorizon + DAY);
    }
    if (index === 14) {
      // Chamber 15: scheduled preventive maintenance in three days.
      const start = today + 3 * DAY + 8 * HOUR;
      clearWindow(chain, start - 2 * HOUR, start + 14 * HOUR);
      chain.downtime.push({ reason: "maintenance", start, end: start + 10 * HOUR });
    }

    chain.tests.sort((a, b) => a.plannedStart - b.plannedStart);
    chain.tests.forEach((raw, n) => {
      const category = pick(rng, CATEGORIES);
      const { code, parts } = PARTS_BY_CATEGORY[category];
      const plannedEnd = raw.plannedStart + raw.plannedHours * HOUR;
      const base: TestRun = {
        id: `RT-${id.slice(3)}-${String(n + 1).padStart(4, "0")}`,
        chamberId: id,
        testName: raw.template.name(raw.plannedHours),
        testType: raw.template.type,
        productCategory: category,
        partName: pick(rng, parts),
        partNumber: `PN-${code}-${intBetween(rng, 10000, 99999)}`,
        supplier: pick(rng, SUPPLIERS),
        quantity: intBetween(rng, 3, 30),
        plannedStart: raw.plannedStart,
        plannedEnd,
        status: "planned",
      };
      if (raw.actualEnd <= now) {
        tests.push({ ...base, status: "completed", actualStart: raw.actualStart, actualEnd: raw.actualEnd });
      } else if (raw.actualStart <= now) {
        const expectedEnd = Math.max(raw.actualStart + raw.plannedHours * HOUR, roundToHour(now) + HOUR);
        tests.push({ ...base, status: "running", actualStart: raw.actualStart, expectedEnd });
      } else if (raw.plannedStart < planningHorizon) {
        tests.push(base);
      }
    });

    chain.downtime.forEach((raw, n) => {
      // Breakdowns cannot be scheduled – drop any that fall in the future.
      if (raw.start > now && raw.reason === "breakdown") return;
      if (raw.start >= planningHorizon) return;
      downtime.push({
        id: `DT-${id.slice(3)}-${String(n + 1).padStart(3, "0")}`,
        chamberId: id,
        reason: raw.reason,
        start: raw.start,
        end: raw.end,
        scheduled: raw.start > now,
        note:
          raw.reason === "breakdown"
            ? pick(rng, ["Compressor trip", "Humidifier fault", "Controller fault", "Door seal leak"])
            : raw.reason === "calibration"
              ? "Sensor calibration"
              : "Preventive maintenance",
      });
    });
  });

  return { asOf: now, chambers, tests, downtime, coverage: { historyFrom, planningHorizon } };
}
