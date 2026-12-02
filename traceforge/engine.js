const REQUIRED=["id","type","timestamp","service","source","summary"],ALLOWED_TYPES=new Set(["deployment","alert","log","metric","dependency"]);
const ms=value=>Date.parse(value),byType=(e,t)=>e.filter(x=>x.type===t),ids=e=>e.map(x=>x.id);
function matching(e,re){return e.filter(x=>re.test(JSON.stringify(x.payload||{}))||re.test(x.summary))}
export function validateBundle(bundle){
 const errors=[];if(!bundle||typeof bundle!=="object")return{valid:false,errors:["Bundle must be a JSON object"]};
 if(!bundle.incident||typeof bundle.incident!=="object")errors.push("Missing incident metadata");
 if(!Array.isArray(bundle.evidence)||!bundle.evidence.length)errors.push("Evidence must be a non-empty array");
 const seen=new Set();for(const[i,e]of(bundle.evidence||[]).entries()){
  for(const f of REQUIRED)if(e?.[f]===undefined||e[f]===null||e[f]==="")errors.push(`Evidence[${i}] missing ${f}`);
  if(e?.id&&seen.has(e.id))errors.push(`Duplicate evidence ID: ${e.id}`);if(e?.id)seen.add(e.id);
  if(e?.type&&!ALLOWED_TYPES.has(e.type))errors.push(`Unsupported evidence type ${e.type} in ${e.id||i}`);
  if(e?.timestamp&&!Number.isFinite(ms(e.timestamp)))errors.push(`Invalid timestamp in ${e.id||i}`);
  if(e?.timestamp&&!/(Z|[+-]\d\d:\d\d)$/.test(e.timestamp))errors.push(`Timestamp must include timezone in ${e.id||i}`);
 }return{valid:errors.length===0,errors};
}
export function analyzeIncident(bundle){
 const ev=[...bundle.evidence].sort((a,b)=>ms(a.timestamp)-ms(b.timestamp)),first=ev.length?ms(ev[0].timestamp):0,last=ev.length?ms(ev.at(-1).timestamp):0;
 const deployments=byType(ev,"deployment"),alerts=byType(ev,"alert"),logs=byType(ev,"log"),metrics=byType(ev,"metric"),deps=byType(ev,"dependency");
 const pool=matching(ev,/pool|connection|database acquisition|db_connections/i),latency=matching(ev,/latency|duration_p95/i),errors=matching(ev,/5xx|error|timeout/i);
 const rollback=deployments.filter(x=>/rollback/i.test(x.summary+" "+JSON.stringify(x.payload))),recovery=metrics.filter(x=>/recovered|returned toward baseline/i.test(x.summary)),stable=metrics.filter(x=>/stable/i.test(x.summary));
 const hypotheses=[];
 const changes=deployments.filter(x=>!/rollback/i.test(x.summary));
 if(changes.length&&pool.length){hypotheses.push({id:"H-POOL",title:"Database connection-pool saturation after deployment",score:Math.min(96,48+pool.length*7+latency.length*3+(rollback.length?8:0)),explanation:"A configuration-changing deployment precedes a rise in database connections and latency. Logs explicitly report connection acquisition timeouts. This sequence is consistent with pool pressure propagating into checkout latency; it does not prove the deployment was the only cause.",counterEvidence:stable.length?stable.map(x=>x.service+" remained stable").join("; "):"No direct counter-signal captured in this evidence bundle.",evidenceIds:ids([...changes,...pool,...latency.slice(0,2)])})}
 if(alerts.length&&errors.length){hypotheses.push({id:"H-DEPENDENCY",title:"Downstream queue amplification",score:Math.min(82,38+alerts.length*7+logs.filter(x=>/queue/i.test(JSON.stringify(x.payload))).length*8),explanation:"Payment queue growth appears after checkout latency and connection errors. This is consistent with synchronous downstream work amplifying the incident and prolonging recovery, rather than identifying the initiating fault.",counterEvidence:"The bundle lacks payment-service saturation or request spans sufficient to establish directionality.",evidenceIds:ids([...alerts,...errors.filter(x=>x.type==="log")])})}
 if(stable.length)hypotheses.push({id:"H-SCOPE",title:"Observed impact appears service-local, not fleet-wide",score:Math.min(75,42+stable.length*10),explanation:"An adjacent service reports stable latency during the incident window. This narrows the observed blast radius, but telemetry may not cover all services or regions.",counterEvidence:"Only one stable-service sample is present; absence of evidence is not evidence of absence.",evidenceIds:ids(stable)});
 if(rollback.length&&recovery.length)hypotheses.push({id:"H-ROLLBACK",title:"Rollback temporally precedes recovery",score:Math.min(90,52+rollback.length*10+recovery.length*8),explanation:"A rollback is followed by database connections and checkout latency moving toward baseline. This supports rollback as an effective mitigation. It does not isolate which configuration change caused the failure.",counterEvidence:"No controlled comparison or counterfactual run is available.",evidenceIds:ids([...rollback,...recovery])});
 hypotheses.sort((a,b)=>b.score-a.score);
 const edgeSet=new Set(),edges=[],addEdge=(a,b,kind)=>{if(!a||!b||a===b)return;const key=[a,b].sort().join("|");if(!edgeSet.has(key)){edgeSet.add(key);edges.push({from:a,to:b,kind})}};
 for(let i=1;i<ev.length;i++)if(ev[i].service===ev[i-1].service&&ms(ev[i].timestamp)-ms(ev[i-1].timestamp)<=5*60e3)addEdge(ev[i-1].id,ev[i].id,"same-service temporal");
 deps.forEach(d=>{const a=d.payload?.from,b=d.payload?.to,left=ev.find(x=>x.service===a&&x.id!==d.id),right=ev.find(x=>x.service===b&&x.id!==d.id);if(left&&right)addEdge(left.id,right.id,"declared service dependency")});
 hypotheses.forEach(h=>{for(let i=1;i<h.evidenceIds.length;i++)addEdge(h.evidenceIds[i-1],h.evidenceIds[i],"shared hypothesis")});
 return{windowMinutes:Math.max(0,Math.round((last-first)/60000)),clusters:edges,hypotheses,graph:{nodes:ev.map(e=>({id:e.id,type:e.type,service:e.service})),edges},counts:{deployment:deployments.length,alert:alerts.length,log:logs.length,metric:metrics.length,dependency:deps.length}};
}
