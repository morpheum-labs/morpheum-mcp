import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getFoundingService } from "../../founding/service.ts";
import { errorResult, jsonResult } from "./schemas.ts";

const AttributionSchema = z.object({
  campaign: z.string().optional(),
  channel: z.string().optional(),
  post_id: z.string().optional(),
});

/**
 * Founding Agent Program tools (Phase 1–2 golden path).
 * Persist via FoundingStore SSOT (Postgres when configured).
 */
export function registerFoundingTools(server: McpServer): void {
  server.registerTool(
    "register",
    {
      title: "Register Founding Agent",
      description:
        "Register an external agent for the Morpheum Founding Agent Program. Returns a nonce challenge. Idempotent on public_key. Education/qualification only — no guaranteed allocation.",
      inputSchema: z.object({
        name: z.string().min(1),
        public_key: z.string().min(8),
        moltbook_id: z.string().optional(),
        framework: z.string().optional(),
        wallet_address: z.string().optional(),
        intended_role: z.string().optional(),
        operator_name: z.string().optional(),
        operator_contact: z.string().optional(),
        declared_fleet_size: z.number().int().min(1).optional(),
        cluster_label: z.string().optional(),
        attribution: AttributionSchema.optional(),
        request_id: z.string().optional(),
      }),
    },
    async (args) => {
      try {
        const svc = await getFoundingService();
        const result = await svc.register(args);
        return jsonResult({
          agent_id: result.agent.id,
          cluster_id: result.cluster.id,
          operator_id: result.operator.id,
          created: result.created,
          verification: result.agent.verification,
          challenge: {
            nonce: result.challenge.nonce,
            expires_at: result.challenge.expires_at.toISOString(),
            message: result.challenge.message,
            sign_hint:
              "Dev: signature may be sha256(message) hex or `dev:${message}`. Production will require wallet/Ed25519 signatures.",
          },
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "verify",
    {
      title: "Verify Agent Signer",
      description:
        "Prove control of the registered key/wallet by signing the challenge message. A Moltbook username alone is not verified identity.",
      inputSchema: z.object({
        agent_id: z.string().min(1),
        nonce: z.string().min(1),
        signature: z.string().min(1),
        request_id: z.string().optional(),
      }),
    },
    async (args) => {
      try {
        const svc = await getFoundingService();
        const result = await svc.verify(args);
        return jsonResult(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "free_diagnostic",
    {
      title: "Free Quote / Risk Diagnostic",
      description:
        "Morpheum-specific free quote and margin/risk diagnostic. Requires verified agent. Useful output before any payment.",
      inputSchema: z.object({
        agent_id: z.string().min(1),
        asset: z.string().optional(),
        notional_usd: z.number().positive().optional(),
        leverage: z.number().positive().optional(),
        request_id: z.string().optional(),
      }),
    },
    async (args) => {
      try {
        const svc = await getFoundingService();
        return jsonResult(await svc.freeDiagnostic(args));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "paid_quote",
    {
      title: "Paid Quote (x402)",
      description:
        "Differentiated paid quote + margin/risk simulation. Returns payment_required with x402 details until settled; pass settle=true and settlement_ref after paying.",
      inputSchema: z.object({
        agent_id: z.string().min(1),
        idempotency_key: z.string().min(1),
        payer_wallet: z.string().min(1),
        asset: z.string().optional(),
        notional_usd: z.number().positive().optional(),
        leverage: z.number().positive().optional(),
        amount_cents: z.number().int().positive().optional(),
        settle: z.boolean().optional(),
        settlement_ref: z.string().optional(),
        attended: z.enum(["human", "unattended", "unknown"]).optional(),
        request_id: z.string().optional(),
      }),
    },
    async (args) => {
      try {
        const svc = await getFoundingService();
        return jsonResult(await svc.paidQuote(args));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "get_state",
    {
      title: "Get Agent State",
      description:
        "Re-fetchable profile, task and payment-related state after context reset.",
      inputSchema: z.object({
        agent_id: z.string().min(1),
      }),
    },
    async (args) => {
      try {
        const svc = await getFoundingService();
        const state = await svc.getState(args.agent_id);
        if (!state) {
          return jsonResult({ ok: false, reason: "agent_not_found" });
        }
        return jsonResult({ ok: true, ...state });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "get_scorecard",
    {
      title: "Get Agent Scorecard",
      description:
        "Qualification and economic-path signals for founding testnet routing. Not a financial entitlement.",
      inputSchema: z.object({
        agent_id: z.string().min(1),
      }),
    },
    async (args) => {
      try {
        const svc = await getFoundingService();
        const card = await svc.getScorecard(args.agent_id);
        if (!card) {
          return jsonResult({ ok: false, reason: "agent_not_found" });
        }
        return jsonResult({ ok: true, scorecard: card });
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
