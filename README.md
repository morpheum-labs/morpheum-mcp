# Morpheum MCP

Contract-first trading MCP gateway for Morpheum AI agents — **TypeScript + Bun**, backed by **`@morpheum/intentcompiler`**.

## Purpose

This repo is the **agent-facing control plane** for Morpheum — the stable MCP boundary that AI hosts call into. It is **not** the execution engine, chain node, or wallet.

| This repo owns | Lives elsewhere |
|----------------|-----------------|
| MCP + x402 gateway surface | mormcore, mormlayer, on-chain infra |
| Intent compile → Execution Contract preview | Matching, settlement, signing, RPC |
| Founding Agent Program golden path + funnel SSOT | Campaign ops, admin CRM, fundraising |

**Founding Agent Program (Phase 1–2)** golden path:

```
register → verify → free_diagnostic → paid_quote → get_state → get_scorecard
```

**Intent compiler** (kept for differentiated Morpheum utility):

```
get_capabilities → compile_intent → preview_execution_contract → resolve_ambiguity?
```

Operational SSOT lives in Postgres (`agents` / `clusters` / `payments` / `agent_state`). Analytics SSOT is the append-only `events` table — state + event are written in the **same transaction**. Hot paths use PK/unique lookups only; stats are time-bounded aggregates over `events`. A `mandates` table may exist from migration but is unused in campaign mode.

There is no public `place_order` and no MCP submit/execution tools in campaign mode.

**Current scope:** campaign-focused MCP tools + intentcompiler preview path. Founding store uses Postgres when `DATABASE_URL` is set, otherwise in-memory for local tests.

**Payments (USDC pilot):** set `funding_wallet_address` in `deployprivaate/cf.yaml` (or `FUNDING_WALLET_ADDRESS` env) — that is the payee. Flow: `paid_quote` → transfer USDC to that address → `POST /x402/pay` with matching `idempotency_key` / `payer` / `amount_cents` → retry `paid_quote`. Pilot settle still writes SSOT via `/x402/pay` (on-chain verify can be added later).

## Campaign mode (Moltbook Phase 1–2)

This gateway is trimmed for the Moltbook founding campaign. Prefer a tight tool list so agents stay on the golden path.

### Must expose

| Surface | Items |
|---------|--------|
| MCP founding | `register`, `verify`, `free_diagnostic`, `paid_quote`, `get_state`, `get_scorecard` |
| MCP compiler | `get_capabilities`, `compile_intent`, `preview_execution_contract`, `resolve_ambiguity` |
| HTTP | `/mcp`, `/skill.md`, `/agents`, `/health`, `/x402/pay`, `/internal/funnel` |

### Deferred (removed from this stage)

| Deferred | Why |
|----------|-----|
| A2A AgentCard (`/a2a`) | Onboarding is `skill.md` + MCP, not A2A |
| DID documents (`/did/...`) | Identity is `register` + `verify`, not stub `did:web` |
| `submit_validated_intent`, `get_execution_status` | Stub fills look like live trading during qualification |
| `get_positions`, `get_balances`, `get_preferences`, `get_policy_limits` | Fixture inventory noise for campaign agents |
| Trading prompt / example-intent resources | Wrong CTA vs founding install path |
| Spend Mandate MCP surface | Later week; not required for first posts |
| Global x402 middleware on all routes | Would block skill/register/verify; pay only on `paid_quote` |

`spec.md` / `start.md` remain design history for the fuller trading MCP; campaign SSOT is this README + `public/skill.md`.

## Quick start

```bash
bun install
bun test
bun run migrate       # apply founding SSOT schema (needs DATABASE_URL)
bun run start:http    # gateway on http://127.0.0.1:8080
bun run start:stdio   # local stdio for Cursor / Hermes
```

Requires the sibling package at `../product-app/packages/intentcompiler` (linked via `file:` dependency).

### Database

Set `DATABASE_URL` (or `MORPHEUM_DATABASE_URL`), or provide a gitignored `deployprivaate/cf.yaml` with `database_url`. Env always wins over the YAML file.

```bash
export DATABASE_URL="postgresql://user:pass@host:5432/dbname"
bun run migrate
```

Without a database URL the gateway falls back to an in-memory store (not durable).

### Endpoints

| Protocol | Path | Purpose |
|----------|------|---------|
| MCP | `/mcp` | Streamable HTTP MCP |
| x402 | `/x402/pay` | Micropayment settlement (paid_quote) |
| Skill | `/skill.md` | Agent-installable instructions |
| Agents | `/agents` | Machine-readable campaign brief |
| Funnel | `/internal/funnel` | Event-backed funnel stats |
| Health | `/health` | Liveness |

## Tools

### Founding

| MCP tool | Role |
|----------|------|
| `register` | Agent + declared cluster + attribution |
| `verify` | Nonce signer proof |
| `free_diagnostic` | Free quote / margin risk sim |
| `paid_quote` | x402-priced differentiated quote |
| `get_state` | Resume after context reset |
| `get_scorecard` | Qualification signals |

### Intent compiler

| MCP tool | Calls |
|----------|--------|
| `get_capabilities` | inventory + compiler identity |
| `compile_intent` | `resolveIntentBreakdown` |
| `preview_execution_contract` | `buildExecutionContract` |
| `resolve_ambiguity` | `applyClarifyOptionToText` → recompile |

## Cursor

**stdio** — copy `examples/cursor.mcp.json` and set the absolute path.  
**HTTP** — `bun run start:http` + `examples/cursor.mcp.http.json`.

## Layout

```
src/
  adapter/     # thin wrapper around @morpheum/intentcompiler
  founding/    # Phase 1–2 SSOT store + founding service
  mcp/         # campaign tools + skill resource
  gateway/     # Hono: /mcp /x402 /skill.md /agents /internal/funnel
  x402/
migrations/    # Postgres SSOT schema
public/skill.md
```
