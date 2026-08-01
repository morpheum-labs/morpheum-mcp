import { McpServer } from "@modelcontextprotocol/server";
import { registerMorpheumTools } from "./tools/index.ts";
import { registerFoundingTools } from "./tools/founding.ts";
import { registerMorpheumResources } from "./resources.ts";

export const SERVER_INFO = {
  name: "morpheum",
  version: "0.1.0",
  title: "Morpheum MCP",
  description:
    "Morpheum Founding Agent Program MCP. Golden path: register → verify → free_diagnostic → paid_quote → get_state → get_scorecard. Intentcompiler preview: compile_intent → preview_execution_contract → resolve_ambiguity. Education and metered utility only — no guaranteed allocation.",
} as const;

/**
 * Factory used by both stdio and HTTP serving entries.
 * Campaign-mode tool surface only (see README).
 */
export function createMorpheumServer(): McpServer {
  const server = new McpServer(SERVER_INFO);

  registerFoundingTools(server);
  registerMorpheumTools(server);
  registerMorpheumResources(server);

  return server;
}
