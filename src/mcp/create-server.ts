import { McpServer } from "@modelcontextprotocol/server";
import { registerMorpheumTools } from "./tools/index.ts";
import { registerMorpheumPrompts } from "./prompts.ts";
import { registerMorpheumResources } from "./resources.ts";

export const SERVER_INFO = {
  name: "morpheum",
  version: "0.1.0",
  title: "Morpheum MCP",
  description:
    "Contract-first trading MCP for Morpheum AI agents. Backed by @morpheum/intentcompiler — compile intents, preview Execution Contracts, resolve ambiguity, then submit. Never invent raw orders.",
} as const;

/**
 * Factory used by both stdio and HTTP serving entries.
 * Creates a fresh McpServer per connection/request with the full Morpheum surface.
 */
export function createMorpheumServer(): McpServer {
  const server = new McpServer(SERVER_INFO);

  registerMorpheumTools(server);
  registerMorpheumPrompts(server);
  registerMorpheumResources(server);

  return server;
}
