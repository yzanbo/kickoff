# ノートの画面（`features/notes/ui`）

右サイドバーのノート・全ノートの画面・入力欄の上の「ノート」。機能全体は `../CLAUDE.md`。

## 地図

| ファイル | 中身 |
|---|---|
| `tree/NoteTab.tsx`・`useNoteTab.ts` | ノートの画面（右サイドバー）。右のタブの欄 `notes`・頼み `openNote`・最後に表示したノート |
| `allNotes/` | 全ノートの画面（表 `allViews` の項目 `allNotesView.ts`）。並び `allNotesModel.ts`・離れる前 `allNotesLeave.ts` |
| `tree/NoteSplit.tsx` | 一覧と開いたノートの枠 |
| `tree/NoteSection.tsx`・`useNoteSection.ts` | 欄 1 つ（木・見出し `NoteSectionTools`・メニュー） |
| `tree/noteDrag.ts`・`noteMoveModel.ts`・`noteTransfer.ts` | ドラッグ・落とせる所・欄の間で動かす |
| `links/NoteChipSection.tsx` | 入力欄の上の「ノート」 |
| `commonNotes.ts`・`aiHiddenNotes.ts` | 共通のノート（id・使えない理由・持ち主の名前・代わりのプロジェクト）・AI に見せないノート |
| `openNote.ts`・`paletteNoteModel.ts` | 開く口（開く先 `noteShowPlace`）・⌘K の行（AI に見せないノートも印付き） |
| `tree/NoteTrashDialog.tsx`・`settings/CommonNotesTrash.tsx` | 共通のゴミ箱 |

## 決まり

- 欄は `NoteSection` に欄（プロジェクトと置き場 `area`）・開く関数・探す文・選んでいる欄・移す先を渡して描く。ノートの画面は上から共通・いまのプロジェクト、全ノートの画面は共通・`useVisibleProjects().active` の順（先頭の共通は除く）。AI に見せないノートの欄は各ふつうの欄のすぐ上（初め閉じる）。
- 欄・タブ・書きかけ・覚えはプロジェクトと置き場で見分ける（保存のキーと値は `noteKeyPath`）。AI に見せないノートは AI に渡す操作（チャット・引用・入力欄の上・AI で整理・外の画像・issue）を出さない。説明は「？」と初めて開く・作るとき。
- 全ノートの画面の開閉は place `"allNotes"`（プロジェクトの欄は初め閉じる）。閉じた欄は一覧を読まない。右のタブの欄は `ALL_NOTES_PANEL_KEY` 1 つ。
- 共通のノートは見えないプロジェクトのノート（その id で動く）。画面を移る所は `screenProjectFor`。その文から始める新しいチャットは作成先を聞く（`noteChatStartModel.ts`）。
- チャットからでなく開く先（⌘K も。`showNote`）は `noteShowPlace`: 全ノートの画面ならその中、ほかは右サイドバー（共通のノートは見ているプロジェクトの。なければ全ノートの画面）。
- 共通のノートの id は `useCommonNotes`（`settings`・`project` で読み直す）。使えなければ理由の文だけ、分かるまでは欄を出さない（AI に見せないノートも）。名前は `noteOwnerName`。
- 選んでいる行は欄ごと（押した欄が選んでいる欄になり、ほかは外す）。
- 欄の間はドラッグと「〜へ移す」で 1 つずつ動かす（前に書きかけを聞く。付け替えは `followMovedNote`）。置き場をまたぐのは同じプロジェクトの中だけ（出す前に確かめ、入れるときはノートのチャットがあれば扱いを聞く）。

## 落とし穴

- 右のタブの欄の「入れ替える」確かめは、入れ替えられるタブの欄で聞く。
- 最後に表示したノート（`selected`）はそのプロジェクトのノートだけを覚える。
- 欄の「…」のゴミ箱は共通の欄だけ（`showTrash`）。
- 欄の間で動かすと、コアは応答より前に元の欄の `notes` を知らせる。元の場所の文書が外れるまで読み直さないよう `whileNoteMoves`（`noteMoving.ts`）で印を付ける。
- テスト: `tree/noteMoveModel`・`notePanel`・`noteMoving`・`openNote`・`paletteNoteModel`・`noteUserView`・`allNotes/allNotesModel`（`.test.ts`）。
