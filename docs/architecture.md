# Kickoff の設計

書き方の決まりはルートの `AGENTS.md`、機能の地図と決まりは各 `AGENTS.md`、受け入れの一覧は `docs/features.md`、コマンドは `README.md`。

## 0. この文書の役目

- どの機能がどこにあり、どの向きに読んでよいかの地図。形の細部はコードの JSDoc とテストの名前に任せる。
- 語彙は画面の言葉とコードの名前の対応。コードの名前の実在と、機能の表の並びが `FEATURES` と同じかは `scripts/check-docs.mjs` が確かめる。

## 1. 構成

```
src/
  shared/          純粋（Node・DOM・React・Electron・npm のパッケージに依らない）。コア・画面・メイン・preload・スマホが読む
    foundation/    機能に依らない純粋な土台（errors・path・text・time・contract/・ipc/・api/・markdown/・testing/ …）
    <機能>/        その機能の取り決め（contract.ts・events.ts・settings.ts・tools.ts・types.ts）と、両側で同じに使う決まり
  foundation/      土台（機能の言葉を持たない）
    core/          コアの土台（Kernel・CoreFeature・db/・http/・bus・clock・system/・platform/・workplace/・files/・watch/・aiTools/・settings/・host/・testing/）
    ui/            画面の土台（store/・query/・storage/・api/・navigation/・points・kit/・hooks/・lib/・workplace/・document/・external/・commands/・shell/・theme/・styles/）
    desktop/       メインプロセスの土台（parts・app/・ipc/・platform/・notifications/・terminal/・diagnostics/）と preload/
  features/<機能>/ 機能（3 章の 45 個）
    core/          コアの部分（index.ts が createX を出す・schema.ts・routes・tools.ts・db/・testing.ts）
    ui/            画面の部分（index.ts・contributes.ts・storage.ts・api・部品と隣の CSS・testing.ts）
    desktop/       メインの部分（browser・diagnostics・updates だけ）
    worker/        別プロセスの入口（database だけ）
    AGENTS.md      地図・決まり・落とし穴（4KB まで）
  app/             組み立て（ここだけが全機能を知る。並べるだけで仕組みは書かない）
    shared/        純粋な束ね（contracts.ts・settings.ts・ipc.ts・aiToolViews.ts）
    core/          startCore.ts・assemble.ts（機能の組み立て）・migrations.ts・daemon.ts・hostMain.ts・net/（網のテスト）・scenarios/・testing/
    desktop/       index.ts（メインの起動の順）・preload.ts
    renderer/      index.html・main.tsx・App.tsx・PopoutApp.tsx・registry.ts（拡張点への登録の表）・storage.ts・styles/index.css・shell/
mobile/            スマホのアプリ（Android・Expo。別の npm のまとまり）
scripts/  docs/    道具と文書
```

- 1 つの機能は `src/shared/<機能>/`（純粋な取り決め）と `src/features/<機能>/`（コア・画面・説明）の 2 か所で完結する。純粋な部分を別の木にするのはスマホと preload が読む範囲をフォルダ 1 つで守るため。
- 別名は 2 つ: `@shared/*` → `src/shared/*`、`@/*` → `src/*`。中間の層と `src/app` には `AGENTS.md` を置かない（検査で止める）。

## 2. 層と import

| 読む側 | 読んでよい先 |
|---|---|
| `shared/foundation` | `shared/foundation` だけ |
| `shared/<機能>` | `shared/foundation`・`shared/<自分と下の機能>` |
| `foundation/core`・`foundation/ui` | `shared/foundation`・自分の土台 |
| `foundation/desktop` | `shared/foundation`・`foundation/core`（RPC・OS の API・保存先）・自分の土台 |
| `features/<機能>/core` | `shared`（自分と下の機能）・`foundation/core`・下の機能の `core/index.ts` |
| `features/<機能>/ui` | `shared`（自分と下の機能）・`foundation/ui`・下の機能の `ui/index.ts` |
| `features/<機能>/desktop` | `shared`・`foundation/core`・`foundation/desktop`・自分の `core`（型だけ） |
| `features/<機能>/worker` | `shared`・自分の `worker` |
| `app/*` | そのプロセスの全部 |
| `mobile` | `shared`・`app/shared` |

- コアと画面は互いに読まない。土台は機能を、機能は `app` を読まない。機能のテストが `src/app/core/testing` を読むのは例外。
- 下が上の力を要るときは、下が登録先（画面は拡張点、コアは `api`、土台は `Kernel.workplace` など）を宣言し、上が登録して `app` が渡す。import したときの副作用で登録しない。
- 外の AI の SDK を読むのは `ai` の実装の決めたファイルだけ。
- これらは `scripts/check-structure.mjs` がコミット時に確かめる（決まりの表は `scripts/structure.config.mjs`）。

## 3. 機能の一覧と向き

並びは下の層から。上の機能は下の機能の入口を読んでよく、逆は読めない。

| # | 機能 | 中身 |
|---|---|---|
| 1 | `settings` | 設定の画面（入れ物。節と項目は各機能が登録）・ショートカット・設定のルート |
| 2 | `panel` | タブの入れ物（欄・ペインの分割・タブの列・種類の登録） |
| 3 | `palette` | コマンドパレット（⌘K・全文検索。対象は各機能が登録）と AI の探す・開くツール |
| 4 | `trash` | ゴミ箱（一覧・戻す・消す。種類は各機能が登録） |
| 5 | `projects` | プロジェクト（印・並び・新規・編集・プロジェクトの画面とその表・ツールパネル） |
| 6 | `groups` | グループ |
| 7 | `ai` | AI のつなぎ込み（プロバイダー・ログイン・モデルと選択・使用状況・CLI の更新の知らせ） |
| 8 | `chat` | チャットの背骨（型・店・実行の状態機械・出す箱・記録・承認・AI のツール・開く頼み・状態の印） |
| 9 | `guard` | 守り（書き込み・見せない DB・自分を守る・砂場） |
| 10 | `attachments` | 添付と「AI に渡す」 |
| 11 | `composer` | 入力欄（文を書く欄の芯・下書きの店・送る関数・登録先） |
| 12 | `snippets` | 定型文 |
| 13 | `compact` | 圧縮と、圧縮前・圧縮後の指示 |
| 14 | `subagents` | サブエージェント |
| 15 | `childChats` | 子チャット（作る・分岐・親から外す・親へ渡す） |
| 16 | `visuals` | AI が描く図 |
| 17 | `remoteImages` | チャット欄とノートの外の画像とリンク |
| 18 | `providerSwitch` | AI を替えて会話を続ける |
| 19 | `workplaceMove` | チャットの作業場所を変える |
| 20 | `queue` | 送信待ちの画面と、起動したときの再開の確かめ |
| 21 | `projectTrust` | プロジェクトの信頼（AI の設定の置き場を見つける・聞く・覚える・各 AI に渡す・取り消す・MCP の様子） |
| 22 | `userView` | AI が利用者の画面を知る |
| 23 | `notifications` | 通知 |
| 24 | `conversation` | 会話の画面（流れ・発言・ツールの表示・検索・状態の行・動き・承認・巻き戻し） |
| 25 | `chatList` | チャットの並べ方と見せ方（まとめ方・カードと行・その操作・選択・状態ごとの一覧） |
| 26 | `chatPanel` | チャットのパネル（タブのまとまり・新しいチャット・右の欄・連動・別ウィンドウ） |
| 27 | `files` | ファイル（木・開く・保存・検索・置換・リンク） |
| 28 | `aiConfig` | AI の設定（各 AI のプロジェクト・ホーム・管理者の設定ファイルの一覧・編集・伏せ字・前の中身・見張り・AI から開く） |
| 29 | `git` | Git（状態・変更・コミット・履歴・ブランチ・差分） |
| 30 | `docker` | Docker（compose・サービス・ログ・ポートの取り合い・全 Docker） |
| 31 | `worktrees` | ワークツリー（作る・片付ける・実行環境・全変更） |
| 32 | `github` | GitHub と CI（連携先・issue・PR・PR と CI の知らせ・全 GitHub） |
| 33 | `notes` | ノート |
| 34 | `tasks` | タスク（タスク候補・番号付きのフォルダ・状態・ステップ・控え・取り込み待ち・確かめ・チャットとのつながり・AI のツールと指示に添える文脈） |
| 35 | `database` | DB クライアント（接続・SQL・テーブル・ER 図・ワーカー・全 DB） |
| 36 | `terminal` | ターミナルと下のパネル |
| 37 | `browser` | 埋め込みブラウザと AI のブラウザ操作 |
| 38 | `ports` | ポートを使っているプロセス |
| 39 | `voice` | 音声入力・音声モード（この Mac の声で読み上げ）・時刻付きの文字起こし |
| 40 | `meetingRecording` | 会議の録音（ノートに録りながら文字にする・話者を分ける） |
| 41 | `devices` | スマホ連携（ペアリング・端末・Tailscale・プッシュ） |
| 42 | `diagnostics` | 診断 |
| 43 | `updates` | 版と更新（版・ビルド番号の表示・新しい版を確かめて入れる） |
| 44 | `sidebar` | サイドバー |
| 45 | `board` | ボード |

機能ではなく土台に置くもの:

- 作業場所（本体のフォルダかワークツリーか）: git の実行・いちばん深い作業場所・`?worktree=` の解決・作る人の登録（`src/foundation/core/workplace/`）、型・選ぶ部品・色・ワークツリーの一覧（`src/foundation/ui/workplace/`）。
- 開く・移動: ルーター・`open(行き先)`・別ウィンドウ・ウィンドウ間の知らせ（`src/foundation/ui/navigation/`）。外で開く・外部リンク（`src/foundation/ui/external/`）。
- キーの登録の一覧（⌘K・キーの判定と表示。`src/foundation/ui/commands/`）。殻の拡張点（`src/foundation/ui/shell/`）。
- フォルダの中のファイルの操作（作る・名前を変える・動かす・ゴミ箱へ。ノート・ファイル・添付が同じ関数。`src/foundation/core/files/`）。
- アプリの殻（配置・ステータスバー・別ウィンドウの入口）は `src/app/renderer/`。

## 4. 共通の仕組み

### 取り決め
- 表を 1 回書き、両側を作る（HTTP・SSE・コアとメインの RPC・IPC・AI のツール・設定）。部品は `@shared/foundation/contract`（`route`・`Contract`・`Same` = 2 つの型が両向きに同じか）。
- HTTP は `src/shared/<機能>/contract.ts` の `"POST /api/snippets"` の形のキーの表。コアは `implement(contract, { キー: { body: zod, run } })`、画面とスマホは `client(contract)`。呼び出しは `呼び出し(キー, { params, query, body }, 選択肢)` の 1 つの形。
- SSE は `src/shared/<機能>/events.ts` が土台の空の `ServerEventMap` に `declare module` で足す。値の表は `src/app/shared/contracts.ts` が並べる。端末に開く API は取り決めの `access`。
- 設定は `src/shared/<機能>/settings.ts` の `setting({ default })`（束ねは `src/app/shared/settings.ts`、PUT の zod は機能の `core/settings.ts`）。

### コアの土台
- `Kernel`: `clock`・`bus`・`db`・`exec`・`platform`・`paths`・`settings`・`secrets`・`log`・`workplace`。
- 機能は `createX(k, deps, env)` で作り、`CoreFeature`（`name`・`api`・`routes`・`pages`・`aiTools`・`start`・`stop`・`stopPhase`）を返す。上の機能は `createX` の中で下の `api` に登録する（`chat.api.addTurnContributor` など）。DI コンテナは入れない。
- `src/app/core/assemble.ts` が機能を並び順に作る。本物（`startCore`）もテスト（`createTestCore({ features })`）も同じ組み立てを通る。止める順は `src/foundation/core/serve.ts`。
- 失敗は `Invalid` / `NotFound` / `Conflict`（`src/foundation/core/errors.ts`）を投げ、HTTP の土台が状態コードにする。

### DB
- 表は機能の `core/schema.ts`（`table(名前, 列, 選択肢)` で行と型を変換）。版の SQL は各機能の `…_SCHEMA_V1` を `src/app/core/migrations.ts` が並べ、変更は末尾に足す。トランザクションは `tx`。
- 知らない系統・版の DB は開かずに止まる。秘密の値は `secrets` の表（`createSecretStore`）。

### 拡張点（画面）
入れ物が `definePoint<T>(名前)` で拡張点を宣言し、機能が `ui/contributes.ts` で項目を出し、`src/app/renderer/registry.ts` が最初の描画より前に 1 回だけ入れる。重い部品は `lazyPart`。増やすのは入れ物が 3 つ以上の機能を並べるときだけ。

| 拡張点 | 持ち主 | 登録するもの |
|---|---|---|
| `panelTabs`・`panelSurfaces` | `panel` | タブの種類・欄 |
| `projectViews`・`allViews`・`projectHeaderStats` | `projects` | 画面（真ん中・ツールパネル）・「全」の画面 |
| `commands` | 土台 `commands` | コマンド（⌘K・ショートカット・キーの表示） |
| `paletteSources` | `palette` | ⌘K で探す対象 |
| `settingsSections`・`settingsItems` | `settings` | 設定の節と項目 |
| `statusBarItems`・`appHosts` | 土台 `shell` | ステータスバーの項目・アプリの根に置く物 |
| `composerSlots` | `composer` | 入力欄の上の行・ピル・道具・メニュー |
| `messageActions`・`toolRowViews` | `conversation` | 発言の操作・ツールの行の中身 |
| `aiToolViews`・`chatFileLinks`・`aiOpenRecents`・`aiToolViewItems` | `chat` | Kickoff の AI のツールの表示・ファイルのリンク・AI が開いたものの最近開いたものの形・画面の 1 件の開き方 |
| `chatSideAdds` | `chatPanel` | チャットの右の欄の「＋ ▾」 |
| `handOffTargets` | `attachments` | 「AI に渡す」の渡し先 |
| `openTargets`・`popoutKinds`・`routeLeaveGuards` | 土台 `navigation` | 「開く」の行き先・別ウィンドウの種類・離れる前の確かめ |
| `workplaceDecor`・`worktreeSources`・`workplaceFilesSources` | 土台 `workplace` | 作業場所の飾り・ワークツリーの一覧（worktrees）・ファイルの一覧（files） |
| `trashKinds`・`userViewTabs` | `trash`・`userView` | ゴミ箱の行・タブを AI に説明する文 |
| `filesGit`・`projectGitHubSources`・`worktreePullRequests` | `files`・`git`・`worktrees` | Git の飾り（git）・連携先と PR（github） |

型の表は土台が空の interface を宣言し、機能が `declare module` で足す（`OpenTargetMap`・`PopoutParamsMap`・`WindowMessageMap`・`AppDialogMap`）。メインは機能の `DesktopPart` を `mergeParts` で並べる。

### チャットの実行
- 純粋な `step(state, event, env)`（出来事 → 状態と命令）と、命令を実行する殻 `ChatRunner`。作業中（`isBusy`）は `phase` が `idle` でないことだけ。
- 送信待ちと預かりは出す箱 `Outbox` 1 つ（`chat_outbox` に丸ごと書く）。自動で送らない理由は門（`gates`）で持ち、保存しない。送る関数は `message`（`when`）1 本。
- 上の機能は `TurnContributor`（環境変数・フォルダ・システムプロンプトの節・`gate`・`around`・`afterTurn`）を `addTurnContributor` で足す。AI のツールは足さない。
- 「作業中でないと確かめる → 用意 → 確定 → 失敗なら戻す」は `withIdleChat`、作業の終わりの予約は `reserveAtTurnEnd`。

### AI のツール
- `defineAiTool({ server, name, description, input（zod）, readOnly, run })` を持ち主の機能の `core/tools.ts` に書き、組 `AiToolGroup` を `CoreFeature.aiTools` で出す。MCP のサーバー（`kickoff_chat` など）は土台の `McpToolHost` が持つ。
- 画面とスマホに要る名前・表示名・記録の 1 行は `src/shared/<機能>/tools.ts` の表（束ねは `src/app/shared/aiToolViews.ts`）。
- Kickoff の中を探して開くツール（`search_kickoff`・`open_tool_view`・`open_settings`）は palette のコア。1 件の引き方は持ち主が `addAiItems`、チャットの所は chat が `provideChats` で登録する（名前は `src/app/shared/paletteNames.ts`）。

### 画面の土台
- 店は `createStore`・`createKeyedStore`・`createCell`・`createSignal`・`createRegistry` だけ。1 つの部品だけが読む値は `useQuery`。SSE は `onServerEvent` / `useServerEvent`。
- 部品の計算は `*Model.ts` の関数に出してテストする（DOM の道具は入れない）。

### CSS
- 層は `@layer tokens, base, vendor, ui, feature, state;`（`src/app/renderer/styles/index.css`）。機能の CSS は部品の隣で `@layer feature { … }` に包み、部品が import する。
- セレクタの最初のクラスは 1 つの領域の CSS だけが書く（`scripts/check-structure.mjs` が確かめる）。共通の見た目の型は `src/foundation/ui/styles/types/`。

## 5. 語彙

チャットの軸（親・子）とエージェントの軸（メイン・サブ）は別なので、画面の言葉で混ぜない。単独の「メイン」は画面に出さない（メインエージェント・メインウィンドウだけ）。動詞は向きで分ける（頭の 3 行）。

| 画面の言葉 | コードの名前 | ひとこと |
|---|---|---|
| 伝える（下へ） | `tell` | 動いている作業に届き、作業を変える |
| 聞く（横へ） | `startChildChat` | だれの作業にも影響しない子チャットで聞く |
| 渡す（上へ） | `handBack`・`handoffRequestPrompt` | 答え・報告を親チャットへ返す |
| チャット | `Chat`・表 `chats`・`chat_id` | 利用者が作る会話 |
| 親 / 子 / 孫チャット | `parent_chat_id`・`childDepthLabel` | 関係で呼ぶ。足す先は名前で出す |
| 家系 | `familyOf` | いちばん上の親から下にぶら下がるチャット |
| 親から外す | `detachChat` | 子チャットを親のないチャットにする |
| 子チャットのカード | `ChildCard` | 親の流れの中の要約 |
| 1 回の実行 | `TurnRequest`・`TurnOutcome` | 送ってから終わるまで |
| チャットの記録 | `ChatEvent`・表 `chat_events` | `type` で中身が決まる |
| 作業中の様子 | `ChatLive`・`chat_live` | 保存しない。詳細と SSE が同じ形 |
| 作業の段階 | `WorkPhase`・`isBusyPhase` | 準備・作業中・圧縮の前後 |
| 実行の決まり | `step`・`RunEvent`・`Effect` | 出来事から状態と命令を決める |
| 実行の殻 | `ChatRunner`・`ChatRun` | 命令を実行する |
| 送信待ち / 預かり | `Outbox`・`QueuedMessage`・`chat_outbox` | あとで送る / いまの作業のあと先に送る |
| 送信待ちの操作 | `QueueCommand`・`applyQueueCommand` | 並べ替え・消す・止めるを 1 つの関数で |
| 照らし合わせ | `ChatQueueGate`・`registerQueueGate`・`QueuedMessage.gate` | 送る直前に行の印を確かめ、合わなければ外して知らせる |
| 預かる理由 | `HoldReason`・`holdOf` | 自動で送らない理由（門） |
| 起動時の再開の確かめ | `RestartResume`・`RestartResumeConfirm`・`resume_pending` | 途中で止まったチャットを続けるか聞く（ダイアログと入力欄の上） |
| 一続きの作業 | `WorkChain`・`work_chain_id`・`creator_chain_id` | あるターンと、自動の再開・確かめのカード・起動時の確かめで続けたターン。AI が作った子チャットは作った一続きの作業を持つ |
| 実行に足すもの | `TurnContributor`・`addTurnContributor` | 上の機能が 1 回の実行に足す |
| 作業の終わりの予約 | `reserveAtTurnEnd`・`TurnEndTask` | 自分を含む操作を終わりに行う |
| 末尾 / 索引 | `CHAT_TAIL_TURNS`・`selectIndexIds` | 開くときに読む最新のターンと全体から作る印 |
| 書きかけの返答 | `StreamingTexts`・`chat_delta` | 確定する前の AI の文 |
| 未読 / 既読 | `unread` / `read` | 作業が終わったら未読。既読にするのは利用者 |
| 既読にするタイミング | `read_timing`・`READ_TIMINGS` | 一番下まで見たら / 一番下まで見て、ボタンで |
| 既読にする / 未読にする | `readToggleOf`・`setChatRead` | 手で切り替える（⇧⌘U・右クリック・既読ボタン）。作業中・回答待ちは不可 |
| 失敗の扱い | `failure_handling` | 手当てまで失敗 |
| 既読ボタン / 既読の表示 | `readPillOf`・`ReadPillKind`・`READ_DONE_LABEL` | ボタンで既読にする設定で、一番下で入力欄の上に出す（既読なら表示だけ） |
| チャットの選択 | `ChatOptions`・`resolveChatOptions` | モデル・深さ・権限・ファスト |
| 権限モード | `PermissionMode` | |
| 圧縮前指示 / 圧縮後指示 | `pre_compact_prompt`・`post_compact_prompt` | 圧縮の前後に AI に送る |
| コンテキストの消去 | `context_cleared` | 会話を AI に引き継がない区切り |
| グループ | `ChatGroup`・表 `chat_groups` | |
| フィード | `FeedItem` | 全プロジェクトの画面のチャットごとの返答 |
| チャットの状態 | `chatStateOf`・`STATE_STRENGTH` | 印・色・文の決まりは 1 つの表 |
| 急ぎの順 | `URGENCY_ORDER`・`STATE_ORDER` | ボード・スマホの順。失敗は既読の後 |
| メインエージェント / サブエージェント | `SubagentEntry`・`subagentTree` | サブの上は「起動したエージェント」。カードの名前の前のバッジだけ「サブ」と略す |
| AI | `ProviderId`・`AgentProvider` | チャットを動かす CLI。チャットごとに決める |
| AI によってできること | `ProviderCapability` | できないものは理由を出す |
| AI を替えて続ける | `providerHandoff`・`chat_provider_sessions` | 会話を別の AI に引き継ぐ |
| 記録で引き継ぎ | `transcript_handoff`・`continuationAt` | 会話を写せないとき文で渡す（チップ） |
| 先に答える | `answerInTime`・`LateToolAnswers` | 待ちに上限のある AI に「まだ終わっていません」と答え結果は次の指示で |
| AI のログインの仕方 | `ProviderAuthMode` | サブスク / API キー |
| AI の操作ツール | `defineAiTool`・`AiToolGroup`・`McpToolHost` | Kickoff が AI に渡すツール |
| 守り | `ToolGate`・`guardWrites` | ツールの形によらず当てる判定 |
| AI の Bash の砂場 | `bashSandboxFor`・`storeGuardOf`・`wrapped_sandbox` | 書けるフォルダを絞り保存先は読みも止める（Gemini は CLI ごと。Claude は Claude Code の既定でログインの置き場の読みも隠す） |
| 守る置き場 | `AI_CONFIG_PLACES`・`protectedPlacesOf` | AI の設定と git のフック・設定。どの AI にも書かせない |
| プロジェクトの信頼（未確認・信頼済み・信頼していない） | `ProjectTrust`・`TRUST_STATE_LABELS` | リポジトリの AI の設定を動かすか。プロジェクトごとに 1 回 |
| 信頼の確かめ | `TrustConfirm`・`trustConfirmOf` | 入力欄の上で、信頼するか・増えた MCP を使うかを聞く。答えるまで送らない |
| 置き場 / 見つけたもの | `CONFIG_PLACES`・`FoundConfig` | 聞くきっかけ / 信頼の確かめに並べる設定 |
| 覚えた MCP（使う・使わない）/ 止めて始める | `McpDecision`・`stoppedMcps` | 増えた名前だけ聞き直す / 答えていない MCP を止めて動かす |
| AI の設定 | `AI_CONFIG_VIEW_NAME`・`aiConfigContract` | ツールパネルのタブ。⚙ のプロジェクトの設定の「AI」「AI の既定」とは別 |
| すべての AI | `AI_CONFIG_ALL_LABEL`・`GLOBAL_ALL_FILE` | AI の設定のいちばん上の欄（全 AI 向けの全体の決まりのファイル） |
| このプロジェクト / すべてのプロジェクト / 管理者 | `AI_CONFIG_SCOPE_LABELS`・`AiConfigScope` | AI の設定の効く範囲（作業場所・ホーム・OS の管理者。定型文の「すべてのプロジェクト」と揃えた呼び名） |
| 図 | `Visual` | AI が返答の中に描く SVG・HTML |
| 利用者が見ているもの | `UserView` | AI が読む、この Mac の画面 |
| AI からの知らせ | `notify_user` | 長い作業の区切りを知らせる |
| タブの入れ物 | `Panel`・`panelTabs` | パネル・ツールパネル・下のパネル |
| 欄 | `panelSurfaces`・`surface` | 入れ物の置き場所（DB の場所は `scope`） |
| チャットの置き場所 | `ChatHost`・`ChatScreen` | タブ・右の欄・別ウィンドウの違いを 1 つの値に |
| いま見ているチャット | `ViewingChatContext`・`useViewingChat` | ツールパネルが足す先 |
| いま見えているチャット | `visibleChatIds`・`useVisibleChildChats` | 中央のチャット＋右の欄で見えている子チャット。サイドバーとタスクの一覧の灰色の行のもと |
| 表示選択 / 選んだチャット | `ChatDisplaySelection` / `ChatSelection`・`useChatSelection` | 最後に選び直したチャット（中央か右の欄。1 件の画面の切り替え・一覧のスクロールの行き先）/ サイドバー・ボードで ⌘・⇧ で選ぶ複数 |
| ツールパネル | `ToolPanel`・`ToolView`・`openToolView` | 上下左右の欄 |
| ツールバー | `ToolBar` | 中身を選ぶアイコンの列 |
| プロジェクトの画面 | `projectViews` | ボード・チャット・ツールパネル |
| 印 | `ProjectMark`・`ProjectIconKind` | 頭文字（null）・文字・画像 |
| チップ / バッジ | `AttachmentChip` / `RunSpecBadge` | 押せる・外せるラベル / 見るだけ（`Tag`） |
| メインウィンドウ / 別ウィンドウ | `popoutKinds`・`PopoutApp` | |
| 開く | `open`・`OpenTarget`・`openTargets` | 行き先の表 |
| 登録先 / 拡張点 | `addTurnContributor` / `definePoint` | 上が登録する所 / その画面の仕組み |
| 画面の保存 | `defineSettings`・`useSetting` | 機能の `ui/storage.ts`。キーは `kickoff:<機能>:<名前>` |
| アプリの設定 | `setting`・`AppSettings` | 機能ごとに宣言する |
| どこでも効くキー / その場所だけで効くキー / 変えられないキー / 2 回押すキー | `Command` / `localKey` / `fixedKey` / `keySequence` | キーの登録の一覧の項目。2 回押すキーは ⇧⇧・⌘K ⌘S |
| ほかのアプリの上でも効くキー | `meeting_recording_hotkey` | Kickoff が前に出ていなくても効くキー（会議の録音を始める・止める） |
| 会議の録音 | `meetingRecording`・`MeetingRecordingStatus` | ノートに会議を録りながら文字にする。チャット欄の音声入力の録音と呼び分ける |
| ピル / 名前・画面の中・中の文 | `paletteSources`・`PaletteFamily` | ⌘K の上の探す対象とその仲間 |
| 最近開いたもの / AI が開いた | `RecentRef`・`recordOpened`・`byAi` | 何も打たないときの ⌘K。開いた作業場所で開き直す |
| 使い方の点数 | `usageBoosts` | 最近・よく開いたものと、打った言葉と選んだ行の組 |
| 合い方 | `matchName` | ぴったり・頭から・言葉の頭から・途中・飛び飛び |
| 画面の中のもの | `PaletteViewSource` | ファイル・コミット・コンテナなど、画面の中の 1 件 |
| 1 件を開く頼み | `ToolViewOpenRequest`・`openViewFromPalette` | ツールパネルの画面をその 1 件と作業場所で開く |
| スクロールして光らせる | `revealElement`・`useRevealRequest` | 1 件を開いた状態のない画面で、その行を見せる |
| 土台の束 / 機能 | `Kernel`・`CoreFeature` | |
| 取り決め | `Contract`・`implement`・`client` | |
| 呼び主 / 呼び手 | `Caller`・`ApiClient` | コアから見た相手 / 画面の呼び出し |
| 受け手 | `registerIpcHandlers` | HTTP 以外の頼み・合図を受ける所 |
| プロジェクトフォルダ | `repo_path` | ワークツリーと並べるときだけ「本体」 |
| 作業場所 | `Workplace`・`WorkplaceKit`・`WorkplaceCreator` | 本体かワークツリーか |
| 作業フォルダ | `workdirOf`・`worktree_path` | そのチャットの AI が作業する所 |
| 作業場所を移す | `move_workplace`・`workplace_moved`・`workplace_resume` | チャットの作業場所を変える（続けられない AI は新しい会話） |
| ファイルの控え | `FileSnapshots`・`changed_elsewhere`・`skipped` | 巻き戻しで戻す作業場所（ほかで変わった・控えなかったファイル） |
| 要約の案の欄 / 要約の指示 | `SummaryProposal` / `instruction` | 答えを直して入れる欄 / ▾ で足す一言 |
| 定型文 / 定型文の列 | `Snippet`・`SnippetScope` / `SnippetRow` | 範囲は、すべてのプロジェクトか、選んだプロジェクト・タグ / チャット欄の枠の中のいちばん上のボタンの並び |
| すべてのプロジェクト（定型文） | `all_projects` | バッジは「すべて」（共通のチャットでも使う。「共通」と呼ばない） |
| 添付 / AI に渡す | `Attachment`・`handOffTargets` | |
| ノート / 隠しファイル / クイックルック | `Note`・`note_path` / `isHiddenNotePath` / `quickLook` | 外のフォルダ / 「.」で始まる名前。見るだけ / macOS のパネル |
| Markdown で表示 / そのまま表示 | 設定 `view`・`csvView`・`drawioView`（`preview` / `edit`） | 整えて見せたまま書ける（HTML はページ、CSV は表 / 元の文字。draw.io は図 / 元の文字） |
| リンクのポップオーバー | `LinkPopover` | ノートのリンクにカーソルを置くと出る（行き先・開く・コピー） |
| リンクを開く場所 | `link_open_in` | Kickoff のブラウザ / 外部のブラウザ |
| 外部のブラウザ | `external_browser` | 既定のブラウザ（`DEFAULT_BROWSER`）か入っているもの |
| セルを開く | `openCell`・`OpenCell` | ノートの表のセルを表のままその場で書く |
| 共通 | `isCommonProject`・`ProjectKind`（`common`） | 見えないプロジェクト 1 つ。共通のチャット・ノート・接続の持ち主。文の中では「共通のチャット」 |
| 共通のチャット | `isCommonChatProject`・`CommonChatInfo` | どのプロジェクトにも属さないチャット。作業フォルダは `COMMON_WORK_FOLDER`、ノートは頼まれたときだけ |
| 共通のチャットがほかのプロジェクトに書くとき | `ai_write_other_projects`・`aiWritePolicy` | 毎回聞く・聞かずに書く・書かせない。書く場所で効く設定は 1 つ |
| 共通のノート | `common_notes_dir` | どのプロジェクトにも属さないノート。フォルダ（既定 `_common`）は共通の作業フォルダと別 |
| ノートの置き場 / AI に見せないノート | `NoteArea`・`NOTE_AREAS`（`ai_hidden`） | 後者はデータのフォルダの中。AI に渡さない |
| タスク | `TaskSummary`・表 `tasks`・`TASK_ROOT` | ノートの `タスク/` の番号付きのフォルダと DB の情報の組。番号が ID |
| タスク候補 / そのフォルダ | `CandidateItem`・`CANDIDATE_FOLDER` / `heading` | タスク化する前の思いつき（1 つの .md）。置き場 `タスク/タスク候補/`。番号なし / 中の仕分け（コードは見出し） |
| タスクの状態 / 大グループ | `TaskState`・`handMoveBlockReason` / `TaskPhase` | 16 個を流れの順に 5 つ（仕様 5・実装 3・レビュー 6・完了・取消）へ分ける。どこへでも移せる（例外はロック・メニューとドラッグで青へ・レビュー中の抜け方） |
| 誰の番 / 次へ | `taskTurnOf`・`isAiTurnState` / `nextStateOf` | 色: 紫 = 仕様作成・黄 = 人・青 = AI（〜中・〜ステップ作成）・緑 = 完了・灰 = 取消 / AI が作業を終えたときの移り先 |
| 移し方 / 入ったときに起きること | `TaskMoveVia`（PATCH の `via`）/ `enterState` | 人が移す道: メニュー（menu）・ドラッグ（drag）・知らせ（notice）・元に戻す（undo）・頼むボタン（start）/ 状態ごとに 1 つ（どの移し方でも同じ）。移しても消さない |
| 作業を頼まれたチャット | `worker_chat_id`・`workerOnMove` | 頼むボタンの先・青へ移した・作業を書き込んだ AI のチャット（そのチャットと子孫では替えない）。青でない状態へ移る・いまの依頼を消すと空 |
| 依頼の番号 | `request_number`・`last_request_number`・印 `task_request` | 頼むボタンで頼むたびに出す（戻らない）。人の移しと作業を頼まれたチャットの入れ替えで消え、合わない依頼は送る直前に外す |
| ロック | `TaskLock`・`taskLockOf`・`lockMoveNotice` | 作業を頼まれたチャットか子孫が作業中（回答待ちも）は、人とほかの AI の移し・［続ける］・ほかの AI の作業の書き込みを断る |
| 片付けの知らせ | `cleanup_notice`・`cleanup_notice_at`・`TaskCleanupNotice` | AI が完了・取消にしたときだけ 1 件の画面に出す（ほかへ移すと消える）。［片付ける］（チャットのアーカイブ・ワークツリーを消す）・［完了にしない］（元に戻すで移す前の状態へ）・× |
| 止まった作業 / その取り消し | `stoppedWork`・`forgetStoppedWork` / `chatsToCancel`・表 `task_work_chains` | 通信・使用枠の待ち・確かめのカード・起動時の確かめで止まった作業 / 青で作業を頼まれたチャットが替わる・人か外の AI が青から移すと、前のチャットと子孫の分を消す（頼まれる前に始まり印のない一続きの作業は残す） |
| タスク化 | `create_task` | タスクを作る（候補から・AI に頼んで。仕様作成に） |
| ステップ / リスト（実装 N・直し N）/ いまのリスト | `TaskStep` / `TaskStepList`・表 `task_step_lists` / `currentStepList`・`used_at` | 実装と直しのステップ（AI の ToDo とは別）/ 作った順に並べる。ステップ作成・実装中・修正中へ入ると作る・使う / 最後に使い始めたリスト |
| 完了条件 / 確定 | `is_goal` / `confirmed_at` | リストに 1 つの行の印 / 実装中・修正中へ入ったときにする |
| レビューの回 / 側 / 回の状態 | `TaskReview`・表 `task_reviews` / `ReviewSide` / `ReviewStatus` | 1 回の記録（終えると指摘数を固定）/ 仕様レビュー・実装後レビュー（番号は側ごと）/ 進行中・中断中・中断して閉じた・完了 |
| 見ていたもの / 観点 / 部分 | `snapshot` / `TaskReviewViewpoint`・表 `task_review_viewpoints` / `ReviewPart` | 中断した回を続けるか閉じるかを比べる .md と Git / レビューごとに見るもの / 実装後レビューのコード・仕様 |
| 終えて確認にする / 中断して戻す | `reviewExitActionsOf`・`reviewLeaveOf` | レビュー中から抜ける 2 つだけ（AI はほかへ移すと中断して戻してから） |
| レビュー指摘 | `TaskReviewFinding`・表 `task_review_findings` | 未対応・修正済み・見送りと再指摘の経緯。側（`side`）と、実装側は部分（`part`）を持つ |
| チップ / 問いと選択肢 / 答え | `needs_human` / `question`・`FindingOption`（「直さない」の理由は `skip_reason`）/ `FindingAnswer` | AI に任せてよい・人の判断が要る / 人の判断が要る指摘に AI が添える / 選択肢・そのほか・直さない（すぐ見送り） |
| ☑（直す指摘）/ 直す範囲 | `selected_for_fix` / `fixScopeOf` | 未対応だけに付く。直すのは ☑ だけ / 大グループが仕様なら仕様側、ほかは両方の側 |
| 修正の記録 / 「指摘なし」のバッジ | 表 `task_fix_records` / `noFindingsLabelOf` | 修正を始めるたびに側ごとに作り（元に戻す・ステップ作成から修正中へは続ける）、進みの分母と分子を数える / 確認の状態で直す範囲の未対応が 0 件 |
| 実装した作業場所 / レビュー先 | `impl_workplace_kind`・`ImplWorkplaceResolution` / `reviewChatCandidatesOf`・`setImplWorkplaceHere` | 実装した本体かワークツリー / 頼むチャット（実装した作業場所だけ。違えば［実装の作業場所をここにする］） |
| タスクの GitHub 紐づけ | `TaskGitHubLink`・表 `task_github_links` | タスクに関連する複数の PR・Issue（ホスト・リポジトリ・種類・番号で重複防止） |
| 紐づけの状態 / 最後に確認した状態 | `TaskGitHubLinkState`・`GitHubItemSummary` / `TASK_GITHUB_STALE` | GitHub に聞いた題名・状態・ブランチ（メモリだけ）/ いま聞けないときに出す前の答え |
| 進み / 進みのバー | `progressKindOf` / `StepProgressBar` | 一覧の行で状態ごとに数えるもの（観点・直す指摘・いまのリスト。仕様作成・仕様レビュー確認と修正済み・実装待ちは出さない）/ レビュー中・修正中・実装中だけ |
| 控え | `TASK_BACKUP_FILE`・`writeTaskBackup` | 管理の情報をフォルダに書き出した隠しファイル。正は DB |
| 取り込み待ち | `PendingFolder` | `タスク/` にあって DB にない番号付きのフォルダ |
| 確かめ | `TaskProposal`・表 `task_proposals` | AI が出し、人が押すと変わる。AI を待たせない（承認とは別） |
| タスクの記録 | `TaskEvent`・表 `task_events` | 変わったことの履歴（人か AI か・いつ） |
| タスクのつながり / タスクのチャット | `ChatTask`・`TaskLink`・表 `task_chats` / `chatsOf` | チャットが入る 1 つのタスク（直か、子チャットはいちばん上の親から引き継ぐ）/ 直につないだ・その子孫・フォルダの中のノートのチャット（ファイルのチャット。外せない） |
| タスクの新しいチャット / つなぐチャット | `openTaskChat`・`task_number` / `ChatLinkButton` | 「＋」で開く、送るとつながる下書き / 🔗 で選ぶ、いまあるチャット |
| 資料のウィンドウ | `openInDocsWindow`・`DocsWindowPage` | タスクの資料（ノート）をタブで並べる別ウィンドウ。プロジェクトごとに 1 つ・本体より前 |
| ブランチの名前の案 | `suggestTaskBranch`・`aiTaskBranch` | ［実行する］で AI に考えてもらう新しいワークツリーの名前（task/0095-英語） |
| 接頭辞 / AI編集可・AI編集不可 / 1 プッシュ・提案に使う AI | `TASK_BRANCH_PREFIXES` / `ai_can_edit_prefix` / `askDefault` | ブランチ名の左端（8 候補と「なし」）/ AI が接頭辞を変えてよいか / ［AI に考えてもらう］で軽い設定に 1 回聞く・聞く AI |
| タスク別 / タスクなし | まとめ方 `task` / `untasked` | つないだタスクで見出しに分ける / どのタスクにもつながっていないチャット |
| 状態ごとの一覧 / そのまとめ方 | `ActiveChatsList` / `ActiveChatsGrouping` | 作業中・回答待ち・未読・失敗のチャットの一覧（⇧⌘A と見出しの組の下に置く）/ まとめない・プロジェクト別・タスク別 |
| 組 / 範囲 / 状態のタブ | `StateScopeGroup` / `ActiveScope` / `StateTabs` | 見出しの範囲（このプロジェクト・すべて）ごとの状態の数のまとまり / 数えて並べるプロジェクト / 組の下の一覧で状態を 1 つ選ぶタブ |
| 頼み方 / 頼む文 | `TaskPrompt`・表 `task_prompts` / `renderTaskPrompt` | 頼むボタン・直すボタンで送る文のもと（6 種。⚙ で直す）/ そこから作り、直して送る文 |
| 頼むボタン / 直すボタン | `startButtonsOf` / `fixButtonOf` | 状態ごとの名前・頼み方・押すと移す先（送信待ちでも）: 仕様レビュー開始・続ける・再レビュー・実行する・実装後レビューを頼む / 確認の状態の仕様修正開始・実装後レビュー指摘を直す |
| ステップを書いたら止まる / 自動の再開待ち | `STEP_STOP_TEXT` / `chatStateTextOf` | ステップ作成へ移すボタンのチェック（文末に 1 文を足す）/ 頼む先の行で自動の再開を待つチャットに出す |
| 頼むチャットの AI / 新しいチャットの AI | `TaskChatAiField`・`useTaskChatAiOptions` | タスクを始めるポップオーバーで頼むチャットの AI・モデル・推論の深さ / 新しいチャットで始めるときの同じ欄 |
| 一時的に開く / 押して畳んだ印 | `FoldMemo`・`foldShownOpen` | 灰色の行のある畳んだまとまりを、覚え（`ui:fold`）を変えずに開く / 押して畳んだ見出しは開かない。新しいチャットが見えたら作り直す |
| 「全」の画面 | Route `allView`・`allViews` | 全プロジェクト（`#/`）・全ノート・全 GitHub・全 Docker・全変更・全 DB（`#/<id>`） |
| 自分に関わるもの / 失敗している実行 | `GitHubMinePage`・`CiFailingPage` | 全 GitHub の上の欄（連携先だけ） |
| 見えないプロジェクト | `isUserProject`・`projects.kind` | Kickoff が用意するもの（いまは共通だけ）。操作させず一覧の先頭に並べる（`commonFirst`） |
| ゴミ箱 | `TrashItem`・`registerKind` | 種類は各機能が登録 |
| DB 接続 / 共通の接続 | `DbConnection` | パスワードは `secrets` |
| Docker のサービス / Kickoff の外 | `DockerServiceInfo`・`DockerOutsideContainer` | 外はどのプロジェクトにも入らないコンテナ |
| ワークツリーの実行環境 / 後片付け / 片付け中 | `WorktreeEnv`・`WorktreeCleanups` / `cleaning` | ポート番号など / 消したあと裏で進む手順 / 消している間 |
| ポートの範囲 | `range_start`・`WORKTREE_RANGE_SIZE` | ワークツリーごとに割り当てる 100 個ずつのポート番号 |
| PR の知らせ / ボトムシート | `WorktreePrNotice` / `PrCleanupSheet` | マージ・クローズ / スマホの片付け |
| 未プッシュ / 消すと失う | `CHANGE_COUNT_LABELS`・`only_here` | 全変更の数。リモートにない / このブランチだけのコミット |
| ポートを使っているプロセス | `PortProcess` | |
| 外の画像 | `RemoteImage` | 押したら表示 |
| バージョン / 手元ビルド | `BuildInfo`・`BUILD_KIND_LABELS` | ビルド番号（コミットの数）・短い SHA。install-app で作ると手元ビルド |
| 新しいバージョン / 更新して開き直す | `UpdateState`・`requestInstall` | 署名した製品版だけが確かめ、作業中のチャットを待つ |
| このバージョンは飛ばす | `skipped_update_version` | そのバージョンだけ |
| 本体 / スマホ連携 | `HostRecord`・`mobile_enabled` | スマホから見た Mac の Kickoff |
| 読んでいる指示 | `ReadingPrompt`・`readingPromptHidden` | 会話の上に、読んでいる返答の元の指示を出す行 |
| ステータスバー | `StatusBar`・`statusBarItems`・`statusBarMode` | ウィンドウのいちばん下の、設定・接続・ブランチ・使用状況などの行 |
| 系譜の行 | `LineageRow` | 右の欄・別ウィンドウの子チャットの上の、親までの道筋と「親チャットに渡す」の行 |
| 絞り込みの欄 | `TableFilterField` | DB のテーブルのデータの上の、条件を書く所 |
| できなかった / 取りやめ | `TodoStatus`・`TODO_STATUS_LABELS` | AI が進められなかった項目（片付くまで持ち越す）/ やらない項目（数から外す） |
| 手で（バッジ） | `TodoItem`・`todo_resolution` | 利用者が手で「できたにする」を付けた印 |
| 直すよう頼む / できたにする / 戻す | `askToFixPrompt`・`resolveTodos` | できなかった項目を入力欄へ写す / 手で完了にする / 元へ戻す |

## 6. 決めたこと

作らなかった形・選んだ形と、その根拠の数。

| 項目 | 決めたこと |
|---|---|
| 保存データ | 引き継がない。古い DB・古いキーを読む・写す・消すコードは持たない |
| 機能 | 使っていない機能・設定も消さない（候補は報告にだけ書く） |
| AI | API キーを前提にしない（サブスクで使えるものだけ）。AI の ID は閉じた一覧 |
| 取り決めに zod を入れない | スマホ・preload・画面の束に入れないため。zod はコアのルートとメインの受け手だけ |
| npm のワークスペースにしない | スマホの React の版と EAS Build が別のまとまりを前提にするため |
| 境界の検査は自前 | TypeScript 7 で ESLint 系が素直に動かないため（`scripts/check-structure.mjs`） |
| CSS Modules・入れ子を採らない | 行が減らず、危なさが増える |
| エディタ | ファイルは Monaco、ノート・SQL は CodeMirror |
| スマホのアプリ | パッケージ名 `app.ade.kickoff` と `EXPO_PROJECT_ID` を変えない（`mobile/README.md`）。プロジェクトの ID と `google-services.json` は EAS の環境変数、署名の鍵はリポジトリに入れない。ファイル・Git の変更はスマホに開かない |

測った数:

- 会話の流れの仮想スクロール（`useRowWindow`）は自前（選択・コピー・`scrollIntoView`・スクロールアンカーを保つ）。上へ 50 画面読んでも要素は約 200 個（なければ数千ターンで 10 万個超）。
- 読んでいた位置はブラウザのスクロールアンカーに任せ、最上部で前に増えたときだけ JS で直す。JS だけで保つ形と比べ、上へ読んだときのずれは最大 0.7px 対 3,300px。
- サイドバー・ボードは仮想スクロールにせず、開いた直後だけ段階に分けて描く（`useProgressivePage`。⌘F・キーの移動・ドラッグが全行を前提）。1,000 チャットで表示まで約 1/3〜1/7（`scripts/perf/lists.mjs`）。
- 記録が届いたら全体から作り直す（`defineChatSelector`）。約 1,600 件で 0.3ms なので、届いた分だけ計算する形は作らない。
- 裏のタブの会話の欄は `Activity` の hidden で止める。裏に 6 つ開いて表で返答を書かせながら打つと、1 文字の遅れが中央値 22ms → 15ms。
- 一番下への付いていきは、大きさの知らせの中でずれたときだけ寄せる（effect で毎回 `scrollTop` を書くと 1 文字に約 50ms）。
- 開発版は React Compiler の結果を控える（`dev-transform-cache.mjs`）。起動 21→5.8 秒。
- macOS の音声認識が使えるかは毎回聞く（約 0.1 秒で終わるので覚えない）。
