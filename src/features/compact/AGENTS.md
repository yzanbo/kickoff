# 圧縮と、圧縮前・圧縮後の指示（`features/compact`）

会話の圧縮（手で圧縮する・自動の圧縮）と、その前後に足す指示・右下のメーター。

## 地図

- `core/routes.ts`: 手で圧縮する・消去（預かった指示を外す・書き直すのは送信待ちの命令。取り決めは `@shared/compact/contract.ts`。段取りは chat の殻）。
- `core/preCompact.ts`: 自動の圧縮の前に足す圧縮前指示の contributor（`createCompact` が登録）。指示の文は `compactPromptFor`。手で圧縮する実行は `@/features/chat/core/run/turn/execute.ts`（コメントに決まり）。
- `ui/`: 圧縮前指示・圧縮後指示の設定（`CompactPrompt*`・`useCompactPrompt.ts`）・圧縮中の行・預かった発言の書き直し（`heldEdit.ts`）・右下のメーター。
- メーター（`ContextMeter.tsx`）は composer の差し込み `meter` に登録し、チャットと圧縮の様子は自分で読む。圧縮まわりの `ChatLive` の読み方（`compactingLabel`・`reservedRow`・`compactsAfterTurn`）は `compactHold.ts`、預かった指示の文は `afterCompactLabel.ts`。

## 決まり

- 自動圧縮の上限（`auto_compact_tokens`）はチャットごと。既存のチャットはメーターからすぐ保存し、次の作業から効く（`useAutoCompact`）。始まる位置と AI ごとの数字は `@shared/ai/autoCompact` だけに置き、Claude Code は実測（`context_auto_compact_*`）を優先する。
- 預かった指示の書き直しは `heldEdit`（文と添付は `heldEditText`・`heldEditAttachments`）に残し、保存・やめる・チャットを消したら消す。
- 圧縮の終わりは null・`compact_boundary`・作業の終わりだけで見る（`requesting` では外さない）。始めた時刻ときっかけは終わるまで変えない。
- 手で圧縮する実行は発言・結果を残さず、回数・未読に数えず、作業中の操作を渡さない。作業中なら予約（`@shared/chat/outbox` の `reserve`）。
- 圧縮前指示（すべてのプロジェクト → プロジェクトの順。null 側を「共通」と呼ばない）は先に 1 回の作業として送り、最後まで終わってまだ圧縮していなければ送信待ち・預かりより先に `/compact`（`turnEnd.ts`）。止めた・失敗したら圧縮しない。プロジェクトの信頼で始められなければ、始まり方（`compact_trigger`）を持たせた圧縮の行をいちばん上に入れて待つ（圧縮前指示は送り直さない）。
- 上限に近づいた自動の圧縮では、プロバイダーの PreCompact フックが足す（`ProviderTurnParams.preCompact`。フックのない AI（`auto_pre_compact` なし）のメーターには、手で圧縮する前だけ送ると理由付きで出す `compactPromptWhen`）。上限がまだ分からなければ読んだ枠で残りを見る。足したらバッジ付きの発言として記録し、圧縮か消去の記録まで足さない（記録から導く `preCompactSent(marks)`）。
- 圧縮前指示から圧縮のあとのやり取りが終わるまで（`compaction` の `awaiting`・`done`）、「いま」は預かる。
- 圧縮後指示は送信待ちに入れない。`compact` の記録を先に書いてから預かりの先頭に入れる。
- 画面に見せる文はコアと同じ `compactPromptFor`。オン / オフは文と別にすぐ保存する（オフでも文は残す）。

## 落とし穴

- 配る順は 圧縮後指示 → 預かった「いま」→ 送信待ち（`@/features/chat/core/run/machine/outbox.ts` の `pumpNow`・`deliverNow`）。圧縮したやり取りの途中は、圧縮後指示でない指示の所で止める。
- 通信の切断・使用枠の上限・アプリの終了で終わったら、圧縮後指示だけ預かりに残し（`parkNow`）、ほかは送信待ちの先頭へ。
- テスト: `core/prompts.snapshot.test.ts`・`ui/*.test.ts`。
