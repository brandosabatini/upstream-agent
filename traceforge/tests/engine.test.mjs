import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {validateBundle,analyzeIncident} from "../engine.js";
const fixture=JSON.parse(await readFile(new URL("../fixtures/demo-incident.json",import.meta.url),"utf8"));
test("demo bundle passes validation",()=>assert.deepEqual(validateBundle(fixture),{valid:true,errors:[]}));
test("analysis preserves records and returns evidence-linked hypotheses",()=>{const a=analyzeIncident(fixture);assert.equal(a.graph.nodes.length,fixture.evidence.length);assert.ok(a.hypotheses.length>=3);assert.ok(a.hypotheses.every(h=>h.score>=0&&h.score<=100&&h.evidenceIds.every(id=>fixture.evidence.some(e=>e.id===id))))});
test("pool saturation ranks first in the demonstration scenario",()=>assert.match(analyzeIncident(fixture).hypotheses[0].title,/connection-pool/i));
test("duplicate evidence IDs are rejected",()=>{const b=structuredClone(fixture);b.evidence[1].id=b.evidence[0].id;assert.equal(validateBundle(b).valid,false)});
test("timezone-less timestamps are rejected",()=>{const b=structuredClone(fixture);b.evidence[0].timestamp="2026-11-18T14:02:00";assert.ok(validateBundle(b).errors.some(x=>x.includes("timezone")))});
test("unsupported evidence types are rejected",()=>{const b=structuredClone(fixture);b.evidence[0].type="guess";assert.equal(validateBundle(b).valid,false)});
test("empty evidence is rejected",()=>assert.equal(validateBundle({incident:{},evidence:[]}).valid,false));

test("deployment change without explicit pool evidence does not assert pool saturation",()=>{const b=structuredClone(fixture);b.evidence=b.evidence.filter(e=>e.id!=="EV-005"&&e.id!=="EV-012");const a=analyzeIncident(b);assert.ok(!a.hypotheses.some(h=>h.id==="H-POOL"))});
test("relationship graph contains no arbitrary hypothesis-only edges",()=>{const a=analyzeIncident(fixture);assert.ok(a.graph.edges.every(e=>e.kind==="same-service temporal proximity"||e.kind.startsWith("declared service dependency")))});
test("timestamps are timezone-aware and parsed",()=>{const a=analyzeIncident(fixture);assert.equal(a.windowMinutes,23)});
