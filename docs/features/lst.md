# LST 一覧と画面の構成

受け入れの一覧のうち、この頭の分。列・確かめ方の書き方と前提は `docs/features.md`。

## サイドバー・要対応とビュー
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-001 | サイドバーを開閉し、幅を変える | sidebar | M |
| LST-002 | 作成先のチップ付きの新しいチャット | sidebar | M |
| LST-003 | プロジェクトを縦並び・スライドで並べる | sidebar | E:sidebar-slide-back,M |
| LST-004 | スワイプ・丸・キーでプロジェクトを切り替える | sidebar | M |
| LST-005 | プロジェクトの並び順を選びドラッグで並べ替える（グループの境をまたぐと所属も変わる。失敗したら知らせて、元のまま） | sidebar | T:projectDropPlan,projectOrder,E:project-reorder-pins,M |
| LST-108 | プロジェクトをグループの見出しごとに並べ、畳む・見出しを並べ替える（スライドは丸の間に線） | sidebar | T:navSectionsModel,projects/core/groups/routes,M |
| LST-006 | プロジェクトのカードで開閉し状態で絞る（閉じたまとまりにも数） | sidebar | T:familyCounts,E:sidebar-common-only-fold,M |
| LST-007 | チャットを名前と中身で探す | sidebar | E:sidebar-closed-current,M |
| LST-008 | チャットのまとめ方と並び順を選ぶ（手での並べ替えに失敗したら知らせて、元のまま） | chatList | T:bucketOrderModel,pageBucketsModel,chatOrder,E:sidebar-child-row-drop,sidebar-drop-marks,M |
| LST-009 | 行の 1 行 / 2 行・見出しの色を選ぶ | sidebar | M |
| LST-010 | チャットの行で開き状態と経過時間を見る | sidebar | M |
| LST-011 | アーカイブ済みを出す・ドラッグでアーカイブ | sidebar | E:sidebar-drop-one-of-two,sidebar-drop-marks,M |
| LST-084 | 上部 3 行の表示（右クリック・設定）。全行を隠すと区切り線も消え、検索は ⌘K でも開く | sidebar | T:allViewRowsModel,router,M |
| LST-012 | 要対応のチャットを上にまとめて出す | sidebar | T:navLayoutModel,E:sidebar-next-chat,M |
| LST-107 | 30 日動いていないチャットを、残り 7 日から左上の「もうすぐ消えるチャット」に出す。アーカイブしていないチャットは確かめてから、アーカイブしたチャットは行が見えていた日を 7 日数えてからゴミ箱へ。固定・作業中・送信待ち・終わっていないタスクのチャットは対象外。「あと 30 日残す」で数え直す | chatExpiry | T:chatExpiry/core/plan,chatExpiry/core/routes,M |
| LST-013 | ビューのタブで見え方を切り替える | sidebar | M |
| LST-014 | 見え方を調整してビューに保存する | sidebar | T:viewFields,namedViews,useNamedViews,useSidebarViews,E:sidebar-view-settings,M |

## グループ・チャットの操作
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-015 | チャットのグループを作る・名前を変える・消す（失敗は知らせる） | groups | T:groupDialogs,useGroupActions,useGroupCreate,sidebarGroupHeads,E:group-failure-notice,M |
| LST-016 | チャットのグループと No Chat Group を並べ替える（失敗したら知らせて、元のまま） | groups | T:groups/groups,groupOrder,saveGroupOrder,settleUngroupedSpot,groupDrop,tabClusters,E:group-reorder |
| LST-017 | チャットをドラッグでチャットのグループへ移す（複数も。空の No Chat Group は運ぶ間だけ出る。ほかのウィンドウからも運べ、落とせなければ理由を知らせる。ボードのタスクのレーンの中なら、つなげたものだけ移す） | groups | T:groups/groups,groupDrop,dropActions,dropTargetModel,useDropReceiver,useTaskLaneDrop,E:sidebar-drag,drop-marks-move,sidebar-to-board-drop,tab-drop-clusters,other-window-drop,drag-source-moves |
| LST-018 | チャットのグループを選んで新しいチャットを始める（ボードのレーンの中なら、その作業場所・タスクで） | groups | T:NewChatItem,useGroupActions,GroupColumnHead,openTargets,E:new-chat-place,M |
| LST-019 | 右クリックで同じ場所に新しいチャット | chat | T:NewChatItem,E:new-chat-place,M |
| LST-020 | チャットの名前をその場で変える | chat | E:sidebar-rename-focus,sidebar-twice-marks,M |
| LST-021 | チャットの名前を自動で付ける | chat | M |
| LST-022 | 既読 / 未読（見出しでまとめて）・固定・セッション ID のコピー | chatList | T:bulkSeenModel,readToggle,E:sidebar-read-focus,M |
| LST-023 | チャットのグループを変える（新しいグループも） | chatList | M |
| LST-024 | チャットを別のプロジェクトへ移す（子チャットごと。全員が移るか、1 件も移らないか。グループへ落とせば、そのグループに入れる。アーカイブしたプロジェクトへは移せない） | chat | T:routes.workplaceProject,moveToProject,dropPlan,chatActions,moveProjectModel,E:sidebar-drop-marks,M |
| LST-025 | アーカイブ・戻す・削除（確かめる・省ける。固定も外す。固定か予約は省かない） | chat | T:chatActions,routes.chatUpdate,routes.trashChats,reservationCleanup,M |
| LST-026 | 右・下に分けて開く | chatList | E:pane-split,M |
| LST-027 | いくつも選んでまとめて操作する（済んだものだけが選択から外れる。やめた・断られたものは、選んだまま残る） | chatList | T:rowOrderModel,board/ui/boardModel,selectionActions,E:selection-bar,sidebar-range,sidebar-row-order,sidebar-twice-range,sidebar-range-redraw,board-range,board-card-order |

## 状態と未読・下書き
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-028 | 作業中・回答待ち・未読・失敗の印（失敗は手当てまで残す） | chat | T:state,stateOrder,M |
| LST-029 | いまの作業を短い文で出す | chat | M |
| LST-030 | 返答・完了・失敗で未読にする | chat | M |
| LST-032 | 送る前のチャットを下書きとして並べる（別ウィンドウの ⇧⌘A には、そのウィンドウのものとメインのウィンドウのもの） | chatPanel | T:useDraftSelected,taskBuckets,DraftCards,draftWindows,M |
| LST-033 | 下書きの名前・固定・グループ・プロジェクトを変える（名前は空にすると外れ、グループは消えると外れる） | chatPanel | T:draftGroups,DraftMenuItems,DraftRows,M |

## ボード
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-034 | 全プロジェクトのボードを見る | board | M |
| LST-035 | プロジェクトのボードをカンバンで見る | board | M |
| LST-036 | ボード・リスト・フィードを切り替える | board | E:board-view |
| LST-037 | 列の分け方（状態・グループ）を選ぶ | board | M |
| LST-038 | レーンに分ける | board | T:BoardLane,E:board-drop-one-of-two,M |
| LST-109 | 全プロジェクトのボードのプロジェクトのレーンを、プロジェクトのグループの見出しで区切る（見出しで畳む・レーンのドラッグで並べ替えとグループの移動。並びと行き先はサイドバーと同じ） | board,projects | T:board/ui/boardModel,projectDropPlan,E:project-reorder-pins,M |
| LST-039 | カードに出す項目を選ぶ | board | M |
| LST-040 | 並び順を選ぶ | board | T:chatSort,urgency,M |
| LST-041 | 見え方をビューに保存する | board | T:savedViews,namedViews,useNamedViews,useSavedViews,M |
| LST-042 | 名前・アーカイブ・作業場所で絞り込む（名前と作業場所はボードごと） | board | T:worktreeFilter,boardPicks,E:board-own-filters,M |
| LST-043 | 既読をまとめてアーカイブする（いつも確かめ、断られたものを知らせる） | board | T:ArchiveAllButton,M |
| LST-044 | カードを開く・名前を変える・右クリック | board | T:selectionModel,M |

## 欄とパネル・タブ
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-047 | ツールパネルを上下左右に置く（狭いと下・別ウィンドウも同じ辺） | projects | T:toolPanelLayoutModel,M |
| LST-048 | 下のパネル（ターミナル） | terminal | M |
| LST-049 | 右上のボタンで欄を開閉する | app | M |
| LST-050 | 欄を全体表示しても上の行にプロジェクトの見出しを出す | 土台:ui | M |
| LST-051 | チャットのタブをサイドバーと連動させる | chatPanel | T:linkedTabs |
| LST-052 | 新しいタブ（チャット・ブラウザ・ターミナル） | panel | M |
| LST-053 | タブの ✕ で閉じ方を選ぶ | chat | M |
| LST-054 | タブの右クリック・名前の変更 | panel | T:useTabRename,chatTabKinds,M |
| LST-055 | 「表示」のメニューでタブの見せ方を選ぶ | panel | M |
| LST-056 | タブをグループ別・作業場所別・タスク別にまとめる | chatPanel | T:tabClusters,tabPlacement,clusterTabDrop,M |
| LST-057 | まとまりのチップから一覧・畳む・隠す（数に子チャットも） | chatPanel | T:familyCounts,tabClusters,M |
| LST-058 | ペインに分けて並べる | panel | E:pane-split |
| LST-085 | ⌘} ⌘{ で隣のタブへ・⇧⌘T で閉じたタブを開き直す | panel | T:closedTabs,M |

## 右の欄と別ウィンドウ・探す・移る
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-059 | チャットの右の欄にタブを開く | chatPanel | M |
| LST-060 | 右の欄のタブの中を探す | chatPanel | M |
| LST-061 | 右の欄のタブ（子チャット・サブエージェント・ノート）を別ウィンドウで開いて右の欄に戻し、ファイル・変更の別ウィンドウをツールパネルに戻す | app | M |
| LST-062 | 別ウィンドウから元のチャットへ足す | 土台:ui | M |
| LST-063 | タブを外へドラッグして別ウィンドウで開く | panel | T:tabDragOut |
| LST-064 | チャットのパネルのチャットを別ウィンドウ（タブの列つき）で開く。チャットのパネルから、そのチャットで開いたウィンドウがもうあれば、そこのタブで開く。「戻す」と全部のタブが、閉じると書きかけだけが、チャットのパネルに戻る | panel | T:tabTransfer,tabWindow,windowChats,draftWindows,popout,popoutKinds |
| LST-065 | ブラウザ・ターミナルのタブを別ウィンドウで開く（開いた別ウィンドウの中から、またタブを外へ出せる） | panel | T:popOutTab,M |
| LST-066 | 左のサイドバーを別ウィンドウで開く | 土台:ui | T:popoutNavigation,currentProjectModel |
| LST-067 | ⌘K でプロジェクト・チャット・ノートへ移る | palette | E:palette-open |
| LST-068 | ⌘K でチャット・ノートの文言を探す | palette | M |
| LST-086 | ⌘K で打った言葉との合い方の順に並べる（ひらがなとカタカナ・全角と半角を同じに・飛び飛びでも当てる・名前がぴったりなら先頭） | palette | T:nameMatch,arrangeModel |
| LST-087 | ⌘K のピルを仲間（名前・画面の中・中の文）ごとの行に分け、あとから増えたピルは覚えた ON / OFF を変えずに初めの値で足す | palette | T:pillModel |
| LST-088 | ⌘K で何も打たないときは最近開いたもの（全プロジェクト・いま見ているものを除く・5 件と「もっと見る」で 20 件・AI が開いたものに印）を出し、打ったときはよく・最近開いたものと、打った言葉と選んだ行の組を点数に足す。終了しても覚え、「最近開いたものをすべて消す」で初めに戻る | palette | T:recentModel,arrangeModel |
| LST-089 | ⌘K の行の右にキー・下に使えるキー・⌘↵ で別ウィンドウ・選んだ行のボタンと右クリック（キーを付ける・最近開いたものから消す）。枠はウィンドウに合わせ、⇧⌘A・全文検索・DB のテーブル・列を探すも同じ大きさ | palette | T:rowModel,M |
| LST-090 | ⌘K の画面の行（ツールバーのプロジェクトの画面を同じ並びで。何も打たないときは「このプロジェクトの画面」・読みと英語でも当てる・↵ は閉じずに開いてピントを移す。右のキーは押してその行の画面が開く・閉じるものだけ）と ⌘1〜⌘9 でツールバーの n 番目（ブラウザの中でも）。最近開いたものに画面・ボード・「全〇〇」も載せる | projects | T:toolBarViewsModel,idleModel,M |
| LST-091 | ⌘K の操作の行（どこで開いても同じ操作と、いま見ているチャット・欄に効く操作。後者は相手の名前を添え、相手がなければ出さない: 子チャットを作成・名前を変更・アーカイブ・右の欄の開閉・閉じたタブを開き直す。読みと英語でも当てる） | palette | T:commands,chatCommands,registry,M |
| LST-092 | ⌘K の設定の行（アプリの設定とツールバーのプロジェクトの設定の節と、その中の項目（節が自分で描く欄も全部）。読みと英語でも当て、項目の右に節の名前。↵ でその節を開き、項目はスクロールして光らせる。見せた節・項目は最近開いたものに載せる） | projects | T:settingsRowsModel,registry,points,M |
| LST-093 | ⌘K のタスクの行（全プロジェクトのタスクを、番号・名前と状態のバッジで。番号だけ・「0063_名前」でも当て、ツールバーのプロジェクトのものを先に、番号がぴったりなら先頭。↵ はツールパネル、⌘↵ は画面だけの別ウィンドウで開いて本体を変えない。開いたタスクは最近開いたものに載せる） | tasks | T:taskPaletteModel,arrangeModel,routes.index,M |
| LST-094 | ⌘K の定型文の行（見ているチャットのプロジェクトの定型文を、⌘K を開いたときのキャレットの位置に入れる。チャットを見ていなければ出さない）と、チャットをブランチ名・グループ名でも当てる | snippets | T:chatPaletteModel,arrangeModel,M |
| LST-095 | ⌘K の画面の中のもの（2 文字から、名前の行の下に種類ごとの見出しと探している作業場所のチップ・3 件・「もっと見る」で 20 件・「すべて表示」で全部（スクロールで続き）。↵ はその作業場所に切り替えてその 1 件を開き、⌘↵ は画面だけの別ウィンドウで同じに。⌘K から開いたものは開いた作業場所と最近開いたものに載せる。ファイルはツールパネルの作業場所の一覧から） | files | T:sectionModel,filePaletteModel,toolViewSearchModel,M |
| LST-096 | ⌘K のコミットとブランチ（コミットは履歴と同じ範囲をメッセージとハッシュで、⌘K と同じ照合で当てる。ブランチはツールパネルの作業場所のもの。↵ は「履歴」でそのコミット・ブランチの行を選ぶ（checkout しない）） | git | T:routes.gitCommitSearch,gitPaletteModel,refGroups,M |
| LST-097 | ⌘K の DB のテーブルと接続（この Mac のアプリの中だけ。テーブル・ビューはつないでいる接続の、ツールパネルの DB の木で開いている場所（なければ既定の DB・スキーマ）から読み、⌘K からはつなぎに行かない。接続はつないでいないものも出す。↵ は「DB」でその接続を選び・そのテーブルのタブを開く。DB で見ている表のタブとその接続は最近開いたものから除く） | database | T:dbPaletteModel,M |
| LST-098 | AI のツールが開いたファイル・差分・コミット・SQL の接続も、頼んだチャットの作業場所で「AI が開いた」の印を付けて最近開いたものに載せる（共通のチャットのものは載せない）。差分は「〇〇 の変更」の行で、↵ は「変更」でそのファイルを選ぶ | chat | T:filePaletteModel,gitPaletteModel,dbPaletteModel,M |
| LST-099 | ⌘K のコンテナ（この Mac のアプリの中だけ。ツールバーのプロジェクトの「Docker」の compose のサービスを組の名前・イメージでも当て、ワークツリーの compose には作業場所のチップ。↵ は「Docker」でそのサービスの行までスクロールして光らせる（ログ・操作は開かない）） | docker | T:dockerPaletteModel,M |
| LST-100 | ⌘K のゴミ箱の中身（初めは OFF。ツールバーのプロジェクトのゴミ箱の行。↵ は「ゴミ箱」でその行までスクロールして光らせる（戻すのは利用者）。もう戻した・消えたものは出さない） | projects | T:trashPaletteModel,M |
| LST-101 | ⌘K のブラウザのタブ（ツールバーのプロジェクトのツールパネルとブラウザの別ウィンドウのタブを題名とアドレスで当て、右にある所。↵ はそのタブのある所で前に出し、⌘↵ は新しいウィンドウへ移す。AI の browser_open で開いたタブも最近開いたものに載せ、閉じたタブは出さない） | browser | T:browserPaletteModel,M |
| LST-102 | ⌘K のターミナル（この Mac のアプリの中だけ。ツールバーのプロジェクトの下のパネルのタブとターミナルの別ウィンドウをタブの名前で当て、右にある所とフォルダかコマンド。↵ は下のパネルならその画面へ移ってタブを出し、別ウィンドウなら前に出す。⌘↵ は下のパネルのタブを別ウィンドウへ移す） | terminal | T:terminalPaletteModel,M |
| LST-103 | ⌘K の PR・Issue・CI の実行（初めは OFF。前に読んだものからすぐ出し、打つのが止まってから GitHub の検索の行を下に足して、選んでいる行は変えない。聞けなければ前に読んだものだけ。続きは検索の 1,000 件・新しい 1,000 件の実行まで。↵ は「GitHub」「CI」でその 1 件を開く） | github | T:routes.palette,githubPaletteModel,M |
| LST-104 | 別ウィンドウの ⌘K・⇧⌘A・全文検索はその上に開き、中身のプロジェクトと作業場所で探す（↵ は本体かツールバーのアイコンと同じ所・⌘↵ は新しい別ウィンドウで本体を動かさない。操作の行はそのウィンドウでキーを押したときと同じで、効かないものは出さない） | palette | T:windowPlaceModel,commands,M |
| LST-105 | AI の search_kickoff でツールパネルの画面・設定の欄と項目・ゴミ箱の中身・コンテナを ⌘K と同じ照合で探し、open_tool_view・open_settings で画面（その 1 件も）・設定を開く（聞かない。見せない DB の接続・ノートは出さず断る。開いたものは AI の印で最近開いたものに） | palette | T:aiSearch,tools,paletteItems,registry,M |
| LST-069 | やり取りを全文検索する | palette | M |
| LST-070 | ⇧⌘A・状態ごとの一覧をまとめない・プロジェクト別・タスク別に並べる（上の行の切り替えと設定の欄で同じ値） | chatList | T:activeChatsView,activeChatGroups |
| LST-106 | 状態ごとの一覧の行にタスクのチップ（押すとタスクを開く）。未読だけのときは並ぶ未読をまとめて既読にする（子孫はたどらない） | chatList | T:activeChatsView,M |
| LST-071 | 前に見た画面・チャットへ戻る・進む | 土台:ui | M |
| LST-072 | ⌘F・⇧⌘F・⌘L で探す・ピントを移す | app | E:board-find |
| LST-073 | ドラッグ中に欄の端でスクロールする | 土台:ui | M |
| LST-110 | 重ねて開いたもの（⌘K などのダイアログ・メニュー・ポップオーバーと、その中の名前・検索語の欄）・右の欄（ピントが中にあるとき）・選んだものは、Esc 1 回につき 1 つだけ、内側・上から順に閉じる（始めている間のポップオーバーは閉じず、後ろの画面を触っていればそこが受ける） | 土台:ui | T:overlays,panelCloseKey,useQueueSelection,E:esc-one-at-a-time |
| LST-111 | ダイアログを開いたまま画面が隠れる（チャット・DB のタブを替える・ツールパネル・下のパネルを閉じる）と、そのダイアログも引っ込んで後ろの画面に触れ、戻ると書きかけのまま出てピントも元の欄に戻る（メニュー・ポップオーバーは閉じる。残って ⌘W・Esc を横取りしない）。DB の接続・新しい issue などの書きかけは、ほかのプロジェクトへ移っても残る（DB の接続は題名に元の名前）。中に開いたダイアログを閉じても、外側は開いたまま（ポップオーバーから開いた確かめを押しても、ポップオーバーは残る。ポートの「止める」の結果が見える） | 土台:ui | T:overlays,openDialog,E:dialog-hidden-page,popover-confirm,M |
| LST-112 | 重ねて開いたものの中で押したキーは、それを描いた欄に効かない（画像を大きく見て Esc を押しても、作業中の AI が止まらず、書き直しの欄が閉じず、質問のカードの答えが替わらない。⌘S など ⌘ の付いたその場所のキーは、ポップオーバーの中からでも効く） | 土台:ui | T:matchKeyOf,E:image-viewer-keys,M |
| LST-113 | ダイアログを開いている間は、後ろの画面を動かすキー（⌘N・⌘1〜9・⌘[・⌘F・⌃Tab など。アプリのメニューも）が効かない。上に重ねて開くもの（⌘K・⇧⌘A・設定）・⌘R・すべて保存は効く。画像を大きく見ている上に ⌘K を重ねたら、← → と ⌘+ は画像に効かない | 土台:ui | T:runCommands,keySequences,overlays,registry,E:dialog-background-keys,image-viewer-keys,M |
| LST-114 | ⌘K・⇧⌘A・全文検索・DB のテーブル・列を探すで選ぶ、Mac の通知・メニューバー・別ウィンドウから本体の画面を開くと、上に重ねて開いているもの（設定・大きく見た画像・ポップオーバー）が閉じて、替わった画面が見える（書きかけを持つダイアログと、その下は残す。文を入力するダイアログ（コミットの文・取消の理由・DB の接続など）は、書いてあれば残し、書いていなければ閉じる。別ウィンドウで開く・設定など上に重ねて開くものでは、どれも閉じない） | 土台:ui | T:overlays,rowModel,E:dialog-background-keys,M |

## ツールパネル
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-074 | ツールバーで中身を替える | projects | M |
| LST-075 | 開いた中身のアイコンを押し直すか、広げるボタンの右の閉じるボタンを押してツールパネルを閉じる（閉じるボタンからは、同じ中身のアイコンへピントを移す） | projects | M |
| LST-076 | ツールバーをドラッグで並べ替える | projects | T:toolBarOrder |
| LST-077 | 見ていた中身と中身ごとに開いた・選んだものをプロジェクトごとに覚える | projects | M |
| LST-078 | ファイル・検索・変更・履歴がチャットの作業場所に付く（タブは作業場所ごと） | projects | M |
| LST-079 | ツールパネルを別ウィンドウへ移し元のツールバーで中身を替える | projects | M |
| LST-080 | ほかから開く画面・ファイル・ノートはツールパネルで開く（別ウィンドウならそこ） | projects | M |
| LST-081 | チャットの右の欄の「＋ ▾」は新しい子チャット・子チャット・サブエージェント・ノート（メインのウィンドウと別ウィンドウで同じ。プロジェクトの画面はツールパネル） | chatPanel | M |
| LST-082 | ツールバーの「変更」に変更のあるファイルの数 | projects | M |
| LST-083 | ツールバーの ⌘クリック・右クリックで別ウィンドウ | projects | M |
