// 構造の検査（scripts/check-structure.mjs）の決まり。層と依存の向き（ルートの AGENTS.md）と機能の並び（下の FEATURES）を書く。
// 違反は 1 つも残さない（基準線は持たない。決まりの例外は、その決まりに理由つきで書く）。禁じる書き方（patterns）・SQL・CSS の持ち主は、持ち主の側が足す
import { UI_PATTERNS } from "./structure/uiPatterns.mjs";

/**
 * @typedef {Object} StructureConfig
 * @property {string[]} files            見るファイル（git ls-files に当てる glob）
 * @property {string[]} [vendored]       同梱した外の部品（どの決まりでも読まない。書いたのは外の人で、版ごと入れ替えるため）
 * @property {string[]} tests            テストとして扱うファイルの glob（決まりごとに含めるか選ぶ）
 * @property {Record<string, string>} aliases  import の別名の頭 → リポジトリの中のパスの頭
 * @property {Record<string, string[]>} layers 層の名前 → glob の並び（決まりの from・allow・deny に名前で書く。glob を直に書いてもよい）
 * @property {ImportRule[]} imports      import の向き
 * @property {PublicApiRule[]} publicApi 公開の API
 * @property {CycleRule[]} siblingCycles 兄弟のフォルダの循環
 * @property {FileSizeRule} fileSize     ファイルの大きさ
 * @property {NativeRule} nativeAccess   window.kickoff を触ってよい場所
 * @property {SqlRule} sqlTables         SQL の表の持ち主
 * @property {CssRule} cssClasses        CSS のクラスの持ち主
 * @property {PatternRule[]} patterns     禁じる書き方
 * @property {PlacementRule[]} placement  置かないファイル
 * @property {SingleUseRule} [singleUse]  1 つの機能だけが読む土台のファイル（警告だけ。落とさない）
 *
 * @typedef {Object} ImportRule
 * @property {string} name               決まりの名前（違反の鍵と、出す文に使う）
 * @property {string[]} from             決まりを当てるファイル（層の名前か glob）
 * @property {string[]} [except]         from のうち決まりを当てないファイル（層か glob）
 * @property {"include"|"exclude"} [tests] テストのファイルを含めるか（既定 include）
 * @property {boolean} [typeOnlyAllowed] 型だけの import は見逃すか（既定 false）
 * @property {boolean} [dynamicAllowed]  動的な import（`import("…")` だけで読む先）は見逃すか（既定 false）
 * @property {string[]} [allow]          読んでよい先（層か glob）。書けば、これ以外のリポジトリの中のファイルは違反
 * @property {string[]} [deny]           読んではいけない先（層か glob）
 * @property {string[]} [allowModules]   読んでよいパッケージ（glob。"node:*" など）。書けば、これ以外のパッケージは違反
 * @property {string[]} [denyModules]    読んではいけないパッケージ
 * @property {boolean} [pureLocal]      読んでよいリポジトリの中のファイルも、パッケージは allowModules のものだけを読むか（既定 false）
 * @property {string} message            違反のときに出す、代わりにどう書くか
 *
 * @typedef {Object} PublicApiRule
 * @property {string} name
 * @property {string} dirs               公開の API を持つフォルダの glob（例 "src/features/*\/core"。* が 1 つの機能に当たる）
 * @property {string[]} entry            外から読んでよいファイル（dirs からの相対。例 ["index.ts"]）
 * @property {string[]} [testEntry]      外のテスト（tests）からだけ読んでよいファイル（例 ["core/testing.ts"]）
 * @property {string[]} [except]         決まりを当てない読み手（glob。例 app）
 *
 * @typedef {Object} CycleRule
 * @property {string} name
 * @property {string[]} parents          直下のフォルダどうしの循環を見るフォルダ（glob 可。例 "src/features/*\/ui"）
 * @property {"include"|"exclude"} [tests]
 *
 * @typedef {Object} FileSizeRule
 * @property {number} limit              既定の上限（行）
 * @property {{ glob: string, limit: number }[]} rules  上から最初に合ったものを当てる
 * @property {string[]} files            見るファイル
 *
 * @typedef {Object} NativeRule
 * @property {string[]} files            見るファイル（例 画面の全部）
 * @property {string[]} allow            window.kickoff・globalThis.kickoff を書いてよいファイル
 * @property {"include"|"exclude"} [tests] テストのファイルを含めるか（既定 include）
 *
 * @typedef {Object} SqlRule
 * @property {string[]} files            見るファイル（コア）
 * @property {Record<string, string[]>} owners  表の名前 → 書いて・読んでよいファイルの glob
 * @property {string[]} [ignoreNames]    表として扱わない名前（トリガーの名前など）
 * @property {"include"|"exclude"} [tests] テストのファイルを含めるか（既定 include）
 *
 * @typedef {Object} CssRule
 * @property {string[]} files            見る CSS
 * @property {string[]} areas            領域のフォルダの glob（例 "src/features/*"。* が 1 つの機能に当たる）。最初のクラスを書く CSS の領域が 1 つか見る
 *
 * @typedef {Object} PatternRule
 * @property {string} name
 * @property {string[]} files            見るファイル（層か glob）
 * @property {string[]} [allow]          決まりを当てないファイル（その API の実装など）
 * @property {"include"|"exclude"} [tests] 既定 exclude
 * @property {boolean} [codeOnly]        text だけの決まりでも、コードのファイルだけを見るか（文書・CSS の説明に書いた名前では止めない。既定 false）
 * @property {{ call?: string, member?: string, new?: string, args?: number, typeArgs?: string, attr?: string, exportExcept?: string[], text?: string, except?: string[] }[]} forbid  禁じる呼び出し（"setTimeout"・member "Date.now"・new "Date" と args 0 で引数なしだけ・member "app.get"・attr "dialog.onClose" で JSX の要素の属性・exportExcept で並べた名前のほかの export・text で文字そのもの（コメント・文字列も。except の語は除く）など）
 * @property {string} message
 *
 * @typedef {Object} SingleUseRule
 * @property {string[]} files            見る土台のファイル
 * @property {string[]} [keep]           1 つの機能だけが読んでも土台に残すファイル（理由をコメントに）
 *
 * @typedef {Object} PlacementRule
 * @property {string} name
 * @property {string[]} deny             置いてはいけないファイルの glob
 * @property {string[]} [except]
 * @property {string} message
 */

/** 機能（下の層から。上の機能は下の機能を読んでよく、逆は読めない） */
export const FEATURES = [
  "settings", "panel", "palette", "storage", "trash", "projects", "groups", "ai", "chat", "guard", "attachments",
  "composer", "snippets", "compact", "subagents", "childChats", "visuals", "remoteImages", "providerSwitch",
  "workplaceMove", "queue", "projectTrust", "userView", "notifications", "conversation", "chatList", "chatPanel", "chatExpiry", "files", "aiConfig",
  "git", "docker", "worktrees", "github", "notes", "tasks", "database", "terminal", "browser", "ports", "voice",
  "meetingRecording", "devices", "diagnostics", "dbBackup", "updates", "sidebar", "board",
  "folderMove",
];

/** f と、f より下の機能の glob の { } */
const upTo = (f) => `{${FEATURES.slice(0, FEATURES.indexOf(f) + 1).join(",")}}`;
/** だれが読んでもよい純粋な土台（src/shared/types は取り決めの型を束ねる入口で、土台として扱う） */
const SHARED_BASE = ["src/shared/foundation/**", "src/shared/types/**"];
/** 機能 f のコア・画面が読んでよい取り決め（自分と下の機能） */
const sharedUpTo = (f) => [...SHARED_BASE, `src/shared/${upTo(f)}/**`];
/** 機能 f のコアが読んでよい先 */
const coreAllow = (f) => [...sharedUpTo(f), "src/foundation/core/**", `src/features/${upTo(f)}/{core,testing}/**`];
/** 機能 f のコアのテスト（テストは組み立てたコア src/app/core/testing と、自分の別プロセスの中身を読んでよい） */
const coreTests = (f) => [`src/features/${f}/core/**/*.test.{ts,tsx}`, `src/features/${f}/core/**/testing.ts`, `src/features/${f}/core/**/*.dbtest.ts`, `src/features/${f}/core/**/testing/**`, `src/features/${f}/testing/**`];
const RENDERER = ["src/foundation/ui/**", "src/features/*/ui/**", "src/app/renderer/**"];
/** 拡張点への登録（機能の ui/contributes.ts と、殻がまとめて出すもの） */
const CONTRIBUTES = ["src/features/*/ui/contributes.ts", "src/app/renderer/**/contributes.ts"];
// 純粋に保つ画面のモデル（行の表・並び・落とす判断。部品・hook は設定と店の値を渡して結果を描くだけにし、部品を描かずに表のテストで回す）。落とし先の表と土台の開閉の決まりも
const PURE_UI_MODELS = [...["sidebar", "chatList", "board", "groups"].map((f) => `src/features/${f}/ui/**/*Model.ts`), "src/features/sidebar/ui/sidebarDrops.ts", "src/features/board/ui/boardDrops.ts", "src/foundation/ui/hooks/foldRule.ts"];
const PURE_UI_MODEL_RULE = "画面のモデル（sidebar・chatList・board・groups の *Model.ts・落とし先の表・土台の foldRule.ts）は純粋に保つ: パッケージ・部品（.tsx）・hook のファイル（名前が use で始まる）・店（foundation/ui/store）・保存（foundation/ui/storage）を直に読まず（型だけはよい）、document.・window. を書かない（コメントにも）。ほかの機能の入口からは純粋な関数と型だけを読み、設定と店の値は引数で受ける（検査はモデルが直に読むファイルとその先のパッケージまでしか見ず、入口の先の hook・店を呼んでも通るので、呼ばない）";

/** AI の実装のフォルダ（ai の core/providers の下。shared は共有の小物） */
const AI_PROVIDER_IMPLS = ["claude", "codex", "copilot", "acp", "cursor", "gemini"];

/** 機能ごとの import の向き（コア・画面・メイン・別プロセス） */
const featureImports = FEATURES.flatMap((f) => [
  { name: `feature-core:${f}`, from: [`src/features/${f}/core/**`, `src/features/${f}/testing/**`], tests: "exclude", allow: coreAllow(f), message: `機能（${f}）のコアは、取り決めと土台のコアと、自分と下の機能のコアだけを読む（上の機能の力は、下が登録先を宣言して上が登録する）` },
  { name: `feature-core-tests:${f}`, from: coreTests(f), allow: [...coreAllow(f), `src/features/${f}/worker/**`, "src/app/core/testing/**"], message: `機能（${f}）のコアのテストは、コアと同じ先と、組み立てたコア（src/app/core/testing）・自分の別プロセスだけを読む` },
  { name: `feature-ui:${f}`, from: [`src/features/${f}/ui/**`], allow: [...sharedUpTo(f), "src/foundation/ui/**", `src/features/${upTo(f)}/ui/**`], message: `機能（${f}）の画面は、取り決めと土台の画面と、自分と下の機能の画面だけを読む（上の機能の部品は、下が拡張点を宣言して上が登録する）` },
  { name: `feature-desktop:${f}`, from: [`src/features/${f}/desktop/**`], allow: ["src/shared/**", "src/foundation/core/**", "src/foundation/desktop/**", `src/features/${f}/{desktop,core}/**`], message: `機能（${f}）のメインは、取り決め・土台のコアとメイン・自分のメインだけを読む` },
  { name: `feature-desktop-core-types:${f}`, from: [`src/features/${f}/desktop/**`], typeOnlyAllowed: true, deny: [`src/features/${f}/core/**`], message: `機能（${f}）のメインが自分のコアから読むのは型だけ` },
  { name: `ui-storage:${f}`, from: [`src/features/${f}/ui/storage.ts`], allow: ["src/shared/**", "src/foundation/ui/storage/index.ts", `src/features/${f}/ui/*.ts`], allowModules: [], pureLocal: true, message: `保存の宣言（${f} の ui/storage.ts）は、@/foundation/ui/storage・@shared・同じフォルダの純粋な .ts（パッケージ・React を読まない）だけを読む（起動の片付けより前に読むため）` },
  // 別プロセスは API を渡してもらえないので、OS の違い（シェルの起動・プロセスの親子）は土台のコアの platform/ を直に読む
  { name: `feature-worker:${f}`, from: [`src/features/${f}/worker/**`], tests: "exclude", allow: ["src/shared/**", "src/foundation/core/platform/**", `src/features/${f}/worker/**`], message: `機能（${f}）の別プロセスは、取り決めと土台のコアの OS の API（platform/）と自分の別プロセスだけを読む（コアとは取り決めの型だけでつなぐ）` },
  { name: `feature-worker-tests:${f}`, from: [`src/features/${f}/worker/**/*.test.ts`], allow: ["src/shared/**", "src/foundation/core/platform/**", "src/foundation/core/testing/**", `src/features/${f}/worker/**`], message: `機能（${f}）の別プロセスのテストは、別プロセスと同じ先と、土台のコアのテストの補助（src/foundation/core/testing）だけを読む` },
]);

/** @type {StructureConfig} */
export default {
  files: ["src/**/*.{ts,tsx,css}", "mobile/src/**/*.{ts,tsx}", "scripts/**/*.{mjs,ts}"],
  tests: ["**/*.test.{ts,tsx,mjs}", "**/*.dbtest.ts", "**/testing/**", "**/testing.ts", "vitest.setup.ts", "vitest.setup.ui.ts"],
  aliases: { "@shared/": "src/shared/", "@/": "src/" },
  // プロセスの層（コア・メイン・preload・画面・共有）
  layers: {
    core: ["src/foundation/core/**", "src/features/*/core/**", "src/features/*/worker/**", "src/features/*/testing/**", "src/app/core/**"],
    main: ["src/foundation/desktop/**", "src/features/*/desktop/**", "src/app/desktop/**"],
    preload: ["src/foundation/desktop/preload/**", "src/app/desktop/preload.ts"],
    renderer: RENDERER,
    shared: ["src/shared/**"],
  },
  imports: [
    // プロセスの層
    { name: "core-not-renderer", from: ["core"], deny: ["renderer"], message: "コアは画面を読まない（両方で使うものは src/shared へ）" },
    { name: "renderer-not-core", from: ["renderer"], deny: ["core", "main", "preload"], message: "画面はコア・メインを読まない（両方で使うものは src/shared へ）" },
    { name: "shared-pure", from: ["shared"], tests: "exclude", allowModules: [], message: "shared は Node・DOM・npm のパッケージに依らない" },
    { name: "renderer-not-node", from: ["renderer"], tests: "exclude", denyModules: ["node:*"], message: "画面は node: を読まない" },
    { name: "renderer-not-electron", from: ["src/foundation/ui/**", "src/app/renderer/**", ...FEATURES.filter((f) => f !== "browser").map((f) => `src/features/${f}/ui/**`)], tests: "exclude", denyModules: ["electron"], message: "画面は electron を読まない（IPC の型は @shared/foundation/ipc）" },
    { name: "browser-ui-electron-types", from: ["src/features/browser/ui/**"], tests: "exclude", typeOnlyAllowed: true, denyModules: ["electron"], message: "埋め込みブラウザの画面が electron から読むのは型だけ" },
    { name: "preload-narrow", from: ["preload"], tests: "exclude", allow: ["preload", "src/shared/foundation/ipc/**", "src/app/shared/ipc.ts"], allowModules: ["electron"], message: "preload は electron と @shared/foundation/ipc・IPC の表（@/app/shared/ipc）だけを読む" },
    // 共有（純粋な取り決め）
    { name: "shared-foundation", from: SHARED_BASE, allow: SHARED_BASE, message: "shared/foundation は機能の取り決め（shared/<機能>）を読まない" },
    ...FEATURES.map((f) => ({ name: `shared-order:${f}`, from: [`src/shared/${f}/**`], allow: sharedUpTo(f), message: `取り決め（shared/${f}）は、土台と自分と下の機能の取り決めだけを読む` })),
    // 土台（機能の言葉を持たない。機能のものが要るときは、土台が登録先を宣言し、機能が実装して app が渡す）
    { name: "foundation-core", from: ["src/foundation/core/**"], allow: [...SHARED_BASE, "src/foundation/core/**"], message: "土台のコアは機能と app を読まない" },
    { name: "foundation-ui", from: ["src/foundation/ui/**"], allow: [...SHARED_BASE, "src/foundation/ui/**"], message: "土台の画面は機能と app を読まない" },
    { name: "foundation-desktop", from: ["src/foundation/desktop/**"], allow: [...SHARED_BASE, "src/foundation/core/**", "src/foundation/desktop/**"], message: "土台のメインは機能と app を読まない（コアから読むのは土台だけ）" },
    // 機能
    ...featureImports,
    // AI のつなぎ込み: 外の SDK を読む所を 1 つに閉じ、実装どうしは読まない（ACP の上に作る Cursor・Gemini は acp を読む）
    { name: "ai-claude-sdk", from: ["src/**"], except: ["src/features/ai/core/providers/claude/{wire,run}.ts"], tests: "exclude", denyModules: ["@anthropic-ai/claude-agent-sdk"], message: "Claude Agent SDK を読むのは ai の providers/claude/wire.ts だけ（型・関数は wire から読む）" },
    { name: "ai-copilot-sdk", from: ["src/**"], except: ["src/features/ai/core/providers/copilot/sdk.ts"], tests: "exclude", denyModules: ["@github/copilot-sdk"], message: "GitHub Copilot の SDK を読むのは ai の providers/copilot/sdk.ts だけ" },
    ...AI_PROVIDER_IMPLS.map((impl) => ({
      name: `ai-provider-isolated:${impl}`,
      from: [`src/features/ai/core/providers/${impl}/**`],
      tests: "exclude",
      deny: AI_PROVIDER_IMPLS.filter((other) => other !== impl && !(other === "acp" && ["cursor", "gemini"].includes(impl))).map((other) => `src/features/ai/core/providers/${other}/**`),
      message: `AI の実装（providers/${impl}）はほかの実装を読まない（共有の小物は providers/shared、型は providers/types.ts）`,
    })),
    // 土台の保存の宣言（shell・ui・external・commands の群）
    ...["storage", "hooks", "external", "commands"].map((d) => ({ name: `ui-storage:foundation/${d}`, from: [`src/foundation/ui/${d}/storage.ts`], allow: ["src/shared/**", `src/foundation/ui/${d}/*.ts`, "src/foundation/ui/storage/index.ts"], allowModules: [], pureLocal: true, message: "土台の保存の宣言（storage.ts）は、@/foundation/ui/storage・@shared・同じフォルダの純粋な .ts だけを読む" })),
    // 拡張点への登録は組み立ての表だけが読み、登録の表は部品を静的に読まない（起動の片付けのあと・最初の描画の前に読むので軽く保つ）
    { name: "ui-contributes-reader", from: ["renderer"], except: ["src/app/renderer/registry.ts"], tests: "exclude", deny: CONTRIBUTES, message: "contributes.ts を読むのは app/renderer/registry.ts だけ（入れた項目は 点.items() で読む）" },
    { name: "ui-contributes-static", from: CONTRIBUTES, typeOnlyAllowed: true, dynamicAllowed: true, deny: ["**/*.tsx"], allowModules: [], message: "contributes.ts が静的に読むのは型・純粋な関数・拡張点・lazyPart だけ（部品は lazyPart(() => import(\"./X\")) で包む）" },
    // 画面のモデルの純粋さ（hook のファイルは名前で見る。glob は文字の組を書けないので「use で始まる」。画面のフォルダで use で始まるファイルは hook だけ）
    { name: "ui-model-pure", from: PURE_UI_MODELS, tests: "exclude", typeOnlyAllowed: true, deny: ["**/*.tsx", "**/use*.ts", "src/foundation/ui/store/**", "src/foundation/ui/storage/**"], allowModules: [], pureLocal: true, message: PURE_UI_MODEL_RULE },
    // タスク関連ウィンドウのタブにもなる部品は、開き先を自分で決めない（本体の画面を直に切り替えると、別ウィンドウの中から本体が替わる）
    { name: "ui-open-scope", from: ["src/features/tasks/ui/{detail,related}/**", "src/features/github/ui/{GitHubDetail,GitHubChecksList}.tsx", "src/features/github/ui/ci/CiRunDetail.tsx"], tests: "exclude", typeOnlyAllowed: true, deny: ["src/foundation/ui/navigation/open.ts", "src/features/github/ui/openGitHubItem.ts", "src/features/github/ui/ci/ciLinks.ts"], message: "開くのは useOpen()（@/foundation/ui/navigation/openScope）を通す（どこに開くかは、包む開く範囲が決める）" },
    // 組み立て（ここだけが全部の機能を知る）とスマホ
    { name: "app-shared", from: ["src/app/shared/**"], allow: ["src/shared/**", "src/app/shared/**"], message: "app/shared は純粋な束ねだけ" },
    // 機能の testing/（ワーカーの中身を同じプロセスで動かす偽物など）は、テストだけが読む（コアの起動でドライバを読み込まない）
    { name: "feature-testing-reader", from: ["src/features/*/core/**", "src/app/core/**"], tests: "exclude", deny: ["src/features/*/testing/**"], message: "機能の testing/ を読むのはテストだけ（コアから読むと、ワーカーの中身・ドライバまで読み込む）" },
    { name: "app-core", from: ["src/app/core/**"], allow: ["src/shared/**", "src/foundation/core/**", "src/features/*/{core,testing}/**", "src/app/shared/**", "src/app/core/**"], message: "app/core はコアのプロセスのものだけを読む" },
    { name: "app-desktop", from: ["src/app/desktop/**"], allow: ["src/shared/**", "src/foundation/core/**", "src/foundation/desktop/**", "src/features/*/desktop/**", "src/app/shared/**", "src/app/desktop/**"], message: "app/desktop はメインのプロセスのものだけを読む" },
    { name: "app-renderer", from: ["src/app/renderer/**"], allow: ["src/shared/**", "src/foundation/ui/**", "src/features/*/ui/**", "src/app/shared/**", "src/app/renderer/**"], message: "app/renderer は画面のものだけを読む" },
    { name: "mobile-shared-only", from: ["mobile/src/**"], allow: ["src/shared/**", "src/app/shared/**", "mobile/**"], message: "スマホが読んでよいのは src/shared と src/app/shared だけ" },
  ],
  // ほかの機能を読むのは、その機能の core/index.ts・ui/index.ts からだけ（app は全部を知る。テストは補助の core/testing.ts・ui/testing.ts も）
  publicApi: [{ name: "feature-entry", dirs: "src/features/*", entry: ["core/index.ts", "ui/index.ts"], testEntry: ["core/testing.ts", "ui/testing.ts"], except: ["src/app/**"] }],
  // どの階層でも、兄弟のフォルダどうしは循環させない（テストとテストの補助は除く: 補助は偽物を作る相手を読み、テストは補助を読むので、testing/ と隣のフォルダは互いに読む）
  siblingCycles: [{ name: "siblings", parents: ["src", "src/**"], tests: "exclude" }],
  // draw.io の部品（scripts/vendor-drawio.mjs が決めた版をそのまま置く。大きさ・言葉の決まりは当てない）
  vendored: ["src/foundation/ui/kit/drawio/vendor/**"],
  fileSize: {
    limit: 300,
    rules: [
      // テスト（本物の DB の .dbtest.ts も）
      { glob: "**/*.{test,dbtest}.{ts,tsx,mjs}", limit: 400 },
      // 型・表の宣言だけのファイル
      { glob: "**/{schema,types,contract,events,settings,storage}.ts", limit: 500 },
    ],
    files: ["src/**/*.{ts,tsx,css}", "mobile/src/**/*.{ts,tsx}", "scripts/**/*.{mjs,ts}"],
  },
  // window.kickoff（IPC）を直に触ってよいのは、画面の土台と機能の ui/native.ts だけ
  nativeAccess: { files: RENDERER, allow: ["src/foundation/ui/**", "src/features/*/ui/native.ts"] },
  sqlTables: { files: [], owners: {} },
  // セレクターの最初のクラスは 1 つの領域（機能・土台・殻）の CSS だけが書く（ほかの領域の要素の中だけで変えるなら、入れ物の持ち主の CSS か .自分:is(.入れ物 *)）
  cssClasses: { files: ["src/**/*.css"], areas: ["src/features/*", "src/foundation", "src/app"] },
  patterns: [
    // 時間に頼る処理は Clock（@/foundation/core/clock）を受ける。テストの時計（manualClock）で進められるように
    {
      name: "core-clock",
      files: ["src/foundation/core/**", "src/features/chat/core/**"],
      allow: ["src/foundation/core/clock.ts"],
      forbid: [{ call: "setTimeout" }, { call: "setInterval" }, { member: "Date.now" }, { new: "Date", args: 0 }],
      message: "setTimeout・setInterval・Date.now()・new Date() を直に書かない（Clock を受けて clock.setTimeout・clock.now()・clock.iso() に）",
    },
    // 画面の書き方の決まり
    ...UI_PATTERNS,
    // 画面のモデルは DOM を読まない（member は名前ごとにしか当たらないので、文字で見る）
    { name: "ui-model-no-dom", files: PURE_UI_MODELS, forbid: [{ text: "document." }, { text: "window." }], message: PURE_UI_MODEL_RULE },
    // 保存の宣言のファイルは群 storage だけを出す（起動の片付けが import.meta.glob で storage を集める）
    {
      name: "ui-storage-exports",
      files: ["src/features/*/ui/storage.ts", "src/foundation/ui/*/storage.ts"],
      forbid: [{ exportExcept: ["storage"] }],
      message: "storage.ts は defineSettings の群 storage の 1 つだけを出す（ほかの機能が読むものは ui/index.ts の <機能>Settings、型・解析は同じフォルダの別のファイルへ）",
    },
    // 会話の写し元を覚え忘れると、使っている元の会話を片付けてしまう。受け手の書き方（deps.provider.fork など）によらず見つけるため、文字で見る
    {
      name: "session-copy-one-way",
      files: ["src/features/{chat,childChats,workplaceMove,providerSwitch}/core/**"], allow: ["src/features/chat/core/{continuation,sessionPoints}.ts"],
      forbid: [{ text: ".fork(" }, { text: ".copySession(" }, { text: ".fork?.(" }, { text: ".copySession?.(" }],
      message: "会話を写すときは chat の copyExactly か prepareContinuation（continuation.ts）を通す（写し元を覚える）",
    },
    // 何を指すか分からない言葉は、画面の文言・AI に返す文・コメント・テストの名前のどこにも書かない（この決まりを書くファイルは除く）
    {
      name: "no-word-fuda",
      files: ["src/**", "mobile/src/**", "scripts/**"],
      allow: ["scripts/structure.config.mjs", "scripts/docs.config.mjs"], tests: "include",
      forbid: [{ text: "札" }],
      message: "「札」と書かない（押せる・外せる・右クリックできる小さなラベルはチップ、見るだけの表示はバッジ）",
    },
    {
      name: "no-word-mado",
      files: ["src/**", "mobile/src/**", "scripts/**", "*.{ts,mjs}"],
      allow: ["scripts/structure.config.mjs", "scripts/docs.config.mjs"], tests: "include",
      forbid: [{ text: "窓" }],
      message: "「窓」と書かない（アプリの枠はウィンドウ、<dialog> はダイアログ、Popover はポップオーバー、見えている行だけ描く仕組みは仮想スクロール、AI の文脈はコンテキストウィンドウ）",
    },
    {
      name: "no-word-kuchi",
      // 画面・AI・利用者に出る文はコードの外（リリースノート・メニューバーの Swift・スマホの設定・フック）にもあるので、日本語を書くファイル全部を見る
      files: ["src/**", "mobile/**", "scripts/**", "native/**", "release-notes/**", ".githooks/**", "build/**", "*.{ts,mjs,yml,json,toml}"],
      allow: ["scripts/structure.config.mjs", "scripts/docs.config.mjs"],
      tests: "include",
      forbid: [{ text: "口", except: ["入口"] }],
      message: "「口」と書かない（関数のまとまりは API、1 つの関数は「〇〇する関数」、HTTP の要求を受ける所はルート、ほかの頼みを受ける所は受け手、上が登録する所は登録先。「入口」は残す）",
    },
    {
      name: "no-word-obi",
      // 「口」と同じく、画面・AI・利用者に出る文は日本語を書くファイル全部にあるので、全部を見る（同梱の draw.io は vendored で読まない）
      files: ["src/**", "mobile/**", "scripts/**", "native/**", "release-notes/**", ".githooks/**", "build/**", "*.{ts,mjs,yml,json,toml}"],
      allow: ["scripts/structure.config.mjs", "scripts/docs.config.mjs"],
      tests: "include",
      forbid: [{ text: "帯" }],
      message: "「帯」と書かない（形しか表さない。読んでいる指示・定型文の列・ステータスバー・系譜の行・〇〇の知らせ・〇〇の範囲・〇〇の色の線・タイムゾーンなど、何をするものかで呼ぶ）",
    },
  ],
  // effect は理由つきの一覧のファイルだけで使う（scripts/structure/effects.mjs）
  effects: { files: ["src/**/*.{ts,tsx}", "mobile/src/**/*.{ts,tsx}"], notTests: ["**/*.{test,dbtest}.{ts,tsx}"], allowFile: "scripts/structure/effect-allow.json" },
  placement: [
    { name: "feature-root-no-code", deny: ["src/features/*/*.{ts,tsx,css}"], message: "機能の直下にコードを置かない（core・ui・desktop・worker の下へ。直下はどの tsconfig にも入らない）" },
    { name: "middle-no-agents-md", deny: ["src/features/AGENTS.md", "src/foundation/AGENTS.md", "src/shared/AGENTS.md"], message: "中間の層に AGENTS.md を置かない（祖先の AGENTS.md は毎回読み込まれる）" },
    { name: "no-claude-md", deny: ["**/CLAUDE.md", "**/.claude/CLAUDE.md", "**/CLAUDE.local.md"], message: "CLAUDE.md を置かない（1 つでもあると Claude Code が AGENTS.md を読まなくなる。決まりは AGENTS.md に書く）" },
  ],
  // 土台に置くのは 2 つ以上の機能が使うもの。1 つの機能だけが読むなら、その機能へ戻す（警告だけ）
  singleUse: {
    files: ["src/foundation/ui/**"],
    keep: [
      "src/foundation/ui/hooks/useBusyBadge.ts", // 汎用の hook
      "src/foundation/ui/hooks/useRenderFrame.ts", // 閉じた枠の土台（取り決め @shared/foundation/renderFrame.ts・枠を置く RenderFrameView と 3 つで 1 組）
      "src/foundation/ui/diff/**", // 差分の土台（git・files・github・添付が同じ部品で描く）
      "src/foundation/ui/kit/drag/**", // ドラッグの仕組み（種類と中身は機能が宣言する）
      "src/foundation/ui/kit/list/TreeView.tsx", // 木の部品（ファイル・ノート・DB の木が同じ部品で描く）
      "src/foundation/ui/document/useDocument.ts", // 文書の土台（ファイルとノートが同じ hook で読み書きする）
      "src/foundation/ui/document/HtmlFrame.tsx", // HTML の文書の iframe（ファイルと HTML のノートが使う）
      "src/foundation/ui/kit/layout/ListDetail.tsx", // 一覧＋詳細の 2 欄の型（いまは GitHub・CI。ファイル・ノート・履歴の 2 欄も乗せる先）
      "src/foundation/ui/kit/codemirror/codeMirrorKeyList.ts", // CodeMirror の既定のキーの一覧（ノートと SQL で同じ baseExtensions の並びを読むので、その隣に置く。一覧に入れるのは notes）
      "src/foundation/ui/markdown/markdownHtml.ts", // 書式付きコピーの HTML（表示と同じ読み方の組・ブロック分け・中の HTML の確かめを使うので、Markdown の土台と同じ所に置く）
    ],
  },
};
