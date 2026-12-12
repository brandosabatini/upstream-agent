// Records the Devpost media from the site: 3:2 screenshots and a 1080p screen recording
// with on-screen captions, for the author to narrate in their own voice. The narration
// script (docs/video-script.md) follows the same sections and times.
//
//   SITE_URL   the site to record (default: the live GitHub Pages site)
//   LLM_KEY    optional. With a key, "Ask Upstream" runs on a real model through the
//              runtime's own AI model settings (LLM_ROUTER, LLM_MODEL set the provider).
//              Without one, the model's replies are replayed by REPLAY below: the tool
//              call still runs Upstream's real action on live data, and the answer quotes
//              that action's result word for word.
//   SERVE_FROM optional folder. Requests to SITE_URL are answered from this checkout, so a
//              branch can be previewed at the public address before it is deployed.
//   FIXTURES=1 only for local checks without internet: answers the status pages with
//              fixed data. Never used for published media.
//
// Run in CI by .github/workflows/media.yml; output goes to media/.
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const SITE = process.env.SITE_URL || "https://brandosabatini.github.io/upstream-agent/";
const OUT = process.env.OUT || "media";
const LLM_KEY = process.env.LLM_KEY || "";
const LLM_ROUTER = process.env.LLM_ROUTER || "https://api.otari.ai/api/v1";
const LLM_MODEL = process.env.LLM_MODEL || "";
const QUESTION = "Claude gave me HTTP 529 Overloaded. Is it them or me?";
await mkdir(OUT, { recursive: true });

/**
 * Fixed status data for offline checks (FIXTURES=1).
 */
function fixture(url) {
  const degraded = url.includes("cloudflarestatus");
  return {
    status: degraded ? { indicator: "minor", description: "Partially Degraded Service" } : { indicator: "none", description: "All Systems Operational" },
    incidents: degraded ? [{ name: "Elevated Workers errors in one region", impact: "minor", status: "monitoring", updated_at: new Date().toISOString(), shortlink: "https://www.cloudflarestatus.com/" }] : [],
    components: [],
    scheduled_maintenances: [],
  };
}

/**
 * Stand-in for the model when no LLM_KEY is set. It asks for the diagnosis tool, then
 * answers with the tool result's own verdict, headline and advice, unchanged.
 */
class Replay {
  static sse(delta, finish) {
    const chunk = { id: "replay", object: "chat.completion.chunk", model: "replay", choices: [{ index: 0, delta, finish_reason: finish }] };
    return `data: ${JSON.stringify(chunk)}\n\n`;
  }

  static reply(body) {
    const messages = body.messages || [];
    const last = messages[messages.length - 1] || {};
    const tools = (body.tools || []).map((t) => t.function && t.function.name);
    const diagnoseTool = tools.find((name) => /diagnose_error$/.test(name || ""));
    if (last.role === "tool") {
      let result = {};
      try {
        const parsed = JSON.parse(last.content);
        result = parsed.result || parsed;
      } catch {
        result = {};
      }
      const s = result.status || {};
      const when = s.checked_at ? new Date(s.checked_at).toUTCString().replace(" GMT", " UTC") : "just now";
      const verdictWords = {
        provider_outage: "It's them: a provider outage.",
        provider_degraded: "Probably them: the provider reports degraded service.",
        transient: "Not an outage: most likely a short server-side error.",
        your_key: "It's you: your key was refused.",
        your_quota: "It's you: quota or credit.",
        your_request: "It's you: the request settings.",
        browser_or_network: "It's your browser or network.",
        unclear: "Unclear from the error alone.",
      };
      const text = [
        `**${verdictWords[result.verdict] || "Here is the verdict."}**`,
        "",
        `${result.headline || ""}`,
        "",
        `**What to do:** ${result.advice || ""}`,
        "",
        `${s.name || "The provider"} status: ${s.description || "unknown"} (${s.source || "live"}, ${when}). Status page: ${s.status_page || ""}`,
      ].join("\n");
      return [Replay.sse({ role: "assistant", content: text }, null), Replay.sse({}, "stop"), "data: [DONE]\n\n"].join("");
    }
    if (diagnoseTool) {
      const args = JSON.stringify({ service: "anthropic", http_status: 529, error_text: "Overloaded" });
      return [
        Replay.sse({ role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: diagnoseTool, arguments: args } }] }, null),
        Replay.sse({}, "tool_calls"),
        "data: [DONE]\n\n",
      ].join("");
    }
    return [Replay.sse({ role: "assistant", content: "Ask me about a failed call." }, null), Replay.sse({}, "stop"), "data: [DONE]\n\n"].join("");
  }
}

/**
 * Overlay used only in the recording: a caption bar and a visible pointer with a click
 * ring. It is drawn above the page and never takes clicks.
 */
const OVERLAY = (options) => {
  const install = () => {
    if (document.getElementById("rec-cap") || !document.body) return;
    // The site at 135%, so text reads well in a 1080p video. The overlay sits outside body, unzoomed.
    document.body.style.zoom = "1.35";
    const style = document.createElement("style");
    style.textContent = `
      #rec-cap{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;
        background:rgba(8,28,24,.92);color:#fff;font:600 31px/1.3 Inter,system-ui,sans-serif;padding:16px 32px;border-radius:16px;
        max-width:1560px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.35);opacity:0;transition:opacity .35s}
      #rec-cap.on{opacity:1}
      #rec-cap.top{bottom:auto;top:30px}
      #rec-cap small{display:block;font-weight:500;font-size:22px;color:#9fe3cf;margin-top:4px}
      #rec-ptr{position:fixed;left:0;top:0;width:22px;height:22px;margin:-4px 0 0 -4px;z-index:2147483647;pointer-events:none;transition:transform .05s linear}
      #rec-ring{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border:3px solid #0b5d4b;border-radius:50%;z-index:2147483646;pointer-events:none;opacity:0}
      #rec-ring.go{animation:recring .5s ease-out}
      @keyframes recring{from{opacity:.9;transform:scale(.4)}to{opacity:0;transform:scale(1.4)}}`;
    document.head.appendChild(style);
    const cap = document.createElement("div");
    cap.id = "rec-cap";
    document.documentElement.appendChild(cap);
    const ptr = document.createElement("div");
    ptr.id = "rec-ptr";
    ptr.innerHTML = '<svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 2l16 14-7 1 4 8-3 1-4-8-5 5z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
    document.documentElement.appendChild(ptr);
    const ring = document.createElement("div");
    ring.id = "rec-ring";
    document.documentElement.appendChild(ring);
    addEventListener("mousemove", (e) => { ptr.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener("mousedown", (e) => {
      ring.style.left = e.clientX + "px";
      ring.style.top = e.clientY + "px";
      ring.classList.remove("go");
      void ring.offsetWidth;
      ring.classList.add("go");
    }, true);
    window.__replayNote = (text) => {
      const note = document.createElement("div");
      note.textContent = text;
      note.style.cssText = "position:fixed;left:14px;bottom:12px;z-index:2147483647;pointer-events:none;background:rgba(255,255,255,.92);color:#334;font:500 15px/1.3 Inter,system-ui,sans-serif;padding:6px 12px;border:1px solid #ccd;border-radius:8px";
      document.documentElement.appendChild(note);
    };
    window.__caption = (title, sub, top) => {
      if (!title) { cap.classList.remove("on"); return; }
      cap.innerHTML = "";
      cap.append(document.createTextNode(title));
      if (sub) { const s = document.createElement("small"); s.textContent = sub; cap.append(s); }
      cap.classList.toggle("top", !!top);
      cap.classList.add("on");
    };
    if (options && options.replay) window.__replayNote("Demo recording: model replies replayed; site actions and status data are live");
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
};

/**
 * Route the network calls this run must not make for real.
 */
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".hocon": "text/plain" };

async function routes(context) {
  if (process.env.SERVE_FROM) {
    const root = path.resolve(process.env.SERVE_FROM);
    await context.route((url) => url.href.startsWith(SITE), async (route) => {
      let rel = decodeURIComponent(new URL(route.request().url()).pathname.slice(new URL(SITE).pathname.length)) || "index.html";
      if (rel.endsWith("/")) rel += "index.html";
      const file = path.resolve(root, rel);
      if (!file.startsWith(root)) return route.fulfill({ status: 403, body: "" });
      try {
        const body = await readFile(file);
        return route.fulfill({ status: 200, body, headers: { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "access-control-allow-origin": "*", "cache-control": "no-store" } });
      } catch {
        return route.fulfill({ status: 404, body: "" });
      }
    });
  }
  if (process.env.FIXTURES === "1") {
    await context.route(/\/api\/v2\/summary\.json$/, (route) => route.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(fixture(route.request().url())),
    }));
  }
  if (!LLM_KEY) {
    await context.route(/\/models$/, (route) => route.fulfill({
      status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ data: [] }),
    }));
    await context.route(/\/chat\/completions$/, (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      return route.fulfill({ status: 200, contentType: "text/event-stream", headers: { "access-control-allow-origin": "*" }, body: Replay.reply(body) });
    });
  }
}

async function waitForBoard(page) {
  await page.waitForSelector("#board li", { timeout: 45000 });
  await page.waitForFunction(() => !/Checking/.test(document.querySelector("#board-status").textContent), null, { timeout: 45000 });
}

/**
 * Small helper that drives one page like a person would, and logs a timeline.
 */
class Director {
  constructor(page, t0) {
    this.page = page;
    this.t0 = t0;
    this.timeline = [];
    this.x = 960;
    this.y = 540;
  }

  now() { return (Date.now() - this.t0) / 1000; }

  async caption(title, sub = "", top = false) {
    this.timeline.push({ t: Number(this.now().toFixed(2)), caption: title, sub });
    await this.page.evaluate(([a, b, c]) => window.__caption && window.__caption(a, b, c), [title, sub, top]);
  }

  async wait(ms) { await this.page.waitForTimeout(ms); }

  async scrollTo(selector, offset = 40, ms = 900) {
    const top = await this.page.locator(selector).first().evaluate((el, off) => el.getBoundingClientRect().top + window.scrollY - off, offset);
    await this.page.evaluate(([to, dur]) => new Promise((done) => {
      const from = window.scrollY;
      const start = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - start) / dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        window.scrollTo(0, from + (to - from) * e);
        if (k < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    }), [top, ms]);
  }

  async moveTo(selector) {
    const box = await this.page.locator(selector).first().boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await this.page.mouse.move(x, y, { steps: 18 });
    this.x = x;
    this.y = y;
  }

  async click(selector) {
    await this.moveTo(selector);
    await this.wait(250);
    await this.page.locator(selector).first().click();
  }

  async type(selector, text, delay = 70) {
    await this.click(selector);
    await this.page.locator(selector).first().fill("");
    await this.page.locator(selector).first().pressSequentially(text, { delay });
  }
}

const browser = await chromium.launch();

// 1. Screenshots at 1500x1000 (3:2, as Devpost suggests), sharp at 2x.
{
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 });
  await routes(context);
  const page = await context.newPage();
  await page.goto(SITE, { waitUntil: "networkidle" });
  await waitForBoard(page);
  await page.screenshot({ path: `${OUT}/1-status-board.png` });
  await page.selectOption("#diag-service", "anthropic");
  await page.fill("#diag-code", "529");
  await page.fill("#diag-text", "Overloaded");
  await page.click("#diag-form button[type=submit]");
  await page.waitForSelector("#diagnosis:not([hidden])");
  await page.locator("#diag-heading").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/2-who-broke-it.png` });
  await page.locator("#connect-heading").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/4-callable-by-any-agent-site.png` });
  await page.screenshot({ path: `${OUT}/0-full-page.png`, fullPage: true });
  await context.close();
}

// 2. The recording. Times in comments are where each section should land.
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: `${OUT}/raw`, size: { width: 1920, height: 1080 } },
});
await routes(context);
await context.addInitScript(OVERLAY, { replay: !LLM_KEY });
const page = await context.newPage();
const t0 = Date.now();
const d = new Director(page, t0);
await page.goto(SITE, { waitUntil: "domcontentloaded" });
await waitForBoard(page);
await page.mouse.move(960, 540);
const startedAt = d.now();

// Hook (0:00-0:14)
await d.caption("Your agent's call failed. Is the provider down, or is it you?", "Upstream: an open agentic website that answers it, for people and for other agents");
await d.wait(6500);

// Status board (0:14-0:30)
await d.caption("Live status of the AI providers and hosts agent sites run on", "Read in your browser from each provider's own public status page");
await d.scrollTo("#board-heading", 30, 1200);
await d.wait(3500);
await d.click("#refresh");
await d.wait(4500);
await d.caption("Every card says live or snapshot, and when", "A CI job saves all statuses every 15 minutes as the fallback");
await d.moveTo("#board li:nth-child(2)");
await d.wait(4500);

// Who broke it? (0:30-0:58)
await d.scrollTo("#diag-heading", 40, 1100);
await d.caption("Who broke it? Code decides the verdict", "Status code + error words + the provider's live status. No AI, no key");
await page.selectOption("#diag-service", "anthropic");
await d.type("#diag-code", "529", 140);
await d.type("#diag-text", "Overloaded", 90);
await d.click("#diag-form button[type=submit]");
await page.waitForSelector("#diagnosis:not([hidden])");
await d.wait(6000);
await d.caption("Same form, different failure: a 401 is your key, not an outage", "Eight verdicts, each one pinned by a unit test");
await page.selectOption("#diag-service", "openai");
await d.type("#diag-code", "401", 140);
await d.type("#diag-text", "Incorrect API key provided", 55);
await d.click("#diag-form button[type=submit]");
await d.wait(6000);

// Ask Upstream (0:58-1:28)
await d.scrollTo("#assistant-heading", 20, 1200);
await d.caption("Ask Upstream: an agent network running in your browser", "Open Agentic Web runtime. Bring your own key: Otari, OpenRouter, Google, Groq...");
await d.wait(2500);
await page.locator("#ns-key").scrollIntoViewIfNeeded();
await d.wait(600);
const routerFromKey = LLM_KEY ? LLM_KEY : "otk_demo_recording_key_0000000000";
await d.type("#ns-key", routerFromKey, 18);
if (LLM_MODEL || LLM_ROUTER) {
  await page.evaluate(([router, model]) => {
    const adv = document.querySelector(".ns-settings-advanced");
    if (adv) adv.open = true;
    const r = document.querySelector("#ns-router");
    const m = document.querySelector("#ns-model");
    if (r && router) { r.value = router; r.dispatchEvent(new Event("input", { bubbles: true })); }
    if (m && model) { m.value = model; m.dispatchEvent(new Event("input", { bubbles: true })); }
  }, [LLM_ROUTER, LLM_MODEL]);
}
await d.click("#ns-apply");

await d.wait(1500);
await d.caption("");
await d.scrollTo("#ns-input", 560, 900);
await d.type("#ns-input", QUESTION, 35);
await d.click("#ns-send");
await d.caption("The agent calls the site's own action: website_diagnose_error", "The verdict comes from code. The model only explains it", true);
await page.waitForFunction(() => document.querySelectorAll("#ns-msgs .ns-msg.bot").length >= 2, null, { timeout: 60000 }).catch(() => {});
await page.waitForFunction(() => document.querySelector(".ns-inputbar")?.dataset.turnActive !== "true", null, { timeout: 60000 }).catch(() => {});
await d.scrollTo("#ns-msgs .ns-msg.user", 240, 700);
await d.wait(6500);
await d.scrollTo("#agent-app", 10, 700);
await d.caption("Every step is traced: which agent, which tool, which origin", "Developer view: the network, its website tools and the execution log");
await d.click("#ns-devtoggle");
await d.wait(6000);
await page.screenshot({ path: `${OUT}/3-ask-upstream.png` });
await d.click("#ns-devtoggle");

// Callable by any agent site (1:28-1:45)
await d.scrollTo("#connect-heading", 40, 1300);
await d.caption("Any agentic website can call Upstream: two lines", "Its action bridge shares three read-only actions with every origin", true);
await d.wait(6500);
await d.caption("Public, conforming files: manifest, network JSON, links, snapshot", "Validated by the spec's own build_network and check_partner scripts in CI", true);
await d.moveTo('a[href="upstream_status.network.json"]');
await d.wait(5000);
await d.caption("");
await d.wait(800);
const endedAt = d.now();

await context.close();
await writeFile(`${OUT}/timeline.json`, JSON.stringify({ site: SITE, model: LLM_KEY ? "real" : "replay", startedAt, endedAt, timeline: d.timeline }, null, 2));
await browser.close();
console.log(`Recorded ${SITE}: usable footage ${startedAt.toFixed(1)}s to ${endedAt.toFixed(1)}s (${(endedAt - startedAt).toFixed(1)}s).`);
