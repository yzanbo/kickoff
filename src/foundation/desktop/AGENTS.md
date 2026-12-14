# メインプロセスの土台（`src/foundation/desktop`）

Electron のメインプロセスと preload の土台。ウィンドウ・OS の API・仲立ちだけを持ち、コアは別のプロセス（`utilityProcess`）で動かす（メインの糸は画面の入力の道なので重さを乗せない）。入口は `src/app/desktop/index.ts`。

## API の一覧
- `parts.ts`（`DesktopPart`。土台は `foundationPart.ts`、機能は各機能の `desktop/index.ts`。app が `mergeParts` で並べる）
- `app/`: ウィンドウ `window.ts`（位置 `windowBounds.ts`・守り `windowGuard.ts`）・別ウィンドウ `popouts.ts`（`POPOUT_KINDS`。本体より前 `aboveMain`）・終了 `shutdown.ts`・コアのプロセス `coreProcess.ts`（様子は `coreState.ts`）・子の Electron `childApps.ts`・外のアプリ `externalApps.ts`・眠らせない `keepAwakeRules.ts`・鍵 `secretCipher.ts`・許可 `mediaPermission.ts`・起動の記録 `startupLog.ts`・`bootRecorder.ts`・詰まり `stalls.ts`・通知 `notifications.ts`・`hangWatch.ts`
- Dock とメニューバー: アイコン `app/dockIcon.ts`・出し入れ `app/dockPresence.ts`・メニューバー `app/statusTray.ts`（補助コマンドと 1 行 1 JSON）
- `ipc/`: 登録 `register.ts`・引数の zod `args.ts`。表は土台の `FOUNDATION_IPC` と機能の `@shared/<機能>/ipc.ts`（並べるのは `@/app/shared/ipc.ts`）
- `platform/`（`hostPlatform`・`desktopPlatform`）・`terminal/`・埋め込み・出どころの判定 `urls.ts`

## 決まり
- IPC は登録 `register.ts` を通す（送り手と引数の zod をそこで確かめる）。チャンネル名は手書きしない。足すときは表 → 引数の形（機能は `desktop/ipcArgs.ts`。末尾の `Same` で表と比べる）→ 処理の順。
- `src/shared/foundation/ipc` と機能の `ipc.ts` は zod を読まない（preload の砂場に束ねる）。値は種類だけを持つ（型の引数は必ず書く）。
- 画面から届いたパスは解決してから比べる。
- 外のページは、リンクの判定（`@shared/foundation/linkTarget` の `webLinkOf`）で読み直した http(s) の URL だけを開く。開くのは `externalApps.openWebUrl`・外部のブラウザ `openBrowser`（開けなければ既定）・埋め込みブラウザの新しいウィンドウ（`features/browser/desktop/browser.ts`）だけ。アプリのウィンドウの分は断る（`denyNewWindows`）。
- アプリのウィンドウはアプリの出どころ（開発版は dev サーバー）の外へ移らせない（`guardAppNavigation`）。枠が出どころへ移れるのは、画面の文書が作った枠の最初の読み込みだけ（読んだ枠は移れず、枠の中の枠は srcdoc・空のページ・PDF ビューアーだけ。`urls.ts`）。許可（`mediaPermission.ts`）も出どころにだけ出す。
- メインはログインシェルの PATH・localStorage・SQL を読まない（地の色のテーマは画面から受ける）。通知の要否と文・シェルはコア。
- 画面が読み込み直される・落ちる・閉じるときの持ち物（Dock のアイコン・ターミナル）の片付けは `createRendererLifetimeWatcher`。
- OS ごとの処理は `platform/` の API に集める（DB ワーカーのシェルはワーカーの入口が選ぶ。OS を足すときは両方）。Electron に依らない判定は分けてテストする。
- 子のプロセスは `utilityProcess` で起動する（`ELECTRON_RUN_AS_NODE` の形を足さない。製品版は fuses で切る）。DB ワーカーはコアと `MessageChannelMain` で直結する。Swift の補助コマンド（`out/native`）は `child_process` の spawn。
- CDP は `KICKOFF_REMOTE_DEBUG` のときだけ。`KICKOFF_USER_DATA_DIR` は開発時だけ見る（製品版の DB を読まない）。ログイン時に起動は OS の設定を読む（DB に持たない）。

## 落とし穴
- メインはコアのプロセスを直接止めない（RPC の `close` を頼んで待つ）。片付けは `registerShutdown` 1 か所（`quitChecks` を 1 回で聞き終わり方つきの `closing` → 子の Electron → コアの `close` → 終了。上限 5 秒、コアに裏の仕事があれば 30 秒 `shutdownLimit.ts`）。`reallyExit` は後片付けを飛ばすのでコアを必ず先に終わらせる。`app.quit()` を呼び直さない。
- 終了が決まったらウィンドウを閉じずに隠し（画面は localStorage を書き出す）、アプリも隠す（Dock は残す）。片付け中は出さない（`isQuitting`）。手順ごとの時間は `shutdownTimeline.ts` が起動の記録へ書く。
- 終了時のファイル片付け（機能が渡す）は終了が確定してから始め、同じ上限に収める。
- 子の Electron のアプリはメインプロセスにだけ SIGTERM（シェルを先に止めると開発版の localStorage が消える）。
- コアが落ちたら残った子を止めてから作り直す（古い子が書いている間に再開すると食い違う。`leftovers.ts`）。
- RPC の形は `@/foundation/core/host/protocol.ts`（機能の分は `@/app/core/hostRemote.ts` が declare module で足す。時間の上限 `RPC_TIMEOUTS`）。HTTP・SSE・WebSocket は画面からコアへ直接。
- ウィンドウの位置と大きさは userData の `window-bounds.json` に覚え、開く画面の作業領域に収める。メインの最小は 721×480（4 分割に収め、縦 1 列にしない）。
- コンパイルキャッシュは `~/Library/Caches` に置かない（AI の砂場が書ける）。
- `statusTray` の補助コマンドは標準入力が閉じたら終わり、落ちたら `restartDelay` で起こす。
- 作ったばかりのウィンドウは IPC の知らせを落とす。開かせるものは `app/openRequest.ts` が持ち、画面が `useOpenRequest` で引く。
- 製品版の画面はコアが配る（`@/foundation/core/http/rendererCache.ts`）。`src/app/renderer/public/assets/` に置かない。
