# 会話の部品（`mobile/src/chat/`）

チャットの画面（`src/app/[host]/chat/[id].tsx`）と一覧が使う部品。全体の決まりは `mobile/AGENTS.md`。

## 決まり
- 子チャットは親の流れの中の読むだけのカード（置き場と中身は `src/lib/childCards.ts`、要約は本体の `child-cards`）。押すと子チャットを開く。子孫の回答待ちは入力欄の上の回答待ちの知らせ（`ChildCallNotice`）で伝え、子チャットの作業の終わりから「親チャットに渡す」。
- ワークツリーの PR の印（一覧の行・チャットの見出し）は押すと片付けのボトムシート（`PrCleanupSheet.tsx`）。決め方はパソコンと同じ `@shared/worktrees/prNotice`、スマホだけの決め方は `src/lib/prCleanup.ts`。そのワークツリーのチャットを開いたら、この端末でまだ開いていない知らせを 1 回だけひとりでに開く（覚えは本体ごとに保管庫 `src/state/prNoticeSeen.ts`）。「あとで」はパソコンに伝えない。片付けは本体が進め、結果はプッシュで届く。
- タスクのチャットの名前は `src/chat/ChatLabel.tsx`（番号と状態のバッジ）。タスクの確かめはカードにせず、行にパソコンで押せると添える（`proposalNoteOf`）。
- 送信待ちカード `QueueCard.tsx` は送信直前ゲートの保留理由（`queue.hold`）を、パソコンと同じ `@shared/chat/queueHold` の決まりで止めている間・作業中も出す（見出しは止めているときは「一時停止中」を先に）。
