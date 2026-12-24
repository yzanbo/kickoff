# DB ワーカー（`features/database/worker`）

DB に触る別のプロセス（Electron ではメインが起こし MessagePort でコアと直結。重い SQL・止まった DB でコアを止めない）。

## 地図
- `handler.ts`（頼みを受ける・`serial`）・`connect.ts`・`tunnel.ts`（SSH）・`sshHostKey.ts`
- ドライバは流し方 `DbConn`（`conn.ts`）と読み方 `DbCatalog` を `common.ts` の `driverOf` で組む（`postgres/`・`mysql/`・`sqlite.ts`）

## 決まり
- ワーカーからコアを読まない（取り決めの型 `@shared/database/` だけ）。コアはドライバと `yaml` を読み込まない（ドライバは使うときに `import()`。`testing/inProcessWorker.ts` を core から読まない）。
- 読み取り専用は DB 側でもかける。読み取り専用の SQLite は ATTACH も断る。
- ssh・シェルは `spawnTracked` で起こし、止めるときは子孫ごと。

## 落とし穴
- 同じ接続の名前への頼みは `serial` で 1 つずつ流す（並べると二重に開く）。
- 止める（`handler.ts` の `cancel`）は投げない（ワーカーごと落ち、ほかのタブのコミットしていない変更も消える）。つないでいる途中に止めた頼みは流さず、止める頼みが届き終わるまで次の文も流さない（`handlerCancel.test.ts`）。閉じる（`closeWhere`）ときも、待っている頼みを流さず、止める頼みが届き終わってから接続とトンネルを閉じる。
- SQLite の文はワーカーを止めて流れ、その間に「書き込み」と「閉じる」がたまる。流す直前に `catchUp.ts` でコアの返事を待ち、先に送られた「閉じる」を受けきる（返事を待つ間に別の文を始めないよう、SQLite の文はタブをまたいで 1 つずつ）。Electron の MessagePort は 1 通ずつ別の回で届くので、`setImmediate` では足りない。
- 止める頼みは、DB が流している文にしか効かない。続けて流すもの（`applyStatements`）は、文と文の間でも止めたかを見る。
- トランザクションの途中で切れた接続を、黙ってつなぎ直さない（次の文だけがコミットされる）。失敗のあとの様子は `transaction.ts` が見て、答えの `in_transaction` でコアの印を外す（`handlerTransaction.test.ts`・`transactions.dbtest.ts`）。
- PostgreSQL は、失敗した途中の COMMIT に、失敗ではなく ROLLBACK と答える（`assertNotRolledBack`）。失敗の答えのあとに届く ReadyForQuery を待ってから様子を見る（`syncTransaction`）。pg-cursor が捨てる失敗は `failure` で受ける。pg-cursor は `COPY` のやり取りを受けられず、そのままだとワーカーごと落ちるので、`QueryCursor` が受けて文の失敗にする。
- mysql2 は、切れたことを接続か文の片方にしか知らせない（コールバックで届いた失敗は `failed`、流れて受ける文は `inflight`。`handlerMysqlLost.test.ts`）。
- SSH トンネルはパスワードをファイルに書かず、同じ踏み台・同じ DB は 1 本を使い回す。known_hosts には画面で見せた指紋と合うときだけ足す。
- テスト: `*.test.ts`・`*.dbtest.ts`（`npm run test:db`。Docker で DB を立てる）。
