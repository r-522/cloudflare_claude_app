export interface Env {
  DB: D1Database;
  // wrangler secret で設定する(コードや設定ファイルには書かない)
  ANTHROPIC_API_KEY: string;
  ACCESS_CODE: string;
}
