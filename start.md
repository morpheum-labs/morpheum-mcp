# Morpheum MCP — Layout and Basic Design

**Purpose**: MCP (Model Context Protocol) server for Morpheum AI agents, with x402 micropayment support.

---

## 1. MCP Layout

### Crate / Module Structure

| Layer | Module | Responsibility |
|-------|--------|----------------|
| **Core** | `gateway` | Gateway, GatewayBuilder, GatewayConfig, AppState |
| **Protocols** | `mcp_server` | MCP routes — `tools/list`, `tools/call` (JSON-RPC) |
| **Protocols** | `a2a_server` | A2A routes — AgentCard (dynamic) |
| **Protocols** | `did_resolver` | DID routes — DID Document at `/did/{agent-id}` |
| **Protocols** | `x402_handler` | x402 routes — payment at `/x402/pay` |

### Gateway Endpoints

| Protocol | Path | Purpose |
|----------|------|---------|
| MCP | `/mcp` | `tools/list`, `tools/call` (JSON-RPC) |
| A2A | `/a2a` | AgentCard (dynamic) |
| DID | `/did/{agent-id}` | DID Document |
| x402 | `/x402/pay` | Payment required (HTTP 402 when unpaid) |

Gateway binds to a configurable address (default `0.0.0.0:8080`). Each protocol can be enabled or disabled via `GatewayConfig`.

---

## 2. Basic Design

### Design Principles

1. **Thin facades** — Gateway wraps core logic; no duplication
2. **Builder pattern** — `GatewayBuilder`, `GatewayConfig` for configuration
3. **Observable** — Tracing and structured logging throughout

### Integration with Morpheum Ecosystem

- **Agent Registry** — `AgentRecord` aggregates protocol views: `mcp_manifest_hash`, `x402_payment_address`, etc.
- **Supported protocols** — `erc8004`, `a2a`, `mcp`, `did`, `x402`, `gmp`
- **Shared primitives** — Types and host signatures from `morpheum-primitives` for parity with on-chain execution

### Data Flow

```
Client (Claude, ADK, etc.) → HTTP → Gateway → MCP/A2A/DID/x402 routes → Agent / Engine
```

---

## 3. x402 Feature

### Overview

**x402** is the standard agentic payment protocol. It uses **HTTP 402 Payment Required** to gate AI operations behind micropayments.

### x402 Configuration (`X402Config`)

| Field | Purpose |
|-------|---------|
| `payment_endpoint` | x402 payment gateway endpoint (required when `require_payment=true`) |
| `default_token` | Default ERC20 token contract for payments |
| `max_credit_per_session` | Maximum credit per agent session (smallest unit, e.g., wei) |
| `require_payment` | Require payment for all AI operations |

### AgentRecord Integration

Each `AgentRecord` includes `x402_payment_address` — the payment address for that agent. The central sync engine exports this alongside MCP manifest, DID document, and A2A card.

### x402 Flow

1. Client calls MCP tool or other gateway endpoint
2. If `require_payment` and no valid payment → **402 Payment Required**
3. Client pays via `/x402/pay` (or configured `payment_endpoint`)
4. On success → request proceeds to agent/engine

### Off-Chain Settlement

- Operation type: `x402::settle_micropayment` — off-chain payment settlement gateway
- Enables high-throughput agentic payments without on-chain tx per call

---

## 4. Suggested Project Layout (morpheum-mcp)

```
morpheum-mcp/
├── src/
│   ├── lib.rs
│   ├── main.rs
│   ├── gateway/
│   │   ├── mod.rs
│   │   ├── builder.rs
│   │   └── config.rs
│   ├── mcp_server/
│   │   └── mod.rs
│   ├── a2a_server/
│   │   └── mod.rs
│   ├── did_resolver/
│   │   └── mod.rs
│   └── x402_handler/
│       └── mod.rs
├── Cargo.toml
└── start.md
```

---

## 5. Dependencies (Typical)

- **axum** — HTTP router for gateway
- **tokio** — Async runtime
- **morpheum-sdk** — Agent registry, types, CAIP IDs
- **tracing** — Structured logging

---

## 6. Related

- **mwvm-gateway** — Reference implementation in MWVM (MCP, A2A, DID, x402)
- **Agent Registry** — `ALL_PROTOCOLS` includes `"x402"`; sync engine exports `x402_payment_address`
- **Mormcore** — `AgentConfig.x402` for node-level payment settings
