export interface Bindings {
  DB: D1Database;
  ASSETS: Fetcher;
  ANTHROPIC_API_KEY: string;
}

export type AppEnv = { Bindings: Bindings };
