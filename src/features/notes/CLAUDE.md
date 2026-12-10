# ノート（`features/notes`）

ツールパネルの「ノート」・チャットからノートを作る・開く・足す・共通のノート（`core/`）。ノートはプロジェクトの外のフォルダのファイル（種類は拡張子。編集 `noteKindOf`・表示 `noteFileKindOf`。DB に入れない）。

## 地図

| ファイル | 中身 |
|---|---|
| `core/service.ts`・`noteDir.ts`・`noteAi.ts`・`noteChat.ts`・`noteWatcher.ts`・`noteImport.ts`・`noteRelocate.ts` | 一覧・読み書き・移動・ゴミ箱・場所（書く前に `ensureNoteDir`）・AI・チャット・外の変更・Finder から入れる・見つからないときの探し直し（tasks が `addRelocator`。画面は `noteTaskSources`） |
| `ui/tree/` | ノートの画面 `NoteTab`・欄 `NoteSection`・木 `NoteTree`・操作 `useNoteActions` |
| `ui/document/` | 開いたノート `NoteView`・編集 `NoteEditor`・保存 `useNoteDocument` |
| `ui/chat/`・`ui/links/` | ノートのチャット `NoteChat`・置き方 `NoteChatBody`・文をノートに `addToNote.ts`・ノートを足す `attachNote.ts`（開き方は `ui/openNote.ts`） |

一覧は `ui/store.ts`（操作のあとは待たずに `invalidateNoteList`）。

## 決まり

- パスはノートのフォルダからの相対、操作は `folderFiles`（外を断る。指紋で 409）。「.」で始まる名前は見るだけ（一覧は `hidden=1`・隠しフォルダの中は読まない）。画像などは `note/raw/*`、Excel の保存は `note/binary`（元をゴミ箱に控え、書きかけは残さない）。変えたら SSE の `notes`。Finder から入れる `notes/import` は端末に開かない。
- 保存は ⌘S（と ⇧⌘S）だけ。書きかけは `notes:draft` に残す。まだないノートのチャットの最初の指示は `chatStartDraft`（動かすと付いていき、AI に見せないノートへ入れると消す）。
- 離れる・名前を変える・動かす・ゴミ箱に入れる前に `noteLeave.ts` で聞く（開いているノートは未保存の登録簿へ）。
- ノートのチャット（`chats.note_path`。一覧に並べない = `selectChats`）はどの種類にも作り（隠しファイルは 400）、AI に種類ごとの読み方を伝える。送る・添付する前に書きかけを保存する（できなければしない）。
- ノートのフォルダ（共通のも）は、どのチャットでも書ける場所に足し、システムプロンプトで伝える。AI に渡すパスは区切りが分かる形に。AI に見せないノートは `hiddenDirs` に出し（プロンプトに書かない。Claude の砂場の設定は場所を AI に見せる）、ツールも断る。
- 共通のチャットはプロジェクトのノートを `write_project_note`・`move_note` の `project` で書く（承認）。
- 既存のノートへの追記・AI で組み込むは Markdown だけ（HTML の最後はページの外。コアも 400）。
- ノートを足すときは付けたときの写し（`note/snapshot`。`taken_at`。文字だけ）。足すのは `appendToDraft`。

## 落とし穴

- 行へ移る `?line=`（`noteReveal.ts`）は開く前に `requestNoteReveal` で頼み、編集の部品の `onReady` で受け取る。古い頼みは捨てる。
- 作る（入れるも）・動かす・ゴミ箱は `onCreated`・`onMoved`・`onMovedAcross`（欄の間）・`onTrashed` で知らせ（`by` は人か AI か）、ノートのチャット（`noteChats`）・DB の手順ノート・外の画像の許可が付いていく（kickoff-trash でも）。画面は SSE の `notes`（`moved`・`trashed`）で付け替える。
- 外の変更の知らせは重なって届くので、画面は指紋で読み直しを省く。保存は開いたときの指紋と比べる（`checkFresh`）。
- ノートのチャットの欄とノートの下の入力欄は同じ下書き（`chatComposerDraft`）。欄は閉じても描いたまま置く。
- テスト: `core/routes.test.ts`（`noteFake`）。
