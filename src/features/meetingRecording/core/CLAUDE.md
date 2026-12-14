# 会議の録音のコア

録り始める・区切りを文字にしてノートに書く・止めたあとに音声を置いて話者を分ける。ノートの形は `@shared/meetingRecording/transcript.ts`、書き込みの操作は `noteOps.ts`。

## 地図

| ファイル | 中身 |
|---|---|
| `service.ts` | 録り始める（`spawn` を頼み、ノートと pid の守り）・止める・続ける・起動のときの続き `resume` |
| `recorderClient.ts` | 録音のコマンドへのソケット（`role: core`） |
| `segmentTranscriber.ts`・`transcriptModel.ts`・`echoModel.ts`・`caf.ts` | 区切りを側ごとに WAV にして起こし、二重を落として行にする |
| `noteWriter.ts`・`store.ts` | ノートへの書き込み（操作を表に残し、保存とぶつかれば重ね直す）・表の店 |
| `afterStop.ts`・`speakers.ts`・`speakerModel.ts`・`helpers.ts` | 音声をノートの隣に置く・話者分離（`kickoff-diarizer`）・行への当て方 |
| `notePlace.ts` | 置き場所の欄・ノートと音声の名前 |

テストの偽物は `testing.ts` の `fakeMeetingRecording`（テストの env にある）。

## 決まり

- コアだけの起動（`host` が null）は `available: false` で、録り始めは 409。
- 区切りは左 = マイク・右 = アプリの音。側ごとに話し声の範囲だけを起こす。行の時刻はファイルの頭からの ms（音声のリンクの `#t=`）と、録り始めからの時計。
- 二重はマイクの側の文ごとに、前後 3 秒のアプリの側の文と 2 文字の組の重なりで見る。0.6 以上は落とし（その時間は話者分離でも無音にする）、それ未満は残す。
- ノートへは `MeetingNoteOp` を順に当てる。どれも繰り返しても同じ結果になる形で、人が直した行はそのまま残す。コアが書いたときの指紋と操作を表に残し、画面が古い指紋で保存したら `addSaveMerge` が後ろの操作を当て直す（⌘S と ⌘Z は人のもの）。開いている編集には SSE の `meeting_recording_note_op` で渡し、画面は当てたら `note-settled` を返す。閉じている間の書きかけは、開いたときに `ops-after` で後の操作を渡す。
- 録音中と止めたあとの続きの間は、ノートと音声を `addWriteHold` で AI に書かせない（読むのはよい）。録音のコマンドの pid は guard の `addProtectedPid` で守る。
- 止めたら起こし終えるのを待ち、音声をノートの隣へ動かして（Mac の終了・眠りでまとめずに止まっていれば `kickoff-recorder merge`）区切りを消す。話者分離は側ごと（マイクは出た順に「話者 1」から、続けてアプリの側）。人数を渡せば pyannote、なければ Sortformer。モデルは初めて分けるときにデータのフォルダの `models/diarizer` へ落とす。
- 行の話者は語ごとに区間で見て、1 秒より短い続きは前後にまとめる。行の途中で話者が替われば行を分ける。名前は「話者 n: 」を置き換える操作。
- 話者を付けている間は `meetingRecording.busy` でメインに伝え、アプリの中の更新を待たせる。キー（`meetingRecording.keyPressed`）は前回の置き場所（AI に見せない欄は覚えない）と音で録り始め、できなければ Mac の通知（`notice`。前回の置き場所を使えなければ `askPlace` でメニューも開く）。メニューバーの置き場所（`menuPlaces`）は変わったら送り、選ばれたら前回の音で始める。
- 操作の記録は 30 日で消す（区切りを足す操作は、ノートを組み直せるよう残す）。

## 落とし穴

- 録り始めには録音の方法の準備が要る（テストは `meeting_recording_method` を `macos` にする）。
- テスト: `routes.recording`・`routes`・`*Model`・`helpers`（`.test.ts`）。共通の操作は `@shared/meetingRecording/noteOps.test.ts`。
