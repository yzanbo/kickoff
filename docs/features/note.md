# NOTE ノート

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## ノートの画面・書く
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| NOTE-001 | ノート・draw.io の図・フォルダを作る | notes | M |
| NOTE-002 | 名前を変える | notes | M |
| NOTE-003 | ドラッグで動かす・Finder から入れる | notes | T:routes.import,noteImportModel,M |
| NOTE-004 | いくつも選んでまとめて扱う | notes | M |
| NOTE-005 | ゴミ箱・パスのコピー | notes | M |
| NOTE-006 | 名前で探す | notes | T:notePaths |
| NOTE-007 | タブで開く・分けて並べる | notes | M |
| NOTE-008 | 一覧を隠す・フォルダをすべて開閉・隠しファイルを見る | notes | T:noteRowModel,M |
| NOTE-009 | 保存先のフォルダを決める | notes | M |
| NOTE-044 | 画像・PDF・動画・音声・Office を見る・Excel・draw.io を直す | notes | T:noteViewerModel,officeFrame,drawioEditor,xlsxSheetModel,M |
| NOTE-010 | Markdown 表示で書く（返答と同じ所を飾る） | notes | T:previewMarks,markdownParity |
| NOTE-011 | ⌘S で保存・書きかけを残す | notes | E:note-edit |
| NOTE-012 | ほかで変わったノートを読み直す（読んでいた位置・カーソルを保ち、⌘Z に入れない） | notes | T:noteWatcher,notes/routes,inPlaceChanges,M |
| NOTE-013 | 題名を書き換えて名前を変える | notes | M |
| NOTE-014 | ノートの中を探す・置き換える（表の中も） | notes | M |
| NOTE-015 | HTML で書く | notes | M |
| NOTE-045 | 文字のファイルを書く・CSV を表で見る | notes | T:csvTableModel,delimited,M |
| NOTE-027 | Markdown 表示で数式と Mermaid を図にする | notes | M |
| NOTE-034 | Markdown 表示で表を返答と同じ見た目に（段落の途中からも） | notes | T:tableBlocks,markdownParity |
| NOTE-035 | 表のセルを押してその場で書く（Tab・Enter・矢印・⌘Z） | notes | T:tableEdit,tableState |
| NOTE-036 | 表・行・列を足す・消す・列の寄せ（右クリック・端の「＋」・Tab・Enter） | notes | T:tableStructure |
| NOTE-037 | Markdown 表示のコードの塊に返答と同じ色とコードの見出し | notes | T:codeBlocks |
| NOTE-039 | Markdown 表示で下線の見出し・\ の打ち消し・実体参照・行の中の HTML を描く | notes | T:inlineSyntax,previewMarks |
| NOTE-040 | Markdown 表示で HTML のまとまりと画像を描く（外の画像は許可制） | notes | T:htmlBlocks,previewMarks,noteImages |
| NOTE-041 | Markdown 表示の脚注（上付きの番号・ポップオーバーに注と「注へ移る」） | notes | T:footnotes,markdownParity |
| NOTE-038 | Markdown 表示のリンクを開く（押すとポップオーバー、⌘ ＋クリックですぐ） | notes | T:noteLinkTarget,markdownParity |

## ノートの AI・チャットとの行き来
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| NOTE-016 | どの種類のノートの横でも AI と話す | notes | T:routes.fileChat,M |
| NOTE-017 | ノートの下の入力欄から頼む（欄が低ければ畳んで本文を残す） | notes | T:quickFitModel,M |
| NOTE-018 | AI でフォルダを整理する | notes | M |
| NOTE-019 | チャットの文をノートにする | notes | M |
| NOTE-020 | 既存のノートに足す・AI で組み込む | notes | T:noteAi,notes/routes |
| NOTE-021 | チャットからノートを開く | notes | M |
| NOTE-022 | 入力欄の上のピルからノートを使う | notes | M |
| NOTE-023 | ノートをチャットに追加する | notes | M |
| NOTE-024 | 選んだ文から新しいチャットを始める | notes | M |
| NOTE-025 | ノートを GitHub の issue にする | notes | M |
| NOTE-026 | 全プロジェクトのノートの文言を探す | notes | T:noteSearch,notes/routes |

## 共通のノート・AI に見せないノート
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| NOTE-028 | ツールパネルのノート・入力欄の上の一覧に共通の欄 | notes | M |
| NOTE-029 | 欄の間でノートをノートのチャットごと移す | notes | T:noteMoveModel,routes.transfer |
| NOTE-030 | 全ノートの画面に共通とプロジェクトの欄を並べる | notes | T:allNotesModel,router |
| NOTE-031 | 「全ノート」・⌘K・open_note から全ノートの画面へ | notes | T:openNote |
| NOTE-032 | 設定で共通のノートのフォルダを選ぶ | notes | T:routes.common |
| NOTE-033 | 共通のノートのゴミ箱を見て元に戻す | notes | M |
| NOTE-042 | AI に見せないノートの行（持ち主の中・件数）・読み書き・移動・ゴミ箱・検索の印 | notes | T:routes.aiHidden,routes.aiHiddenMove,routes.aiHiddenProjectTrash,paletteNoteModel,noteHiddenRowModel,allNotesModel,M |
| NOTE-043 | AI に見せないノートを AI に渡さない（ツール・砂場・権限・画面を読むツール・添付） | guard | T:aiHiddenGuard,notes/turnParts,bashSandbox,codex/config,policy,noteUserView,M |
| NOTE-046 | 決まった名前のフォルダ（`_tasks` など）は画面で日本語に読み替え（タスクのものは、プロジェクトのふつうのノートだけ）、名前の変更・移動・ゴミ箱を断って鍵の印を出す。絞り込みでは、画面の名前と、頭から 2 文字以上打った本当の名前で当たる | notes | T:fixedFolders,fixedNoteFolders,notePaths,M |
| NOTE-047 | 決まった名前のフォルダが外で消えたら知らせ、× で閉じられ、中に新しく作る前に確かめる（録音は確かめずに作って知らせる） | notes | T:missingFolderModel,scenarios/missingFolders,M |
| NOTE-048 | 前の日本語の名前のフォルダを、最初の起動で 1 回だけ新しい名前へ移す（済んだあとで、前の名前の残る別のフォルダに変えたら、次の起動で移す。失敗したら元に戻し、起動は続ける。記録のタスク・録音が見つからなければ、済みにしない） | folderMove | T:folderMove/core/plan,folderMove/core/run,folderMove/core/runEdges,folderMove/core/runPlaces,folderMove/core/settle,scenarios/folderMoveStart |
| NOTE-049 | フォルダの引っ越しの結果を画面の上に知らせる。済むまでタスク・タスク候補・新しい録音と、新しい名前のフォルダの中へノートを作る・入れる操作を止め、［もう一度］と［フォルダがないまま済ませる］を選べる | folderMove | T:folderMove/core/routes,folderMove/ui/noticeModel,restoreInUse,coreProcess,M |
| NOTE-050 | フォルダの引っ越しのあと、ノート・定型文・頼み方・進行中のタスクなどの文の中の前のパスとリンク、画面に保存したノートのパスと書きかけを、いまのパスに直す（済んだあとに書いた文と、書き込みを止めてあるノートは変えない） | folderMove | T:shared/folderMove/textPaths,folderMove/core/textLinks,folderMove/core/textRewrite,app/renderer/folderMoveStorage |
