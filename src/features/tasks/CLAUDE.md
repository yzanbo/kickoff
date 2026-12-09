# タスク（`features/tasks`）

ツールパネルの「タスク」。タスク = ノートのフォルダの `タスク/NNNN_名前`（資料の置き場）と DB の管理の情報（状態・ステップ・参考資料・記録・確かめ・チャットとのつながり）の組。番号が ID、名前はフォルダから読む。AI のツールはまだない。

## 地図

| ファイル | 中身 |
|---|---|
| `@shared/tasks/` | 取り決め・知らせ・型・名前 `names.ts`・流れ `flow.ts`・探す `search.ts`（状態・チャットに添える形は `@shared/chat/chatTask.ts`） |
| `core/service.ts` | 芯: 店・読み直し `sync`・控え・知らせ・1 つずつ流す `serial` |
| `core/structure.ts` | フォルダを作る・名前を変える・消す・受け箱・ノートの移動とゴミ箱への追従 |
| `core/edits.ts`・`proposals.ts`・`chats.ts` | 状態・ステップ・参考資料・候補 / 確かめ / つながり（純粋な決め方 `chatLinks.ts`） |
| `core/folders.ts`・`backup.ts` | 置き場を DB と合わせる（純粋な `resolveFolders`）/ 控え |
| `core/db/` | 表ごとの店（表は `core/schema.ts`） |
| `ui/TasksViewPage.tsx` | 画面（登録は `projectViews.ts`）。一覧 `list/` か 1 件 `detail/` |
| `ui/stores.ts`・`*Actions.ts`・`*Model.ts`・`chatMenu/` | 店・確かめ付きの操作・画面の計算・チャットの右クリック（chatList の `chatMenuActions`） |

## 決まり

- 正は DB。名前が変わっても、覚えたフォルダ → 控えの番号 → 名前の頭の番号の順で見つけ直す（`resolveFolders`）。なければ `folder_missing`。番号は使い回さない（`task_numbers` の次と、置き場・控えの最大の次の大きいほう）。
- フォルダ・ファイルは notes の `files` で動かす（ノートのチャットが付いていき、知らせ `notes` も出る）。番号を付ける・名前を変える・消すは `serial` の中で。
- 外（Finder・AI のシェル）の変更は知らせ `notes` でまとめて `sync`。ノートの操作の移動・ゴミ箱は `onMoved`・`onTrashed` で付け替える。
- 控え（`.kickoff-task.json`・`.kickoff-inbox.json`）は別の名前に書いて置き換え、順に流す（「.」で始まるので一覧・AI のツールに出ない）。
- 受け箱の候補の状態の行は済・取消だけ（理由は戻しても残し、次の下書きに）。
- 移り方は `canMove`（人）・`aiCanMove`（AI は実行待ち → 実行中だけ）。タスク化はステップが 1 つ以上、取消は理由が要る（戻すと確定前へ）。人か AI かを記録に残す。
- 確かめは AI を待たせず `task_proposals` に残す（同じ対象・種類で 1 つ。古いものは `replaced`、合わなくなれば `stale`）。
- つながりは `task_chats`（1 チャット 1 行。task_id が null は引き継ぎを外した印）。決め方は自分の行 → ノートの場所 → 近い先祖（同じプロジェクトだけ）。chat の `provideTaskOf` に登録し、`task` は読むときに決まる。変えたら chat の `republish` で子孫ごと知らせ直す。ほかのプロジェクトへ移したら `onProjectMoved` で外す。
- 開いている番号はツールパネルと右の欄で別に覚える。応答の 1 件は `putTaskDetail` で一覧にも入れる。1 件のチャットは知らせ chat で直し、入った・出たは取り直す。

## 落とし穴

- 作るとき、フォルダのあとに .md を置けなければフォルダをゴミ箱へ（取り込み待ちに出さない）。
- 名前を変えるときは、フォルダと同じ名前の中のファイルを先に変える。チャットはフォルダを覚え直してから知らせ直す（`chatsChanged`）。
- 消したタスクは一覧からだけ外す（描いている 1 件が 404 にならないように）。
- テスト: `core/*.test.ts`（API は `routes*`）・`@shared/tasks/*.test.ts`・`ui/*Model.test.ts`。
