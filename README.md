# Claude Workspace

Claude API を利用した Web アプリケーションです。以下の 3 つの画面があります。

- **Chat** — ストリーミング対応のチャット。モデル / Thinking / Effort / Knowledge を切り替え可能
- **Loop** — 指定した日時にプロンプトを自動実行するタスク管理(Cron Trigger で実行)
- **Knowledge** — `knowledge/` フォルダ内の Markdown を一覧・閲覧・選択(選択分は System Prompt に結合)

このドキュメントでは **Cloudflare の Web 版ダッシュボードからデプロイする手順のみ** を説明します。

---

## 事前に用意するもの

| 必要なもの | 入手先 |
|---|---|
| Cloudflare アカウント | https://dash.cloudflare.com/sign-up |
| GitHub アカウント | https://github.com/signup |
| Anthropic API キー | https://console.anthropic.com/ の「API Keys」から作成 |

---

## 手順 1. コードを GitHub に push する

Cloudflare ダッシュボードのデプロイ機能は Git リポジトリと連携して動作します。
まず、このプロジェクト一式を GitHub のリポジトリに push してください。

1. GitHub で新しいリポジトリを作成する(Private で可)
2. このフォルダの内容をそのままリポジトリに push する

> 以降の手順の途中(手順 2)で `wrangler.jsonc` を 1 か所書き換えて push し直します。

---

## 手順 2. D1 データベースを作成する

チャット履歴・Loop タスク・設定の保存に Cloudflare D1 を使用します。

1. https://dash.cloudflare.com/ にログインする
2. 左メニューの **「ストレージとデータベース」→「D1 SQL データベース」** を開く
3. **「作成」** ボタンをクリックする
4. データベース名に `claude-workspace-db` と入力して **「作成」** をクリックする
5. 作成後の画面に表示される **「データベース ID」**(UUID 形式の文字列)をコピーする
6. プロジェクトの `wrangler.jsonc` を開き、次の箇所を書き換える

   ```jsonc
   "d1_databases": [
     {
       "binding": "DB",
       "database_name": "claude-workspace-db",
       "database_id": "REPLACE_WITH_YOUR_D1_DATABASE_ID"  // ← ここにコピーした ID を貼り付ける
     }
   ],
   ```

7. 変更をコミットして GitHub に push する

> **テーブル作成は不要です。** アプリが初回アクセス時に自動でテーブルを作成します(冪等)。

---

## 手順 3. Worker を作成してリポジトリと連携する

1. ダッシュボード左メニューの **「コンピューティング (Workers)」→「Workers & Pages」** を開く
2. **「作成」** ボタンをクリックする
3. **「Workers」** タブの **「リポジトリをインポートする」** を選択する
4. **「GitHub アカウントを接続」** をクリックし、GitHub の認可画面でリポジトリへのアクセスを許可する
5. 一覧から手順 1 で作成したリポジトリを選択する
6. セットアップ画面で以下を設定する

   | 項目 | 設定値 |
   |---|---|
   | プロジェクト名 | `claude-workspace`(任意) |
   | ビルドコマンド | `npm run build` |
   | デプロイコマンド | `npx wrangler deploy` |

7. **「作成とデプロイ」** をクリックする
8. ビルドログが流れ、数分でデプロイが完了する

デプロイが完了すると `https://claude-workspace.<アカウント名>.workers.dev` のような URL が発行されます。

> `wrangler.jsonc` に定義済みの Cron Trigger(毎分実行)と D1 バインディングは、
> デプロイ時に自動で適用されます。

---

## 手順 4. Anthropic API キーを設定する

API キーはシークレットとしてサーバー側にのみ保存され、クライアントには一切送信されません。

1. デプロイした Worker(`claude-workspace`)の画面を開く
2. **「設定」タブ →「変数とシークレット」** を開く
3. **「追加」** をクリックし、以下を入力する

   | 項目 | 設定値 |
   |---|---|
   | 型 | **シークレット** |
   | 変数名 | `ANTHROPIC_API_KEY` |
   | 値 | Anthropic Console で作成した API キー(`sk-ant-...`) |

4. **「デプロイ」** をクリックして反映する

---

## 手順 5. 動作確認

1. Worker の URL(`https://claude-workspace.<アカウント名>.workers.dev`)をブラウザで開く
2. **Chat** 画面でメッセージを送信し、ストリーミングで応答が返ることを確認する
3. **Loop** 画面でタスクを作成し(実行日時を数分後に設定)、時刻経過後に「実行済」となり結果が閲覧できることを確認する
4. **Knowledge** 画面に `sample.md` が表示されることを確認する

---

## Knowledge(ナレッジ)の追加方法

1. リポジトリの `knowledge/` フォルダに Markdown ファイル(`.md`)を追加する

   ```
   knowledge/
   ├── sample.md
   └── my-document.md   ← 追加
   ```

2. コミットして GitHub に push する
3. push をトリガーに自動でビルド・デプロイが実行される
4. デプロイ完了後、Knowledge 画面に新しいファイルが表示される

チャット画面のツールバー、または Knowledge 画面でファイルを選択すると、
その内容が System Prompt に結合された状態で会話できます(複数選択可)。

---

## 以降の更新について

GitHub の既定ブランチに push するたびに、自動でビルドとデプロイが実行されます。
ダッシュボードの Worker 画面 →「デプロイ」タブからビルド履歴とログを確認できます。

## トラブルシューティング

| 症状 | 確認すること |
|---|---|
| デプロイが失敗する | `wrangler.jsonc` の `database_id` が手順 2 の ID に書き換わっているか |
| チャット送信で「API キーが無効です」と表示される | 手順 4 のシークレット `ANTHROPIC_API_KEY` が正しく設定されているか |
| Loop タスクが実行されない | Worker の「設定」→「トリガーイベント」に Cron Trigger(`* * * * *`)が表示されているか |
| Knowledge が表示されない | `knowledge/` フォルダの `.md` ファイルが push され、デプロイが完了しているか |
