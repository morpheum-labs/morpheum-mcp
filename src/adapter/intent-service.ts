import type {
  ClarifyOption,
  CompilerAgent,
  CompilerMarket,
  CompilerOpenOrder,
  CompilerPosition,
  ExecutionContract,
  IntentBreakdown,
  IntentBucketCandidate,
  IntentResolutionContext,
} from "@morpheum/intentcompiler";
import {
  applyClarifyOptionToText,
  buildExecutionContract,
  canDeployBreakdown,
  instructionPreviewLabel,
  resolveIntentBreakdown,
} from "@morpheum/intentcompiler";
import {
  FIXTURE_AGENTS,
  FIXTURE_MARKETS,
} from "@morpheum/intentcompiler/fixtures.ts";
import { MorpheumError } from "../types/errors.ts";

export interface InventoryContext {
  agents: CompilerAgent[];
  markets: CompilerMarket[];
  resolutionContext: IntentResolutionContext;
  inventoryBuckets?: IntentBucketCandidate[];
  bucketLabels?: Record<string, string | null | undefined>;
  inventoryPositions?: CompilerPosition[];
  inventoryOpenOrders?: CompilerOpenOrder[];
  selectedBucketId?: string | null;
  marginMode?: string;
  /** Contract pricing context */
  entryPrice: number;
  defaultLeverage: number;
  defaultSizePct: number;
  bucketBalance?: number;
  bucketLabel?: string;
}

/** Stub inventory until Morpheum engine context is wired. */
export function defaultInventory(): InventoryContext {
  const markets = FIXTURE_MARKETS;
  const agents = FIXTURE_AGENTS;
  const defaultMarket = markets[1] ?? markets[0]!; // ETH preferred
  const defaultAgent = agents[0]!;
  return {
    agents,
    markets,
    resolutionContext: {
      defaultAgentId: defaultAgent.id,
      defaultMarketId: defaultMarket.index ?? defaultMarket.marketIndex ?? null,
      chartMarketId: defaultMarket.index ?? defaultMarket.marketIndex ?? null,
    },
    inventoryPositions: [
      {
        id: "pos-eth-short-1",
        baseAsset: "ETH",
        side: "short",
        size: 2.5,
        marketId: "2",
      },
    ],
    inventoryOpenOrders: [],
    entryPrice: 3200,
    defaultLeverage: 5,
    defaultSizePct: 10,
    bucketBalance: 25_000,
    bucketLabel: "st1bucket",
    marginMode: "cross",
  };
}

export interface CompileSession {
  session_id: string;
  created_at: string;
  raw_text: string;
  breakdown: IntentBreakdown;
  clarify_step_count: number;
  contract_id?: string;
}

export interface StoredContract {
  contract_id: string;
  contract_hash: string;
  created_at: string;
  expires_at: string;
  session_id: string;
  breakdown: IntentBreakdown;
  execution_contract: ExecutionContract;
  deploy_state: IntentBreakdown["deployState"];
}

export interface ExecutionRecord {
  execution_id: string;
  contract_id: string;
  contract_hash: string;
  status: "pending" | "submitted" | "partially_filled" | "filled" | "failed" | "cancelled" | "expired";
  submitted_at: string;
  updated_at: string;
  fills: Array<{
    asset: string;
    side: string;
    size: number;
    price: number | null;
    timestamp: string;
  }>;
  failure_reason: string | null;
  audit_ref: string;
  idempotency_key: string;
}

const CONTRACT_TTL_MS = 15 * 60 * 1000;

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function hashPayload(payload: unknown): string {
  // Bun has CryptoHasher; fall back to simple stable stringify hash via Subtle if needed
  const data = JSON.stringify(payload);
  return Bun.hash(data).toString(16);
}

function mapAmbiguities(breakdown: IntentBreakdown) {
  const options = breakdown.clarifyOptions ?? [];
  if (options.length === 0) return [];
  return [
    {
      slot: breakdown.blockingFacet ?? "clarify",
      question: breakdown.clarifyPrompt ?? "Clarify this intent",
      choices: options.map((o: ClarifyOption) => ({
        id: o.id,
        label: o.label,
        summary: o.summary,
        kind: o.kind,
      })),
      allow_free_text: false,
    },
  ];
}

function publicBreakdown(breakdown: IntentBreakdown) {
  return {
    qualification: breakdown.qualification,
    archetype: breakdown.archetype,
    deploy_state: breakdown.deployState,
    blocking_facet: breakdown.blockingFacet,
    blocking_slot: breakdown.blockingSlot,
    confidence: breakdown.confidence,
    slots: breakdown.slots,
    resolution: breakdown.resolution,
    instruction: breakdown.instruction
      ? {
          type: breakdown.instruction.instructionType,
          preview: instructionPreviewLabel(breakdown.instruction),
          missing_required: breakdown.instruction.missingRequired ?? [],
          params: breakdown.instruction.params,
        }
      : null,
    size_specs: breakdown.sizeSpecs ?? [],
    trigger_specs: breakdown.triggerSpecs ?? [],
    duration_specs: breakdown.durationSpecs ?? [],
    lifecycle_specs: breakdown.lifecycleSpecs ?? [],
    is_parked: breakdown.isParked,
    parked_reason: breakdown.parkedReason ?? null,
    raw_text: breakdown.rawText,
  };
}

export class MorpheumIntentService {
  private sessions = new Map<string, CompileSession>();
  private contracts = new Map<string, StoredContract>();
  private executions = new Map<string, ExecutionRecord>();
  private idempotency = new Map<string, string>();

  constructor(private inventory: InventoryContext = defaultInventory()) {}

  setInventory(inventory: InventoryContext): void {
    this.inventory = inventory;
  }

  getInventory(): InventoryContext {
    return this.inventory;
  }

  getCapabilities() {
    return {
      compiler: "@morpheum/intentcompiler",
      compiler_package: "0.1.0",
      supported_assets: this.inventory.markets.map(
        (m) => m.symbol ?? m.moniker ?? m.baseAsset,
      ),
      agents: this.inventory.agents.map((a) => ({
        id: a.id,
        displayName: a.displayName,
      })),
      deploy_states: ["resolve", "review", "deploy"] as const,
      contract_ttl_seconds: CONTRACT_TTL_MS / 1000,
      note: "NL-first. Always compile_intent → preview_execution_contract → resolve if needed → submit_validated_intent. Do not invent raw orders.",
    };
  }

  compile(rawText: string): {
    session_id: string;
    deploy_state: IntentBreakdown["deployState"];
    can_deploy: boolean;
    ambiguities: ReturnType<typeof mapAmbiguities>;
    clarify_prompt: string | null;
    breakdown: ReturnType<typeof publicBreakdown>;
  } {
    const text = rawText.trim();
    if (!text) {
      throw new MorpheumError("MISSING_SLOT", "raw_text is required");
    }

    const breakdown = resolveIntentBreakdown({
      text,
      agents: this.inventory.agents,
      markets: this.inventory.markets,
      context: this.inventory.resolutionContext,
      inventoryBuckets: this.inventory.inventoryBuckets,
      bucketLabels: this.inventory.bucketLabels,
      inventoryPositions: this.inventory.inventoryPositions,
      inventoryOpenOrders: this.inventory.inventoryOpenOrders,
      selectedBucketId: this.inventory.selectedBucketId,
      marginMode: this.inventory.marginMode,
      bucketLabel: this.inventory.bucketLabel,
      clarifyStepCount: 0,
    });

    const session_id = newId("cmp");
    this.sessions.set(session_id, {
      session_id,
      created_at: new Date().toISOString(),
      raw_text: text,
      breakdown,
      clarify_step_count: 0,
    });

    return {
      session_id,
      deploy_state: breakdown.deployState,
      can_deploy: canDeployBreakdown(breakdown),
      ambiguities: mapAmbiguities(breakdown),
      clarify_prompt: breakdown.clarifyPrompt ?? null,
      breakdown: publicBreakdown(breakdown),
    };
  }

  resolveAmbiguity(sessionId: string, choiceId: string) {
    const session = this.requireSession(sessionId);
    const options = session.breakdown.clarifyOptions ?? [];
    const option = options.find((o) => o.id === choiceId);
    if (!option) {
      throw new MorpheumError("UNKNOWN_CHOICE", `Choice not offered for session`, {
        session_id: sessionId,
        choice_id: choiceId,
        offered: options.map((o) => o.id),
      });
    }

    const nextText = applyClarifyOptionToText(session.raw_text, option);
    if (!nextText.trim() && option.kind === "rewrite") {
      // Rewrite clears composer — return empty underspecified state
      const empty = resolveIntentBreakdown({
        text: "",
        agents: this.inventory.agents,
        markets: this.inventory.markets,
        context: this.inventory.resolutionContext,
      });
      session.raw_text = "";
      session.breakdown = empty;
      session.clarify_step_count += 1;
      return {
        session_id: sessionId,
        deploy_state: empty.deployState,
        can_deploy: false,
        ambiguities: mapAmbiguities(empty),
        clarify_prompt: empty.clarifyPrompt ?? "Rewrite — enter a new intent",
        breakdown: publicBreakdown(empty),
        applied_text: "",
      };
    }

    const clarify_step_count = session.clarify_step_count + 1;
    const breakdown = resolveIntentBreakdown({
      text: nextText,
      agents: this.inventory.agents,
      markets: this.inventory.markets,
      context: this.inventory.resolutionContext,
      inventoryBuckets: this.inventory.inventoryBuckets,
      bucketLabels: this.inventory.bucketLabels,
      inventoryPositions: this.inventory.inventoryPositions,
      inventoryOpenOrders: this.inventory.inventoryOpenOrders,
      selectedBucketId: this.inventory.selectedBucketId,
      marginMode: this.inventory.marginMode,
      bucketLabel: this.inventory.bucketLabel,
      clarifyStepCount: clarify_step_count,
    });

    session.raw_text = nextText;
    session.breakdown = breakdown;
    session.clarify_step_count = clarify_step_count;

    return {
      session_id: sessionId,
      deploy_state: breakdown.deployState,
      can_deploy: canDeployBreakdown(breakdown),
      ambiguities: mapAmbiguities(breakdown),
      clarify_prompt: breakdown.clarifyPrompt ?? null,
      breakdown: publicBreakdown(breakdown),
      applied_text: nextText,
    };
  }

  preview(sessionId: string) {
    const session = this.requireSession(sessionId);
    const breakdown = session.breakdown;

    const agent =
      this.inventory.agents.find(
        (a) => a.id === breakdown.resolution.agent.value?.id,
      ) ?? this.inventory.agents[0] ?? null;

    const assetSymbol =
      breakdown.resolution.asset.value?.symbol ??
      breakdown.resolution.asset.label ??
      undefined;

    const execution_contract = buildExecutionContract(
      breakdown,
      {
        entryPrice: this.inventory.entryPrice,
        bucketLabel: this.inventory.bucketLabel,
        marginMode: this.inventory.marginMode,
        defaultLeverage: this.inventory.defaultLeverage,
        defaultSizePct: this.inventory.defaultSizePct,
        bucketBalance: this.inventory.bucketBalance,
        agent,
        assetSymbol,
      },
    );

    const now = Date.now();
    const contract_id = newId("ctr");
    const contract_hash = hashPayload({
      session_id: sessionId,
      raw_text: session.raw_text,
      deploy_state: breakdown.deployState,
      contract: execution_contract,
    });

    const stored: StoredContract = {
      contract_id,
      contract_hash,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + CONTRACT_TTL_MS).toISOString(),
      session_id: sessionId,
      breakdown,
      execution_contract,
      deploy_state: breakdown.deployState,
    };
    this.contracts.set(contract_id, stored);
    session.contract_id = contract_id;

    return {
      state: breakdown.deployState,
      can_deploy: canDeployBreakdown(breakdown),
      contract_id,
      contract_hash,
      expires_at: stored.expires_at,
      ambiguities: mapAmbiguities(breakdown),
      clarify_prompt: breakdown.clarifyPrompt ?? null,
      execution_contract,
      breakdown: publicBreakdown(breakdown),
      source_map: execution_contract.lines.map((line) => ({
        field: line.field,
        value: line.value,
        source: line.source,
        editable: line.editable,
        warning: line.warning ?? false,
      })),
    };
  }

  submit(input: {
    contract_id: string;
    contract_hash?: string;
    approval: { approved: boolean; approver?: string; note?: string };
    idempotency_key: string;
  }): ExecutionRecord {
    const existing = this.idempotency.get(input.idempotency_key);
    if (existing) {
      const rec = this.executions.get(existing);
      if (rec) return rec;
    }

    const contract = this.contracts.get(input.contract_id);
    if (!contract) {
      throw new MorpheumError("INVALID_CONTRACT", `Unknown contract: ${input.contract_id}`, {
        contract_id: input.contract_id,
      });
    }

    if (new Date(contract.expires_at).getTime() < Date.now()) {
      throw new MorpheumError("STALE_CONTRACT", "Execution contract has expired", {
        contract_id: contract.contract_id,
        expires_at: contract.expires_at,
      });
    }

    if (input.contract_hash && input.contract_hash !== contract.contract_hash) {
      throw new MorpheumError("INVALID_CONTRACT", "Contract hash mismatch", {
        expected: contract.contract_hash,
        received: input.contract_hash,
      });
    }

    if (!canDeployBreakdown(contract.breakdown) || contract.deploy_state === "resolve") {
      throw new MorpheumError(
        "AMBIGUITY_REQUIRED",
        "Contract is not deployable — resolve ambiguities first",
        {
          contract_id: contract.contract_id,
          deploy_state: contract.deploy_state,
          ambiguities: mapAmbiguities(contract.breakdown),
        },
      );
    }

    if (!input.approval.approved) {
      throw new MorpheumError("POLICY_DENIED", "Approval was not granted", {
        contract_id: contract.contract_id,
      });
    }

    if (contract.deploy_state === "review" && !input.approval.approver) {
      throw new MorpheumError(
        "POLICY_DENIED",
        "review-state contracts require an explicit approver identity",
        { contract_id: contract.contract_id, deploy_state: contract.deploy_state },
      );
    }

    const now = new Date().toISOString();
    const execution_id = newId("exe");
    const asset =
      contract.breakdown.resolution.asset.value?.symbol ??
      contract.breakdown.resolution.asset.label ??
      "UNKNOWN";
    const side = contract.breakdown.slots.direction.value ?? "unknown";

    const record: ExecutionRecord = {
      execution_id,
      contract_id: contract.contract_id,
      contract_hash: contract.contract_hash,
      status: "filled",
      submitted_at: now,
      updated_at: now,
      fills: [
        {
          asset,
          side: String(side),
          size: contract.breakdown.slots.risk.value?.sizePct ?? 0,
          price: this.inventory.entryPrice,
          timestamp: now,
        },
      ],
      failure_reason: null,
      audit_ref: `audit://${execution_id}`,
      idempotency_key: input.idempotency_key,
    };

    this.executions.set(execution_id, record);
    this.idempotency.set(input.idempotency_key, execution_id);
    return record;
  }

  getStatus(executionId: string): ExecutionRecord {
    const record = this.executions.get(executionId);
    if (!record) {
      throw new MorpheumError("INVALID_CONTRACT", `Unknown execution: ${executionId}`, {
        execution_id: executionId,
      });
    }
    return record;
  }

  private requireSession(sessionId: string): CompileSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new MorpheumError("UNKNOWN_SESSION", `Unknown compile session: ${sessionId}`, {
        session_id: sessionId,
      });
    }
    return session;
  }
}

export const intentService = new MorpheumIntentService();
