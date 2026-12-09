# タスク（`features/tasks`）

ツールパネルの「タスク」。タスク = ノートのフォルダの `タスク/` の番号付きのフォルダ（`NNNN_名前`。資料の置き場）と、DB の管理の情報（状態・ステップ・参考資料・記録・確かめ）の組。番号が ID で、名前は DB に持たずフォルダの名前から読む。いまはコアと API だけ（`chatsOf` は空を返す）。

## 地図

| ファイル | 中身 |
|---|---|
| `@shared/tasks/` | 取り決め `contract.ts`・知らせ `events.ts`（`tasks`）・型 `types.ts`・名前とパス `names.ts`・流れ `flow.ts`（移り方・並び・確かめが合うか）。状態の一覧は `@shared/chat/chatTask.ts` |
| `core/service.ts` | 芯: 店・置き場の読み直し `sync`・控え・知らせ・1 つずつ流す `serial` |
| `core/structure.ts` | 番号を付けてフォルダを作る・名前を変える・消す・受け箱に入れる・ノートの移動とゴミ箱への追従 |
| `core/edits.ts`・`proposals.ts` | 状態・ステップ・参考資料・受け箱の候補の状態 / 確かめ（出す・押す・しない） |
| `core/folders.ts`・`backup.ts` | 置き場を読み DB と合わせる（純粋な `resolveFolders`）/ 控えの読み書き |
| `core/db/` | 表ごとの店（`tasks.ts` タスク・番号・ステップ・参考資料、`records.ts` 記録・確かめ、`inbox.ts` 受け箱の候補の状態）。表は `core/schema.ts` |

## 決まり

- 正は DB。フォルダの名前が変わっても、覚えたフォルダ → 控えの番号 → 名前の頭の番号の順で見つけ直す（`resolveFolders`）。見つからなければ `folder_missing`。番号は使い回さない（`task_numbers` の次の番号と、置き場・控えの最大の番号の次の、大きいほう）。
- フォルダ・ファイルは notes の `files`（`create`・`move`・`trash`）で動かす（ノートのチャットが付いていき、知らせ `notes` も出る）。番号を付ける・名前を変える・消すは `serial` の中で。
- 外（Finder・AI のシェル）での変更は知らせ `notes` を受け、まとめて `sync`。ノートの操作での移動・ゴミ箱は `onMoved`・`onTrashed` で同期に付け替える（受け箱の候補の行・確かめ・参考資料のノート・フォルダの名前）。
- 控え（`.kickoff-task.json`・受け箱の `.kickoff-inbox.json`）は「.」で始まる別の名前に書いてから置き換え、同じものへの書き込みは順に流す（`createSerialWriter`）。「.」で始まるので、ノートの見張り・一覧・AI のツールに出ない。
- 受け箱の候補の状態の行（`inbox_items`。受け箱からの相対パス）は済・取消にしたものだけ。戻しても取消の理由は残し、次に取消にするときの下書きにする。
- 移り方は `canMove`（人）・`aiCanMove`（AI は実行待ち → 実行中だけ）。検討中 → 実行待ちはタスク化（ステップが 1 つ以上・`steps_confirmed_at`）。取消には理由が要り、取消から戻すと確定前に戻る。誰が変えたか（人・AI）を記録とチェックに残す。
- 確かめは AI を待たせず `task_proposals` に残す。まだ押されていないものは同じ対象の同じ種類で 1 つ（古いものは `replaced`）。状態が変わって合わなくなったものは `stale`（押している確かめ自身は `except` で除く）。押した・しないはタスクの記録に残す。

## 落とし穴

- タスクを作るとき、フォルダを作ったあとに .md を置けなければフォルダをゴミ箱へ入れる（取り込み待ちに出さない）。
- 名前を変えるときは、中のフォルダと同じ名前のファイルを先に変えてからフォルダを変える。
- テスト: `core/routes.test.ts`・`core/routes.proposals.test.ts`・`core/folders.test.ts`・`@shared/tasks/names.test.ts`・`flow.test.ts`。
