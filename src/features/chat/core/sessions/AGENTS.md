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

## 片付け
- 流れ: 使われなくなった会話の覚え（`agent_sessions`）→ 毎時の片付け `sessionTrash.ts` がゴミ箱の行へ → 3 日後に `sessionTrashKind.ts` が消す。チャットを完全に消したときは、その場で消す（`purgeChatsOf`）。消すのはどれも `sessionRemover.ts`。
- Claude は会話記録のファイルをゴミ箱へ移す。`sessionRemoval` のある AI は、会話を元の場所に置いたまま行だけを入れ（`in_place`）、本当に消すときに CLI へ頼む（戻す方法がないため）。
- 会話は「覚え・ゴミ箱の行・消すのを待つ表（`ai` の `session_disposals`）」のどれかに必ず載せておく。載せ替えは 1 つの取引で行い、消えたと分かってから外す（`settle`。写し元は覚えに足す）。
- 消せなければ理由を付けて行を残し、次の片付けで試し直す（`referenced` は同じ回でも）。1 日残れば設定に出す（`cleanupTroubles.ts`）。
- 裏の片付けは、1 回（同じ `PurgeContext`）で 1 つの AI に 2 分・CLI の失敗 3 回続きまで。利用者の「完全に消す」には付けない。
- 「元に戻す」で戻した会話は `restored_sessions` に覚え、また片付けない（Claude のものは、一覧から選べばまた片付けられる）。
- 開発版へ写すとき、写す表と空にする表は `src/app/shared/devData.ts`（見張りは `src/app/core/sessionColumns.test.ts`）。
