export interface Env {
  DB: D1Database;
  SESSION_KV: KVNamespace;
  AI?: {
    run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
  };
  ENCRYPTION_SECRET: string;
  AI_MODEL?: string;
}
