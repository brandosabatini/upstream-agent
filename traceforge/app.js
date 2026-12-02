import { analyzeIncident, validateBundle } from "./engine.js";

const $ = (id) => document.getElementById(id);
const COLORS = { deployment:"#b9a2ff", alert:"#ff7f87", log:"#f3bd71", metric:"#8eb8ff", dependency:"#6ee7c2" };
let bundle, analysis, selectedId = null, toastTimer;
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const timeLabel = iso => new Date(iso).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
const dateLabel = iso => new Date(iso).toLocaleDateString([], {day:"2-digit",month:"short",year:"numeric"});
function toast(message){$("toast").textContent=message;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2600)}
function currentEvidence(id){return bundle.evidence.find(x=>x.id===id)}
function render(){
  const ev=[...bundle.evidence].sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
  $("case-id").textContent=bundle.incident.id;$("incident-title").textContent=bundle.incident.title;
  $("incident-subtitle").textContent=`${bundle.incident.services?.join(" · ")||"multi-service"} · ${bundle.incident.environment||"unknown environment"}`;
  $("case-range").textContent=ev.length?`${dateLabel(ev[0].timestamp)} · ${timeLabel(ev[0].timestamp)}–${timeLabel(ev.at(-1).timestamp)} UTC`:"No evidence";
  $("metric-evidence").textContent=ev.length;$("metric-window").textContent=analysis.windowMinutes<60?`${analysis.windowMinutes} min`:`${(analysis.windowMinutes/60).toFixed(1)} h`;
  $("metric-clusters").textContent=analysis.clusters.length;$("metric-hypotheses").textContent=analysis.hypotheses.length;$("evidence-count").textContent=`${ev.length} RECORDS`;
  renderTimeline(ev);renderHypotheses();renderGraph();renderEvidence();
  if(selectedId&&currentEvidence(selectedId))inspect(selectedId);else $("inspector-content").innerHTML='<div class="empty-state"><span>◎</span><strong>Select an evidence record</strong><p>Inspect original payload, source, timestamp and the reasoning that references it.</p></div>';
}
function renderTimeline(ev){
  $("timeline").innerHTML=ev.map(e=>`<div class="time-item ${e.id===selectedId?"selected":""}" style="--node-color:${COLORS[e.type]||"#9aabba"}" data-id="${escapeHTML(e.id)}" tabindex="0" role="button"><div class="time-row"><time>${timeLabel(e.timestamp)}</time><span class="time-type">${escapeHTML(e.type)}</span></div><strong>${escapeHTML(e.summary)}</strong><small>${escapeHTML(e.service)} · ${escapeHTML(e.source)}</small></div>`).join("");
  $("timeline").querySelectorAll(".time-item").forEach(el=>{el.addEventListener("click",()=>inspect(el.dataset.id));el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();inspect(el.dataset.id)}})});
}
function renderHypotheses(){
  $("hypotheses").innerHTML=analysis.hypotheses.map((h,i)=>`<div class="hypothesis"><div class="hyp-top"><strong>${i+1}. ${escapeHTML(h.title)}</strong><span class="score">${h.score}/100</span></div><div class="scorebar"><i style="width:${h.score}%"></i></div><p>${escapeHTML(h.explanation)}</p><p><b>Counter-evidence:</b> ${escapeHTML(h.counterEvidence||"No direct contradiction observed; further validation required.")}</p><div class="hyp-links">${h.evidenceIds.map(id=>`<button class="evidence-link" data-id="${escapeHTML(id)}">${escapeHTML(id)}</button>`).join("")}</div></div>`).join("");
  $("hypotheses").querySelectorAll("[data-id]").forEach(b=>b.addEventListener("click",()=>inspect(b.dataset.id)));
}
function renderGraph(){
  const nodes=analysis.graph.nodes,edges=analysis.graph.edges,positions=new Map();
  // Four-column grid: all 16 demo evidence nodes remain visible without overlap.
  const columns=4,xs=[120,360,600,840],rowGap=112,top=64;
  nodes.forEach((n,i)=>positions.set(n.id,{x:xs[i%columns],y:top+Math.floor(i/columns)*rowGap}));
  let svg="";
  edges.forEach(e=>{const a=positions.get(e.from),b=positions.get(e.to);if(a&&b)svg+=`<line class="graph-edge" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`});
  nodes.forEach(n=>{const p=positions.get(n.id),ev=currentEvidence(n.id);if(!p||!ev)return;const service=ev.service.replace(/-api$/,"");svg+=`<g class="graph-node" data-id="${escapeHTML(n.id)}" tabindex="0" role="button"><circle cx="${p.x}" cy="${p.y}" r="19" fill="${COLORS[ev.type]||"#6ee7c2"}" fill-opacity=".2" stroke="${COLORS[ev.type]||"#6ee7c2"}"/><text x="${p.x}" y="${p.y+3}">${escapeHTML(n.id.replace("EV-",""))}</text><text x="${p.x}" y="${p.y+34}" style="font-size:9px">${escapeHTML(service)}</text></g>`});
  $("graph").setAttribute("viewBox","0 0 960 455");
  $("graph").innerHTML=svg||'<text x="30" y="40" fill="#9fb1bf">Not enough evidence for a relationship map.</text>';
  $("graph").querySelectorAll("[data-id]").forEach(n=>{n.addEventListener("click",()=>inspect(n.dataset.id));n.addEventListener("keydown",e=>{if(e.key==="Enter")inspect(n.dataset.id)})});
}
function renderEvidence(){
  const q=$("search").value.toLowerCase(),type=$("type-filter").value;
  const ev=[...bundle.evidence].filter(e=>(type==="all"||e.type===type)&&[e.id,e.summary,e.service,e.source].join(" ").toLowerCase().includes(q)).sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp));
  $("evidence-list").innerHTML=ev.map(e=>`<button class="evidence-row ${selectedId===e.id?"active":""}" data-id="${escapeHTML(e.id)}"><i class="type-mark" style="background:${COLORS[e.type]||"#9aabba"}"></i><span class="evidence-main"><strong>${escapeHTML(e.summary)}</strong><small>${escapeHTML(e.service)} · ${timeLabel(e.timestamp)}</small></span><span class="evidence-id">${escapeHTML(e.id)}</span></button>`).join("")||'<p class="panel-intro">No evidence matches these filters.</p>';
  $("evidence-list").querySelectorAll("[data-id]").forEach(b=>b.addEventListener("click",()=>inspect(b.dataset.id)));
}
function inspect(id){
  const e=currentEvidence(id);if(!e)return;selectedId=id;
  const refs=analysis.hypotheses.filter(h=>h.evidenceIds.includes(id));
  $("inspector-content").innerHTML=`<span class="inspect-id">${escapeHTML(e.id)} / ${escapeHTML(e.type.toUpperCase())}</span><h3 class="inspect-title">${escapeHTML(e.summary)}</h3><div class="inspect-meta">Timestamp: ${escapeHTML(e.timestamp)}<br>Service: ${escapeHTML(e.service)}<br>Source: ${escapeHTML(e.source)}</div><pre class="inspect-payload">${escapeHTML(JSON.stringify(e.payload,null,2))}</pre><div class="reason-block"><strong>Reasoning references</strong>${refs.length?refs.map(h=>`<p><b>${escapeHTML(h.title)}</b><br>${escapeHTML(h.explanation)}</p>`).join(""):"<p>No current hypothesis explicitly references this record. It remains available as raw evidence.</p>"}</div>`;
  $("timeline").querySelectorAll(".time-item").forEach(x=>x.classList.toggle("selected",x.dataset.id===id));$("evidence-list").querySelectorAll(".evidence-row").forEach(x=>x.classList.toggle("active",x.dataset.id===id));
}
function setBundle(data){const result=validateBundle(data);if(!result.valid)throw new Error(result.errors.join("; "));bundle=structuredClone(data);analysis=analyzeIncident(bundle);selectedId=null;render()}
function makeReport(){
  const lines=[`# Incident report: ${bundle.incident.title}`,"",`- Case: ${bundle.incident.id}`,`- Environment: ${bundle.incident.environment||"unspecified"}`,`- Severity: ${bundle.incident.severity||"unspecified"}`,`- Evidence records: ${bundle.evidence.length}`,"","> Scores are heuristic investigation priorities, not probabilities. Correlation is not proof of causation.","","## Ranked hypotheses"];
  analysis.hypotheses.forEach((h,i)=>lines.push(`### ${i+1}. ${h.title} — ${h.score}/100`,h.explanation,`Counter-evidence: ${h.counterEvidence||"No direct contradiction observed."}`,`Evidence: ${h.evidenceIds.join(", ")}`,""));
  lines.push("## Evidence register");[...bundle.evidence].sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)).forEach(e=>lines.push(`- **${e.id}** ${e.timestamp} · ${e.type} · ${e.service}: ${e.summary}`));
  lines.push("","## Limitations","This report is generated by deterministic heuristics over the supplied evidence bundle. Missing telemetry, clock skew, incomplete service maps and unobserved events may change the interpretation. Validate hypotheses before taking operational action.");
  return lines.join("\n");
}
$("export").addEventListener("click",()=>{const blob=new Blob([makeReport()],{type:"text/markdown"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=`${bundle.incident.id.toLowerCase()}-traceforge-report.md`;a.click();URL.revokeObjectURL(url);toast("Incident report exported")});
$("reset").addEventListener("click",loadDemo);$("search").addEventListener("input",renderEvidence);$("type-filter").addEventListener("change",renderEvidence);
$("file-input").addEventListener("change",async e=>{const f=e.target.files?.[0];if(!f)return;try{setBundle(JSON.parse(await f.text()));toast("Evidence bundle loaded")}catch(err){toast(`Import failed: ${err.message}`)}finally{e.target.value=""}});
async function loadDemo(){try{const r=await fetch("./fixtures/demo-incident.json");if(!r.ok)throw new Error("Could not load fixture");setBundle(await r.json())}catch(e){toast(e.message)}}
loadDemo();
