import { createMcpHandler } from "@modelcontextprotocol/server";
import { createMcpHonoApp } from "@modelcontextprotocol/hono";
import type { Context } from "hono";
import { createMorpheumServer } from "../mcp/create-server.ts";
import { buildAgentCard } from "../a2a/index.ts";
import { buildDidDocument } from "../did/index.ts";
import { createX402Routes, x402Middleware } from "../x402/index.ts";
import { defaultGatewayConfig, type GatewayConfig } from "./config.ts";

type McpHonoEnv = { Variables: { parsedBody?: unknown } };

export class GatewayBuilder {
  private config: GatewayConfig = defaultGatewayConfig();

  withConfig(partial: Partial<GatewayConfig>): this {
    this.config = defaultGatewayConfig({ ...this.config, ...partial });
    return this;
  }

  withHost(host: string): this {
    this.config.host = host;
    return this;
  }

  withPort(port: number): this {
    this.config.port = port;
    return this;
  }

  withPaymentRequired(required: boolean): this {
    this.config.x402.require_payment = required;
    return this;
  }

  enableProtocol(
    name: keyof GatewayConfig["protocols"],
    enabled = true,
  ): this {
    this.config.protocols[name] = enabled;
    return this;
  }

  build(): Gateway {
    return new Gateway(this.config);
  }
}

export class Gateway {
  readonly config: GatewayConfig;
  private readonly mcpHandler;
  private readonly app;

  constructor(config: GatewayConfig) {
    this.config = config;

    this.mcpHandler = createMcpHandler(() => createMorpheumServer(), {
      onerror: (err) => {
        console.error("[mcp]", err);
      },
    });

    // createMcpHonoApp arms Host/Origin validation for localhost binds
    this.app = createMcpHonoApp({
      host: config.host,
      allowedHosts:
        config.host === "0.0.0.0" || config.host === "::"
          ? ["127.0.0.1", "localhost", "[::1]"]
          : undefined,
    });

    this.app.use("*", x402Middleware(config.x402));

    this.app.get("/health", (c) =>
      c.json({
        ok: true,
        name: "morpheum-mcp",
        version: "0.1.0",
        protocols: config.protocols,
        compiler: "@morpheum/intentcompiler",
      }),
    );

    if (config.protocols.mcp) {
      this.app.all("/mcp", (c: Context<McpHonoEnv>) =>
        this.mcpHandler.fetch(c.req.raw, {
          parsedBody: c.get("parsedBody"),
        }),
      );
    }

    if (config.protocols.a2a) {
      this.app.get("/a2a", (c) => {
        const base = config.publicBaseUrl ?? c.req.url.replace(/\/a2a.*/, "");
        return c.json(buildAgentCard(base));
      });
    }

    if (config.protocols.did) {
      this.app.get("/did/:agentId", (c) => {
        const agentId = c.req.param("agentId");
        const base = config.publicBaseUrl ?? new URL(c.req.url).origin;
        return c.json(buildDidDocument(agentId, base));
      });
    }

    if (config.protocols.x402) {
      const x402 = createX402Routes(config.x402);
      this.app.post("/x402/pay", (c) => x402.pay(c.req.raw));
    }
  }

  get fetch() {
    return this.app.fetch.bind(this.app);
  }

  async listen(): Promise<ReturnType<typeof Bun.serve>> {
    const server = Bun.serve({
      hostname: this.config.host,
      port: this.config.port,
      fetch: this.fetch,
    });

    console.error(
      `[morpheum] gateway listening on http://${this.config.host}:${this.config.port}`,
    );
    console.error(
      `[morpheum] MCP:  http://${this.config.host}:${this.config.port}/mcp`,
    );
    console.error(`[morpheum] compiler: @morpheum/intentcompiler`);
    if (this.config.protocols.a2a) {
      console.error(
        `[morpheum] A2A:  http://${this.config.host}:${this.config.port}/a2a`,
      );
    }
    if (this.config.protocols.did) {
      console.error(
        `[morpheum] DID:  http://${this.config.host}:${this.config.port}/did/${this.config.agentId}`,
      );
    }
    if (this.config.protocols.x402) {
      console.error(
        `[morpheum] x402: http://${this.config.host}:${this.config.port}/x402/pay (require_payment=${this.config.x402.require_payment})`,
      );
    }

    return server;
  }

  async close(): Promise<void> {
    await this.mcpHandler.close();
  }
}

export function createGateway(overrides?: Partial<GatewayConfig>): Gateway {
  return new GatewayBuilder().withConfig(overrides ?? {}).build();
}
