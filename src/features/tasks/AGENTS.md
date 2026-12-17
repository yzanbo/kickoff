# タスク（`features/tasks`）

ツールパネルの「タスク」。ノート `タスク/NNNN_名前` と DB の状態・ステップ・レビュー・GitHub 紐づけ・つながりの組。番号が ID、名前はフォルダから読む。

## 地図

- `@shared/tasks/`: `names`・`flow`・`steps`・`reviews`・`githubLinks`・`search`・`prompts`・`relocate`・`importing`・`branches`・`workplace`（状態 `@shared/chat/chatTask`）
- `core/service.ts`・`summaries.ts`: 芯（店・`sync`・控え・通知・`serial`）
- `core/structure.ts`・`candidateFolders.ts`: フォルダ作成・改名・削除・候補追従
- `core/edits.ts`・`stateEdits.ts`・`findingEdits.ts`・`githubLinkEdits.ts`・`githubStates.ts`・`proposals.ts`・`chats.ts`: 状態・指摘・GitHub・ステップ・参考資料・確かめ・`chatLinks.ts`
- `core/start.ts`・`workplace.ts`・`reviewGate.ts`・`branchSuggest.ts`・`db/`: 依頼（`fix-chat` 復元・`review-chat`）・実装場所・送信前ゲート・ブランチ案 / 店（`schema`・`db/reviews`・`db/githubLinks`・`db/branchSettings`）
- `core/folders.ts`・`backup.ts`・`pending.ts`・`imports.ts`・`candidateCarryOver.ts`: 置き場同期・控え・取り込み

## 決まり

- 正は DB。覚えたフォルダ → 控えの番号 → 名前の番号で探し直す（`resolveFolders`）。番号は使い回さない。
- フォルダ操作は notes `files`、番号付け・改名・削除・取り込みは `serial`。外の変更は `notes` で `sync`。番号付きフォルダは他プロジェクトへ移さない（`addTransferGuard`）。
- 控え（`.kickoff-*.json`）は別名書換で順書き。旧控えのみ `history` からレビュー完了数を復元し `reviews` と二重計上しない。
- 遷移は `canMove`（人）・`aiCanMove`（AI）。実行待ちはステップ 1 件以上、修正中は未対応指摘 1 件以上、取消は理由必須、完了は `doneBlockReason`（修正後再レビュー未了・未対応指摘あり拒否）で守る。
- ステップは `round` 毎に実行・レビューの 2 リスト。レビュー回（`task_reviews`）・指摘・経緯はタスク単位で保持し `reviewing → confirming` は IMMEDIATE 取引で件数固定。
- GitHub 紐づけ（`task_github_links`）は URL 正規化・一意制約で重複を防ぎ控え復元する。頼み方は変更種別のみ `task_prompts`。取り込み待ちは手動のみ。確かめは `task_proposals`。つながりは `task_chats`（1 チャット 1 行）。
- `localCommand` は文脈と確かめ結果を次の指示まで残す。

## 落とし穴

- 作成時に .md を置けなければフォルダごとゴミ箱へ。改名・印外しは `moveTaskFolder` を `selfMoves` で。
- 削除タスクは一覧のみ除外（開いた 1 件は 404 にしない）。
- 実装場所（`tasks` v23 `impl_workplace_kind`/`impl_worktree_path`・組は CHECK・`.kickoff-task.json`）は開始・修正開始（失敗時復元）・同プロ `edit_task` で記録し、未記録は `inferLegacyImplWorkplace` で補完、WT は `listWorktrees`（`prunable`/`folder_missing`）で検証。本体移動は `repoMoves.ts` がレビュー分も付け替え、控えの組ずれは未記録で読む。
- 既存チャットのレビューは `review-chat` と `ChatQueueGate`（`reviewGate.ts`）が判定し、`trustHold` 含め `startTurn` 開始時に「レビュー中」へ移す。送信待ち先頭不一致は保留し、状態・チャット変更と `onWorktreeRemoved`（tasks を知らせる）で再照合・再開。新しいチャットのレビューは `newChat` が作る前に実装場所を照らす（不一致・確認不可・新 WT は 409）。
- プロジェクト接頭辞設定（8 候補＋`null`・`ai_can_edit_prefix`）は `task_branch_settings` へ保存し SSE 通知する（共通 PUT 409）。案の前置き・文の答えは `resolveTaskBranchSuggestion` で除く。
- テストは `core/`・`@shared/tasks/`・`ui/**/*Model.test.ts`。
