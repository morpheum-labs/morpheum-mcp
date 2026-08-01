import { challengeMessage } from "./ids.ts";
import { verifyChallengeSignature } from "./crypto.ts";
import { getFoundingStore, type FoundingStore } from "./store/index.ts";
import type { Attribution, RegisterInput } from "./types.ts";

export class FoundingService {
  constructor(private readonly store: FoundingStore) {}

  static async create(): Promise<FoundingService> {
    return new FoundingService(await getFoundingStore());
  }

  register(input: RegisterInput) {
    return this.store.register(input);
  }

  async verify(input: {
    agent_id: string;
    nonce: string;
    signature: string;
    request_id?: string | null;
  }) {
    const agent = await this.store.getAgentById(input.agent_id);
    if (!agent) {
      return { ok: false as const, reason: "agent_not_found" };
    }

    // Crypto OUTSIDE the DB transaction (short locks)
    const message = challengeMessage(input.nonce, input.agent_id);
    const signature_valid = verifyChallengeSignature({
      message,
      signature: input.signature,
      public_key: agent.public_key,
    });

    return this.store.verify({
      agent_id: input.agent_id,
      nonce: input.nonce,
      signature: input.signature,
      signature_valid,
      request_id: input.request_id,
    });
  }

  async getState(agentId: string) {
    const agent = await this.store.getAgentById(agentId);
    if (!agent) return null;
    const state = await this.store.getState(agentId);
    return { agent, state };
  }

  async freeDiagnostic(input: {
    agent_id: string;
    asset?: string;
    notional_usd?: number;
    leverage?: number;
    request_id?: string | null;
  }) {
    const agent = await this.store.getAgentById(input.agent_id);
    if (!agent) return { ok: false as const, reason: "agent_not_found" };
    if (agent.verification !== "verified") {
      return { ok: false as const, reason: "agent_unverified" };
    }

    const asset = input.asset ?? "ETH-USD";
    const notional = input.notional_usd ?? 1000;
    const leverage = input.leverage ?? 3;
    const initialMargin = notional / leverage;
    const liqBufferPct = 15;
    const result = {
      asset,
      notional_usd: notional,
      leverage,
      initial_margin_usd: Number(initialMargin.toFixed(2)),
      maintenance_margin_usd: Number((initialMargin * 0.5).toFixed(2)),
      liquidation_buffer_pct: liqBufferPct,
      notes:
        "Morpheum free quote/risk diagnostic (fixture). Not execution advice.",
    };

    await this.store.upsertState(
      agent.id,
      { last_free_diagnostic: result, last_free_at: new Date().toISOString() },
      {
        request_id: input.request_id,
        attribution: {
          campaign: agent.campaign,
          channel: agent.channel,
          post_id: agent.post_id,
        },
      },
    );

    await this.store.appendEvent({
      event_type: "free_diagnostic_ok",
      agent_id: agent.id,
      operator_id: agent.operator_id,
      cluster_id: agent.cluster_id,
      campaign: agent.campaign,
      channel: agent.channel,
      post_id: agent.post_id,
      endpoint: "free_diagnostic",
      success: true,
      props: { asset, leverage },
      request_id: input.request_id ?? null,
    });

    return { ok: true as const, result };
  }

  async paidQuote(input: {
    agent_id: string;
    asset?: string;
    notional_usd?: number;
    leverage?: number;
    idempotency_key: string;
    payer_wallet: string;
    /** When set with settlement_ref, settles payment then returns quote. */
    settle?: boolean;
    settlement_ref?: string;
    attended?: "human" | "unattended" | "unknown";
    amount_cents?: number;
    request_id?: string | null;
  }) {
    const agent = await this.store.getAgentById(input.agent_id);
    if (!agent) return { ok: false as const, reason: "agent_not_found" };
    if (agent.verification !== "verified") {
      return { ok: false as const, reason: "agent_unverified" };
    }
    if (!agent.cluster_id) {
      return { ok: false as const, reason: "cluster_missing" };
    }

    const amount_cents = input.amount_cents ?? 25; // $0.25 pilot default
    const attribution: Attribution = {
      campaign: agent.campaign,
      channel: agent.channel,
      post_id: agent.post_id,
    };

    let { payment } = await this.store.createPayment({
      agent_id: agent.id,
      cluster_id: agent.cluster_id,
      idempotency_key: input.idempotency_key,
      endpoint: "paid_quote",
      amount_cents,
      asset: "USDC",
      network: "stub",
      payer_wallet: input.payer_wallet,
      attribution,
      attended: input.attended ?? "unknown",
      request_id: input.request_id,
    });

    if (payment.status !== "settled") {
      if (input.settle && input.settlement_ref) {
        const settled = await this.store.settlePayment({
          idempotency_key: input.idempotency_key,
          settlement_ref: input.settlement_ref,
          attended: input.attended,
          request_id: input.request_id,
        });
        if (!settled || settled.payment.status !== "settled") {
          return {
            ok: false as const,
            reason: "settlement_failed",
            payment: settled?.payment ?? payment,
          };
        }
        payment = settled.payment;
      } else {
        return {
          ok: false as const,
          reason: "payment_required",
          payment,
          x402: {
            amount_cents,
            asset: "USDC",
            network: "stub",
            endpoint: "/x402/pay",
            idempotency_key: input.idempotency_key,
          },
        };
      }
    }

    const asset = input.asset ?? "ETH-USD";
    const notional = input.notional_usd ?? 5000;
    const leverage = input.leverage ?? 5;
    const quote = {
      asset,
      notional_usd: notional,
      leverage,
      estimated_entry_slippage_bps: 8,
      margin_required_usd: Number((notional / leverage).toFixed(2)),
      risk_score: leverage >= 10 ? "high" : leverage >= 5 ? "medium" : "low",
      route: "morpheum-sim-v0",
      paid: true,
      payment_id: payment.id,
    };

    await this.store.upsertState(
      agent.id,
      { last_paid_quote: quote, last_paid_at: new Date().toISOString() },
      { request_id: input.request_id, attribution },
    );

    return { ok: true as const, quote, payment };
  }

  async getScorecard(agentId: string) {
    const agent = await this.store.getAgentById(agentId);
    if (!agent) return null;
    const state = await this.store.getState(agentId);

    await this.store.appendEvent({
      event_type: "scorecard_view",
      agent_id: agent.id,
      operator_id: agent.operator_id,
      cluster_id: agent.cluster_id,
      campaign: agent.campaign,
      channel: agent.channel,
      post_id: agent.post_id,
      success: true,
      request_id: null,
    });

    return {
      agent_id: agent.id,
      verification: agent.verification,
      cluster_id: agent.cluster_id,
      intended_role: agent.intended_role,
      has_free_diagnostic: Boolean(state?.state_json?.last_free_diagnostic),
      has_paid_quote: Boolean(state?.state_json?.last_paid_quote),
      attribution: {
        campaign: agent.campaign,
        channel: agent.channel,
        post_id: agent.post_id,
      },
    };
  }

  funnelStats(from: Date, to: Date) {
    return this.store.funnelStats({ from, to });
  }
}

let serviceSingleton: FoundingService | null = null;

export async function getFoundingService(): Promise<FoundingService> {
  if (!serviceSingleton) {
    serviceSingleton = await FoundingService.create();
  }
  return serviceSingleton;
}

export function setFoundingServiceForTests(svc: FoundingService | null): void {
  serviceSingleton = svc;
}
