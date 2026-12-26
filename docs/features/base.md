# BASE 土台（保存・守り・OS）

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 起動と終了・保存・ゴミ箱
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| BASE-001 | 1 つだけ起動しウィンドウを閉じても残る | app | M |
| BASE-002 | 片付けてから終える | 土台:desktop | M |
| BASE-003 | 作業中のチャットがあれば終える前に確かめる | 土台:desktop | T:quitConfirm |
| BASE-063 | ⌘Q・本体を閉じる・更新・控えに戻す前に、保存していない書きかけを全部のウィンドウで確かめる（控えに残るノートは ⌘Q では聞かない） | 土台:desktop | T:leaveSession,leaveCalls,leaveRequests,closeGuard,quitConfirm,M |
| BASE-066 | ⌘Q のとき、ストレージの削除が残っていれば、ウィンドウをすぐ隠し、全部消してから終わる（上限なし）。待つ間はチャットと会議の録音を止める。開き直せば終えるのをやめ（チャットは続けるかを聞く）、もう一度の終了・Mac の終了・更新では 1 件だけ待つ | 土台:desktop | T:quitHold,quitConfirm,runner.quitPause,storage/core/routes,windowBoundsStore,M |
| BASE-064 | 別ウィンドウから本体に頼んだこと（下書き・チャット・ノート・ツールパネルの画面を開く、右の欄などに戻す）は、本体を閉じていても、開いて準備ができてから届く（届くまで、戻す別ウィンドウは中身を持ったまま閉じない） | 土台:ui | T:mainWindow,windowRequests,popoutDock,M |
| BASE-004 | コアを別のプロセスで動かし落ちたら作り直す | 土台:desktop | M |
| BASE-005 | 起動直後に地の色と骨組みをすぐ描く | 道具 | M |
| BASE-006 | 起動の記録を残す | 土台:desktop | M |
| BASE-007 | 詰まりを見張り起動の時刻とメモリを記録する | 土台:desktop | M |
| BASE-008 | 製品版と開発版を分けて同時に動かす | 土台:core | M |
| BASE-009 | DB を版ごとに引き継ぐ（そろえる前に 1 世代写し、そろえられなければ写しの場所と戻し方を出す） | 土台:core | T:foundation/core/db/db |
| BASE-010 | ⇧⌘S で書きかけをすべて保存する | app | M |
| BASE-011 | DB を作り直したら ID 付きの表示の設定を捨てる | 土台:ui | T:prepareStorage |
| BASE-012 | チャットを完全に消すと、使っていた AI の会話も消す（ほかのチャット・もう片方の Kickoff が使うものは残す） | chat | T:sessionTrash,sessionCleanup |
| BASE-013 | 消したものを 3 日残し、元に戻す・待たずに完全に消す（親のチャットを完全に消すと、先にゴミ箱に入れた子も消える。親をほかのプロジェクトへ移すと、ゴミ箱の子は親から外れて元のプロジェクトに残る） | trash | T:routes.trash,routes.trashChats,moveToProject |
| BASE-014 | ツールパネルの「ゴミ箱」で見て戻す | trash | E:trash-restore |
| BASE-015 | 消した直後の知らせから元に戻す | trash | M |
| BASE-016 | AI が消すときもゴミ箱へ（kickoff-trash） | trash | T:command,routes.trash |
| BASE-017 | ゴミ箱のプロジェクトを設定から戻す | trash | M |
| BASE-019 | どのチャットも使っていない会話記録を探してゴミ箱へ（Claude だけ） | chat | M |
| BASE-020 | 3 日を待たずに 1 件ずつ完全に消す | trash | M |
| BASE-021 | ゴミ箱をまとめて空にする | trash | M |
| BASE-053 | 巻き戻しなどで使われなくなった Kickoff が作った AI の会話をゴミ箱へ入れ、3 日後に消す（Claude・Codex・Gemini。消せなければ理由を付けて残す） | chat | T:sessionTrash,sessionDisposer,codex/removal,gemini/removal |
| BASE-061 | 片付けられない AI の会話が 1 日残ったら、設定の「ゴミ箱と整理」に AI と理由・件数を出す（もう片方の Kickoff の DB が読めないときも） | chat | T:sessionTrash,cleanupTroublesText |
| BASE-062 | Gemini のログインの確かめ・モデルの確かめ・1 回だけの問い合わせで裏に作った会話を、終わったら消す（途中で落ちた分は毎時の片付けで） | ai | T:acp/tempSession,sessionDisposer |
| BASE-060 | AI の側の会話がなくなったチャットを、Kickoff の記録を引き継いで続ける（写す・移すときも） | chat | T:missingSession,sessionMissing |

## 守り
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| BASE-022 | トークンで API を守る | 土台:core | T:auth |
| BASE-023 | 秘密の値を分けて守る | 土台:core | M |
| BASE-024 | AI が Kickoff 自身を壊す呼び出しを断る | guard | T:selfProtection |
| BASE-054 | AI が配る版の印鑑の金庫に触る・金庫を開ける publish・install-app を流すのを断る | guard | T:vaultGuard |
| BASE-025 | 参照資料・作業場所の外への書き込みを断る | guard | T:scope |
| BASE-026 | Git 管理外だけ書けるチャット | guard | T:scope |
| BASE-027 | AI のファイルの書き込みを作業場所・ノート・例外（計画など）だけにする（Claude のメモリの置き場は聞く） | guard | T:writeScope,gate |
| BASE-028 | AI の Bash を砂場に入れ書ける場所を絞る（Codex は権限プロファイル・Gemini は agy ごと） | guard | T:acp/sandbox,codex/config,M |
| BASE-058 | AI の設定の置き場と git のフック・設定は、どの AI でも砂場で書かせず、ファイルの変更は Claude・Codex は承認カード（Claude の自分の置き場は判定役）・agy は断る | ai | T:protectedWrites,claude/policy,claude/sandbox,acp/sandbox,gemini/provider,codex/config |
| BASE-029 | 砂場で断られた書き込みを AI に説明する | guard | T:sandboxDenied |
| BASE-057 | 砂場で Kickoff の保存先（DB・token・控え）の読み書きを止める（添付・ゴミ箱などは例外） | guard | T:bashSandbox,claude/sandbox,acp/sandbox |
| BASE-030 | AI に会話ごと作業場所を移させない（Claude Code の EnterWorktree） | ai | T:policy |
| BASE-059 | Kickoff のチャットでは AI 自身のメモリを使わせない（Claude・Codex・Copilot は起動で切る） | ai | T:claude/internals,codex/config,copilot/provider |
| BASE-031 | AI に git のフックを飛ばさせない | guard | T:gitHookGuard |
| BASE-032 | AI に NODE_COMPILE_CACHE を設定させない | guard | T:compileCacheGuard |
| BASE-033 | 製品版の中に入る道を閉じる | 道具 | M |
| BASE-034 | 画面の権限を Kickoff の画面に限る | 土台:desktop | M |
| BASE-035 | 画面とファイルを安全に配る | 土台:core | M |

## 通信・OS・性能・開発と配布
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| BASE-036 | 変更をその場で画面とスマホに届ける | 土台:core | T:server |
| BASE-037 | ログインシェルの PATH を取り込む | 土台:core | M |
| BASE-038 | Windows で動かす（一部） | 土台:core | M |
| BASE-039 | 長いチャット・作業中の表示と入力を軽くする | chat | T:chatStore |
| BASE-040 | サブエージェントのカードの手順をその記録だけから作る | subagents | T:conversation/subagentEvents |
| BASE-041 | 裏のタブのチャットは描くのを止める | conversation | M |
| BASE-042 | 長い一覧は画面に入る分から描く | 土台:ui | E:sidebar-keys,sidebar-range,sidebar-drag,board-find |
| BASE-043 | 画面のビルドと配信を速くする | 道具 | M |
| BASE-044 | 製品版を手元ビルドで入れ替える（金庫の印鑑・Hardened Runtime。終了後に金庫を開け指紋を確かめる） | 道具 | M |
| BASE-055 | 金庫のない Mac は ADHOC=1 で印鑑なしの製品版を作る（ADHOC なしなら止めて案内） | 道具 | M |
| BASE-056 | 配る（npm run publish。確かめ → 金庫で dmg と zip を署名 → タグ・Releases → 版の一覧を Pages へ） | 道具 | M |
| BASE-065 | Electron の本体がなければ、起動・組み立て・npm install のときに取得する（取得できなければ、製品版を終了する前に止める） | 道具 | M |
| BASE-045 | コアだけ動かしてブラウザで使う | app | M |
| BASE-046 | 開発版に製品版のデータを写す | 土台:core | T:devData |
| BASE-047 | 開発版を Kickoff Dev として見分ける | 道具 | M |
| BASE-048 | AI の CLI の新しい版・OpenAI 文字起こしモデルの停止日を知らせる | 道具 | M |
| BASE-049 | 確かめ用のスクリプト | 道具 | M |
| BASE-050 | テストを軽くする（Vitest・4 つのコマンド） | 道具 | M |
| BASE-051 | 表示の重さを測るスクリプト | 道具 | M |
| BASE-052 | コミット時・push 時に git のフックで確かめる | 道具 | M |
