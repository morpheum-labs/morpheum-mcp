/**
 * Deploy config: env wins, then optional gitignored deployprivaate/cf.yaml.
 * Never commit secrets — /deployprivaate is gitignored.
 */

export interface FoundingDeployConfig {
  public_url?: string;
  hostname?: string;
  port?: number;
  database_url?: string;
  credentials_encryption_key?: string;
  /** Wallet that receives campaign USDC payments (payee). */
  funding_wallet_address?: string;
}

function parseYamlLite(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([A-Za-z0-9_]+)\s*:\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

export async function loadDeployYaml(
  path = `${import.meta.dir}/../../deployprivaate/cf.yaml`,
): Promise<FoundingDeployConfig> {
  const file = Bun.file(path);
  if (!(await file.exists())) return {};
  const parsed = parseYamlLite(await file.text());
  return {
    public_url: parsed.public_url,
    hostname: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : undefined,
    database_url: parsed.database_url,
    credentials_encryption_key: parsed.credentials_encryption_key,
    funding_wallet_address: parsed.funding_wallet_address,
  };
}

/**
 * Payee wallet for campaign payments.
 * FUNDING_WALLET_ADDRESS / MORPHEUM_FUNDING_WALLET_ADDRESS → cf.yaml funding_wallet_address
 */
export async function resolveFundingWalletAddress(): Promise<string | undefined> {
  const fromEnv =
    process.env.FUNDING_WALLET_ADDRESS?.trim() ||
    process.env.MORPHEUM_FUNDING_WALLET_ADDRESS?.trim();
  if (fromEnv) return fromEnv;
  const yaml = await loadDeployYaml();
  return yaml.funding_wallet_address?.trim() || undefined;
}

/**
 * Resolve database URL: DATABASE_URL → MORPHEUM_DATABASE_URL → cf.yaml.
 */
export async function resolveDatabaseUrl(): Promise<string | undefined> {
  const fromEnv =
    process.env.DATABASE_URL?.trim() ||
    process.env.MORPHEUM_DATABASE_URL?.trim();
  if (fromEnv) return fromEnv;
  const yaml = await loadDeployYaml();
  return yaml.database_url?.trim() || undefined;
}

export async function resolveFoundingRuntimeConfig(): Promise<{
  databaseUrl?: string;
  publicUrl?: string;
  host?: string;
  port?: number;
  encryptionKey?: string;
  fundingWalletAddress?: string;
}> {
  const yaml = await loadDeployYaml();
  const hostPort = yaml.hostname?.includes(":")
    ? yaml.hostname.split(":")
    : [yaml.hostname, undefined];

  return {
    databaseUrl:
      process.env.DATABASE_URL?.trim() ||
      process.env.MORPHEUM_DATABASE_URL?.trim() ||
      yaml.database_url,
    publicUrl:
      process.env.MORPHEUM_PUBLIC_URL?.trim() || yaml.public_url,
    host:
      process.env.MORPHEUM_HOST?.trim() ||
      (hostPort[0] && hostPort[0] !== "localhost" ? hostPort[0] : undefined) ||
      undefined,
    port:
      Number(process.env.MORPHEUM_PORT) ||
      yaml.port ||
      (hostPort[1] ? Number(hostPort[1]) : undefined) ||
      undefined,
    encryptionKey:
      process.env.CREDENTIALS_ENCRYPTION_KEY?.trim() ||
      process.env.MORPHEUM_CREDENTIALS_ENCRYPTION_KEY?.trim() ||
      yaml.credentials_encryption_key,
    fundingWalletAddress: await resolveFundingWalletAddress(),
  };
}
