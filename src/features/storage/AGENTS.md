# ストレージ（`features/storage`）

Kickoff 関連の使用容量を種類ごとに測って見せ、選んだものをまとめて消す（設定の「ストレージ」）。種類の中身は知らず、データを持つ機能が `StorageApi.register` で登録する。

## 地図

- `src/shared/storage/`: 種類の一覧 `STORAGE_KINDS`（名前・並び・消し方）・取り決め・SSE（`storage` = 読み直す、`storage_removed` = 消し終えた文）。端末（スマホ）には開かない。
- `core/fixedRows.ts`: 決まった行だけの種類の形 `removableRows`。
- `core/sources.ts`: 登録の形 `StorageSource`（`roots`・`measure`・`list`・`check`・`order`・`remove`・`holdCleanup`）と、場所を足していくだけの測り方 `measurePlaces`。
- `core/measurer.ts`: 1 度に 1 つずつ、速いもの（`cost`）から測って保存する。
- `core/remover.ts`: まとめて消す（1 度に 1 つのまとまり・1 件ずつ）。文は `core/removalText.ts`。
- `core/views.ts`: 画面に返す形。`core/store.ts`・`schema.ts`: 表 `storage_results`（前の結果）・`storage_job`（消している途中と知らせ）。
- 測る補助コマンドは `native/kickoff-diskusage`（`@/foundation/core/system/diskUsage.ts`）、DB の集計は `@/foundation/core/db/readAside.ts`、消したあとの空きは `k.reclaim`。
- 各機能の登録は、その機能のコアの storageSource.ts（chat・dbBackup・worktrees は `core/storage/`）。ワークツリーに添えるタスクは、tasks が答えを `src/app` 経由で worktrees に渡す。
- 選んで消す画面: `StorageKindList.tsx`（選ぶ）→ `StorageRemoveDialog.tsx`（確かめ）→ `StorageRemovalNotes.tsx`（進みと残ったもの）。終わりのトーストは `storageRemovedHost.ts`。
- `ui/StorageUsage.tsx`: 全体（合計・横棒・種類の行）と、開いた種類の一覧 `StorageKindList.tsx` の切り替え。測った時刻と［測り直す］は `MeasuredLine.tsx`、文と合計の計算は `storageModel.ts`、店は `api.ts`。

## 決まり

- 登録の `id` は前の結果を引く鍵なので、付けたら変えない。新しい種類は `STORAGE_KINDS` に 1 行足す。
- 2 回数えない: 登録は、数える場所を `roots` で全部言う。`Measuring.folder` が、中にあるほかの登録の場所を除く。登録のないものは「その他」に出る。
- 保存先と違うディスクの分は `external` に入れ、合計に足さない（消してもこの Mac の空きは増えない）。
- 保存するのは大きさだけ。名前・状態・消せない理由は、一覧を読むたびに `list` で作る（古い理由で消さない）。
- 測り始めるのは、開いたときの `POST /api/storage/open` と［測り直す］だけ。SSE での読み直しは `GET`（読み直しで測ると終わらない）。
- 種類の色は `KIND_TONES`（8 色まで。近い種類は同じ色）。色だけで伝えず、名前と大きさを必ず出す。
- 画面は種類を知らずに描く。行（`StorageItem`）と確かめ（`StorageCheck`）の文は、持ち主が作る。
- `remove` は持ち主の既存の消し方を呼び、消す直前にもう一度確かめる。見せたとき（`check` の `marks` → `seen`）と違えば `kept` を理由つきで返す。
- ゴミ箱に入れたら `onTrashed`、完全に消し始めるときに `onPurging` を呼ぶ（途中で終わったあとの知らせが、これで変わる）。
- ゴミ箱を通して完全に消すものは、`purgeForStorage`（trash）で、消し始める前と後の失敗を分ける。
- 1 件ごとに呼ぶと重い片付けは `holdCleanup` でためて、最後に 1 回流す（次の起動でも）。
- 終わるときは、いまの 1 件だけを待つ（`lingering`）。残りは `storage_job` に残り、次の起動で知らせる。
- テスト: `core/*.test.ts`・`ui/storageModel.test.ts`。全部の種類の登録は `src/app/core/storageKinds.test.ts`。
