// フロントエンドをビルドして dist/web に出力する(Workers Static Assets の配信ディレクトリ)
import { copyFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist/web", { recursive: true });

await build({
  entryPoints: ["src/web/main.ts"],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2020"],
  outfile: "dist/web/main.js",
  logLevel: "info",
});

copyFileSync("src/web/index.html", "dist/web/index.html");
copyFileSync("src/web/style.css", "dist/web/style.css");
console.log("web: dist/web にビルドしました");
