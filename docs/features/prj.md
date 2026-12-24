# PRJ プロジェクト

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 作る・取り込む・プロジェクトの画面・整理
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-001 | 新しいプロジェクトを作る | projects | M |
| PRJ-002 | 既存のフォルダを取り込む | projects | M |
| PRJ-003 | プロジェクトがないときの案内 | projects | M |
| PRJ-020 | Git でないフォルダをプロジェクトにする（ファイル・検索は使える） | projects | M |
| PRJ-021 | リポジトリの中のフォルダをプロジェクトにする（Git の操作はその中だけ） | projects | M |
| PRJ-004 | 見出しの歯車の右でボードとチャットを切り替える | projects | M |
| PRJ-006 | 見出しの行をいつも出す | projects | M |
| PRJ-007 | 見出しの名前でプロジェクトを切り替える | projects | M |
| PRJ-008 | 見出しの組（このプロジェクト・すべて。全プロジェクトの画面はすべて）のチップ・名前から、その範囲と状態のタブで一覧を開く（範囲とまとめ方は一覧で替える） | chatList | T:scopeChatsModel,M |
| PRJ-036 | 見出しの組は幅で 4 通りに縮む（名前＋チップ → 印＋数 → 組の印 → 合計 1 つ）。すべての組は右端 | chatList | M |
| PRJ-009 | プロジェクトを固定・アーカイブする | projects | T:projectOrder |
| PRJ-010 | プロジェクトの右クリックメニュー | projects | M |
| PRJ-011 | プロジェクトのグループを作る・名前を変える・入れる・消す（見出しとプロジェクトの右クリック・設定・新しいプロジェクトの欄。同じ名前は作れない。消すときは、そのグループの定型文を使い続けるか消すかを選ぶ） | projects | T:projects/core/groups/routes,groupRemoval,groupDeleteChoice,M |
| PRJ-012 | プロジェクトのグループで絞り込む（見出しのボタンのメニュー。グループの作成・名前の変更・削除・並べ替えもここから。前のタグの並び順と絞り込みを引き継ぐ） | projects,sidebar | T:groupFilterModel,legacyTags,navSectionsModel,currentProjectModel,M |

## プロジェクトの設定
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-013 | 名前・色・ノートのフォルダを変える | projects | M |
| PRJ-014 | プロジェクトのフォルダを変える | projects | M |
| PRJ-015 | git の管理を始める | projects | M |
| PRJ-016 | 参照資料（AI が読むフォルダ・ファイル）を足す | projects | M |
| PRJ-017 | 使う AI と既定（モデルなど）を選ぶ | projects | M |
| PRJ-018 | GitHub のアカウント・連携先を選ぶ | projects | M |
| PRJ-019 | プロジェクトを削除する（消す前に、そのプロジェクトの書きかけをほかのウィンドウの分も確かめる。断られたら何も捨てない） | projects | T:trashChoices,prepareLeave,relatedRequests,M |
| PRJ-028 | アイコンを頭文字・文字・画像から選び名前が切れたら隠す | projects | T:icon,iconCropModel,routes.icon,M |

## プロジェクトの信頼
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-029 | AI の設定の置き場があれば、チャットを開くと入力欄の上の信頼の確かめで聞き、見つけたフック・MCP を全文で見せる（スマホも） | projectTrust | T:projectTrust/scan,projectTrust/parse,projectTrust/found,projectTrust/confirm,M |
| PRJ-030 | 信頼していない・まだ聞いていないプロジェクトでは AI を始めず（会話を写すときも）、送った指示を送信待ちに留める（答えを待つなら回答待ち） | projectTrust | T:projectTrust/gate |
| PRJ-031 | 信頼のあとに増えた MCP だけ聞き直し、使わないにした MCP は Claude・Codex では止めて始める（agy は使えない） | projectTrust | T:projectTrust/found,projectTrust/gate,claude/projectMcps,codex/projectMcps |
| PRJ-032 | AI が作ったチャット・自動の送信は、まだ答えていない MCP を止めて始め、使うと答えたら Claude は作業中でも起動する | projectTrust | T:projectTrust/gate,claude/provider |
| PRJ-033 | 入力欄の上の MCP のピルとダイアログで、MCP ごとの様子と失敗の理由を見せ、つなぎ直す | projectTrust | T:projectTrust/mcpRows,projectTrust/mcpStatus,claude/mcpStatus,codex/mcpStatus,M |
| PRJ-034 | プロジェクトの設定の「信頼」で、信頼を取り消す・覚えた MCP の答えを変える・忘れる | projectTrust | T:trustSettingsModel,projectTrust/routes,M |
| PRJ-035 | 信頼するまでは、/ のコマンドを作業場所の設定を読ませずに聞く | projectTrust | T:projectTrust/routes,claude/provider |

## 共通のチャット
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-022 | 一覧（サイドバー・全プロジェクト・⇧⌘A・Dock）の先頭に共通を出す | projects | T:order,dockBadge |
| PRJ-023 | 共通の画面のタブ・メニュー・設定を使えるものに絞る | projects | T:projectViews,routes.projects |
| PRJ-024 | 作成先のチップで選び直す・共通とプロジェクトの間で移す（送る前の新しいチャットは文ごと移り、チャットの別ウィンドウではそのウィンドウに残る） | chatPanel | T:projectTargets,routes.workplace,panelDrafts |
| PRJ-025 | AI はノートを頼まれたときだけ使い、全プロジェクトを読む | chat | T:chat/prompts.snapshot,aiChatRead |
| PRJ-026 | ほかのプロジェクトへ書くなら設定に従って聞く（フォルダは不可） | chat | T:aiWritePolicy,writeScope |
| PRJ-027 | ターミナルをホームフォルダで開く | terminal | T:folder |
