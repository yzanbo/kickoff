# 会議の録音（`features/meetingRecording`）

ノートの欄から会議を録り、区切りごとに文字にして新しいノートに書く。停止のあとに話者を分ける（コアは `core/CLAUDE.md`）。画面の言葉は「会議の録音」（音声入力の「録音」と呼び分ける）。

## 地図

- 取り決め `@shared/meetingRecording/`（`types`・`contract`・設定・キー `hotkey`・置き場所 `places`・`licenses`）。
- `core/index.ts`: `createMeetingRecording(k, { voice, notes, guard, project, projects }, env)`。`recording()` は /api/status の `meeting_recording`。文字起こしは voice の `timedUnreadyReason`・`transcribeTimed`、下の登録先は guard の `addProtectedPid`・notes の `addWriteHold`・`addSaveMerge`。
- 話者分離のコマンド `native/kickoff-diarizer/`（Swift のパッケージ）。
- `desktop/index.ts`: 起こす `recorderLauncher.ts`・つなぐ `recorderLink.ts`・様子と終わり方 `recorderModel.ts`・メニューバーの行 `menuModel.ts`・キー `hotkey.ts`。app が終了の `quitChecks`・メニューバーの `contributions`・updates の `waitForMeetingRecording` に渡す。
- 録音のコマンド `native/kickoff-recorder/`（Swift・14.2 以上）。形は `@shared/meetingRecording/recorderProtocol`（テストが Swift と比べる）。置き場は録音のフォルダの `recorder.sock`・`recorder.secret` と `<id>/`（区切り・`recorder.json`・`recorder.log`・`audio.m4a`）
- `ui/`: 画面（`ui/CLAUDE.md`）。

## 決まり

- 方法は Mac の中の 2 つ（`local`・`macos`）だけで、音声を Mac の外に送らない。言語に「自動」はない（区切りごとに揺れる）。録り始められるかは `voice_enabled` と関係なく、録音の方法・言語・モデルで決める。
- 設定はコアに置く（ウィンドウがなくても読む）。前回の置き場所は「プロジェクトと欄の種類」だけで、AI に見せない欄のパスや名前は覚えない。
- 開発版の写し（`devData.ts`）は録音のフォルダを写さず、表を空にし、キーを既定に戻す。キーの既定は開発版と製品版で別。
- 録音のコマンドを起こすのはメインだけ（コアは RPC の `spawn` で頼む）。切り離して起こし、合言葉は fd 3 で 1 回渡し、つなぎ直す分は `recorder.secret`（0600）。メインとコアがつなぎ、10 秒ごとに送る。30 秒黙れば切られ、どちらとも 3 分つながらなければ止まる。止め忘れ・会議の終わり・ディスク・眠らせないは録音のコマンドが決める。
- 終わり方（`recorderQuitAction`）: ⌘Q などは聞いて止める（チャットと 1 つのダイアログ）・Mac の終了は SIGTERM でまとめずに止める・更新とシグナルは切り離して続ける。録音中かはメインが知るので、コアが止まっても聞き、メニューバーに経過と「止める」を出す。起動でコアを起こせなくても、録音中なら終えずに知らせる。
- 更新は録音のコマンドが終わり、コアが話者を付け終える（`meetingRecording.busy`）まで待ち、入れ始めたら `spawn` を断る。録っていないときのキーはコアへ `meetingRecording.keyPressed`、メニューバーの置き場所はコアが `places` で送り、選べば `startAt`、コアの知らせは `meetingRecording.notice`（`openMenu` でメニューを開く）。
- 時刻は Mac の時計に合わせ、途切れは 0 で埋める。許可が効かないとタップ入りの装置はマイクごと黙るので、初めの音が 5 秒来なければマイクだけで録り `no_system_audio` を知らせる。
- 形を変えたら Swift と TS のバージョンを上げる（`stop` の形は変えない）。`--timings` は試しだけ。
- 知らせの文は `alerts.ts`（Swift の `noticeText` と同じ）。システム設定の許可はメインが開く（`meetingRecording.openPrivacy`）。
