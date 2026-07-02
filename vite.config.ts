import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

interface KnowledgeEntry {
  name: string;
  title: string;
  size: number;
}

// knowledge/*.md をビルド成果物に含め、一覧用の manifest.json を生成する
function knowledgeAssets(): Plugin {
  return {
    name: "knowledge-assets",
    apply: "build",
    generateBundle() {
      const dir = path.join(rootDir, "knowledge");
      const files = fs.existsSync(dir)
        ? fs.readdirSync(dir).filter((f) => f.endsWith(".md"))
        : [];
      const manifest: KnowledgeEntry[] = [];
      for (const file of files) {
        const content = fs.readFileSync(path.join(dir, file), "utf-8");
        const name = file.replace(/\.md$/, "");
        const heading = content.match(/^#\s+(.+)$/m);
        manifest.push({
          name,
          title: heading ? heading[1].trim() : name,
          size: Buffer.byteLength(content, "utf-8"),
        });
        this.emitFile({
          type: "asset",
          fileName: `knowledge/${file}`,
          source: content,
        });
      }
      this.emitFile({
        type: "asset",
        fileName: "knowledge/manifest.json",
        source: JSON.stringify(manifest, null, 2),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), knowledgeAssets()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          markdown: ["react-markdown", "remark-gfm", "rehype-highlight"],
        },
      },
    },
  },
});
