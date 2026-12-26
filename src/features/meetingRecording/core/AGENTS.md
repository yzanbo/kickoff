# 会議の録音のコア

区切りを文字にしてノートに書き、止めたあとに音声を置いて話者を分ける。ノートの形は `@shared/meetingRecording/transcript.ts`、書き込みの操作は `noteOps.ts`。

## 地図

| ファイル | 中身 |
|---|---|
| `service.ts`・`starter.ts`・`recovery.ts` | 始める・続きを録る・止める・続ける・落ちたら録り直す・起動の `resume` |
| `liveAlerts.ts`・`recorderState.ts`・`recorderClient.ts` | 問いと知らせ・残した状態・ソケット |
| `segmentTranscriber.ts`・`transcriptModel.ts`・`echoModel.ts`・`caf.ts` | 側ごとに起こし、二重を落とす |
| `noteWriter.ts`・`store.ts` | ノートへの書き込み・表の店 |
| `afterStop.ts`・`speakers.ts`・`speakerModel.ts`・`speakerNames.ts`・`helpers.ts`・`recorderLogs.ts` | 音声を置く・話者分離（`kickoff-diarizer`）・起こし直す・ログ |
| `notePlace.ts`・`holds.ts`・`noteFollow.ts` | 置き場所（作るときだけ録音ごとのフォルダ）・済むまでの守り・ノートの移動とゴミ箱（`trashed`） |

偽物は `testing.ts` の `fakeMeetingRecording`。

## 決まり

- コアだけの起動（`host` が null）は `available: false` で、録り始めは 409。
- 左 = マイク・右 = アプリの音で、側ごとに起こす。行の時刻は音声の頭からの ms（`#t=`）と全体の経過（続きは `offset_ms` を足す）。
- 二重は、近くのアプリの側の文と重なるか、マイクの音のほとんどがアプリの音の響きなら落とす。
- ノートへは繰り返しても同じ結果になる `MeetingNoteOp` を順に当て、人が直した行は残す。指紋と操作を表に残し、古い指紋の保存は `addSaveMerge` が当て直す。開いている編集には SSE の `meeting_recording_note_op`、閉じている間の書きかけには `ops-after`。
- 済むまでは、ノートと音声の書き込み・移動・ゴミ箱と、プロジェクトの削除・アーカイブ・ノートのフォルダの変更を断る。止めたあとは、ノートのチャットの指示も待たせる（`provideNoteGate`・`noteWaitText`。守りを引き直してから `recheckNote`）。
- Kickoff の中の移動・ゴミ箱は組の音声も一緒にし、表と本文のリンクを付け替える。
- 止めたら起こし終えるのを待ち、音声をノートの隣へ動かし（要れば `kickoff-recorder merge`）、区切りを消す（ログは `logs/`）。話者分離は録音の行・側ごとで、番号はノートに出る順。人数があれば pyannote、なければ Sortformer。
- 話者を付けている間は `meetingRecording.busy`。キー（`keyAndMenu.ts`）は前回の置き場所と音で始め、できなければ `askPlace`。
- 操作の記録は 30 日で消す（添え物のある操作は残す）。
- `result_seen` は済んだ知らせを見終えたか（失敗で外れる）。
- 問いと知らせは上の行に出し、Mac の通知は 1 つにつき 1 回（出した ID は `<id>/notified.json`）。利用者が止めたのでなければ、止まった理由と「続きを録る」を通知する。
- 「続きを録る」は同じノートの新しい録音の行（`-続き2.m4a`）。Kickoff が動いている間に落ちたら、30 秒以上録れていれば続きに録り直し、抜けた時間の行を置く。
- 起こせなかった区切りは添え物の `failed` に残し、「起こし直す」は `kickoff-recorder extract` で切り出してその行を置き換える。
- 残した状態を読めなければ、区切りを `<ノートの名前>-区切り` に移して `failed` に。話せない古い録音のコマンドは `incompatible`。

## 落とし穴

- テストでは `meeting_recording_method` を `macos` にする（準備が要らない）。
- テスト: `routes*`・`*Model`・`helpers`・`recorderState`（手順 `testing/recordingSteps`）・`@shared/meetingRecording/*.test.ts`。
