# ワークツリー（`features/worktrees`）

チャットごとの作業場所（`chats.worktree_path`。`null` なら本体）のうち、ワークツリーを作る・片付ける・実行環境。作業場所の型・一覧の店・色は `@/foundation/ui/workplace/`（コアは `@/foundation/core/workplace/`）、ファイル・変更は `src/features/files/CLAUDE.md`。

## 地図
- `core/service.ts`・`create.ts`: 一覧（`present`）・作る・ブランチ名の案・［AI で整える］。
- 消す `core/remove.ts`（確かめ `inspect.ts`・ゴミ箱へ `discard.ts`・控え `backup.ts`・戻す `trash.ts`）・後片付け `cleanup.ts`（段 `cleanupSteps.ts`・外付けから写す `trashCopy.ts`）・AI の後始末 `aiFinish.ts`。消した知らせ `events.ts`（`onRemoved` は database、`onChanged` と `mergeChecks` は github）。`core/headWatch.ts`: Git のフォルダと `refs/` を見張って `worktrees_changed`（先に `forgetWorktrees`）。
- `core/env/`: 実行環境（帯 `bands.ts`・`.env` の区切り `envRewrite.ts`）。`core/tools.ts`: `finish_worktree` と `PORT`。
- `ui/`: 帯 `WorktreeBar`・作る / 消す（`removeWorktreeFlow.ts`）・実行環境は作業場所の飾り。PR の知らせの店 `prNoticeStore.ts`。全変更 `ui/allChanges/`・`core/allChanges.ts`（git は同時に 4 つ）。

## 決まり
- 置き場所は一番上の隣の `<名前>-worktrees/<ブランチ>`。`GitWorktree` の `root` は一番上、`path` は作業するフォルダ（`worktree_path`・`?worktree=`。一番上へ戻すのはコアの中だけ）。
- 作る道はどれも `WorktreeService.create`（ほかの機能は土台の `creator()`、github は `WorktreesApi.create`）。`node_modules` を APFS の複製で写し、新しく作るときだけ実行環境を整える。
- 消すのは画面も AI も `WorktreeRemover`（画面は `confirmRemoveWorktree` で失うものを先に出す。数え方 `leftoversOf`・「消すと失う」は `only_here`）。すぐの段でフォルダと git の管理フォルダをゴミ箱へ移し（prune しない。違うディスクは隣の `.kickoff-trash/`）、チャットを本体へ（`usersOf`）・帯を空けて返す。
- Docker・リモート・本体の pull・外付けから写すのは `WorktreeCleanups` が裏で続け、SSE `worktree_cleanup`（頼んだ窓 `window_id`）で知らせる。途中のフォルダを重ねて消すと 409。
- 終わるときは後片付けを `CLEANUP_SETTLE_MS` まで待ち（`lingering`）、打ち切った段は表 `worktree_cleanup_leftovers` に残す（`GET /api/worktree-cleanups`）。外付けからの写しは起動したときに続ける（写し終えるまで `details.place` が隠しフォルダ。写している途中の戻す・消すは 409）。
- 「コンテナとデータも消す」は組の名前が本体と同じなら出さない。
- 実行環境はワークツリーごとにポートの帯と Docker の組の名前を分ける。決めるのは作るときだけ、書くのは Git の外のファイルだけ（管理している `.env` があれば `blocked`）。
- 色は `GitWorktree.hue`。一覧は土台の店 `worktreesStore` の 1 系統だけ。

## 落とし穴
- 片付けを予約したワークツリーは移す先にできない（`reservedFolders`）。Git の作業場所のない一覧は空で返す（失敗だと取り直し続ける）。
- `prepare` の順は `.env` を写す → 帯 → compose の番号 → `.env` の区切りと上書きファイル → 接続先の書き換え。途中の失敗で作成を失敗させない。AI と内蔵ターミナルに `PORT`（`envFor`）。
- ［AI で整える］は `untrackedOnly` のチャット（`src/features/guard/CLAUDE.md`）。
- 作業場所を移したら右の欄のタブも移す（`workplace_moved`）。
- 開発版で同時に動かせるワークツリーは 1 つ。
- テストは `core/routes.worktree{Env,Trash,Cleanup}.test.ts`・`@/features/guard/core/guard/scope.test.ts`。
