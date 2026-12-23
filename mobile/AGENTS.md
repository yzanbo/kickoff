# スマホのアプリ（`mobile/`。Android）

Android から Tailscale 経由で本体（Mac の Kickoff）のチャットを使うアプリ。Expo（React Native）・TypeScript。配り方は `README.md`、変えないもの（パッケージ名・EAS の置き場所）は `docs/architecture.md` の「決めたこと」。受け入れの一覧: `docs/features/mob.md`。

## 地図
- `src/app/`: 画面（Expo Router。1 ファイル = 1 画面。画面でないものは外へ）
- `src/lib/`: 純粋な関数（API `hostApi.ts`・SSE `sse.ts`・つながり `connection.ts`・版 `version.ts`）
- `src/state/`（本体ごとのつながり・本体の一覧・プッシュ）・`src/chat/`（会話の部品。決まりは `src/chat/AGENTS.md`）・`src/ui/colors.ts`

## 決まり
- 別の npm のまとまり（`package.json`・`node_modules` も別。React の版・依存が違うので混ぜない）。本体からは import しない。
- 読んでよいのは `src/shared`（`@shared/*`）と `src/app/shared`（`@/app/shared/*`）だけ（`tsconfig.json` の `paths`・`metro.config.js` の `watchFolders`。構造の検査）。
- パソコンと同じ決まりは `@shared` の関数を使い、写さない（書いている途中の返答・作業場所の区切り・数式・図・信頼の確かめ。図は `collectVisuals`・`planVisualBindings` で未知ラッパー置換・末尾フォールバックの「描いた AI は不明」・60 件範囲外の `update_visual` 確定題名表示・サブエージェント図非表示を揃える）。
- 数式・Mermaid のページ（`src/lib/richPages.ts`）は CDN から本体のスクリプトだけを読み、画像は data: と blob: だけ。スクリプト・判定・守りの設定（`MERMAID_SAFE_CONFIG`）・マクロ・整えはパソコンと同じ（`@shared/foundation/mermaidResources`・`mermaidSvg`・`math`）。
- 数式・図の中のリンクは WebView で開かず、ページが知らせ（`LINK_MESSAGE`）、パソコンと同じ文（`linkConfirmMessage`）を `Alert` で毎回確かめて OS で開く（コアの一覧を読まないため）。
- 書きかけ（チャット欄・新しいチャット・質問）は本体ごとに `src/state/drafts.ts` へ（裏に回ったら書き出す。パソコンとは同期しない。つながるたびに、もうないチャットの分を消す）。
- 入力欄の要約は `src/chat/summary/`（パソコンと同じ `aiAskContract` のルートと `@shared/composer`。決まりは `src/chat/AGENTS.md`）。
- つないだ端末はどれも同じことができる（送る・答える・作るを分けない）。本体は本体の ID で分ける。
- 既読はパソコンと同じ設定（`GET /api/chat-settings`）に従い、開いた・届いただけでは付けない（`useReadState`）。
- 一覧の並びと作成先のチップはパソコンと同じ `@shared/projects`（共通の節がいつも先頭で、空でも出す）。行の状態と並びもボードと同じ（`agentStateOf`・`URGENCY_ORDER`。失敗は既読の後）。いちばん上の「新しいチャット」は共通に作る。共通のターミナルは本体がホームフォルダで開く。
- グループの見出しは中の最初の節の上に出し、開閉は本体ごとに端末で覚える（`closedGroups`）。一覧のない本体は空とみなす（`loadProjectGroups`）。

## 落とし穴
- TypeScript・React の版が本体と違う。Expo は版ごとに API が変わるので、書く前に `package.json` の版の文書と `https://docs.expo.dev/llms.txt` を読む。部品は `npx expo install`。
- 型は本体の `npm run mobile:typecheck`、テストは本体の `npm test`。束ねるのは `npx expo export --platform android`、設定は `npx expo-doctor`。
- 実機は APK で（Expo Go ではプッシュが使えない）。本体は開発版を Tailscale Serve の別のポートで出す（`tailscale serve --bg --https=8443 http://127.0.0.1:4318`。製品版の 4317 は使わない）。
