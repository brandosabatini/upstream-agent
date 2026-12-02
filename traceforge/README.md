# TRACEFORGE
## Evidence-first incident reconstruction

TRACEFORGE is a browser-based incident forensics laboratory. It converts a structured evidence bundle into a time-correlated incident narrative, an evidence relationship map, and ranked root-cause hypotheses.

**Correlation is not causation.** Observations, deterministic correlations, hypotheses, contradictions, and unknowns are kept separate. Every conclusion links to evidence IDs.

![TRACEFORGE cover](docs/images/traceforge-cover.svg)

## Product preview

![TRACEFORGE interface preview](docs/images/ui-preview.svg)

## Architecture

![TRACEFORGE architecture](docs/images/architecture.svg)

## Investigation model

![TRACEFORGE investigation model](docs/images/investigation-model.svg)

## Run locally

No build step, backend, account, API key or external service is required.

```bash
python3 -m http.server 8000
```

Open http://localhost:8000/traceforge/.

## Run tests

Node.js 20 or later:

```bash
npm test
```

## Capabilities

- Import JSON evidence: logs, metric samples, deployments, alerts and service dependencies.
- Validate unique evidence IDs, supported event types and timezone-aware timestamps.
- Build an interactive incident timeline and evidence relationship map.
- Rank transparent hypotheses with supporting evidence and counter-evidence.
- Inspect source payloads and export a reproducible Markdown report.

## Engineering and safety

This is a decision-support tool, not autonomous remediation. It never executes commands or changes infrastructure. Heuristic scores prioritize investigation; they are not calibrated probabilities. All demonstration data is synthetic, and analysis runs locally in the browser.

## Provenance

TRACEFORGE is a standalone prototype created for the Creators AI Winter Challenge. The current implementation is staged under the `traceforge/` directory on a dedicated branch for development. It is not a fork of Upstream or Airlock and does not copy their source code.

## Devpost story

See [DEVPOST-STORY.md](DEVPOST-STORY.md) for the full first-person project story and [docs/images/README.md](docs/images/README.md) for media captions.

## License

MIT.
