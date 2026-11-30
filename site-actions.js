// Registers Upstream's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// All three are reads: Upstream never changes anything for the visitor.
import { App } from "./js/app.js";
import { UpstreamActions } from "./site-actions-defs.js";

/**
 * Register every site action with the runtime.
 *
 * :param actions: The runtime registry facade with a register(definition) method.
 */
export function registerActions(actions) {
  actions.register(UpstreamActions.boardAction(() => App.page.readBoard()));
  actions.register(UpstreamActions.serviceAction((args) => App.page.readService(args.service)));
  actions.register(UpstreamActions.diagnoseAction((args) => App.page.readDiagnosis(args)));
}
