import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { defineConfig } from "electron-vite";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { APP_ENVS } from "./src/foundation/core/system/appEnv";
import { nativeHelpers } from "./scripts/native-helpers";
import { unhashedAssets } from "./src/foundation/core/http/rendererCache";
import { reactCompilerReport } from "./scripts/react-compiler-report.mjs";
import { devServerConnections } from "./scripts/dev-server-connections.mjs";
import { devTransformCache } from "./scripts/dev-transform-cache.mjs";
import { readBuildStamp } from "./scripts/build-stamp.mjs";

// コアの API サーバーのポート（開発時は Vite から /api をここへ転送する。開発用のポート: appEnv.ts）
const corePort = Number(process.env.KICKOFF_PORT ?? APP_ENVS.development.port);

// import のエイリアス（tsconfig.base.json の paths と同じ）。どのプロセスも @shared と @ を使う
const alias = { "@shared": resolve("src/shared"), "@": resolve("src") };

// 画面だけのエイリアス: docx-preview は package の exports に UMD のビルドを出していないので、ノートの Word の閉じた枠へ文字で渡す
// UMD（docx-preview/dist/docx-preview.min.js?raw）を読めるよう、dist への道を足す（src/features/notes/ui/document/viewers/useOfficeFrame.ts）。
// exceljs の画面向けの束（package の browser の dist/exceljs.min.js）は古いブラウザ向けの補い（core-js）を中に持ち、window の組み込みを差し替えうるので、
// 補いのない束（dist/exceljs.bare.min.js。Electron の画面は async などをそのまま動かせる）を読む（ノートの Excel の表。viewers/xlsxIo.ts）。
// monaco-editor は中のモジュール（esm/vs/…）を exports に出していないので、ファイルのエディタの既定のキーの一覧（files の monacoKeyList.ts）が読めるよう、
// ファイルへの道に直す（開発版の事前の束ねからも外す（下の optimizeDeps）。束ねると Monaco の登録簿が 2 つできて空の一覧を読む。型は monacoInternals.d.ts）
const resolveFrom = createRequire(import.meta.url).resolve;
const rendererAlias = [
  ...Object.entries(alias).map(([find, replacement]) => ({ find, replacement })),
  { find: /^docx-preview\/dist\//, replacement: `${dirname(resolveFrom("docx-preview"))}/` },
  { find: /^monaco-editor\/esm\//, replacement: `${resolve("node_modules/monaco-editor/esm")}/` },
  { find: /^exceljs$/, replacement: `${dirname(resolveFrom("exceljs"))}/dist/exceljs.bare.min.js` },
];

/**
 * 画面のビルドの終わりに、out/renderer/assets のファイルがすべて名前に中身のハッシュを持つかを確かめ、外れがあればビルドを失敗にする
 * （コアは /assets/ の下を 1 年・変わらないとして配る。ハッシュのないファイルが入ると、入れ替えたあとも古い中身を使い続ける。src/foundation/core/http/rendererCache.ts）
 */
function hashedAssetsOnly() {
  return {
    name: "kickoff-hashed-assets",
    apply: "build" as const,
    writeBundle(options: { dir?: string }) {
      const bad = unhashedAssets(readdirSync(resolve(options.dir ?? "out/renderer", "assets")));
      if (bad.length) throw new Error(`out/renderer/assets に、名前に中身のハッシュがないファイルがあります（public/assets/ に置かない）: ${bad.join(", ")}`);
    },
  };
}

// React Compiler（部品・hooks の値と描いた結果を自動で覚え、変わっていない所を描き直さない）。
// 最適化できなかった部品・hooks は報告にまとめ、許した一覧にないものが増えたらビルドを止める（scripts/react-compiler-report.mjs）。
// Vitest（vitest.config.ts）には入れない（画面のテストは純粋な関数だけで、通しても確かめるものが増えず遅くなるだけのため）
const compilerReport = reactCompilerReport({ allowList: "src/app/renderer/react-compiler-skips.json" });
// React Compiler の設定（logger のほか）。開発の変換の保存の指紋にも入れ、変えたら保存を使わずに変換し直す
const compilerOptions = {};
// Babel に通さないもの: node_modules（既定）と、文字として読む ?raw（Mermaid・Office の表示の部品など数 MB のスクリプトを、変換せずにそのまま文字にする）
const babelExclude = [/[\\/]node_modules[\\/]/, /\?raw$/];
// 開発（npm run dev）のときだけ、React Compiler の変換の結果を node_modules/.vite/dev-transform に保存し、次の起動で入力が同じなら使う
// （Vite は変換の結果をメモリにしか持たず、起動のたびに約 2,000 ファイルを変換し直すため。scripts/dev-transform-cache.mjs）。
// 指紋に入れる版は、変換の結果を左右するパッケージ（React Compiler・Babel・babel の工程・プリセットの持ち主）
const reactCompiler = devTransformCache(babel({ exclude: babelExclude, presets: [reactCompilerPreset({ ...compilerOptions, logger: compilerReport.logger })] }), {
  packages: ["babel-plugin-react-compiler", "@babel/core", "@rolldown/plugin-babel", "@vitejs/plugin-react"],
  config: { reactCompilerPreset: compilerOptions, exclude: babelExclude.map(String) },
});

export default defineConfig({
  main: {
    resolve: { alias },
    // 版の情報（ビルド番号・短い SHA・作り方）をメインのコードに埋め込む（src/features/updates/desktop/buildInfo.ts が読む）
    define: { __KICKOFF_BUILD__: JSON.stringify(readBuildStamp()) },
    // Swift の補助コマンド（音声入力の「macOS の音声認識」・メニューバーの項目）も一緒に作る（out/native）
    plugins: [nativeHelpers()],
    build: {
      outDir: "out/main",
      // コアのプロセス（out/main/core.js。メインが utilityProcess で起動する）と
      // DB クライアントの DB ワーカー（out/main/dbWorker.js。メインが作り、コアと直結する）、
      // DB の控えを取る別スレッド（out/main/backupWorker.js。コアが起こす）もメインプロセスと一緒に作る
      rolldownOptions: {
        input: { index: resolve("src/app/desktop/index.ts"), core: resolve("src/app/core/hostMain.ts"), dbWorker: resolve("src/features/database/worker/main.ts"), backupWorker: resolve("src/foundation/core/db/backupWorker.ts") },
      },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      outDir: "out/preload",
      // サンドボックス化した preload は CommonJS である必要がある。入口は electron-vite の既定の場所にないので書く
      rolldownOptions: { input: { index: resolve("src/app/desktop/preload.ts") }, output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    root: resolve("src/app/renderer"),
    resolve: { alias: rendererAlias },
    plugins: [react(), reactCompiler, compilerReport.plugin, hashedAssetsOnly(), devServerConnections()],
    // 入口の index.html は electron-vite の既定の場所にないので書く
    build: { outDir: resolve("out/renderer"), rolldownOptions: { input: { index: resolve("src/app/renderer/index.html") } } },
    // Worker（コードの色付け・Monaco）を ES モジュールで作る（色付けの言語の定義を使うときだけ読む別のファイルに分けるため。iife では 1 つに入り約 3MB になる）
    worker: { format: "es" },
    // 開発版の依存の事前の束ねは、上のエイリアスで node_modules を指す docx-preview の ?raw を見落とし、文字でなくモジュールとして返す
    // （枠へ渡せず DataCloneError になる）。文字として読むだけの部品なので束ねない。
    // monaco-editor の中のモジュール（上のエイリアス）を束ねると、ファイルの道で読む Monaco（monacoEditor.ts）と別の登録簿になるので束ねない
    optimizeDeps: { exclude: ["docx-preview", "monaco-editor"] },
    server: {
      proxy: {
        // ws: 内蔵ターミナルの WebSocket（/api/terminals/:key/ws）も転送する
        "/api": { target: `http://127.0.0.1:${corePort}`, changeOrigin: false, ws: true },
        // AI が返答に描いた図の枠のページ（コアが図だけの CSP で返す）
        "/visual-frame": { target: `http://127.0.0.1:${corePort}`, changeOrigin: false },
        // Markdown の Mermaid の図を描く閉じた枠のページ（コアが外へ読み込み・通信ができない CSP で返す）
        "/mermaid-frame": { target: `http://127.0.0.1:${corePort}`, changeOrigin: false },
        // ノートの Word・PowerPoint を描く閉じた枠のページ（同じく外へ読み込み・通信ができない CSP）
        "/office-frame": { target: `http://127.0.0.1:${corePort}`, changeOrigin: false },
        // draw.io の編集画面の閉じた枠のページと同梱した部品（コアが、部品の場所だけを読める CSP で返す）
        "/drawio-editor": { target: `http://127.0.0.1:${corePort}`, changeOrigin: false },
      },
    },
  },
});
