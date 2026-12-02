# TRACEFORGE — Devpost project story

## Inspiration

I have spent more than ten years working in IT operations, infrastructure and technical support. Today I work as a Computing Infrastructure Engineer in the CMS Data Acquisition group at CERN. Part of my work is building and operating monitoring infrastructure: Prometheus, Grafana, Grafana Mimir, exporters, service discovery and Puppet-managed systems. Before CERN, I worked in data-centre operations at EUMETSAT, supporting systems involved in weather-satellite data reception and long-term data preservation.

Across these environments, one thing keeps coming back: when something breaks, the information needed to understand it is spread across metrics, logs, alerts, deployments and service dependencies. A dashboard can tell me that latency increased. A log can show a timeout. A deployment record can tell me what changed. The difficult part is putting those signals together in the right order and explaining what they actually prove.

I wanted to explore a practical use of AI around that problem—but I did not want to build another chatbot that simply gives a confident-sounding root cause. I wanted a tool that makes the evidence visible, shows how conclusions were reached and is honest about what is still unknown.

## What it does

TRACEFORGE is a browser-based incident reconstruction laboratory. I can load a structured JSON evidence bundle containing logs, metrics, deployment events, alerts and service-dependency information.

The prototype validates the input, orders the records by timestamp and presents the incident through a timeline, an evidence relationship map and a searchable evidence register. It generates ranked investigation hypotheses using explicit rules. Each hypothesis points back to the evidence records that support it and displays counter-evidence or limitations. I can inspect the original payload behind a record and export a Markdown incident report.

The included scenario is synthetic: a checkout service experiences latency and errors after a database connection-pool change, with database pressure, timeouts, a downstream queue and a later rollback. It is sample data created to demonstrate the workflow; it is not a real CERN or EUMETSAT incident.

## How we built it

I built the prototype with vanilla JavaScript modules, HTML and CSS. The analysis engine is separate from the interface so that the rules can be tested independently. The evidence bundle is JSON, the relationship map is rendered with SVG, and the report is generated as Markdown in the browser. I used AI-assisted development to help iterate on the implementation and documentation, then reviewed the design and kept the runtime analysis rules deterministic and testable. The cover artwork in the submission gallery is AI-generated concept art; the interface preview is a static visual preview based on the implemented design and synthetic data, not a production screenshot.

I deliberately kept the first version local and deterministic: no backend, no external API key and no third-party service is required to run the demonstration. The current engine uses transparent rules to identify time proximity, same-service sequences and declared service dependencies, then creates a small set of evidence-linked hypotheses. The test suite uses Node.js's built-in test runner.

The design follows four separate concepts: **observed facts**, **correlations**, **hypotheses** and **unknowns**. They should never be mixed together. AI can be added as an assistant for summarising or exploring evidence, but it should not be allowed to invent records or turn a correlation into a proven cause.

## Challenges we ran into

The main challenge was avoiding false certainty. It is easy to connect two events because they happened close together; it is much harder to explain what that relationship means. I therefore limited graph edges to explicit dependency metadata or narrowly defined temporal proximity on the same service, and kept the meaning of each relationship visible.

Another challenge was designing a useful evidence format without tying the prototype to one monitoring product. Logs, metrics, deployment events and alerts do not have identical fields, so the prototype uses a small common envelope while preserving each record's original payload for inspection.

The time available for the hackathon also meant making careful scope decisions. I focused on a working, self-contained investigation workflow rather than adding integrations that would be difficult to test properly.

## Accomplishments that we're proud of

I am proud that TRACEFORGE is more than a static concept. It has a working browser interface, a reusable evidence format, input validation, a deterministic analysis engine, an interactive timeline and evidence register, a relationship view, and report export.

I am especially happy with the evidence trail. A judge can follow a hypothesis back to the exact sample records, inspect their payloads and see what the current data cannot establish. The prototype also runs locally without requiring credentials or sending the incident bundle to an external service.

## What we learned

This project reinforced something I have learned from infrastructure operations: good incident response depends on the quality and context of evidence, not on how confident a tool sounds. A useful investigation system should make its assumptions inspectable, preserve source data and show counter-evidence.

I also learned that deterministic analysis and AI do not need to compete. A clear rules-based layer can provide reproducible structure, while an AI layer—introduced carefully—could help an engineer ask questions, summarise evidence and explore alternative explanations. The boundary between the two matters.

## What's next for TRACEFORGE

The next step is to make the evidence ingestion more practical: add adapters for common Prometheus samples, Loki log exports and deployment events, while preserving a vendor-neutral core format. I also want to improve the graph layout for larger incidents, add clock-skew and missing-data warnings, and make the correlation rules configurable and explainable.

After that, I would like to add an optional AI investigation assistant that can propose questions and summarise the evidence, but cannot alter records, hide contradictory signals or claim certainty without support. Longer term, TRACEFORGE could become a lightweight forensic companion for engineers who already use observability tools and need a clearer path from alert to a defensible incident report.

**My goal is simple: help engineers spend less time reconstructing what happened and more time verifying what should happen next.**

---

## Built with

JavaScript · HTML · CSS · SVG · JSON · Node.js test runner · Evidence correlation · Incident response · Observability

## Try it out

- Source repository: https://github.com/brandosabatini/upstream-agent/tree/hackathon/traceforge-prototype/traceforge
- Current implementation is staged under the `traceforge/` directory on a dedicated branch for development. It is being prepared for extraction into a dedicated public repository before final submission.
