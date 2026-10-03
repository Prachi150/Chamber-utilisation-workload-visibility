import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

/** Pin the reference clock so assertions are deterministic. */
const NOW = "now=2026-10-01T10:00";
const SHOTS = "test-results/screenshots";

async function open(page: Page, query = "") {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`/?${[NOW, query].filter(Boolean).join("&")}`);
  await expect(page.locator("#test-timeline")).toBeVisible();
  return errors;
}

const timeline = (page: Page) => page.locator("#test-timeline");
const bars = (page: Page) => page.locator('[data-testid^="gantt-bar-"]');

test("opens on the timeline: every chamber as a row, tests as bars, no console errors", async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByRole("heading", { level: 1, name: "Chamber Utilisation" })).toBeVisible();
  await expect(page.locator('[data-testid^="gantt-row-"]')).toHaveCount(20);
  expect(await bars(page).count()).toBeGreaterThan(10);
  // Chamber label shows utilisation and occupied / capacity hours.
  await expect(page.getByTestId("gantt-row-CH-01")).toContainText(/\d+% *\d+ \/ 168 h/);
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
  const bar = page.locator('[data-testid^="gantt-bar-RT-01-"]').first();
  const name = (await bar.getAttribute("aria-label"))!.split(",")[0];
  await bar.hover();
  await expect(page.getByRole("tooltip")).toContainText(name);
  await bar.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText(name);
  for (const field of ["Part name", "Part number", "Supplier", "Planned start", "Planned end"]) await expect(drawer).toContainText(field);
  await expect(drawer.getByRole("button", { name: /Open Test Detail/ })).toHaveCount(0);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${SHOTS}/03-test-details.png` });
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("clicking a chamber name opens its workload for the range", async ({ page }) => {
  await open(page);
  await page.getByTestId("gantt-row-CH-10").getByRole("button", { name: /^Chamber 10 / }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("Chamber 10");
  await expect(drawer).toContainText("Down"); // staged breakdown
  await expect(drawer.getByRole("button", { name: /Open Chamber Detail/ })).toHaveCount(0);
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
  // 92 days at ≥34 px per day no longer fits: the chart scrolls horizontally.
  const scroller = page.getByTestId("gantt-scroller");
  expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test("date range picker: presets apply in one click, custom range in two clicks + Apply", async ({ page }) => {
  await open(page);
  const trigger = page.getByTestId("period-label");
  const picker = page.getByRole("dialog", { name: "Select date range" });
  await expect(trigger).toHaveText("Current Week·28 Sep – 04 Oct 2026");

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
  await expect(trigger).toHaveText("14 Sep – 16 Sep 2026");
  await expect(timeline(page)).toContainText("Mon, 14 Sep 2026");
  await expect(timeline(page)).toContainText("Wed, 16 Sep 2026");

  // Custom with times typed into the fields.
  await trigger.click();
  await picker.getByLabel("Start date").fill("2026-10-01");
  await picker.getByLabel("Start time").fill("08:00");
  await picker.getByLabel("End date").fill("2026-10-01");
  await picker.getByLabel("End time").fill("14:00");
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(trigger).toHaveText("01 Oct 2026, 08:00 – 14:00");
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

test("chamber filter narrows the timeline and persists in the URL", async ({ page }) => {
  await open(page);
  await page.getByLabel("Chamber", { exact: true }).selectOption("CH-04");
  await expect(page.locator('[data-testid^="gantt-row-"]')).toHaveCount(1);
  await expect(page.getByTestId("gantt-row-CH-04")).toBeVisible();
  expect(page.url()).toContain("chamber=CH-04");

  await page.reload();
  await expect(page.getByLabel("Chamber", { exact: true })).toHaveValue("CH-04");
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByLabel("Chamber", { exact: true })).toHaveValue("all");
  await expect(page.locator('[data-testid^="gantt-row-"]')).toHaveCount(20);
});

test("test-type filter shows only matching test plans", async ({ page }) => {
  await open(page);
  await page.getByLabel("Test type").selectOption("Damp Heat");
  await expect(page.getByText("Showing only")).toBeVisible();
  const labels = await bars(page).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(labels.length).toBeGreaterThan(0);
  for (const l of labels) expect(l).toMatch(/^Damp Heat/);
});

test("ranges without bookings say so instead of showing an empty grid", async ({ page }) => {
  await open(page, "from=2027-06-01T00:00&to=2027-06-08T00:00");
  await expect(bars(page)).toHaveCount(0);
  await expect(timeline(page)).toContainText("No tests scheduled in this range");
  await expect(page.getByTestId("gantt-row-CH-01")).toContainText("Not in service");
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
  await open(page, "type=Damp+Heat");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export Excel" }).click()]);
  expect(download.suggestedFilename()).toBe("chamber-test-plans_20260928-20261004.xlsx");
  const xlsx = readFileSync((await download.path())!);
  expect(xlsx.subarray(0, 2).toString()).toBe("PK"); // xlsx is a zip container
  const workbook = readZipEntry(xlsx, "xl/workbook.xml") ?? "";
  expect(workbook).toContain('name="Test plans"');
  expect(workbook).toContain('name="Chamber summary"');
  const strings = readZipEntry(xlsx, "xl/sharedStrings.xml") ?? "";
  expect(strings).toContain("Damp Heat");
  // Filter respected: no other test types in the plan sheet (chamber model names may still mention them).
  for (const other of ["Thermal Cycling", "Thermal Shock −40", "High Temperature Storage", "Low Temperature Operation"]) expect(strings).not.toContain(other);
});
