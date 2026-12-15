# 会話の画面（`features/conversation`）

1 つのチャットの画面・流れ・発言・ツールの行・作業中の様子・動き・承認・検索（パスは `ui/` から）。チャットの店は `src/features/chat/AGENTS.md`。受け入れ: `docs/features.md` の `CHT-`。

## 地図
- `screen/`: `ChatScreen` → 殻 `ChatShell` → 会話の欄 `ChatColumn`・操作 `createScreenActions`。見出しと「表示」は `display/`、キーは `keys.ts`・`chatHotkeys.ts`・`useReadControls`
- `timeline/`・`streaming/`: 項目 `ui/timelineItems.ts`・種類の表 `rowKinds.tsx`・仮想スクロール `useTimelineWindow`・付いていき `useFollowBottom`・書きかけ `StreamingReply`・子のチップ `childCardHosts.ts`
- `messages/`（引用 `quotable.ts`）・`tools/`（`toolText`・`toolRowViewOf`・出力の店 `commandOutputs.ts`）
- `working/`・`background/`・`todo/`・`activity/`・`approvals/`・`promptList/`・`find/`・`rewind/`（失敗を直す `failedTurnOf`・`FileRestoreDialog`）・`plan/`（`planReadyOf`）

## 決まり
- チャットの画面は `ChatScreen` 1 つ。置き場所の違いは `ChatHost` で受ける。店はチャットごとに 1 つ（読み込みと SSE は 1 回）。
- 部品は要るチャンネルだけ `useSyncExternalStore` で読む。記録から作るものは持ち主の `defineChatSelector` で読み、記録の配列・流れ全体に効く値を項目の props で渡さない（作業中かは `TimelineBusyContext`）。制限の警告・操作は `chat/ui` を用い、`DraftChatPage` は `restrictionNotice` を受け取る。
- 途中の文は state・props に持たず店から読む（非表示時は rAF を回さない）。
- 操作は `TimelineNav` 等で配る（props 中継・DOM 探索しない）。移動は `reveal(ID)` 完了後。
- 文言は `toolText()`（生 JSON 不可）。拡張点は `toolRowViews`（`Card` は閉じても表示）・`messageActions`。選択は「追加」（「添付」はファイル全体）。引用は `appendToDraft`。
- 見出しは非ドラッグ領域、文字は `--chat-fs-N`。承認は全文、質問は 1 問ずつ、拒否理由は同欄（下書きは `approvalDraftStore`）。

## 落とし穴
- `ChatScreen`/殻は記録を読まない。`ChatColumn` は `Activity` hidden で止め `resting` で外す（`timelineView` で戻す）。
- 項目単位 `.timeline-row`（`content-visibility`）。範囲外は実測高さ/見積もり箱。選択・ピント・入力欄ありは残す。
- 読み足しは範囲手前から、スクロール位置はアンカー任せ（上端増加時のみ補正）。追従はサイズ変更通知、上戻し時は `holdUp`。
- 途中消去は通知せず世代、`streamGen` で確定と消去を同時描画。印/HTML タグは `cjkFlanking`/`htmlAllowlist`。
- 停滞は `stall.ts`。中断は裏作業停止確認後。指示一覧は `promptListOf` 1 回。
- ToDo（`todo/`・計算は `@shared/chat/todoList*` と `todoChipModel.ts`）は 5 状態で、`cancelled` を数から外し、未解決の `failed` は持ち越して手で「直すよう頼む」「できたにする」「戻す」「隠す」を行える。
- 検索ハイライトは CSS Custom Highlight API（DOM 非改変・正規表現非サーバー実行）。`visual` の検索（`ChatFind`）は新しい図の `VisualLead` と最新題名のみ対象にし、装飾・コード・過去図・サブ図（`data-no-find`）は `SKIP`。
- `visual` は `planVisualBindings` で未知ラッパー置換し、作業終了後（`result`）の未紐づけ分は「描いた AI は不明」で末尾出し（`VisualLead` 右クリックは `#ev-<id>`）。
- 区切りより前の行は `PastWorkplace`。テスト: `ui/**/*.test.ts`（索引＋末尾 `chatLogDigest.test.ts`）。
