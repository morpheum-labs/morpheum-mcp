/**
 * Apply founding SSOT migrations.
 *
 *   bun run scripts/migrate.ts
 *
 * Uses DATABASE_URL / MORPHEUM_DATABASE_URL / deployprivaate/cf.yaml
 */
import { resolveDatabaseUrl } from "../src/founding/config.ts";
import { PostgresFoundingStore } from "../src/founding/store/postgres.ts";

const url = await resolveDatabaseUrl();
if (!url) {
  console.error("No database URL configured.");
  process.exit(1);
}

// Never print credentials
const host = (() => {
  try {
    return new URL(url).host;
  } catch {
    return "(unparsed)";
  }
})();

console.error(`[migrate] connecting to ${host}`);
const store = new PostgresFoundingStore(url);
await store.migrate();
await store.close();
console.error("[migrate] ok — 001_founding_ssot");
