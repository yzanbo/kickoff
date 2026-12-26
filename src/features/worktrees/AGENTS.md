# ワークツリー（`features/worktrees`）

チャットの作業場所（`chats.worktree_path`。`null` は本体）のうち、ワークツリーを作る・片付ける・実行環境。作業場所の型・一覧の店・色は土台の `workplace/`、ファイル・変更は `files/AGENTS.md`。

## 地図
- `core/service.ts`・`create.ts`: 一覧（`present`）・作る・ブランチ名の案・［AI で整える］。
- 消す `core/remove.ts`（確かめ `inspect.ts`・使っているチャット `users.ts`・tasks へ `removal.ts`・ゴミ箱へ `discard.ts`・戻す `trash.ts`。ブランチだけは `branchRemove.ts`・`branchTrash.ts`）・後片付け `cleanup.ts`（手順 `cleanupSteps.ts`・外付けの写し `trashCopy.ts`）・AI の後始末 `aiFinish.ts`。消した知らせ `events.ts`（`onRemoved` は database・`onChanged`・`onRemoving`・`mergeChecks` は github）。`core/headWatch.ts`: `.git` と `refs/` を見て `worktrees_changed`（先に `forgetWorktrees`）。
- `core/storage/`: 使用容量。`core/env/`: 実行環境（範囲 `ranges.ts`・区切り `envRewrite.ts`）。`core/tools.ts`: `finish_worktree` と `PORT`。
- `ui/`: ワークツリーの行 `WorktreeBar`・作る / 消す（`removeWorktreeFlow.ts`・トースト `removalToasts.ts`・`cleanupNotices.ts`）・実行環境は作業場所の飾り。PR の知らせの店 `prNoticeStore.ts`。全変更 `ui/allChanges/`・`core/allChanges.ts`（git は同時に 4 つ）。

## 決まり
- 置き場所は一番上の隣の `<名前>-worktrees/<ブランチ>`。`GitWorktree` の `root` は一番上、`path` は作業するフォルダ（`worktree_path`・`?worktree=`。一番上へ戻すのはコアだけ）。
- 作る道はどれも `WorktreeService.create`（ほかの機能は土台の `creator()`、github は `WorktreesApi.create`）。元を番号に直す・頼みとの食い違いを断るのは `core/bases/origin.ts`、何から作ったかを覚えるのは `core/bases/record.ts`、いまの様子は `facts.ts` だけ（`docs/worktree-base.md`）。`node_modules` を APFS の複製で写し、新しく作るときだけ実行環境を整える。途中で止める・作りかけを控えるのは `WorktreeMaking`（片付けは頼んだ側）。
- 消すのは画面も AI も `WorktreeRemover`（画面は `confirmRemoveWorktree` で失うもの（`core/loss.ts`。git の失敗は 0 件にしない）を先に出す）。消す間は片付け中の印（`holdWorkplace`。`opts.hold` なら呼ぶ側の印）。すぐ済ませる手順でフォルダと管理フォルダをゴミ箱へ（prune しない。外付けは隣の `.kickoff-trash/`）・中のターミナルを止め（`close_terminals`）・チャットを本体へ・範囲を空ける。
- 裏の後片付け `WorktreeCleanups` と、フォルダのないワークツリーの細かい決まりは `docs/worktrees.md`（変えたら同じコミットで直す）。
- 実行環境はワークツリーごとにポートの範囲と Docker の組の名前を分ける（本体と同じ組なら「コンテナとデータも消す」は出さない）。決めるのは作るときだけ、書くのは Git の外のファイルだけ（管理している `.env` なら `blocked`）。
- 色は `GitWorktree.hue`、一覧は `worktreesStore`。

## 落とし穴
- 片付けを予約したワークツリーは移す先にも、新しいチャットの場所にもできない（`reservedFolders`）。Git でないフォルダの一覧は空で返す（失敗だと取り直し続ける）。
- `prepare` の順は `.env` を写す → 範囲 → compose の番号 → `.env` の区切りと上書きファイル → 接続先の書き換え。失敗しても作成は続ける。AI と内蔵ターミナルに `PORT`（`envFor`）。
- ［AI で整える］は `untrackedOnly` のチャット（guard の AGENTS.md）。
- 開発版で同時に動かせるワークツリーは 1 つ。
- テストは `core/routes.worktree*.test.ts`・`@/features/guard/core/guard/scope.test.ts`。
