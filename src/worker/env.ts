export interface Env {
  DB: D1Database;
  SESSION_KV: KVNamespace;
  AI?: {
    run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
  };
  ENCRYPTION_SECRET: string;
  AI_MODEL?: string;
  AGY_OAUTH_CLIENT_ID?: string;
  AGY_OAUTH_CLIENT_SECRET?: string;
}
