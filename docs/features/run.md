# RUN 送る・実行する

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 送る・選択
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-001 | 指示を送ってすぐ動かす | chat | T:runner |
| RUN-002 | Enter で送る（押したままの繰り返しでは送らない）・書きかけとキャレットを残す | composer | T:messageFieldModel,M |
| RUN-003 | ↑↓ で前に送った発言を呼び出す | composer | M |
| RUN-004 | / でコマンド・@ でファイルの候補 | composer | M |
| RUN-005 | もう一度送る（同じ文と添付） | conversation | M |
| RUN-006 | 新しいチャットで作成先を選んで始める | chatPanel | M |
| RUN-073 | 送ってからチャットができるまでに、タブを別ウィンドウへ移しても、そのウィンドウを閉じても、残っているウィンドウの書きかけのタブが、できたチャットに替わる。ほかの画面・タブへ移っていたら、できたチャットへ引き戻さない | chatPanel | T:draftSent,draftWindows,routes.chats,M |
| RUN-007 | 選んだ文を新しいチャットで聞く | conversation | M |
| RUN-008 | モデル・推論の深さを選び、実際の値を出す | ai | M |
| RUN-009 | 権限モード・ファストモード（`providerCan`＋対応モデルのみ）を選び、外部更新へ開いたタブも追従する | ai | T:chatOptionsRules,models,M |
| RUN-067 | ultracode と規模を Claude Code へ渡し、効いていなければ作業の始めに知らせる | ai | T:ultracode |
| RUN-074 | 「推論の深さ」のメニューの下で ultracode と規模を選び、使えなければ押せない形で理由を出す（オンのままならオフにはできる）。作業中の行・動かし方のバッジには、効かせるときだけ出す | ai | T:ultracodeModel,runSpec,executionSettings,M |
| RUN-066 | 計画の承認がない AI（Gemini）は計画モードの終わりに計画の文書と「この計画で進める」 | conversation | T:planReady |
| RUN-010 | チャットごとに AI を選ぶ | ai | T:providerChoice |
| RUN-011 | 途中で AI（Gemini も）を替えて会話を続ける（全会話を記録で渡す。確認は省ける） | providerSwitch | T:core/providerSwitch,ProviderSwitchChip |
| RUN-012 | AI を替えた区切りと返答ごとの担当 AI | providerSwitch | T:ProviderSwitchRecord |
| RUN-013 | AI ごとのセッションを持ち前の AI に戻したら続きから | chat | T:chatProviderSessions |
| RUN-014 | 引き継ぎに失敗したら元の指示を残して直す | providerSwitch | M |
| RUN-015 | その AI にない機能を理由付きで押せない形にする | ai | T:routes.providerAuth |
| RUN-064 | Gemini のモデル・深さ・/ のコマンドは agy の選択肢から。/compact の圧縮にも区切り。/usage は文脈を添えずに実行 | ai | T:acp/catalog,gemini/catalog,compact |

## 作業中・承認と質問
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-016 | 作業中は いま / あとで を選んで送る | composer | M |
| RUN-017 | 作業を中断する | chat | T:runner |
| RUN-018 | 裏の作業の一覧から 1 つずつ止める | conversation | M |
| RUN-065 | ツールの待ち時間に上限のある AI（Gemini）は 2 分で「まだ終わっていません」と答え結果を次の指示で伝える | chat | T:lateTools,lateAnswer |
| RUN-019 | ツールの実行を承認・拒否する | conversation | M |
| RUN-020 | AI からの質問に答える | conversation | M |
| RUN-021 | 「その他」・拒否の理由に文・添付・音声を添える | conversation | M |
| RUN-022 | 止まった作業を再開するか確かめる | conversation | M |
| RUN-063 | 書きかけ（回答待ち・子チャット・ノート・長い文の欄・書き直し・スマホ）とキャレットを離れても残す | conversation | T:storedApprovalDrafts,fieldMemory,savedDraft,storedQueuedEdits,drafts |

## 送信待ち
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-023 | 「あとで」で送信待ちに入れる | chat | M |
| RUN-024 | 送信待ちの一覧を入力欄の上に出す | queue | E:queue-list |
| RUN-025 | 1 件をすぐ送る・消す・上下へ動かす | queue | M |
| RUN-026 | 送信待ちを書き直す | queue | M |
| RUN-027 | ドラッグで並べ替える | queue | M |
| RUN-028 | 選んだ指示をまとめて送る・消す・1 つにまとめる | queue | M |
| RUN-029 | 自動で送る / 止めています を切り替える | chat | T:db/outbox,shared/chat/outbox |
| RUN-030 | すべて送る（まとめて 1 件 / 1 件ずつ順に） | queue | M |
| RUN-031 | 一時停止の印を挟む | chat | T:shared/chat/outbox,E:queue-list |
| RUN-033 | 会話の圧縮・コンテキストの消去を挟む | chat | T:shared/chat/outbox |
| RUN-034 | 新しいチャット・子チャットで聞く / 移す | queue | M |
| RUN-035 | 再起動しても送信待ちを残し、続けるかを聞いてから送る。預かったまま残った指示（作業場所を移している間に送った・落ちた）も、送信待ちの頭に並べて聞く（送信待ちを止めていても聞き、止めていた分は線の下で待つ） | chat | T:db/outbox,runner.resume |
| RUN-075 | 作業場所を移す予約を送信待ちに置き、用意できたら移る（見出しのチップと右クリック）。前の作業が止まった・用意に失敗した・起動し直したら待ち、移って始める・直してやり直す・やめるを選ぶ。移ったのに送れなければ送る・送らずに外す、片付けられなければ片付けずに外すを選ぶ | workplaceMove | T:reservation,moveReservation,reservationView,reservationModel,M |
| RUN-076 | 新しいワークツリーで始める新しいチャットは、用意を待たずに開き、できてから最初の文を送る。取りやめると、文・添付・選んだ内容が新しいチャットの画面に戻る（別の指示を足していたらチャットを残し、入力欄へ戻す） | chat | T:newChatReservation,returnedDrafts,M |
| RUN-072 | ノートの準備（会議の録音の話者の分析など）を待つ間に送った指示を、済むまで送信待ちに留めて順に送る。すぐ送るは待たない | chat | T:noteWait,rechecks,queuedHint,M |
| RUN-036 | 起動時に前回の終了で止まったチャットの再開を確かめる | queue | M |

## 圧縮と消去
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-037 | 会話を圧縮する | chat | T:runner |
| RUN-038 | 自動圧縮の上限（トークン数）を既定・チャットごとに選び、始まる位置を示す | compact | T:autoCompact,autoCompactView,M |
| RUN-039 | 圧縮前指示・圧縮後指示を書く | compact | M |
| RUN-040 | 圧縮の前に圧縮前指示を送る（挟めない AI は理由を出す） | ai | T:preCompact,compactPromptKinds |
| RUN-041 | 圧縮のあとに圧縮後指示を先に送る | chat | T:runner |
| RUN-042 | 圧縮中に送った指示を預かってあとで送る | compact | M |
| RUN-043 | 圧縮中の行と圧縮の記録 | compact | M |
| RUN-044 | コンテキストを消去する | chat | T:runner |
| RUN-062 | 圧縮した長いチャットを直近の区切りだけの新しいセッションに移す（画面の会話は残る） | chat | M |

## 再接続と再開・巻き戻し・分岐・失敗の直し方
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-045 | 通信が切れたら自動で再開する | chat | M |
| RUN-046 | 使用枠が戻ったら再開するか聞く | chat | M |
| RUN-047 | 終了で止まった作業を起動時に続けられる | chat | T:restartMoments |
| RUN-071 | 一続きの作業: 続き（自動の再開・確かめのカード・起動時の確かめ・圧縮後・移動後）は引き継ぎ、再起動のあとも残す。AI が作った子チャットは作った一続きの作業を覚える | chat | T:workChain,runner.workChain,aiCreateChat,migrations.v31 |
| RUN-048 | 落ちて終わった作業の終わりを起動時に記録する | chat | T:result |
| RUN-049 | 書き直して送り直す | conversation | M |
| RUN-050 | ファイルだけ発言の前に戻す（どの AI も Kickoff の控えから） | chat | T:routes.fileSnapshots |
| RUN-051 | ここから分岐する | childChats | M |
| RUN-068 | 巻き戻し・分岐・子チャットで会話を写せなければ記録で引き継ぐ（区切りより前へも） | chat | T:continuation |
| RUN-052 | 失敗した作業を続きから再試行 | conversation | M |
| RUN-053 | 深さを下げて再試行 | conversation | M |
| RUN-054 | 別のモデルで再試行 | conversation | M |
| RUN-055 | 巻き戻して再試行 | conversation | M |

## AI への指示と環境・ほかの AI
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-056 | 共通の指示と承認の要らないコマンドを渡す | chat | T:policy |
| RUN-057 | 参照資料・ノートのフォルダを AI に読ませる | chat | M |
| RUN-058 | ポート・GitHub のアカウントを AI の実行に渡す | chat | M |
| RUN-059 | Codex で動かす | ai | T:codex/provider |
| RUN-060 | GitHub Copilot で動かす（一部） | ai | T:copilot/provider |
| RUN-061 | Gemini（Antigravity。agy のログインか API キー）・Cursor（一部）で動かす | ai | T:acp/provider,gemini/provider,gemini/rules |
| RUN-069 | 指示に添える家系・タスクの文脈は、変わった・別のセッション・圧縮か消去のあとだけ添え直す（手での圧縮には添えない） | chat | T:standing,runnerProviderSwitch,tasks/turnParts |
| RUN-070 | チャットの制限（コマンドの砂場・編集先）を途中や送る前に Mac から個別に切り替え、次の送信から反映し AI へ知らせる（外部端末は 403） | chat | T:routes.restrictions,routes.createRestrictions,restrictionTurns,chatRestrictionsModel,M |
