# ノートのコア（共通のノート・AI に見せないノート）

共通のノート = Kickoff が用意するプロジェクト「共通」（`kind: "common"`）のノート。API・チャット・見張り・検索・ゴミ箱はノートと同じ。

## 地図
- `commonNotes.ts`: 共通を用意する・付け替える `sync`・使えない理由 `unavailable`・設定の変更に挟む `settingsHook`
- `turnParts.ts`（書ける場所とプロンプト）・`tools.ts`（`open_note`・`move_note` の `scope`・`project`・`get_project_note_dir`）
- `noteTransfer.ts`: 欄の間で動かす `createNoteTransfer`（`POST …/notes/move` の `to_project_id`・`move_note`）。置き場をまたぐのは `noteAreaMove.ts`（`to_area`）

## 決まり
- 本体（`repo_path`）は作業フォルダ = 親フォルダの下の `.common-work`（設定で変えない）、`note_dir` は設定 `common_notes_dir`（なければ `_common`）。実体のパスでコアが作る。チャットは作業フォルダで動く。本体 = `_common` の古いデータは `sync` が付け替える。
- 合わせるのは起動したとき（`start`）と設定の PUT のあと（`onUpdate`）。付け替えは `changeOwnedFolder`（本体が変わればチャットに区切り）。作業中のチャットがあれば設定の変更を 409。
- 2 つのフォルダのどちらかが利用者のプロジェクト（ゴミ箱のものも）の本体・ノートのフォルダと同じなら使えない（理由は defaults の `common_unavailable`）。`common_notes_dir` で利用者のプロジェクト・作業フォルダ（の中）を選べば 409。
- `projectNoteFolder` は `_common`・`.common-work`・note_dir の名前も数える。
- AI に見せないノート（`ai_hidden`）はデータのフォルダの `_ai-hidden/<note_folder>`（共通は `_common`。note_dir でも名前を決める）。AI に渡す場所と重なれば 409。onMoved・onTrashed を出さず知らせに area。ノートのチャットは 409。ゴミ箱は `ai_hidden_note`（`.trash`）。動かすのは同じプロジェクトの中だけ。入れるときはノートのチャットを `note_chats` の扱いでノートから外す（選ばなければ 409 `NOTE_CHATS_CHOICE_REQUIRED`）。
- 共通のノートのフォルダは、ほかのチャットの書ける場所に足して分けて伝える（自身では二重にしない・使えなければ足さない）。共通のチャットは頼まれたときだけ読み書きし、利用者のプロジェクトのノートのフォルダは読むだけ。
- ツールの `scope` は `project`（既定）・`common`。共通のノートのフォルダの中の絶対パスは scope によらず共通。`move_note` は欄が違えば欄の間で動かす。
- 欄の間で動かすときは、ノートのチャット（フォルダなら中のもの。アーカイブ済みも）と子孫も workplaceMove の `move`（`project_moved`）で移し、`note_path` を付け替える。ファイルは `moveTo`。
- どれかが作業中ならファイルを動かす前に 409、チャットを移せなければ両方を元に戻す。行き先がない（ゴミ箱）は 404、アーカイブ・使えない共通のノートは 409。DB の手順ノートは付いていかない（`onMoved` を出さない）。
- ノートのフォルダの場所が変わったら `notes`（path は null）を出す（`noteDirChanges.ts`。決めていないフォルダは数えない）。
- 共通のワークツリーは断る（HTTP は 409・AI の `worktree_branch` も。親が Git の中でも）。

## 落とし穴
- プロジェクトの `note_dir` を親フォルダそのものにすると、`_common` がその木にも出る（直していない）。
- 共通のノートが要るテストは `notes.syncCommon()`（機能を始めない）。
- テスト: `routes.common`・`routes.aiHidden`・`routes.aiHiddenMove`・`noteDirChanges`・`routes.transfer`・`tools`・`turnParts`（`.test.ts`）。
