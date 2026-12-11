# PR の知らせと片付け（`github/ui/prNotice`）

ワークツリーのブランチの PR がマージされた・閉じられたら、印（「マージ済み」「閉じた」）と片付けのダイアログで、ワークツリーとチャットの片付けをすすめる。

## 地図
- 見張り: コアの `core/prWatch.ts`（`WorktreePrWatch`。知らせはメモリに持ち SSE `worktree_prs`）・ルート `core/routes/worktreePrs.ts`（取り決め `worktreePrsContract`）。閉じた覚えは表 `worktree_pr_dismissals`。
- スマホの片付け: `core/prCleanup.ts`（`PrNoticeCleanup`。確かめて 202 で返し、消す・チャットのアーカイブ・削除・後片付けの済むのを待つのはコア。結果は notifications の `announce` で Mac の通知とプッシュ）。
- 決め方: `@shared/worktrees/prNotice`（選ぶもの・初めの値・注意・片付けられない条件。Mac とスマホで同じ）。消す前の注意とチェックの文は `@shared/worktrees/removal`。
- 画面: `PrNoticeHost`（置く所と開く知らせの決め方 `prNoticeHostModel.ts`）・`PrNoticeDialog`・`PrNoticeMark`。知らせの店と `openPrNotice` は worktrees の `prNoticeStore.ts`。
- スマホ: 印と片付けのボトムシート（`mobile/src/chat/CLAUDE.md`）。端末に開くのは知らせの一覧・片付け・見張りを止める `stop-watching`・ワークツリーの一覧・消す前の確かめ。

## 決まり
- 片付けのダイアログはどのウィンドウにも置き、印・「片付ける」を押したウィンドウに開く（`openPrNotice` はウィンドウの中だけの値）。ひとりでに開くのはメインウィンドウだけ（`PrNoticeHost`。別ウィンドウは `PrNoticeRequestHost`）。
- 「あとで」で閉じると DB に覚え、どのウィンドウでもひとりでには出し直さない（印から開き直せる）。「次回から表示しない」は `pr_watch` を切る。スマホの「あとで」は端末の中だけ（DB に覚えない。ひとりでに開くのも端末ごとに 1 回）。
- 消している間は知らせの `cleaning`（worktrees の `onRemoving`。コアが持ち SSE で全部の画面へ）。印は「片付け中」で押せず、ひとりでにも開かず、開いているダイアログは閉じる。済めば知らせごと消え、失敗すれば戻る。

## 落とし穴
- 片付けると、そのワークツリーのチャットは作業場所が本体に戻り一覧から外れるので、アーカイブ・削除するチャットは先に覚えておく。
- 見張りを切ると、コアはそのプロジェクトの知らせを捨てる。スマホの片付けは知らせから引くので、「次回から表示しない」は片付けを受けてもらってから切る（先だと 404）。
- テスト: `prNoticeHostModel`・`@shared/worktrees/prNotice`・`core/prCleanup`・`core/routes.worktreePrs`（worktrees）。
