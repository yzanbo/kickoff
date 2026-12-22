# 開いたノート（`features/notes/ui/document`）

ノート全体は `../../AGENTS.md`。

## 地図

| ファイル | 中身 |
|---|---|
| `NoteView`・`useNoteDocument`・`NoteEditor` | 枠・保存・表示の切り替え・編集の部品 |
| `previewMarks`・`previewDecorations`・`inlineSyntax`・`InlineHtml` | 行の中の飾り（場所は `previewMarks`。中の HTML は返答と同じ処理） |
| `previewRich`・`mermaidBlocks` | 数式と Mermaid を置き換えて描く |
| `codeHighlight`・`codeBlocks` | コードの塊の色（返答と同じ部品）と見出し |
| `blockWidgets`・`NoteTable`・`TableCell`・`HtmlBlock`・`htmlBlocks`・`NoteImage`・`widgetPortals` | 表・HTML のまとまり・画像を置き換えて描く（返答と同じ部品） |
| `tableField`・`tableState`・`cellEditor`・`cellKeys`・`editorFocus` | セルで書く（開いているセル・中の CodeMirror・キー）・ピントの場所 |
| `tableBlocks`・`tableModel`・`tableEdit`・`tableSyntax` | 表の場所とセル・書き戻し・段落の途中からの表を読む拡張 |
| `tableStructure`・`tableActions` | 行・列・寄せ・表の足し消し（右クリック `contextItems`） |
| `noteMarkdown`・`noteDoc`・`treeCache`・`blockWalk`・`noteLinks`・`footnotes`・`cjkEmphasis` | 読み取りの組・文と表（木ごとに覚える）・たどる・リンク・脚注・日本語の強調 |
| `linkPopover`・`noteLinkTarget`・`useNoteLinkOpener` | リンクのポップオーバーと ⌘ ＋クリック・行き先・開き方 |
| `HtmlNotePage`・`htmlPage` | HTML のページ（iframe） |
| `viewers/` | 振り分け `noteViewerOf`・画像の枠 `NoteFileView`・表 `NoteCsvTable`・`NoteXlsxView`・Office `NoteOfficeView`（draw.io は土台の `kit/drawio`） |

## 決まり

- Markdown で表示は見た目だけ。書き換えるのは書いた・チェックボックスを押したとき。
- 返答（`@/foundation/ui/markdown`）と同じ所を飾る。読み取り（lezer）は返答（micromark）と別物なので、ずれは `markdownParity.test.ts` に見本を足して合わせる。
- 表はカーソルが入っても表のまま。開いたセルだけ元の文字の部品にし、変更は本体の書き換えで送る（履歴は本体の 1 本）。本体の選んだ範囲もセルに写す。
- 書き戻しは表の書き方に合わせる（詰めた表は書いた所だけ、そろえた表は見た目の幅でそろえたまま）。
- 置き換えて描く物の中に、ほかの飾りを重ねない。
- 外の画像の許可のボタンは同じホストの最初の 1 枚に。
- 音声の `#t=` のリンクは `NoteAudioBar` で鳴らす（⌘ ＋クリックは開く）。鳴る行を光らせ（書く間は送らない）、終えたら `nextAudio` へ。
- 後からの書き込み（`noteAddons`）は保存の元と書きかけにも当て、⌘Z に入れない。閉じている間の書きかけにも開いたとき当てる（`useNoteExtras`）。
- ほかで変わったら、部品を作り直さず変わった行だけ替える（`useNoteReload`）。

## 落とし穴

- HTML のノートは srcdoc（sandbox は `allow-same-origin` だけ。キーは `HtmlFrame` が渡し直す）。Word などは閉じた枠（`officeFrame`）、Excel は保存で消える部品があれば見るだけ。
- 行をまたいで置き換える飾りは StateField で出し、描いたあとに `requestMeasure`。portal の key は要素ごとに変えない。
- セルの部品は layout effect で作りピントを移す（隙に出ると閉じる）。開いている間は列の幅を固定。表の枠は `contain: inline-size`。
- 右クリックのセルは `editorContextMenuFacet` でメニューに渡す。⌘F の当たりはセルに印を付ける。
- 遅れて届くコードの色は、前の色を動かして残す。
- 画像はデコードしてから添付する。`pendingPaste.ts` で本文・セルの位置を追い、相対パスを操作順に入れる。
