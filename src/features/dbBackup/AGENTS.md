# DB の控え（`features/dbBackup`）

`kickoff.db` の控えを 1 日 1 回取り、そのたびに壊れていないかも調べる。

## 地図

- `core/keeper.ts`: いつ取るか（起動の 1 分後と 1 時間ごとに見て、前の控えから 20 時間たっていれば取る）。
- 取り方・残す数・壊れの見分けは土台（`@/foundation/core/db/backup.ts`・`backupWorker.ts`・`damage.ts`）。

## 決まり

- 控えは `<保存先>/db-backups/kickoff-<database_id の頭 8 文字>-<UTC の日時>.db`。同じ `database_id` の分だけを新しいほうから 3 つ残す。
- 写しを `quick_check` で調べ、よいと分かってから名前を付け、そのあとで古い控えを消す（よい控えを悪い写しで押し出さない）。
- 壊れているときは控えにせず、前の控えも消さない。次に調べるのは 20 時間後（大きな DB を 1 時間ごとに写さない）。空き不足などで取れないだけなら 1 時間後にまた試す。
- 元の表から作り直せる索引（全文検索と、行の数が合わないだけの索引）は、コアの接続で作り直してから 1 回だけ取り直す。
- 止めるときは別スレッドが終わるまで待つ（DB を閉じる前）。
- メモリの DB・別スレッドのファイルを渡されない起動（テスト）では取らない。
- テスト: `core/keeper.test.ts`・`src/foundation/core/db/backup.test.ts`・`damage.test.ts`。わざと壊す DB は `@/foundation/core/db/testing`。
