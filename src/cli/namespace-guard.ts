/**
 * Shared namespace-existence gate for CLI read verbs (DOGFOOD-039).
 *
 * `query`, `recall`, and `list-keys` used to run their read against ANY
 * explicitly-named namespace and print an empty successful result when the
 * name was a typo (`columns: / rows: 0`, `[]`, `{"keys":[]}` — all exit 0),
 * while `search` and `status` rejected the same name with a not-found error.
 * A typo in --namespace read as "no memories" instead of "wrong namespace".
 *
 * This module is the ONE existence probe behind all three verbs, extracted
 * from the check `statusCommand` already performed inline (DF-2026-9
 * follow-up): a namespace is KNOWN when it is either (a) a key of
 * `config.namespaceMappings`, or (b) an existing directory under the
 * resolved namespaces root (`resolveNamespacesPath()` — the same store the
 * MCP/HTTP layer uses, honoring `config.namespacesPath` and the
 * `DUCKBRAIN_NAMESPACES_PATH` override).
 *
 * The message shape is the one `status` already printed, which names the
 * namespace AND points at `duckbrain namespace list` — the same contract
 * the HTTP read endpoints implement as 404 (GAP-025).
 */

import fs from "node:fs";
import path from "node:path";
import { getConfig, resolveNamespacesPath } from "../config/index";

/**
 * Is `name` a namespace this duckbrain instance knows about — a key of
 * `config.namespaceMappings`, or an existing directory under the resolved
 * namespaces root? Exactly the predicate `status --namespace=<name>` has
 * applied since the DF-2026-9 follow-up.
 */
export function isKnownNamespace(name: string): boolean {
  const config = getConfig();
  if (config.namespaceMappings?.[name] !== undefined) {
    return true;
  }
  const candidate = path.join(resolveNamespacesPath(), name);
  return fs.existsSync(candidate) && fs.statSync(candidate).isDirectory();
}

/**
 * The not-found message shared by every CLI read verb: names the namespace,
 * points at `duckbrain namespace list`. Verbs print it on stderr and exit
 * non-zero — stdout stays machine-parseable (DOGFOOD-032 contract).
 */
export function namespaceNotFoundError(namespace: string): string {
  return (
    `Error: Namespace '${namespace}' does not exist. ` +
    `Run 'duckbrain namespace list' to see available namespaces.`
  );
}

/**
 * Reject an unknown namespace before a CLI read, including resolved defaults.
 * Print the shared diagnostic on stderr and exit non-zero.
 */
export function assertNamespaceExists(namespace: string): void {
  if (isKnownNamespace(namespace)) {
    return;
  }
  console.error(namespaceNotFoundError(namespace));
  process.exit(1);
}
