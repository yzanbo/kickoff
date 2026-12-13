# 会議の録音（`features/meetingRecording`）

ノートの欄から会議を録り、録りながら区切りごとに文字にして新しいノートに書く。停止のあとに話者を分ける。画面の言葉は「会議の録音」（チャット欄の音声入力の「録音」と呼び分ける）。

## 地図

- 取り決めは `@shared/meetingRecording/`（`types.ts` の方法・言語・置き場所・録る音・状態、`settings.ts`、`contract.ts`、`settingsNames.ts`）。
- `core/index.ts`: `createMeetingRecording(k, { voice })`。状態のルートは `core/routes/meetingRecording.ts`、表は `core/schema.ts`（`meeting_recordings`・`meeting_recording_note_ops`）。
- 文字起こしは voice の API（`timedUnreadyReason`・`transcribeTimed`）を使う。時刻はファイルの頭からのミリ秒。
- `ui/`: 設定の「会議の録音」の節（`ui/settings/`。whisper のモデルの一覧は voice の `VoiceModelList` を使う）と、状態の店 `ui/store.ts`。

## 決まり

- 方法は Mac の中の 2 つだけ（`local`・`macos`）。会議の音声を Mac の外に送らない。言語に「自動」はない（区切りごとに揺れるため）。
- 録り始められるかは、音声入力のオン・オフ（`voice_enabled`）と関係なく、会議の録音の方法・言語・モデルだけで決める。
- 設定はコアに置く（メニューバー・ほかのアプリの上でも効くキーから始めるときは、ウィンドウがなくても読むため）。前回の置き場所は「プロジェクトと欄の種類」だけを覚え、AI に見せない欄のパスや名前は覚えない。
- 状態・置き場所・止まった理由の値の一覧は表の CHECK にしない。
