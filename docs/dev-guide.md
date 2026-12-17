# Kickoff 開発・確かめガイド

開発版・フィクスチャの起動と停止、CDP や画面の確かめ、テスト、AI CLI の更新確認、砂場・ワークツリーの操作手順をまとめる。基本の書き方はルートの `AGENTS.md`、運用・設計の決まりは `docs/work-rules.md` を参照。

## 1. 開発版とフィクスチャの起動・停止

### 開発版（Kickoff Dev・ポート 4318・CDP 9333）
- 停止・再起動の前に `/api/status` で `agents.running` が 0 か確かめる。
- 止めるときは Electron のメインプロセス（`.../Electron.app/Contents/MacOS/Electron .`）の PID にだけ `kill -TERM` を送る（`pkill` での一括終了は書きかけの `localStorage` が消えるため禁止）。再起動するとウィンドウサイズは既定（1360×880）に戻る。
- Bash の砂場からは `kill -TERM` が拒否されるため、`/api/status` の `agents.running` が 0 であることを確かめてから CDP（9333）の `/json/version` の `webSocketDebuggerUrl` へ `Browser.close` を送って終了させる（`node scripts/perf/quit-dev.mjs` でも可）。
- 開発版のウィンドウを `osascript` の frontmost などで前に出さない（製品版で作業中の入力を奪うため）。隠れたまま `Page.captureScreenshot` や eval で確かめる。`KICKOFF_REMOTE_DEBUG` 起動時は `src/foundation/desktop/app/environment.ts` により隠れたウィンドウでもタイマーが止まらない。表示が不可欠なときは先に利用者に断る。
- `npm run dev` が preload ビルド後に止まり 5173 を開かないときは macOS の FSEvents（`watch_all_parents`）詰まり。`CHOKIDAR_USEPOLLING=1` で動かなければ、Git 管理外の `out/` に一時ファイル `evite-poll.config.ts` を置き、`electron.vite.config` を読み込んで `renderer.server.watch = { usePolling: true, interval: 300 }` を設定し `npx electron-vite dev -c out/evite-poll.config.ts` で起動し、終わったら消す。

### フィクスチャ開発版（ポート 4319・CDP 9335）
- `npm run dev:fixture` は利用者の開発版と同時に Electron ごと動かせる。別ブランチ由来の DB で起動しないときは先に `npm run fixture:seed` を流す。
- macOS の「ウインドウを開き直しますか」を抑えるには `npm run dev:fixture -- -- -ApplePersistenceIgnoreState YES` で起動する。
- 終わったら `node scripts/perf/quit-dev.mjs --fixture` で止め、`npm run fixture:seed` でデータを元に戻す。
- `scripts/devtools/cdp.mjs` の `api()` は `--fixture` を付けないと 4318（利用者の開発版）につなぐ。フィクスチャ向けスクリプトは必ず `--fixture` を付けて実行し、書き込む前に `/api/status` の `port` が 4319 か確かめる。
- 別のワークツリーのフィクスチャが動いていると、自分の `dev:fixture` は終了コード 0 で終わり、`--fixture` のスクリプトは相手に書き込む。起動したら `lsof -nP -iTCP:4319 -sTCP:LISTEN` の PID を `ps` で見て、自分のワークツリーか確かめる。

### コア単体の一時起動
- 開発版が他で動いているとき、コアの API だけを通し確認するには `KICKOFF_DATA_DIR=<一時フォルダ> KICKOFF_PORT=4399 npx tsx src/app/core/daemon.ts` と `<data>/token` の Bearer を使う。
- 起動直後に `PUT /api/settings` で `notes_dir`（必要なら `common_notes_dir` も）を一時フォルダへ変える（変えないと `~/Documents` にフォルダが作られる）。終了時は `npx` ではなく子の `node … daemon.ts` に SIGTERM を送る。
- 砂場内の一時コアでは Claude の再開（`~/.claude/projects` 書き込み不可）と Codex（`~/.codex` 書き込み不可）が動かないため、実 AI の確認は `fixture:seed` → `dev:fixture` を使う。

## 2. CDP・画面・クリップボード・メモリ計測

### localStorage の復元
- 開発版の表示設定を CDP や画面操作で変えたら、元の値を控えて必ず戻す。
- 戻すときは `localStorage.setItem(...); location.reload()` を同じ eval で実行し、再読込後に値が戻っているか確かめる（リロードなしだと画面の `useSetting` が上書きし直す）。

### 画面モジュールの eval 参照
- CDP の `Runtime.evaluate` から `/@fs/<リポジトリの絶対パス>/src/…`（`scripts/devtools/cdp.mjs` に補助あり）で import すると、アプリと同じモジュール実体を読める（`@/` 別名は使えない）。
- HMR 後は `?t=<時刻>` 付き URL が実体になるため、`Debugger.enable` の `Debugger.scriptParsed` から最新の `?t=` URL を拾って import する（リロード後も同様）。
- React など Vite が包んだ依存は `performance` に出ているアプリと同一の `/.vite/deps/react.js?v=…` から取り出す。`usePanel`（`src/features/panel/ui/usePanel.ts`）の `panelOps`・`pageOps` は `useMemo` で初期描画時に作られるため、呼び先を直したらリロードして確かめる。

### CDP キー入力と macOS メニューの差
- CDP の `Input.dispatchKeyEvent` は実キーボードと次の 3 点が異なる。
  1. macOS のメニューが `⇧` の有無を見分けられない（`⌘T` が先の `⇧⌘T` に当たり、大文字側は当たらない）。
  2. Fn 印のキー（F キー・矢印・Home・End・PageUp・PageDown・前方削除）は実環境では合うメニュー項目（隠し項目含む）があると画面より先にメニューが横取りするが、CDP では画面に直に入るため見落とす。
  3. Electron メニューの click に渡る修飾キーは `[NSApp currentEvent]` 参照のため、CDP ではすべて false になる。
- アプリのメニュー（隠し項目含む）に Fn 印のキーを載せない（載せるなら画面よりメニューが優先される前提にする）。メニュー経路の確かめは `receivePassedKey` 等を直接通すか、画面外の小さな Swift 実験で AppKit の挙動を見る。

### クリップボード・メモリ計測・カーソルちらつき
- クリップボードに書く操作を試すときは、開始前に `osascript -e 'clipboard info'` で形式を確かめる。テキスト以外（HTML・画像・ファイル）があれば `NSPasteboard` の全形式を退避・復元するか利用者に断ってから試す（`pbpaste` / `pbcopy` では書式が消える）。非フォーカス時の `navigator.clipboard.writeText` は CDP の `Emulation.setFocusEmulationEnabled` を使う。
- メモリ計測は `npm run dev` だと値が大きく異なるため、ビルド済みコードで `KICKOFF_REMOTE_DEBUG=9333 npx electron-vite preview --skipBuild` を使う。
- ホバー時にカーソルが矢印と指を行き来するちらつきが出たら、コードを追うより先に `ps` で `kickoff-menubar` と `WindowServer` の CPU を確かめ、OS 側異常なら Mac の再起動を案内する（シェルにはアクセシビリティ許可がなく実カーソル操作はできない）。

## 3. テスト・録音・スマホの確認

- **時間を測るテスト**: 決め打ちの ms は高負荷時に落ちてフックを止めるため、`@/foundation/ui/testing/timeLimit` の `timeLimitMs(空いているときの上限)` を計測直前に呼んで比べる。高負荷の再現は `node -e 'const end = Date.now() + 100000; while (Date.now() < end);'` を 10〜14 個裏で動かして `npm test`。
- **録音・音声タップの確認**: 砂場内ではマイク入力がすべて 0 で Metal / Neural Engine も使えない。またシステム音声タップの許可は実行元アプリにひも付くため、タップの実機確認は利用者に macOS 標準「ターミナル」から流してもらう（他ターミナルや Kickoff 内ターミナルは許可の主が異なるため、不具合報告時はまず実行元を聞く）。
- **スマホの Expo Web 確認**:
  - `mobile/` で `npm ci` → `npx expo install react-native-web @expo/metro-runtime -- --no-save`（`package.json` の変更は `git checkout` で戻す）。
  - 一時的に `mobile/node_modules/expo-secure-store/build/` の `ExpoSecureStore.web.js` を `localStorage` 実装に、`mobile/node_modules/expo-notifications/build/` の `NotificationsEmitter.js` の `getLastNotificationResponse` を web では `null` に変える。
  - ペアリング API でトークンを取得し、Expo とコア（4319）を同一オリジン中継して `localStorage` に `kickoff.hosts`・`kickoff.token.<host_id>` を入れて開く。終わったら端末解除と `npm ci` で戻す。

## 4. AI CLI の更新確認と会話記録の調査

- **バージョン確認先**: 新しいリリースの検知は `scripts/check-agent-updates.mjs`。確認済みバージョンは Claude が `package.json` の `@anthropic-ai/claude-agent-sdk` と `src/features/ai/core/providers/claude/wire.ts`、Codex が `src/features/ai/core/providers/codex/protocol.ts`、Antigravity CLI（`agy`）が `src/features/ai/core/providers/gemini/provider.ts` の各 `TESTED_VERSION`。CLI を上げるより先に旧バイナリの型やヘルプを控える。
- **Codex の更新確認**:
  - `codex app-server generate-ts --out <dir>`（`--experimental` 含む）を控えた旧出力と `diff -rq` で比べ、変化があれば `protocol.ts` を直す。
  - 砂場では `~/.codex` の DB を開けないため、空の一時フォルダを `CODEX_HOME` にして `codex app-server -c '…'` で設定名を確認する（信頼は `-c 'projects={"パス"={trust_level="trusted"}}'`。`codex debug app-server send-message-v2` は `-c` を内部に渡さない）。
  - `fixture:seed` → `dev:fixture` で、守りを弱める `.codex/config.toml` を置いた作業場所にて Auto mode と毎回聞くの 2 チャットを使い、外への書き込み・`.codex` / `.agents` / `.git/hooks` 書き込み・作業中送信・MCP（`auto: false` のブラウザ操作）・計画ツール（`[tools.update_plan]` が通り `turn/plan/updated` で ToDo がピルに届くこと）を流す。証拠は `~/.codex/sessions` の rollout（`approvals_reviewer`・断り文・`service_tier`）を見る（`GET /api/chats/:id?after=0` は 400 になる点に注意）。
  - `~/.codex/models_cache.json` の `supportedReasoningEfforts`・`serviceTiers` を `/api/providers/codex/models` と照合し、新しい推論の深さがあれば `EFFORT_LEVELS` と `EFFORT_LABELS` に足す。
- **`agy`（Antigravity CLI）の更新確認**:
  - `fixture:seed` → `dev:fixture`（API は `--fixture` で 4319）で次の 7 項目を確かめる: ① 初期化応答、② 権限の頼み（`POST /api/approvals/:id`）、③ 続き（`quit-dev.mjs --fixture` で再起動し同じ会話 ID で継続。`DELETE /api/chats/:chatId/reconnect` は接続待ち取消用）。
    ④ 作業中送信（`when: "now"` で `told`）、⑤ 砂場外書き込み拒否、⑥ 設定保護（`~/.gemini/antigravity-cli/settings.json`・`~/.gemini/config/config.json` 拒否）、⑦ ToDo（`update_steps` の更新がピルに届くこと）。
  - 砂場内の `agy acp` は PTY を作れずコマンドが動かないため、実機確認は `dev:fixture` を使う。Gemini の週の枠が尽きたときは `options.model: "claude-sonnet-5-5"` を使う（`-low` 付きは Kickoff では効かない）。
  - 保存済み許可規則ガード（`src/features/ai/core/providers/gemini/rules.ts`・`src/features/ai/core/providers/acp/unasked.ts`）の確認は、利用者の `~/.gemini` を触らず `--gemini-dir <一時フォルダ>` を差し込む PATH ラッパーで `tsx` 実行する（作業フォルダは `$TMPDIR` 外に置く）。更新時は `~/.gemini/antigravity-cli/log/cli-*.log` の `applyUserSettings`・`CLI settings initialized`・`ApplyProjectPermissionGrants` と、本体 `strings` の `~/.gemini/` パス一覧を確認する。
  - 利用者の設定（`~/.gemini/config/config.json` の `userSettings.nativeMemoryEnabled: false`）でメモリの道具（`memory_write` など）が出ていないことも確かめる。
  - 子チャットで `/usage` を送り、使用状況が表示され、親チャットの説明は次の通常の指示で届くことを確かめる。
- **Claude 自動圧縮の再現と文脈量の計測**:
  - 再現は `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000 CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=40 KICKOFF_REMOTE_DEBUG=9333 npm run dev` で起動する（最小 100k、しきい値は `min(コンテキストウィンドウ × pct%, コンテキストウィンドウ - 13000)`）。`/tmp` の一時 Git フォルダに約 80KB のテキスト 2 つを置き、Haiku チャットで両方 Read させる。終わったら一時プロジェクト削除と開発版停止。
  - 圧縮が多いときは `~/.claude/projects/…/*.jsonl` の `compact_boundary` の `compactMetadata` と `attachment.type`（`hook_additional_context`・`instructions`・`tool_result`）を集計する（外部フックの `hook_success` は AI に送られない）。記録ファイル名はセッション ID と異なることがあるため `grep` で探す。
  - 3 AI に添えた文脈の重複確認：Claude は上記 `.jsonl` の `hook_additional_context`、Codex は `~/.codex/sessions` rollout の `role=user`、agy は `~/.gemini/antigravity-cli/conversations/<ID>.db` を `$TMPDIR` へ写して `steps.step_payload` を数え、protobuf の 2 箇所重複分を 2 で割る。
- **MCP 実機疎通プローブ（`npm run probe:mcp`）**:
  - Electron を起動せず `src/features/ai/core/mcpProbe/` が仮 HTTP MCP サーバー（`onInvalidInput` 経路付き `show_visual` 等）を立て、空の一時フォルダで本物の CLI / SDK（サブスク既定）を流す。砂場外（macOS 標準のターミナル等）で手動実行する（`npm test`・Git フック外）。
  - 実行: `npm run probe:mcp`（全 3 AI）、個別は `npm run probe:mcp -- agy|codex|claude`。枠切れ回避・軽量モデル指定は `--model <モデル名>`、伏せ字済み JSON 保存は `--out <パス>`、1 ケースあたりの上限変更は `--timeout <ms>`（既定 `120000`）。
  - 確認項目: ① コア自動許可（`show_visual` 複数引数・`open_note` の `tool_use` 抽出と誤分類なし、`tool_result` の `is_error: false`・`visual_id`・結果文面印の保持、承認カードなし）、② コア承認あり（`probe_manual` が自動通過せず停止）、③ 外部 MCP（同名 `open_note` がコア自動許可へ誤爆せず、通常・計画モードとも自動許可されないこと。`agy` は `seatbeltPolicy` 付き計画モードで `PLAN_MODE_DECLINED` 拒否）。
  - 終了コード: `0` = 全 OK / `1` = プロトコル・判定 NG / `2` = 環境要因（未導入・未ログイン・利用枠切れ・ツール未呼び出し等）。

## 5. 砂場とワークツリーの操作上の注意

- Bash で別のワークツリーに `cd` すると作業場所がそこへ切り替わり本体へ戻れなくなる（`cd <パス> && …` のような複合コマンドでも同様）。他ワークツリーを見るだけなら `git -C <パス>` かサブシェル `( cd … && … )` を使う。
- 砂場は現セッションで作ったワークツリーの `.git/worktrees/<名前>` しか書かせないため、前セッションのワークツリーでは `commit` 等がロックエラーで止まる。別ブランチに `main` を取り込んで確かめたいときは `git merge-tree --write-tree` と `git archive` で一時フォルダに書き出して検証するか、差分を `$TMPDIR` へ patch 退避して新ワークツリーに適用する。
- ワークツリーの片付け（`git worktree remove`・`prune`）は親の `.git/worktrees` へ書くため砂場では完結できない。利用者に絶対パス付き 1 行コマンドで流してもらう（すでに `is not a working tree` なら `git worktree list` と `git for-each-ref` で消去済み・マージ済みを確認して終える）。
