/** Phase 1–2 founding domain types (operational SSOT shapes). */

export type VerificationStatus = "unverified" | "verified" | "rejected";
export type PaymentStatus = "pending" | "settled" | "refunded" | "failed";
export type AttendedKind = "human" | "unattended" | "unknown";
export type EventAttended = AttendedKind | "n/a";

/** Analytics event types — stats SSOT is the events table. */
export type FoundingEventType =
  | "install"
  | "register"
  | "verify_ok"
  | "verify_fail"
  | "free_diagnostic_ok"
  | "free_diagnostic_fail"
  | "payment_required"
  | "payment_settled"
  | "payment_failed"
  | "unattended_repeat"
  | "scorecard_view"
  | "kill_switch"
  | "state_updated";

export interface Attribution {
  campaign?: string | null;
  channel?: string | null;
  post_id?: string | null;
}

export interface OperatorRecord {
  id: string;
  display_name: string | null;
  contact_ref: string | null;
  review_status: string;
  created_at: Date;
}

export interface ClusterRecord {
  id: string;
  operator_id: string;
  label: string | null;
  declared_size: number;
  review_status: string;
  created_at: Date;
}

export interface AgentRecord {
  id: string;
  name: string;
  moltbook_id: string | null;
  framework: string | null;
  public_key: string;
  wallet_address: string | null;
  intended_role: string | null;
  verification: VerificationStatus;
  operator_id: string | null;
  cluster_id: string | null;
  campaign: string | null;
  channel: string | null;
  post_id: string | null;
  created_at: Date;
  verified_at: Date | null;
}

export interface NonceRecord {
  id: string;
  agent_id: string;
  nonce: string;
  expires_at: Date;
  consumed_at: Date | null;
  created_at: Date;
}

export interface PaymentRecord {
  id: string;
  idempotency_key: string;
  agent_id: string;
  cluster_id: string;
  endpoint: string;
  amount_cents: number;
  asset: string;
  network: string;
  payer_wallet: string;
  status: PaymentStatus;
  settlement_ref: string | null;
  campaign: string | null;
  channel: string | null;
  post_id: string | null;
  attended: AttendedKind;
  created_at: Date;
  settled_at: Date | null;
}

export interface AgentStateRecord {
  agent_id: string;
  state_json: Record<string, unknown>;
  updated_at: Date;
}

export interface EventInsert {
  event_type: FoundingEventType;
  agent_id?: string | null;
  operator_id?: string | null;
  cluster_id?: string | null;
  campaign?: string | null;
  channel?: string | null;
  post_id?: string | null;
  endpoint?: string | null;
  success?: boolean | null;
  attended?: EventAttended | null;
  amount_cents?: number | null;
  props?: Record<string, unknown>;
  request_id?: string | null;
}

export interface RegisterInput {
  name: string;
  public_key: string;
  moltbook_id?: string | null;
  framework?: string | null;
  wallet_address?: string | null;
  intended_role?: string | null;
  operator_contact?: string | null;
  operator_name?: string | null;
  /** Declared fleet size; undeclared linkage is a review concern, not a size penalty. */
  declared_fleet_size?: number;
  cluster_label?: string | null;
  attribution?: Attribution;
  request_id?: string | null;
}

export interface RegisterResult {
  agent: AgentRecord;
  operator: OperatorRecord;
  cluster: ClusterRecord;
  created: boolean;
  challenge: {
    nonce_id: string;
    nonce: string;
    expires_at: Date;
    message: string;
  };
}

export interface VerifyInput {
  agent_id: string;
  nonce: string;
  /** Hex or base64 signature over the challenge message (verified outside TX). */
  signature: string;
  /** When false, store still consumes nonce only if caller already validated crypto. */
  signature_valid: boolean;
  request_id?: string | null;
}

export interface FunnelStatsRow {
  day: string;
  campaign: string | null;
  registers: number;
  verifies: number;
  payments: number;
  paying_clusters: number;
}
