# 開いたノート（`features/notes/ui/document`）

開いたノートの見出し・編集の部品（CodeMirror）・Markdown で表示・HTML のページ。ノート全体は `../../CLAUDE.md`。

## 地図

| ファイル | 中身 |
|---|---|
| `NoteView.tsx`・`useNoteDocument.ts`・`NoteEditor.tsx` | 枠・保存・表示の切り替え・編集の部品（下の飾りは Markdown 表示だけ） |
| `previewMarks.ts`・`previewDecorations.ts`・`inlineSyntax.ts`・`InlineHtml.tsx` | 行の中の飾り（場所は `previewMarks`。中の HTML は返答と同じ処理） |
| `previewRich.ts`・`mermaidBlocks.ts` | 数式と Mermaid を置き換えて描く |
| `codeHighlight.tsx`・`codeBlocks.ts` | コードの塊の色（返答と同じ部品）と開きの行の帯 |
| `blockWidgets.tsx`・`NoteTable.tsx`・`TableCell.tsx`・`HtmlBlock.tsx`・`htmlBlocks.ts`・`NoteImage.tsx`・`widgetPortals.tsx` | 表・HTML のまとまり・画像を置き換えて描く（返答と同じ部品。React は portal） |
| `tableField.ts`・`tableState.ts`・`cellEditor.ts`・`cellKeys.ts`・`editorFocus.ts` | セルで書く（開いているセル・中の CodeMirror・キー）・ピントの場所 |
| `tableBlocks.ts`・`tableModel.ts`・`tableEdit.ts`・`tableSyntax.ts` | 表の場所とセル・書き戻し・段落の途中からの表を読む拡張 |
| `tableStructure.ts`・`tableActions.ts` | 行・列・寄せ・表の足し消し（右クリックは `NoteEditorHandle.contextItems`） |
| `noteMarkdown.ts`・`noteDoc.ts`・`treeCache.ts`・`blockWalk.ts`・`noteLinks.ts`・`footnotes.ts`・`cjkEmphasis.ts` | 読み取りの組・文と表（木ごとに覚える）・たどる・リンク・脚注・日本語の強調 |
| `linkTooltip.tsx`・`noteLinkTarget.ts`・`useNoteLinkOpener.ts` | リンクの小窓と ⌘ ＋クリック・行き先・開き方 |
| `HtmlNotePage.tsx`・`htmlPage.ts` | HTML のページ（iframe） |
| `viewers/` | 振り分け `noteViewerOf`・画像などの枠 `NoteFileView`・CSV の表 `NoteCsvTable`・クイックルックの案内 `NoteQuickLookGuide`・Office `NoteOfficeView` |

## 決まり

- Markdown で表示は見た目だけ。ファイルを書き換えるのは書いたとき・チェックボックスを押したときだけ。
- 返答（`@/foundation/ui/markdown`）と同じ所を飾る。読み取り（lezer）は返答（micromark）と別物なので、ずれは `markdownParity.test.ts` に見本を足してノートで合わせる。
- 表はカーソルが入っても表のまま。開いているセルだけ元の文字を書く部品にし、変更は本体の書き換えにして送る（履歴は本体の 1 本）。本体の選んだ範囲もセルに写す（行番号・選んだ文は本体から）。
- 書き戻しは表の書き方に合わせる（詰めた表は書いた所だけ、そろえた表は見た目の幅でそろえたまま）。
- 置き換えて描く物の中に、ほかの飾り（数式・図）を重ねない。
- 外の画像の許可のボタンは同じホストの最初の 1 枚に（件数はノート全体。返答と同じ）。

## 落とし穴

- HTML のノートのページは srcdoc（sandbox は `allow-same-origin` だけ。⌘F・⌘S は `HtmlNotePage` が伝え直す）。Office は閉じた枠（`officeFrame`）で描く（部品が `innerHTML` で書く）。
- 行をまたいで置き換える飾りは StateField で出し、描いたあとに `requestMeasure`。portal の key は要素ごとに変えない。
- セルの部品は layout effect で作ってピントを移す（隙にピントが外へ出ると閉じる）。開いている間は列の幅を固定。表の枠は `contain: inline-size`（本文を横に広げない）。
- セルの右クリックは本体と同じメニュー（`editorContextMenuFacet`・`takeTableMenuTarget`）。⌘F の色は置き換えた所に出ないので、当たりのセルに印を付ける。
- コードの色は遅れて届くので、前の色を動かして残す。
