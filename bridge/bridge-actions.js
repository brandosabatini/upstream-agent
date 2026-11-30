// The reads Upstream shares with every other agent site, through its action bridge.
// When another site's assistant calls Upstream's network, the bridge loads this module
// in a hidden frame on Upstream's origin, which has no page. Only the names in the
// manifest's "actions.agentTools" reach a partner's agents.
//
// Every read returns only public facts that the providers' own status pages publish, so
// each is shared with every site ("*"). Nothing here reads or stores visitor data.
import { StatusReader } from "../js/status-core.js";
import { UpstreamActions } from "../site-actions-defs.js";

const EVERY_SITE = ["*"];

function reader() {
  return new StatusReader(globalThis.fetch.bind(globalThis), new URL("../status/snapshot.json", import.meta.url).href);
}

function shared(definition) {
  return { ...definition, availability: "bridge", callerOrigins: EVERY_SITE };
}

/**
 * Register the shared reads.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  actions.register(shared(UpstreamActions.boardAction(() => reader().board())));
  actions.register(shared(UpstreamActions.serviceAction((args) => reader().read(args.service))));
  actions.register(shared(UpstreamActions.diagnoseAction((args) => reader().diagnose(args))));
}
