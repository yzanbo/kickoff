# ストレージ（`features/storage`）

Kickoff 関連の使用容量を種類ごとに測って見せ、選んだものをまとめて消す（設定の「ストレージ」）。種類の中身と文は知らず、データを持つ機能が `StorageApi.register` で登録する。

## 地図

- `src/shared/storage/`: 種類の一覧 `STORAGE_KINDS`（名前・並び・消し方）・取り決め・SSE（`storage` = 読み直す、`storage_removed` = 消し終えた文）。端末（スマホ）には開かない。
- `core/fixedRows.ts`: 決まった行だけの種類の形 `removableRows`。
- `core/sources.ts`: 登録の形 `StorageSource` と、場所を足していくだけの測り方 `measurePlaces`。
- `core/measurer.ts`: 1 度に 1 つずつ、速いもの（`cost`）から測って保存する。
- `core/remover.ts`: まとめて消す（1 度に 1 つのまとまり・1 件ずつ。組で消すものは `removeMany`）。文は `core/removalText.ts`。
- `core/views.ts`: 画面に返す形。`core/store.ts`: 表 `storage_results`（前の結果）・`storage_job`（途中の進みと知らせ）。
- 測る補助コマンドは `native/kickoff-diskusage`、DB の集計は `foundation/core/db/readAside.ts`、消したあとの空きは `k.reclaim`。
- 各機能の登録は、その機能のコアの storageSource.ts（chat・dbBackup・worktrees は `core/storage/`）。ワークツリーに添えるタスクは、tasks が答えを `src/app` 経由で worktrees に渡す。
- 消す画面: `StorageKindList.tsx`（選ぶ）→ `StorageRemoveDialog.tsx` → `StorageRemovalNotes.tsx`（進みと残ったもの）。トーストは `storageRemovedHost.ts`。
- `ui/StorageUsage.tsx`: 全体（合計・横棒・種類の行）と、開いた種類の一覧の切り替え。測った時刻は `MeasuredLine.tsx`、計算は `storageModel.ts`。

## 決まり

- 登録の `id` は前の結果を引く鍵なので、付けたら変えない。
- 2 回数えない: 登録は、数える場所を `roots` で全部言う。`Measuring.folder` が、中にあるほかの登録の場所を除く。登録のないものは「その他」に出る。
- 保存先と違うディスクの分は `external` に入れ、合計に足さない。いま読めないものは `before` で引き継ぐ。
- 保存するのは大きさだけ。名前・状態・消せない理由は、一覧を読むたびに `list` で作る（古い理由で消さない）。
- 測り始めるのは、開いたときの `POST /api/storage/open` と［測り直す］だけ。SSE での読み直しは `GET`（読み直しで測ると終わらない）。
- 種類の色は `KIND_TONES`（8 色まで。近い種類は同じ色）。色だけで伝えず、名前と大きさを必ず出す。
- `remove` は持ち主の既存の消し方を呼び、消す直前にもう一度確かめる。見せたとき（`check` の `marks` → `seen`）と違えば `kept` を理由つきで返す。
- ゴミ箱に入れたら `onTrashed(trashId)`、ゴミ箱を通さずに消し始めるときに `onPurging` を呼ぶ。途中で終わったら、次の起動で実物（`leftOf`・`list`）と比べて知らせる。
- 途中まで消えて残ったものは、`kept` に `partly` を付ける。残ったものの知らせは、見えているウィンドウが `announce` で 1 回だけ受け取る（ストレージの画面には閉じるまで残す）。
- 進みは 1 件ごとに書かない（`saveSoon`）。
- ゴミ箱を通して完全に消すものは、`purgeForStorage`（trash）で、消し始める前と後の失敗を分ける。
- 1 件ごとに呼ぶと重い片付けは `holdCleanup` でためて、最後に 1 回流す（次の起動でも）。
- 進みを `storage_job` に書けなくても消し続ける（ディスクの空きを作るために消していることが多い）。
- ⌘Q は全部待つ（`unfinished`）。ほかは 1 件（`lingering`）。
- 全部の種類の登録のテストは `src/app/core/storageKinds.test.ts`。
