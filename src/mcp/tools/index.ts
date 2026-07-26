import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { intentService } from "../../adapter/index.ts";
import {
  CompileIntentInputSchema,
  PreviewInputSchema,
  ResolveAmbiguityInputSchema,
  SubmitInputSchema,
  StatusInputSchema,
  jsonResult,
  errorResult,
} from "./schemas.ts";

/**
 * Register the Morpheum contract-first tool surface.
 * Tools call @morpheum/intentcompiler — never invent raw orders.
 */
export function registerMorpheumTools(server: McpServer): void {
  server.registerTool(
    "get_capabilities",
    {
      title: "Get Capabilities",
      description:
        "Returns supported assets, agents, deploy states and compiler identity (@morpheum/intentcompiler). Call this to stay inside the Morpheum language before composing intents.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => jsonResult(intentService.getCapabilities()),
  );

  server.registerTool(
    "compile_intent",
    {
      title: "Compile Intent",
      description:
        "Turn a natural-language trading idea into a typed IntentBreakdown via @morpheum/intentcompiler (qualify → classify → resolve → clarify). ALWAYS use this before any execution path. Do not invent order objects yourself. Returns session_id, deploy_state (resolve|review|deploy), ambiguities, and breakdown.",
      inputSchema: CompileIntentInputSchema,
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { raw_text } = CompileIntentInputSchema.parse(args);
        return jsonResult(intentService.compile(raw_text));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "preview_execution_contract",
    {
      title: "Preview Execution Contract",
      description:
        "Builds the human- and agent-readable Execution Contract via buildExecutionContract (source lines, defaults, risk). You MUST inspect this before submitting. Pass session_id from compile_intent. The contract—not agent prose—is the single source of truth for what will execute.",
      inputSchema: PreviewInputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { session_id } = PreviewInputSchema.parse(args);
        return jsonResult(intentService.preview(session_id));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "resolve_ambiguity",
    {
      title: "Resolve Ambiguity",
      description:
        "Use when deploy_state is resolve or clarifyOptions are present. Pass session_id and an exact choice_id from the ambiguity object. Applies the ClarifyOption (appendText/setText/rewrite) then recompiles. Never silently invent size, leverage, or stops.",
      inputSchema: ResolveAmbiguityInputSchema,
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { session_id, choice_id } = ResolveAmbiguityInputSchema.parse(args);
        return jsonResult(intentService.resolveAmbiguity(session_id, choice_id));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "submit_validated_intent",
    {
      title: "Submit Validated Intent",
      description:
        "Only call after preview when can_deploy is true and deploy_state is not resolve. Requires contract_id, approval evidence, and idempotency_key. There is no place_order bypass — the Execution Contract is mandatory.",
      inputSchema: SubmitInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const input = SubmitInputSchema.parse(args);
        return jsonResult(intentService.submit(input));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "get_execution_status",
    {
      title: "Get Execution Status",
      description:
        "Returns deterministic status, fills, failures and audit references for a submitted execution.",
      inputSchema: StatusInputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { execution_id } = StatusInputSchema.parse(args);
        return jsonResult(intentService.getStatus(execution_id));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "get_positions",
    {
      title: "Get Positions",
      description: "Read-only: current open positions fed into the Intent Compiler inventory.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      jsonResult({ positions: intentService.getInventory().inventoryPositions ?? [] }),
  );

  server.registerTool(
    "get_balances",
    {
      title: "Get Balances",
      description: "Read-only: stub bucket balance / margin context used for contract sizing.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const inv = intentService.getInventory();
      return jsonResult({
        balances: [
          {
            asset: "USDC",
            amount: inv.bucketBalance ?? 0,
            bucket: inv.bucketLabel ?? null,
          },
        ],
      });
    },
  );

  server.registerTool(
    "get_preferences",
    {
      title: "Get Preferences",
      description:
        "Read-only: default leverage / size pct used when the compiler fills defaults in the Execution Contract.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const inv = intentService.getInventory();
      return jsonResult({
        preferences: {
          default_leverage: inv.defaultLeverage,
          default_size_pct: inv.defaultSizePct,
          margin_mode: inv.marginMode ?? null,
        },
      });
    },
  );

  server.registerTool(
    "get_policy_limits",
    {
      title: "Get Policy Limits",
      description:
        "Read-only: deploy gate policy — submit is denied while deploy_state is resolve or can_deploy is false.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () =>
      jsonResult({
        policy_limits: {
          require_contract: true,
          require_approval_on_review: true,
          no_raw_place_order: true,
          contract_ttl_seconds: intentService.getCapabilities().contract_ttl_seconds,
        },
      }),
  );
}
