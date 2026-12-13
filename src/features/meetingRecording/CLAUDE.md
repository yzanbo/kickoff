# 会議の録音（`features/meetingRecording`）

ノートの欄から会議を録り、録りながら区切りごとに文字にして新しいノートに書く。停止のあとに話者を分ける。画面の言葉は「会議の録音」（チャット欄の音声入力の「録音」と呼び分ける）。

## 地図

- 取り決めは `@shared/meetingRecording/`（`types.ts` の方法・言語・置き場所・録る音・状態、`settings.ts`、`contract.ts`、`settingsNames.ts`）。
- `core/index.ts`: `createMeetingRecording(k, { voice })`。API の `recording()` は /api/status の `meeting_recording`（install-app が入れ替えを断る。いまは false）。状態のルートは `core/routes/meetingRecording.ts`、表は `core/schema.ts`（`meeting_recordings`・`meeting_recording_note_ops`）。
- 文字起こしは voice の API（`timedUnreadyReason`・`transcribeTimed`）を使う。時刻はファイルの頭からのミリ秒。
- 下の機能の登録先（まだ登録しない）: 終了の確かめ（メインの部品の `quitChecks`）・メニューバーの行（`createMenubarDesktop` の `contributions`。入れ子は `submenu`）・守る pid（guard の `addProtectedPid`）・いま書かせないノート（notes の `addWriteHold`）。
- 録音のコマンド `native/kickoff-recorder/`（Swift・14.2 以上）。形は `@shared/meetingRecording/recorderProtocol`（Swift と名前が同じかをテストが見る）。置き場は会議の録音のフォルダの `recorder.sock` と `<id>/`（`seg-NNNN.caf`・`recorder.json`・`recorder.log`・`audio.m4a`）
- その中: 流れ `Recorder`・0.1 秒ごと `RecorderTick`・音 `Capture`・切れ目 `Segmenter`・区切り `SegmentWriter`・話し声 `Speech`・見張り `Watchers`・状態 `State`・Kickoff がいない間の項目 `StatusItem`
- `ui/`: 設定の「会議の録音」の節（`ui/settings/`。whisper のモデルの一覧は voice の `VoiceModelList` を使う）と、状態の店 `ui/store.ts`。

## 決まり

- 方法は Mac の中の 2 つだけ（`local`・`macos`）。会議の音声を Mac の外に送らない。言語に「自動」はない（区切りごとに揺れるため）。
- 録り始められるかは、音声入力のオン・オフ（`voice_enabled`）と関係なく、会議の録音の方法・言語・モデルだけで決める。
- 設定はコアに置く（メニューバー・ほかのアプリの上でも効くキーから始めるときは、ウィンドウがなくても読むため）。前回の置き場所は「プロジェクトと欄の種類」だけを覚え、AI に見せない欄のパスや名前は覚えない。
- 状態・置き場所・止まった理由の値の一覧は表の CHECK にしない。
- 開発版の写し（`@/app/shared/devData.ts`）は、録音のフォルダ（`MEETING_RECORDING_DATA_FOLDER`）を写さず、録音の表を空にし、キー（`meeting_recording_hotkey`）を既定に戻す（製品版の止まった録音を続けない・キーを取り合わない）。
- 録音のコマンドとは標準入出力でつながない。合言葉は fd 3 で 1 回だけ渡す。相手は 10 秒ごとに送り、30 秒黙れば切られる。どの相手とも 3 分つながらなければ止まる。止め忘れ・会議の終わり・ディスク・眠らせないは録音のコマンドが決める。
- 時刻は Mac の時計に合わせ、途切れは 0 で埋める（アプリの起動は約 50ms、マイクの切り替えは 0.1〜0.7 秒）。許可が効かないとタップ入りの装置はマイクごと黙るので、初めの音が 5 秒来なければマイクだけで録り `no_system_audio` を知らせる。
- Mac の終了・眠りでは .m4a にまとめずに止まるので、次に開いたときに `kickoff-recorder merge <id のフォルダ>` を流す。
- 形を変えたら Swift と TS のバージョンを上げる（`stop` の形は変えない）。待ち時間を縮める `--timings` は試しだけで使う。
