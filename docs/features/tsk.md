# TSK タスク

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## 一覧とタスク候補・1 件の画面
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| TSK-001 | ツールパネルの「タスク」（ノートの「タスク/番号_名前」と DB の組。番号は使い回さない） | tasks | T:tasks/routes,tasks/names,M |
| TSK-002 | 「タスク」「タスク候補」のタブ（いつも出す・検索中は両方の結果・見えていないタブに印。`docs/task-screen.md`）。タスクは大グループの見出し（空でも出す。完了・取消ははじめ畳む）の下に状態の小見出しを流れの順（完了確認・完了・取消は行を直に）。行に番号・進み・確かめのベル・取消の理由 | tasks | T:boardModel,taskScreenModel,taskTabsModel,flow,M |
| TSK-003 | 番号・名前・ステップ・メモ・取消の理由・候補名で探す | tasks | T:tasks/routes,search,M |
| TSK-004 | タブの行とフォルダの行の「＋」と右クリックで入れる・フォルダを作る・名前を変える・消す（中の候補ごとゴミ箱）。候補の完了・取消・戻す・ゴミ箱 | tasks | T:tasks/routes,routes.candidateFolders,boardModel,M |
| TSK-005 | 候補をタスク化する（次の番号のフォルダへ .md を移す） | tasks | T:tasks/routes,M |
| TSK-006 | 開いた 1 件を覚える（候補から「タスク」で戻る。チャット → 資料 → 作業の流れ → 記録の順） | tasks | M |
| TSK-007 | 状態を移す（19 個・7 つの大グループ・誰の番の色。どこへでも移せ、人はメニュー・ドラッグで AI の番へ入れず、完了へは人が完了確認の画面からだけ（取消を戻す・レビューの中断で前の完了へ戻るのは除く）、移しても消さない。メニューは流れの順に大グループの小見出しで区切り、いまの状態に ✓。取消理由は省ける・アーカイブか削除・ワークツリー削除。古い状態は割り当てて読む） | tasks | T:tasks/routes,routes.states,routes.reviews,tasks/routes.chats,taskStateModel,tasks/flow,legacyStates,migrations.v24,M |
| TSK-058 | ロック: 青の状態で作業を頼まれたチャットか子孫が作業中（回答待ちも）は、人の移し・［続ける］と外の AI の移し・作業の書き込みを断る（送信待ちにいまの依頼があれば「送信待ちから消すと移せます」）。1 つのチャットが作業を頼まれるのは 1 つのタスクだけ（ほかのタスクへ移ると前から外す）。ロックの知らせと枠から、そのチャットを開ける。| tasks | T:tasks/lock,lockModel,lockWatch,workerModel,workerEdits,routes.locks,routes.workerRelease,tools.locks,taskStateModel,stateDropModel,nextActionModel,closingNoticeModel,records,M |
| TSK-059 | 止まった作業の取り消し: 作業を頼まれたチャットが替わる・人（どの道でも）か外の AI が青から移すと、前のチャットと子孫の止まった作業（通信・使用枠の待ち・確かめのカード・起動時の確かめ）を消す。頼まれる前に始まり、このタスクの青へ移した・作業の書き込みの印のない一続きの作業は残す。人が移したら次の実行に一度「止まっているあいだに〇〇へ移しました」 | tasks | T:stoppedWorkModel,routes.stoppedWork,migrations.v32,tasks/requests |
| TSK-060 | 完了確認と片付けの知らせ: 完了確認のあいだと、AI が取消にしたとき 1 件の画面に出す。チャットの「そのまま・アーカイブ・削除」とワークツリーごとの「残す・ワークツリーだけ消す・ブランチも消す」を選んで［完了にする］か［片付ける］（つないだチャットの作業中は不可。失うものが増えたら出し直す・失敗したら残して理由を出す・途中はほかの操作を断る。取消のダイアログも同じ）・［完了にしない（〇〇に戻す）］（前の状態。青へは AI のチャットか子孫の作業中は不可）・×（完了確認にはない）。人の元に戻すはレビューの中断とこれだけ | tasks | T:closingModel,closing/run,routes.cleanup,scenarios/taskClosing,closingNoticeModel,migrations.v35,migrations.v42,M |
| TSK-008 | ステップ（チェックと誰がいつ・直す・消す・並べ替え・足す（完了条件の上へ）・完了条件にする） | tasks | T:tasks/routes,routes.stepLists,M |
| TSK-009 | 参考資料（ノート・タスク（ほかのプロジェクトも）・ファイル・URL・チャット。理由のメモ・押して開く・落として足す・ない先は見つからない） | tasks | T:tasks/routes,routes.refs,refModel,refDropModel,M |
| TSK-010 | フォルダの中を木で見て開く（仕様書が先頭） | tasks | T:fileTreeModel,M |
| TSK-011 | 記録（人か AI か・いつ・何を変えたか。片付け・候補も） | tasks | T:tasks/routes,routes.candidates,taskEventModel,closing/run,candidateRowModel,M |
| TSK-012 | 名前を変える・消す（フォルダはゴミ箱へ） | tasks | T:tasks/routes,M |
| TSK-013 | 外でフォルダ名を変えた・動かしても見つけ直す | tasks | T:folders,tasks/routes |
| TSK-014 | チャットをつなぐ・外す・つなぎ替える（🔗・サイドバーとボードの右クリック・AI がつないだ行。つなぎ替えは確かめ・両方に記録） | tasks | T:tasks/routes.chats,taskChatModel,M |
| TSK-015 | 子チャットはいちばん上の親のタスク（単独ではつなぐ・外すを断り画面に出さない）。フォルダの中のノートのチャットはファイルのチャット（外せない） | tasks | T:chatLinks,tasks/routes.chats,migrations.v33 |
| TSK-016 | 1 件の画面の「チャット」（直のものの下に子・ファイルのチャット・アーカイブを畳む。×・右クリックで外す） | tasks | T:taskChatModel,M |
| TSK-017 | 一覧の行の左端につながるチャットの最も強い状態の点（重ねると状態ごとの数。ない行も幅を空ける） | tasks | T:chatDotModel,M |
| TSK-018 | チャットをほかのプロジェクトへ移すと外して記録・タスクを消すとつながりだけ外れる | tasks | T:tasks/routes.chats |
| TSK-019 | タスクのチャット名に番号と状態のバッジ（長い状態名は末尾「…」・全文は乗せた文。狭い 1 行のタブは名前・バッジ・番号の順に省く。2 行は WAIT-016。通知・メニューバー・ウィンドウの題・AI の一覧・スマホも。全体・共通は前にプロジェクト名） | chat | T:chatLabel,chatTask,menubarModel,chatTabModel,M |
| TSK-020 | 名前を変える欄は番号を前に固定し名前だけを直す | chat | M |
| TSK-021 | 名前の検索（サイドバー・ボード・⌘K・⌘⇧A）は番号でも当たる（0063・63） | chat | T:chatLabel,activeChatGroups |
| TSK-022 | 見出しの番号・状態のチップからツールパネルでタスクを開く | tasks | M |
| TSK-023 | AI がタスク・タスク候補（フォルダも）を聞かずに読む・変える（チェック済みのステップは変えない・状態はどこへでも・つなぐのは自分のチャットだけ・つなぎ替えと候補の完了・取消は確かめ）・指示にタスクと確かめの結果を添える（済んだ指摘は題だけ。全文は read_task） | tasks | T:tasks/tools,tools.proposals,routes.candidateFolders,tasks/turnParts,aiText,aiTextTables |
| TSK-024 | 確かめのカード（チャット・1 件の画面・タスク候補。スマホは行に押す場所の文だけ。前に出した状態・ステップの確かめは押せない「済み」） | tasks | T:proposalModel,routes.proposals,timeline,migrations.v34,M |
| TSK-025 | 頼む・直すボタンは押すと（送信待ちでも）移す先へ移す。チャット（実装後レビューは実装場所が同じ直結と `inherited` 子孫。仕様側・設計は直結だけ。自動の再開待ちも）・作業場所（実装場所が不明なら選んで記録。実行するは、前に実装したワークツリーがあれば初めに選び、そこで作業中のチャットがあれば確かめる）・AI（モデル・深さ・ファスト・ultracode）・頼む文を選ぶ。ステップ作成へ移すものは「ステップを書いたら止まる」 | tasks | T:routes.start,routes.startButtons,routes.implWorkplace,startButtons,taskStartModel,reviewTargetModel,taskChatAiModel,startTask,busyWorkplace,M |
| TSK-026 | ⚙ の「タスク」節（ブランチ名接頭辞・AI 編集可否。共通は非表示、と 7 つの頼み方（送るボタンと移す先の説明はボタンの表から）・差し込み・既定復元。いまない言葉（状態の id・ファイルの名前）があれば、欄と頼むボタンのポップオーバーで知らせて既定に戻せる） | tasks | T:tasks/prompts,startButtons,routes.start,routes.branchSuggest,migrations.v28,M |
| TSK-027 | まとめ方: タブの列の「タスク別」・サイドバーの「タスクの状態別」（タスクなしは下・完了と取消は初め閉じる・下書きの行にも番号） | chatList | T:taskBuckets,bucketFoldModel,chat/ChatLabel,M |
| TSK-028 | ボードの列「タスクの状態」（大グループの 7 列を流れの順・タスクなしは最後・落としても変わらない。全プロジェクトのボードも）とレーン「タスク」（プロジェクトのボード） | board | T:layout,taskBuckets,M |
| TSK-029 | タスクのレーン・まとまりへチャットを落とすとつなぐ（付け替えは確かめ・アーカイブ済みと子は除く。タスクなしは外す） | tasks | T:dropPlan,clusterTabDrop,chatDropModel,chatTaskSource,M |
| TSK-030 | ノートの一覧のタスクのフォルダと完了・取消のタスク候補に状態のバッジ | tasks | T:noteTaskModel,M |
| TSK-031 | 見つからないノートの番号付きのフォルダを同じ番号のタスクで探し直す（open_note・リンク・開いたノート） | tasks | T:relocate,tasks/tools,noteRelocateModel,M |
| TSK-032 | 取り込み待ち（DB にない番号付きのフォルダ。一覧の上）を行のボタンか［まとめて取り込む］で取り込む（印は状態へ・番号で始まる名前の親のないチャットをつなぐ・同じ番号は除く・DB に入れられなければフォルダ名を戻す）。控えを読めない・新しすぎるときは行に出して確かめ、印の状態で取り込む（読めない控えは別名で残し、新しすぎる控えは書き直さない）。起動時に前の版の控えを書き直す | tasks | T:importing,routes.imports,routes.backupVersions,backup,pendingModel,boardModel,M |
| TSK-033 | 番号付きのフォルダと置き場はほかのプロジェクト・共通へ移さない（タスク候補は状態ごと運ぶ） | tasks | T:tasks/routes.transfer |
| TSK-035 | 仕様・実装後のレビュー確認の枠に、その側のいちばん新しい「仕様レビュー N 回目.md」「実装後レビュー N 回目.md」を開くリンク | tasks | T:fileTreeModel,tasks/names,nextActionModel,M |
| TSK-036 | AI が人の番・完了・取消へ移した作業の完了の通知に「タスク 0095 を実装後レビュー待ちにしました」、ステップ作成で書いて止めたら「…のステップを書きました」（Mac だけ） | tasks | T:turnNotes,tasks/tools,notifications/routes |
| TSK-037 | ステップは実装 N・修正 N のリスト（作った順・最後に使ったものだけ開く・進みはいまのリスト。ステップ作成へ入るとチェックのあるリストなら次を作り、実装中・修正中へ入ると確定して完了条件を補う） | tasks | T:tasks/steps,routes.stepLists,stepListModel,stepSectionModel,tasks/tools,backupSteps,migrations.v25,M |
| TSK-038 | 一覧の行の進みは状態で決まるもの（レビュー中は観点・仕様レビュー修正中は直す指摘・ほかはいまのリスト（実装・修正の作業中は同じ種類のときだけ）。仕様作成・仕様レビュー確認と修正済み・設計・実装待ちは出さない）を数え、乗せた文で何かを言う。割合の青は `docs/task-progress.md` | tasks | T:tasks/steps,taskRowModel,routes.stepLists,routes.findings,M |
| TSK-039 | 一覧の行を状態の小見出し（完了確認・完了・取消は大グループの見出し）へ落として移す（AI の番は薄く落とせない。完了へ落とすと完了確認になり、取消は確かめる。運ぶ間は小見出しのある大グループを開いて見せる） | tasks | T:stateDropModel,taskStateModel,M |
| TSK-040 | 1 件の画面の「＋」・一覧の行の右クリックの「新しいチャット」（入力欄が空のタブ。送ると最初の作業の前に直につなぐ・状態は移さない） | tasks | T:routes.start,newChatDrafts,M |
| TSK-041 | AI に頼んで作ったタスク（create_task。候補からも）にそのチャットをつなぐ（ほかのタスクにつながっていればつなぎ替えの確かめ。子チャットはつながない） | tasks | T:tools.proposals,tasks/tools |
| TSK-042 | 新しいワークツリーの接頭辞 8 候補＋なし・AI編集可否・左 1 プッシュ実効値表示と［AI に考えてもらう］［∨］詳細（モデル一覧 4 AI でモデル・推論の深さ・指示、Cursor は既定、プロジェクト既定保存） | tasks | T:routes.start,routes.branchSuggest,branches,branchSuggestModel,taskStartModel,M |
| TSK-043 | タスク候補のノートを資料のウィンドウにタブで開く（プロジェクトごとに 1 つ・本体より前） | notes | T:docsWindowModel,M |
| TSK-064 | 1 件の画面で押したノート・コード・PR・Issue・CI・URL（Kickoff のブラウザ）をタスク関連ウィンドウのタブで開く（タスクごとに 1 つ・本体より前・2 つ目からずらす。左にファイル・参考資料・GitHub の一覧。中のリンク・足したノートも同じ所、チャットとほかのタスクは本体。⌘W はタブ、なければウィンドウを閉じる。✕ とタスクの削除は書きかけを確かめて閉じ、ほかで消えたら片付くまで残す。開けなければいつもの開き先） | tasks | T:taskItem,relatedModel,relatedWindow,openScope,tabKinds,fileTabs,windowPlacement,M |
| TSK-065 | タスク関連ウィンドウのタブを、右クリック・外へのドラッグで別ウィンドウに出す（書きかけも移る）。同じものを押すと前に出す。「タスク関連ウィンドウに戻す」で戻る。中のページが開いた新しいタブはタスク関連ウィンドウへ | tasks | T:tabWindow,popOutTab,tabTransfer,windowRequests,popoutKinds,M |
| TSK-044 | 中央のチャット・右の欄の子チャットを開いたとき、表示中のツールパネル（別ウィンドウも）の同一プロジェクトの別タスク詳細を紐づくタスクへ切り替える（一覧・候補・閉じたパネル・手動選択は保つ） | tasks | T:chatSelectionModel,taskFollowModel,M |
| TSK-061 | ステップ・レビューの観点を足す欄の書きかけはタスクと欄ごとに残る。保存に失敗した文は同じウィンドウの欄に残し知らせを出す。成功した書き込みだけを消す。削除済みのタスクは別ウィンドウでも入力できず、タスク・プロジェクトを消すと保存値を片付ける。最初のリストができると空の欄へ移る | tasks | T:addDrafts,M |
| TSK-062 | プロジェクトの画面の見出しの「タスク」のボタン（共通にはない・⌘K は見えているときだけ・既定のキーなし）で、大グループごとの一覧を開く（行に状態の点・番号・名前・状態。完了・取消は開くたびに畳む。↑↓・Esc。更新で行が消えてもピントを保つ） | tasks | T:headerTasksModel,registry,M |
| TSK-063 | 見出しのタスクの一覧の行で、1 件の画面とチャット（作業を頼まれたもの、なければ最後に動いた親のないもの。アーカイブ・ノートは除く）を開く。このウィンドウに開くなら最大表示を解く。ピントはパネル・右の欄に開いたチャットの入力欄、ほかはタスクの画面 | tasks | T:taskChatModel,headerTasksModel,resolveOpenPlace,focusWait,M |
| TSK-052 | いま見えているチャット（中央・右の欄の子チャット。アーカイブ済みも）のタスクの行を一覧で灰色にする（一覧と同じプロジェクトだけ・候補の行は付けない・ツールパネルとその別ウィンドウと画面だけの別ウィンドウ） | tasks | T:highlightModel,knownChatHooks,childChatsRelay,M |
| TSK-053 | 灰色の行のある畳んだまとまり（大グループの見出しも）を一時的に開く（覚えは変えず新しいチャットが見えるまで・押して畳んだ見出しは開かない・運ぶ間は待つ・画面だけの別ウィンドウは除く） | tasks | T:foldModel,M |
| TSK-054 | 灰色の行が増えた・新しい選択・一覧が見えたとき、隠れていればそこまでスクロール（運ぶ間は待つ・閉じたツールパネルと画面だけの別ウィンドウは動かさない） | tasks | T:scrollModel,M |
| TSK-045 | 1 件の画面の「作業の流れ」（仕様〜完了の 7 つと取消。左に印、右上に済んだ数、完了と取消に日時と片付けの結果。`docs/task-screen.md`）。初めはいまの作業だけ開き、状態が変わると戻る。レビューは回・部分・観点（人も直す）・経緯 | tasks | T:tasks/reviews,db/reviews,taskFoldKeys,workSectionModel,workFlowModel,closingRecordModel,reviewSectionModel,migrations.v21,migrations.v26,M |
| TSK-055 | 回は側（仕様・実装後）ごと。AI が始めたとき（送った・レビュー中へ移した・観点や指摘を書いた）に始め、中断した回は見たもの（.md・HTML の仕様書・Git）が同じなら続き、違えば新しい回。レビュー中は「終えて確認にする」（回が始まるまで不可）と「中断して戻す」だけ（AI はほかへは中断して戻してから）。AI は ☐ の観点だけ書き直し、new_review で新しい回 | tasks | T:reviewRoundModel,reviewSnapshot,routes.reviewRounds,routes.states,routes.reviewQueue,routes.startButtons,tasks/tools,tasks/flow,taskStateModel,stateDropModel,M |
| TSK-046 | 直すボタン（仕様修正開始 → 仕様レビュー修正中・実装後レビュー指摘を直す → 実装後レビュー修正ステップ作成。☑ が 0 件なら断る。ポップオーバーに直す指摘の題と出た回）。☑ の指摘だけ直し修正済みから再レビュー | tasks | T:routes.reviews,routes.startButtons,start.inChat,routes.imports,taskStartModel,taskReviewsModel,M |
| TSK-056 | 指摘は側（手動登録は＋を押した欄）・部分（実装側。＋の欄で選ぶ・最初はコード）・チップ（AI に任せてよい・人の判断が要る。押して付け替え）を持つ。人の判断が要るものは問いと選択肢（おすすめ・最後の「直さない」はすぐ見送り。理由に答えた所を添える）に画面かチャット（`answer_finding`）で答える。見出しに「まだ答えていない 人の判断が要る N 件」、実装後の欄の仕様側に「仕様レビュー」のバッジ。AI の見送りは頼まれたときだけ、見送り → 修正済みは人だけ | tasks | T:tasks/findings,tasks/findingHome,findingModel,routes.findings,routes.sections,tools.findings,taskReviewsModel,migrations.v27,M |
| TSK-057 | ☑ は未対応だけ: AI に任せてよい・＋で足した指摘は書くと付け、直し終えると外し、修正中の訂正で付け直す。再指摘は書いたときと同じ（見送りからは人の判断が要るで ☑ なし）、［未対応に戻す…］は付けて答えを消す。［すべてチェック］・`select_findings` は直す範囲だけ。修正の状態へ入るとき範囲の ☑ が 0 件なら付け（答えのない人の判断が要るは除く）、付けられなければ断る。進みは修正の記録。確認の枠も範囲の未対応を数え、0 件なら「指摘なし」のバッジ | tasks | T:tasks/findings,routes.findings,tools.findings,routes.reviews,taskReviewsModel,nextActionModel,migrations.v27,M |
| TSK-047 | 「GitHub」欄で PR・Issue を複数紐づけ・解除（URL 正規化・重複防止・連携先でいま聞けたものはアプリ内、他は保存 URL・控え復元） | tasks | T:tasks/githubLinks,routes.githubLinks,taskGitHubModel,migrations.v22,M |
| TSK-050 | 「GitHub」欄の見出し（畳んでも）と行に状態（GitHub と同じ名前・色）。行は題名・PR のブランチ・開いた PR の CI と衝突と承認・マージの日時も。画面を開いた・戻った・紐づけを変えたときと、CI か衝突が途中の間は 1 分ごとに聞く（見えている間だけ。聞けなければ最後の状態か「状態を取れません」と理由） | tasks | T:githubStates,routes.githubLinks,taskGitHubModel,mergeProblems,itemState,itemLookup,M |
| TSK-051 | AI が `edit_task` の `add_github`（URL か連携先の「#番号」）・`remove_github` で紐づけ・外し（作った PR・Issue は聞かずに、ほかは頼まれたときだけ）、`read_task`（理由つき・10 秒まで待つ）と送るたびの文脈（2 秒まで・取れなければ「状態を取れません」だけ）に紐づけの ID と状態を出す | tasks | T:tools.github,aiGitHubText,githubStates,mcpTools,M |
| TSK-048 | 実装場所の記録（DB・控え・古いタスクの補完）。実装側の頼むボタンとステップ作成を通った実装中・修正中への移しで上書きし、AI が直に入るときは確かめられる記録を残す（確かめられない記録はないのと同じ）。AI に場所を伝え、チャットで頼まれて違う場所で始めるときは移るかを聞かせる。頼む先の行の［実装の作業場所をここにする］ | tasks | T:tasks/workplace,routes.start,routes.implWorkplace,routes.imports,tools.implWorkplace,migrations.v23 |
| TSK-066 | チャットが使ったワークツリーのブランチをタスクに記録する（離れても残り、控えにも書く） | tasks | T:recordModel,branches/reads,taskBranches,backup,migrations.v46 |
| TSK-049 | 頼むボタンの依頼にタスクの行 ID と番号の印（押すたびに新しい番号。人の移しとチャットの入れ替えで消す）を付け、送る直前に行 ID・番号か状態（実装後レビューは実装場所も）が合わない依頼（取り込み直す前の行・前の印も）は送信待ちから外して知らせる。送信待ちから消すと作業を頼まれたチャットを空にする（回は送るとき） | tasks | T:routes.requests,routes.reviewQueue,routes.queueGate,queueGate,start.inChat,queueOps,M |
| TSK-067 | 設計: ［設計を頼む］で設計中、AI が書き終えると設計確認（「設計/設計.md」 と、番号の印を付けた仕様書。枠から両方を開く）、［実行する］で実装へ。設計中を指定し直した AI のチャットが作業を引き継ぐ | tasks | T:tasks/promptRules,tasks/names,fileTreeModel,aiTextTables,routes.design,tools.locks,workerEdits,routes.stoppedWork,backup,migrations.v47,M |
| TSK-068 | 「次にやること」の枠: 何の作業か（すること）・いまの様子のバッジ・進み・次へ進めるボタン（全部済むと次の状態へ）を 1 か所に出し、下へ流すと 1 行に縮む | tasks | T:nextActionModel,taskNoticesModel,tasks/flow,aiText,tools.findings,M |
