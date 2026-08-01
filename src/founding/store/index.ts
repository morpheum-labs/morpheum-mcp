import { resolveDatabaseUrl } from "../config.ts";
import { MemoryFoundingStore } from "./memory.ts";
import { PostgresFoundingStore } from "./postgres.ts";
import type { FoundingStore } from "./types.ts";

export type { FoundingStore } from "./types.ts";
export { MemoryFoundingStore } from "./memory.ts";
export { PostgresFoundingStore } from "./postgres.ts";

let singleton: FoundingStore | null = null;

/**
 * Resolve SSOT store:
 * - DATABASE_URL / MORPHEUM_DATABASE_URL / deployprivaate/cf.yaml → Postgres
 * - otherwise Memory (local tests / offline)
 */
export async function createFoundingStore(opts?: {
  databaseUrl?: string;
  forceMemory?: boolean;
}): Promise<FoundingStore> {
  if (opts?.forceMemory) {
    const store = new MemoryFoundingStore();
    await store.migrate();
    return store;
  }

  const url = opts?.databaseUrl ?? (await resolveDatabaseUrl());
  if (!url) {
    console.error(
      "[founding] no DATABASE_URL — using in-memory store (not durable)",
    );
    const store = new MemoryFoundingStore();
    await store.migrate();
    return store;
  }

  const store = new PostgresFoundingStore(url);
  await store.migrate();
  console.error("[founding] Postgres SSOT store ready");
  return store;
}

export async function getFoundingStore(): Promise<FoundingStore> {
  if (!singleton) {
    singleton = await createFoundingStore();
  }
  return singleton;
}

export async function setFoundingStoreForTests(
  store: FoundingStore | null,
): Promise<void> {
  if (singleton) await singleton.close();
  singleton = store;
}
