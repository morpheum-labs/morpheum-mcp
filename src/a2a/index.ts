import { SERVER_INFO } from "../mcp/create-server.ts";
import { intentService } from "../adapter/index.ts";

/**
 * A2A AgentCard — dynamic discovery document for agent-to-agent protocols.
 */
export function buildAgentCard(baseUrl: string) {
  const caps = intentService.getCapabilities();
  return {
    name: SERVER_INFO.title,
    description: SERVER_INFO.description,
    version: SERVER_INFO.version,
    url: baseUrl,
    protocols: ["mcp", "a2a", "did", "x402"],
    mcp: {
      endpoint: `${baseUrl}/mcp`,
      transport: "streamable-http",
    },
    capabilities: {
      assets: caps.supported_assets,
      agents: caps.agents,
      compiler: caps.compiler,
      deploy_states: caps.deploy_states,
    },
    skills: [
      {
        id: "morpheum-intent",
        name: "Morpheum Intent Compiler",
        description:
          "Compile natural-language trading intents into Execution Contracts via @morpheum/intentcompiler",
        tags: ["trading", "intent", "contract-first"],
      },
    ],
    authentication: {
      schemes: ["oauth2", "none"],
    },
  };
}
