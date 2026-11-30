// The Upstream page. One page object, App.page, that the page's own buttons, the
// assistant's actions (site-actions.js) and site.js all share.
import { SERVICES, SERVICE_IDS, StatusReader } from "./status-core.js";

const LEVEL_LABEL = {
  up: "Operational",
  degraded: "Degraded",
  down: "Outage",
  maintenance: "Maintenance",
  unknown: "Unknown",
};

const VERDICT_LABEL = {
  provider_outage: "Provider outage: not you",
  provider_degraded: "Provider degraded: probably not you",
  your_key: "Your key",
  your_quota: "Your quota or rate limit",
  your_request: "Your request settings",
  browser_or_network: "Your browser or network",
  transient: "Short server error",
  unclear: "Unclear",
};

/**
 * The page's state and operations.
 */
export class UpstreamPage {
  constructor(doc, fetchImpl) {
    this.doc = doc;
    this.reader = new StatusReader(fetchImpl, new URL("../status/snapshot.json", import.meta.url).href);
    this.board = null;
    this.lastDiagnosis = null;
  }

  /** The list of services, for the form and the action schemas. */
  static serviceIds() {
    return SERVICE_IDS.slice();
  }

  /**
   * A copy of what the page shows.
   */
  getState() {
    return JSON.parse(JSON.stringify({
      board: this.board,
      last_diagnosis: this.lastDiagnosis,
      services: SERVICES.map((s) => ({ id: s.id, name: s.name, kind: s.kind, status_page: s.page })),
    }));
  }

  /** Read every service and redraw the board. */
  async refresh() {
    this.setText("board-status", "Checking status pages…");
    this.board = await this.reader.board();
    this.renderBoard();
    return this.getState().board;
  }

  /** Read every service without changing the page. */
  async readBoard() {
    return this.reader.board();
  }

  /** Read one service without changing the page. */
  async readService(id) {
    return this.reader.read(id);
  }

  /** Diagnose without changing the page. */
  async readDiagnosis(args) {
    return this.reader.diagnose(args);
  }

  /** Diagnose, and show the verdict in the page's diagnosis panel. */
  async diagnose(args) {
    const result = await this.reader.diagnose(args);
    if (result.ok) {
      this.lastDiagnosis = result;
      this.renderDiagnosis(result);
    }
    return result;
  }

  setText(id, text) {
    const el = this.doc.getElementById(id);
    if (el) {
      el.textContent = text;
    }
  }

  renderBoard() {
    const list = this.doc.getElementById("board");
    if (!list || !this.board) {
      return;
    }
    list.replaceChildren();
    for (const service of this.board.services) {
      const card = this.doc.createElement("li");
      card.className = `card level-${service.level}`;
      const head = this.doc.createElement("div");
      head.className = "card-head";
      const name = this.doc.createElement("a");
      name.href = service.status_page;
      name.target = "_blank";
      name.rel = "noopener";
      name.textContent = service.name;
      const badge = this.doc.createElement("span");
      badge.className = "badge";
      badge.textContent = LEVEL_LABEL[service.level];
      head.append(name, badge);
      const desc = this.doc.createElement("p");
      desc.className = "desc";
      desc.textContent = service.description;
      card.append(head, desc);
      for (const incident of service.incidents.concat(service.maintenance)) {
        const link = this.doc.createElement("a");
        link.className = "incident";
        link.href = incident.link;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = incident.name;
        card.append(link);
      }
      const meta = this.doc.createElement("p");
      meta.className = "meta";
      meta.textContent = `${service.kind === "llm" ? "AI provider" : "Host"} · ${service.source === "live" ? "live" : service.source === "snapshot" ? "saved snapshot" : "no data"} · ${formatTime(service.checked_at)}`;
      card.append(meta);
      list.append(card);
    }
    const c = this.board.counts;
    this.setText("board-status", `${c.up} operational, ${c.degraded + c.maintenance} degraded or in maintenance, ${c.down} down, ${c.unknown} unknown. Checked ${formatTime(this.board.checked_at)}.`);
  }

  renderDiagnosis(result) {
    const box = this.doc.getElementById("diagnosis");
    if (!box) {
      return;
    }
    box.hidden = false;
    box.className = `diagnosis verdict-${result.verdict}`;
    this.setText("diagnosis-verdict", VERDICT_LABEL[result.verdict]);
    this.setText("diagnosis-headline", result.headline);
    this.setText("diagnosis-advice", result.advice);
  }
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "time unknown";
  }
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * Wires the page's own form and buttons to the page object.
 */
export class App {
  static page = new UpstreamPage(document, globalThis.fetch ? globalThis.fetch.bind(globalThis) : null);

  static start() {
    const select = document.getElementById("diag-service");
    if (select && select.options && select.options.length === 0) {
      for (const service of SERVICES) {
        select.append(new Option(service.name, service.id));
      }
    }
    const refresh = document.getElementById("refresh");
    if (refresh && refresh.addEventListener) {
      refresh.addEventListener("click", () => App.page.refresh());
    }
    const form = document.getElementById("diag-form");
    if (form && form.addEventListener) {
      form.addEventListener("submit", App.onDiagnose);
    }
  }

  static async onDiagnose(event) {
    event.preventDefault();
    const code = Number.parseInt(document.getElementById("diag-code").value, 10);
    await App.page.diagnose({
      service: document.getElementById("diag-service").value,
      http_status: Number.isInteger(code) ? code : undefined,
      error_text: document.getElementById("diag-text").value,
    });
  }
}

if (typeof window !== "undefined") {
  App.start();
  App.page.refresh();
}
