import type { KnowledgeEntry } from "../shared/types";

const NAME_PATTERN = /^[\w.-]+$/;

async function fetchAsset(assets: Fetcher, path: string): Promise<Response> {
  return assets.fetch(`https://assets.internal${path}`);
}

export async function listKnowledge(
  assets: Fetcher,
): Promise<KnowledgeEntry[]> {
  const res = await fetchAsset(assets, "/knowledge/manifest.json");
  if (!res.ok) return [];
  return res.json<KnowledgeEntry[]>();
}

export async function readKnowledge(
  assets: Fetcher,
  name: string,
): Promise<string | null> {
  if (!NAME_PATTERN.test(name)) return null;
  const res = await fetchAsset(assets, `/knowledge/${name}.md`);
  if (!res.ok) return null;
  return res.text();
}

/** 選択されたナレッジ名の配列から本文を読み込む(存在しないものは無視) */
export async function loadKnowledgeDocs(
  assets: Fetcher,
  names: string[],
): Promise<string[]> {
  const docs = await Promise.all(
    names.slice(0, 20).map((name) => readKnowledge(assets, name)),
  );
  return docs.filter((d): d is string => d !== null);
}
