# Claude チャット(Cloudflare Workers)

Web 版を Cloudflare へデプロイする手順です。

## 1. 前提

- Node.js 20 以上(npm を含む)
- Cloudflare アカウント

## 2. 依存関係のインストール

```bash
npm install
```

## 3. Cloudflare へログイン

```bash
npx wrangler login
```

## 4. D1 データベースの作成

```bash
npx wrangler d1 create claude-chat-db
```

出力に表示される `database_id` を、`wrangler.jsonc` の `d1_databases` にある `database_id` へ転記します。

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "claude-chat-db",
    "database_id": "ここに出力された database_id を貼り付ける"
  }
]
```

## 5. マイグレーションの適用

```bash
npx wrangler d1 migrations apply claude-chat-db --remote
```

`--remote` は必須です(付けないと本番の D1 には適用されません)。

## 6. デプロイ

```bash
npm run deploy
```

フロントエンドのビルドから `wrangler deploy` までが 1 コマンドで実行されます。毎分の Cron Trigger は `wrangler.jsonc` の設定から自動で反映されます(追加の操作は不要です)。

## 7. シークレットの設定

```bash
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ACCESS_CODE
```

いずれも即時反映され、再デプロイは不要です。

## 8. アクセス

手順 6 の出力に表示された URL(`https://claude-chat.<サブドメイン>.workers.dev`)を開き、`ACCESS_CODE` に設定した値を入力してログインします。
