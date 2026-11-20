// Screenshots of the preview dashboard (sample data) for the handbook.
const { chromium } = require(require("path").resolve(__dirname, "../../frontend/node_modules/playwright"));
const OUT = process.argv[2];
const BASE = "http://localhost:8424/";

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const open = async (q = "") => {
    await page.goto(BASE + q);
    await page.getByTestId("kpis").waitFor();
    await page.locator("#test-timeline [data-testid^='gantt-bar-']").first().waitFor();
    // The handbook captions every picture as sample data, so the preview badge is hidden here.
    await page.addStyleTag({ content: "[data-testid=preview-badge]{display:none!important}" });
    // Runtime & downtime arrive chamber by chamber; wait until they are all in.
    await page.getByRole("status").filter({ hasText: "Runtime & downtime" }).waitFor({ state: "detached", timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(600);
  };
  const shot = (name, opts) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });

  await open();
  await shot("overview", { clip: { x: 0, y: 0, width: 1440, height: 900 } });
  await page.getByRole("search", { name: "Dashboard filters" }).screenshot({ path: `${OUT}/filter-bar.png` });
  await page.getByTestId("kpis").screenshot({ path: `${OUT}/kpis.png` });

  // Date range picker
  await page.getByTestId("period-label").click();
  await page.getByRole("dialog", { name: "Select date range" }).waitFor();
  const dr = await page.getByRole("dialog", { name: "Select date range" }).boundingBox();
  await shot("date-range", { clip: { x: 0, y: 60, width: Math.min(1440, dr.x + dr.width + 24), height: dr.y + dr.height + 16 - 60 } });
  await page.keyboard.press("Escape");

  // Test status filter open
  await page.locator("#filter-status").click();
  const ms = page.getByRole("dialog", { name: "Select statuses" });
  await ms.waitFor();
  await page.waitForTimeout(500);
  const mb = await ms.boundingBox();
  const sb = await page.getByRole("search", { name: "Dashboard filters" }).boundingBox();
  await shot("filter-open", { clip: { x: 0, y: sb.y - 12, width: Math.min(1440, mb.x + mb.width + 24), height: mb.y + mb.height + 16 - (sb.y - 12) } });
  await page.keyboard.press("Escape");

  // Timeline with a tooltip on a running test
  const tl = page.locator("#test-timeline");
  await tl.scrollIntoViewIfNeeded();
  const running = page.locator("#test-timeline [data-testid^='gantt-bar-'][aria-label*='In Progress']").first();
  await running.hover();
  await page.waitForTimeout(300);
  const tb = await tl.boundingBox();
  await page.evaluate((y) => window.scrollTo(0, y - 16), tb.y + (await page.evaluate(() => window.scrollY)));
  await running.hover();
  await page.waitForTimeout(300);
  await shot("timeline", { clip: { x: 0, y: 0, width: 1440, height: 900 } });

  // A KPI card picked (Idle)
  await page.evaluate(() => window.scrollTo(0, 0));
  const idle = page.getByTestId("kpis").getByRole("button", { name: /Total Idle Chambers/ });
  if (await idle.isEnabled()) {
    await idle.click();
    await page.waitForTimeout(500);
    await page.mouse.move(5, 5);
    await shot("kpi-picked", { clip: { x: 0, y: 0, width: 1440, height: 500 } });
    await idle.click();
  }

  // Chamber panel
  await page.getByRole("button", { name: /: workload for this range$/ }).first().click();
  const drawer = page.getByRole("dialog").last();
  await drawer.waitFor();
  await page.waitForTimeout(500);
  await shot("chamber-panel", { clip: { x: 1440 - 560, y: 0, width: 560, height: 900 } });
  await page.getByRole("button", { name: "Close details" }).click();

  // Test panel
  await page.locator("#test-timeline [data-testid^='gantt-bar-'][aria-label*='In Progress']").first().click();
  await page.getByRole("button", { name: "Close details" }).waitFor();
  await page.waitForTimeout(500);
  await shot("test-panel", { clip: { x: 1440 - 560, y: 0, width: 560, height: 560 } });

  await page.getByRole("button", { name: "Close details" }).click();

  // Suggested tests, on a month so the lists have something in them.
  await open("?range=currentMonth");
  await page.getByRole("button", { name: /^Suggestions/ }).click();
  await page.getByRole("dialog", { name: "Suggested tests" }).getByTestId("suggest-summary").waitFor();
  await page.waitForTimeout(500);
  await shot("suggestions", { clip: { x: 1440 - 560, y: 0, width: 560, height: 900 } });
  await page.keyboard.press("Escape");

  // The chamber column: status dots, bulbs, utilisation.
  const tl2 = await page.locator("#test-timeline").boundingBox();
  await page.evaluate((y) => window.scrollTo(0, y), tl2.y + (await page.evaluate(() => window.scrollY)) - 8);
  await page.waitForTimeout(300);
  const head = await page.getByTestId("gantt-header").boundingBox();
  await shot("chamber-column", { clip: { x: 0, y: Math.max(0, head.y - 64), width: 760, height: 520 } });

  console.log("console errors:", errors.length ? errors : "none");
  await browser.close();

  // The KPI cards at a width where they sit two by two, readable in print.
  const narrow = await chromium.launch();
  const kpiPage = await narrow.newPage({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2 });
  await kpiPage.goto("http://localhost:8424/");
  await kpiPage.getByTestId("kpis").waitFor();
  await kpiPage.locator("#test-timeline [data-testid^='gantt-bar-']").first().waitFor();
  await kpiPage.waitForTimeout(600);
  await kpiPage.getByTestId("kpis").screenshot({ path: `${OUT}/kpis.png` });
  await narrow.close();
})();
