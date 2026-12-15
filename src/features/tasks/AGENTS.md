# タスク（`features/tasks`）

ツールパネルの「タスク」。ノートの `タスク/NNNN_名前`（資料の置き場）と DB の状態・ステップ・レビュー・GitHub 紐づけ・つながりの組。番号が ID、名前はフォルダから読む。

## 地図

- `@shared/tasks/`: `names`・`flow`・`steps`・`reviews`・`githubLinks`・`search`・`prompts`・`relocate`・`importing`・`branches`（状態は `@shared/chat/chatTask`）
- `core/service.ts`・`summaries.ts`: 芯（店・読み直し `sync`・控え・知らせ・`serial`）
- `core/structure.ts`・`candidateFolders.ts`: フォルダの作成・改名・削除・候補の追従
- `core/edits.ts`・`stateEdits.ts`・`findingEdits.ts`・`githubLinkEdits.ts`・`proposals.ts`・`chats.ts`: 状態・レビュー指摘・GitHub 紐づけ・ステップ・参考資料・確かめ・つながり（`chatLinks.ts`）
- `core/start.ts`・`db/`: ボタン依頼（既存チャット指摘修正 `fix-chat` と失敗時ロールバック含む）・ブランチ案 / 表ごとの店（`schema`・`db/reviews`・`db/githubLinks`）
- `core/folders.ts`・`backup.ts`・`pending.ts`・`imports.ts`・`candidateCarryOver.ts`: 置き場同期・控え・取り込み待ち・取り込み

## 決まり

- 正は DB。覚えたフォルダ → 控えの番号 → 名前の番号で見つけ直す（`resolveFolders`）。番号は使い回さない。
- フォルダ・ファイルは notes の `files` で動かす。番号付け・改名・削除・取り込みは `serial`。外の変更は `notes` の知らせで `sync`。番号付きのフォルダは他プロジェクトへ移さない（`addTransferGuard`）。
- 控え（`.kickoff-*.json`）は別名書き換えで順に流す。旧控えだけ `history` からレビュー完了回数を復元し、新控えの `reviews` とは二重に数えない。
- 移り方は `canMove`（人）・`aiCanMove`（AI）。実行待ちへはステップ 1 件以上、レビュー指摘修正中へは未対応指摘 1 件以上、取消は理由必須、完了は `doneBlockReason`（修正後の再レビュー必須・未対応指摘ありを拒否）で守る。
- ステップは実装の回（`round`）ごとに実行・レビューの 2 リスト。レビューの回（`task_reviews`）・指摘（`task_review_findings`）・経緯（`task_review_finding_entries`）はタスク単位で保持し、`reviewing → confirming` は IMMEDIATE トランザクションで件数を固定する。
- GitHub 紐づけ（`task_github_links`）は URL 正規化と一意制約で重複を防ぎ、GitHub 接続とは独立して保存・控え復元する。
- 頼み方は変えた種類だけ `task_prompts`。取り込み待ちは人が押したときだけ取り込む。確かめは `task_proposals`。つながりは `task_chats`（1 チャット 1 行）。
- `localCommand` では文脈と確かめの結果を次の指示まで残す。

## 落とし穴

- 作成時に .md を置けなければフォルダごとゴミ箱へ。改名・印外しは `moveTaskFolder` を `selfMoves` で。
- 消したタスクは一覧からだけ外す（開いた 1 件は 404 にしない）。
- テストは `core/`・`@shared/tasks/`・`ui/**/*Model.test.ts`。
