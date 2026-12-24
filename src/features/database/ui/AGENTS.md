# DB クライアントの画面（`features/database/ui`）

ツールパネルの「DB」・その別ウィンドウ・「全 DB」の画面と、⌘K の DB の節。

## 地図
- `client/`（殻 `DatabaseClient`。読むのは `LazyDatabaseClient`）・`state/`（`connectionsStore.ts`・`useDbClient`・`DbSurface`・`requestDbClient`・起動時の `chat-` 片付け `chatDbCleanupHost`）・`api.ts`（`dbApi`）
- `connection/`・`tree/`・`table/`・`sql/`・`write/`・`er/`・`ai/`（state → write → connection → tree・ai → table → sql・er → client の向きに読む）
- `allDb/`: 全 DB（欄は `all-<プロジェクト>`。右の木は選んだ接続だけ）
- ⌘K の「DB のテーブル」「DB の接続」の節 `paletteSource.tsx`（計算 `dbPaletteModel.ts`。読む場所は ⌘⇧O と同じ `client/dbFindSources.ts`。既定の場所は ER 図・AI と同じ `@shared/database/defaultPath`）。頼み `dbConnection`・`dbTable` は `client/useDbOpenRequest.ts` が DB クライアントに渡す（AI の `open_tool_view` も同じ頼み。`dbConnectionAiItem`・`dbTableAiItem`）

## 落とし穴
- SQL のタブから文を送るのは `sql/sqlRunner.ts` だけ（コアは同じタブの前の文を止めるので、いつも 1 つずつ。操作を足すときも `lane` を通し、部品から `/sql` を呼ばない）。
- 裏のタブの結果は `resultBudget.ts` で捨て、戻ったら読み取りの文だけ流し直す（条件は `sqlRunner.ts` の `mayRestore` に足す）。編集の保存は書き直している欄を先に決め、順は `buildEdits`（消す → 書き換える → 足す）。
- DB ワーカーが止まると（SQLite の文を止める・落ちる）、ほかのタブのコミットしていない変更も消える。コアの `db_transactions_lost` を `state/lostTransactionsHost.ts` が受け、印を外して知らせる。
- 読んだ行・結果がどの DB のものかは `@shared/database/runPlace` の `runPlaceOf`（テーブルのタブは `tableConnectionOf` の接続で）で見分ける（接続の ID は、つなぎ先を編集しても変わらない）。読み直すまでは前の DB の行が出たままなので、書き始めた変更には、出ている行を読んだ先の印を付ける（`shownPlaceOf`）。書く頼みには `place`（`connectionPlaceOf`）を添え、流す間に編集されていたらコアが断る。
- 書きかけの SQL は `state/sqlDrafts.ts` を通す（画面が外れても保存し、`discard` はタブがなくなるときだけ）。
- 長い値（`DbLongText`）は頭だけ届く（書き直しの前に `fillRow`、書き出しの前に `readForExport`。読めなければ書き出さない）。手順ノートの名前を変えたら `renameNoteTab`。ER 図の箱の寸法 `erBox.ts` は `db-er.css` と合わせる。
