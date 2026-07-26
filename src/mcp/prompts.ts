import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const CORE_PRINCIPLE = `You are a trading strategist working with @morpheum/intentcompiler (Morpheum Intent Compiler).
You never construct or submit raw low-level order parameters yourself.
You express goals as clean natural-language intents that match supported grammars.

Always route ideas through the compiler tools (compile_intent → preview_execution_contract → resolve if needed → submit_validated_intent).
The Execution Contract is the single source of truth for what will actually execute.
Never silently invent size, leverage, stop, or other risk parameters — leave them for the compiler + contract, or flag them explicitly.
On ambiguity, use clarifyOptions choice_ids exactly (or stored preferences). Do not guess.`;

const FEW_SHOT = `
Good:
  User: protect downside on my ETH short while staying in the trade
  Agent: emit "set trailing stop 3% on my ETH short" OR corresponding AST
       → preview_execution_contract → submit only after review

Bad (banned):
  Agent invents { "side": "sell", "size": 1.2, "leverage": 8 } and tries to send it directly

Anti-patterns:
  - Emitting raw exchange-style order JSON for new exposure
  - Silently filling size / leverage / stops
  - Treating "sell ETH" as open-short when position context exists
  - Ignoring a resolve or review deploy state
  - Inventing unsupported order types
  - Skipping the Execution Contract
`;

/**
 * Official “Morpheum Trading Agent” prompt template.
 */
export function registerMorpheumPrompts(server: McpServer): void {
  server.registerPrompt(
    "morpheum_trading_agent",
    {
      title: "Morpheum Trading Agent",
      description:
        "Install the contract-first strategist persona. Use this as the system/agent prompt for any host talking to Morpheum MCP.",
      argsSchema: z.object({
        autonomy: z
          .enum(["conservative", "progressive"])
          .optional()
          .describe("Autonomy mode — defaults to conservative"),
      }),
    },
    ({ autonomy }) => {
      const mode = autonomy === "progressive" ? "progressive" : "conservative";
      const autonomyBlock =
        mode === "conservative"
          ? `Autonomy mode: CONSERVATIVE
Always emit NL or light AST → always preview contract → require human or policy approval before submit.`
          : `Autonomy mode: PROGRESSIVE
Emit fuller ASTs when confidence is high; auto-approval only under explicit policy thresholds. Keep the contract-first gate forever.`;

      return {
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text: `${CORE_PRINCIPLE}\n\n${autonomyBlock}\n\n${FEW_SHOT}`,
            },
          },
        ],
      };
    },
  );
}
