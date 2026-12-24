# CODE コードと Git

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## ファイル・エディタと検索
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-001 | ファイルの木を見る | files | M |
| CODE-002 | 新しいファイル・フォルダを作る | files | T:fileMenuItems |
| CODE-003 | ファイル・フォルダの名前を変える（ほかのウィンドウに保存していない変更があれば先に保存してもらい、ほかのウィンドウで開いているタブも付け替える） | files | T:fileMenuItems |
| CODE-004 | ゴミ箱・パスのコピー・Finder で表示 | files | M |
| CODE-005 | いくつも選んでまとめて扱う | files | M |
| CODE-058 | 保存していないコードの控えを残し、開き直したら戻す（合計 200 万文字まで。`.env`・鍵などは残さない） | files | T:fileDrafts,secretFiles,M |
| CODE-006 | タブで開く・分けて並べる | files | T:fileTabs |
| CODE-007 | 開いたらすぐ書いて保存する | files | M |
| CODE-008 | ほかで変わったファイルを読み直す | files | M |
| CODE-009 | 行の横に Git との違いの色の線 | 土台:ui | T:quickDiff |
| CODE-010 | 行をいつ誰が変えたかを見る | git | T:blame |
| CODE-011 | 差分を見ながら直す | files | M |
| CODE-012 | ファイルの中を探す・置き換える | files | M |
| CODE-013 | 画像・Markdown・HTML をプレビュー・draw.io を直す | files | M |
| CODE-014 | プロジェクトのファイルの中を探す | files | M |
| CODE-015 | 含める・除くファイルを指定する | files | M |
| CODE-016 | 検索結果を置き換える | files | M |

## AI の設定
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-053 | ツールパネルの「AI の設定」に各 AI の管理者・このプロジェクト・すべてのプロジェクトの設定を表と実物から並べる（共通にも出す・Mac だけ） | aiConfig | T:aiConfig/core/scan,aiConfig/ui/aiConfigModel,M |
| CODE-054 | AI の設定を開いて保存する（形式の誤りを保存前に知らせる・CLI が書くファイルは変えた所だけ重ねる・いつ効くかを知らせる） | aiConfig | T:aiConfig/core/merge,aiConfig/core/routes,aiConfig/ui/validateSyntax,M |
| CODE-055 | すべてのプロジェクト・管理者の分の秘密の値を名前と値の形で伏せて出し、押したとき・カーソルがあるときだけ見せる（AI には伏せ字・コピーは本物） | aiConfig | T:shared/aiConfig/secrets,aiConfig/ui/secretMaskModel,codePick,M |
| CODE-056 | 保存と削除の前の中身を AI の読めない置き場に残し（20 件・30 日・初めの中身）、違いを見て戻せる（このプロジェクトの削除はゴミ箱・リンクはリンクだけ消す） | aiConfig | T:aiConfig/core/snapshots,aiConfig/core/routes,aiConfig/ui/aiConfigModel,M |
| CODE-057 | 外からの変更を見張って反映し、信頼の確かめ・AI のツール `open_ai_config` から AI の設定のタブで開く | aiConfig | T:aiConfig/core/routes,aiConfig/ui/viewDescriber,trustFileOpener,M |

## 変更とコミット・変更の別ウィンドウ
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-017 | 変更の一覧と差分を見る | git | E:open-diff |
| CODE-018 | ステージ・取り消し・元に戻す | git | T:routes.git |
| CODE-019 | コミットを作る | git | M |
| CODE-020 | 修正・プッシュ・同期つきのコミット | git | M |
| CODE-021 | プル・プッシュ・フェッチ（追いかけ先の名前が違えば、送り先を選んでからプッシュ） | git | T:routes.push,pushTarget,pushTargetModel,M |
| CODE-022 | マージの衝突を解く | git | M |
| CODE-023 | 変更の別ウィンドウで全部の差分を並べて見る | git | M |
| CODE-024 | ツールパネル・別ウィンドウのファイルで開いて直す | files | M |
| CODE-026 | 差分・コードの選択をチャットに追加 | files | M |

## 履歴とブランチ・ワークツリー
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-027 | コミットの表・ブランチの線・ファイルの履歴 | git | M |
| CODE-028 | 手元とリモートのブランチをチップで分ける | git | M |
| CODE-029 | コミットの詳細・差分・中身を見る・比べる | git | T:routes.gitViews,M |
| CODE-030 | ブランチ・タグ・退避の一覧。ブランチを押すと先端のコミットまで読み込んで表の行を表示 | git | T:routes.gitViews,M |
| CODE-031 | 履歴のボタンの行から Git を操作 | git | M |
| CODE-032 | 開いた・ウィンドウに戻ったらリモートの最新を取る | git | T:repoLock,statusStore |
| CODE-033 | ブランチのチェックアウト | git | M |
| CODE-034 | ブランチ・タグを作る（元のブランチは追いかけない） | git | T:routes.push,M |
| CODE-035 | マージ・リベース | git | T:routes.gitBranches,routes.gitSameNames |
| CODE-036 | 追跡・改名・削除 | git | M |
| CODE-037 | 変更の退避・戻す・適用・削除。一覧を見たあとにほかの作業場所が退避を足しても、選んだものだけに効く。戻したのに退避を消せなければ、そう伝える | git | T:routes.gitBranches,M |
| CODE-038 | コミット・ファイルの右クリック（複数選ぶ・最新のメッセージを直す・リセットで外れたらゴミ箱へ）・強制プッシュ | git | T:routes.gitCommits,routes.gitRewrite,routes.gitReset,commitMenuModel,commitSelectionModel |
| CODE-039 | ワークツリーを作る | 土台:core | M |
| CODE-040 | 新しいチャットの作業場所を選ぶ | 土台:ui | M |
| CODE-041 | 見る作業場所を切り替える | 土台:ui | M |
| CODE-042 | チャットに作業場所のチップ | 土台:ui | M |
| CODE-043 | ブランチの切り替え・コミット・プッシュで作業場所の一覧をすぐ取り直す | worktrees | T:headWatch |
| CODE-044 | 同じ作業場所の作業中を知らせる | chat | M |
| CODE-045 | ワークツリーから PR を作る | worktrees | M |
| CODE-046 | マージ後にワークツリーを片付ける | worktrees | M |
| CODE-047 | ワークツリーを消す（裏で後片付け） | worktrees | T:routes.worktreeTrash,routes.worktreeCleanup,branchRemove,branchTrash,removalToasts,leftoverNotice,M |
| CODE-048 | チャットの作業場所を途中で変える（本体⇄ワークツリー。続けられない AI は新しい会話に。確認は省ける） | workplaceMove | T:routes.workplace,moveWorkplace,M |
| CODE-059 | タスクに残ったワークツリー（チャットが離れた・フォルダだけ消えた）とブランチを、完了確認と取消に出して片付ける。はじめは「残す」。記録との違い・ほかのタスクでも使っていることを添え、見せたあとで変わったら消さずに出し直す | tasks | T:leftoversModel,scenarios/taskLeftovers,closingModel,closing/run,M |
| CODE-060 | 片付けで、PR がマージ済みの GitHub 側のブランチも選んで消せる（GitHub 側だけに残ったものも）。はじめは外れていて、消せないときは理由を出す。取り込み済みのコミットは、失うものに数えない | tasks | T:remoteChecksModel,scenarios/taskRemoteBranches,remoteBranch,loss,M |
| CODE-061 | 新しいワークツリーへ持っていった変更がぶつかっても移し、ぶつかったファイル・入らなかったファイルを会話と知らせに出す。直し終えるまで AI に伝え、変更の控えを 3 日残す。Git の退避が戻せない変更は、移す前に断る | workplaceMove | T:carryApply,carryBackup,carryUntaken,workplaceMove/carry |
| CODE-062 | 新しいワークツリーの元のブランチを、手元とリモートのブランチから選ぶ。はじめは作る場面の作業場所のブランチで、もうあるブランチの名前なら取り出す。決めたあとに様子が変わったら、作らずに断る | worktrees | T:bases/origin,routes.worktreeBases,baseFieldModel,newWorktreeAsk,scenarios/worktreeBase,busyWorkplace,newChatDrafts,baseChoiceModel,M |
| CODE-063 | AI が作るチャットと作業場所の移動でも、新しいワークツリーの元のブランチを名前で選べる。承認・予約の行・返事に元を出し、片付けるブランチを元にした予約は断り、予約の元に選ばれたブランチは、どこからも消せない。リモートの元が消えても、予約したときのコミットから作る | workplaceMove | T:childChats/core/aiCreateChat,workplaceMove/core/routes.workplaceAiBase,scenarios/worktreeBaseReserve,scenarios/worktreeBaseHeld |
| CODE-064 | 作業場所のチップの説明に、元のブランチと、まだ取り込んでいないコミットの数を出す。既定のブランチに入ったら「マージ済み」、消えていれば「もうありません」と出す | worktrees | T:worktrees/baseStatus,bases/status,routes.worktreeBaseStatus,M |
| CODE-065 | 元のブランチの PR が GitHub でマージされたら（スカッシュ・マージ後にブランチを消したときも）、チップの説明に「マージ済み」と出す。送り先の最新を取ってきていない・手元にないときは、数の代わりにそう出す | github | T:github/core/basePulls,worktrees/core/routes.worktreeBaseMerged,bases/status |
| CODE-052 | 全変更に作業場所の残り（変更・未プッシュ・消すと失う）を並べる | worktrees | T:routes.allChanges,allChangesModel |
| CODE-049 | ワークツリーごとにポートを分ける | worktrees | T:routes.worktreeEnv |
| CODE-050 | AI で実行環境を整える | worktrees | T:routes.worktreeEnv |
| CODE-051 | 消すとコンテナ・接続・ターミナルも消す | worktrees | T:routes.worktreeTerminals,M |
