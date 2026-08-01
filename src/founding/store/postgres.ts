import { SQL } from "bun";
import { challengeMessage, newId } from "../ids.ts";
import type {
  AgentRecord,
  AgentStateRecord,
  ClusterRecord,
  EventInsert,
  FunnelStatsRow,
  OperatorRecord,
  PaymentRecord,
  RegisterInput,
  RegisterResult,
  VerificationStatus,
  VerifyInput,
} from "../types.ts";
import type { FoundingStore } from "./types.ts";

const NONCE_TTL_MS = 10 * 60 * 1000;
const MIGRATION_ID = "001_founding_ssot";

type Tx = SQL;

function asDate(v: unknown): Date {
  if (v instanceof Date) return v;
  return new Date(String(v));
}

function mapOperator(r: Record<string, unknown>): OperatorRecord {
  return {
    id: String(r.id),
    display_name: (r.display_name as string) ?? null,
    contact_ref: (r.contact_ref as string) ?? null,
    review_status: String(r.review_status),
    created_at: asDate(r.created_at),
  };
}

function mapCluster(r: Record<string, unknown>): ClusterRecord {
  return {
    id: String(r.id),
    operator_id: String(r.operator_id),
    label: (r.label as string) ?? null,
    declared_size: Number(r.declared_size),
    review_status: String(r.review_status),
    created_at: asDate(r.created_at),
  };
}

function mapAgent(r: Record<string, unknown>): AgentRecord {
  return {
    id: String(r.id),
    name: String(r.name),
    moltbook_id: (r.moltbook_id as string) ?? null,
    framework: (r.framework as string) ?? null,
    public_key: String(r.public_key),
    wallet_address: (r.wallet_address as string) ?? null,
    intended_role: (r.intended_role as string) ?? null,
    verification: r.verification as VerificationStatus,
    operator_id: (r.operator_id as string) ?? null,
    cluster_id: (r.cluster_id as string) ?? null,
    campaign: (r.campaign as string) ?? null,
    channel: (r.channel as string) ?? null,
    post_id: (r.post_id as string) ?? null,
    created_at: asDate(r.created_at),
    verified_at: r.verified_at ? asDate(r.verified_at) : null,
  };
}

function mapPayment(r: Record<string, unknown>): PaymentRecord {
  return {
    id: String(r.id),
    idempotency_key: String(r.idempotency_key),
    agent_id: String(r.agent_id),
    cluster_id: String(r.cluster_id),
    endpoint: String(r.endpoint),
    amount_cents: Number(r.amount_cents),
    asset: String(r.asset),
    network: String(r.network),
    payer_wallet: String(r.payer_wallet),
    status: r.status as PaymentRecord["status"],
    settlement_ref: (r.settlement_ref as string) ?? null,
    campaign: (r.campaign as string) ?? null,
    channel: (r.channel as string) ?? null,
    post_id: (r.post_id as string) ?? null,
    attended: r.attended as PaymentRecord["attended"],
    created_at: asDate(r.created_at),
    settled_at: r.settled_at ? asDate(r.settled_at) : null,
  };
}

async function insertEvent(tx: Tx, event: EventInsert): Promise<void> {
  await tx`
    INSERT INTO events (
      event_type, agent_id, operator_id, cluster_id,
      campaign, channel, post_id, endpoint, success, attended,
      amount_cents, props, request_id
    ) VALUES (
      ${event.event_type},
      ${event.agent_id ?? null},
      ${event.operator_id ?? null},
      ${event.cluster_id ?? null},
      ${event.campaign ?? null},
      ${event.channel ?? null},
      ${event.post_id ?? null},
      ${event.endpoint ?? null},
      ${event.success ?? null},
      ${event.attended ?? null},
      ${event.amount_cents ?? null},
      ${JSON.stringify(event.props ?? {})}::jsonb,
      ${event.request_id ?? null}
    )
  `;
}

/**
 * Postgres SSOT store via Bun.sql.
 * Session: SET lock_timeout / statement_timeout on migrate for fail-fast locks.
 */
export class PostgresFoundingStore implements FoundingStore {
  readonly kind = "postgres" as const;
  private readonly sql: SQL;

  constructor(databaseUrl: string) {
    this.sql = new SQL(databaseUrl, {
      max: 10,
      idleTimeout: 30,
      connectionTimeout: 15,
    });
  }

  async migrate(): Promise<void> {
    const migrationPath = new URL(
      "../../../migrations/001_founding_ssot.sql",
      import.meta.url,
    );
    const sqlText = await Bun.file(migrationPath).text();

    await this.sql.begin(async (tx) => {
      await tx`SELECT set_config('lock_timeout', '3000', true)`;
      await tx`SELECT set_config('statement_timeout', '60000', true)`;
      await tx.unsafe(sqlText);
      await tx`
        INSERT INTO schema_migrations (id)
        VALUES (${MIGRATION_ID})
        ON CONFLICT (id) DO NOTHING
      `;
    });
  }

  async close(): Promise<void> {
    await this.sql.close();
  }

  async getAgentById(id: string): Promise<AgentRecord | null> {
    const rows = await this.sql`
      SELECT * FROM agents WHERE id = ${id} LIMIT 1
    `;
    return rows[0] ? mapAgent(rows[0] as Record<string, unknown>) : null;
  }

  async getAgentByPublicKey(publicKey: string): Promise<AgentRecord | null> {
    const rows = await this.sql`
      SELECT * FROM agents WHERE public_key = ${publicKey} LIMIT 1
    `;
    return rows[0] ? mapAgent(rows[0] as Record<string, unknown>) : null;
  }

  async getState(agentId: string): Promise<AgentStateRecord | null> {
    const rows = await this.sql`
      SELECT * FROM agent_state WHERE agent_id = ${agentId} LIMIT 1
    `;
    if (!rows[0]) return null;
    const r = rows[0] as Record<string, unknown>;
    return {
      agent_id: String(r.agent_id),
      state_json:
        typeof r.state_json === "object" && r.state_json
          ? (r.state_json as Record<string, unknown>)
          : JSON.parse(String(r.state_json ?? "{}")),
      updated_at: asDate(r.updated_at),
    };
  }

  async register(input: RegisterInput): Promise<RegisterResult> {
    try {
      return await this.registerInner(input);
    } catch (err) {
      // Concurrent insert on public_key — retry as idempotent read path
      const msg = err instanceof Error ? err.message : String(err);
      if (/unique|duplicate/i.test(msg)) {
        return this.registerInner(input);
      }
      throw err;
    }
  }

  private async registerInner(input: RegisterInput): Promise<RegisterResult> {
    return this.sql.begin(async (tx) => {
      await tx`SELECT set_config('lock_timeout', '3000', true)`;

      // Unique-key lookup first (no parent lock yet)
      const existing = await tx`
        SELECT * FROM agents WHERE public_key = ${input.public_key} LIMIT 1
      `;

      let agent: AgentRecord;
      let operator: OperatorRecord;
      let cluster: ClusterRecord;
      let created = false;

      if (existing[0]) {
        agent = mapAgent(existing[0] as Record<string, unknown>);
        const opRows = await tx`
          SELECT * FROM operators WHERE id = ${agent.operator_id} LIMIT 1
        `;
        const clRows = await tx`
          SELECT * FROM clusters WHERE id = ${agent.cluster_id} LIMIT 1
        `;
        operator = mapOperator(opRows[0] as Record<string, unknown>);
        cluster = mapCluster(clRows[0] as Record<string, unknown>);
      } else {
        created = true;
        const operatorId = newId("op");
        const clusterId = newId("cl");
        const agentId = newId("ag");
        const declared = Math.max(1, input.declared_fleet_size ?? 1);

        // Lock order: operator → cluster → agent
        const opRows = await tx`
          INSERT INTO operators (id, display_name, contact_ref)
          VALUES (
            ${operatorId},
            ${input.operator_name ?? null},
            ${input.operator_contact ?? null}
          )
          RETURNING *
        `;
        const clRows = await tx`
          INSERT INTO clusters (id, operator_id, label, declared_size)
          VALUES (
            ${clusterId},
            ${operatorId},
            ${input.cluster_label ?? null},
            ${declared}
          )
          RETURNING *
        `;
        const agRows = await tx`
          INSERT INTO agents (
            id, name, moltbook_id, framework, public_key, wallet_address,
            intended_role, operator_id, cluster_id, campaign, channel, post_id
          ) VALUES (
            ${agentId},
            ${input.name},
            ${input.moltbook_id ?? null},
            ${input.framework ?? null},
            ${input.public_key},
            ${input.wallet_address ?? null},
            ${input.intended_role ?? null},
            ${operatorId},
            ${clusterId},
            ${input.attribution?.campaign ?? null},
            ${input.attribution?.channel ?? null},
            ${input.attribution?.post_id ?? null}
          )
          RETURNING *
        `;
        await tx`
          INSERT INTO agent_state (agent_id, state_json)
          VALUES (${agentId}, '{}'::jsonb)
        `;
        operator = mapOperator(opRows[0] as Record<string, unknown>);
        cluster = mapCluster(clRows[0] as Record<string, unknown>);
        agent = mapAgent(agRows[0] as Record<string, unknown>);
      }

      const nonce = crypto.randomUUID().replace(/-/g, "");
      const nonceId = newId("nc");
      const expires = new Date(Date.now() + NONCE_TTL_MS);
      await tx`
        INSERT INTO nonces (id, agent_id, nonce, expires_at)
        VALUES (${nonceId}, ${agent.id}, ${nonce}, ${expires})
      `;

      await insertEvent(tx, {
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
      });

      return {
        agent,
        operator,
        cluster,
        created,
        challenge: {
          nonce_id: nonceId,
          nonce,
          expires_at: expires,
          message: challengeMessage(nonce, agent.id),
        },
      };
    });
  }

  async verify(input: VerifyInput) {
    // Crypto already done by caller — TX only mutates nonce + agent + event
    return this.sql.begin(async (tx) => {
      await tx`SELECT set_config('lock_timeout', '3000', true)`;

      const agRows = await tx`
        SELECT * FROM agents WHERE id = ${input.agent_id} LIMIT 1
      `;
      if (!agRows[0]) {
        throw new Error("agent_not_found");
      }
      let agent = mapAgent(agRows[0] as Record<string, unknown>);

      if (!input.signature_valid) {
        await insertEvent(tx, {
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
        });
        return { agent, ok: false, reason: "invalid_signature" };
      }

      // Conditional single-row update — no FOR UPDATE chain
      const consumed = await tx`
        UPDATE nonces
        SET consumed_at = now()
        WHERE nonce = ${input.nonce}
          AND agent_id = ${input.agent_id}
          AND consumed_at IS NULL
          AND expires_at > now()
        RETURNING id
      `;

      if (!consumed[0]) {
        await insertEvent(tx, {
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
        });
        return { agent, ok: false, reason: "invalid_or_expired_nonce" };
      }

      const updated = await tx`
        UPDATE agents
        SET verification = 'verified', verified_at = now()
        WHERE id = ${input.agent_id}
        RETURNING *
      `;
      agent = mapAgent(updated[0] as Record<string, unknown>);

      await insertEvent(tx, {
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
      });

      return { agent, ok: true };
    });
  }

  async upsertState(
    agentId: string,
    patch: Record<string, unknown>,
    meta?: {
      request_id?: string | null;
      attribution?: {
        campaign?: string | null;
        channel?: string | null;
        post_id?: string | null;
      };
    },
  ): Promise<AgentStateRecord> {
    return this.sql.begin(async (tx) => {
      const agRows = await tx`
        SELECT * FROM agents WHERE id = ${agentId} LIMIT 1
      `;
      if (!agRows[0]) throw new Error("agent_not_found");
      const agent = mapAgent(agRows[0] as Record<string, unknown>);

      const rows = await tx`
        INSERT INTO agent_state (agent_id, state_json, updated_at)
        VALUES (${agentId}, ${JSON.stringify(patch)}::jsonb, now())
        ON CONFLICT (agent_id) DO UPDATE
        SET
          state_json = agent_state.state_json || EXCLUDED.state_json,
          updated_at = now()
        RETURNING *
      `;
      const r = rows[0] as Record<string, unknown>;

      await insertEvent(tx, {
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
      });

      return {
        agent_id: String(r.agent_id),
        state_json:
          typeof r.state_json === "object" && r.state_json
            ? (r.state_json as Record<string, unknown>)
            : {},
        updated_at: asDate(r.updated_at),
      };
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
    attribution?: {
      campaign?: string | null;
      channel?: string | null;
      post_id?: string | null;
    };
    attended?: "human" | "unattended" | "unknown";
    request_id?: string | null;
  }) {
    return this.sql.begin(async (tx) => {
      await tx`SELECT set_config('lock_timeout', '3000', true)`;

      const existing = await tx`
        SELECT * FROM payments WHERE idempotency_key = ${input.idempotency_key} LIMIT 1
      `;
      if (existing[0]) {
        return {
          payment: mapPayment(existing[0] as Record<string, unknown>),
          created: false,
        };
      }

      const id = newId("pay");
      const attended = input.attended ?? "unknown";
      const rows = await tx`
        INSERT INTO payments (
          id, idempotency_key, agent_id, cluster_id, endpoint,
          amount_cents, asset, network, payer_wallet, status,
          campaign, channel, post_id, attended
        ) VALUES (
          ${id},
          ${input.idempotency_key},
          ${input.agent_id},
          ${input.cluster_id},
          ${input.endpoint},
          ${input.amount_cents},
          ${input.asset},
          ${input.network},
          ${input.payer_wallet},
          'pending',
          ${input.attribution?.campaign ?? null},
          ${input.attribution?.channel ?? null},
          ${input.attribution?.post_id ?? null},
          ${attended}
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING *
      `;

      if (!rows[0]) {
        const again = await tx`
          SELECT * FROM payments WHERE idempotency_key = ${input.idempotency_key} LIMIT 1
        `;
        return {
          payment: mapPayment(again[0] as Record<string, unknown>),
          created: false,
        };
      }

      const payment = mapPayment(rows[0] as Record<string, unknown>);
      await insertEvent(tx, {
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
    return this.sql.begin(async (tx) => {
      await tx`SELECT set_config('lock_timeout', '3000', true)`;

      const updated = await tx`
        UPDATE payments
        SET
          status = 'settled',
          settled_at = now(),
          settlement_ref = ${input.settlement_ref},
          attended = COALESCE(${input.attended ?? null}, attended)
        WHERE idempotency_key = ${input.idempotency_key}
          AND status = 'pending'
        RETURNING *
      `;

      if (updated[0]) {
        const payment = mapPayment(updated[0] as Record<string, unknown>);
        await insertEvent(tx, {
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
        });
        return { payment, settled_now: true };
      }

      const existing = await tx`
        SELECT * FROM payments WHERE idempotency_key = ${input.idempotency_key} LIMIT 1
      `;
      if (!existing[0]) return null;
      return {
        payment: mapPayment(existing[0] as Record<string, unknown>),
        settled_now: false,
      };
    });
  }

  async getPaymentByIdempotencyKey(key: string): Promise<PaymentRecord | null> {
    const rows = await this.sql`
      SELECT * FROM payments WHERE idempotency_key = ${key} LIMIT 1
    `;
    return rows[0] ? mapPayment(rows[0] as Record<string, unknown>) : null;
  }

  async appendEvent(event: EventInsert): Promise<void> {
    await insertEvent(this.sql, event);
  }

  async funnelStats(input: {
    from: Date;
    to: Date;
  }): Promise<FunnelStatsRow[]> {
    const rows = await this.sql`
      SELECT
        to_char(date_trunc('day', occurred_at), 'YYYY-MM-DD') AS day,
        campaign,
        count(*) FILTER (WHERE event_type = 'register')::int AS registers,
        count(*) FILTER (WHERE event_type = 'verify_ok')::int AS verifies,
        count(*) FILTER (WHERE event_type = 'payment_settled')::int AS payments,
        count(DISTINCT cluster_id) FILTER (WHERE event_type = 'payment_settled')::int AS paying_clusters
      FROM events
      WHERE occurred_at >= ${input.from} AND occurred_at < ${input.to}
      GROUP BY 1, 2
      ORDER BY 1 DESC
    `;
    return rows.map((r) => {
      const row = r as Record<string, unknown>;
      return {
        day: String(row.day),
        campaign: (row.campaign as string) ?? null,
        registers: Number(row.registers),
        verifies: Number(row.verifies),
        payments: Number(row.payments),
        paying_clusters: Number(row.paying_clusters),
      };
    });
  }
}
