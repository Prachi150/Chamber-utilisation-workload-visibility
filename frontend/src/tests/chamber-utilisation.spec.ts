import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { openSignedIn, replayIOsense } from "./replay";
import { MP_TESTS, RUN_DOWN_OCTOBER } from "./fixtures/testLogs";
import { formatDaysHours } from "@/lib/format";

/**
 * These specs exercise the UI with a pinned clock, signed in to a stand-in for LG's IOsense that
 * serves made-up test logs (fixtures/testLogs.ts). Sign-in and the API contract have their own spec.
 */
const NOW = "now=2026-10-01T10:00";
const SHOTS = "test-results/screenshots";
/** Test names that belong to type "MP" in the fixture. */
const MP_NAMES = [...MP_TESTS, "Adhesion test"];

// This server may run in preview mode (made-up data); tests bring their own stand-in IOsense.
test.beforeEach(async ({ page }) => {
  await page.route("**/dashboard-config.json", (route) => route.fulfill({ path: "public/dashboard-config.json" }));
});

const replayed = new WeakSet<Page>();
async function open(page: Page, query = "") {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  if (!replayed.has(page)) {
    await replayIOsense(page);
    replayed.add(page);
  }
  await openSignedIn(page, [NOW, query].filter(Boolean).join("&"));
  return errors;
}

const timeline = (page: Page) => page.locator("#test-timeline");
const t = timeline;
const bars = (page: Page) => page.locator('[data-testid^="gantt-bar-"]');

test("opens on the timeline: every chamber as a row, tests as bars, no console errors", async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByRole("heading", { level: 1, name: "Chamber Utilisation" })).toBeVisible();
  // The dashboard sits inside IOsense: no source badge or timestamp in the header.
  await expect(page.getByRole("banner")).not.toContainText(/IOsense live|Data as of/);
  await expect(page.locator('[data-testid^="gantt-row-"]')).toHaveCount(12);
  expect(await bars(page).count()).toBeGreaterThan(10);
  // Chamber label shows utilisation and occupied / capacity hours.
  await expect(page.getByTestId("gantt-row-LGPLC_J1")).toContainText(/\d+% *\d+ \/ 168 h/);
  // The overall dashboard is gone: no tabs, no granularity control, no overview sections.
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Granularity" })).toHaveCount(0);
  await expect(page.locator("#workload-heatmap, #chamber-utilisation, #workload-table")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/01-timeline.png` });
  await page.screenshot({ path: `${SHOTS}/02-timeline-full.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test("old links to the overall view land on the timeline", async ({ page }) => {
  await open(page, "view=overall&g=month");
  await expect(timeline(page)).toBeVisible();
  expect(page.url()).not.toContain("view=");
  expect(page.url()).not.toContain("g=");
});

test("clicking a bar shows which test the plan is for", async ({ page }) => {
  await open(page);
  const bar = bars(page).first();
  const name = (await bar.getAttribute("aria-label"))!.split(",")[0];
  await bar.hover();
  await expect(page.getByRole("tooltip")).toContainText(name);
  await bar.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText(name);
  for (const field of ["Part name", "Part number", "Supplier", "Planned start", "Planned end"]) await expect(drawer).toContainText(field);
  // Its chamber's IOsense page is one click away, in a new tab.
  const toChamber = drawer.getByRole("link", { name: /^Open Chamber \w+$/ });
  await expect(toChamber).toHaveAttribute("href", /^http:\/\/10\.102\.120\.46\/devices\/lg_env_chmbr_tst\?devID=LGPLC_\w+$/);
  await expect(toChamber).toHaveAttribute("target", "_blank");
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/03-test-details.png` });
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("clicking a chamber name opens its workload for the range", async ({ page }) => {
  await open(page);
  await page.getByTestId("gantt-row-LGPLC_A1").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("Chamber 12");
  // Downtime as IOsense reports it for this week (the stand-in runs at Chamber 12's October rate).
  await expect(drawer).toContainText(formatDaysHours((RUN_DOWN_OCTOBER.LGPLC_A1.downTime * 7) / 31 / 3600));
  await expect(drawer.getByRole("link", { name: "Open Chamber 12", exact: true })).toHaveAttribute("href", "http://10.102.120.46/devices/lg_env_chmbr_tst?devID=LGPLC_A1");
});

test("time scale switches between daily, weekly and monthly", async ({ page }) => {
  await open(page, "range=previous3Months");
  const t = timeline(page);
  // A 3-month range opens weekly, as in the mock-up.
  await expect(t.getByRole("radio", { name: "Weekly" })).toHaveAttribute("aria-checked", "true");
  await expect(t).toContainText("Week 27");
  await expect(t).toContainText("August 2026");
  await page.screenshot({ path: `${SHOTS}/04-3-months-weekly.png` });

  await t.getByRole("radio", { name: "Monthly" }).click();
  await expect(t).not.toContainText("Week 27");
  await expect(t).toContainText("Aug");

  await t.getByRole("radio", { name: "Daily" }).click();
  await expect(t.getByRole("radio", { name: "Daily" })).toHaveAttribute("aria-checked", "true");
  // Every one of the 92 days is labelled; the wider chart scrolls sideways.
  await expect(page.getByTestId("gantt-header").locator("span.whitespace-nowrap")).toHaveCount(92);
  const scroller = page.getByTestId("gantt-scroller");
  expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 500)).toBe(true);
});

test("sideways scrollbar is pinned to the bottom of the window and moves header and chart together", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 760 });
  await open(page, "range=previous3Months");
  // Weekly fits the width: no sideways bar at all.
  await expect(page.getByTestId("gantt-hscroll")).toHaveCount(0);

  await timeline(page).getByRole("radio", { name: "Daily" }).click();
  const hbar = page.getByTestId("gantt-hscroll");
  await expect(hbar).toBeVisible();
  // Reachable without scrolling to the last chamber: it sits inside the window.
  const box = (await hbar.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(760);

  // Dragging the bar scrolls the chart and the date header in step.
  await hbar.evaluate((el) => (el.scrollLeft = 640));
  const track = page.getByTestId("gantt-scroller");
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBe(640);
  const header = timeline(page).getByText("1", { exact: true }).first();
  expect((await header.boundingBox())!.x).toBeLessThan(0 + 1920);
  // …and scrolling the chart (trackpad / shift+wheel) moves the bar.
  await track.evaluate((el) => (el.scrollLeft = 1000));
  await expect.poll(() => hbar.evaluate((el) => el.scrollLeft)).toBe(1000);
  await page.screenshot({ path: `${SHOTS}/10-daily-scroll.png` });
  // Swiping sideways past an edge never turns into the browser's Back gesture.
  const overscroll = (el: Element) => getComputedStyle(el).overscrollBehaviorX;
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorX)).toBe("none");
  expect(await track.evaluate(overscroll)).toBe("none");
  expect(await hbar.evaluate(overscroll)).toBe("none");
});

test("date range picker: presets apply in one click, custom range in two clicks + Apply", async ({ page }) => {
  await open(page);
  const trigger = page.getByTestId("period-label");
  const picker = page.getByRole("dialog", { name: "Select date range" });
  await expect(trigger).toHaveText("Duration:Current Week28 Sep – 04 Oct 2026");

  // Preset: one click applies and closes.
  await trigger.click();
  await page.screenshot({ path: `${SHOTS}/05-date-picker.png` });
  await picker.getByRole("option", { name: "Previous Month" }).click();
  await expect(picker).toBeHidden();
  await expect(trigger).toContainText("Previous Month");
  await expect(trigger).toContainText("01 Sep – 30 Sep 2026");
  expect(page.url()).toContain("range=previousMonth");

  // Custom: pick start and end on the calendar, then Apply.
  await trigger.click();
  await picker.getByRole("gridcell", { name: "Monday, 14 September 2026" }).click();
  await picker.getByRole("gridcell", { name: "Wednesday, 16 September 2026" }).click();
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(trigger).toHaveText("Duration:Custom14 Sep – 16 Sep 2026");
  await expect(timeline(page)).toContainText("Mon, 14 Sep 2026");
  await expect(timeline(page)).toContainText("Wed, 16 Sep 2026");

  // Custom with times typed into the fields.
  await trigger.click();
  await picker.getByLabel("Start date").fill("2026-10-01");
  await picker.getByLabel("Start time").fill("08:00");
  await picker.getByLabel("End date").fill("2026-10-01");
  await picker.getByLabel("End time").fill("14:00");
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(trigger).toHaveText("Duration:Custom01 Oct 2026, 08:00 – 14:00");
  expect(page.url()).toContain("from=2026-10-01T08%3A00");

  // Invalid input blocks Apply.
  await trigger.click();
  await picker.getByLabel("End date").fill("2026-09-01");
  await expect(picker.getByRole("alert")).toContainText("End must be after start");
  await expect(picker.getByRole("button", { name: "Apply" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
});

test("date picker stays above the timeline's sticky header", async ({ page }) => {
  await open(page, "range=today");
  await page.getByTestId("period-label").click();
  const picker = page.getByRole("dialog", { name: "Select date range" });
  await expect(picker).toBeVisible();
  // Sample a grid of points across the picker: each must hit the picker itself, not the Gantt.
  const misses = await picker.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const out: string[] = [];
    for (let fx = 0.05; fx < 1; fx += 0.15)
      for (let fy = 0.05; fy < 1; fy += 0.1) {
        const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        if (!hit || !el.contains(hit)) out.push(`${fx.toFixed(2)},${fy.toFixed(2)}`);
      }
    return out;
  });
  expect(misses).toEqual([]);
});

test("chamber filter picks any combination of chambers and persists in the URL", async ({ page }) => {
  await open(page);
  const rows = page.locator('[data-testid^="gantt-row-"]');
  const trigger = page.getByRole("button", { name: /^Chamber All$/ });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Select chambers" });

  // Clear, then tick exactly two chambers. With nothing ticked the list stays empty (not "all").
  await panel.getByRole("button", { name: "Clear" }).click();
  await expect(panel).toContainText("None ticked · showing all");
  await expect(panel.getByRole("checkbox", { name: /Chamber \d+/ }).first()).not.toBeChecked();
  await panel.getByRole("checkbox", { name: /Chamber 04/ }).check();
  await panel.getByRole("checkbox", { name: /Chamber 07/ }).check();
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Chamber 2 chambers/ })).toBeVisible();
  expect(page.url()).toContain("chamber=LGPLC_K1%2CLGPLC_E1");

  // A plain list of chambers – no grouping headings.
  await panel.getByRole("checkbox", { name: /Chamber 12/ }).check();
  await expect(rows).toHaveCount(3);
  await expect(panel.getByRole("checkbox")).toHaveCount(12);
  await expect(panel).not.toContainText("Bay");
  await expect(panel).not.toContainText("LGPLC_");

  // Search narrows the list.
  await panel.getByLabel("Search chambers").fill("Chamber 1");
  await expect(panel.getByRole("checkbox", { name: /Chamber \d+/ })).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/06-chamber-multiselect.png` });
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(rows).toHaveCount(12);
  await expect(page.getByRole("button", { name: /^Chamber All$/ })).toBeVisible();

  // Links from before multi-select (a single id) still work.
  await open(page, "chamber=LGPLC_K1");
  await expect(rows).toHaveCount(1);
});

test("the page scrolls with the browser scrollbar; the date header sticks to the top", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 760 });
  await open(page, "range=previous3Months");
  const scroller = page.getByTestId("gantt-scroller");
  // No vertical scrolling inside the timeline: it grows to show every chamber. Weekly also fits the width.
  const inner = await scroller.evaluate((el) => ({ x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight }));
  expect(inner).toEqual({ x: 0, y: 0 });
  await expect(page.getByTestId("gantt-row-LGPLC_C1")).toBeAttached();
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight > window.innerHeight)).toBe(true);

  // Scroll the page: the week header stays pinned to the top of the window.
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 700);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const header = t(page).getByText("Week 30", { exact: true });
  await expect.poll(async () => (await header.boundingBox())!.y).toBeLessThan(80);
  await page.screenshot({ path: `${SHOTS}/07-page-scroll.png` });

  // One chamber: the card is just as tall as its single row.
  await open(page, "range=previousMonth&chamber=LGPLC_H1");
  const card = await page.locator("#test-timeline").boundingBox();
  const row = await page.getByTestId("gantt-row-LGPLC_H1").boundingBox();
  expect(card!.y + card!.height - (row!.y + row!.height)).toBeLessThan(40);
  await page.screenshot({ path: `${SHOTS}/08-single-chamber.png` });
});

test("test-type filter shows only matching test plans", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^Test type/ }).click();
  const panel = page.getByRole("dialog", { name: "Select test types" });
  await panel.getByRole("button", { name: "Clear" }).click();
  await panel.getByRole("checkbox", { name: "Reliability" }).check();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Test type Reliability$/ })).toBeVisible();
  await expect(page.getByText("Showing only")).toContainText("Showing only Reliability tests.");
  expect(page.url()).toContain("type=Reliability");
  const names = await bars(page).evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") ?? "").split(", ")[0]));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(MP_NAMES).not.toContain(name);
});

test("ranges without bookings say so instead of showing an empty grid", async ({ page }) => {
  await open(page, "from=2027-06-01T00:00&to=2027-06-08T00:00");
  await expect(bars(page)).toHaveCount(0);
  await expect(timeline(page)).toContainText("No tests scheduled in this range");
  // IOsense answered with no tests, so the chamber was idle: 0 occupied hours, not "No data".
  await expect(page.getByTestId("gantt-row-LGPLC_J1")).toContainText(/% *0 \/ 168 h/);
});

/** Reads one entry from a zip (xlsx) via its central directory – enough to verify the export. */
function readZipEntry(buf: Buffer, name: string): string | null {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + nameLen) === name) {
      const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(dataStart, dataStart + size);
      return (method === 8 ? inflateRawSync(data) : data).toString("utf8");
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

test("exports the filtered test plans to Excel", async ({ page }) => {
  await open(page, "type=Reliability");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export Excel" }).click()]);
  expect(download.suggestedFilename()).toBe("chamber-test-plans_20260928-20261004.xlsx");
  const xlsx = readFileSync((await download.path())!);
  expect(xlsx.subarray(0, 2).toString()).toBe("PK"); // xlsx is a zip container
  const workbook = readZipEntry(xlsx, "xl/workbook.xml") ?? "";
  expect(workbook).toContain('name="Test plans"');
  expect(workbook).toContain('name="Chamber summary"');
  const strings = readZipEntry(xlsx, "xl/sharedStrings.xml") ?? "";
  expect(strings).toContain("Reliability");
  // Filter respected: no MP tests in the plan sheet (names are XML-escaped there).
  for (const other of MP_NAMES) expect(strings).not.toContain(other.replace(/&/g, "&amp;"));
});

test("edge weeks are drawn whole: no cut-off columns or labels", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 760 });
  await open(page, "range=previous3Months");
  const t = timeline(page);
  // 1 Jul – 30 Sep spans ISO weeks 27–40; both edge weeks are drawn full width.
  const weeks = t.getByText(/^Week \d+$/);
  await expect(weeks).toHaveCount(14);
  const widths = await weeks.evaluateAll((els) => els.map((e) => Math.round(e.parentElement!.getBoundingClientRect().width)));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  // No header label is truncated.
  const truncated = await weeks.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  expect(truncated).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/09-edge-weeks.png` });
});
