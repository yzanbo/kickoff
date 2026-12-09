# タスク（`features/tasks`）

ツールパネルの「タスク」。タスク = ノートのフォルダの `タスク/NNNN_名前`（資料の置き場）と、DB の管理の情報（状態・ステップ・参考資料・記録・確かめ）の組。番号が ID、名前はフォルダから読む。チャットとのつながり（`chatsOf` は空）と AI のツールはまだない。

## 地図

| ファイル | 中身 |
|---|---|
| `@shared/tasks/` | 取り決め `contract.ts`・知らせ `events.ts`・型と上限 `types.ts`・名前とパス `names.ts`・流れ `flow.ts`・探す `search.ts`（状態は `@shared/chat/chatTask.ts`） |
| `core/service.ts` | 芯: 店・読み直し `sync`・控え・知らせ・1 つずつ流す `serial` |
| `core/structure.ts` | フォルダを作る・名前を変える・消す・受け箱・ノートの移動とゴミ箱への追従 |
| `core/edits.ts`・`proposals.ts` | 状態・ステップ・参考資料・候補 / 確かめ（出す・押す・しない） |
| `core/folders.ts`・`backup.ts` | 置き場を DB と合わせる（純粋な `resolveFolders`）/ 控え |
| `core/db/` | 表ごとの店（表は `core/schema.ts`） |
| `ui/TasksViewPage.tsx` | 画面（登録は `projectViews.ts`）。番号で一覧 `list/` か 1 件 `detail/` |
| `ui/stores.ts`・`taskActions.ts`・`*Model.ts` | 店・確かめ付きの操作（一覧と 1 件で同じ）・画面の計算 |

## 決まり

- 正は DB。フォルダの名前が変わっても、覚えたフォルダ → 控えの番号 → 名前の頭の番号の順で見つけ直す（`resolveFolders`）。なければ `folder_missing`。番号は使い回さない（`task_numbers` の次と、置き場・控えの最大の次の大きいほう）。
- フォルダ・ファイルは notes の `files`（`create`・`move`・`trash`）で動かす（ノートのチャットが付いていき、知らせ `notes` も出る）。番号を付ける・名前を変える・消すは `serial` の中で。
- 外（Finder・AI のシェル）の変更は知らせ `notes` でまとめて `sync`。ノートの操作の移動・ゴミ箱は `onMoved`・`onTrashed` で付け替える（候補の行・確かめ・参考資料・フォルダの名前）。
- 控え（`.kickoff-task.json`・`.kickoff-inbox.json`）は別の名前に書いて置き換え、順に流す（`createSerialWriter`）。「.」で始まるので見張り・一覧・AI のツールに出ない。
- 受け箱の候補の状態の行（`inbox_items`）は済・取消だけ。戻しても理由は残し、次の取消の下書きにする。
- 移り方は `canMove`（人）・`aiCanMove`（AI は実行待ち → 実行中だけ）。検討中 → 実行待ちはタスク化（ステップが 1 つ以上・`steps_confirmed_at`）。取消には理由が要り、戻すと確定前に戻る。人か AI かを記録とチェックに残す。
- 確かめは AI を待たせず `task_proposals` に残す。押されていないものは同じ対象・種類で 1 つ（古いものは `replaced`）。合わなくなったら `stale`（押している確かめは `except` で除く）。押した・しないは記録に残す。
- 開いている番号は、ツールパネル（プロジェクトごと）と右の欄（チャットごと）で別に覚える。操作は `taskActions.ts` を通し、応答の 1 件は `putTaskDetail` で一覧にも入れる。候補のゴミ箱と書きかけの確かめは notes の `trashNote`・`confirmLeaveNote`・`confirmLeaveNotesUnder`。

## 落とし穴

- 作るとき、フォルダのあとに .md を置けなければフォルダをゴミ箱へ（取り込み待ちに出さない）。
- 名前を変えるときは、フォルダと同じ名前の中のファイルを先に変える。
- 消したタスクは一覧からだけ外す（描いている 1 件が 404 にならないように）。
- テスト: `core/routes*.test.ts`・`folders.test.ts`・`@shared/tasks/*.test.ts`・`ui/*Model.test.ts`。
