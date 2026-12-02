# TRACEFORGE
## Evidence-first incident reconstruction

TRACEFORGE is a browser-based incident forensics laboratory. It converts a structured evidence bundle into a time-correlated incident narrative, an evidence graph, and ranked root-cause hypotheses.

**Correlation is not causation.** Observations, deterministic correlations, hypotheses, contradictions, and unknowns are separate objects. Every conclusion links to evidence IDs.

### Run locally
No build step, backend, account, API key or external service is required.

```bash
python3 -m http.server 8000
```
Open http://localhost:8000/traceforge/.

### Capabilities
- Import JSON evidence: logs, metric samples, deployments, alerts and dependencies.
- Normalize timestamps and correlate evidence across services.
- Build an interactive incident timeline and evidence relationship graph.
- Rank transparent root-cause hypotheses with supporting and contradicting evidence.
- Inspect source payloads and export a reproducible Markdown report.

### Engineering and safety
This is a decision-support tool, not autonomous remediation. It never executes commands or changes infrastructure. Heuristic scores prioritize investigation; they are not calibrated probabilities. All demonstration data is synthetic, and analysis runs locally in the browser.

### Provenance
TRACEFORGE is a new, standalone prototype created for the Creators AI Winter Challenge. It is not a fork of Upstream or Airlock and does not copy their source code.

### License
MIT.
