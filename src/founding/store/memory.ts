import { challengeMessage, newId } from "../ids.ts";
import type {
  AgentRecord,
  AgentStateRecord,
  ClusterRecord,
  EventInsert,
  FunnelStatsRow,
  NonceRecord,
  OperatorRecord,
  PaymentRecord,
  RegisterInput,
  RegisterResult,
  VerifyInput,
} from "../types.ts";
import type { FoundingStore } from "./types.ts";

const NONCE_TTL_MS = 10 * 60 * 1000;

/**
 * In-memory SSOT for tests. Same transactional semantics as Postgres
 * (mutate state + event together under a simple mutex).
 */
export class MemoryFoundingStore implements FoundingStore {
  readonly kind = "memory" as const;

  private operators = new Map<string, OperatorRecord>();
  private clusters = new Map<string, ClusterRecord>();
  private agents = new Map<string, AgentRecord>();
  private agentsByKey = new Map<string, string>();
  private nonces = new Map<string, NonceRecord>();
  private payments = new Map<string, PaymentRecord>();
  private paymentsByIdem = new Map<string, string>();
  private states = new Map<string, AgentStateRecord>();
  private events: Array<EventInsert & { occurred_at: Date }> = [];
  private chain: Promise<unknown> = Promise.resolve();

  private async serial<T>(fn: () => T | Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async migrate(): Promise<void> {}

  async close(): Promise<void> {}

  async getAgentById(id: string): Promise<AgentRecord | null> {
    return this.agents.get(id) ?? null;
  }

  async getAgentByPublicKey(publicKey: string): Promise<AgentRecord | null> {
    const id = this.agentsByKey.get(publicKey);
    return id ? (this.agents.get(id) ?? null) : null;
  }

  async getState(agentId: string): Promise<AgentStateRecord | null> {
    return this.states.get(agentId) ?? null;
  }

  async register(input: RegisterInput): Promise<RegisterResult> {
    return this.serial(() => {
      const existingId = this.agentsByKey.get(input.public_key);
      let agent: AgentRecord;
      let operator: OperatorRecord;
      let cluster: ClusterRecord;
      let created = false;

      if (existingId) {
        agent = this.agents.get(existingId)!;
        operator = this.operators.get(agent.operator_id!)!;
        cluster = this.clusters.get(agent.cluster_id!)!;
      } else {
        created = true;
        const now = new Date();
        operator = {
          id: newId("op"),
          display_name: input.operator_name ?? null,
          contact_ref: input.operator_contact ?? null,
          review_status: "pending",
          created_at: now,
        };
        cluster = {
          id: newId("cl"),
          operator_id: operator.id,
          label: input.cluster_label ?? null,
          declared_size: Math.max(1, input.declared_fleet_size ?? 1),
          review_status: "ok",
          created_at: now,
        };
        agent = {
          id: newId("ag"),
          name: input.name,
          moltbook_id: input.moltbook_id ?? null,
          framework: input.framework ?? null,
          public_key: input.public_key,
          wallet_address: input.wallet_address ?? null,
          intended_role: input.intended_role ?? null,
          verification: "unverified",
          operator_id: operator.id,
          cluster_id: cluster.id,
          campaign: input.attribution?.campaign ?? null,
          channel: input.attribution?.channel ?? null,
          post_id: input.attribution?.post_id ?? null,
          created_at: now,
          verified_at: null,
        };
        this.operators.set(operator.id, operator);
        this.clusters.set(cluster.id, cluster);
        this.agents.set(agent.id, agent);
        this.agentsByKey.set(agent.public_key, agent.id);
        this.states.set(agent.id, {
          agent_id: agent.id,
          state_json: {},
          updated_at: now,
        });
      }

      const nonce = crypto.randomUUID().replace(/-/g, "");
      const nonceRec: NonceRecord = {
        id: newId("nc"),
        agent_id: agent.id,
        nonce,
        expires_at: new Date(Date.now() + NONCE_TTL_MS),
        consumed_at: null,
        created_at: new Date(),
      };
      this.nonces.set(nonce, nonceRec);

      this.events.push({
        event_type: "register",
        agent_id: agent.id,
        operator_id: operator.id,
        cluster_id: cluster.id,
        campaign: agent.campaign,
        channel: agent.channel,
        post_id: agent.post_id,
        success: true,
        props: { created, name: agent.name },
        request_id: input.request_id ?? null,
        occurred_at: new Date(),
      });

      return {
        agent,
        operator,
        cluster,
        created,
        challenge: {
          nonce_id: nonceRec.id,
          nonce,
          expires_at: nonceRec.expires_at,
          message: challengeMessage(nonce, agent.id),
        },
      };
    });
  }

  async verify(input: VerifyInput) {
    return this.serial(() => {
      const agent = this.agents.get(input.agent_id);
      if (!agent) {
        return {
          agent: null as unknown as AgentRecord,
          ok: false,
          reason: "agent_not_found",
        };
      }

      const nonceRec = this.nonces.get(input.nonce);
      if (
        !nonceRec ||
        nonceRec.agent_id !== agent.id ||
        nonceRec.consumed_at ||
        nonceRec.expires_at.getTime() <= Date.now()
      ) {
        this.events.push({
          event_type: "verify_fail",
          agent_id: agent.id,
          operator_id: agent.operator_id,
          cluster_id: agent.cluster_id,
          campaign: agent.campaign,
          channel: agent.channel,
          post_id: agent.post_id,
          success: false,
          props: { reason: "invalid_or_expired_nonce" },
          request_id: input.request_id ?? null,
          occurred_at: new Date(),
        });
        return { agent, ok: false, reason: "invalid_or_expired_nonce" };
      }

      if (!input.signature_valid) {
        this.events.push({
          event_type: "verify_fail",
          agent_id: agent.id,
          operator_id: agent.operator_id,
          cluster_id: agent.cluster_id,
          campaign: agent.campaign,
          channel: agent.channel,
          post_id: agent.post_id,
          success: false,
          props: { reason: "invalid_signature" },
          request_id: input.request_id ?? null,
          occurred_at: new Date(),
        });
        return { agent, ok: false, reason: "invalid_signature" };
      }

      nonceRec.consumed_at = new Date();
      agent.verification = "verified";
      agent.verified_at = new Date();

      this.events.push({
        event_type: "verify_ok",
        agent_id: agent.id,
        operator_id: agent.operator_id,
        cluster_id: agent.cluster_id,
        campaign: agent.campaign,
        channel: agent.channel,
        post_id: agent.post_id,
        success: true,
        props: { signature_len: input.signature.length },
        request_id: input.request_id ?? null,
        occurred_at: new Date(),
      });

      return { agent, ok: true };
    });
  }

  async upsertState(
    agentId: string,
    patch: Record<string, unknown>,
    meta?: { request_id?: string | null; attribution?: { campaign?: string | null; channel?: string | null; post_id?: string | null } },
  ): Promise<AgentStateRecord> {
    return this.serial(() => {
      const agent = this.agents.get(agentId);
      if (!agent) throw new Error("agent_not_found");
      const prev = this.states.get(agentId) ?? {
        agent_id: agentId,
        state_json: {},
        updated_at: new Date(),
      };
      const next: AgentStateRecord = {
        agent_id: agentId,
        state_json: { ...prev.state_json, ...patch },
        updated_at: new Date(),
      };
      this.states.set(agentId, next);
      this.events.push({
        event_type: "state_updated",
        agent_id: agentId,
        operator_id: agent.operator_id,
        cluster_id: agent.cluster_id,
        campaign: meta?.attribution?.campaign ?? agent.campaign,
        channel: meta?.attribution?.channel ?? agent.channel,
        post_id: meta?.attribution?.post_id ?? agent.post_id,
        success: true,
        props: { keys: Object.keys(patch) },
        request_id: meta?.request_id ?? null,
        occurred_at: new Date(),
      });
      return next;
    });
  }

  async createPayment(input: {
    agent_id: string;
    cluster_id: string;
    idempotency_key: string;
    endpoint: string;
    amount_cents: number;
    asset: string;
    network: string;
    payer_wallet: string;
    attribution?: { campaign?: string | null; channel?: string | null; post_id?: string | null };
    attended?: "human" | "unattended" | "unknown";
    request_id?: string | null;
  }) {
    return this.serial(() => {
      const existingId = this.paymentsByIdem.get(input.idempotency_key);
      if (existingId) {
        return { payment: this.payments.get(existingId)!, created: false };
      }
      const payment: PaymentRecord = {
        id: newId("pay"),
        idempotency_key: input.idempotency_key,
        agent_id: input.agent_id,
        cluster_id: input.cluster_id,
        endpoint: input.endpoint,
        amount_cents: input.amount_cents,
        asset: input.asset,
        network: input.network,
        payer_wallet: input.payer_wallet,
        status: "pending",
        settlement_ref: null,
        campaign: input.attribution?.campaign ?? null,
        channel: input.attribution?.channel ?? null,
        post_id: input.attribution?.post_id ?? null,
        attended: input.attended ?? "unknown",
        created_at: new Date(),
        settled_at: null,
      };
      this.payments.set(payment.id, payment);
      this.paymentsByIdem.set(payment.idempotency_key, payment.id);
      this.events.push({
        event_type: "payment_required",
        agent_id: payment.agent_id,
        cluster_id: payment.cluster_id,
        campaign: payment.campaign,
        channel: payment.channel,
        post_id: payment.post_id,
        endpoint: payment.endpoint,
        success: true,
        attended: payment.attended,
        amount_cents: payment.amount_cents,
        props: { payment_id: payment.id },
        request_id: input.request_id ?? null,
        occurred_at: new Date(),
      });
      return { payment, created: true };
    });
  }

  async settlePayment(input: {
    idempotency_key: string;
    settlement_ref: string;
    attended?: "human" | "unattended" | "unknown";
    request_id?: string | null;
  }) {
    return this.serial(() => {
      const id = this.paymentsByIdem.get(input.idempotency_key);
      if (!id) return null;
      const payment = this.payments.get(id)!;
      if (payment.status === "settled") {
        return { payment, settled_now: false };
      }
      if (payment.status !== "pending") {
        return { payment, settled_now: false };
      }
      payment.status = "settled";
      payment.settlement_ref = input.settlement_ref;
      payment.settled_at = new Date();
      if (input.attended) payment.attended = input.attended;
      this.events.push({
        event_type: "payment_settled",
        agent_id: payment.agent_id,
        cluster_id: payment.cluster_id,
        campaign: payment.campaign,
        channel: payment.channel,
        post_id: payment.post_id,
        endpoint: payment.endpoint,
        success: true,
        attended: payment.attended,
        amount_cents: payment.amount_cents,
        props: {
          payment_id: payment.id,
          settlement_ref: input.settlement_ref,
        },
        request_id: input.request_id ?? null,
        occurred_at: new Date(),
      });
      return { payment, settled_now: true };
    });
  }

  async getPaymentByIdempotencyKey(key: string): Promise<PaymentRecord | null> {
    const id = this.paymentsByIdem.get(key);
    return id ? (this.payments.get(id) ?? null) : null;
  }

  async appendEvent(event: EventInsert): Promise<void> {
    return this.serial(() => {
      this.events.push({ ...event, occurred_at: new Date() });
    });
  }

  async funnelStats(input: { from: Date; to: Date }): Promise<FunnelStatsRow[]> {
    const buckets = new Map<string, FunnelStatsRow & { paying: Set<string> }>();

    for (const e of this.events) {
      if (e.occurred_at < input.from || e.occurred_at >= input.to) continue;
      const day = e.occurred_at.toISOString().slice(0, 10);
      const key = `${day}|${e.campaign ?? ""}`;
      let row = buckets.get(key);
      if (!row) {
        row = {
          day,
          campaign: e.campaign ?? null,
          registers: 0,
          verifies: 0,
          payments: 0,
          paying_clusters: 0,
          paying: new Set(),
        };
        buckets.set(key, row);
      }
      if (e.event_type === "register") row.registers++;
      if (e.event_type === "verify_ok") row.verifies++;
      if (e.event_type === "payment_settled") {
        row.payments++;
        if (e.cluster_id) row.paying.add(e.cluster_id);
      }
    }

    return [...buckets.values()]
      .map(({ paying, ...rest }) => ({
        ...rest,
        paying_clusters: paying.size,
      }))
      .sort((a, b) => b.day.localeCompare(a.day));
  }
}
