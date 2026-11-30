// Records the demo media for the Devpost page from the live site: three 3:2 screenshots
// and a silent 1080p screen recording that follows the video script's timing, for the
// author to narrate in their own voice. Run in CI (.github/workflows/media.yml).
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const URL_LIVE = process.env.SITE_URL || "https://brandosabatini.github.io/upstream-agent/";
const OUT = "media";
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();

async function waitForBoard(page) {
  await page.waitForSelector("#board li", { timeout: 30000 });
  await page.waitForTimeout(1500);
}

async function diagnose(page, service, code, text) {
  await page.selectOption("#diag-service", service);
  await page.fill("#diag-code", String(code));
  await page.fill("#diag-text", text);
  await page.click("#diag-form button[type=submit]");
  await page.waitForSelector("#diagnosis:not([hidden])");
}

// Screenshots at 1500x1000 (3:2), as Devpost suggests.
{
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(URL_LIVE, { waitUntil: "networkidle" });
  await waitForBoard(page);
  await page.screenshot({ path: `${OUT}/1-status-board.png` });
  await diagnose(page, "anthropic", 529, "Overloaded");
  await page.evaluate(() => window.scrollTo(0, document.getElementById("diag-heading").getBoundingClientRect().top + window.scrollY - 40));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/2-who-broke-it.png` });
  await page.evaluate(() => window.scrollTo(0, document.getElementById("connect-heading").getBoundingClientRect().top + window.scrollY - 40));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/3-callable-by-any-agent-site.png` });
  await page.screenshot({ path: `${OUT}/0-full-page.png`, fullPage: true });
  await context.close();
}

// Silent recording, about 1:45, following the script's sections.
{
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: { dir: `${OUT}/raw`, size: { width: 1920, height: 1080 } },
  });
  const page = await context.newPage();
  const smooth = (y) => page.evaluate((top) => window.scrollTo({ top, behavior: "smooth" }), y);
  const to = async (selector) => {
    const top = await page.locator(selector).evaluate((el) => el.getBoundingClientRect().top + window.scrollY - 30);
    await smooth(top);
  };
  await page.goto(URL_LIVE, { waitUntil: "networkidle" });
  await waitForBoard(page);
  await page.waitForTimeout(13000);                 // 0:00-0:15 hook on the home page
  await to("#board-heading");
  await page.waitForTimeout(12000);                 // 0:15-0:40 status board
  await page.click("#refresh");
  await page.waitForTimeout(10000);
  await to("#diag-heading");
  await page.waitForTimeout(3000);                  // 0:40-1:05 who broke it
  await page.selectOption("#diag-service", "anthropic");
  await page.type("#diag-code", "529", { delay: 150 });
  await page.type("#diag-text", "Overloaded", { delay: 120 });
  await page.click("#diag-form button[type=submit]");
  await page.waitForTimeout(8000);
  await page.fill("#diag-code", "");
  await page.fill("#diag-text", "");
  await page.selectOption("#diag-service", "openai");
  await page.type("#diag-code", "401", { delay: 150 });
  await page.type("#diag-text", "Incorrect API key provided", { delay: 80 });
  await page.click("#diag-form button[type=submit]");
  await page.waitForTimeout(8000);
  await to("#assistant-heading");
  await page.waitForTimeout(22000);                 // 1:05-1:30 ask Upstream (BYOK chat)
  await to("#connect-heading");
  await page.waitForTimeout(18000);                 // 1:30-1:50 callable by any agent site
  await context.close();
}
await browser.close();
