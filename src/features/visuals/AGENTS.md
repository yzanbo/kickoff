# AI が描く図（`features/visuals`）

AI が返答に描く図（SVG・HTML）と、図を入れる枠。受け入れの一覧: `docs/features.md` の `CHT-`。

## 地図
- `core/aiVisual.ts`（ツールと直接保存）・`core/tools.ts`（組とシステムプロンプトの「図と数式」の節・`parent` 事後確定）・`core/index.ts`（枠のページ `/visual-frame`）
- `ui/VisualItem.tsx`・`ui/VisualCard.tsx`・`ui/VisualFrame`・`useFrameSlot`・`visualTheme.ts`
- `@shared/chat/visualEvent.ts`（図イベント型・共通判定）・`@shared/visuals/visualTimeline.ts`（ターン内 1 対 1 照合 `planVisualBindings`）

## 決まり
- 図の iframe は砂場（`allow-same-origin` なし・図だけの CSP。土台は `@shared/foundation/isolatedFrame.ts`、ページは `framePage`）。図から送る発言は、利用者が枠の中を押したときだけ受ける（`pressedInside`）。
- 枠は画面の手前まで来てから置き、同時に読み込むのは `useFrameSlot` の数まで。触った図は `data-keep-row` で仮想スクロールから外さない。
- 高さの覚えのキーは図の ID とソースの指紋（ソースそのものを抱えない）。
- ノートに保存は `open({ kind: "noteFromVisual" })`（保存は notes の `saveVisualNote.ts`）。
- `show_visual` / `update_visual` の成功・描き直し・入力エラー（MCP SDK の zod 検証失敗は `host.ts` の `onInvalidInput` で捕捉、長い `code` は `VISUAL_ERROR_CODE_MAX` で切り詰め）はコアの MCP ハンドラが `chat_events`（`type: "visual"`）へ直接保存する。PC・スマホとも `collectVisuals`・`planVisualBindings` で既知呼び出し・未知ラッパーと 1 対 1 照合して置換し、作業終了後の未紐づけ分は「描いた AI は不明」付きで末尾に出す（過去チャットの `tool_use` 記録も互換維持）。

## 落とし穴
- AI は図を先にまとめて描き、図の前の説明を考えの中に書きがち（順番を指示しても・断っても直らなかった）。図の前の文は show_visual の必須の `lead` に書かせ、パソコンもスマホも図のすぐ上に返答の文として出す（決まりの文 `VISUAL_PLACEMENT_RULE` はいつもの指示・MCP の説明・visual_guide で共有。`lead` のない前の記録は図だけ）。
- 書いている間の表示は chat が `DRAWING_TOOLS` で見分ける。
- テーマを変えたら SVG は変数だけを送り、HTML は読み直す。テーマの値は `@/foundation/ui/styles/tokens.css` の末尾の一覧から読む（変数を足したら一覧も直す）。
- Mermaid（dagre）は線でつながっていない subgraph を書いた順と逆に並べる（Mermaid の振る舞い。描く側では並べ替えない）。AI には visual_guide の diagram で「順番のある箱は --> か ~~~ でつなぐ」「横の流れを上から積むなら TD ＋中に direction LR」と書いている。
- 引用符なしのかっこ（とくに subgraph の題名）は図全体を描けなくする。visual_guide で "…" で囲ませ、描けなかったときは描く側が囲んで描き直す（`@shared/foundation/mermaidRepair.ts`）。
- 中のページは上限より低い中身で縦のスクロールバーを出さない（幅が縮んで高さが行き来する）。
- テスト: `core/*.test.ts`・`ui/*.test.ts`。
