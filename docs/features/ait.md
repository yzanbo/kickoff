# AIT AI の Kickoff 操作ツール

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## チャット・開く
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| AIT-001 | AI がチャット（子・兄弟・親なし）を作って頼む（ワークツリーでも。元のブランチも選べる） | childChats | T:childChats/aiCreateChat |
| AIT-002 | チャットの名前・家系のチャットの固定・グループを変える・親から外す | chat | T:tools/aiChatEdit |
| AIT-003 | チャットをアーカイブする・消す（作業場所を移す予約があるチャットは断る） | chat | M |
| AIT-004 | 家系のチャットに下書きを入れる | chat | T:chat/open |
| AIT-005 | チャットの一覧・会話・使用枠（チャットの AI か全部）を読む | chat | T:aiChatRead,ai/tools |
| AIT-006 | 利用者に知らせる | notifications | T:notifications/routes |
| AIT-007 | 利用者が見ているもの（「全」の画面も）を読む | userView | M |
| AIT-008 | AI がチャットの作業場所を移す（利用者の予約があれば断る） | workplaceMove | M |
| AIT-009 | ノート・チャット・ファイル・差分・コミットを開く（ファイル・差分はツールパネル / 別ウィンドウ） | chat | T:chat/open |
| AIT-010 | ツールパネルの DB の SQL のタブに SQL を入れて開く | database | T:database/tools |

## プロジェクト・診断・つなぎ方・表示・図
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| AIT-011 | 定型文の欄を開く・ノートを動かす | snippets | T:snippets/tools,notes/tools |
| AIT-012 | ターミナルの出力を読む | terminal | T:aiTerminal |
| AIT-013 | 埋め込みブラウザを見る・操作する | browser | M |
| AIT-014 | ワークツリーを後始末する（GitHub 側のブランチは、頼まれて、PR がマージ済みと確かめられたときだけ） | worktrees | T:remoteBranch,remoteBranches,remoteBranchCheck,scenarios/worktreeFinish,M |
| AIT-015 | OS の砂場の拒否ログを読む（限定の診断） | guard | T:sandboxDiagnostics |
| AIT-016 | どの AI からもつなげる MCP サーバーで出す | 土台:core | M |
| AIT-017 | ツールの呼び出しを文で見せる | chat | T:toolText |
| AIT-018 | 返答に図を描く・描き直す | visuals | T:visuals/aiVisual,shared/visuals/aiVisual |
| AIT-019 | いまのショートカットを読む | settings | T:shortcuts,routes.shortcuts |
| AIT-020 | AI の設定のファイルをツールパネルのタブで開く（`open_ai_config`・開くだけ） | aiConfig | T:aiConfig/core/routes |
