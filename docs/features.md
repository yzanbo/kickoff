# Kickoff 機能の一覧

作ってある機能の受け入れの一覧。最後に確かめたコミット: 98d53ceb
列: 持ち主はフォルダ名（`土台:core|ui|desktop|shared`・組み立て `app`・スマホ `mobile`・`道具`）、確かめ方は `T:<テスト名>`（同名はパスの後ろも: `codex/provider`）/ `E:<通しの確かめ>` / `M`（手で見る）。（一部）は作りかけ。

## 前提
- Kickoff は Mac（Apple Silicon）の Electron アプリ。利用者はアプリの開発者で、作るアプリの種類・技術・デプロイ先は限らない。
- チャットが中心: 作業場所・グループ・状態で分けたチャットを並べ AI と並行して進める。作業中・回答待ちがすぐ分かり、チャット・作業場所・差分・PR が 1 か所でつながる。
- 関門（確定のボタンで次へ進む）は設けない。AI の役割と権限はどのチャットも同じで、承認の仕方は権限モードで選ぶ。
- 要件などの文書・デプロイの手順はリポジトリ（`docs/` など）に置き、Kickoff の DB に持たない。
- AI はチャットごとに選ぶ（Claude Code・Codex・Gemini・GitHub Copilot・Cursor）。既定は各 CLI のログイン（サブスク）で、API キーも選べる。
- 外出中はスマホで承認・質問に答え、進み具合を見て次の指示を出す。

## PRJ プロジェクト

### 作る・取り込む・プロジェクトの画面・整理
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
| PRJ-011 | タグを付け外し・名前変更・削除する | projects | M |
| PRJ-012 | タグでプロジェクトを絞り込む | sidebar | M |

### プロジェクトの設定
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-013 | 名前・色・ノートのフォルダを変える | projects | M |
| PRJ-014 | プロジェクトのフォルダを変える | projects | M |
| PRJ-015 | git の管理を始める | projects | M |
| PRJ-016 | 参照資料（AI が読むフォルダ・ファイル）を足す | projects | M |
| PRJ-017 | 使う AI と既定（モデルなど）を選ぶ | projects | M |
| PRJ-018 | GitHub のアカウント・連携先を選ぶ | projects | M |
| PRJ-019 | プロジェクトを削除する | projects | M |
| PRJ-028 | アイコンを頭文字・文字・画像から選び名前が切れたら隠す | projects | T:icon,iconCropModel,routes.icon,M |

### プロジェクトの信頼
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-029 | AI の設定の置き場があれば、チャットを開くと入力欄の上の信頼の確かめで聞き、見つけたフック・MCP を全文で見せる（スマホも） | projectTrust | T:projectTrust/scan,projectTrust/parse,projectTrust/found,projectTrust/confirm,M |
| PRJ-030 | 信頼していない・まだ聞いていないプロジェクトでは AI を始めず（会話を写すときも）、送った指示を送信待ちに留める（答えを待つなら回答待ち） | projectTrust | T:projectTrust/gate |
| PRJ-031 | 信頼のあとに増えた MCP だけ聞き直し、使わないにした MCP は Claude・Codex では止めて始める（agy は使えない） | projectTrust | T:projectTrust/found,projectTrust/gate,claude/projectMcps,codex/projectMcps |
| PRJ-032 | AI が作ったチャット・自動の送信は、まだ答えていない MCP を止めて始め、使うと答えたら Claude は作業中でも起動する | projectTrust | T:projectTrust/gate,claude/provider |
| PRJ-033 | 入力欄の上の MCP のピルとダイアログで、MCP ごとの様子と失敗の理由を見せ、つなぎ直す | projectTrust | T:projectTrust/mcpRows,projectTrust/mcpStatus,claude/mcpStatus,codex/mcpStatus,M |
| PRJ-034 | プロジェクトの設定の「信頼」で、信頼を取り消す・覚えた MCP の答えを変える・忘れる | projectTrust | T:trustSettingsModel,projectTrust/routes,M |
| PRJ-035 | 信頼するまでは、/ のコマンドを作業場所の設定を読ませずに聞く | projectTrust | T:projectTrust/routes,claude/provider |

### 共通のチャット
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| PRJ-022 | 一覧（サイドバー・全プロジェクト・⇧⌘A・Dock）の先頭に共通を出す | projects | T:order,dockBadge |
| PRJ-023 | 共通の画面のタブ・メニュー・設定を使えるものに絞る | projects | T:projectViews,routes.projects |
| PRJ-024 | 作成先のチップで選び直す・共通とプロジェクトの間で移す | chatPanel | T:projectTargets,routes.workplace |
| PRJ-025 | AI はノートを頼まれたときだけ使い、全プロジェクトを読む | chat | T:chat/prompts.snapshot,aiChatRead |
| PRJ-026 | ほかのプロジェクトへ書くなら設定に従って聞く（フォルダは不可） | chat | T:aiWritePolicy,writeScope |
| PRJ-027 | ターミナルをホームフォルダで開く | terminal | T:folder |

## LST 一覧と画面の構成

### サイドバー・要対応とビュー
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-001 | サイドバーを開閉し、幅を変える | sidebar | M |
| LST-002 | 作成先のチップ付きの新しいチャット | sidebar | M |
| LST-003 | プロジェクトを縦並び・スライドで並べる | sidebar | M |
| LST-004 | スワイプ・丸・キーでプロジェクトを切り替える | sidebar | M |
| LST-005 | プロジェクトの並び順を選びドラッグで並べ替える | sidebar | M |
| LST-006 | プロジェクトのカードで開閉し状態で絞る（閉じたまとまりにも数） | sidebar | T:familyCounts,M |
| LST-007 | チャットを名前と中身で探す | sidebar | M |
| LST-008 | チャットのまとめ方と並び順を選ぶ | chatList | M |
| LST-009 | 行の 1 行 / 2 行・見出しの色を選ぶ | sidebar | M |
| LST-010 | チャットの行で開き状態と経過時間を見る | sidebar | M |
| LST-011 | アーカイブ済みを出す・ドラッグでアーカイブ | sidebar | M |
| LST-084 | 上部 3 行の表示（右クリック・設定）。全行を隠すと区切り線も消え、検索は ⌘K でも開く | sidebar | T:allViewRowsModel,router,M |
| LST-012 | 要対応のチャットを上にまとめて出す | sidebar | M |
| LST-013 | ビューのタブで見え方を切り替える | sidebar | M |
| LST-014 | 見え方を調整してビューに保存する | sidebar | M |

### グループ・チャットの操作
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-015 | グループを作る・名前を変える・消す | groups | M |
| LST-016 | グループと No Group を並べ替える | groups | T:groups/groups |
| LST-017 | チャットをドラッグでグループへ移す（複数も） | groups | T:groups/groups,E:sidebar-drag |
| LST-018 | グループを選んで新しいチャットを始める | groups | M |
| LST-019 | 右クリックで同じ場所に新しいチャット | chat | M |
| LST-020 | チャットの名前をその場で変える | chat | M |
| LST-021 | チャットの名前を自動で付ける | chat | M |
| LST-022 | 既読 / 未読（見出しでまとめて）・固定・セッション ID のコピー | chatList | T:bulkSeenModel,M |
| LST-023 | グループを変える（新しいグループも） | chatList | M |
| LST-024 | チャットを別のプロジェクトへ移す | chat | M |
| LST-025 | アーカイブ・戻す・削除（確かめる・省ける） | chat | M |
| LST-026 | 右・下に分けて開く | chatList | M |
| LST-027 | いくつも選んでまとめて操作する | chatList | E:sidebar-range |

### 状態と未読・下書き
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-028 | 作業中・回答待ち・未読・失敗の印（失敗は手当てまで残す） | chat | T:state,stateOrder,M |
| LST-029 | いまの作業を短い文で出す | chat | M |
| LST-030 | 返答・完了・失敗で未読にする | chat | M |
| LST-031 | 終わったチャットを自動でアーカイブ | chat | M |
| LST-032 | 送る前のチャットを下書きとして並べる | chatPanel | M |
| LST-033 | 下書きの名前・固定・グループ・プロジェクトを変える | chatPanel | M |

### ボード
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-034 | 全プロジェクトのボードを見る | board | M |
| LST-035 | プロジェクトのボードをカンバンで見る | board | M |
| LST-036 | ボード・リスト・フィードを切り替える | board | E:board-view |
| LST-037 | 列の分け方（状態・グループ）を選ぶ | board | M |
| LST-038 | レーンに分ける | board | M |
| LST-039 | カードに出す項目を選ぶ | board | M |
| LST-040 | 並び順を選ぶ | board | M |
| LST-041 | 見え方をビューに保存する | board | M |
| LST-042 | 名前・アーカイブ・作業場所で絞り込む | board | M |
| LST-043 | 既読をまとめてアーカイブする | board | M |
| LST-044 | カードを開く・名前を変える・右クリック | board | M |

### 欄とパネル・タブ
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-047 | ツールパネルを上下左右に置く（狭いと下・別ウィンドウも同じ辺） | projects | T:toolPanelLayoutModel,M |
| LST-048 | 下のパネル（ターミナル） | terminal | M |
| LST-049 | 右上のボタンで欄を開閉する | app | M |
| LST-050 | 欄を全体表示しても上の行にプロジェクトの見出しを出す | 土台:ui | M |
| LST-051 | チャットのタブをサイドバーと連動させる | chatPanel | T:linkedTabs |
| LST-052 | 新しいタブ（チャット・ブラウザ・ターミナル） | panel | M |
| LST-053 | タブの ✕ で閉じ方を選ぶ | chat | M |
| LST-054 | タブの右クリック・名前の変更 | panel | M |
| LST-055 | 「表示」のメニューでタブの見せ方を選ぶ | panel | M |
| LST-056 | タブをグループ別・作業場所別にまとめる | chatPanel | M |
| LST-057 | まとまりのチップから一覧・畳む・隠す | chatPanel | M |
| LST-058 | ペインに分けて並べる | panel | E:pane-split |
| LST-085 | ⌘} ⌘{ で隣のタブへ・⇧⌘T で閉じたタブを開き直す | panel | T:closedTabs,M |

### 右の欄と別ウィンドウ・探す・移る
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-059 | チャットの右の欄にタブを開く | chatPanel | M |
| LST-060 | 右の欄のタブの中を探す | chatPanel | M |
| LST-061 | 右の欄のタブ（子チャット・サブエージェント・ノート）を別ウィンドウで開いて右の欄に戻し、ファイル・変更の別ウィンドウをツールパネルに戻す | app | M |
| LST-062 | 別ウィンドウから元のチャットへ足す | 土台:ui | M |
| LST-063 | タブを外へドラッグして別ウィンドウで開く | panel | T:tabDragOut |
| LST-064 | チャットのパネルのチャットを別ウィンドウ（タブの列つき）で開く | panel | T:tabTransfer |
| LST-065 | ブラウザ・ターミナルのタブを別ウィンドウで開く | panel | M |
| LST-066 | 左のサイドバーを別ウィンドウで開く | 土台:ui | T:popoutNavigation |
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

### ツールパネル
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| LST-074 | ツールバーで中身を替える | projects | M |
| LST-075 | 開いた中身のアイコンを押し直して閉じる（ツールバーは残る） | projects | M |
| LST-076 | ツールバーをドラッグで並べ替える | projects | T:toolBarOrder |
| LST-077 | 見ていた中身と中身ごとに開いた・選んだものをプロジェクトごとに覚える | projects | M |
| LST-078 | ファイル・検索・変更・履歴がチャットの作業場所に付く（タブは作業場所ごと） | projects | M |
| LST-079 | ツールパネルを別ウィンドウへ移し元のツールバーで中身を替える | projects | M |
| LST-080 | ほかから開く画面・ファイル・ノートはツールパネルで開く（別ウィンドウならそこ） | projects | M |
| LST-081 | チャットの右の欄の「＋ ▾」は新しい子チャット・子チャット・サブエージェント・ノート（メインのウィンドウと別ウィンドウで同じ。プロジェクトの画面はツールパネル） | chatPanel | M |
| LST-082 | ツールバーの「変更」に変更のあるファイルの数 | projects | M |
| LST-083 | ツールバーの ⌘クリック・右クリックで別ウィンドウ | projects | M |

## CHT チャットの画面

### 見出しと表示・流れ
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
| CHT-015 | 既読にする（一番下まで / ボタンで） | conversation | M |
| CHT-016 | 思考の行（考えた時間と中身） | conversation | M |
| CHT-017 | 作業の終わりの行（かかった時間・失敗） | conversation | M |
| CHT-018 | 発言へなめらかに移って強調する | conversation | M |
| CHT-019 | 自分の発言のたたみ・時刻・コピー | conversation | M |
| CHT-020 | 質問への回答・圧縮前後の指示のバッジ | conversation | M |
| CHT-021 | 費用・ターン数・コンテキスト量を記録する | chat | M |

### ツールの表示・作業中の様子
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

### 指示・検索・文の操作・動き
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

### 書式・図・数式・画像とリンク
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

## RUN 送る・実行する

### 送る・選択
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-001 | 指示を送ってすぐ動かす | chat | T:runner |
| RUN-002 | Enter で送る・書きかけとキャレットを残す | composer | M |
| RUN-003 | ↑↓ で前に送った発言を呼び出す | composer | M |
| RUN-004 | / でコマンド・@ でファイルの候補 | composer | M |
| RUN-005 | もう一度送る（同じ文と添付） | conversation | M |
| RUN-006 | 新しいチャットで作成先を選んで始める | chatPanel | M |
| RUN-007 | 選んだ文を新しいチャットで聞く | conversation | M |
| RUN-008 | モデル・推論の深さを選び、実際の値を出す | ai | M |
| RUN-009 | 権限モード・ファストモード（`providerCan`＋対応モデルのみ）を選び、外部更新へ開いたタブも追従する | ai | T:chatOptionsRules,models,M |
| RUN-066 | 計画の承認がない AI（Gemini）は計画モードの終わりに計画の文書と「この計画で進める」 | conversation | T:planReady |
| RUN-010 | チャットごとに AI を選ぶ | ai | T:providerChoice |
| RUN-011 | 途中で AI（Gemini も）を替えて会話を続ける（全会話を記録で渡す。確認は省ける） | providerSwitch | T:core/providerSwitch,ProviderSwitchChip |
| RUN-012 | AI を替えた区切りと返答ごとの担当 AI | providerSwitch | T:ProviderSwitchRecord |
| RUN-013 | AI ごとのセッションを持ち前の AI に戻したら続きから | chat | T:chatProviderSessions |
| RUN-014 | 引き継ぎに失敗したら元の指示を残して直す | providerSwitch | M |
| RUN-015 | その AI にない機能を理由付きで押せない形にする | ai | T:routes.providerAuth |
| RUN-064 | Gemini のモデル・深さ・/ のコマンドは agy の選択肢から。/compact の圧縮にも区切り。/usage は文脈を添えずに実行 | ai | T:acp/catalog,gemini/catalog,compact |

### 作業中・承認と質問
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

### 送信待ち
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
| RUN-035 | 再起動しても送信待ちを残す | chat | T:db/outbox |
| RUN-036 | 起動時に前回の終了で止まったチャットの再開を確かめる | queue | M |

### 圧縮と消去
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| RUN-037 | 会話を圧縮する | chat | T:runner |
| RUN-038 | 自動圧縮を始める使用率を選ぶ | compact | M |
| RUN-039 | 圧縮前指示・圧縮後指示を書く | compact | M |
| RUN-040 | 圧縮の前に圧縮前指示を送る（挟めない AI は理由を出す） | ai | T:preCompact,compactPromptKinds |
| RUN-041 | 圧縮のあとに圧縮後指示を先に送る | chat | T:runner |
| RUN-042 | 圧縮中に送った指示を預かってあとで送る | compact | M |
| RUN-043 | 圧縮中の行と圧縮の記録 | compact | M |
| RUN-044 | コンテキストを消去する | chat | T:runner |
| RUN-062 | 圧縮した長いチャットを直近の区切りだけの新しいセッションに移す（画面の会話は残る） | chat | M |

### 再接続と再開・巻き戻し・分岐・失敗の直し方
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

### AI への指示と環境・ほかの AI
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

## SUB サブエージェント・子チャット

### サブエージェント・子チャット・親に渡す
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| SUB-001 | カード（Gemini・Codex も思考・発言・ツール・報告・入れ子） | subagents | T:gemini/tools,gemini/subagents,codex/subagents,M |
| SUB-002 | 「サブエージェント n 件」のピルと一覧 | subagents | M |
| SUB-003 | 右の欄・別ウィンドウで見る | conversation | M |
| SUB-004 | 状態・入れ子・色で見分ける | subagents | T:subagentTree |
| SUB-005 | メインエージェント経由で伝える | subagents | M |
| SUB-006 | サブエージェントのことを子チャットで聞く | childChats | M |
| SUB-007 | 止まったサブエージェントを再開・やり直す | subagents | M |
| SUB-008 | 動きのないサブエージェントを止める | subagents | M |
| SUB-009 | 届かなかった報告を次の指示に添える | subagents | T:reports |
| SUB-010 | 裏で動いたものの終わりを 1 行で出す | subagents | M |
| SUB-011 | 選んだ文・発言を新しい子チャットで聞く | conversation | M |
| SUB-012 | 子チャットを作成する（右クリック・＋） | chatList | M |
| SUB-013 | 送信ボタンの右のボタンから新しい子チャットに送る | conversation | M |
| SUB-014 | 親の会話を引き継ぐか選ぶ | childChats | M |
| SUB-015 | 引き継いで開く（聞かずに作る） | childChats | M |
| SUB-016 | 親子の関係を AI に伝える | childChats | T:context |
| SUB-017 | 子チャットを流れの中・右の欄・別ウィンドウで開く | chat | M |
| SUB-018 | 系譜の行に親までの道筋と深さ | childChats | M |
| SUB-019 | 聞いた記録の下に子チャットのカード | conversation | T:childCardHosts,cardModel,runSpec |
| SUB-020 | 「子チャット n 件」のピル・一覧と回答待ちの知らせ | childChats | T:calls |
| SUB-021 | タブ・一覧に子チャットの印と深さのバッジ | childChats | M |
| SUB-022 | サイドバーの親の下に子チャット | sidebar | M |
| SUB-023 | 子孫ごとアーカイブ・移す・消す | chat | M |
| SUB-024 | 子チャットを親から外す（親なし・先祖の子に） | childChats | M |
| SUB-025 | 答え・まとめを親チャットに渡す | childChats | T:routes.childHandoff |
| SUB-028 | 出どころのチップと、渡したことの印 | childChats | M |

## ATT 添付・定型文・AI に渡す

### 添付・チャットに追加・AI に渡す・定型文
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| ATT-001 | ファイルを添付する（📎・ドロップ・貼り付け） | composer | M |
| ATT-002 | 画像の拡大・チップの右クリック | attachments | M |
| ATT-003 | ノート・「AI に渡す」のチップを開く | attachments | M |
| ATT-004 | 添付を 1 行にまとめて見せる | attachments | M |
| ATT-005 | ほかのチャットを参照して添える | composer | M |
| ATT-006 | 選んだ文を引用でチャット欄に足す | conversation | M |
| ATT-007 | 右の欄・別ウィンドウ・ツールパネルから足す（いま見ているチャット・ノートのチャット・新しいチャット） | composer | M |
| ATT-008 | 押した時点の中身をチップにして渡す | attachments | T:uploads |
| ATT-009 | 渡し先を選ぶ | attachments | M |
| ATT-010 | 定型文の列から定型文を入れる・すぐ送る | snippets | M |
| ATT-011 | 一覧から探して使う（取りやめ: 定型文の列と管理のダイアログ） | snippets | M |
| ATT-012 | 足す・直す・並べ替える・範囲を選ぶ | snippets | T:snippetScopes |
| ATT-013 | 定型文の列のピルをドラッグで並べ替える | snippets | M |

## VOI 音声入力

### マイク・音声モード・設定
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| VOI-001 | 話して入力欄に入れる | voice | M |
| VOI-002 | 録音中に送ると起こした文で送る | composer | M |
| VOI-003 | 失敗したら録った音声で起こし直す | voice | M |
| VOI-004 | 使うマイクと話す言語を選ぶ | voice | M |
| VOI-005 | 質問の「その他」・送信待ちの書き直しでも使う | voice | M |
| VOI-006 | 話し終えたら送る・入力欄に入れる | voice | M |
| VOI-007 | AI の返答を読み上げる | voice | M |
| VOI-008 | 読み上げに話しかけて止める | voice | M |
| VOI-009 | 新しいチャットから続ける | voice | T:voiceHandoff |
| VOI-010 | 音声入力をオン・オフする | voice | M |
| VOI-011 | 文字起こしの方法を選ぶ | voice | T:voice/routes |
| VOI-012 | whisper の準備とモデルを入れる | voice | T:voice/routes |
| VOI-013 | macOS の音声認識で起こす | voice | M |
| VOI-014 | OpenAI で起こす | voice | T:voice/routes |
| VOI-015 | 読み上げのこの Mac の声と速さを選ぶ | voice | M |

### 会議の録音（一部）
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| VOI-016 | 会議の録音の方法・言語・モデルを選び、録り始められるかを見る | meetingRecording | T:meetingRecording/routes |
| VOI-017 | 時刻付きで起こす（whisper は語ごと・macOS は時間の範囲） | voice | T:timed |
| VOI-018 | 録音中の終了（⌘Q は聞く・Mac の終了は保存・更新とシグナルは続く） | meetingRecording | T:recorderModel,M |
| VOI-019 | ノートの欄から会議の録音を始め、録る音を選ぶ（前回の音・モデルを落とす前のライセンスの案内） | meetingRecording | T:sourceModel,M |
| VOI-020 | 録音のノートの上の行（経過・止める・見るだけ・AI でまとめる） | meetingRecording | T:bannerModel,M |
| VOI-021 | 時刻のリンクで音声を鳴らし、鳴っている行に印を付ける | notes | T:noteAudioModel,M |
| VOI-022 | 話者に名前を付け、人数を入れて分け直す（macOS 15 以上） | meetingRecording | T:speakersModel,routes.recording |
| VOI-023 | 後からの書き込みを開いている編集と閉じている間の書きかけに当てる（⌘S・⌘Z とぶつからない） | meetingRecording | T:routes.recording,M |
| VOI-024 | ⌘K の「会議の録音を始める」（置き場所ごと）・「止める」とキー | meetingRecording | T:paletteModel |
| VOI-025 | メニューバーの「会議の録音を始める」（置き場所の入れ子のメニュー）と録音中の行 | meetingRecording | T:menuModel,places |
| VOI-026 | ほかのアプリの上でも効くキー（設定の欄とショートカットの一覧で変える） | meetingRecording | T:hotkeyModel,shortcutsModel |
| VOI-027 | 話者分離のライセンスの一覧 | meetingRecording | M |

## NOTE ノート

### ノートの画面・書く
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
| NOTE-012 | ほかで変わったノートを読み直す | notes | T:noteWatcher,notes/routes |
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

### ノートの AI・チャットとの行き来
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| NOTE-016 | どの種類のノートの横でも AI と話す | notes | T:routes.fileChat,M |
| NOTE-017 | ノートの下の入力欄から頼む | notes | M |
| NOTE-018 | AI でフォルダを整理する | notes | M |
| NOTE-019 | チャットの文をノートにする | notes | M |
| NOTE-020 | 既存のノートに足す・AI で組み込む | notes | T:noteAi,notes/routes |
| NOTE-021 | チャットからノートを開く | notes | M |
| NOTE-022 | 入力欄の上のピルからノートを使う | notes | M |
| NOTE-023 | ノートをチャットに追加する | notes | M |
| NOTE-024 | 選んだ文から新しいチャットを始める | notes | M |
| NOTE-025 | ノートを GitHub の issue にする | notes | M |
| NOTE-026 | 全プロジェクトのノートの文言を探す | notes | T:noteSearch,notes/routes |

### 共通のノート・AI に見せないノート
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

## TSK タスク

### 一覧とタスク候補・1 件の画面
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| TSK-001 | ツールパネルの「タスク」（ノートの「タスク/番号_名前」と DB の組。番号は使い回さない） | tasks | T:tasks/routes,tasks/names,M |
| TSK-002 | 「タスク候補」と「タスク」の大見出し（タスクは大グループの見出し（件数・畳める・タスクのあるものだけ。完了・取消ははじめ畳む）の下に、タスクのある状態の小見出しを流れの順（完了・取消は行を直に）。行に番号・進み・押されていない確かめのベル・取消の理由。候補の行はファイルのアイコン） | tasks | T:boardModel,flow,M |
| TSK-003 | 番号・名前・ステップ・メモ・取消の理由・候補名で探す | tasks | T:tasks/routes,search,M |
| TSK-004 | タスク候補・フォルダの行の「＋」と右クリックで入れる（空でも行を出す）・フォルダを作る・名前を変える・消す（中の候補ごとゴミ箱）。候補の完了・取消・戻す・ゴミ箱 | tasks | T:tasks/routes,routes.candidateFolders,boardModel,M |
| TSK-005 | 候補をタスク化する（次の番号のフォルダへ .md を移す） | tasks | T:tasks/routes,M |
| TSK-006 | ツールパネルで開いた 1 件を覚える（欄はファイル・GitHub・参考資料・チャット・ステップ・レビュー指摘・記録の順） | tasks | M |
| TSK-007 | 状態を移す（16 個・5 つの大グループ・誰の番の色。どこへでも移せ、人はメニュー・ドラッグで AI の番へ入れず、移しても消さない。メニューは流れの順に大グループの小見出しで区切り、いまの状態に ✓。完了は確認。取消理由は省ける・アーカイブ・ワークツリー削除。古い状態は割り当てて読む） | tasks | T:tasks/routes,routes.states,routes.reviews,tasks/routes.chats,taskStateModel,tasks/flow,legacyStates,migrations.v24,M |
| TSK-058 | ロック: 青の状態で作業を頼まれたチャットか子孫が作業中（回答待ちも）は、人の移し・［続ける］と外の AI の移し・作業の書き込みを断る（送信待ちにいまの依頼があれば「送信待ちから消すと移せます」） | tasks | T:tasks/lock,lockModel,workerModel,routes.locks,tools.locks,taskStateModel,stateDropModel,taskStartModel,M |
| TSK-059 | 止まった作業の取り消し: 作業を頼まれたチャットが替わる・人（どの道でも）か外の AI が青から移すと、前のチャットと子孫の止まった作業（通信・使用枠の待ち・確かめのカード・起動時の確かめ）を消す。頼まれる前に始まり、このタスクの青へ移した・作業の書き込みの印のない一続きの作業は残す（AI が作った子・孫は作ったほうに従う）。人が移したら前のチャット（作業を終えていても）と取り消した先の次の実行に一度「止まっているあいだに〇〇へ移しました」 | tasks | T:stoppedWorkModel,routes.stoppedWork,migrations.v32,tasks/requests |
| TSK-060 | 片付けの知らせ: AI が完了・取消にすると 1 件の画面に出す（ほかへ移すと消す）。人の完了と同じチェックで［片付ける］（つないだチャットの作業中は不可）・［完了にしない（〇〇に戻す）］（移す前か中断で戻った先。青へは AI のチャットか子孫の作業中は不可）・×。人の元に戻すはレビューの中断とこれだけ | tasks | T:cleanupModel,routes.cleanup,taskCleanupModel,migrations.v35,M |
| TSK-008 | ステップ（チェックと誰がいつ・直す・消す・並べ替え・足す（完了条件の上へ）・完了条件にする・全部済むと次の状態にするかの知らせ（仕様レビュー修正中は直す指摘）） | tasks | T:tasks/routes,routes.stepLists,taskNoticesModel,M |
| TSK-009 | 参考資料（ノート・タスク（ほかのプロジェクトも）・ファイル・URL・チャット。理由のメモ・押して開く・落として足す・ない先は見つからない） | tasks | T:tasks/routes,routes.refs,refModel,refDropModel,M |
| TSK-010 | フォルダの中を木で見て開く | tasks | T:fileTreeModel,M |
| TSK-011 | 記録（人か AI か・いつ・何が変わったか。タスク候補も） | tasks | T:tasks/routes,routes.candidates,taskEventModel,candidateRowModel,M |
| TSK-012 | 名前を変える・消す（フォルダはゴミ箱へ） | tasks | T:tasks/routes,M |
| TSK-013 | 外でフォルダ名を変えた・動かしても見つけ直す | tasks | T:folders,tasks/routes |
| TSK-014 | チャットをつなぐ・外す・つなぎ替える（🔗・サイドバーとボードの右クリック・AI がつないだ行。つなぎ替えは確かめ・両方に記録） | tasks | T:tasks/routes.chats,taskChatModel,M |
| TSK-015 | 子チャットはいちばん上の親のタスク（単独ではつなぐ・外すを断り画面に出さない）。フォルダの中のノートのチャットはファイルのチャット（外せない） | tasks | T:chatLinks,tasks/routes.chats,migrations.v33 |
| TSK-016 | 1 件の画面の「チャット」（直のものの下に子・ファイルのチャット・アーカイブを畳む。×・右クリックで外す） | tasks | T:taskChatModel,M |
| TSK-017 | 一覧の行の左端につながるチャットの最も強い状態の点（重ねると状態ごとの数。ない行も幅を空ける） | tasks | T:chatDotModel,M |
| TSK-018 | チャットをほかのプロジェクトへ移すと外して記録・タスクを消すとつながりだけ外れる | tasks | T:tasks/routes.chats |
| TSK-019 | タスクのチャット名に番号と状態のバッジ（長い状態の名前はどこでも同じに末尾を「…」にし全文は乗せた文。狭いと名前・バッジ・番号の順に省く。通知・メニューバー・ウィンドウの題・AI の一覧・スマホも。全体・共通は前にプロジェクト名） | chat | T:chatLabel,chatTask,menubarModel,chatTabModel,M |
| TSK-020 | 名前を変える欄は番号を前に固定し名前だけを直す | chat | M |
| TSK-021 | 名前の検索（サイドバー・ボード・⌘K・⌘⇧A）は番号でも当たる（0063・63） | chat | T:chatLabel,activeChatGroups |
| TSK-022 | 見出しの番号・状態のチップからツールパネルでタスクを開く | tasks | M |
| TSK-023 | AI がタスク・タスク候補（フォルダも）を聞かずに読む・変える（チェック済みのステップは変えない・状態はどこへでも・つなぐのは自分のチャットだけ・つなぎ替えと候補の完了・取消は確かめ）・指示にタスクと確かめの結果を添える | tasks | T:tasks/tools,tools.proposals,routes.candidateFolders,tasks/turnParts,aiText |
| TSK-024 | 確かめのカード（チャット・1 件の画面・タスク候補。スマホは行に押す場所の文だけ。前に出した状態・ステップの確かめは押せない「済み」） | tasks | T:proposalModel,routes.proposals,timeline,migrations.v34,M |
| TSK-025 | 頼む・直すボタンは押すと（送信待ちでも）移す先へ移す。チャット（実装後レビューは実装場所が同じ直結と `inherited` 子孫。仕様側は直結だけ。自動の再開待ちも出す）・作業場所（実装場所が不明なら選んで記録）・AI（モデル・推論の深さ・ファストモード）・頼む文を選ぶ。ステップ作成へ移すものは「ステップを書いたら止まる」 | tasks | T:routes.start,routes.startButtons,routes.implWorkplace,startButtons,taskStartModel,reviewTargetModel,taskChatAiModel,startTask,M |
| TSK-026 | ⚙ の「タスク」節（ブランチ名接頭辞・AI 編集可否。共通は非表示、と 6 つの頼み方・差し込み・既定復元） | tasks | T:tasks/prompts,routes.start,routes.branchSuggest,migrations.v28,M |
| TSK-027 | サイドバー・タブの列のまとめ方「タスク別」（タスクの一覧の順・タスクなしは下・完了・取消は初め閉じる） | chatList | T:taskBuckets,bucketTreeModel,M |
| TSK-028 | ボードの列「タスクの状態」（大グループの 5 列を流れの順・タスクなしは最後・落としても変わらない。全プロジェクトのボードも）とレーン「タスク」（プロジェクトのボード） | board | T:layout,taskBuckets,M |
| TSK-029 | タスクの見出し・レーン・タブのまとまりへチャットを落とすとつなぐ（つなぎ替えは確かめ・アーカイブ済みと子は除く。タスクなしは外す） | tasks | T:dropPlan,clusterTabDrop,chatDropModel,M |
| TSK-030 | ノートの一覧のタスクのフォルダと完了・取消のタスク候補に状態のバッジ | tasks | T:noteTaskModel,M |
| TSK-031 | 見つからないノートの番号付きのフォルダを同じ番号のタスクで探し直す（open_note・リンク・開いたノート） | tasks | T:relocate,tasks/tools,noteRelocateModel,M |
| TSK-032 | 取り込み待ち（DB にない番号付きのフォルダ。一覧の上）を行のボタンか［まとめて取り込む］で取り込む（印は状態へ・番号で始まる名前の親のないチャットをつなぐ・同じ番号は除く） | tasks | T:importing,routes.imports,pendingModel,boardModel,M |
| TSK-033 | 番号付きのフォルダと置き場はほかのプロジェクト・共通へ移さない（タスク候補は状態ごと運ぶ） | tasks | T:tasks/routes.transfer |
| TSK-035 | 仕様レビュー確認・実装後レビュー確認の 1 件の画面に、その側のいちばん新しい「仕様レビュー N.md」「実装後レビュー N.md」（古い「レビュー N.md」は実装後）を開く行 | tasks | T:fileTreeModel,tasks/names,M |
| TSK-036 | AI が人の番・完了・取消へ移した作業の完了の通知に「タスク 0095 を実装後レビュー待ちにしました」、ステップ作成で書いて止めたら「…のステップを書きました」（Mac だけ） | tasks | T:turnNotes,tasks/tools,notifications/routes |
| TSK-037 | ステップは実装 N・直し N のリスト（作った順・いまのリストだけ開く・進みはいまのリスト。ステップ作成へ入るとチェックのあるリストなら次を作り、実装中・修正中へ入ると確定して完了条件を補う） | tasks | T:tasks/steps,routes.stepLists,stepListModel,taskStepsModel,tasks/tools,backupSteps,migrations.v25,M |
| TSK-038 | 一覧の行の進みは状態で決まるもの（レビュー中は観点・仕様レビュー修正中は直す指摘・ほかはいまのリスト（実装・直しの作業中は同じ種類のときだけ）。仕様作成・仕様レビュー確認と修正済み・実装待ちは出さない）を数え、乗せた文で何かを言う。バーはレビュー中・修正中・実装中（一覧行下端・詳細はステップ/指摘見出し下。数維持） | tasks | T:tasks/steps,taskRowModel,routes.stepLists,routes.findings,M |
| TSK-039 | 一覧の行を状態の小見出し（完了・取消は大グループの見出し）へ落として移す（AI の番は薄く落とせない。完了・取消は確かめる。運ぶ間は全部の大グループと空の状態・たたんだ見出しを出し、小見出しのある大グループは開いて見せる） | tasks | T:stateDropModel,taskStateModel,M |
| TSK-040 | 1 件の画面の「＋」・一覧の行の右クリックの「新しいチャット」（入力欄が空のタブ。送ると最初の作業の前に直につなぐ・状態は移さない） | tasks | T:routes.start,newChatDrafts,M |
| TSK-041 | AI に頼んで作ったタスク（create_task。候補からも）にそのチャットをつなぐ（ほかのタスクにつながっていればつなぎ替えの確かめ。子チャットはつながない） | tasks | T:tools.proposals,tasks/tools |
| TSK-042 | 新しいワークツリーの接頭辞 8 候補＋なし・AI編集可否・左 1 プッシュ実効値表示と［AI に考えてもらう］［∨］詳細（モデル一覧 4 AI でモデル・推論の深さ・指示、Cursor は既定、プロジェクト既定保存） | tasks | T:routes.start,routes.branchSuggest,branches,branchSuggestModel,taskStartModel,M |
| TSK-043 | 候補・ファイル・参考資料のノートを資料のウィンドウにタブで開く（プロジェクトごとに 1 つ・本体より前・最後のタブを閉じると閉じる） | notes | T:docsWindowModel,M |
| TSK-044 | 中央のチャット・右の欄の子チャットを開いたとき、表示中のツールパネル（別ウィンドウも）の同一プロジェクトの別タスク詳細を紐づくタスクへ切り替える（一覧・閉じたパネル・手動選択は保つ。書きかけは 3 択で確認） | tasks | T:chatSelectionModel,taskFollowModel,stepDrafts,askQueue,M |
| TSK-052 | いま見えているチャット（中央・右の欄の子チャット。アーカイブ済みも）のタスクの行を一覧で灰色にする（一覧と同じプロジェクトだけ・候補の行は付けない・ツールパネルとその別ウィンドウと画面だけの別ウィンドウ） | tasks | T:highlightModel,knownChatHooks,childChatsRelay,M |
| TSK-053 | 灰色の行のある畳んだまとまり（大見出し・大グループの見出しも）を一時的に開く（覚えは変えず新しいチャットが見えるまで開いたまま・押して畳んだ見出しは開かない・運ぶ間は待つ・画面だけの別ウィンドウは開かない） | tasks | T:foldModel,M |
| TSK-054 | 灰色の行が増えた・新しい選択・一覧が見えたとき、隠れていればそこまでスクロール（開く動きのあと 1 回・運ぶ間は待つ・閉じたツールパネルと画面だけの別ウィンドウは動かさない） | tasks | T:scrollModel,M |
| TSK-045 | 「レビュー指摘」の欄にレビューごとの見出し（側・番号・状態・観点と指摘の数）・部分（コード・仕様）・観点（人は足す・直す・消す・チェック）・経緯・過去資料を出し、欄・回・リスト・行の開閉を独立保存 | tasks | T:tasks/reviews,db/reviews,taskFoldKeys,taskReviewsModel,taskStepsModel,migrations.v21,migrations.v26,M |
| TSK-055 | 回は側（仕様・実装後）ごと。AI が始めたとき（送った・レビュー中へ移した・観点や指摘を書いた）に始め、中断した回は見ていたもの（.md と Git）が同じなら続き・変われば閉じて新しい回。レビュー中は「終えて確認にする」（回が始まるまで不可）と「中断して戻す」だけ（AI はほかへは中断して戻してから）。AI は ☐ の観点だけ書き直し、new_review で新しい回 | tasks | T:reviewRoundModel,reviewSnapshot,routes.reviewRounds,routes.states,routes.reviewQueue,routes.startButtons,tasks/tools,tasks/flow,taskStateModel,stateDropModel,M |
| TSK-046 | 直すボタン（仕様修正開始 → 仕様レビュー修正中・実装後レビュー指摘を直す → 実装後レビュー修正ステップ作成。☑ が 0 件なら断る）。☑ の指摘だけ直し修正済みから再レビュー | tasks | T:routes.reviews,routes.startButtons,start.inChat,routes.imports,taskStartModel,taskReviewsModel,M |
| TSK-056 | 指摘は側（手動登録は大グループ）・部分（実装側。＋の欄で選ぶ・最初はコード）・チップ（AI に任せてよい・人の判断が要る。押して付け替え）を持つ。人の判断が要るものは問いと選択肢（おすすめ・最後の「直さない」はすぐ見送り。理由に答えた所を添える）に画面かチャット（`answer_finding`）で答える。見出しに「まだ答えていない 人の判断が要る N 件」、仕様側に「仕様レビュー」のバッジ。AI の見送りは頼まれたときだけ | tasks | T:tasks/findings,findingModel,routes.findings,tools.findings,taskReviewsModel,migrations.v27,M |
| TSK-057 | ☑ は未対応だけ: AI に任せてよい・＋で足した指摘は書くと付け、直し終えると外し、修正中の訂正で付け直す。再指摘は書いたときと同じ（見送りからは人の判断が要るで ☑ なし）、［未対応に戻す…］は付けて答えを消す。［すべてチェック］・`select_findings` は直す範囲だけ。修正の状態へ入るとき範囲の ☑ が 0 件なら付け（答えのない人の判断が要るは除く）、付けられなければ断る。進みは修正の記録。確認の知らせも範囲の未対応を数え、0 件なら「指摘なし」のバッジ | tasks | T:tasks/findings,routes.findings,tools.findings,routes.reviews,taskReviewsModel,taskNoticesModel,migrations.v27,M |
| TSK-047 | 「GitHub」欄で PR・Issue を複数紐づけ・解除（URL 正規化・重複防止・連携先でいま聞けたものはアプリ内、他は保存 URL・控え復元） | tasks | T:tasks/githubLinks,routes.githubLinks,taskGitHubModel,migrations.v22,M |
| TSK-050 | 「GitHub」欄の行に題名と、状態（GitHub と同じ名前・色）・PR のブランチ（元 → マージ先）を出す（欄が狭ければ状態・ブランチは次の行、リポジトリ名を省く。欄を開いた・ウィンドウに戻った・紐づけを変えたときに GitHub に聞く。聞けなければ最後に確認した状態か「状態を取れません」と理由） | tasks | T:githubStates,routes.githubLinks,taskGitHubModel,itemState,itemLookup,M |
| TSK-051 | AI が `edit_task` の `add_github`（URL か連携先の「#番号」）・`remove_github` で紐づけ・外し（作った PR・Issue は聞かずに、ほかは頼まれたときだけ）、`read_task`（理由つき・10 秒まで待つ）と送るたびの文脈（2 秒まで・取れなければ「状態を取れません」だけ）に紐づけの ID と状態を出す | tasks | T:tools.github,aiGitHubText,githubStates,mcpTools,M |
| TSK-048 | 実装場所の記録（DB・控え・古いタスクの補完）。実装側の頼むボタンとステップ作成を通った実装中・修正中への移しで上書きし、AI が直に入るときは確かめられる記録を残す（確かめられない記録はないのと同じ）。頼む先の行の［実装の作業場所をここにする］ | tasks | T:tasks/workplace,routes.start,routes.implWorkplace,routes.imports,tools.implWorkplace,migrations.v23 |
| TSK-049 | 頼むボタンの依頼に番号の印（押すたびに新しい番号。人の移しと作業を頼まれたチャットの入れ替えで消す）を付け、送る直前に番号か状態（実装後レビューは実装場所も）が合わない依頼は保留せず送信待ちから外して知らせる。いまの依頼を送信待ちから消すと作業を頼まれたチャットを空にする（回は送るとき） | tasks | T:routes.requests,routes.reviewQueue,routes.queueGate,queueGate,start.inChat,queueOps,M |

## CODE コードと Git

### ファイル・エディタと検索
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-001 | ファイルの木を見る | files | M |
| CODE-002 | 新しいファイル・フォルダを作る | files | T:fileMenuItems |
| CODE-003 | ファイル・フォルダの名前を変える | files | T:fileMenuItems |
| CODE-004 | ゴミ箱・パスのコピー・Finder で表示 | files | M |
| CODE-005 | いくつも選んでまとめて扱う | files | M |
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

### AI の設定
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-053 | ツールパネルの「AI の設定」に各 AI の管理者・このプロジェクト・すべてのプロジェクトの設定を表と実物から並べる（共通にも出す・Mac だけ） | aiConfig | T:aiConfig/core/scan,aiConfig/ui/aiConfigModel,M |
| CODE-054 | AI の設定を開いて保存する（形式の誤りを保存前に知らせる・CLI が書くファイルは変えた所だけ重ねる・いつ効くかを知らせる） | aiConfig | T:aiConfig/core/merge,aiConfig/core/routes,aiConfig/ui/validateSyntax,M |
| CODE-055 | すべてのプロジェクト・管理者の分の秘密の値を名前と値の形で伏せて出し、押したとき・カーソルがあるときだけ見せる（AI には伏せ字・コピーは本物） | aiConfig | T:shared/aiConfig/secrets,aiConfig/ui/secretMaskModel,codePick,M |
| CODE-056 | 保存と削除の前の中身を AI の読めない置き場に残し（20 件・30 日・初めの中身）、違いを見て戻せる（このプロジェクトの削除はゴミ箱・リンクはリンクだけ消す） | aiConfig | T:aiConfig/core/snapshots,aiConfig/core/routes,aiConfig/ui/aiConfigModel,M |
| CODE-057 | 外からの変更を見張って反映し、信頼の確かめ・AI のツール `open_ai_config` から AI の設定のタブで開く | aiConfig | T:aiConfig/core/routes,aiConfig/ui/viewDescriber,trustFileOpener,M |

### 変更とコミット・変更の別ウィンドウ
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-017 | 変更の一覧と差分を見る | git | E:open-diff |
| CODE-018 | ステージ・取り消し・元に戻す | git | T:routes.git |
| CODE-019 | コミットを作る | git | M |
| CODE-020 | 修正・プッシュ・同期つきのコミット | git | M |
| CODE-021 | プル・プッシュ・フェッチ | git | M |
| CODE-022 | マージの衝突を解く | git | M |
| CODE-023 | 変更の別ウィンドウで全部の差分を並べて見る | git | M |
| CODE-024 | ツールパネル・別ウィンドウのファイルで開いて直す | files | M |
| CODE-026 | 差分・コードの選択をチャットに追加 | files | M |

### 履歴とブランチ・ワークツリー
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| CODE-027 | コミットの表・ブランチの線・ファイルの履歴 | git | M |
| CODE-028 | 手元とリモートのブランチをチップで分ける | git | M |
| CODE-029 | コミットの詳細・差分・中身を見る・比べる | git | T:routes.gitViews,M |
| CODE-030 | ブランチ・タグ・退避の一覧。ブランチを押すと先端のコミットまで読み込んで表の行を表示 | git | T:routes.gitViews,M |
| CODE-031 | 履歴のボタンの行から Git を操作 | git | M |
| CODE-032 | 開いた・ウィンドウに戻ったらリモートの最新を取る | git | T:repoLock,statusStore |
| CODE-033 | ブランチのチェックアウト | git | M |
| CODE-034 | ブランチ・タグを作る | git | M |
| CODE-035 | マージ・リベース | git | T:routes.gitBranches |
| CODE-036 | 追跡・改名・削除 | git | M |
| CODE-037 | 変更の退避・戻す・適用 | git | M |
| CODE-038 | コミット・ファイルの右クリック（複数選ぶ・最新のメッセージを直す・リセットで外れたらゴミ箱へ）・強制プッシュ | git | T:routes.gitCommits,routes.gitRewrite,routes.gitReset,commitMenuModel,commitSelectionModel |
| CODE-039 | ワークツリーを作る | 土台:core | M |
| CODE-040 | 新しいチャットの作業場所を選ぶ | 土台:ui | M |
| CODE-041 | 見る作業場所を切り替える | 土台:ui | M |
| CODE-042 | チャットに作業場所のチップ | 土台:ui | M |
| CODE-043 | ブランチの切り替え・コミット・プッシュで作業場所の一覧をすぐ取り直す | worktrees | T:headWatch |
| CODE-044 | 同じ作業場所の作業中を知らせる | chat | M |
| CODE-045 | ワークツリーから PR を作る | worktrees | M |
| CODE-046 | マージ後にワークツリーを片付ける | worktrees | M |
| CODE-047 | ワークツリーを消す（裏で後片付け） | worktrees | T:routes.worktreeTrash,routes.worktreeCleanup,removalToasts,leftoverNotice,M |
| CODE-048 | チャットの作業場所を途中で変える（本体⇄ワークツリー。続けられない AI は新しい会話に。確認は省ける） | workplaceMove | T:routes.workplace,moveWorkplace,M |
| CODE-052 | 全変更に作業場所の残り（変更・未プッシュ・消すと失う）を並べる | worktrees | T:routes.allChanges,allChangesModel |
| CODE-049 | ワークツリーごとにポートを分ける | worktrees | T:routes.worktreeEnv |
| CODE-050 | AI で実行環境を整える | worktrees | T:routes.worktreeEnv |
| CODE-051 | 消すとコンテナ・接続・ターミナルも消す | worktrees | T:routes.worktreeTerminals,M |

## TERM ターミナル・ブラウザ

### ターミナル・ブラウザ・外で開く
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| TERM-001 | 内蔵ターミナルを使う | terminal | E:terminal-open |
| TERM-002 | ターミナルの文をチャットに追加する | terminal | M |
| TERM-003 | 決まったコマンドを流すタブ | terminal | M |
| TERM-004 | 埋め込みブラウザでページを見る | browser | M |
| TERM-005 | 開発者ツールを開く | browser | M |
| TERM-006 | 拡張機能を入れる | browser | M |
| TERM-007 | 画面とコンソールを AI に渡す | browser | M |
| TERM-008 | 外のブラウザ・ターミナルで開く | panel | M |
| TERM-009 | Finder・VS Code で開く | 土台:desktop | M |
| TERM-010 | ターミナルを ⌘F で探す・閉じる前に動いているコマンドを聞く | terminal | T:confirmStop,M |
| TERM-011 | ブラウザのタブの ⌘L・⌘[ ⌘]・⌘T | browser | M |

## DB DB・Docker・ポート

### DB の接続・つなぎ方と守り・手順ノート
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| DB-001 | 接続を登録して試す | database | M |
| DB-002 | 共通の接続も写す・複製・消す | database | M |
| DB-003 | 接続する・切る | database | T:routes.databases |
| DB-004 | プロジェクトから接続を取り込む | database | T:routes.databases |
| DB-005 | ワークツリーの SQLite を開く | database | T:routes.databases |
| DB-006 | 接続の並びを変える（一部） | database | M |
| DB-068 | 全 DB に共通とプロジェクトの接続を並べて操作する | database | T:routes.commonDb,allDbModel |
| DB-007 | SSH トンネルを通す | database | T:routes.databases |
| DB-008 | つなぐ前に準備のコマンドを流す | database | T:routes.databases |
| DB-009 | 環境ごとの色と書き込みの守り | database | M |
| DB-010 | 読み取り専用の接続で一時的に書く | database | M |
| DB-011 | パスワードをキーチェーンで暗号化する | database | T:secrets,routes.databases |
| DB-063 | キーチェーンで開けないパスワードをその場で聞く | database | M |
| DB-064 | 準備のコマンドを確かめて流し次に確かめる日を出す | database | M |
| DB-012 | 接続の手順ノートを作る・開く | database | M |
| DB-013 | つながらないときの案内 | database | M |
| DB-014 | 直し方を手順ノートに足す | database | M |

### 木と探す・テーブル・SQL・ER 図・AI と DB
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| DB-015 | ツールパネル・DB だけの別ウィンドウ・全 DB で開く | database | M |
| DB-016 | 木で DB・テーブル・列をたどる | database | E:db-table |
| DB-017 | テーブルをピン留めする | database | T:dbPins |
| DB-018 | テーブル・列を名前で探す | database | M |
| DB-019 | データを見て並べ替える | database | E:db-table |
| DB-020 | 行を絞り込む | database | M |
| DB-021 | 外部キーで参照先の行へ移る | database | M |
| DB-022 | 行の詳細を縦に見る | database | M |
| DB-023 | 構造・DDL・関数の定義を見る | database | M |
| DB-024 | CSV・TSV・JSON で書き出す | database | M |
| DB-025 | 絞り込みのまま SQL のタブで開く | database | M |
| DB-026 | セルを直す・行を足す・消す | database | M |
| DB-027 | CSV を取り込んで行を足す | database | M |
| DB-028 | SQL を書いて流す | database | M |
| DB-029 | 文ごとの結果とメッセージを見る | database | M |
| DB-030 | トランザクションをコミット・取り消す | database | M |
| DB-031 | 流す接続を替える | database | M |
| DB-032 | SQL の履歴から入れ直す | database | M |
| DB-065 | SQL の中を探す・置き換える（⌘F） | database | M |
| DB-033 | AI に SQL を書いてもらう | database | T:sqlAssist,routes.databases |
| DB-034 | ER 図を見る | database | M |
| DB-035 | ER 図を絞る・位置を覚える | database | M |
| DB-036 | Mermaid・SVG・PNG で書き出す | database | M |
| DB-037 | テーブル・ER 図について AI に聞く | database | M |
| DB-038 | チャットの AI が DB を読む | database | T:aiTools |
| DB-039 | AI に見せるかを接続ごとに決める | database | M |
| DB-040 | AI の SQL を承認カードで確かめる | database | M |
| DB-041 | AI の大きな結果を CSV に書き出す | database | T:csvExport |
| DB-042 | AI の SQL をツールパネルの DB の SQL のタブで開く | database | M |
| DB-043 | 見せない DB に AI が直接つなぐのを断る | database | T:hiddenDb |
| DB-069 | 共通の接続は共通のチャットの AI だけが使う | database | T:aiTools,database/tools,hiddenDb |

### Docker・ログ・ポート
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| DB-044 | compose のサービスの一覧 | docker | M |
| DB-045 | 止まったエンジンを起こす | docker | M |
| DB-046 | まとめて起動・停止・再起動する | docker | T:docker/actions,docker/routes |
| DB-047 | 片付け・作り直して起動する | docker | M |
| DB-048 | サービスごとに起動・停止・再開 | docker | M |
| DB-049 | 失敗をターミナルで流し直す | docker | M |
| DB-050 | 公開ポートをブラウザで開く | docker | M |
| DB-051 | コンテナのシェルを開く | docker | T:dockerView |
| DB-052 | 同じ組の名前を知らせる | docker | T:listing,docker/routes |
| DB-053 | DB のサービスを DB で開く | docker | M |
| DB-054 | 別の作業場所の Docker を止める前に聞く | docker | T:dockerGuard |
| DB-066 | 全 Docker に Mac 全体・プロジェクト・アーカイブと共通の compose を並べる | docker | T:routes.allDocker,allDockerModel |
| DB-067 | Kickoff の外のコンテナを起動・停止・片付け、ログを AI に渡す | docker | T:overview,routes.allDocker |
| DB-055 | ログを時刻順にまとめる | docker | T:docker/routes |
| DB-056 | ログを絞る・探す | docker | M |
| DB-057 | ログを AI に渡す | docker | M |
| DB-058 | ポートを使うプロセスを見る | ports | M |
| DB-059 | プロセスを止める | ports | T:ports/service,ports/routes |
| DB-060 | ポートをブラウザで開く | ports | M |
| DB-061 | ポートを取り合う相手を止めて起動する | docker | T:portConflict,docker/routes |
| DB-062 | Docker の外のポート占有を知らせる | docker | M |

## GH GitHub・CI

### 連携・一覧・中身・AI に渡す
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| GH-001 | gh のアカウントで GitHub につなぐ | github | T:routes.github |
| GH-002 | issue・PR の一覧を見る | github | M |
| GH-003 | 状態・ラベル・担当などで絞る | github | M |
| GH-004 | 検索の文で絞る | github | T:searchQuery |
| GH-032 | 全 GitHub の自分に関わるもの（役割のバッジ）・失敗した実行・プロジェクトの欄 | github | T:routes.githubMine,allGitHubModel |
| GH-005 | issue の本文と会話を見る | github | M |
| GH-006 | PR の会話とマージできるかを見る | github | M |
| GH-007 | PR の変更を木と差分で見る | github | M |
| GH-008 | PR のチェックの成否を見る | github | M |
| GH-009 | 本文の画像・#番号のリンクを開く | github | T:githubLinks |
| GH-011 | issue・PR を AI に渡す | github | M |
| GH-012 | レビューコメントで直す | github | M |
| GH-013 | 本文の選んだ文をチャットに追加する | github | M |
| GH-014 | チャットと issue・PR を結び付ける | github | M |

### 書く・PR・CI
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| GH-015 | コメントする・閉じる・開き直す | github | T:routes.github |
| GH-016 | ラベルを付け替える | github | M |
| GH-017 | 新しい issue を作る | github | M |
| GH-018 | 行にコメントしてレビューを送る | github | M |
| GH-019 | スレッドに返信・解決する | github | M |
| GH-020 | プッシュして PR を作る | github | T:routes.pulls |
| GH-021 | PR をマージする | github | M |
| GH-022 | PR をチェックアウトする | github | M |
| GH-023 | マージ・クローズを知らせて片付ける（別ウィンドウ・スマホからも。消している間は「片付け中」） | github | T:prWatch,routes.worktreePrs,prNoticeHostModel,prNotice,github/prCleanup |
| GH-024 | GitHub Actions の実行の一覧 | github | M |
| GH-025 | ジョブとステップを見る | github | M |
| GH-026 | ジョブのログを読む | github | M |
| GH-027 | 失敗したジョブ・すべてをやり直す | github | T:routes.ci |
| GH-028 | 落ちた CI のログを AI に渡す | github | M |
| GH-029 | 落ちたブランチの作業場所で直す | github | M |
| GH-030 | PR のチェックから CI のログを開く | github | M |
| GH-031 | CI の失敗を Mac の通知で知らせる | github | T:routes.ci,notifications/routes |

## AIT AI の Kickoff 操作ツール

### チャット・開く
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| AIT-001 | AI がチャット（子・兄弟・親なし）を作って頼む（ワークツリーでも） | childChats | T:childChats/aiCreateChat |
| AIT-002 | チャットの名前・家系のチャットの固定・グループを変える・親から外す | chat | T:tools/aiChatEdit |
| AIT-003 | チャットをアーカイブする・消す | chat | M |
| AIT-004 | 家系のチャットに下書きを入れる | chat | T:chat/open |
| AIT-005 | チャットの一覧・会話・使用枠（チャットの AI か全部）を読む | chat | T:aiChatRead,ai/tools |
| AIT-006 | 利用者に知らせる | notifications | T:notifications/routes |
| AIT-007 | 利用者が見ているもの（「全」の画面も）を読む | userView | M |
| AIT-008 | AI がチャットの作業場所を移す | workplaceMove | M |
| AIT-009 | ノート・チャット・ファイル・差分・コミットを開く（ファイル・差分はツールパネル / 別ウィンドウ） | chat | T:chat/open |
| AIT-010 | ツールパネルの DB の SQL のタブに SQL を入れて開く | database | T:database/tools |

### プロジェクト・診断・つなぎ方・表示・図
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| AIT-011 | 定型文の欄を開く・ノートを動かす | snippets | T:snippets/tools,notes/tools |
| AIT-012 | ターミナルの出力を読む | terminal | T:aiTerminal |
| AIT-013 | 埋め込みブラウザを見る・操作する | browser | M |
| AIT-014 | ワークツリーを後始末する | worktrees | M |
| AIT-015 | OS の砂場の拒否ログを読む（限定の診断） | guard | T:sandboxDiagnostics |
| AIT-016 | どの AI からもつなげる MCP サーバーで出す | 土台:core | M |
| AIT-017 | ツールの呼び出しを文で見せる | chat | T:toolText |
| AIT-018 | 返答に図を描く・描き直す | visuals | T:visuals/aiVisual,shared/visuals/aiVisual |
| AIT-019 | いまのショートカットを読む | settings | T:shortcuts,routes.shortcuts |
| AIT-020 | AI の設定のファイルをツールパネルのタブで開く（`open_ai_config`・開くだけ） | aiConfig | T:aiConfig/core/routes |

## MOB スマホ連携

### つなぐ・端末・通知・Mac の常駐
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| MOB-001 | スマホからつなぐをオン・オフする | devices | M |
| MOB-002 | QR と番号でペアリングする | devices | T:devices/routes |
| MOB-003 | つなぐ頼みを Mac で確かめる | devices | M |
| MOB-004 | Tailscale Serve の始め方を案内する | devices | M |
| MOB-005 | Serve の URL をつなぐ先にする | devices | T:tailscale |
| MOB-006 | アプリと本体の版の違いを断る | 土台:shared | T:version |
| MOB-007 | つないだ端末の一覧を見る | devices | M |
| MOB-009 | 端末を取り消す | devices | T:devices/routes |
| MOB-010 | 端末に開く API を限る | 土台:core | M |
| MOB-013 | スマホにプッシュで知らせる | devices | T:push,notifications/routes |
| MOB-011 | ログイン時に起動する（ウィンドウも出す） | 土台:desktop | M |
| MOB-012 | 作業中は Mac を眠らせない | 土台:desktop | M |

### Android のアプリ・iPhone
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| MOB-014 | QR を読んで本体をつなぐ | mobile | M |
| MOB-015 | いくつもの本体を切り替える | mobile | M |
| MOB-016 | チャットの一覧（並びはボードと同じ急ぎの順・先頭は共通） | mobile | M |
| MOB-017 | チャットを読む（子チャットのカード） | mobile | T:childCards |
| MOB-018 | 送る・伝える・止める | mobile | M |
| MOB-019 | 承認・質問に答える | mobile | M |
| MOB-020 | 新しいチャットを始める（上のボタンは共通・作成先を選び直す） | mobile | M |
| MOB-021 | ターミナルを使う | mobile | M |
| MOB-022 | 裏から戻ったら抜けた分を取る | mobile | M |
| MOB-023 | APK を作って配る | mobile | M |
| MOB-024 | ノート・子チャット・添付を使う（一部） | 土台:core | M |
| MOB-025 | 実機で通して確かめる（一部） | mobile | M |
| MOB-027 | スマホで数式と図を描く | mobile | M |
| MOB-026 | iPhone のブラウザから使う（一部） | devices | T:devices/pairing |
| MOB-028 | PR の印から片付けのボトムシートを開く（1 回だけひとりでに開く・結果はプッシュ） | mobile | T:lib/prCleanup |
| MOB-029 | 入力欄の文を要約する | mobile | M |

## SET 設定・使用状況・通知

### 設定・ショートカット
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

### AI の接続・ステータスバーと使用枠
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

### 通知・診断・版と更新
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
| SET-029 | 設定とメニューの「Kickoff について」にバージョン・ビルド番号・短い SHA・手元ビルドか | updates | T:buildLabel |
| SET-030 | 署名した製品版だけ起動後と 1 時間ごとに更新を確かめ、裏で落として ⚙ とメニューバーに印 | updates | T:updater,updateModel |
| SET-031 | 更新の知らせに進み具合・［更新して開き直す］［このバージョンは飛ばす］・変わった点。作業中のチャットと録音を待つ | updates | T:updateNoticeModel,updateModel,M |
| SET-032 | メニューの「アップデートを確認…」（確認中は 0.5 秒以上・なければ「最新のバージョンです」） | updates | T:updater,M |
| SET-033 | 入れられなければ知らせでダウンロードのページへ導き、ビルドが変わった初回に HTTP キャッシュを消す | updates | T:updater,cacheReset |

## BASE 土台（保存・守り・OS）

### 起動と終了・保存・ゴミ箱
| ID | 機能 | 持ち主 | 確かめ方 |
|---|---|---|---|
| BASE-001 | 1 つだけ起動しウィンドウを閉じても残る | app | M |
| BASE-002 | 片付けてから終える | 土台:desktop | M |
| BASE-003 | 作業中のチャットがあれば終える前に確かめる | 土台:desktop | T:quitConfirm |
| BASE-004 | コアを別のプロセスで動かし落ちたら作り直す | 土台:desktop | M |
| BASE-005 | 起動直後に地の色と骨組みをすぐ描く | 道具 | M |
| BASE-006 | 起動の記録を残す | 土台:desktop | M |
| BASE-007 | 詰まりを見張り起動の時刻とメモリを記録する | 土台:desktop | M |
| BASE-008 | 製品版と開発版を分けて同時に動かす | 土台:core | M |
| BASE-009 | DB を版ごとに引き継ぐ | 土台:core | M |
| BASE-010 | ⇧⌘S で書きかけをすべて保存する | app | M |
| BASE-011 | DB を作り直したら ID 付きの表示の設定を捨てる | 土台:ui | T:prepareStorage |
| BASE-012 | 削除したチャットの会話記録をゴミ箱へ | chat | T:sessionCleanup |
| BASE-013 | 消したものを 3 日残し、元に戻す（Kickoff のゴミ箱） | trash | T:routes.trash |
| BASE-014 | ツールパネルの「ゴミ箱」で見て戻す | trash | E:trash-restore |
| BASE-015 | 消した直後の知らせから元に戻す | trash | M |
| BASE-016 | AI が消すときもゴミ箱へ（kickoff-trash） | trash | T:command,routes.trash |
| BASE-017 | ゴミ箱のプロジェクトを設定から戻す | trash | M |
| BASE-018 | アーカイブ済みの古いチャットをまとめてゴミ箱へ | chat | T:archiveCleanup |
| BASE-019 | どのチャットも使っていない会話記録を探してゴミ箱へ | chat | M |
| BASE-020 | 3 日を待たずに 1 件ずつ完全に消す | trash | M |
| BASE-021 | ゴミ箱をまとめて空にする | trash | M |
| BASE-053 | 巻き戻しなどで使われなくなった Kickoff が作った会話記録をゴミ箱へ | chat | M |

### 守り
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

### 通信・OS・性能・開発と配布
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
| BASE-045 | コアだけ動かしてブラウザで使う | app | M |
| BASE-046 | 開発版に製品版のデータを写す | 土台:core | T:devData |
| BASE-047 | 開発版を Kickoff Dev として見分ける | 道具 | M |
| BASE-048 | AI の CLI の新しい版・OpenAI 文字起こしモデルの停止日を知らせる | 道具 | M |
| BASE-049 | 確かめ用のスクリプト | 道具 | M |
| BASE-050 | テストを軽くする（Vitest・4 つのコマンド） | 道具 | M |
| BASE-051 | 表示の重さを測るスクリプト | 道具 | M |
| BASE-052 | コミット時・push 時に git のフックで確かめる | 道具 | M |

## NF 非機能
| ID | 要件 | 確かめ方 |
|---|---|---|
| NF-01 | ローカル完結: データは Mac（SQLite）に置く。外へ送るのは AI との通信と有効にした通知だけ | M |
| NF-02 | セキュリティ: 外からの接続にトークン。影響の大きい操作（デプロイ・リポジトリ外への書き込みなど）は承認制 | M |
| NF-03 | 使用量: サブスクの上限を意識する（API に換算した推定の費用を出す） | M |
| NF-04 | 拡張性: AI を足しやすくする。HTTP API はパソコン・スマホのブラウザ・アプリで共通 | M |
| NF-05 | 復旧性: アプリが落ちても止まった実行を続きから再開できる | M |
| NF-06 | 前提: アプリのリポジトリは利用者が GitHub に作り remote（origin）を付ける（Kickoff は作らない） | M |
| NF-07 | 前提: Mac に `claude`（Claude Code）と `gh`（GitHub CLI）が入り、ログインしてある | M |
| NF-08 | 埋め込みブラウザのページは信頼しない（Node.js を使わせない・専用のセッション・http(s) だけ） | M |
