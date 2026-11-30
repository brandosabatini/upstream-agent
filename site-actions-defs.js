// Upstream's action definitions: names, inputs and descriptions. No DOM, so both the
// page (site-actions.js) and the action bridge (bridge/bridge-actions.js) import it and
// the page and partner sites see exactly the same tools.
import { SERVICE_IDS } from "./js/status-core.js";

export const SERVICE_ENUM = SERVICE_IDS.slice();

/**
 * The action definitions, shared with bridge/bridge-actions.js so the page and partner
 * sites see the same names, inputs and descriptions.
 */
export class UpstreamActions {
  static boardAction(execute) {
    return {
      name: "get_status_board",
      description: "Read the live status of every watched AI provider (Anthropic, OpenAI, OpenRouter) and host (GitHub Pages, Cloudflare, Vercel, Netlify): level up/degraded/down/maintenance/unknown, open incidents with links, affected components, and whether each came live or from the saved snapshot with its time. Changes nothing. Call it for any 'is anything down' question.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: execute,
    };
  }

  static serviceAction(execute) {
    return {
      name: "check_service",
      description: "Read the live status of one service: level, open incidents with links, affected components, source (live or snapshot) and time. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["service"],
        properties: {
          service: { type: "string", enum: SERVICE_ENUM, description: "The service id. Use github for GitHub Pages, cloudflare for Cloudflare Pages or Workers." },
        },
      },
      execute: execute,
    };
  }

  static diagnoseAction(execute) {
    return {
      name: "diagnose_error",
      description: "Decide who is at fault for one failed call to an AI provider or host: the provider (outage or degraded), the visitor (key, quota, model name, region, browser or network) or a short server error. Code decides from the HTTP status, the error text and the provider's live status; report its verdict, headline and advice as given. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["service"],
        properties: {
          service: { type: "string", enum: SERVICE_ENUM, description: "The service the failed call went to." },
          http_status: { type: "integer", minimum: 100, maximum: 599, description: "The HTTP status code of the failed call, if known." },
          error_text: { type: "string", maxLength: 500, description: "The error message the visitor saw, without any key or personal data." },
        },
      },
      execute: execute,
    };
  }
}

