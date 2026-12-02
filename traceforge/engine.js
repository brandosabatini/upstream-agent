const REQUIRED=["id","type","timestamp","service","source","summary"],ALLOWED_TYPES=new Set(["deployment","alert","log","metric","dependency"]);
const ms=value=>Date.parse(value),byType=(e,t)=>e.filter(x=>x.type===t),ids=e=>e.map(x=>x.id);
function matching(e,re){return e.filter(x=>re.test(JSON.stringify(x.payload||{}))||re.test(x.summary))}
function near(a,b,minutes=10){return Math.abs(ms(a.timestamp)-ms(b.timestamp))<=minutes*60e3}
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
 const poolLogs=pool.filter(x=>x.type==="log"),poolMetrics=pool.filter(x=>x.type==="metric");
 const dbPressure=poolMetrics.filter(x=>/db_connections|connection utilization/i.test(JSON.stringify(x.payload))||/connections increased|utilization/i.test(x.summary));
 const checkoutLatency=latency.filter(x=>x.service==="checkout-api");
 if(changes.length&&poolLogs.length&&dbPressure.length){
   const evidence=[...changes,...dbPressure,...poolLogs,...checkoutLatency.filter(x=>near(x, poolLogs[0],10))];
   hypotheses.push({id:"H-POOL",title:"Database connection-pool saturation after deployment",score:Math.min(96,50+Math.min(15,dbPressure.length*5)+Math.min(15,poolLogs.length*7)+Math.min(10,checkoutLatency.length*3)+(rollback.length?6:0)),explanation:"A configuration-changing deployment is followed by database connection pressure and explicit connection-acquisition timeout logs. Checkout latency rises in the same window. This is a strong, testable explanation for the observed failure sequence, but time order alone does not establish that the deployment was the sole cause.",counterEvidence:stable.length?stable.map(x=>x.service+" remained stable").join("; "):"No direct counter-signal captured in this evidence bundle.",evidenceIds:ids([...new Map(evidence.map(x=>[x.id,x])).values()])});
 }
 const queueLogs=logs.filter(x=>/queue|backlog/i.test(x.summary+" "+JSON.stringify(x.payload)));
 if(alerts.length&&queueLogs.length){
   hypotheses.push({id:"H-DEPENDENCY",title:"Downstream queue amplification",score:Math.min(82,40+Math.min(15,alerts.length*6)+Math.min(15,queueLogs.length*10)),explanation:"Queue-depth evidence and a corresponding alert are present after the checkout-side degradation. This is consistent with downstream amplification or delayed work, not necessarily the initiating fault.",counterEvidence:"The bundle lacks distributed traces or independent payment-service resource metrics sufficient to establish directionality.",evidenceIds:ids([...queueLogs,...alerts.filter(x=>x.service==="payments-api")])});
 }
 if(stable.length)hypotheses.push({id:"H-SCOPE",title:"Observed impact appears service-local, not fleet-wide",score:Math.min(75,42+stable.length*10),explanation:"An adjacent service reports stable latency during the incident window. This narrows the observed blast radius, but telemetry may not cover all services, regions or request paths.",counterEvidence:"Only a small number of stable-service samples are present; absence of evidence is not evidence of absence.",evidenceIds:ids(stable)});
 if(rollback.length&&recovery.length)hypotheses.push({id:"H-ROLLBACK",title:"Rollback temporally precedes recovery",score:Math.min(90,52+rollback.length*10+recovery.length*8),explanation:"A rollback is followed by database connection counts and checkout latency moving toward baseline. This supports rollback as an effective mitigation. It does not isolate which configuration change caused the failure.",counterEvidence:"No controlled comparison, staged rollout or counterfactual run is available.",evidenceIds:ids([...rollback,...recovery])});
 hypotheses.sort((a,b)=>b.score-a.score);
 // Relationship edges only express explicit dependency records or close-in-time observations on the same service.
 const edgeSet=new Set(),edges=[],addEdge=(a,b,kind)=>{if(!a||!b||a===b)return;const key=[a,b].sort().join("|");if(!edgeSet.has(key)){edgeSet.add(key);edges.push({from:a,to:b,kind})}};
 const byService=new Map();for(const e of ev){const list=byService.get(e.service)||[];list.push(e);byService.set(e.service,list)}
 for(const list of byService.values())for(let i=1;i<list.length;i++)if(ms(list[i].timestamp)-ms(list[i-1].timestamp)<=5*60e3)addEdge(list[i-1].id,list[i].id,"same-service temporal proximity");
 deps.forEach(d=>{const from=d.payload?.from,to=d.payload?.to;const left=ev.filter(x=>x.service===from&&x.id!==d.id),right=ev.filter(x=>x.service===to&&x.id!==d.id);for(const a of left)for(const b of right)if(near(a,b,10)){addEdge(a.id,b.id,"declared service dependency; temporal proximity");break}});
 return{windowMinutes:Math.max(0,Math.round((last-first)/60000)),clusters:edges,hypotheses,graph:{nodes:ev.map(e=>({id:e.id,type:e.type,service:e.service})),edges},counts:{deployment:deployments.length,alert:alerts.length,log:logs.length,metric:metrics.length,dependency:deps.length}};
}
