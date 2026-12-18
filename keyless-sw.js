// Keyless mode's service worker. It answers only requests to ./keyless/v1/ (the
// OpenAI-compatible endpoint of js/keyless-model.js), inside the visitor's browser.
// Every other request passes through untouched, and nothing is cached.
import { KEYLESS_MODEL, KeylessModel } from "./js/keyless-model.js";

const BASE = new URL("./keyless/v1/", self.location.href).pathname;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) {
    return;
  }
  event.respondWith(answer(event.request, url.pathname.slice(BASE.length)));
});

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

async function answer(request, route) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  if (route === "models" && request.method === "GET") {
    return new Response(JSON.stringify({ object: "list", data: [{ id: KEYLESS_MODEL, object: "model", owned_by: "upstream" }] }), { headers: HEADERS });
  }
  if (route === "chat/completions" && request.method === "POST") {
    let body = {};
    try {
      body = await request.json();
    } catch (error) {
      return new Response(JSON.stringify({ error: { message: "The request body is not JSON." } }), { status: 400, headers: HEADERS });
    }
    const reply = KeylessModel.reply(body);
    if (body.stream) {
      return new Response(KeylessModel.sse(reply), { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
    }
    return new Response(JSON.stringify(KeylessModel.completion(reply)), { headers: HEADERS });
  }
  return new Response(JSON.stringify({ error: { message: `Keyless mode has no ${request.method} /${route}.` } }), { status: 404, headers: HEADERS });
}
