# SET 設定・使用状況・通知

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 設定・ショートカット
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| SET-001 | 設定のダイアログを開く | settings | E:settings-open |
| SET-002 | テーマ（ダーク・ライト・システム） | 土台:ui | M |
| SET-003 | 見出しの出し方を選ぶ | settings | M |
| SET-004 | サブエージェント・子チャット・ノート・ファイルを開く場所 | ai | M |
| SET-005 | 新しいチャットの AI の既定を決める | ai | T:chatDefaultsModel |
| SET-006 | 新しいチャットの制限（コマンドの砂場・編集先）の既定を選ぶ | ai | M |
| SET-007 | ✕ と作業中の作業場所での扱いを選ぶ | chat | M |
| SET-008 | ステータスバーの出し方を選ぶ | 土台:ui | M |
| SET-037 | 設定の「ショートカット」（⌘/）で全キー（キーのない操作・エディタ専用のキーも）を見る・探す・変える | settings | T:shortcutsModel,shortcutQuery,keyCaptureModel,editorKeysModel,reassignModel |
| SET-038 | Mac・メニュー・文字の入力のキーは断り、同じ場所でぶつかれば付け替えるか聞く | 土台:ui | T:keyRules |
| SET-039 | 変えたキーを JSON に書き出し、変わるキーを確かめて読み込む | settings | T:shortcutFileModel |
| SET-040 | エディタ・ターミナル・ページ・別ウィンドウでもどこでも効くキーが効く | 土台:ui | T:keyPlaces,mainWindowRequests,M |
| SET-041 | メニュー・ボタンの説明・読み上げにいまのキーを出す | 土台:ui | T:keyNotations |
| SET-042 | アプリのメニューを日本語に（⌘W はタブを閉じ、⌘R は取り直す） | 土台:desktop | T:appMenuTemplate,refreshKeyModel,M |
| SET-043 | 2 回押すキー（⇧⇧・⌘K ⌘S）を付け、エディタ・ページでも受ける | 土台:ui | T:keySequences,sequenceRules,doubleTap,sequenceCaptureModel,M |

## AI の接続・ステータスバーと使用枠
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| SET-009 | サーバー・AI・gh の様子と CLI の新しいバージョン・上げるコマンド | ai | T:cliUpdates,M |
| SET-010 | AI のログイン状態とプラン・ブラウザでログイン（Gemini は初めに規約の注意） | ai | T:routes.providerAuth,login |
| SET-011 | AI ごとにログインの仕方を選び API キーを置く | ai | M |
| SET-012 | 接続の切断・CLI の不調をチップで出す | ai | M |
| SET-013 | 本体のブランチを出す | app | M |
| SET-014 | 使用枠とプランを出す | ai | M |
| SET-015 | 使用枠の詳細を開く | ai | M |
| SET-016 | 表示中のチャットの AI の使用状況（取りやめ: SET-026） | ai | M |
| SET-017 | 公式の CLI・SDK で使用枠を取り、取れない理由と「接続を開く」を出す | ai | T:routes.usage,servicePanelModel |
| SET-026 | ステータスバーに取れた使用枠を並べ押して詳細を開く（表示中のチャットの AI は枠がなくても残す） | ai | M |
| SET-027 | 超過分（追加の使用枠）・Codex のクレジットで動いているかを出し動き始めたらチャットに知らせる | ai | M |
| SET-036 | プランの枠を 1 分ごとと作業の終わりに読む（見られない AI は読まず・失敗で間を延ばす） | ai | T:monitor |

## 通知・診断・版と更新
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| SET-018 | Mac の通知で知らせる | notifications | T:notifications/routes |
| SET-019 | 見ている人（親も）には通知しない | notifications | T:notifications/routes |
| SET-020 | 通知を押してそのチャットを開く | 土台:desktop | M |
| SET-021 | Dock の隅に作業中・回答待ち・未読の数を状態の色で出す | notifications | T:dockBadge,dockIconModel,dockIconUpdater |
| SET-022 | ntfy でスマホに知らせる（取りやめ: MOB-013） | notifications | M |
| SET-028 | 製品版で状態の件数と色を Pinstage に渡す（設定オフ・全件 0・終了で空に） | notifications | T:pinstageBadges,M |
| SET-034 | メニューバーの点と数で作業中・回答待ち・未読を出し一覧から開く。ウィンドウがなければ Dock から消す | notifications | T:menubarModel,menubarCommand,statusTray,dockPresenceRules,M |
| SET-023 | 性能の記録を 10 秒取る | diagnostics | M |
| SET-024 | 記録の様子と保存先を出す | diagnostics | M |
| SET-025 | 詰まりと起動の時刻を見る | diagnostics | M |
| SET-044 | DB の控えを 1 日 1 回取り、壊れていないかも調べて、新しいほうから 3 つ残す | dbBackup | T:foundation/core/db/backup,dbBackup/core/keeper |
| SET-045 | DB の一部が壊れている・控えを 3 日取れていないときに、画面の上に知らせる（閉じても、直るまで 1 日 1 回出す）。壊れているなら、確かめて（残らない書きかけも聞く）からコアを止めて控えに戻せる | dbBackup | T:dbBackup/core/health,dbBackup/core/keeper,noticeModel,restoreInUse,coreProcess,M |
| SET-046 | DB が壊れている・ないために起動できないときに、控えに戻すかを 1 回で聞く（ない・使える控えがないときは、新しく始めるかも。会議の録音を書き終えるまで待つ）。戻しても起動できなければ、1 つ前の控えか戻す前の DB を選べる | dbBackup | T:foundation/core/db/restore,foundation/core/db/startFailure,app/core/startCore,app/core/restore,startFailureDialog,startFailureAsk,holdAsking,coreProcess,M |
| SET-047 | 控えに戻した・新しく始めたあとに、戻ったもの・なくなったもの・残したファイルの場所を、閉じるまで知らせる | dbBackup | T:dbBackup/core/routes,noticeModel,app/core/startCore,M |
| SET-048 | 設定の「ストレージ」で、Kickoff 関連の使用容量を種類ごとに見る（前の結果を先に出し、測り直している間はそのことを出す。違うディスクの分は合計に入れない） | storage | T:storage/core/routes,foundation/core/system/diskUsage,M |
| SET-049 | ストレージの種類の一覧で選んだものを、失うものを確かめてから、ゴミ箱に入れるか、すぐ完全に消す。1 件ずつ消して進みを出し、作業中などで残ったものと理由・途中で終わったあとの残りを、閉じるまで知らせる | storage | T:storage/core/routes,chat/core/storage/recordRemoval,worktrees/core/routes.worktreeStorage,dbBackup/core/storage/removal,trash/core/routes.trashStorage,storageModel,StorageUsage,M |
| SET-029 | 設定とメニューの「Kickoff について」にバージョン・ビルド番号・短い SHA・手元ビルドか | updates | T:buildLabel |
| SET-030 | 署名した製品版だけ起動後と 1 時間ごとに更新を確かめ、裏で落として ⚙ とメニューバーに印 | updates | T:updater,updateModel |
| SET-031 | 更新の知らせに進み具合・［更新して開き直す］［このバージョンは飛ばす］・変わった点。作業中のチャットと録音を待ち、保存していない書きかけを確かめる | updates | T:updateNoticeModel,updateModel,M |
| SET-032 | メニューの「アップデートを確認…」（確認中は 0.5 秒以上・なければ「最新のバージョンです」） | updates | T:updater,M |
| SET-033 | 入れられなければ知らせでダウンロードのページへ導き、ビルドが変わった初回に HTTP キャッシュを消す | updates | T:updater,cacheReset |
