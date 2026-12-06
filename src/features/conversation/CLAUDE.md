# 会話の画面（`features/conversation`）

1 つのチャットの画面・流れ・発言・ツールの行・作業中の様子・動き・承認・検索（パスは `ui/` から）。チャットの店は `src/features/chat/CLAUDE.md`。受け入れの一覧: `docs/features.md` の `CHT-`。

## 地図
- `screen/`: `ChatScreen` → 殻 `ChatShell` → 会話の欄 `ChatColumn`・操作 `createScreenActions`。見出しと「表示」は `display/`、キーは `keys.ts`・`chatHotkeys.ts`・`useReadControls`
- `timeline/`・`streaming/`: 項目 `ui/timelineItems.ts`・種類の表 `rowKinds.tsx`・仮想スクロール `useTimelineWindow`・付いていき `useFollowBottom`・書きかけ `StreamingReply`・子のチップ `childCardHosts.ts`
- `messages/`（引用 `quotable.ts`）・`tools/`（`toolText`・`toolRowViewOf`・出力の店 `commandOutputs.ts`）
- `working/`・`background/`・`todo/`・`activity/`・`approvals/`・`promptList/`・`find/`・`rewind/`（失敗を直す `failedTurnOf`・`FileRestoreDialog`）・`plan/`（`planReadyOf`）

## 決まり
- チャットの画面は `ChatScreen` 1 つ。置き場所の違いは `ChatHost` で受ける。店はチャットごとに 1 つ（読み込みと SSE は 1 回）。
- 部品は要るチャンネルだけ `useSyncExternalStore` で読む。記録から作るものは持ち主の `defineChatSelector` で読み、記録の配列・流れ全体に効く値を項目の props で渡さない（作業中かは `TimelineBusyContext`）。
- 途中の文は state・props に入れず店から読む（見えない間は rAF を回さない）。
- 操作は持ち主ごとの API（`TimelineNav` など）で配る。props で中継せず DOM を探さない。移る処理は `reveal(ID)` を待ってから。
- 行の文は `toolText()`（生の JSON を出さない）。上の機能の行は拡張点 `toolRowViews`、メッセージの操作は `messageActions`。
- 選択部分は「追加」（「添付」はファイル全体だけ）。引用は下書きの後ろに足す `appendToDraft`。
- 見出しはドラッグ領域にしない。会話の文字は `calc(… * var(--chat-scale, 1))`。
- 承認の SQL・依頼は全文。質問は 1 問ずつ。拒否の理由は「その他」と同じ欄。書きかけは `approvalDraftStore` に残す。

## 落とし穴
- `ChatScreen` と殻は記録を読まない（隠れている間も殻ごと描き直す）。`ChatColumn` は `Activity` の hidden で止め（ノートのチャット・別ウィンドウは除く）、`resting` で外す（作業中・`keepAlive` を除く。戻す値は `timelineView`）。
- 項目は 1 つずつ `.timeline-row`（`content-visibility` の単位）。仮想スクロールの外は測った高さか見積もりの箱。選択中・ピントのある・書く欄のある行は残す。
- 読み足しは読んだ範囲の頭の手前から（端だと慣性が止まる）。位置はスクロールアンカーに任せ、scrollTop 0 で前に増えたときだけ直す。
- 付いていきは大きさの知らせで（`scrollHeight` を毎フレーム読まない）。上へ戻す操作は先に付いていきをやめる（`holdUp`）。
- 途中の文を消すときは知らせずに世代を進め、記録の差し替えで `streamGen` を進める（確定と消えを 1 回で描く）。
- 書きかけで補う印・HTML のタグは表示と同じ判定（`cjkFlanking`・`htmlAllowlist`）。
- 動いているかは最後に届いた時刻（`stall.ts`）。中断は裏の作業も止まると確かめてから。
- ToDo は会話が替わると番号が振り直るので前の分を締める。指示の一覧は `promptListOf` 1 回で作る。
- 検索の印は描いた行だけに CSS Custom Highlight API で付ける（DOM を書き換えない）。正規表現はコアで流さない。
- 区切りより前の行は `PastWorkplace`（そのときの作業場所から開く）。
- テスト: `ui/**/*.test.ts`（索引＋末尾は `chatLogDigest.test.ts`）。
