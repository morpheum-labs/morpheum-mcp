import type {
  AgentRecord,
  AgentStateRecord,
  Attribution,
  ClusterRecord,
  EventInsert,
  FunnelStatsRow,
  OperatorRecord,
  PaymentRecord,
  RegisterInput,
  RegisterResult,
  VerifyInput,
} from "../types.ts";

/**
 * FoundingStore — SSOT access layer.
 *
 * Mutating methods MUST write state + event in one transaction.
 * Lock order inside TX: operator → cluster → agent → nonce|payment|mandate → event.
 * Hot-path reads are PK / unique-key only — never aggregates.
 */
export interface FoundingStore {
  readonly kind: "postgres" | "memory";

  /** Apply schema if needed (postgres migrations / memory no-op). */
  migrate(): Promise<void>;

  close(): Promise<void>;

  getAgentById(id: string): Promise<AgentRecord | null>;
  getAgentByPublicKey(publicKey: string): Promise<AgentRecord | null>;
  getState(agentId: string): Promise<AgentStateRecord | null>;

  /**
   * Upsert identity (operator → cluster → agent), issue nonce, emit `register` event.
   * Idempotent on public_key: returns existing agent + fresh challenge.
   */
  register(input: RegisterInput): Promise<RegisterResult>;

  /**
   * Consume nonce (conditional update), set verification, emit verify_ok|verify_fail.
   * Caller MUST validate signature outside the TX and pass signature_valid.
   */
  verify(input: VerifyInput): Promise<{
    agent: AgentRecord;
    ok: boolean;
    reason?: string;
  }>;

  /** Merge JSON state + emit state_updated. */
  upsertState(
    agentId: string,
    patch: Record<string, unknown>,
    meta?: { request_id?: string | null; attribution?: Attribution },
  ): Promise<AgentStateRecord>;

  /**
   * Insert pending payment (ON CONFLICT idempotency_key DO NOTHING).
   * Returns existing row if key already used.
   */
  createPayment(input: {
    agent_id: string;
    cluster_id: string;
    idempotency_key: string;
    endpoint: string;
    amount_cents: number;
    asset: string;
    network: string;
    payer_wallet: string;
    attribution?: Attribution;
    attended?: "human" | "unattended" | "unknown";
    request_id?: string | null;
  }): Promise<{ payment: PaymentRecord; created: boolean }>;

  /** Conditional settle: only pending → settled. Emits payment_settled when updated. */
  settlePayment(input: {
    idempotency_key: string;
    settlement_ref: string;
    attended?: "human" | "unattended" | "unknown";
    request_id?: string | null;
  }): Promise<{ payment: PaymentRecord; settled_now: boolean } | null>;

  getPaymentByIdempotencyKey(
    key: string,
  ): Promise<PaymentRecord | null>;

  /** Append-only analytics event (prefer mutating helpers that emit events themselves). */
  appendEvent(event: EventInsert): Promise<void>;

  /** Stats path only — time-bounded aggregates over events. */
  funnelStats(input: {
    from: Date;
    to: Date;
  }): Promise<FunnelStatsRow[]>;
}

export type SqlTx = {
  // Opaque transaction handle; postgres store uses Bun TransactionSQL
  [key: string]: unknown;
};
