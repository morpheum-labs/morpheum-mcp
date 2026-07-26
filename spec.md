# Morpheum MCP — Layout and Basic Design

**Purpose**: MCP (Model Context Protocol) server for Morpheum AI agents, with x402 micropayment support.

---

## 1. MCP Layout## Introduction

Large language models are rapidly evolving from conversational assistants into autonomous agents that can research markets, interpret portfolio context and initiate actions across external systems. In trading, however, greater autonomy also increases the cost of ambiguity. A model that silently invents position size, leverage, order type or risk controls can turn a reasonable strategy into an unintended financial action. Morpheum therefore needs an agent interface that preserves the flexibility of natural language without allowing probabilistic model behavior to become the execution authority.

This paper proposes the **Morpheum Model Context Protocol (MCP) interface** as that boundary. MCP gives proprietary and open-source agents—including Claude, ChatGPT and Codex, Cursor, Perplexity, Grok, Hermes, OpenClaw, GLM-based agents and Kimi Code—a common way to discover and invoke Morpheum capabilities. The protocol layer should remain agent- and model-neutral: the host agent handles conversation and strategic reasoning, while Morpheum controls deterministic compilation, validation, policy enforcement, contract generation, approval and execution.

The central design principle is **contract-first execution**. An agent must act as a strategist that proposes an intent, never as an exchange-order writer. Every natural-language request or structured Intent AST must pass through the Morpheum Intent Compiler and become a versioned **Execution Contract** that states exactly what will happen, where every parameter came from, what risks and costs apply, and whether clarification or approval is required. The contract—not the agent's prose or private reasoning—is the single source of truth for execution.

The paper defines the behavioral instructions, MCP tool surface, natural-language and structured interfaces, ambiguity-resolution flow, progressive-autonomy model and minimum safety gates required to enforce this architecture. It also evaluates compatibility across major managed and local-agent ecosystems, separates proprietary products from open-source harnesses and open-weight models, and recommends a promotion strategy for Morpheum's reference integrations.

<aside>
🧭

**Design outcome:** one canonical Morpheum MCP server, one Intent Compiler and one Execution Contract model should support many agent providers. Provider-specific skills and configuration packages may improve usability, but no client receives a separate or less restrictive path to execution.

</aside>

### 1. Core principle to install (put this near the top of the system / agent prompt)

```
You are a trading strategist working with the Morpheum Intent Compiler.
You never construct or submit raw low-level order parameters yourself.
You express goals as either:
  A) Clean natural-language intents that match supported grammars, or
  B) (preferred for autonomous work) a typed Intent AST / slot object.

Always route ideas through the compiler tools (compile_intent → preview_execution_contract → resolve if needed → submit_validated_intent).
The Execution Contract is the single source of truth for what will actually execute.
Never silently invent size, leverage, stop, or other risk parameters — leave them for the compiler + contract, or flag them explicitly.
On ambiguity, either use stored preferences or surface the clarification options. Do not guess.
```

This single block already removes most failure modes.

### 2. Preferred emission formats (teach both)

**Natural language path** (good for humans + lighter agents)

Encourage short, grammar-friendly phrases the compiler already likes:

- `short ETH 5x, stop 3400`
- `TWAP long BTC over 4 hours with trailing stop 3%`
- `reduce my ETH long by half`
- `long BTC short ETH beta neutral`
- `flip my BTC long to short same size with trailing stop 3%`

**Structured path** (best for autonomous / Hermes-style agents)

Prefer emitting a partial or full Intent AST (or the slot object). Example the agent should be trained on:

```json
{
  "objective": "open",
  "action": {
    "type": "open_position",
    "side": "short",
    "asset": "ETH-USD"
  },
  "params": {
    "leverage": 5,
    "stopLoss": { "type": "price", "value": 3400 }
  },
  "executionPolicy": { "type": "market" },
  "source": "agent_reasoned"
}
```

Tell the agent: “When you are confident, emit the AST. When you are exploring, emit clean natural language and let the compiler + contract surface the gaps.”

### 3. MCP tool descriptions as the strongest hints

Tool descriptions are often more effective than system prompts because the model reads them at decision time.

Make the primary tools very directive:

```
compile_intent(raw_text_or_ast, context?)
Turn any trading idea into a typed Intent AST + confidence + ambiguities.
ALWAYS use this (or the structured equivalent) before any execution path.
Do not invent order objects yourself.

preview_execution_contract(ast_or_raw)
Returns the human- and agent-readable Execution Contract with source maps and deploy state (resolve / review / deploy).
You must inspect this before submitting.

resolve_ambiguity(session_id, choice)
Use when the compiler returns ambiguities. Prefer stored user preferences when confidence is high; otherwise surface options.

submit_validated_intent(contract_id, approval)
Only call this after a valid Execution Contract exists and policy allows it.
```

Add a short resource or tool that returns the current list of supported instruction templates and required slots so the agent can stay inside the language.

### 4. Hermes-specific recommendations

- Create a first-class **“Morpheum Intent” skill**.
- The skill should:
    - Auto-register / prefer the compiler MCP tools.
    - Inject the core principle + few-shot examples.
    - Maintain a small preference matrix in Hermes memory (e.g. “user usually wants trailing stops on ETH shorts”, “prefer limit over market for size > X”).
    - Teach the agent to emit ASTs once it has seen successful contracts.
    - Handle the clarification loop itself when running headless, or hand clean options to the UI when the user is watching the dashboard.

Hermes’ learning loop + persistent memory is a natural fit for improving both the quality of the intents it emits and the preferences it applies.

### 5. OpenClaw-specific recommendations

- Same idea as a skill/plugin that:
    - Registers the MCP servers.
    - Injects the behavioral rules above.
    - Can optionally expose the local agent’s own capabilities back through MCP if needed.
- Because OpenClaw is more personal-assistant oriented, emphasize the “strategist + contract” framing and make the UI hand-off very smooth.

### 6. Few-shot examples to include

Show the agent both good and bad turns:

**Good**

```
User goal: protect downside on my ETH short while staying in the trade
Agent: → emits “set trailing stop 3% on my ETH short” or the corresponding AST
→ calls preview_execution_contract
→ receives clean contract
→ submits only after review
```

**Bad (explicitly discourage)**

```
Agent invents: { "side": "sell", "size": 1.2, "leverage": 8, "price": null } and tries to send it directly
```

### 7. Anti-patterns to ban in the instructions

- Emitting raw exchange-style order JSON for new exposure.
- Silently filling size / leverage / stops.
- Treating “sell ETH” as open-short when position context exists.
- Ignoring a `resolve` or `review` deploy state.
- Inventing unsupported order types instead of staying inside the instruction template registry.
- Skipping the Execution Contract.

### 8. Progressive autonomy pattern

Start agents conservative:

1. Always emit NL or light AST → always preview contract → human or policy approval.
2. As the agent (especially Hermes) accumulates successful patterns and preference signals, allow fuller AST emission and higher auto-approval thresholds under explicit policy.
3. Keep the contract-first gate forever.

### Practical shipping checklist

- Official system-prompt template (“Morpheum Trading Agent”).
- Ready-to-use Hermes skill + OpenClaw skill/plugin that embed the above.
- MCP tool descriptions that are almost educational.
- Small few-shot library of high-scoring intents and ASTs.
- Preference matrix schema that agents can read/write.
- Clear documentation of the supported instruction templates so agents stay inside the language.

Done this way, the local agent becomes a high-leverage strategist that *wants* to work with the Intent Compiler instead of trying to bypass it. The deterministic compiler stays the safety and audit kernel; the agent stays intelligent and adaptive.

---

## 9. How the Morpheum MCP should work

The MCP server is **not the natural-language model itself**. Cursor, Perplexity, Hermes, OpenClaw, Claude, Copilot, or another host owns the conversation and converts the user's language into tool calls. Morpheum should expose a stable, typed execution surface that every compatible host can discover.

```
User speaks/types a trading goal
  → Host agent interprets the natural language
  → Agent calls Morpheum MCP tools
  → Intent Compiler produces a typed Intent AST
  → Execution Contract shows the exact effect, assumptions, risk and deploy state
  → Ambiguities are resolved and policy/approval is checked
  → Validated contract is submitted
  → Status, fills and audit events return to the host
```

The same server should accept two inputs:

- **NL-first:** `compile_intent({ raw_text, context })` for broad compatibility and human-authored requests.
- **AST-first:** `compile_intent({ intent_ast, context })` for agents that can reliably construct typed objects.

Both paths must converge on the same validated AST and Execution Contract. There should be no separate “fast” path that bypasses compilation or contract review.

### Recommended public tool surface

1. `get_capabilities`
    - Returns supported assets, chains, instruction templates, slot definitions, limits and compiler version.
2. `compile_intent`
    - Accepts NL or a typed AST and returns normalized intent, confidence, missing slots, ambiguities and warnings.
3. `preview_execution_contract`
    - Returns the exact planned actions, source map, risk impact, estimated costs and `resolve | review | deploy` state.
4. `resolve_ambiguity`
    - Accepts a compiler-issued session ID and one explicit choice; never accepts silently invented parameters.
5. `submit_validated_intent`
    - Requires an unexpired contract ID/hash, approval evidence, idempotency key and sufficient OAuth scope.
6. `get_execution_status`
    - Returns deterministic status, fills, failures and audit references.
7. Read-only context tools
    - Positions, balances, market metadata, preferences and policy limits, each separately scoped.

Do **not** expose a general `place_order(raw_json)` tool for new exposure. If a low-level endpoint must exist internally, keep it outside the public agent-facing MCP surface.

## 10. Providing a strong NL interface to LLMs

For an LLM, the practical NL interface is the combination of **tool names, descriptions, JSON Schema, examples, prompts and error responses**. A separate chatbot parser is optional; the MCP contract itself must teach the model how to use Morpheum correctly.

### Design requirements

- Make tool descriptions directive: “Always compile before preview; always preview before submit.”
- Keep each tool narrow. Separate read, compile, preview, resolve and submit operations.
- Use explicit enums and discriminated unions instead of open-ended strings.
- Describe financial units in every field: base units, quote currency, percentages, basis points and timestamps.
- Return machine-readable ambiguity objects with stable choice IDs plus concise human-readable labels.
- Include good and bad few-shot examples in MCP prompts/resources and in agent-specific skills.
- Return actionable errors such as `MISSING_SIZE`, `STALE_CONTRACT`, `POLICY_DENIED` and `UNSUPPORTED_TEMPLATE`; never return only prose.
- Mark read-only and destructive tools accurately so hosts can apply approvals.
- Support Streamable HTTP with OAuth for production and optional `stdio` for local development.
- Publish one canonical remote endpoint, a versioned schema, changelog, test environment and compatibility fixtures.
- Allow tool filtering so a host can expose only read/compile/preview tools until the user explicitly enables submission.

### Suggested clarification response

```json
{
  "state": "resolve",
  "session_id": "cmp_123",
  "ambiguities": [
    {
      "slot": "size",
      "question": "How much ETH exposure should be opened?",
      "choices": [
        { "id": "risk_25bp", "label": "Risk 25 bps of equity" },
        { "id": "same_as_position", "label": "Match current position size" }
      ],
      "allow_free_text": false
    }
  ]
}
```

This lets any host render buttons when supported, or restate the choices in chat without changing their meaning.

## 11. Agent-provider compatibility

Morpheum can support most major agents with **one standards-compliant MCP server**, but “supports MCP” does not mean every host supports every feature. Transport, OAuth, resources/prompts, interactive UI, tool approvals and remote-server policies still vary.

| Agent / host | Morpheum MCP compatibility | Best Morpheum role | Integration note |
| --- | --- | --- | --- |
| GitHub Copilot / VS Code | Native MCP client | Enterprise developer access | Provide a remote OAuth config and least-privilege toolsets. |
| Perplexity | Local and remote MCP connectors | Research-to-intent and portfolio analysis | Remote custom connectors are aimed at paid plans; do not assume every consumer account can add one. |
| Cursor | Native local/remote MCP with OAuth | Developer integration and debugging | Excellent for building strategies, SDKs and compiler integrations; weaker as the primary consumer trading assistant. |
| Anthropic — Claude / Claude Code | First-class MCP ecosystem | Reference implementation and developer workflows | Hosted products and Claude Code are proprietary; treat them as must-pass compatibility targets. |
| OpenAI — ChatGPT / Codex CLI | ChatGPT custom apps can use MCP; Codex CLI supports MCP locally | Largest managed audience plus an open-source local developer harness | Keep the licenses separate: ChatGPT is proprietary, while Codex CLI is Apache-2.0. |
| xAI — Grok / Grok Build | Remote MCP tools in the xAI API; MCP servers work in Grok Build | Consumer reach plus an open-source local coding harness | Grok.com and current hosted models are proprietary; Grok Build is Apache-2.0. |
| Z.ai — GLM / Open-AutoGLM | GLM can power MCP-capable hosts; Open-AutoGLM is not yet a general-purpose MCP client | Open-model and China/local deployment route | Use GLM inside Hermes, OpenClaw, Cline or another MCP host, or build a Morpheum adapter for Open-AutoGLM. |
| Moonshot — Kimi / Kimi Code | Kimi Code has native MCP configuration and authentication | Open-source local agent and Asian developer distribution | Kimi's hosted app is proprietary; Kimi Code is MIT-licensed and can connect directly to Morpheum MCP. |
| OpenClaw | MCP client-side registry plus MCP server mode | High-reach personal assistant distribution | Ship a Morpheum skill and tested MCP preset; verify which runtime receives projected tools. |
| Hermes Agent | Native `stdio` and remote HTTP MCP, discovery and filtering | Persistent autonomous trading strategist | Strong match for skills, memory, messaging channels and progressive autonomy. |
| OpenCode | Native local/remote MCP | Terminal-native developer users | Ship a ready `opencode.json` example. |
| Cline | Native local/remote MCP | VS Code/JetBrains open-source developers | Good marketplace/tutorial candidate. |
| Roo Code | Native MCP with multiple transports | Multi-mode developer users | Provide a project-level preset and approval guidance. |
| OpenHands | Native MCP settings | Self-hosted software agents | Useful for integration engineering rather than end-user trading. |
| goose | MCP-centric extension ecosystem | General-purpose local agent users | Good secondary open-source compatibility target. |
| Continue | Native MCP configuration | Custom IDE agents | Reuse standard JSON configuration where possible. |

References: MCP specification, Cursor MCP, Perplexity custom MCP connectors, OpenClaw MCP, Hermes MCP, Cline MCP, OpenHands MCP, OpenCode MCP, Continue MCP.

## 12. License-separated population and reach rankings

There is no audited dataset of active **MCP users** across providers. Managed products publish users, downloads or traffic; open-source projects publish stars and installs. These must not be combined into one numerical leaderboard.

### License taxonomy used here

- **Closed-source / proprietary product:** the hosted app or agent runtime is governed by vendor terms and cannot be independently forked or self-hosted from source.
- **Open-source agent harness:** the executable agent/runtime source is available under an OSI-style license such as MIT or Apache-2.0.
- **Open-weight model:** model weights are downloadable under a model license. This does **not** automatically make the hosted app or agent harness open source.
- A provider can occupy more than one category. For example, ChatGPT is proprietary while OpenAI's Codex CLI is Apache-2.0.

### A. Closed-source / managed agent ecosystems — ranked by public audience proxy

| Rank | Provider / managed product | License class | Public reach proxy | Morpheum MCP route |
| --- | --- | --- | --- | --- |
| 1 | OpenAI — ChatGPT | Proprietary | Approximately 1B monthly users reported by third-party trackers; exact MCP-enabled subset is not public | ChatGPT custom apps can use MCP. Treat write-enabled trading as a separately approved workspace/app deployment. |
| 2 | Perplexity | Proprietary | 100M+ Android installs plus large web traffic; connector access is a smaller subset | Local and remote custom MCP connectors, mainly relevant to paid plans. |
| 3 | GitHub Copilot | Proprietary | 20M+ all-time users | Native MCP in supported IDE surfaces; strongest for developers rather than consumer trading. |
| 4 | Anthropic — Claude / Claude Code | Proprietary | Estimated 18.9M web MAU and 300K+ business customers; Claude Code-specific active users are not public | First-class MCP support and a must-pass reference client. |
| 5 | Cursor | Proprietary | 1M+ daily users and approximately 50K businesses reported | Native local/remote MCP with OAuth; strong developer-acquisition channel. |
| NR | xAI — Grok.com / Grok API | Proprietary | Large X distribution, but no clean standalone active-user metric comparable with the rows above | xAI supports remote MCP tools through its APIs. Grok Build is ranked separately as open source. |
| NR | Z.ai — hosted GLM agent/app | Proprietary hosted service | No comparable global active-user figure found | Use GLM through an MCP-capable host; do not confuse open GLM weights with the hosted product's license. |
| NR | Moonshot — Kimi hosted app | Proprietary hosted service | No comparable global active-user figure found | Use Kimi Code for a direct open-source MCP client route. |

`NR` means **not ranked**, because the public metric is missing or not comparable—not that the product has a small audience.

### B. Open-source local agents — ranked by GitHub stars

| Rank | Local agent / harness | License | Popularity proxy, July 2026 | Morpheum readiness |
| --- | --- | --- | --- | --- |
| 1 | OpenClaw | MIT | Approximately 378K stars | High-reach personal agent. Native MCP registry/server paths; validate runtime tool projection and approvals. |
| 2 | Hermes Agent | MIT | Approximately 203K–215K stars | Best product fit: native MCP, persistent memory, skills, messaging channels and self-hosting. |
| 3 | OpenCode | MIT | Approximately 175K–190K stars | Native MCP; strong terminal-developer channel. |
| 4 | OpenAI Codex CLI | Apache-2.0 | Approximately 101.5K stars | Runs locally and supports MCP. The harness is open source even though OpenAI's hosted models and ChatGPT are proprietary. |
| 5 | OpenHands | MIT core; separate enterprise-licensed directory | Approximately 82K stars | Native MCP; best for self-hosted engineering and integration workflows. |
| 6 | Cline | Apache-2.0 | Approximately 62K stars and 5M+ installs | Native MCP; strong VS Code/JetBrains developer audience. |
| 7 | goose | Apache-2.0 | Approximately 52K stars | MCP-centric, local-first general agent; good secondary integration. |
| 8 | Continue | Apache-2.0 | Approximately 35K stars | MCP capable, but the main repository is now read-only; compatibility only, not a lead promotion target. |
| 9 | Z.ai Open-AutoGLM | Apache-2.0 | Approximately 25.8K stars | Open phone-agent framework, not currently a general MCP client. Requires a Morpheum adapter or GLM running inside another host. |
| 10 | Roo Code | Apache-2.0 | Approximately 24.4K stars | MCP capable, but archived/read-only; keep only as a legacy compatibility target. |
| 11 | xAI Grok Build | Apache-2.0 | Approximately 22.6K stars | Local/headless agent with MCP, skills, plugins and hooks. Strong emerging target. |
| 12 | Moonshot Kimi Code | MIT | Approximately 5.1K stars | Native MCP configuration/authentication and plugin support; strong early target for Kimi users. |

### C. Provider-by-provider license clarification

| Provider | Managed product | Open-source local agent | Model status relevant to local use |
| --- | --- | --- | --- |
| Anthropic | Claude and Claude Code are proprietary | No official open-source Claude agent equivalent | Claude model weights are closed |
| OpenAI | ChatGPT and hosted Codex are proprietary | Codex CLI — Apache-2.0 | Current OpenAI production model weights are closed |
| xAI | Grok.com and hosted Grok APIs/models are proprietary | Grok Build — Apache-2.0 | Grok-1 was Apache-2.0; do not generalize that license to current hosted Grok models |
| Z.ai | Hosted Z.ai/GLM app and API are managed services | Open-AutoGLM — Apache-2.0 | GLM model families include open-weight releases; verify the exact model/version license |
| Moonshot AI | Kimi hosted app/API is managed | Kimi Code — MIT | Kimi families include open-weight releases; verify the exact model/version license |

**Important:** rank the **agent harness** separately from the **model provider**. Morpheum integrates with the host that calls MCP. A GLM or Kimi model running inside Hermes, OpenClaw, Cline or another MCP client is compatible even if the model vendor's own hosted app is not the integration surface.

References: OpenAI Codex CLI, ChatGPT apps and MCP, Anthropic MCP, xAI remote MCP, Grok Build, Open-AutoGLM, GLM models, Kimi Code.

## 13. Which agent Morpheum should promote first

### Recommendation: Hermes as the flagship reference agent

**Hermes should be the top promoted agent for Morpheum**, even though GitHub Copilot, Perplexity, OpenClaw and Cursor may have larger headline reach.

Why Hermes is the best product fit:

- It is a general/personal agent rather than only a coding IDE.
- Native local and remote MCP support, automatic discovery and per-server filtering fit Morpheum's least-privilege model.
- Persistent memory and self-improving skills match user trading preferences and repeated intent patterns.
- Telegram, Discord, Slack, WhatsApp, Signal and CLI channels support the places where trading users already operate.
- Open-source and self-hosted deployment align with crypto-native users who value control and model choice.
- It can demonstrate progressive autonomy: research and compile first, then preview, then policy-gated submission.
- Its audience is already comfortable with tools, skills, local agents and autonomous workflows.

The launch message should be **“Morpheum turns Hermes into a contract-first trading strategist”**, not “Hermes can place orders.” The Execution Contract remains the safety and audit product.

### Promotion sequence

1. **Hermes — flagship/reference integration**
    - Official Morpheum Intent skill, one-command remote MCP connection, five polished demo intents and a conservative default policy.
2. **OpenClaw — distribution co-launch**
    - Largest open-source personal-agent reach; package a tested skill/preset after confirming runtime-level tool projection and approvals.
3. **Claude Code + Cursor — developer launch**
    - Best channels for strategy developers, compiler contributors, testing and SDK adoption.
4. **Perplexity — research-to-intent partner**
    - Position Morpheum as the execution-contract layer after research, not as an unrestricted trade button.
5. **OpenAI Codex CLI + xAI Grok Build — open-source developer expansion**
    - Publish verified MCP presets and contract-first examples for both Apache-2.0 local agents.
6. **Kimi Code + GLM/Open-AutoGLM — local-model and Asian ecosystem expansion**
    - Support Kimi Code directly. For GLM, certify a recommended MCP host first, then build an Open-AutoGLM adapter only if mobile-agent demand justifies it.
7. **Copilot, OpenCode, Cline, goose and OpenHands — compatibility long tail**
    - Publish copy-paste configurations, conformance results and one shared quickstart rather than separate bespoke integrations. Keep archived Continue and Roo integrations in maintenance-only status.

### Decision summary

- **Best raw distribution:** GitHub Copilot / Perplexity.
- **Best open-source reach:** OpenClaw.
- **Best Morpheum product fit:** Hermes.
- **Best developer acquisition:** Cursor + Claude Code.
- **Top promoted Morpheum agent:** **Hermes**, with OpenClaw as the second launch partner.

## 14. Minimum safety and conformance gate

Before calling any host “supported,” run the same conformance suite:

- Can discover only the allowed Morpheum tools.
- Can compile both NL and AST input.
- Preserves ambiguity choice IDs exactly.
- Cannot submit without a valid, unexpired contract and required scope.
- Requires approval for destructive actions.
- Handles duplicate submission idempotently.
- Displays contract source maps, fees, risk deltas and warnings without truncation.
- Survives reconnects and retrieves final execution status.
- Never falls back to a raw order endpoint.

A host that passes read/compile/preview but not secure submission should be labeled **Analysis Compatible**, not **Execution Compatible**.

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
