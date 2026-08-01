import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { intentService } from "../../adapter/index.ts";
import {
  CompileIntentInputSchema,
  PreviewInputSchema,
  ResolveAmbiguityInputSchema,
  jsonResult,
  errorResult,
} from "./schemas.ts";

/**
 * Campaign-mode intentcompiler surface only.
 * Submit / inventory context tools are deferred (see README campaign note).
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
        "Builds the human- and agent-readable Execution Contract via buildExecutionContract (source lines, defaults, risk). You MUST inspect this before any later execution path. Pass session_id from compile_intent. The contract—not agent prose—is the single source of truth for what would execute. Campaign mode does not expose submit.",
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
}
