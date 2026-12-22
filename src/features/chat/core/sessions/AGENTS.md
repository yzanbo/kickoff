# AI の会話の覚えと後始末（`features/chat/core/sessions`）

「AI の会話」は Claude・Codex・Gemini が自分の置き場に持つファイル。Kickoff の記録（`chat_events`）とは別で、AI の側だけが消えることがある（Claude Code は既定で約 30 日で消す）。

## 会話がなくなったチャット
- 続ける会話がなければ、いまの指示より前の記録を引き継ぎ、新しい会話で 1 回だけ動かし直す（`run/turn/missingSession.ts`。`chat` の包み order 30）。決め方は純粋な `missingSessionStep`。
- 動かし直すのは、CLI が「会話がない」と答え（`resumeSessionMissing`）、`sessionExists` が `true`・`null` でないときだけ。圧縮と `/` のコマンドは動かし直さず知らせ、AI の切り替えの引き継ぎが待っていれば `providerSwitch` に任せる。
- 巻き戻し・分岐・子チャット・作業場所の移動で写す元の会話がなければ（`SessionMissingError`）、400 にせず記録で引き継ぐ。ほかの失敗は 400 のまま。
- テスト: `run/turn/missingSession.test.ts`・`features/ai/core/providers/sessionMissing.test.ts`。

## 使っているかの判定と、写し元
- 会話を消してよいかは `sessionUse.ts` だけで決める（自分の DB は `store.sessionUse.held`、もう片方の Kickoff の DB は `siblingSessions.ts`）。チャット（ゴミ箱も）と記録・離れた AI の覚え・戻した会話・写している最中の会話と、それらの写し元を守る。ゴミ箱の行で待つ会話は、自分の DB では写し元だけを守る。
- もう片方の DB が読めないときは `"unreadable"`。消さず、覚え（`agent_sessions`）も外さない。
- 写し元（`session_sources`）は、さかのぼった先まで全部を書く。会話を写すのは `continuation.ts` の `copyExactly`、別の会話に乗り換えるのは `sessionSwitch.ts` の `replaceSession` だけ（`structure.config.mjs` の `session-copy-one-way`）。
- 前からある子と、表のない古い DB の写し元は `sessionLineage.ts` の文で割り出す。移行の中身なので、答えの変わる直しは書き足さず新しい文にする。
- 会話の ID を持つ列・記録・ゴミ箱の種類を増やしたら、数えるか、数えない理由を書く（`src/app/core/sessionColumns.test.ts`・`db/eventReferences.ts`・`trash/core/db/sessionItems.ts`）。
