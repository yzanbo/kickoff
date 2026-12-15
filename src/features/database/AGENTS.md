# DB クライアント（`features/database`）

ツールパネルの「DB」・その別ウィンドウ・「全 DB」。ワーカーは `worker/AGENTS.md`。受け入れ: `docs/features.md` の `DB-`。

## 地図
- `core/service.ts`: 登録 `connections`・つなぐ先 `target`・木 `browse`・SQL のタブ `sqlTabs`・AI の SQL `aiQuery`・金庫 `secrets`。`core/workerClient.ts`（`DbWorkerClient`）
- `core/paletteItems.ts`: palette の `open_tool_view` が指す接続・テーブル（見せない接続は名前を出さずに断る。テーブルはそのチャットの作業場所でつないで引く）
- 画面（`ui/`）の地図と落とし穴は `ui/AGENTS.md`

## 決まり
- この Mac のアプリの中だけ（`window.kickoff` がなければ「DB」も ⌘K の節も出さない）。開くまで画面と色付けを読み込まない。⌘K からはつなぎに行かない（テーブルはつないでいる接続だけ）。
- パスワードは `secrets` に `safeStorage` で暗号化（画面には `has_password` だけ）。Kickoff 自身の DB は実体のパスで比べて断る。
- 読み取り専用（文の判定と DB 側）を外すのは「書き込む」の間だけ（環境の名前を打たせる。タブだけ・覚えない）。SQL は 1 回に 1 文。
- 絞り込み・行の変更の SQL は `dbFilter.ts` / `dbEdit.ts` が組む（値はいつも params、WHERE は `assertWhere`）。行の変更は 1 つのトランザクションで、1 行に当たらなければ全部取り消す。
- AI は呼び出しごとの新しい接続・AI 用のユーザー・時間の上限 2 つ。結果は頭の行だけ（多ければ一時フォルダに CSV）、`<db_data>` で包む。見せない接続は名前も出さず、AI に渡すボタンも押せなくする（直接つなぐのを断る守りは、共通のチャットでは読めるプロジェクトの分も）。つなぐときにコマンドを流す接続は AI に使わない。
- 共通の接続（持ち主は共通）を AI で使えるのは共通のチャットだけ（ツールはチャットのプロジェクトで引く。プロジェクトへは写せる）。`open_sql` とツールの行の「SQL のタブで開く」は、ツールパネルの DB（頼み `dbSql`。共通のチャットは全 DB）の新しい SQL のタブに開く。

## 落とし穴
- 守りを変える前にテストを見る: 文の判定 `sqlStatements.test.ts`・DB 側の読み取り専用 `worker/drivers.dbtest.ts`・ATTACH `handler.test.ts`・AI `aiTools.test.ts`・`tools.test.ts`・`hiddenDb.test.ts`・`aiFormat.test.ts`・暗号化 `secrets.test.ts`・自身の DB `core/routes.test.ts`・日時と大きな整数は文字 `values.test.ts`。端末には開かない。
- 文の判定は SELECT の中の関数を見ない（`pg_terminate_backend` は READ ONLY でも通る。AI 用の読み取り専用ユーザーを勧める理由）。
- キーチェーンで開けなければ 409 `db_password_locked`（画面は `askDbPassword` で聞きメモリにだけ持つ。AI のツールは失敗）。
- 共通の接続の SQLite は / か ~ からだけ（相対は共通の作業フォルダに解ける。`target.ts` が断り、写すときは元の場所で直す）。取り込みはない。
- 準備のコマンド（`prep`）は確かめるまで流さない。「書き込む」を戻す時計にコミット・取り消しを数えない。トランザクションの途中で替える・閉じるときは `finishSession` で聞く。
