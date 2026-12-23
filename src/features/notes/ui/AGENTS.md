# ノートの画面（`features/notes/ui`）

ツールパネルのノート・全ノートの画面・入力欄の上の「ノート」。

## 地図

| ファイル | 中身 |
|---|---|
| `tree/NoteTab`・`useNoteTab` | ノートの画面（ツールパネル）。右のタブの欄 `notes`・頼み `openNote`・最後のノート |
| `allNotes/` | 全ノートの画面（枠は projects の `AllViewPage`） |
| `tree/NoteSplit` | 一覧と開いたノートの枠 |
| `tree/NoteSection`・`useNoteSection` | 欄 1 つ（木・見出し `NoteSectionTools`・メニュー） |
| `tree/noteDrag`・`noteMoveModel`・`noteTransfer` | ドラッグ・落とせる所・欄の間で動かす |
| `links/NoteChipSection` | 入力欄の上の「ノート」 |
| `commonNotes`・`aiHiddenNotes` | 共通のノート・AI に見せないノート |
| `openNote`・`paletteNoteModel` | 開く受け手・⌘K の行 |
| `tree/noteRowModel`・`hiddenFiles` | 行のアイコン・メニュー（隠しファイルは見るだけ。⇧⌘.） |
| `noteTasks` | tasks に聞くもの（行の状態のバッジ・探し直し `useRelocatedNote`） |
| `noteAddons` | 上の機能が足す欄の操作・上の行・見るだけ・待つ文・後からの書き込み |
| `docsWindow`・`DocsWindowPage` | 資料のウィンドウ（tasks の候補のノート。プロジェクトごとに 1 つ・本体より前） |

## 決まり

- 欄 `NoteSection`（プロジェクト×`area`）。AI に見せないノートは先頭行 `asRow` で、チャット・引用・入力欄の上・AI 整理・外画像・issue を出さない（「？」と初回作成・開く時のみ説明）。並びはノート画面＝共通・いま、全ノート＝共通・`useVisibleProjects().active`。
- 全ノートの画面の開閉は place `"allNotes"`（プロジェクトの欄は初め閉じる）。閉じた欄は一覧を読まない（行は読む）。
- 共通のノートは見えないプロジェクト（id で動く）。移る所は `screenProjectFor`。新しいチャットは `noteChatStart.ts`（`noteChatStartModel.ts`。共通でプロジェクトを見ていれば聞く）。
- ツールパネルのノートのチャット（`useInToolPanel`）は `MainChatContext = null` で包み直し、`inToolPanel` と `openNewChat: startNoteNewChat` を渡して 3 ボタンを出す。本文は `useMainChat()`・`useViewingChat()` を受け取る。
- チャットからでなく開く先（⌘K も。`showNote`）は `noteShowPlace`: 全ノートの画面ならその中、ほかはツールパネル（共通のノートは見ているプロジェクトの。なければ全ノートの画面）。
- 共通のノートの id は `useCommonNotes`。理由や読み込みまで欄を出さない（秘密ノートは ⚠）。名前は `noteOwnerName`。
- 選択は欄ごと。⌘N（`newNote`）は全ノート・別ウィンドウならそこ、ほかはツールパネルの選択欄に作る。
- 欄間の移動はドラッグ・「〜へ移す」で 1 つずつ（`followMovedNote`。置き場またぎは同じ持ち主のみ）。Finder 取込は `tree/noteImport`、ゴミ箱は `moveToMacTrash`。
- ゴミ箱に入ったノートのタブは、どのウィンドウも `closeTrashedNoteTabs` で閉じる（書きかけがあれば残し、`DocumentGoneNotice` で写すか捨てる）。
- 欄が低く本文が残らないときは、ノートの下の入力欄を自動で畳む（`useQuickCramped`。設定は変えず、書いている間は畳まない）。

## 落とし穴

- 右のタブの欄の「入れ替える」確かめは入れ替わるタブの欄で聞く。
- 最後に表示したノート（`selected`）はそのプロジェクトのノートだけ覚える。
- 欄の「…」のゴミ箱は共通の欄だけ（`showTrash`）。確かめは `confirmTrash` で省けるが、組の音声だけは聞く。
- 欄の間で動かすと元の欄の `notes` が応答より先に届くので、`whileNoteMoves` の印の間は読み直さない。
