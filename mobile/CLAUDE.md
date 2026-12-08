# スマホのアプリ（`mobile/`。Android）

Android から Tailscale 経由で本体（Mac の Kickoff）のチャットを使うアプリ。Expo（React Native）・TypeScript で、本体と同じ `@shared` を使う。配り方は `README.md`、変えないもの（パッケージ名・EAS の置き場所）は `docs/architecture.md` の「決めたこと」。受け入れの一覧: `docs/features.md` の `MOB-`。

## 地図
- `src/app/`: 画面（Expo Router。1 ファイル = 1 画面。画面でないものは外へ）
- `src/lib/`: 純粋な関数（API `hostApi.ts`・SSE `sse.ts`・つながり `connection.ts`・版 `version.ts`）
- `src/state/`（本体ごとのつながり・本体の一覧・プッシュ）・`src/chat/`（会話の部品）・`src/ui/colors.ts`

## 決まり
- 別の npm のまとまり（`package.json`・`node_modules` も別。React の版・依存が違うので混ぜない）。本体からは import しない。
- 読んでよいのは `src/shared`（`@shared/*`）と `src/app/shared`（`@/app/shared/*`）だけ（`tsconfig.json` の `paths`・`metro.config.js` の `watchFolders`。構造の検査）。
- パソコンと同じ決まりは `@shared` の関数を使い、写さない（書いている途中の返答・作業場所の区切り・数式・図）。
- 数式・Mermaid のページ（`src/lib/richPages.ts`）は CDN から本体のスクリプトだけを読み、画像は data: と blob: だけ。Mermaid はパソコンと同じ版・判定・守りの設定（`MERMAID_SAFE_CONFIG`）・SVG の整え（`@shared/foundation/mermaidResources`・`mermaidSvg`）を通す。数式もパソコンと同じ版・設定・マクロ・整え（`@shared/foundation/math`）。
- 数式・図の中のリンクは WebView の中で開かず、ページが行き先と文字を知らせ（`LINK_MESSAGE`）、パソコンと同じ確認の文（`@shared/foundation/linkWarnings` の `linkConfirmMessage`）を `Alert` で出してから OS で開く。「今後確認しない」は出さず毎回確かめる（コアの一覧を読まず、見るだけの端末もあるため）。
- 書きかけ（チャット欄・新しいチャット・質問）は本体ごとに `src/state/drafts.ts` へ（保管庫に分けて置き、裏に回ったら書き出す。パソコンとは同期しない。ピントは戻さない）。
- 子チャットは親の流れの中の読むだけのカード（置き場と中身は `src/lib/childCards.ts`、要約は本体の `child-cards`）。押すと子チャットを開く。子孫の回答待ちは入力欄の上の帯で知らせ、子チャットの作業の終わりから「親チャットに渡す」。
- 見るだけの端末は、送る・答える・作る操作を出さない（本体も断る）。本体は本体の ID で分ける。
- 既読はパソコンと同じ設定（`GET /api/chat-settings`）に従い、開いた・届いただけでは付けない（`useReadState`）。
- 一覧の並びと作成先のチップはパソコンと同じ `@shared/projects/order`（共通の節がいつも先頭で、空でも出す）。行の状態と並びもボードと同じ（`agentStateOf`・`URGENCY_ORDER`。失敗は既読の後）。いちばん上の「新しいチャット」は共通に作る。共通のターミナルは本体がホームフォルダで開く。

## 落とし穴
- TypeScript・React の版が本体と違う。Expo は版ごとに API が変わるので、書く前に `package.json` の版の文書と `https://docs.expo.dev/llms.txt` を読む。部品は `npx expo install`。
- 型は本体の `npm run mobile:typecheck`、テストは本体の `npm test`。束ねるのは `npx expo export --platform android`、設定は `npx expo-doctor`。
- 実機は APK で（Expo Go ではプッシュが使えない）。本体は開発版を Tailscale Serve の別のポートで出す（`tailscale serve --bg --https=8443 http://127.0.0.1:4318`。製品版の 4317 は使わない）。
