// Upstream's status logic. No DOM: the page, its actions, the action bridge (in a frame
// with no page) and the snapshot script in Node all use this one module, so every caller
// gets the same verdict for the same facts.
//
// Code decides, the model only explains: diagnose() returns a fixed verdict from the
// HTTP status and the provider's own published status. The assistant never guesses one.

/**
 * The services Upstream watches. Each publishes an Atlassian Statuspage-compatible
 * /api/v2/summary.json with an Access-Control-Allow-Origin: * header, checked by
 * the build (.github/workflows/pages.yml). "llm" services are the routers agent sites send model calls to;
 * "host" services are where agent sites and their public files live.
 */
export const SERVICES = [
  { id: "anthropic", name: "Anthropic (Claude API)", kind: "llm", page: "https://status.claude.com" },
  { id: "openai", name: "OpenAI API", kind: "llm", page: "https://status.openai.com" },
  { id: "github", name: "GitHub (incl. Pages)", kind: "host", page: "https://www.githubstatus.com" },
  { id: "cloudflare", name: "Cloudflare (incl. Pages, Workers)", kind: "host", page: "https://www.cloudflarestatus.com" },
  { id: "vercel", name: "Vercel", kind: "host", page: "https://www.vercel-status.com" },
  { id: "netlify", name: "Netlify", kind: "host", page: "https://www.netlifystatus.com" },
];

export const SERVICE_IDS = SERVICES.map((service) => service.id);

/** How long one status request may take before Upstream falls back to its snapshot. */
const TIMEOUT_MS = 6000;

/** Statuspage indicator to Upstream level. */
const LEVELS = {
  none: "up",
  minor: "degraded",
  major: "down",
  critical: "down",
  maintenance: "maintenance",
};

/**
 * Find one service by id.
 *
 * :param id: The service id, such as "anthropic".
 * :return: The service entry, or null.
 */
export function findService(id) {
  return SERVICES.find((service) => service.id === id) || null;
}

/**
 * Turn a Statuspage summary.json into the small, stable shape Upstream returns.
 *
 * :param service: The service entry.
 * :param summary: The parsed summary.json.
 * :param source: "live" or "snapshot".
 * :param checkedAt: ISO time the data was read from the provider.
 * :return: The service status.
 */
export function normalize(service, summary, source, checkedAt) {
  const status = summary && summary.status ? summary.status : {};
  const indicator = String(status.indicator || "").toLowerCase();
  const incidents = (Array.isArray(summary?.incidents) ? summary.incidents : [])
    .filter((incident) => incident && incident.status !== "resolved" && incident.status !== "postmortem")
    .slice(0, 5)
    .map((incident) => ({
      name: String(incident.name || "").slice(0, 200),
      impact: String(incident.impact || "none"),
      status: String(incident.status || ""),
      updated_at: String(incident.updated_at || ""),
      link: safeLink(incident.shortlink, service.page),
    }));
  const maintenance = (Array.isArray(summary?.scheduled_maintenances) ? summary.scheduled_maintenances : [])
    .filter((item) => item && item.status === "in_progress")
    .slice(0, 3)
    .map((item) => ({ name: String(item.name || "").slice(0, 200), link: safeLink(item.shortlink, service.page) }));
  const components = (Array.isArray(summary?.components) ? summary.components : [])
    .filter((component) => component && !component.group && component.status && component.status !== "operational")
    .slice(0, 8)
    .map((component) => ({ name: String(component.name || "").slice(0, 120), status: String(component.status) }));
  let level = LEVELS[indicator] || "unknown";
  // Trust the provider's own indicator. An open incident alone can be about another
  // product (such as ChatGPT on OpenAI's page), so it is listed but does not change the
  // level. Only a component the page marks as an outage does.
  if (level === "up" && components.some((c) => c.status === "major_outage" || c.status === "partial_outage")) {
    level = "degraded";
  }
  if (level === "up" && maintenance.length) {
    level = "maintenance";
  }
  return {
    id: service.id,
    name: service.name,
    kind: service.kind,
    level: level,
    description: String(status.description || "No status published"),
    incidents: incidents,
    maintenance: maintenance,
    affected_components: components,
    status_page: service.page,
    source: source,
    checked_at: checkedAt,
  };
}

/**
 * Keep only https links, so a status page can never hand the chat another scheme.
 */
function safeLink(value, fallback) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" ? url.href : fallback;
  } catch (error) {
    return fallback;
  }
}

/**
 * The status of a service Upstream could not read at all.
 */
function unknownStatus(service, reason) {
  return {
    id: service.id,
    name: service.name,
    kind: service.kind,
    level: "unknown",
    description: `Could not read the status page: ${reason}`,
    incidents: [],
    maintenance: [],
    affected_components: [],
    status_page: service.page,
    source: "none",
    checked_at: new Date().toISOString(),
  };
}

/**
 * Read a service's summary.json straight from its status page.
 *
 * :param service: The service entry.
 * :param fetchImpl: fetch, or a stand-in in tests.
 * :return: A promise of the parsed summary.
 * :raises Error: On a network error, timeout, non-200 answer or bad JSON.
 */
export async function fetchSummary(service, fetchImpl) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    const response = await fetchImpl(`${service.page}/api/v2/summary.json`, {
      signal: controller ? controller.signal : undefined,
      credentials: "omit",
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Reads statuses live, and falls back to the snapshot the site's scheduled build saves,
 * for providers whose status API a browser cannot read (CORS) or that time out.
 */
export class StatusReader {
  /**
   * :param fetchImpl: fetch, or a stand-in in tests.
   * :param snapshotUrl: Address of status/snapshot.json, or null for no fallback.
   */
  constructor(fetchImpl, snapshotUrl) {
    this.fetch = fetchImpl;
    this.snapshotUrl = snapshotUrl;
    this.snapshotPromise = null;
  }

  /**
   * Load the snapshot once per reader.
   */
  async snapshot() {
    if (!this.snapshotUrl) {
      return null;
    }
    if (!this.snapshotPromise) {
      this.snapshotPromise = this.fetch(this.snapshotUrl, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
    }
    return this.snapshotPromise;
  }

  /**
   * Read one service: live first, then the snapshot.
   *
   * :param id: The service id.
   * :return: A promise of the service status. Never rejects.
   */
  async read(id) {
    const service = findService(id);
    if (!service) {
      return { ok: false, reason: `Unknown service "${id}". Known: ${SERVICE_IDS.join(", ")}.` };
    }
    try {
      const summary = await fetchSummary(service, this.fetch);
      return normalize(service, summary, "live", new Date().toISOString());
    } catch (liveError) {
      const snapshot = await this.snapshot();
      const saved = snapshot && snapshot.services ? snapshot.services[id] : null;
      if (saved && saved.summary) {
        return normalize(service, saved.summary, "snapshot", String(saved.checked_at || snapshot.generated_at || ""));
      }
      return unknownStatus(service, liveError && liveError.message ? liveError.message : String(liveError));
    }
  }

  /**
   * Read every service in parallel.
   *
   * :return: A promise of the board: every status, plus counts by level.
   */
  async board() {
    const services = await Promise.all(SERVICE_IDS.map((id) => this.read(id)));
    const counts = { up: 0, degraded: 0, down: 0, maintenance: 0, unknown: 0 };
    for (const service of services) {
      counts[service.level] += 1;
    }
    return { checked_at: new Date().toISOString(), counts: counts, services: services };
  }

  /**
   * Diagnose a failed model or hosting call.
   *
   * :param args: { service, http_status?, error_text? }
   * :return: A promise of the verdict, or {ok: false, reason} for bad input.
   */
  async diagnose(args) {
    const service = findService(args.service);
    if (!service) {
      return { ok: false, reason: `Unknown service "${args.service}". Known: ${SERVICE_IDS.join(", ")}.`, field: "service" };
    }
    const status = await this.read(service.id);
    return diagnose(args, status);
  }
}

/**
 * Decide who is most likely at fault for one failed call. Pure function: the same inputs
 * always give the same verdict, so tests can pin every rule.
 *
 * :param args: { service, http_status?, error_text? }
 * :param status: The service status from StatusReader.read().
 * :return: { ok, verdict, headline, advice, retry, status }
 *   verdict is one of: "provider_outage", "provider_degraded", "your_key", "your_quota",
 *   "your_request", "browser_or_network", "transient", "unclear".
 */
export function diagnose(args, status) {
  const code = Number.isInteger(args.http_status) ? args.http_status : 0;
  const text = String(args.error_text || "").slice(0, 500);
  const providerBad = status.level === "down" || status.level === "degraded" || status.level === "maintenance";
  const incident = status.incidents[0] || status.maintenance[0] || null;
  const incidentLine = incident ? ` Open incident: "${incident.name}" (${incident.link}).` : "";
  let verdict = "unclear";
  let headline = "";
  let advice = "";
  let retry = "no";

  if (code === 401 || code === 403 || /invalid.{0,20}(api[ _-]?key|token)|unauthori[sz]ed|incorrect api key/i.test(text)) {
    verdict = "your_key";
    headline = "Your API key was refused. This is not an outage.";
    advice = "Check that the key belongs to this provider, has not been revoked, and is pasted without spaces. Make a new key if unsure.";
  } else if (code === 402 || /insufficient.{0,20}(credit|balance|funds|quota)|billing/i.test(text)) {
    verdict = "your_quota";
    headline = "The account has run out of credit or hit its spending limit.";
    advice = "Add credit or raise the key's spending limit at the provider.";
  } else if (code === 421) {
    verdict = "your_request";
    headline = "The request went to the wrong regional gateway (HTTP 421).";
    advice = "An Otari key that starts with otk_v1_eu_ must use https://eu.api.otari.ai/api/v1, not the default gateway.";
  } else if (code === 404 || code === 400 || code === 422 || /model.{0,40}(not found|does not exist|not available)|invalid model/i.test(text)) {
    verdict = "your_request";
    headline = "The provider refused the request itself: usually a wrong model name or provider URL.";
    advice = "Check the model name and the provider URL in the AI model settings against the provider's model list.";
  } else if (code === 429 || /rate.?limit|too many requests/i.test(text)) {
    verdict = providerBad ? "provider_degraded" : "your_quota";
    headline = providerBad
      ? `Rate limited while ${status.name} reports problems.${incidentLine}`
      : "Rate limited: this key or account sent too many requests.";
    advice = providerBad ? "Wait for the incident to clear, then retry." : "Wait a minute and retry, or raise the key's limits.";
    retry = "after_wait";
  } else if (code >= 500 || code === 0 && /overloaded|bad gateway|service unavailable|timeout|timed out|upstream/i.test(text)) {
    if (status.level === "down") {
      verdict = "provider_outage";
      headline = `${status.name} is having an outage right now. It is not you.${incidentLine}`;
      advice = "Switch to another provider in the AI model settings, or wait for the incident to clear.";
      retry = "after_incident";
    } else if (providerBad) {
      verdict = "provider_degraded";
      headline = `${status.name} reports degraded service. It is probably not you.${incidentLine}`;
      advice = "Retry in a minute with backoff, or switch provider if it keeps failing.";
      retry = "after_wait";
    } else {
      verdict = "transient";
      headline = incident
        ? `${status.name} reports its service as operational, so this is likely a short server-side error. It does list an open incident that may be related.${incidentLine}`
        : `${status.name} reports no incident, so this is likely a short server-side error.`;
      advice = "Retry once after a few seconds. If it repeats for minutes, the status page may not have caught up yet.";
      retry = "now";
    }
  } else if (/failed to fetch|networkerror|cors|load failed|err_/i.test(text)) {
    verdict = providerBad ? "provider_outage" : "browser_or_network";
    headline = providerBad
      ? `The browser could not reach ${status.name}, which reports problems right now.${incidentLine}`
      : "The browser could not reach the provider, and the provider reports no incident.";
    advice = providerBad
      ? "Wait for the incident to clear or switch provider."
      : "Check the connection, ad blockers and VPN. The provider must also allow calls from browsers (CORS): not every provider does.";
    retry = providerBad ? "after_incident" : "after_fix";
  } else if (providerBad) {
    verdict = status.level === "down" ? "provider_outage" : "provider_degraded";
    headline = `${status.name} reports: ${status.description}.${incidentLine}`;
    advice = "This may explain the failure. Retry later or switch provider.";
    retry = "after_wait";
  } else {
    headline = `${status.name} reports no incident, and the error does not match a known cause.`;
    advice = "Share the HTTP status code and error text for a precise answer.";
  }
  return {
    ok: true,
    verdict: verdict,
    headline: headline,
    advice: advice,
    retry: retry,
    input: { service: args.service, http_status: code || null, error_text: text || null },
    status: status,
  };
}
