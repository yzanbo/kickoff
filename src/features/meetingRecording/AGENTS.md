# 会議の録音（`features/meetingRecording`）

ノートの欄から会議を録り、区切りごとに文字にして新しいノートに書く。停止のあとに話者を分ける（コアは `core/AGENTS.md`）。画面の言葉は「会議の録音」。

## 地図

- 取り決め `@shared/meetingRecording/`（`types`・`contract`・設定・キー `hotkey`・置き場所 `places`・`licenses`）。
- `core/index.ts`: `createMeetingRecording(k, { voice, notes, guard, projects, settings, chat }, env)`。`recording()` は /api/status の `meeting_recording`。文字起こしは voice（録音中はモデルを残す `addModelHold`）、登録先は chat（`provideNoteGate`）・guard・notes（`addWriteHold`・`addSaveMerge`・`addCompanions`）・projects（`addFolderLock`）・settings。
- 話者分離のコマンド `native/kickoff-diarizer/`（Swift のパッケージ）。
- `desktop/index.ts`: 起こす `recorderLauncher.ts`・つなぐ `recorderLink.ts`・様子と終わり方 `recorderModel.ts`・メニューバー `menubar.ts`・`menuModel.ts`・キー `hotkey.ts`。app が終了の `quitChecks`・メニューバーの `contributions`・updates の `setRecordingGate` へ渡す。
- 録音のコマンド `native/kickoff-recorder/`（Swift・14.2 以上）。形は `@shared/meetingRecording/recorderProtocol`（Swift とテストで比べる）。置き場は録音のフォルダの `recorder.sock`・`recorder.secret` と `<id>/`（区切り・`recorder.json`・`recorder.log`・`audio.m4a`）
- `ui/`: 画面（`ui/AGENTS.md`）。

## 決まり

- 方法は Mac の中の 2 つ（`local`・`macos`）だけで、音声を Mac の外に送らない。言語に「自動」はない。録り始められるかは `voice_enabled` と関係なく、録音の方法・言語・モデルで決める。
- 設定はコアに置く。前回の置き場所に、AI に見せない欄のパスや名前は覚えない。
- 開発版の写し（`devData.ts`）は録音のフォルダを写さず、表を空にし、キーを既定に戻す。キーの既定は開発版と製品版で別。
- 録音のコマンドを起こすのはメインだけ（コアは RPC の `spawn` で頼む）。切り離して起こし、合言葉は fd 3 で 1 回渡し、つなぎ直す分は `recorder.secret`（0600）。メインとコアがつなぎ、10 秒ごとに送る。黙れば切るのはコアだけ（30 秒）で、メインが閉じたら 5 秒で止まる。止め忘れ・会議の終わり・ディスク・眠らせないは録音のコマンドが決める。
- 終わり方（`recorderQuitAction`）: ⌘Q などは聞いて止め（チャットと 1 つのダイアログ）、終える前の待ちの間は始めない・Mac の終了は SIGTERM でまとめずに止める・ほかも止めてまとめる（Kickoff がいない間は録らない）。録音中かはメインが知り、コアが止まっても聞き、メニューバーに経過と「止める」を出す。起動でコアを起こせなくても、録音中なら終えずに知らせる。
- 更新は録音のコマンドが終わり、コアが話者を付け終える（`meetingRecording.busy`）まで待ち、入れ始めたら `spawn` を断る。録っていないときのキーはコアへ `meetingRecording.keyPressed`、メニューバーの置き場所はコアが `places` で送り、選べば `startAt`、コアの知らせは `meetingRecording.notice`（`openMenu` でメニューを開く）。
- 時刻は Mac の時計に合わせ、途切れは 0 で埋める。タップは自動で始めない（何も鳴らない間マイクごと黙るため）。初めの音が 5 秒来なければマイクだけで録り `no_system_audio` を知らせる。0 のままの見込みの知らせは音が届けば `state` で取り下げる。
- 形を変えたら Swift と TS のバージョンを上げる（`stop` の形は変えない）。
- 知らせの文は `alerts.ts`。システム設定の許可はメインが開く（`meetingRecording.openPrivacy`）。
