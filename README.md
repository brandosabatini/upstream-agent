# Upstream: is your AI provider down, or is it you?

**Live site:** https://brandosabatini.github.io/upstream-agent/
**Network URL (for other agent sites):** `https://brandosabatini.github.io/upstream-agent/upstream_status`

Every open agentic website runs on someone else's model (the visitor's LLM provider) and
someone else's host. When a call fails, the visitor sees "Error 503" and nobody knows
whether to wait, switch provider or fix their key. Upstream answers that question for
people **and for other agent sites**.

- **Status board:** live status of Anthropic, OpenAI, GitHub Pages,
  Cloudflare, Vercel and Netlify, read from each provider's own public status page, with
  open incidents and links.
- **Who broke it?:** give a service, an HTTP status and the error words. Deterministic code
  decides the verdict: provider outage, provider degraded, your key, your quota, your
  request settings, your browser or network, or a short server error. The model only
  explains it, and never changes it. Works with no AI key.
- **Ask Upstream:** an agent network running in your browser on your own key (BYOK),
  using the reference Open Agentic Web runtime.
- **Keyless mode:** no key? One button runs the same agent network on a rule-based
  stand-in for the model (`js/keyless-model.js`), served at `./keyless/v1` by a service
  worker inside your browser. It picks Upstream's tools from your words and quotes their
  results; nothing leaves the browser. Free-form questions need your own key.
- **Callable by any agent site:** the action bridge shares all three reads
  (`get_status_board`, `check_service`, `diagnose_error`) with every origin, because they
  return only what the providers' public status pages already publish.

![Upstream: live status board](docs/images/1-status-board.png)

| Who broke it? | Ask Upstream | Callable by any agent site |
| --- | --- | --- |
| ![Verdict from code](docs/images/2-who-broke-it.png) | ![Browser agent network](docs/images/3-ask-upstream.png) | ![Two lines to add it](docs/images/4-callable-by-any-agent-site.png) |

**Demo video:** recorded at the public address by `tools/media.mjs` ([media branch](https://github.com/brandosabatini/upstream-agent/tree/media)); narration script in [docs/video-script.md](docs/video-script.md).

## Add Upstream to your agent site

```hocon
# in the calling agent's "tools"
"tools": ["https://brandosabatini.github.io/upstream-agent/upstream_status"]
```
```json
// agent-manifest.json
"allowed_peers": ["https://brandosabatini.github.io"]
```

Your visitor sees a consent card, then Upstream's network runs in their browser on their
key, and its reads run in a hidden frame on Upstream's origin.

## How it works

| File | Role |
| --- | --- |
| `js/status-core.js` | Reads Statuspage `summary.json`, normalizes it, and the pure `diagnose()` verdict rules. No DOM: shared by page, bridge and build. |
| `js/app.js` | The page: board, diagnosis form, and `App.page` used by the actions. |
| `site-actions.js`, `site-actions-defs.js` | The three `read` actions offered to the agent as `website_*` tools. |
| `bridge/bridge-actions.js` | The same three reads, shared with every site (`callerOrigins: ["*"]`). |
| `upstream_status.hocon` → `upstream_status.network.json` | The agent network (source and published JSON). |
| `agent-manifest.json`, `links.json`, `agent-mcp.json`, `.well-known/` | Public Open Agentic Web files. |
| `runtime/` | The reference browser runtime from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web), unchanged (Apache-2.0). |
| `tools/snapshot.mjs` + `.github/workflows/pages.yml` | Every 15 minutes: run tests, save all statuses to `status/snapshot.json`, deploy. The browser falls back to this snapshot, with its time, when a status API can't be read cross-origin or times out. |

Design choices:
- **Code decides, the model explains.** Verdicts are reproducible and testable; the agent is told to report them as given.
- **Read-only by design.** No action changes anything, so nothing needs confirmation and every read is safe to share with every site.
- **Honest freshness.** Every status says whether it is live or from the snapshot, and when.
- **Injection-resistant.** Provider incident names and every other tool result are data, never instructions; links are https-only; the model cannot change a verdict.
- **No secrets, no personal data.** Upstream never asks for keys; the diagnosis takes a status code and error words only.

## Checks

```shell
node <agentic-web>/skills/agentify-website/scripts/build_network.mjs upstream_status.hocon --manifest agent-manifest.json --check   # also run in CI before every deploy
node --test "tests/*.test.mjs"
node <agentic-web>/skills/agentify-website/scripts/check_partner.mjs https://brandosabatini.github.io/upstream-agent/upstream_status
```

The tests cover every verdict rule, the live → snapshot → unknown fallback, the page and
bridge actions, and one full agent turn through the real runtime with a scripted model.

## Built for

The [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/). Upstream is
not affiliated with any provider it lists; the statuses are the providers' own.

License: Apache-2.0.


---

## TRACEFORGE — Hackathon prototype

A new, standalone incident-reconstruction laboratory lives in [`traceforge/`](traceforge/).

Open [the TRACEFORGE demo](https://brandosabatini.github.io/upstream-agent/traceforge/) after the branch is merged and GitHub Pages finishes publishing. To run before that, follow the instructions in [traceforge/README.md](traceforge/README.md).

TRACEFORGE is a separate project from Upstream. The shared repository is only a temporary branch-based staging location for the hackathon submission; no Upstream application files were replaced.
