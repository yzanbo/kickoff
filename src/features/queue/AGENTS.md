# 送信待ち（`features/queue`）

送信待ちの一覧と操作、起動したときの再開の確かめ。中身と受け手は chat の殻（`src/features/chat/core/AGENTS.md`）。受け入れの一覧: `docs/features/run.md`。

## 地図
- `core/routes.ts`: 起動したときの再開の確かめのルート（コアはこれだけ）
- `ui/queueController.ts`・`queueOps.ts`: API `createQueueController`（`POST …/queue`・`…/queue/send`）。`useQueue`・`useQueueActions()`・独立行の操作判定（`isIndependentQueueRow`・`queuedRowSendLabel`・`selectionCapsOf`・`askHandlersOf`）
- `ui/reservation/`: 作業場所を移す予約の行 `ReservationRow`・様子とボタン `ReservationStrip`（文は `reservationViewOf`）・直して［やり直す］`askRetry`・追い越しの確かめ `guardReservation`（`docs/move-reservation.md`）
- `ui/restartResume/`: 一覧と開いているか（`restartResumes.ts`・`restartResumeDialog`）・`RestartResumeHost`・入力欄の上の再開の確かめ `RestartResumeConfirm`。ステータスバーのチップ `statusBarItems.ts`
- `@shared/chat/queueStops.ts`（止める印）・`queueHold.ts`（いまの作業が終わっても進まない理由）・`QUEUE_ACTION_LOOKS`（挟む行の見た目）

## 決まり
- 書き直しはチャットごとに `queuedEdits` に残す（開いていたかも）。列から消えた・保存・やめる・たたむで消す。たたんでいる間はコアに書き直し中と知らせない。
- 状態は `ChatLive.queue`（`QueueState`）。結果は SSE で届く（応答を状態に使わない）。予約はコアの `reserved`（行は compact の `reservedRow`）。
- 一時停止の印は指示に付けず列の位置で持つ（コアの並べ替えと画面の予測が同じ `queueStops.ts`）。
- 並べ替え・線は応答を待たず `applyQueueCommand` で重ねて出し（`queueViewOf`）、コアの並びが変わった・送れなかった・3 秒たったら戻す。
- 送信待ちから送った指示は `QueueState.sending` を「送信中…」で出す（画面で導かない）。
- 見出しの「決めるまで送りません」は、起動したときの確かめと、プロジェクトの信頼で留めた送信待ち（`QueueState.waiting` の `trust`）。入力欄の上の確かめで決めるので「すぐ送る」へ案内しない。ノートの準備（`note`）・作業場所の片付け（`workplace`）で留めたら「〇〇が終わったら送ります」（`autoWaitOf`）。
- 印のある行（`QueuedMessage.gate`。タスクの依頼など）は `queueOps.ts` で圧縮・消去と同じ独立扱いとし、作業中の［すぐ送る］は「終わったらすぐ送る」（`tell` しない予約）、`askHandlersOf` 対象外、`SendAllMenu` の［まとめて 1 件で送る］は無効、複数選択結合は通常行 2 件以上のみ有効、`edit` は `gate`・`options` を保持する。
- 予約の行（`move`）は書き直し・まとめる・別のチャットで聞くに入れず、畳んでいても見出しの下に出す。起動時の確かめで予約だけが待つチャットには、送る・続けるを聞かない（`asksResume`）。
- 挟む行（圧縮・消去）の見た目は `QUEUE_ACTION_LOOKS` 1 か所。`/clear` は送らずコアが消去にする（`isClearCommand`）。

## 落とし穴
- 起動したときは、決めるまでコアが続けず送らない。ダイアログはメインのウィンドウだけで、コアを作り直した・⌘Q の待ちから開き直したあとに増えたチャットでも開く（`autoOpenRestartResumes`）。
- 書き直している間は composer の `useEditHold` で知らせ直す（落ちたら持ち時間で外れて送る）。一覧をたたんだら書きかけを捨てる（`discardAll`）。
- 線は保つ: 次の線は先回りした並びから作る。
- テスト: `core/routes.test.ts`・`ui/*.test.ts`・`@shared/chat/queueStops.test.ts`。
