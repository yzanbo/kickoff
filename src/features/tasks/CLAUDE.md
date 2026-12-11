# タスク（`features/tasks`）

ツールパネルの「タスク」。タスク = ノートの `タスク/NNNN_名前`（資料の置き場）と DB の状態・ステップ・つながりの組。番号が ID、名前はフォルダから読む。

## 地図

- `@shared/tasks/`: 名前 `names.ts`・流れ `flow.ts`・回とリスト `steps.ts`・探す `search.ts`・頼み方 `prompts.ts`・探し直す `relocate.ts`・取り込み方 `importing.ts`（状態・並びは `@shared/chat/chatTask.ts`）
- `core/service.ts`: 芯（店・読み直し `sync`・控え・知らせ・1 つずつ流す `serial`）
- `core/structure.ts`: フォルダの作成・改名・削除・タスク候補・ノートの移動の追従
- `core/edits.ts`・`proposals.ts`・`chats.ts`: 状態・ステップ・参考資料・候補 / 確かめ / つながり（決め方 `chatLinks.ts`）
- `core/start.ts`・`db/`: 1 件の画面のボタンで頼む / 表ごとの店（表は `schema.ts`）
- `core/folders.ts`・`backup.ts`・`pending.ts`・`imports.ts`・`candidateCarryOver.ts`: 置き場を DB と合わせる / 控え / 取り込み待ちの中身 / 取り込む / `タスク/受け箱/` の引き継ぎ

## 決まり

- 正は DB。覚えたフォルダ → 控えの番号 → 名前の番号で見つけ直す（`resolveFolders`）。なければ `folder_missing`。番号は使い回さない（`task_numbers` と置き場・控えの最大の次）。
- フォルダ・ファイルは notes の `files` で動かす（ノートのチャットが付いていく）。番号付け・改名・消す・取り込みは `serial` で。
- 外の変更は知らせ `notes` でまとめて `sync`。ノートの操作は `onCreated`・`onMoved`・`onTrashed`・`onMovedAcross` で追う（候補の状態は運ぶ）。番号付きのフォルダ・置き場はほかのプロジェクトへ移さない（`addTransferGuard`）。
- 控え（`.kickoff-task.json`・`.kickoff-candidate.json`）は別の名前に書いて置き換え、順に流す。ほかのプロジェクトのタスクは「ID:番号」（`refs.ts`。ID はこの Mac だけ）。
- 候補の状態の行は完了・取消だけ（理由は戻しても残る）。Kickoff の操作で来た候補は前の候補の残りを消す。
- 移り方は `canMove`（人）・`aiCanMove`（AI）。実行待ちへはステップが 1 つ以上、取消は理由が要り、検討中へ戻すと確定前。人か AI かを記録する（候補の記録はタスクへ写す）。
- ステップは回（`round`）ごとに実行・レビューの 2 つのリスト。直しで戻すと空の新しい回（`opensNewRound`）。数える・変えるのはいまの回（`progressKindOf`）。
- 頼み方は変えた種類だけ `task_prompts`。頼むと最初の作業の前に待ちを中へ（`startMoveOf`。新しいチャットは chat の `beforeRun`）。
- 取り込み待ちは人が押したときだけ取り込む（控え → 頭の印 → 検討中。印は外す）。番号で始まる名前の、つながりのないチャットはつなぎ、番号と印を外す。
- 確かめは `task_proposals`（同じ対象・種類で 1 つ。古いと `replaced`・合わないと `stale`）。
- つながりは `task_chats`（1 チャット 1 行。task_id が null = 引き継ぎを外した）。決め方は自分の行 → ノートの場所 → 近い先祖（`provideTaskOf`）。変えたら子孫ごと知らせ直す（`republishFamily`）。ほかのプロジェクトへ移すと `onProjectMoved` で外す。

## 落とし穴

- 作るとき .md を置けなければフォルダごとゴミ箱へ（取り込み待ちに出さない）。
- 名前を変える・印を外すのは `moveTaskFolder`（同じ名前の中のファイルが先）を `selfMoves` で（noteMoved は行だけ。控えと知らせは 1 回）。
- 消したタスクは一覧からだけ外す（開いている 1 件は 404 にしない）。
- テスト: `core/`・`@shared/tasks/` の `*.test.ts`・`ui/**/*Model.test.ts`。
