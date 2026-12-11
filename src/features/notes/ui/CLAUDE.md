# ノートの画面（`features/notes/ui`）

ツールパネルのノート・全ノートの画面・入力欄の上の「ノート」。

## 地図

| ファイル | 中身 |
|---|---|
| `tree/NoteTab.tsx`・`useNoteTab.ts` | ノートの画面（ツールパネル）。右のタブの欄 `notes`・頼み `openNote`・最後のノート |
| `allNotes/` | 全ノートの画面（枠は projects の `AllViewPage`） |
| `tree/NoteSplit.tsx` | 一覧と開いたノートの枠 |
| `tree/NoteSection.tsx`・`useNoteSection.ts` | 欄 1 つ（木・見出し `NoteSectionTools`・メニュー） |
| `tree/noteDrag.ts`・`noteMoveModel.ts`・`noteTransfer.ts` | ドラッグ・落とせる所・欄の間で動かす |
| `links/NoteChipSection.tsx` | 入力欄の上の「ノート」 |
| `commonNotes.ts`・`aiHiddenNotes.ts` | 共通のノート・AI に見せないノート |
| `openNote.ts`・`paletteNoteModel.ts` | 開く受け手・⌘K の行 |
| `tree/noteRowModel.ts`・`hiddenFiles.ts` | 行のアイコン・メニュー（隠しファイルは見るだけ。⇧⌘.） |
| `noteTasks.ts` | tasks に聞くもの（行の状態のバッジ・探し直し `useRelocatedNote`） |
| `docsWindow.ts`・`DocsWindowPage.tsx` | 資料のウィンドウ（tasks の資料。プロジェクトごとに 1 つ・本体より前） |

## 決まり

- 欄は `NoteSection`（欄 = プロジェクトと置き場 `area`）。持ち主の見出しの中の先頭に AI に見せないノートの行（`asRow`）。ノートの画面は上から共通・いまのプロジェクト、全ノートの画面は共通・`useVisibleProjects().active` の順（先頭の共通は除く）。
- 欄・タブ・書きかけ・覚えはプロジェクトと置き場で見分ける（キーと値は `noteKeyPath`）。AI に見せないノートは AI に渡す操作（チャット・引用・入力欄の上・AI で整理・外の画像・issue）を出さない。説明は「？」と初めて開く・作るとき。
- 全ノートの画面の開閉は place `"allNotes"`（プロジェクトの欄は初め閉じる）。閉じた欄は一覧を読まない（行は読む）。
- 共通のノートは見えないプロジェクトのノート（その id で動く）。画面を移る所は `screenProjectFor`。その文から始める新しいチャットは作成先を聞く（`noteChatStartModel.ts`）。
- チャットからでなく開く先（⌘K も。`showNote`）は `noteShowPlace`: 全ノートの画面ならその中、ほかはツールパネル（共通のノートは見ているプロジェクトの。なければ全ノートの画面）。
- 共通のノートの id は `useCommonNotes`。使えなければ理由の文だけ、分かるまで欄を出さない（AI に見せないノートは ⚠）。名前は `noteOwnerName`。
- 選んでいる行は欄ごと（ほかの欄は外す）。
- キーの「新しいノート」（`newNote.ts`）は全ノートの画面・別ウィンドウのノートの画面ならそこ、ほかはツールパネルの選んでいる欄に作る（＋ と同じ）。
- 欄の間はドラッグと「〜へ移す」で 1 つずつ動かす（前に書きかけを聞く。付け替えは `followMovedNote`）。置き場をまたぐのは同じ持ち主の中だけ（出す前に確かめ、ノートのチャットがあれば扱いを聞く）。
- Finder のファイルは `tree/noteImport.ts` で移す（⌥ で写す。同じ名前は聞き直す）。元は `moveToMacTrash` で macOS のゴミ箱へ。

## 落とし穴

- 右のタブの欄の「入れ替える」確かめは入れ替わるタブの欄で聞く。
- 最後に表示したノート（`selected`）はそのプロジェクトのノートだけ覚える。
- 欄の「…」のゴミ箱は共通の欄だけ（`showTrash`）。確かめは `confirmTrash` で省ける。
- 欄の間で動かすと元の欄の `notes` が応答より先に届くので、`whileNoteMoves` の印の間は読み直さない。
- テスト: `**/*.test.ts`。
