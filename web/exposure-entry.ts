// Browser entry for the website's exposure check: the same code as `saktum exposure`, run in the page. Nothing leaves
// the browser: the configuration is parsed and assessed locally.
import { parseClientConfig } from "../packages/testkit-core/src/scanconfig.js";
import { assessExposure } from "../packages/testkit-core/src/exposure.js";
export function checkConfig(text: string, client: string) {
  const servers = parseClientConfig(text, client, "pasted configuration");
  let settings: { client: string; file: string; json: unknown }[] = [];
  try { const j = JSON.parse(text) as Record<string, unknown>; if (j && (j.permissions || j.hooks || "enableAllProjectMcpServers" in j)) settings = [{ client: `${client} (settings)`, file: "pasted settings", json: j }]; } catch { /* not JSON */ }
  return assessExposure({ machine: "this browser", servers, settings });
}
(globalThis as unknown as { saktumExposure: unknown }).saktumExposure = { checkConfig };
