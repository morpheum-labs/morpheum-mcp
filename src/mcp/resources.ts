import type { McpServer } from "@modelcontextprotocol/server";
import { intentService } from "../adapter/index.ts";

/**
 * Resources that keep agents inside the Morpheum instruction language.
 */
export function registerMorpheumResources(server: McpServer): void {
  server.registerResource(
    "core-principle",
    "morpheum://core-principle",
    {
      title: "Contract-First Core Principle",
      description: "Behavioral contract every Morpheum agent must follow.",
      mimeType: "text/plain",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/plain",
          text: `You are a trading strategist working with @morpheum/intentcompiler.
You never construct or submit raw low-level order parameters yourself.
Always: compile_intent → preview_execution_contract → resolve_ambiguity if needed → submit_validated_intent.
The Execution Contract is the single source of truth.
Never silently invent size, leverage, stop, or other risk parameters.
On ambiguity, use clarifyOptions choice_ids exactly. Do not guess.`,
        },
      ],
    }),
  );

  server.registerResource(
    "capabilities",
    "morpheum://capabilities",
    {
      title: "Compiler Capabilities",
      description: "Assets, agents, limits from the live Intent Compiler inventory.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(intentService.getCapabilities(), null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "example-intents",
    "morpheum://example-intents",
    {
      title: "Example NL Intents",
      description: "Grammar-friendly phrases the Intent Compiler likes.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(
            {
              examples: [
                "short ETH 5x stop 3400",
                "TWAP long BTC over 4 hours with trailing stop 3%",
                "reduce my ETH long by half",
                "flip my BTC long to short same size with trailing stop 3%",
                "set trailing stop 3% on my ETH short",
                "Long MAEX Alpha with 20% of st1bucket margin at market, take profit at 1%",
              ],
            },
            null,
            2,
          ),
        },
      ],
    }),
  );
}
