# AI の会話の覚えと後始末（`features/chat/core/sessions`）

「AI の会話」は Claude・Codex・Gemini が自分の置き場に持つファイル。Kickoff の記録（`chat_events`）とは別で、AI の側だけが消えることがある（Claude Code は既定で約 30 日で消す）。

## 会話がなくなったチャット
- 続ける会話がなければ、いまの指示より前の記録を引き継ぎ、新しい会話で 1 回だけ動かし直す（`run/turn/missingSession.ts`。`chat` の包み order 30）。決め方は純粋な `missingSessionStep`。
- 動かし直すのは、CLI が「会話がない」と答え（`resumeSessionMissing`）、`sessionExists` が `true`・`null` でないときだけ。圧縮と `/` のコマンドは動かし直さず知らせ、AI の切り替えの引き継ぎが待っていれば `providerSwitch` に任せる。
- 巻き戻し・分岐・子チャット・作業場所の移動で写す元の会話がなければ（`SessionMissingError`）、400 にせず記録で引き継ぐ。ほかの失敗は 400 のまま。
- テスト: `run/turn/missingSession.test.ts`・`features/ai/core/providers/sessionMissing.test.ts`。
