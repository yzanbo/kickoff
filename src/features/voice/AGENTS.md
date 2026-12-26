# 音声入力・音声モード・読み上げ（`features/voice`）

音声入力・音声モード・読み上げ（声を文字にする先は設定で選ぶ）。

## 地図

- `core/service.ts`: `VoiceService` が設定の `voice_provider` で `local`（`whisper-cli`＋`ffmpeg`）/ `macos`（`core/macos.ts` の `macosSpeech`）/ `openai` に振り分ける。準備の確かめは `readiness.ts`、WebM は `webmToOgg.ts` で Ogg に詰め替える。
- 時刻付きの文字起こし（会議の録音の区切り）は `core/timed.ts`。whisper-cli は `-ojf` の語ごとの時刻を読み、字の途中で分かれた語はバイトのままつなぐ。語の時刻はモデルの `dtw` で声に合わせる（`--dtw`。flash attention は切る）。macOS は補助コマンドの `transcribe-timed`。準備の確かめは音声入力と同じ `macUnreadyReason` で、音声入力のオン・オフは見ない。ほかの機能には `core/index.ts` の `VoiceApi`、画面は `ui/index.ts`（モデルの一覧）で出す。
- macOS は補助コマンド `kickoff-speech`（`native/kickoff-speech/main.swift`）。取り決めは `@shared/voice/contract.ts`（ローカルのモデルの表は `@shared/voice/models.ts`、OpenAI の一覧は `@shared/voice/openaiModels.ts` の `gpt-transcribe`）。
- `ui/`: 入力欄への差し込み `ComposerVoice.tsx`（composer の `composerSlots` の `voice` に `ui/contributes.ts` が登録。文を書く欄 `MessageField` ごとのマイク・チャット欄の音声モード・新しいチャットからの引き継ぎ `claimHandoff`。hooks なので遅延読み込みにしない）。
- `ui/` のフォルダ: `capture/`（録音・声の見分け・音量 `levelChannel`・準備の確かめ `ensureVoiceReady`）・`dictation/`（マイク。入れ方 `insertDictation`）・`mode/`（音声モード `voiceSession.ts` は React に依存しない・この Mac の声だけの読み上げ `speaker.ts`・読む文 `speakableText`）・`settings/`。呼び手は `ui/api.ts`、準備の状態は `ui/store.ts` の `useVoiceStatus`。

## 決まり

- ローカルのモデルは、文字起こしの途中・会議の録音が使っている間（`addModelHold`）は消させない（`modelsBusy`。設定の「音声入力」でも、ストレージの画面でも）。
- `local` の一時フォルダは必ず消す。
- 取り消したあとに届いた文字起こしは入れない（`useDictation` の試みの番号で古い結果を捨てる）。音声モードも、準備を確かめている間に止めた・閉じたら始めない（`useVoiceMode` の `starting`）。
- 音声モードの自動読み上げは `voice_tts_enabled`（既定はオン）。設定の「音声入力」と音声モード中のチャット欄の両方で切り替え、すべてのチャットに反映する。オフにすると再生中・順番待ちの返答を捨て、聞き取りを続ける。オンに戻したら新しい返答から読み、設定の「試しに聞く」はいつでも使える。
- 送る前のチャットから音声モードを続けるときは `voiceHandoff.ts` で渡す（StrictMode の描き直しでも戻す）。
- 音量は描き直さずに CSS 変数に入れる（`useLevelVar`。マイクは `--mic-level`、音声モードの丸は `--voice-level`）。

## 落とし穴

- 長押しを離したのは window の pointerup で受ける（録音中はボタンが描き替わる）。
- 長い録音は `PART_BYTES` ごとに、次の録音を先に始めてから止めて区切る（文字起こしの 1 回は 25MB まで）。
- テストは `engines` / `findTools` / `speech`（OS の音声認識 `OsSpeech`） / `fetch` を差し替える（`core/routes.test.ts`）。
