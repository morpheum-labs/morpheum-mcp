import { challengeMessage } from "./ids.ts";
import { verifyChallengeSignature } from "./crypto.ts";
import { resolveFundingWalletAddress } from "./config.ts";
import { getFoundingStore, type FoundingStore } from "./store/index.ts";
import type { Attribution, RegisterInput } from "./types.ts";

export class FoundingService {
  constructor(
    private readonly store: FoundingStore,
    private readonly fundingWalletAddress?: string,
  ) {}

  static async create(): Promise<FoundingService> {
    return new FoundingService(
      await getFoundingStore(),
      await resolveFundingWalletAddress(),
    );
  }

  /** Payee wallet that receives campaign USDC (from env / cf.yaml). */
  getFundingWalletAddress(): string | undefined {
    return this.fundingWalletAddress;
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

  /**
   * Settle a pending USDC pilot payment via /x402/pay.
   * Validates amount + payer against the pending SSOT row — no client-trusted settle.
   */
  async settleX402Payment(input: {
    idempotency_key: string;
    payer: string;
    amount_cents?: number;
    /** Dollar amount string, e.g. "0.25" → 25 cents. */
    amount?: string;
    attended?: "human" | "unattended" | "unknown";
    request_id?: string | null;
  }) {
    const key = input.idempotency_key?.trim();
    const payer = input.payer?.trim();
    if (!key) {
      return {
        ok: false as const,
        reason: "invalid_params" as const,
        message: "idempotency_key is required",
      };
    }
    if (!payer) {
      return {
        ok: false as const,
        reason: "invalid_params" as const,
        message: "payer is required",
      };
    }

    const amount_cents = resolveAmountCents(input.amount_cents, input.amount);
    if (amount_cents == null) {
      return {
        ok: false as const,
        reason: "invalid_params" as const,
        message: "amount_cents or amount (e.g. \"0.25\") is required",
      };
    }

    const payment = await this.store.getPaymentByIdempotencyKey(key);
    if (!payment) {
      return {
        ok: false as const,
        reason: "payment_not_found" as const,
        message: "No pending payment for this idempotency_key — call paid_quote first",
      };
    }

    if (payment.status === "settled") {
      return {
        ok: true as const,
        settled_now: false,
        payment,
        already_settled: true as const,
      };
    }

    if (payment.status !== "pending") {
      return {
        ok: false as const,
        reason: "invalid_status" as const,
        message: `Payment status is ${payment.status}`,
        payment,
      };
    }

    if (payment.amount_cents !== amount_cents) {
      return {
        ok: false as const,
        reason: "amount_mismatch" as const,
        message: `Expected ${payment.amount_cents} cents USDC, got ${amount_cents}`,
        payment,
      };
    }

    if (payment.payer_wallet.toLowerCase() !== payer.toLowerCase()) {
      return {
        ok: false as const,
        reason: "payer_mismatch" as const,
        message: "payer does not match paid_quote payer_wallet",
        payment,
      };
    }

    const settlement_ref = `x402_${key}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const settled = await this.store.settlePayment({
      idempotency_key: key,
      settlement_ref,
      attended: input.attended ?? payment.attended,
      request_id: input.request_id,
    });

    if (!settled || settled.payment.status !== "settled") {
      return {
        ok: false as const,
        reason: "settlement_failed" as const,
        message: "Failed to settle payment in store",
        payment: settled?.payment ?? payment,
      };
    }

    return {
      ok: true as const,
      settled_now: settled.settled_now,
      payment: settled.payment,
    };
  }

  async paidQuote(input: {
    agent_id: string;
    asset?: string;
    notional_usd?: number;
    leverage?: number;
    idempotency_key: string;
    payer_wallet: string;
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

    const amount_cents = input.amount_cents ?? 25; // $0.25 USDC pilot default
    const attribution: Attribution = {
      campaign: agent.campaign,
      channel: agent.channel,
      post_id: agent.post_id,
    };

    const { payment } = await this.store.createPayment({
      agent_id: agent.id,
      cluster_id: agent.cluster_id,
      idempotency_key: input.idempotency_key,
      endpoint: "paid_quote",
      amount_cents,
      asset: "USDC",
      network: "x402-pilot",
      payer_wallet: input.payer_wallet,
      attribution,
      attended: input.attended ?? "unknown",
      request_id: input.request_id,
    });

    // Re-read: only /x402/pay may settle — never trust client settle flags
    const current =
      (await this.store.getPaymentByIdempotencyKey(input.idempotency_key)) ??
      payment;

    if (current.status !== "settled") {
      const payee = this.fundingWalletAddress;
      if (!payee) {
        return {
          ok: false as const,
          reason: "funding_wallet_unconfigured",
          payment: current,
          message:
            "Set funding_wallet_address in deployprivaate/cf.yaml or FUNDING_WALLET_ADDRESS env",
        };
      }
      return {
        ok: false as const,
        reason: "payment_required",
        payment: current,
        x402: {
          amount_cents: current.amount_cents,
          asset: "USDC",
          network: current.network,
          /** Wallet that receives the funds */
          funding_wallet_address: payee,
          payee,
          endpoint: "/x402/pay",
          method: "POST",
          body: {
            idempotency_key: current.idempotency_key,
            payer: current.payer_wallet,
            amount_cents: current.amount_cents,
            funding_wallet_address: payee,
          },
          next: "Transfer USDC to funding_wallet_address, then POST /x402/pay with body above, then retry paid_quote",
        },
      };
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
      payment_id: current.id,
      settlement_ref: current.settlement_ref,
      asset_paid: "USDC",
      amount_cents: current.amount_cents,
    };

    await this.store.upsertState(
      agent.id,
      { last_paid_quote: quote, last_paid_at: new Date().toISOString() },
      { request_id: input.request_id, attribution },
    );

    return { ok: true as const, quote, payment: current };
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

/** Parse USDC amount as integer cents. */
function resolveAmountCents(
  amount_cents?: number,
  amount?: string,
): number | null {
  if (typeof amount_cents === "number" && Number.isFinite(amount_cents)) {
    const n = Math.round(amount_cents);
    return n > 0 ? n : null;
  }
  if (amount == null || amount === "") return null;
  const dollars = Number(amount);
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  return Math.round(dollars * 100);
}
