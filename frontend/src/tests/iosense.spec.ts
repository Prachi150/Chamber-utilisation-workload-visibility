import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { API, GOOD_SSO, SESSION, openSignedIn, replayIOsense } from "./replay";
import { RUN_DOWN_OCTOBER, TEST_LOGS } from "./fixtures/testLogs";
import { TEST_PLANS } from "./fixtures/testPlans";
import { PLAN_CATEGORIES } from "@/services/data-source/iosense/config";
import { formatDaysHours } from "@/lib/format";

/**
 * IOsense integration, end to end. LG's on-prem server cannot be reached from here, so a stand-in
 * (replay.ts) answers through the same contract with made-up rows: SSO exchange, paged
 * LGEC/testLogs, LGEC/runTimeDownTime, CORS, and the "Invalid Authorization Bearer" reply for an
 * expired session.
 */
const SHOTS = "test-results/screenshots";
const NOW = "now=2026-10-31T06:45";

// LG's users are in India; "Current Month" here must equal "This Month" on LG's pages.
test.use({ timezoneId: "Asia/Kolkata" });

// This server may run in preview mode (made-up data); tests bring their own stand-in IOsense.
test.beforeEach(async ({ page }) => {
  await page.route("**/dashboard-config.json", (route) => route.fulfill({ path: "public/dashboard-config.json" }));
});

const rows = (page: Page) => page.locator('[data-testid^="gantt-row-"]');

test("signs in only from the link's ?token=, then loads every chamber with paging", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const { calls } = await replayIOsense(page);
  // Opened without a token: a message, and nothing to type a token into.
  await page.goto(`/?${NOW}&range=currentMonth`);
  await expect(page.getByRole("heading", { name: "Open this dashboard from IOsense" })).toBeVisible();
  await expect(page.getByText("This page was opened without an IOsense sign-in token.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open IOsense" })).toHaveAttribute("href", "http://10.102.120.46");
  await page.screenshot({ path: `${SHOTS}/21-iosense-sign-in.png` });

  // A rejected token says why.
  await page.goto(`/?${NOW}&range=currentMonth&token=wrong`);
  await expect(page.getByText("The link's sign-in token was not accepted: Invalid SSO token")).toBeVisible();

  await page.goto(`/?${NOW}&range=currentMonth&token=${GOOD_SSO}`);
  await expect(rows(page)).toHaveCount(12);
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(page.getByTestId("gantt-row-LGPLC_J1")).toContainText("Chamber 01");

  // All 12 chambers, in the Overview's order and names.
  const names = await rows(page).evaluateAll((els) => els.map((e) => e.querySelector("span span")?.textContent));
  expect(names).toEqual(["Chamber 01", "Chamber 04", "Chamber 05", "Chamber 07", "Chamber 08", "Chamber 09", "Chamber 11", "Chamber 12", "Chamber B", "Chamber C", "Chamber D", "Chamber F"]);
  // Session token kept for this tab only, without the "Bearer " prefix.
  expect(await page.evaluate(() => sessionStorage.getItem("chamberUtil.iosense.accessToken"))).toBe(SESSION);
  // Read-only calls only, every one authorised, every chamber asked for, Chamber 12 paged.
  const logCalls = calls.filter((c) => c.path.includes("/LGEC/testLogs/"));
  expect(logCalls.every((c) => c.auth === `Bearer ${SESSION}`)).toBe(true);
  expect(new Set(logCalls.map((c) => (c.body as { devID: string }).devID)).size).toBe(12);
  expect(logCalls.some((c) => c.path.endsWith("/testLogs/2/100"))).toBe(true);
  // Runtime/downtime asked for exactly LG's "This Month" window, per chamber.
  await expect(page.getByTestId("gantt-row-LGPLC_J1")).toContainText("Runtime 4d 4h");
  await expect(page.getByTestId("gantt-row-LGPLC_A1")).toContainText("Downtime 5d 15h");
  // Runtime/downtime for exactly LG's "This Month", per chamber: 1–30 Oct (kept once read) and today.
  const runCalls = () => calls.filter((c) => c.path.endsWith("/LGEC/runTimeDownTime"));
  await expect.poll(() => runCalls().length).toBe(24);
  const windows = new Set(runCalls().map((c) => JSON.stringify(c.body).replace(/"devID":"\w+",/, "")));
  expect([...windows].map((w) => JSON.parse(w))).toEqual([
    { startTime: "2026-09-30T18:30:00.000Z", endTime: "2026-10-30T18:29:59.999Z", search: {} },
    { startTime: "2026-10-30T18:30:00.000Z", endTime: "2026-10-31T18:29:59.999Z", search: {} },
  ]);
  expect(calls.some((c) => /update/i.test(c.path))).toBe(false);
  // Filters use LG's own wording.
  await page.getByRole("button", { name: /^Test type/ }).click();
  await expect(page.getByRole("dialog", { name: "Select test types" }).getByRole("checkbox")).toHaveCount(2);
  for (const type of ["MP", "Reliability"]) await expect(page.getByRole("checkbox", { name: type })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Product category/ }).click();
  for (const category of ["AC - Air Conditioner", "REF - Refrigerator"]) await expect(page.getByRole("dialog", { name: "Select categories" }).getByRole("checkbox", { name: category })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/31-filter-dropdown.png` });
  await page.keyboard.press("Escape");
  await page.screenshot({ path: `${SHOTS}/22-iosense-live.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test("a running THB test on Chamber 01 opens with its LG fields", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await page.getByRole("button", { name: /^THB, Chamber 01, In Progress/ }).click();
  const drawer = page.getByRole("dialog");
  for (const field of ["EBR00000001", "INHOUSE", "inspector.one@example.com", "REF - Refrigerator", "Inspector"]) await expect(drawer).toContainText(field);
  // No device or test IDs on screen.
  await expect(drawer).not.toContainText("LGPLC_");
});

test("tests past their end date show as Completed, as on LG's chamber page", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth&chamber=LGPLC_L1`);
  await page.getByRole("button", { name: /^Adhesion test, Chamber 11, Completed/ }).click(); // stored "In Progress", ended 10 Oct
  await expect(page.getByRole("dialog")).toContainText("Completed");
});

test("Chamber 12's panel shows its runtime and downtime in LG's words", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await page.getByTestId("gantt-row-LGPLC_A1").click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("6 days 15 hrs");
  await expect(drawer).toContainText("5 days 15 hrs");
  await expect(drawer).not.toContainText("LGPLC_");
  await page.screenshot({ path: `${SHOTS}/23-chamber12-runtime.png` });
});

test("a chamber's tests are listed newest first, a page at a time", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await page.getByTestId("gantt-row-LGPLC_A1").click();
  const drawer = page.getByRole("dialog");
  const total = Number((await drawer.getByRole("heading", { name: /^Tests \(\d+\)$/ }).textContent())!.match(/\d+/)![0]);
  expect(total).toBeGreaterThan(50);
  const pages = drawer.getByRole("navigation", { name: "Pages" });
  const items = drawer.locator("li");
  await expect(pages).toContainText(`1 – 10 of ${total}`);
  await expect(items).toHaveCount(10);
  await expect(pages.getByRole("button", { name: "Previous page" })).toBeDisabled();

  await pages.getByRole("button", { name: "Next page" }).click();
  await expect(pages).toContainText(`11 – 20 of ${total}`);
  await pages.getByLabel("Items per page").selectOption("25");
  await expect(pages).toContainText(`1 – 25 of ${total}`);
  await expect(items).toHaveCount(25);
  await page.screenshot({ path: `${SHOTS}/25-chamber-tests-paged.png` });
});

test("a chamber running many tests at once shows four rows of them until expanded", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth&chamber=LGPLC_L1`);
  const track = page.getByTestId("gantt-track-LGPLC_L1");
  const more = page.getByRole("button", { name: /^\+\d+ more tests$/ });
  const hidden = Number((await more.textContent())!.match(/\d+/)![0]);
  const collapsed = await track.locator('[data-testid^="gantt-bar-"]').count();
  expect((await track.boundingBox())!.height).toBeLessThanOrEqual(4 * 38 + 16 + 1);

  await more.click();
  await expect(page.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  await expect(track.locator('[data-testid^="gantt-bar-"]')).toHaveCount(collapsed + hidden);
  await page.getByRole("button", { name: "Show less" }).click();
  await expect(track.locator('[data-testid^="gantt-bar-"]')).toHaveCount(collapsed);
});

test("the timeline shows as soon as the tests are in; runtime and downtime follow, two calls at a time", async ({ page }) => {
  const replay = await replayIOsense(page);
  replay.slowRunDown(400);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  // Tests are on screen while runtime/downtime is still on its way.
  await expect(page.locator('[data-testid^="gantt-bar-"]').first()).toBeVisible();
  await expect(page.getByTestId("gantt-row-LGPLC_C1")).toContainText("Runtime …");
  await expect(page.getByRole("status").filter({ hasText: "Runtime & downtime" })).toContainText(/Runtime & downtime · \d+ of 12/);
  await page.screenshot({ path: `${SHOTS}/27-runtime-on-its-way.png` });
  await expect(page.getByTestId("gantt-row-LGPLC_A1")).toContainText("Downtime 5d 15h", { timeout: 15_000 });
  await expect(page.getByTestId("gantt-row-LGPLC_C1")).toContainText("Runtime 0h", { timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "Runtime & downtime" })).toBeHidden();
  expect(replay.mostRunDownAtOnce()).toBe(2);
});

test("extending a range to a later end date updates runtime and downtime, asking only for the new months", async ({ page }) => {
  const { calls } = await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=previous3Months`);
  const a1 = page.getByTestId("gantt-row-LGPLC_A1");
  const c1 = page.getByTestId("gantt-row-LGPLC_C1");
  const hours = (seconds: number, days: number) => formatDaysHours((seconds * days) / 31 / 3600, true);
  // 1 Jul – 30 Sep: 92 days at Chamber 12's October rate.
  await expect(a1).toContainText(`Downtime ${hours(RUN_DOWN_OCTOBER.LGPLC_A1.downTime, 92)}`);
  await expect(c1).toContainText(/Runtime \d/);
  const before = calls.filter((c) => c.path.endsWith("/runTimeDownTime")).length;

  // Same start, end moved to 31 Oct.
  await page.getByTestId("period-label").click();
  const picker = page.getByRole("dialog", { name: "Select date range" });
  await picker.getByLabel("End date").fill("2026-10-31");
  await picker.getByLabel("End time").fill("23:59");
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("period-label")).toContainText("01 Jul – 31 Oct 2026");
  await expect(a1).toContainText(`Downtime ${hours(RUN_DOWN_OCTOBER.LGPLC_A1.downTime, 123)}`);
  await expect(c1).toContainText(/Runtime \d/);
  // July–September came from memory: only 1–30 Oct and today were asked, per chamber.
  const after = calls.filter((c) => c.path.endsWith("/runTimeDownTime")).slice(before);
  expect(after).toHaveLength(24);
  expect(new Set(after.map((c) => (c.body as { startTime: string }).startTime))).toEqual(new Set(["2026-09-30T18:30:00.000Z", "2026-10-30T18:30:00.000Z"]));
});

test("each chamber is a band: pointing at its tests highlights its name too", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const label = page.getByTestId("gantt-row-LGPLC_J1");
  await expect(label).not.toHaveAttribute("data-active");
  await page.getByTestId("gantt-track-LGPLC_J1").locator('[data-testid^="gantt-bar-"]').first().hover();
  await expect(label).toHaveAttribute("data-active", "true");
  await expect(page.getByTestId("gantt-track-LGPLC_J1")).toHaveAttribute("data-active", "true");
  await page.screenshot({ path: `${SHOTS}/28-chamber-bands.png` });
  await page.getByTestId("gantt-track-LGPLC_K1").hover({ position: { x: 5, y: 5 } });
  await expect(label).not.toHaveAttribute("data-active");
});

test("each chamber shows its latest temperature and humidity, actual / set, as on LG's Overview", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const readingsOf = (id: string) => page.getByTestId(`gantt-row-${id}`).getByTestId("chamber-readings");
  // Chamber 01: as on LG's Overview card, read a minute ago.
  await expect(readingsOf("LGPLC_J1")).toHaveText("85.0/85.0 °C85.0/85.0 %");
  // Chamber 12 stopped reporting on 28 Oct: its last values show as they are, like on LG's cards.
  await expect(readingsOf("LGPLC_A1")).toHaveText("60.0/60.0 °C0.0/90.0 %");
  await expect(page.locator("#test-timeline")).not.toContainText(/not live|\bold\b|\bago\b/i);
  // Nothing in the chamber column is cut off, even "-25.0/-25.0 °C  100.0/0.0 %".
  const cut = await page.locator('[data-testid="chamber-readings"]').evaluateAll((els) =>
    els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > e.closest('[data-testid^="gantt-row-"]')!.getBoundingClientRect().right - 8).map((e) => e.textContent),
  );
  expect(cut).toEqual([]);
  await page.getByTestId("gantt-row-LGPLC_G1").screenshot({ path: `${SHOTS}/30-old-readings.png` });
  // Chamber 11 has no readings at all.
  await expect(readingsOf("LGPLC_L1")).toHaveText("—/— °C—/— %");

  await page.getByTestId("gantt-row-LGPLC_J1").click();
  const now = page.getByRole("dialog").locator("section").filter({ has: page.getByRole("heading", { name: "Right now" }) });
  await expect(now).toContainText("Time remaining");
  await expect(now).toContainText("Temperature · actual / set85.0 °C / 85.0 °C");
  await expect(now).toContainText("Humidity · actual / set85.0 % / 85.0 %");
  await expect(now).toContainText("Readings taken31 Oct, 06:44");
  await expect(now).not.toContainText(/not live/i);
  await page.screenshot({ path: `${SHOTS}/29-right-now.png` });
});

test("the ↗ by a chamber's name opens its IOsense page in a new tab; the rest of the label opens its panel", async ({ page, context }) => {
  await context.route("http://10.102.120.46/devices/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>IOsense chamber page</title>" }));
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const link = page.getByTestId("chamber-page-LGPLC_M1");
  await expect(link).toHaveAttribute("href", "http://10.102.120.46/devices/lg_env_chmbr_tst?devID=LGPLC_M1");
  await expect(link).toHaveAccessibleName("Open Chamber 09");
  const [chamberPage] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(chamberPage).toHaveURL("http://10.102.120.46/devices/lg_env_chmbr_tst?devID=LGPLC_M1");
  await expect(page.getByRole("dialog")).toBeHidden(); // the link does not also open the panel
  await chamberPage.close();

  await page.getByTestId("gantt-row-LGPLC_M1").click();
  await expect(page.getByRole("dialog")).toContainText("Chamber 09");
});

test("without a chamber page address in the settings, no IOsense links are shown", async ({ page }) => {
  await page.route("**/dashboard-config.json", (route) => route.fulfill({ json: { iosenseApiUrl: API, iosenseOrganisation: "http://10.102.120.46" } }));
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await expect(page.locator('[data-testid^="chamber-page-"]')).toHaveCount(0);
  await page.getByTestId("gantt-row-LGPLC_J1").click();
  await expect(page.getByRole("dialog").getByRole("link", { name: /^Open Chamber/ })).toHaveCount(0);
});

test("shows LG's five statuses and the five KPIs for the range", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const legend = page.locator("#test-timeline header");
  for (const status of ["Not Started", "In Progress", "Downtime", "Cancelled", "Completed"]) await expect(legend).toContainText(status);
  await expect(page.getByRole("button", { name: /^Durability, Chamber 04, Cancelled/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^THB Test, Chamber 05, Downtime/ })).toBeVisible();

  const kpis = page.getByTestId("kpis");
  await expect(kpis.getByRole("button")).toHaveText([/^Total Chambers/, /^Overall Utilization/, /^Running Chambers/, /^Idle Chambers/, /^Inactive Chambers/]);
  // Chamber 08 has no tests at all; it is the one inactive chamber.
  await expect(kpis.getByText("Inactive Chambers").locator("..")).toContainText("01");
  await expect(kpis.getByText("Overall Utilization").locator("..")).toContainText(/\d+%/);
  // Running, Idle and Inactive add up to Total.
  const figure = async (name: string) => Number((await kpis.getByText(name, { exact: true }).locator("..").innerText()).match(/(\d+)\s*$/)![1]);
  await expect(kpis.getByText("Total Chambers").locator("..")).toContainText("12");
  expect((await figure("Running Chambers")) + (await figure("Idle Chambers")) + (await figure("Inactive Chambers"))).toBe(12);

  await page.getByRole("button", { name: /^Test status/ }).click();
  const statuses = page.getByRole("dialog", { name: "Select statuses" });
  await expect(statuses.locator("label")).toHaveText(["Not Started", "In Progress", "Downtime", "Cancelled", "Completed"]);
  // Any combination: just Cancelled, then Cancelled and Downtime together.
  await statuses.getByRole("button", { name: "Clear" }).click();
  await statuses.getByRole("checkbox", { name: "Cancelled" }).check();
  await expect(page.locator('[data-testid^="gantt-bar-"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Test status Cancelled$/ })).toBeVisible();
  await statuses.getByRole("checkbox", { name: "Downtime" }).check();
  await expect(page.locator('[data-testid^="gantt-bar-"]')).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Test status Downtime \+1$/ })).toHaveAttribute("title", "Downtime, Cancelled");
  // Everything but one: the pill names the one left out.
  for (const s of ["Not Started", "In Progress"]) await statuses.getByRole("checkbox", { name: s }).check();
  await expect(page.getByRole("button", { name: /^Test status All except Completed$/ })).toBeVisible();
  await expect(page.getByText("Showing only")).toHaveCount(0);
  expect(page.url()).toContain("status=downtime&status=cancelled");
  await page.screenshot({ path: `${SHOTS}/32-kpis-statuses.png` });
});

test("one KPI card at a time narrows the dashboard; the figures stay put", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const rows = page.locator('[data-testid^="gantt-row-"]');
  await expect(rows).toHaveCount(12);
  const kpis = page.getByTestId("kpis");
  const kpi = (name: string) => kpis.getByRole("button", { name: new RegExp(`^${name}`) });
  const figures = await kpis.innerText();

  // Running: only the chambers running a test now (In Progress or Downtime), each with one bar so. The filter pills are left as they were.
  const running = Number((await kpi("Running Chambers").innerText()).match(/(\d+)\s*$/)![1]);
  await kpi("Running Chambers").click();
  await expect(kpi("Running Chambers")).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(running);
  for (const row of await page.locator('[data-testid^="gantt-track-"]').all()) {
    await expect(row.locator('[data-testid^="gantt-bar-"][aria-label*=", In Progress,"], [data-testid^="gantt-bar-"][aria-label*=", Downtime,"]').first()).toBeAttached();
  }
  await expect(page.getByRole("button", { name: /^Test status All$/ })).toBeVisible();
  expect(await kpis.innerText()).toBe(figures);
  expect(page.url()).toContain("kpi=running");

  // Then Inactive: it takes over from Running, and means "no tests at all" (just Chamber 08).
  await kpi("Inactive Chambers").click();
  await expect(kpi("Inactive Chambers")).toHaveAttribute("aria-pressed", "true");
  await expect(kpi("Running Chambers")).toHaveAttribute("aria-pressed", "false");
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId("gantt-row-LGPLC_N1")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Chamber All$/ })).toBeVisible();
  expect(await kpis.innerText()).toBe(figures);
  expect(page.url()).toContain("kpi=inactive");
  await page.screenshot({ path: `${SHOTS}/33-kpi-filter.png` });

  // Kept on reload; a second click shows everything again.
  await page.reload();
  await expect(rows).toHaveCount(1);
  // Total Chambers shows them all again.
  await kpi("Total Chambers").click();
  await expect(rows).toHaveCount(12);
  await expect(kpi("Inactive Chambers")).toHaveAttribute("aria-pressed", "false");
  expect(page.url()).not.toContain("kpi=");
  // An old link with the Running card's former name still works.
  await openSignedIn(page, `${NOW}&range=currentMonth&kpi=active`);
  await expect(rows).toHaveCount(running);
  await kpi("Running Chambers").click();
  await expect(rows).toHaveCount(12);

  // Overall Utilization takes you to the timeline.
  await kpi("Overall Utilization").click();
  await expect.poll(() => page.evaluate(() => Math.round(document.getElementById("test-timeline")!.getBoundingClientRect().top))).toBeLessThan(5);

  // A past range: Running and Idle describe its last day, and say so.
  await openSignedIn(page, `${NOW}&range=previousMonth`);
  await expect(kpi("Running Chambers")).toContainText("Running Chambers · on 30 Sep");
  await expect(kpi("Running Chambers")).not.toContainText(/\b00\b/);
  await expect(kpi("Idle Chambers")).toContainText("· on 30 Sep");
  await expect(kpi("Inactive Chambers")).not.toContainText("· on");
  await page.screenshot({ path: `${SHOTS}/34-kpi-past-range.png` });
});

test("the bulb by a chamber shows the pending test items LG suggests for it; the panel goes chamber by chamber", async ({ page }) => {
  // Plans awaiting approval get no suggestions; clubbing = running alongside an identical test.
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const { calls } = await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);

  // One GET per product category, newest plans first; October's plans fit in one page each.
  const planCalls = () => calls.filter((c) => c.path.startsWith("/api/account/LGEC/testplans"));
  await expect.poll(() => planCalls().length).toBe(PLAN_CATEGORIES.length);
  for (const c of planCalls()) {
    expect(c.auth).toBe(`Bearer ${SESSION}`);
    expect(c.path).toContain("skip=0&limit=25&categoryId=");
  }

  // What the made-up plans hold for October: Not Started items of approved plans, and those that can club with Chamber 01's Hot & Cold cycle test.
  const october = TEST_PLANS.filter((p) => p.createdAt! >= "2026-09-30T18:30" && p.createdAt! < "2026-10-31T18:30" && p.status === "Test Plan Approved");
  const pending = october.flatMap((p) => p.testItems!.filter((i) => i.status === "Not Started").map((i) => ({ ...i, category: p.category! })));
  const joinsChamber01 = pending.filter((i) => i.suggestedChambers!.some((c) => c.devID === "LGPLC_J1" && c.category === "clubbing"));
  expect(joinsChamber01.length).toBeGreaterThan(1);

  await expect(page.getByRole("button", { name: `Suggestions: ${pending.length} pending test items can go in now` })).toBeVisible();
  const bulb = page.getByTestId("suggest-LGPLC_J1");
  await expect(bulb).toHaveText(String(joinsChamber01.length));
  await bulb.click();

  const panel = page.getByRole("dialog", { name: "Suggested tests" });
  await expect(panel).toContainText("Not started items of approved plans created 01 Oct – 31 Oct 2026");
  await expect(page.getByTestId("suggest-tile-LGPLC_J1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("suggest-summary")).toContainText(`Running Hot & Cold cycle test until`);
  await expect(page.getByTestId("suggest-summary")).toContainText(`${joinsChamber01.length} pending items can run alongside it now (clubbing)`);
  const join = panel.getByRole("region", { name: "Clubbing · runs alongside the running test" }).getByRole("listitem");
  await expect(join).toHaveCount(joinsChamber01.length);
  for (const card of await join.all()) await expect(card).toContainText("Runs alongside Hot & Cold cycle test");
  await expect(panel).not.toContainText("Non_Chamber_Tests");

  // Chamber 08 runs nothing: every pending item can start there, the longest waiting first.
  await page.getByTestId("suggest-tile-LGPLC_N1").click();
  await expect(page.getByTestId("suggest-summary")).toContainText(`Free now. ${pending.length} pending items can start here.`);
  const ready = panel.getByRole("region", { name: "Ready to start" }).getByRole("listitem");
  await expect(ready).toHaveCount(pending.length);
  const waited = (card: number) => ready.nth(card).getByText(/days waiting$/).textContent().then((t) => parseInt(t!, 10));
  expect(await waited(0)).toBeGreaterThanOrEqual(await waited(1));
  await expect(panel).not.toContainText("Awaiting");
  await ready.first().getByRole("button", { name: "Test condition" }).click();
  await expect(ready.first()).toContainText("there should be no anomaly in appearance");
  await page.screenshot({ path: `${SHOTS}/35-suggestions.png` });
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  // The Product category filter narrows the suggestions too.
  await page.locator("#filter-category").click();
  const categories = page.getByRole("dialog", { name: "Select categories" });
  await categories.getByRole("button", { name: "Clear" }).click();
  await categories.getByRole("checkbox", { name: "WM - Washing Machine" }).check();
  await page.keyboard.press("Escape");
  const wm = joinsChamber01.filter((i) => i.category === "WM - Washing Machine");
  await expect(bulb).toHaveText(String(wm.length));
  await bulb.click();
  await expect(panel).toContainText("· WM - Washing Machine");
  await expect(panel.getByRole("region", { name: "Clubbing · runs alongside the running test" }).getByRole("listitem")).toHaveCount(wm.length);
  expect(errors).toEqual([]);
});

test("the suggestion figures narrow the chamber tiles, one at a time, like the KPI cards", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await page.getByTestId("suggest-LGPLC_J1").click(); // Chamber 01: clubbing
  const panel = page.getByRole("dialog", { name: "Suggested tests" });
  const tiles = panel.locator('[data-testid^="suggest-tile-"]');
  await expect(tiles).toHaveCount(12);
  const stat = (name: string) => panel.getByRole("button", { name: new RegExp(`^${name}`) });

  // Free now: Chambers 08 and 11 run nothing; the selection moves to the first of them.
  await stat("Chambers free now").click();
  await expect(stat("Chambers free now")).toHaveAttribute("aria-pressed", "true");
  await expect(tiles).toHaveCount(2);
  await expect(page.getByTestId("suggest-tile-LGPLC_N1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("suggest-summary")).toContainText("Chamber 08");

  // Clubbing takes over: only chambers running a test an item can join.
  await stat("Clubbing possible").click();
  await expect(stat("Chambers free now")).toHaveAttribute("aria-pressed", "false");
  for (const t of await tiles.all()) await expect(t).toContainText("can club");
  await expect(page.getByTestId("suggest-tile-LGPLC_N1")).toHaveCount(0);

  // Clicking it again shows every chamber.
  await stat("Clubbing possible").click();
  await expect(tiles).toHaveCount(12);
});

test("a completed test's panel links to its plan's latest result report", async ({ page }) => {
  const { calls } = await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=previous3Months`); // Jul – Sep 2026
  // Completed tests from July and August, outside the busy Chamber 12; in the made-up reports an even plan number has one.
  const completed = TEST_LOGS.filter(
    (r) => r.devID !== "LGPLC_A1" && Date.parse(r.startDateTime!) > Date.parse("2026-07-03T00:00:00Z") && Date.parse(r.endDateTime!) < Date.parse("2026-08-25T00:00:00Z"),
  );
  const planNo = (r: (typeof completed)[number]) => Number(r.planId!.split("-")[1]);
  const withReport = completed.find((r) => planNo(r) % 2 === 0)!;
  const without = completed.find((r) => planNo(r) % 2 === 1)!;

  await page.getByTestId(`gantt-bar-${withReport._id}`).click();
  const panel = page.getByRole("dialog");
  const link = panel.getByTestId("result-report");
  await expect(link).toHaveAttribute("href", `http://10.102.120.46:9000/faclonreports/${withReport.planId}%20Result%20Report%20v2.xlsx`);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(panel).toContainText(`Plan ${withReport.planId}`);
  expect(calls.filter((c) => c.path === "/api/account/table/getRows3").map((c) => c.body)).toEqual([
    { devID: "Result_Plan", limit: 100, page: 1, rawData: true, search: { data: { D1: [withReport.planId] } }, exactMatch: false },
  ]);
  await page.screenshot({ path: `${SHOTS}/38-result-report.png` });

  await page.getByRole("button", { name: "Close details" }).click();
  await page.getByTestId(`gantt-bar-${without._id}`).click();
  await expect(page.getByRole("dialog")).toContainText(`No result report for plan ${without.planId} yet.`);
  await expect(page.getByRole("dialog").getByTestId("result-report")).toHaveCount(0);

  // A test still running has no report section, and nothing is looked up for it.
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const before = calls.filter((c) => c.path === "/api/account/table/getRows3").length;
  await page.getByRole("button", { name: /^THB, Chamber 01, In Progress/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Part");
  await expect(page.getByRole("dialog")).not.toContainText("Result report");
  expect(calls.filter((c) => c.path === "/api/account/table/getRows3")).toHaveLength(before);
});

test("Duration and the page actions sit on top; the chamber and test filters head the timeline", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const top = page.getByTestId("period-label").locator("../..");
  for (const name of [/^Suggestions/, /^Export Excel$/, /^Refresh$/]) await expect(top.getByRole("button", { name })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);
  const timeline = page.locator("#test-timeline");
  for (const id of ["filter-chamber", "filter-test-type", "filter-category", "filter-status"]) await expect(timeline.locator(`#${id}`)).toBeVisible();
  // A filter's list opens over the timeline, whole, even with just one chamber left.
  await openSignedIn(page, `${NOW}&range=currentMonth&chamber=LGPLC_N1`);
  await page.locator("#filter-chamber").click();
  const list = page.getByRole("dialog", { name: "Select chambers" });
  await expect(list.getByRole("checkbox")).toHaveCount(12);
  // Its bottom edge is on top of the page, not cut off by the timeline card.
  const box = (await list.boundingBox())!;
  const onTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="dialog"]'), { x: box.x + box.width / 2, y: box.y + box.height - 4 });
  expect(onTop).toBe(true);
  await page.screenshot({ path: `${SHOTS}/39-layout.png` });
});

test("the Monthly view shows each chamber's utilisation month by month", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=previous3Months`); // Jul – Sep 2026, Weekly by default
  await expect(page.getByTestId("month-utilisation")).toHaveCount(0);
  await page.getByRole("radio", { name: "Monthly" }).click();
  const row = page.getByTestId("gantt-track-LGPLC_J1");
  const months = row.getByTestId("month-utilisation");
  await expect(months).toHaveCount(3);
  await expect(months.first()).toHaveText(/^\d+%$/);
  await expect(months.first()).toHaveAttribute("title", /^Chamber 01 · Jul 2026: \d+% utilised \(\d+ \/ 744 h\)$/);
  // Chamber 08 runs nothing: 0% every month.
  await expect(page.getByTestId("gantt-track-LGPLC_N1").getByTestId("month-utilisation")).toHaveText(["0%", "0%", "0%"]);
  await expect(page.locator("#test-timeline")).toContainText("Monthly utilisation");
  await page.locator("#test-timeline").screenshot({ path: `${SHOTS}/40-monthly-utilisation.png` });

  // A single month has its figure in the chamber label already: no strip.
  await openSignedIn(page, `${NOW}&range=previousMonth`);
  await page.getByRole("radio", { name: "Monthly" }).click();
  await expect(page.getByTestId("gantt-track-LGPLC_J1").locator('[data-testid^="gantt-bar-"]').first()).toBeVisible();
  await expect(page.getByTestId("month-utilisation")).toHaveCount(0);
  await expect(page.locator("#test-timeline")).not.toContainText("Monthly utilisation");
});

test("a chamber's \"Across the period\" goes by the timeline's scale: months on Monthly", async ({ page }) => {
  await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=previous12Months`); // Oct 2025 – Sep 2026
  await page.getByRole("radio", { name: "Monthly" }).click();
  await page.getByTestId("gantt-row-LGPLC_J1").click();
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("Across the period · by month");
  await expect(panel.getByTestId("period-cell")).toHaveCount(12);
  await expect(panel.getByTestId("period-cell").last()).toHaveAttribute("title", /^September 2026: /);
  await page.getByRole("button", { name: "Close details" }).click();

  // Daily over a year would be 365 cells, too many to see: the strip steps up to weeks.
  for (const scale of ["Weekly", "Daily"]) {
    await page.getByRole("radio", { name: scale }).click();
    await page.getByTestId("gantt-row-LGPLC_J1").click();
    await expect(panel).toContainText("Across the period · by week");
    expect(await panel.getByTestId("period-cell").count()).toBeGreaterThan(50);
    expect((await panel.getByTestId("period-cell").first().boundingBox())!.width).toBeGreaterThan(4);
    await page.getByRole("button", { name: "Close details" }).click();
  }
  // A month on Daily: a cell a day.
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await page.getByRole("radio", { name: "Daily" }).click();
  await page.getByTestId("gantt-row-LGPLC_J1").click();
  await expect(panel).toContainText("Across the period · by day");
  await expect(panel.getByTestId("period-cell")).toHaveCount(31);
});

test("a big range loads only the dates on screen", async ({ page }) => {
  const { calls } = await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=previous3Months`);
  const logCalls = calls.filter((c) => c.path.includes("/LGEC/testLogs/"));
  expect(logCalls.length).toBeGreaterThanOrEqual(12);
  // 1 Jul – 30 Sep, widened to whole weeks (Mon 29 Jun – Sun 4 Oct, IST). No earlier "previous" period.
  for (const c of logCalls) expect(c.body).toMatchObject({ startTime: "2026-06-28T18:30:00.000Z", endTime: "2026-10-04T18:30:00.000Z" });
});

test("while a new range loads, the current one stays as it is with a loading bar", async ({ page }) => {
  const replay = await replayIOsense(page);
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  await expect(page.getByTestId("gantt-header")).toContainText("Week 44");
  replay.slowDown(1500);

  await page.getByTestId("period-label").click();
  await page.getByRole("option", { name: "Previous Month" }).click();
  // October stays on screen, fully drawn, until September arrives.
  await expect(page.getByRole("progressbar", { name: "Loading" })).toBeVisible();
  await expect(page.getByTestId("gantt-header")).toContainText("Week 44");
  await expect(page.getByTestId("gantt-row-LGPLC_A1")).not.toContainText("No data for this range");
  await page.screenshot({ path: `${SHOTS}/26-loading-new-range.png` });

  await expect(page.getByRole("progressbar", { name: "Loading" })).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId("gantt-header")).toContainText("Week 36");
  await expect(page.getByTestId("gantt-header")).not.toContainText("Week 44");
});

test("a chamber IOsense doesn't answer for shows no data, never 0%; an idle one shows 0%", async ({ page }) => {
  await replayIOsense(page, { fail: ["LGPLC_M1"] });
  await openSignedIn(page, `${NOW}&range=currentMonth`);
  const failed = page.getByTestId("gantt-row-LGPLC_M1");
  await expect(failed).toContainText("Chamber 09");
  await expect(failed).toContainText("No data for this range");
  await expect(failed).not.toContainText(/Chamber 09\s*\d+%/); // no utilisation figure
  await expect(page.getByRole("note")).toContainText("Chamber 09 could not be loaded");
  await expect(page.getByRole("note")).toContainText("Runtime and downtime could not be loaded for Chamber 09: Internal server error.");
  const idle = page.getByTestId("gantt-row-LGPLC_N1"); // Chamber 08: IOsense has no tests for it
  await expect(idle).toContainText(/% *0 \/ 744 h/);
});

test("Refresh reloads from IOsense, even twice within the same minute", async ({ page }) => {
  const { calls } = await replayIOsense(page);
  await openSignedIn(page, NOW); // a pinned clock: the minute never moves
  const refresh = page.getByRole("button", { name: "Refresh" });
  const logCalls = () => calls.filter((c) => c.path.includes("/LGEC/testLogs/")).length;
  // Waits until no new IOsense calls arrive and the page is idle.
  const settled = async () => {
    let last = -1;
    const unchanged = () => {
      const count = logCalls();
      const same = count === last;
      last = count;
      return same;
    };
    await expect.poll(unchanged, { intervals: [400] }).toBe(true);
    await expect(refresh).toBeEnabled();
    return logCalls();
  };
  for (let i = 0; i < 2; i++) {
    const before = await settled();
    await refresh.click();
    await expect.poll(logCalls).toBeGreaterThanOrEqual(before + 12); // every chamber asked again
  }
  await expect(rows(page)).toHaveCount(12);
});

test("an expired session asks to open the dashboard from IOsense again", async ({ page }) => {
  const replay = await replayIOsense(page);
  await openSignedIn(page, NOW);
  await expect(rows(page)).toHaveCount(12);
  // Runtime/downtime arrives chamber by chamber; Chamber F is last.
  await expect(page.getByTestId("gantt-row-LGPLC_C1")).toContainText(/Runtime \d/);

  // The next load gets "Invalid Authorization Bearer!" with HTTP 200.
  replay.expire();
  await page.getByTestId("period-label").click();
  await page.getByRole("option", { name: "Previous Month" }).click();
  await expect(page.getByRole("heading", { name: "Open this dashboard from IOsense" })).toBeVisible();
  await expect(page.getByText(/session has expired or was rejected .*Open the dashboard from IOsense again/)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});

test("a ?token= link signs in first, never showing the sign-in message, and leaves only the token out of the address", async ({ page }) => {
  // Remembers if the sign-in message is ever on screen, even for a moment.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.body?.textContent?.includes("Open this dashboard from IOsense")) (window as unknown as { sawSignIn?: boolean }).sawSignIn = true;
    }).observe(document, { childList: true, subtree: true });
  });
  const replay = await replayIOsense(page);
  replay.slowSignIn(800);
  // A range other than the default (Current Month), so the address has something besides the token to keep.
  await page.goto(`/?${NOW}&range=previousMonth&token=${GOOD_SSO}`);
  await expect(rows(page)).toHaveCount(12);
  expect(await page.evaluate(() => (window as unknown as { sawSignIn?: boolean }).sawSignIn)).toBeUndefined();
  expect(page.url()).not.toContain("token=");
  expect(page.url()).toContain("range=previousMonth");
  expect(await page.evaluate(() => sessionStorage.getItem("chamberUtil.iosense.accessToken"))).toBe(SESSION);

  // The token works once, so a reload must not ask for it again.
  await page.reload();
  await expect(rows(page)).toHaveCount(12);
  expect(replay.calls.filter((c) => c.path.includes("/retrieve-sso-token/"))).toHaveLength(1);
});

test("a ?token= link with a rejected token says why; a new link from IOsense then works", async ({ page }) => {
  await replayIOsense(page);
  await page.goto(`/?${NOW}&token=wrong`);
  await expect(page.getByRole("heading", { name: "Open this dashboard from IOsense" })).toBeVisible();
  await expect(page.getByText("The link's sign-in token was not accepted: Invalid SSO token")).toBeVisible();
  expect(page.url()).not.toContain("token=");

  await page.goto(`/?${NOW}&token=${GOOD_SSO}`);
  await expect(rows(page)).toHaveCount(12);
});

test("the old #sso= link format no longer signs in", async ({ page }) => {
  const { calls } = await replayIOsense(page);
  await page.goto(`/?${NOW}#sso=${GOOD_SSO}`);
  await expect(page.getByRole("heading", { name: "Open this dashboard from IOsense" })).toBeVisible();
  expect(calls.filter((c) => c.path.includes("/retrieve-sso-token/"))).toHaveLength(0);
});

/* ------------------------------------------------------------------ */
/* The package that runs inside LG's network (npm run package:lg)     */
/* ------------------------------------------------------------------ */

const LG_SITE = "release/chamber-utilisation-lg/site";
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

test.describe("LG package", () => {
  test.skip(!isFile(join(LG_SITE, "index.html")), "Build the package first: npm run package:lg");

  test("serves the dashboard and its IOsense settings, and signs in to live data", async ({ page, baseURL }) => {
    expect(JSON.parse(readFileSync(join(LG_SITE, "dashboard-config.json"), "utf8"))).toEqual({
      iosenseApiUrl: API,
      iosenseOrganisation: "http://10.102.120.46",
      chamberPageUrl: "http://10.102.120.46/devices/lg_env_chmbr_tst?devID={devID}",
    });
    // Every dashboard request is answered from the package's files, as its server would.
    await page.route(`${baseURL}/**`, (route) => {
      const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
      const file = join(LG_SITE, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
      return isFile(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404, path: join(LG_SITE, "404.html") });
    });
    await replayIOsense(page);
    await page.goto(`/?${NOW}&range=currentMonth`);
    await expect(page.getByRole("heading", { name: "Open this dashboard from IOsense" })).toBeVisible();

    await page.goto(`/?${NOW}&range=currentMonth&token=${GOOD_SSO}`);
    await expect(rows(page)).toHaveCount(12);
    await expect(page.getByTestId("gantt-row-LGPLC_J1")).toContainText("Chamber 01");
    await expect(page.getByTestId("gantt-row-LGPLC_A1")).toContainText("Downtime 5d 15h");
    await page.screenshot({ path: `${SHOTS}/24-lg-package-live.png`, fullPage: true });
  });
});
