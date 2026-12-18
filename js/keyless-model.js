// Keyless mode: a small rule-based stand-in for the language model, so anyone can try
// "Ask Upstream" without an API key. It speaks the OpenAI chat-completions protocol, and
// keyless-sw.js serves it at ./keyless/v1 inside the visitor's browser. Nothing leaves
// the browser and no key is involved.
//
// It still runs the published agent network: the runtime sends it the network's
// instructions and tools, it picks one of Upstream's website_* tools from the visitor's
// words, and it turns the tool's result into the answer. It never invents a fact: every
// status, verdict and link in its answer is copied from the tool result. Free-form
// questions need a real model, and it says so.
//
// No DOM: the service worker and the Node tests import it.
import { SERVICES } from "./status-core.js";

export const KEYLESS_MODEL = "upstream-keyless";

/**
 * Words that name each service, in the visitor's message.
 */
const SERVICE_WORDS = {
  anthropic: /\b(anthropic|claude)\b/i,
  openai: /\b(openai|open ai|chatgpt|gpt[-\w.]*)\b/i,
  github: /\b(github|gh pages|github pages)\b/i,
  cloudflare: /\b(cloudflare|workers|cf pages)\b/i,
  vercel: /\bvercel\b/i,
  netlify: /\bnetlify\b/i,
};

const FAILURE_WORDS = /\b(error|errors|failed|fails|failing|failure|overloaded|unauthori[sz]ed|forbidden|invalid|incorrect|quota|rate.?limit|too many requests|timeout|timed out|bad gateway|unavailable|refused|denied|billing|credit|not found|does not exist|cors|failed to fetch)\b/i;
const OUT_OF_SCOPE = /\b(restart|reboot|fix (it|their|the server)|contact|call|email|refund|compensat|cancel|sue|complain|my (bill|usage|account)|delete)\b/i;
const STATUS_WORDS = /\b(down|up|status|outage|outages|incident|incidents|working|broken|anything|everything|operational|degraded|is it (them|me))\b/i;

const LEVEL_WORDS = {
  up: "operational",
  degraded: "degraded",
  down: "down",
  maintenance: "in maintenance",
  unknown: "unknown (could not be read)",
};

const VERDICT_WORDS = {
  provider_outage: "It's them: a provider outage.",
  provider_degraded: "Probably them: the provider reports degraded service.",
  transient: "Not an outage: most likely a short server-side error.",
  your_key: "It's you: the API key was refused.",
  your_quota: "It's you: quota, credit or rate limit.",
  your_request: "It's you: the request settings (model name, provider URL or region).",
  browser_or_network: "It's your browser or network.",
  unclear: "Unclear from the error alone.",
};

export class KeylessModel {
  /**
   * Answer one chat-completions request body.
   *
   * :param body: The parsed request: { model, messages, tools }.
   * :return: { content, toolCall } where toolCall is null or { name, arguments }.
   */
  static reply(body) {
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    const tools = (Array.isArray(body?.tools) ? body.tools : [])
      .map((tool) => tool?.function?.name)
      .filter(Boolean);
    const last = messages[messages.length - 1] || {};
    if (last.role === "tool") {
      return { content: KeylessModel.answer(last.content, messages), toolCall: null };
    }
    const text = KeylessModel.userText(messages);
    return KeylessModel.route(text, tools);
  }

  /**
   * The visitor's latest message, as plain text.
   */
  static userText(messages) {
    const user = [...messages].reverse().find((m) => m?.role === "user");
    if (!user) return "";
    if (typeof user.content === "string") return user.content;
    if (Array.isArray(user.content)) {
      return user.content.map((part) => (typeof part === "string" ? part : part?.text || "")).join(" ");
    }
    return "";
  }

  /**
   * Pick the tool and its arguments from the visitor's words, or answer directly.
   *
   * :param text: The visitor's message.
   * :param tools: The tool names the runtime offered.
   * :return: { content, toolCall }.
   */
  static route(text, tools) {
    const tool = (suffix) => tools.find((name) => name === `website_${suffix}` || name.endsWith(`_${suffix}`) || name === suffix);
    const service = KeylessModel.service(text);
    const codeMatch = text.match(/\b([1-5]\d\d)\b/);
    const code = codeMatch ? Number(codeMatch[1]) : null;
    const failed = code !== null || FAILURE_WORDS.test(text);

    if (OUT_OF_SCOPE.test(text) && !failed) {
      const page = service ? SERVICES.find((s) => s.id === service).page : null;
      return {
        content: "I can't do that: Upstream only reads the providers' public status pages. It can't fix, restart or contact a provider, and it can't see your account, usage or bills."
          + (page ? ` The provider's own status page is ${page}.` : " Ask me whether a service is down, or paste a failed call's status code and error."),
        toolCall: null,
      };
    }
    if (failed && tool("diagnose_error")) {
      if (!service) {
        return {
          content: "Which service did the failed call go to: Anthropic, OpenAI, GitHub, Cloudflare, Vercel or Netlify? Send it with the HTTP status code and the error words, and never your key.",
          toolCall: null,
        };
      }
      const args = { service };
      if (code !== null) args.http_status = code;
      const words = KeylessModel.errorWords(text);
      if (words) args.error_text = words;
      return { content: "", toolCall: { name: tool("diagnose_error"), arguments: args } };
    }
    if (service && tool("check_service")) {
      return { content: "", toolCall: { name: tool("check_service"), arguments: { service } } };
    }
    if ((STATUS_WORDS.test(text) || !text.trim()) && tool("get_status_board")) {
      return { content: "", toolCall: { name: tool("get_status_board"), arguments: {} } };
    }
    return {
      content: "I'm Upstream's keyless assistant, a rule-based stand-in for a language model. I can answer \"Is anything down?\", \"Is OpenAI up?\" or \"Claude gave me 529 Overloaded, is it them or me?\". For free-form questions, add your own key in AI model settings.",
      toolCall: null,
    };
  }

  /**
   * The service the visitor names, as an id, or null.
   */
  static service(text) {
    for (const [id, pattern] of Object.entries(SERVICE_WORDS)) {
      if (pattern.test(text)) return id;
    }
    return null;
  }

  /**
   * The error words from a message, without service names, the code or anything that
   * looks like a key. At most 200 characters.
   */
  static errorWords(text) {
    let words = String(text)
      .replace(/\b(sk|otk|sk-or|sk-ant|AIza|gsk|xai)[-_A-Za-z0-9.]{8,}\b/g, " ")
      .replace(/[A-Za-z0-9_-]{32,}/g, " ");
    for (const pattern of Object.values(SERVICE_WORDS)) {
      words = words.replace(new RegExp(pattern.source, "gi"), " ");
    }
    words = words
      .replace(/\b(http|status|code)\b/gi, " ")
      .replace(/\b[1-5]\d\d\b/g, " ")
      .replace(/\b(is it (them|me)|or me|or them|gave me|i got|got|my call( to)?|what'?s wrong|why)\b/gi, " ")
      .replace(/[?!.,:;"]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return words.slice(0, 200);
  }

  /**
   * Turn a tool result into the answer. Every fact comes from the result.
   *
   * :param content: The tool message content (the runtime's JSON envelope).
   * :return: Markdown text.
   */
  static answer(content) {
    let envelope = {};
    try {
      envelope = JSON.parse(String(content || "{}"));
    } catch (error) {
      return "I could not read the tool's result. Please try again.";
    }
    if (envelope.status && envelope.status !== "succeeded") {
      return "I could not read that just now. The status board above still works without me.";
    }
    const result = envelope.result !== undefined ? envelope.result : envelope;
    if (!result || result.ok === false) {
      return result && result.reason ? `Nothing was checked: ${result.reason}` : "Nothing was checked.";
    }
    if (result.verdict) return KeylessModel.verdictText(result);
    if (Array.isArray(result.services)) return KeylessModel.boardText(result);
    if (result.level) return KeylessModel.serviceText(result);
    return "The tool answered, but not in a shape I know. The status board above has the same data.";
  }

  static when(status) {
    if (!status || !status.checked_at) return "";
    const date = new Date(status.checked_at);
    const time = Number.isNaN(date.getTime()) ? String(status.checked_at) : date.toUTCString().replace(" GMT", " UTC");
    return `${status.source || "live"}, ${time}`;
  }

  static incidentLines(status) {
    const items = [...(status.incidents || []), ...(status.maintenance || [])];
    return items.map((item) => `- ${item.name} (${item.link})`);
  }

  static verdictText(result) {
    const status = result.status || {};
    return [
      `**${VERDICT_WORDS[result.verdict] || "Here is the verdict."}**`,
      "",
      result.headline || "",
      "",
      `**What to do:** ${result.advice || ""}`,
      "",
      `${status.name || "The provider"} status: ${status.description || "unknown"} (${KeylessModel.when(status)}). Status page: ${status.status_page || ""}`,
    ].join("\n");
  }

  static serviceText(status) {
    const lines = [
      `**${status.name}: ${LEVEL_WORDS[status.level] || status.level}.** ${status.description} (${KeylessModel.when(status)}).`,
    ];
    const incidents = KeylessModel.incidentLines(status);
    if (incidents.length) {
      lines.push("", "Open on its status page:", ...incidents);
    }
    lines.push("", `Status page: ${status.status_page}`);
    return lines.join("\n");
  }

  static boardText(board) {
    const services = board.services || [];
    const notUp = services.filter((s) => s.level !== "up");
    const counts = board.counts || {};
    const head = notUp.length
      ? `**${notUp.length} of ${services.length} services ${notUp.length === 1 ? "is" : "are"} not fully operational.**`
      : `**All ${services.length} services are operational.**`;
    const lines = [head, ""];
    for (const status of notUp) {
      lines.push(`- **${status.name}: ${LEVEL_WORDS[status.level] || status.level}.** ${status.description} (${KeylessModel.when(status)}). ${status.status_page}`);
      for (const incident of KeylessModel.incidentLines(status)) lines.push(`  ${incident}`);
    }
    const upNames = services.filter((s) => s.level === "up").map((s) => s.name);
    if (upNames.length && notUp.length) lines.push("", `Operational: ${upNames.join(", ")}.`);
    lines.push("", `Counts: ${counts.up || 0} up, ${counts.degraded || 0} degraded, ${counts.down || 0} down, ${counts.maintenance || 0} in maintenance, ${counts.unknown || 0} unknown.`);
    return lines.join("\n");
  }

  /**
   * The reply as an OpenAI-compatible server-sent event stream.
   *
   * :param reply: { content, toolCall } from reply().
   * :return: The response body text.
   */
  static sse(reply) {
    const chunk = (delta, finish) => `data: ${JSON.stringify({
      id: "keyless",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: KEYLESS_MODEL,
      choices: [{ index: 0, delta, finish_reason: finish }],
    })}\n\n`;
    if (reply.toolCall) {
      return chunk({
        role: "assistant",
        tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: "function", function: { name: reply.toolCall.name, arguments: JSON.stringify(reply.toolCall.arguments) } }],
      }, null) + chunk({}, "tool_calls") + "data: [DONE]\n\n";
    }
    return chunk({ role: "assistant", content: reply.content }, null) + chunk({}, "stop") + "data: [DONE]\n\n";
  }

  /**
   * The reply as one non-streamed chat.completion object.
   */
  static completion(reply) {
    const message = reply.toolCall
      ? { role: "assistant", content: null, tool_calls: [{ id: `call_${Date.now()}`, type: "function", function: { name: reply.toolCall.name, arguments: JSON.stringify(reply.toolCall.arguments) } }] }
      : { role: "assistant", content: reply.content };
    return {
      id: "keyless",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: KEYLESS_MODEL,
      choices: [{ index: 0, message, finish_reason: reply.toolCall ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
  }
}
