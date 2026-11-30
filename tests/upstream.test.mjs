// Upstream's tests: the verdict rules, the status reader's live/snapshot fallback, the
// actions the page and the bridge register, and one full agent turn through the real
// runtime with a scripted model. No network and no LLM provider.
// Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { runAgent } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubDocument } from "./stub_document.mjs";
import { StubOption } from "./stub_option.mjs";
import { ScriptedModel } from "./scripted_model.mjs";
import { SERVICES, StatusReader, diagnose, normalize } from "../js/status-core.js";

const BASE = "http://localhost:8080";
const NETWORK_NAME = "upstream_status";
const CALL_BUDGET = 16000;

/** Statuspage summaries, keyed by host, that the stand-in fetch serves. */
const SUMMARIES = {};

function summary(indicator, description, incidents = [], components = []) {
  return { status: { indicator, description }, incidents, components, scheduled_maintenances: [] };
}

function setSummaries() {
  for (const service of SERVICES) {
    SUMMARIES[new URL(service.page).host] = summary("none", "All Systems Operational");
  }
  SUMMARIES["www.vercel-status.com"] = summary("major", "Partial System Outage", [
    { name: "Elevated 503s on chat completions", impact: "major", status: "investigating", updated_at: "2026-11-30T20:00:00Z", shortlink: "https://stspg.io/abc" },
  ], [{ name: "API", status: "major_outage" }]);
}

/** A stand-in fetch: serves SUMMARIES, fails hosts in BLOCKED as a browser CORS error would. */
const BLOCKED = new Set();
let SNAPSHOT = null;
async function fakeFetch(url) {
  const parsed = new URL(url);
  if (parsed.pathname.endsWith("/status/snapshot.json")) {
    return SNAPSHOT ? new Response(JSON.stringify(SNAPSHOT), { status: 200 }) : new Response("", { status: 404 });
  }
  if (BLOCKED.has(parsed.host)) {
    throw new TypeError("Failed to fetch");
  }
  const body = SUMMARIES[parsed.host];
  return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("", { status: 404 });
}

setSummaries();
globalThis.fetch = fakeFetch;
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), `${BASE}/`);
globalThis.Option = StubOption;
const { registerActions } = await import("../site-actions.js");
const bridge = await import("../bridge/bridge-actions.js");

function up(name = "Anthropic (Claude API)") {
  return normalize(SERVICES[0], summary("none", "All Systems Operational"), "live", "2026-11-30T20:00:00Z");
}
function down() {
  return normalize(SERVICES[0], summary("major", "Major Outage", [{ name: "API errors", impact: "major", status: "identified", shortlink: "https://stspg.io/x" }]), "live", "2026-11-30T20:00:00Z");
}
function degraded() {
  return normalize(SERVICES[0], summary("minor", "Minor Service Outage"), "live", "2026-11-30T20:00:00Z");
}

test("verdict rules: who is at fault", () => {
  const cases = [
    [{ service: "anthropic", http_status: 401 }, up(), "your_key"],
    [{ service: "anthropic", http_status: 403 }, down(), "your_key"],
    [{ service: "openai", error_text: "Incorrect API key provided" }, up(), "your_key"],
    [{ service: "openai", http_status: 402 }, up(), "your_quota"],
    [{ service: "openai", http_status: 421 }, up(), "your_request"],
    [{ service: "openai", http_status: 404, error_text: "The model gpt-x does not exist" }, up(), "your_request"],
    [{ service: "openai", http_status: 429 }, up(), "your_quota"],
    [{ service: "openai", http_status: 429 }, degraded(), "provider_degraded"],
    [{ service: "anthropic", http_status: 529, error_text: "Overloaded" }, down(), "provider_outage"],
    [{ service: "anthropic", http_status: 503 }, degraded(), "provider_degraded"],
    [{ service: "anthropic", http_status: 500 }, up(), "transient"],
    [{ service: "anthropic", error_text: "Service Unavailable" }, up(), "transient"],
    [{ service: "anthropic", error_text: "TypeError: Failed to fetch" }, up(), "browser_or_network"],
    [{ service: "anthropic", error_text: "TypeError: Failed to fetch" }, down(), "provider_outage"],
    [{ service: "anthropic" }, down(), "provider_outage"],
    [{ service: "anthropic", error_text: "something odd" }, up(), "unclear"],
  ];
  for (const [args, status, expected] of cases) {
    assert.equal(diagnose(args, status).verdict, expected, JSON.stringify(args) + " on " + status.level);
  }
  // An outage verdict carries the incident link from the status page.
  assert.match(diagnose({ service: "anthropic", http_status: 503 }, down()).headline, /https:\/\/stspg\.io\/x/);
});

test("normalize: levels, open incidents only, https links only", () => {
  const s = normalize(SERVICES[0], summary("none", "All Systems Operational", [
    { name: "Old", status: "resolved", shortlink: "https://stspg.io/old" },
    { name: "Open", status: "monitoring", shortlink: "javascript:alert(1)" },
  ]), "live", "t");
  // An open incident alone is listed but does not override the provider's own indicator.
  assert.equal(s.level, "up");
  assert.deepEqual(s.incidents.map((i) => i.name), ["Open"]);
  assert.equal(normalize(SERVICES[0], summary("none", "x", [], [{ name: "API", status: "partial_outage" }]), "live", "t").level, "degraded");
  assert.equal(s.incidents[0].link, SERVICES[0].page);
  assert.equal(normalize(SERVICES[0], summary("critical", "x"), "live", "t").level, "down");
  assert.equal(normalize(SERVICES[0], summary("maintenance", "x"), "live", "t").level, "maintenance");
  assert.equal(normalize(SERVICES[0], {}, "live", "t").level, "unknown");
});

test("reader: live first, then the saved snapshot, then unknown", async () => {
  const reader = () => new StatusReader(fakeFetch, `${BASE}/status/snapshot.json`);
  assert.equal((await reader().read("vercel")).source, "live");
  BLOCKED.add("status.openai.com");
  SNAPSHOT = { generated_at: "2026-11-30T19:45:00Z", services: { openai: { checked_at: "2026-11-30T19:45:00Z", summary: summary("minor", "Degraded Performance") } } };
  const fromSnapshot = await reader().read("openai");
  assert.equal(fromSnapshot.source, "snapshot");
  assert.equal(fromSnapshot.level, "degraded");
  assert.equal(fromSnapshot.checked_at, "2026-11-30T19:45:00Z");
  SNAPSHOT = null;
  const none = await reader().read("openai");
  assert.equal(none.level, "unknown");
  assert.match(none.description, /Failed to fetch/);
  BLOCKED.clear();
  assert.equal((await reader().read("nope")).ok, false);
  const board = await reader().board();
  assert.equal(board.services.length, SERVICES.length);
  assert.equal(board.counts.down, 1);
});

async function pageRegistry() {
  const registry = new ActionRegistry();
  const scope = { base: BASE, network: NETWORK_NAME };
  await registerActions({ register: registry.register.bind(registry, scope) });
  return { registry, scope };
}

test("page actions: the three manifest tools, all local-only reads", async () => {
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const { registry, scope } = await pageRegistry();
  const catalog = registry.catalog(scope);
  assert.deepEqual(catalog.map((e) => e.name).sort(), [...manifest.actions.agentTools].sort());
  for (const entry of catalog) {
    assert.equal(entry.effect, "read");
    assert.equal(entry.availability, "local-only");
  }
});

test("bridge actions: same names, shared with every site, reads only", async () => {
  const definitions = [];
  bridge.registerActions({ register: (d) => definitions.push(d) });
  assert.deepEqual(definitions.map((d) => d.name).sort(), ["check_service", "diagnose_error", "get_status_board"]);
  for (const d of definitions) {
    assert.equal(d.effect, "read");
    assert.equal(d.availability, "bridge");
    assert.deepEqual(d.callerOrigins, ["*"]);
  }
});

test("network: valid, and one agent turn runs diagnose_error through the runtime", async (t) => {
  const config = JSON.parse(await readFile(new URL(`../${NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const network = new AgentNetwork(config, NETWORK_NAME);
  assert.deepEqual(validateNetwork(network).errors, []);
  const { registry } = await pageRegistry();
  const model = new ScriptedModel([
    { tool: "website_diagnose_error", arguments: { service: "vercel", http_status: 503 } },
    { text: "Vercel is having an outage, not you." },
  ]);
  const ctx = {
    network, manifest, actions: registry, baseOrigin: BASE, displayOrigin: new URL(BASE).host,
    trace: new TraceBus(), isTop: true, frontMan: network.findFrontMan(), history: [], llm: model,
    confirmWebsiteActions: async () => true,
  };
  const result = await runAgent(ctx, ctx.frontMan, "My Vercel deploy gave me 503. Is it them?", null, []);
  const receipt = model.toolResults(1)[0];
  assert.equal(receipt.status, "succeeded");
  assert.equal(receipt.result.verdict, "provider_outage");
  assert.match(receipt.result.headline, /stspg\.io\/abc/);
  assert.match(result.text, /outage/);
  const sent = model.calls[0];
  const size = sent.messages[0].content.length + JSON.stringify(sent.tools).length;
  t.diagnostic(`Each model call sends ${size} characters.`);
  assert.ok(size <= CALL_BUDGET);
});
