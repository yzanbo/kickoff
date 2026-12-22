# DB の控え（`features/dbBackup`）

`kickoff.db` の控えを 1 日 1 回取り、そのたびに壊れていないかも調べて、壊れている・何日も取れていないことを知らせる。

## 地図

- `core/keeper.ts`: いつ取るか（起動の 1 分後と 1 時間ごとに見て、前の控えから 20 時間たっていれば取る）。
- `core/health.ts`: 何を知らせるか（純粋）。`core/healthStore.ts`: 壊れを見つけた時刻・知らせを閉じた時刻の覚え（`meta` の表。書けなければメモリだけ）。
- `src/shared/dbBackup/`: 取り決めと SSE（`db_backup`）。端末（スマホ）には開かない。
- `ui/DbBackupNotice.tsx`: 画面の上の知らせ（`kit/TopNotice`）。文は `ui/noticeModel.ts`。
- 取り方・残す数・壊れの見分けは土台（`@/foundation/core/db/backup.ts`・`backupWorker.ts`・`damage.ts`）。
- 控えに戻す: 入れ替えは `@/foundation/core/db/restore.ts`、起動できない原因は `startFailure.ts`、直しは `src/app/core/afterRestore.ts`、聞くダイアログは `src/foundation/desktop/app/startFailureDialog.ts`、使っている最中は `restoreInUse.ts`（控えは別スレッドで調べる）。戻したあとの知らせは `core/replaced.ts`。

## 決まり

- 控えは `<保存先>/db-backups/kickoff-<database_id の頭 8 文字>-<UTC の日時>.db`。同じ `database_id` の分だけを新しいほうから 3 つ残す。
- 写しを `quick_check` で調べ、よいと分かってから名前を付け、そのあとで古い控えを消す（よい控えを悪い写しで押し出さない）。
- 壊れているときは控えにせず、前の控えも消さない。次に調べるのは 20 時間後。空き不足などで取れないだけなら 1 時間後。
- 知らせは、閉じても直っていなければ 1 日たつとまた出す。壊れは、見つけたあとに控えが取れたら直ったとみなす。取れない日は 3 日から知らせる（何日も開かなかっただけでは出さない）。
- 作り直せる索引（全文検索と、行の数が合わないだけの索引）の壊れは、作り直してから 1 回だけ取り直す。
- 止めるときは別スレッドが終わるまで待つ（DB を閉じる前）。

## 控えに戻す

- 入れ替えは、コアが DB を開く前に名前替えだけで行う。並びを `db-restore.json` に書いてから始め、どこで落ちても次の起動で続きから進む。
- 控えは `quick_check` に通してから入れ替える。いまの DB は `-wal`・`-shm` ごと `kickoff.db.broken-<ID>` に残し、自動では消さない。
- 直しの途中（`fix`）で起動できなければ、1 つ前の控えか、戻す前の DB（何度戻しても初めの DB）を選べる。
- DB がない・0 バイトなのに使っていた跡があれば、空の DB で始めずに止める。「新しく始める」は、DB と組のフォルダ（`startCore.ts` の `FRESH_FOLDERS`）もよける。
- 戻す先を出すのは、壊れている・ない・戻したあとの失敗だけ（使用中・空き不足・新しい DB・版の失敗は、戻しても直らない）。
- 起動できないときは 1 回だけ聞く（確かめるのは、控えに戻せるのに「新しく始める」ときだけ）。使える控えがない壊れ方でも「新しく始める」を出す。
- 選んだものは 1 回の起動にだけ渡す（引き継ぐと、落ちるたびに戻る）。入れ替わったかは DB の印（`database_mark`）で見る。
- 会議の録音中は聞かず（書き終えるまで待つ）、使っている最中の「戻す」も断る。戻す間は録音を始めさせない。

- テスト: `core/*.test.ts`・`ui/noticeModel.test.ts`・`src/foundation/core/db/backup.test.ts`・`damage.test.ts`・`restore.test.ts`・`startFailure.test.ts`・`src/app/core/startCore.test.ts`・`restore.test.ts`。わざと壊す DB は `@/foundation/core/db/testing`。
