// knowledge/*.md を走査し、内容とメタ情報を埋め込んだ TS モジュールを生成する(ビルド前に実行)。
// knowledge/ は静的アセット(dist/web)の外に置き、認証済み API 経由でのみ配信する。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const KNOWLEDGE_DIR = "knowledge";
const OUT_FILE = "src/worker/generated/knowledge-data.ts";

const entries = [];
if (existsSync(KNOWLEDGE_DIR)) {
  const files = readdirSync(KNOWLEDGE_DIR)
    .filter((f) => f.toLowerCase().endsWith(".md"))
    .sort();
  for (const file of files) {
    const content = readFileSync(path.join(KNOWLEDGE_DIR, file), "utf8");
    const name = file.replace(/\.md$/i, "");
    const heading = content.match(/^#\s+(.+)$/m);
    entries.push({ name, title: heading ? heading[1].trim() : name, content });
  }
}

const out = `// このファイルは scripts/build-knowledge.mjs が knowledge/*.md から自動生成します。直接編集しないでください。
export interface KnowledgeEntry {
  name: string;
  title: string;
  content: string;
}

export const KNOWLEDGE: KnowledgeEntry[] = ${JSON.stringify(entries, null, 2)};
`;

mkdirSync(path.dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, out);
console.log(`knowledge: ${entries.length} 件を ${OUT_FILE} に埋め込みました`);
