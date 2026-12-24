# CHT チャットの画面

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 見出しと表示・流れ
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CHT-001 | 見出しのバッジ（プロジェクト・グループ・作業場所） | conversation | M |
| CHT-002 | 親のないチャットの見出しに名前 | conversation | M |
| CHT-003 | 見出しに出す項目を選んで並べ替える | conversation | T:chatHeaderItems |
| CHT-004 | タブの列・見出しの行・読んでいる指示を隠す | conversation | M |
| CHT-005 | 会話の横幅を広げる | conversation | M |
| CHT-006 | 会話の文字の大きさを 5 段階で変える | conversation | M |
| CHT-007 | チャット欄をコンパクトにする | composer | M |
| CHT-008 | 書いている途中の返答を少しずつ出す | conversation | M |
| CHT-009 | 長いチャットは見える所だけ描く | conversation | M |
| CHT-010 | 開くと最新の分だけ読み、上へ戻ると前を読み足す | chat | T:chatStore |
| CHT-011 | 最近のチャットを先読みする | chat | T:chatStore |
| CHT-012 | 極端に長い作業の変更カードを頭を読み終えてから出す | conversation | T:timelineItems |
| CHT-013 | 返答のコードブロックに文法の色を付ける | 土台:ui | T:highlightPool |
| CHT-014 | 一番下へ戻るボタン（いまの様子つき） | conversation | M |
| CHT-015 | 既読にする（一番下まで / ボタンで） | conversation | T:seenView,readTiming,E:chat-read-scroll,M |
| CHT-016 | 思考の行（考えた時間と中身） | conversation | M |
| CHT-017 | 作業の終わりの行（かかった時間・失敗） | conversation | M |
| CHT-018 | 発言へなめらかに移って強調する | conversation | M |
| CHT-019 | 自分の発言のたたみ・時刻・コピー | conversation | M |
| CHT-020 | 質問への回答・圧縮前後の指示のバッジ | conversation | M |
| CHT-021 | 費用・ターン数・コンテキスト量を記録する | chat | M |

## ツールの表示・作業中の様子
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CHT-022 | ツールの呼び出しをまとめて文で出す | conversation | M |
| CHT-023 | コマンドと出力を色付きで出す | conversation | M |
| CHT-024 | 読む・検索・編集の中身を見やすく出す | conversation | M |
| CHT-025 | ツールの結果の画像を出す（一部） | conversation | M |
| CHT-026 | 作業ごとの変更カード（ファイル・行数） | conversation | M |
| CHT-027 | 返答のファイルを押して設定の場所（ツールパネル / 別ウィンドウ）に開く | files | M |
| CHT-028 | ファイルの右クリック（外で開く・コピー） | files | M |
| CHT-062 | 断られたツールと一緒に止まったツールは「実行されませんでした」 | ai | T:acp/provider |
| CHT-029 | 作業中の行（段階の文と経過時間） | conversation | M |
| CHT-030 | 作業中の行に今回の実行の選択 | conversation | M |
| CHT-031 | 長く動きのない作業を知らせる | chat | T:stall |
| CHT-032 | 5 AI の ToDo（5 状態）・できなかった持ち越し・手動操作（直すよう頼む/できたにする/戻す/隠す）・切り替え引継 | conversation | T:todoList,todoListFailed,todoChipModel,todoHandoff,M |
| CHT-033 | コンテキストの使用率メーター | compact | M |

## 指示・検索・文の操作・動き
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CHT-034 | 読んでいる返答の元の指示を上に出す | conversation | M |
| CHT-035 | 指示の履歴から移る・入力欄に入れる | conversation | M |
| CHT-036 | 前後の指示へ移る | conversation | M |
| CHT-037 | チャットの中を探す | conversation | M |
| CHT-038 | 文の右クリック（コピー・追加・ノート・issue） | conversation | M |
| CHT-039 | 全エージェントの動きを時系列で見る | conversation | M |
| CHT-040 | 動きを絞る・あるエージェントを強調する | conversation | M |
| CHT-063 | 入力欄の文を AI で要約する | composer | T:draftSummaryFlow,summaryStore,M |

## 書式・図・数式・画像とリンク
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CHT-041 | 返答の数式を KaTeX で描く | 土台:ui | M |
| CHT-042 | 返答の中に図を描く（SVG・HTML・Mermaid） | visuals | M |
| CHT-043 | 図の中のボタンからチャットに送る | visuals | M |
| CHT-044 | 返答の途中でも書き終えた Mermaid の図を描く | 土台:ui | M |
| CHT-051 | 日本語に接する太字・斜体・取り消し線も装飾にし、~ 1 つは文字のまま | 土台:ui | T:markdownSyntax |
| CHT-052 | URL の自動リンクを日本語の記号・句読点の手前で切る | 土台:ui | T:gfmAutolink |
| CHT-053 | 1 回の改行も改行で出す | 土台:ui | T:markdownSyntax |
| CHT-054 | 脚注の見出しは日本語、# のリンクは返答の中へ移る | 土台:ui | T:markdownLinks |
| CHT-055 | 中の HTML は一覧のタグと属性だけ描く（details は開け閉め・文字は 10px 以上） | 土台:ui | T:htmlAttacks,markdownDetails,markdownHtmlCss |
| CHT-056 | 描く処理が落ちても固まってもそのブロックだけ文字で出す | 土台:ui | T:markdownGuard |
| CHT-057 | 書式付きコピーを表示と同じ読み方で書く | 土台:ui | T:markdownHtml |
| CHT-058 | 数式で色を変えず本文より小さくせず、式の外へはみ出させない | 土台:ui | T:katexOptions,katexLengths |
| CHT-059 | Mermaid を外を読めない閉じた枠で描く | 土台:ui | T:mermaidFrame,mermaidSvg |
| CHT-045 | 返答の手元の画像を出す | remoteImages | M |
| CHT-046 | 外の画像をホストごとのボタンで表示する | remoteImages | T:remoteImages/routes |
| CHT-047 | 画像の表示を許可したサイトを外す | remoteImages | M |
| CHT-048 | リンクを開く場所と外部のブラウザを選ぶ | remoteImages | T:linkDestination,M |
| CHT-049 | 外部リンクを開く前に確かめる（文字と行き先が違えば警告） | 土台:ui | T:linkTarget,linkWarnings,M |
| CHT-061 | 1 回だけ開く場所を選ぶ | 土台:ui | M |
| CHT-050 | 地図を Kickoff のブラウザで開く案内 | browser | M |
| CHT-060 | アプリのウィンドウを出どころの外へ移らせない | 土台:desktop | T:urls |
