// Keyless mode's stand-in model: routing from the visitor's words to Upstream's tools,
// and answers built only from tool results.
import test from "node:test";
import assert from "node:assert/strict";
import { KeylessModel } from "../js/keyless-model.js";

const TOOLS = ["website_get_status_board", "website_check_service", "website_diagnose_error", "render_cruse"]
  .map((name) => ({ type: "function", function: { name } }));
const ask = (text) => KeylessModel.reply({ messages: [{ role: "system", content: "x" }, { role: "user", content: text }], tools: TOOLS });

test("routes each sample question to the right tool", () => {
  assert.equal(ask("Is anything down right now?").toolCall.name, "website_get_status_board");
  assert.deepEqual(ask("Is Anthropic having an outage?").toolCall, { name: "website_check_service", arguments: { service: "anthropic" } });
  const diag = ask("My call to Anthropic failed with HTTP 529 Overloaded. Is it them or me?").toolCall;
  assert.equal(diag.name, "website_diagnose_error");
  assert.equal(diag.arguments.service, "anthropic");
  assert.equal(diag.arguments.http_status, 529);
  assert.match(diag.arguments.error_text, /Overloaded/);
  assert.equal(ask("OpenAI answered 401 Incorrect API key. What's wrong?").toolCall.arguments.http_status, 401);
});

test("refuses what Upstream cannot do, without calling a tool", () => {
  const reply = ask("Can you restart OpenAI's servers for me?");
  assert.equal(reply.toolCall, null);
  assert.match(reply.content, /can't do that/);
  assert.match(reply.content, /status\.openai\.com/);
});

test("asks for the service when a failure names none", () => {
  const reply = ask("I got a 503");
  assert.equal(reply.toolCall, null);
  assert.match(reply.content, /Which service/);
});

test("never passes something that looks like a key to a tool", () => {
  const args = ask("OpenAI 401 with key sk-proj-abcdefghijklmnopqrstuvwxyz123456 invalid").toolCall.arguments;
  assert.doesNotMatch(args.error_text, /sk-proj|abcdefghij/);
});

test("answers only from the tool result", () => {
  const result = {
    ok: true, verdict: "provider_outage", headline: "Anthropic (Claude API) is having an outage right now. It is not you.",
    advice: "Switch provider.", status: { name: "Anthropic (Claude API)", description: "Major Outage", source: "live", checked_at: "2026-12-18T09:00:00Z", status_page: "https://status.claude.com" },
  };
  const reply = KeylessModel.reply({ messages: [{ role: "user", content: "x" }, { role: "tool", content: JSON.stringify({ status: "succeeded", result }) }], tools: TOOLS });
  assert.equal(reply.toolCall, null);
  assert.match(reply.content, /It's them/);
  assert.match(reply.content, /Major Outage \(live, Fri, 18 Dec 2026 09:00:00 UTC\)/);
  const failed = KeylessModel.reply({ messages: [{ role: "tool", content: JSON.stringify({ status: "unknown" }) }], tools: TOOLS });
  assert.match(failed.content, /could not read/);
});

test("speaks the OpenAI streaming format", () => {
  const sse = KeylessModel.sse(ask("Is anything down?"));
  const chunks = sse.trim().split("\n\n");
  assert.equal(chunks.at(-1), "data: [DONE]");
  const first = JSON.parse(chunks[0].slice(6));
  assert.equal(first.choices[0].delta.tool_calls[0].function.name, "website_get_status_board");
});
