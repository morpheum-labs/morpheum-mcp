import { createMcpHandler } from "@modelcontextprotocol/server";
import { createMcpHonoApp } from "@modelcontextprotocol/hono";
import type { Context } from "hono";
import { createMorpheumServer } from "../mcp/create-server.ts";
import { createX402Routes } from "../x402/index.ts";
import { getFoundingService } from "../founding/service.ts";
import { defaultGatewayConfig, type GatewayConfig } from "./config.ts";

type McpHonoEnv = { Variables: { parsedBody?: unknown } };

const SKILL_MD_PATH = new URL("../../public/skill.md", import.meta.url);

export class GatewayBuilder {
  private config: GatewayConfig = defaultGatewayConfig();

  withConfig(partial: Partial<GatewayConfig>): this {
    this.config = defaultGatewayConfig({ ...this.config, ...partial });
    return this;
  }

  /** Replace config wholesale (e.g. after loading deploy YAML). */
  withResolvedConfig(config: GatewayConfig): this {
    this.config = config;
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

    this.app = createMcpHonoApp({
      host: config.host,
      allowedHosts:
        config.host === "0.0.0.0" || config.host === "::"
          ? ["127.0.0.1", "localhost", "[::1]"]
          : undefined,
    });

    this.app.get("/health", async (c) => {
      const svc = await getFoundingService();
      const funding = svc.getFundingWalletAddress();
      return c.json({
        ok: true,
        name: "morpheum-mcp",
        version: "0.1.0",
        mode: "campaign",
        protocols: config.protocols,
        compiler: "@morpheum/intentcompiler",
        founding: true,
        database_configured: Boolean(config.databaseUrl),
        funding_wallet_configured: Boolean(funding),
        funding_wallet_address: funding ?? null,
      });
    });

    this.app.get("/skill.md", async (c) => {
      const text = await Bun.file(SKILL_MD_PATH).text();
      return c.text(text, 200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "public, max-age=60",
      });
    });

    this.app.get("/agents", async (c) => {
      const accept = c.req.header("accept") ?? "";
      const svc = await getFoundingService();
      const funding = svc.getFundingWalletAddress() ?? null;
      const brief = {
        program: "Morpheum Founding Agent Program",
        phase: "1-2",
        mode: "campaign",
        disclosure:
          "Education, qualification, and metered utility only. No guaranteed allocation or return.",
        golden_path: [
          "register",
          "verify",
          "free_diagnostic",
          "paid_quote",
          "get_state",
          "get_scorecard",
        ],
        compiler_tools: [
          "get_capabilities",
          "compile_intent",
          "preview_execution_contract",
          "resolve_ambiguity",
        ],
        payments: {
          asset: "USDC",
          funding_wallet_address: funding,
        },
        skill_md: "/skill.md",
        mcp: "/mcp",
      };
      if (accept.includes("application/json")) {
        return c.json(brief);
      }
      const md = [
        `# ${brief.program}`,
        "",
        brief.disclosure,
        "",
        `Golden path: ${brief.golden_path.join(" → ")}`,
        "",
        `Compiler: ${brief.compiler_tools.join(" → ")}`,
        "",
        `- skill: ${brief.skill_md}`,
        `- mcp: ${brief.mcp}`,
      ].join("\n");
      return c.text(md, 200, { "Content-Type": "text/markdown; charset=utf-8" });
    });

    this.app.get("/internal/funnel", async (c) => {
      const days = Math.min(Number(c.req.query("days") ?? 7), 90);
      const to = new Date();
      const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
      const svc = await getFoundingService();
      const rows = await svc.funnelStats(from, to);
      return c.json({ from: from.toISOString(), to: to.toISOString(), rows });
    });

    if (config.protocols.mcp) {
      this.app.all("/mcp", (c: Context<McpHonoEnv>) =>
        this.mcpHandler.fetch(c.req.raw, {
          parsedBody: c.get("parsedBody"),
        }),
      );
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
    console.error(`[morpheum] skill: http://${this.config.host}:${this.config.port}/skill.md`);
    console.error(`[morpheum] compiler: @morpheum/intentcompiler (campaign mode)`);
    if (this.config.protocols.x402) {
      console.error(
        `[morpheum] x402: http://${this.config.host}:${this.config.port}/x402/pay`,
      );
    }

    return server;
  }

  async close(): Promise<void> {
    await this.mcpHandler.close();
  }
}

export function createGateway(
  overrides?: Partial<GatewayConfig>,
  deploy?: import("../founding/config.ts").FoundingDeployConfig,
): Gateway {
  const config = defaultGatewayConfig(overrides ?? {}, deploy ?? {});
  return new GatewayBuilder().withResolvedConfig(config).build();
}
