// Saves every watched status page into status/snapshot.json. The scheduled build runs it
// before each deploy, so the site has a fallback, with its time, for any status API a
// browser cannot read directly (no CORS header) or that times out.
// Run: node tools/snapshot.mjs [output path]
import { writeFile } from "node:fs/promises";
import { SERVICES, fetchSummary } from "../js/status-core.js";

const output = process.argv[2] || new URL("../status/snapshot.json", import.meta.url);
const snapshot = { generated_at: new Date().toISOString(), services: {} };
await Promise.all(SERVICES.map(async (service) => {
  try {
    const summary = await fetchSummary(service, fetch);
    snapshot.services[service.id] = { checked_at: new Date().toISOString(), summary };
    console.log(`ok   ${service.id}: ${summary?.status?.description}`);
  } catch (error) {
    console.log(`fail ${service.id}: ${error.message}`);
  }
}));
await writeFile(output, `${JSON.stringify(snapshot)}\n`);
console.log(`Saved ${Object.keys(snapshot.services).length}/${SERVICES.length} services.`);
