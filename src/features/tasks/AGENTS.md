# タスク（`features/tasks`）

ツールパネルの「タスク」。ノート `タスク/NNNN_名前` と DB の状態・ステップ・レビュー・GitHub 紐づけ・つながりの組。番号が ID、名前はフォルダから読む。

## 地図

- `@shared/tasks/`: `names`・`flow`・`steps`・`reviews`・`findings`・`githubLinks`・`search`・`prompts`・`relocate`・`importing`・`branches`・`workplace`・`lock`・`requests`（状態 `@shared/chat/chatTask`）
- `core/service.ts`・`summaries.ts`: 芯（店・`sync`・控え・通知・`serial`）
- `core/structure.ts`・`candidateFolders.ts`: フォルダ作成・改名・削除・候補追従
- `core/edits.ts`・`stateEdits.ts`・`githubLinkEdits.ts`・`proposals.ts`・`chats.ts`: 状態・GitHub・確かめ
- `core/start.ts`・`workplace.ts`・`requestGate.ts`・`branchSuggest.ts`・`db/`: 依頼と印（`start-chat`・`fix-chat`・`review-chat`）・実装場所・ブランチ案 / 店
- `core/folders.ts`・`backup.ts`・`pending.ts`・`imports.ts`・`candidateCarryOver.ts`: 置き場同期・控え・取り込み

## 決まり

- 正は DB。覚えたフォルダ → 控えの番号 → 名前の番号で探し直す（`resolveFolders`）。番号は使い回さない。
- フォルダ操作は notes `files`、番号付け・改名・削除・取り込みは `serial`。外の変更は `notes` で `sync`。番号付きフォルダは他プロジェクトへ移さない（`addTransferGuard`）。
- 控え（`.kickoff-*.json`）は別名書換で順書き。旧控えのみ `history` からレビュー完了数を復元し `reviews` と二重計上しない。
- 状態は人も AI もどこへでも移す（人の PATCH は `via` 必須・menu/drag は青へ不可）。入った時は `stateEntry.ts`、移しても消さない。取消理由は省ける。古い控えの状態は `legacyStates`。
- ロック（`core/locks.ts`）: 青の状態で作業を頼まれたチャット（`worker_chat_id`・控えなし）か子孫が作業中なら、人の移し・確かめ・［続ける］と外の AI の移し・作業の書き込みを断る。
- ステップは実装 N・直し N のリスト、レビューは側ごとの回・観点・指摘（`core/AGENTS.md`）。確認へ移すと件数固定。
- GitHub 紐づけ（`task_github_links`）は URL 正規化・一意制約で重複を防ぎ控えから戻す。頼み方は変更種別のみ `task_prompts`。取り込み待ちは手動だけ。確かめは `task_proposals`、つながりは `task_chats`（1 チャット 1 行）。
- `localCommand` は文脈と確かめ結果を次の指示まで残す。

## 落とし穴

- 作成時に .md を置けなければフォルダごとゴミ箱へ。改名・印外しは `moveTaskFolder` を `selfMoves` で。
- 削除タスクは一覧のみ除外（開いた 1 件は 404 にしない）。
- 実装場所（`impl_workplace_kind`/`impl_worktree_path`・組は CHECK・控え）は実装側の頼むボタン（失敗で戻す）・同プロ `edit_task`・人の `impl-workplace` が記録し、未記録は `inferLegacyImplWorkplace` で補い WT は `isUsableWorktree` で検証。本体移動は `repoMoves.ts` がレビュー分も付け替え、控えの組ずれは未記録で読む。
- 頼むボタンは押すと（送信待ちでも）移し（`startButtons`）、依頼の番号（`request_number`・戻さない `last_request_number`）を印に入れ、送る直前に番号か状態がずれたら保留せず外して知らせる。番号は人の移しと `worker_chat_id` の入れ替えで消え、いまの依頼を人が消すと両方を空にする。レビューは頼む前と送る直前に実装場所を照らす。
- プロジェクト接頭辞設定と `ai_can_edit_prefix` は `task_branch_settings` へ保存し SSE 通知する（共通 PUT 409）。案の前置き・文の答えは `resolveTaskBranchSuggestion` で除く。
- テストは `core/`・`@shared/tasks/`・`ui/**/*Model.test.ts`。
