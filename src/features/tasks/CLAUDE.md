# タスク（`features/tasks`）

ツールパネルの「タスク」。タスク = ノートのフォルダの `タスク/NNNN_名前`（資料の置き場）と DB の状態・ステップ・つながりなどの組。番号が ID、名前はフォルダから読む（AI は `core/`・画面は `ui/`）。

## 地図

- `@shared/tasks/`: 名前 `names.ts`・流れ `flow.ts`・探す `search.ts`・頼み方 `prompts.ts`・探し直し `relocate.ts`・取り込み方 `importing.ts`（状態・並びは `@shared/chat/chatTask.ts`）
- `core/service.ts`: 芯（店・読み直し `sync`・控え・知らせ・1 つずつ流す `serial`）
- `core/structure.ts`: フォルダを作る・名前を変える・消す・受け箱・ノートの移動とゴミ箱への追従
- `core/edits.ts`・`proposals.ts`・`chats.ts`: 状態・ステップ・参考資料・候補 / 確かめ / つながり（決め方 `chatLinks.ts`）
- `core/start.ts`: 1 件の画面のボタンで頼む
- `core/folders.ts`・`backup.ts`・`pending.ts`・`imports.ts`: 置き場を DB と合わせる / 控え / 取り込み待ちの中身 / 取り込む
- `core/db/`: 表ごとの店（表は `core/schema.ts`）

## 決まり

- 正は DB。覚えたフォルダ → 控えの番号 → 名前の番号の順で見つけ直す（`resolveFolders`）。なければ `folder_missing`。番号は使い回さない（`task_numbers` と置き場・控えの最大の次）。
- フォルダ・ファイルは notes の `files` で動かす（ノートのチャットが付いていき、知らせ `notes` も出る）。番号を付ける・名前を変える・消す・取り込むは `serial` の中で。
- 外（Finder・シェル）の変更は知らせ `notes` でまとめて `sync`。ノートの操作の移動・ゴミ箱は `onMoved`・`onTrashed` で付け替える。番号付きのフォルダ・置き場はほかのプロジェクトへ移さず（`addTransferGuard`）、受け箱の状態は運ぶ（`onMovedAcross`）。見つからないノートは notes の `addRelocator` で番号から探し直す。
- 控え（`.kickoff-task.json`・`.kickoff-inbox.json`）は別の名前に書いて置き換え、順に流す。
- 受け箱の候補の状態の行は済・取消だけ（理由は戻しても残り次の下書きに）。
- 移り方は `canMove`（人）・`aiCanMove`（AI）。タスク化はステップが 1 つ以上、取消は理由が要る（戻すと確定前へ）。人か AI かを記録に残す。
- 頼み方は変えた種類だけ `task_prompts` に持つ（消すと既定。知らせ `task_prompts`）。頼むときは最初の作業の前に実行待ちを実行中へ（新しいチャットは chat の `beforeRun` で）。
- 取り込み待ちは人が押したときだけ取り込む（控え → 頭の印 → 検討中。印は名前から外す）。番号で始まる名前の、つながりのないチャットはつなぎ、名前の番号と印を外す。
- 確かめは `task_proposals` に残す（同じ対象・種類で 1 つ。古いと `replaced`・合わないと `stale`。つなぎ替えはつながりが変わると見直す）。
- つながりは `task_chats`（1 チャット 1 行。task_id が null は引き継ぎを外した印）。決め方は自分の行 → ノートの場所 → 近い先祖（chat の `provideTaskOf`）。変えたら子孫ごと知らせ直す（`republish`）。ほかのプロジェクトへ移すと `onProjectMoved` で外す。

## 落とし穴

- 作るとき、.md を置けなければフォルダごとゴミ箱へ（取り込み待ちに出さない）。
- 名前を変える・印を外すのは `moveTaskFolder`（同じ名前の中のファイルが先。ノートの一覧からは `noteMoved` が後で）。チャットはフォルダを覚え直してから知らせ直す（`chatsChanged`）。
- 消したタスクは一覧からだけ外す（描いている 1 件を 404 にしない）。
- テスト: `core/*.test.ts`・`@shared/tasks/*.test.ts`・`ui/**/*Model.test.ts`。
