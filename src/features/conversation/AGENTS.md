# 会話の画面（`features/conversation`）

1 つのチャットの画面・流れ・発言・ツールの行・作業中の様子・動き・承認・検索（パスは `ui/` から）。チャットの店は `src/features/chat/AGENTS.md`。受け入れ: `docs/features.md` の `CHT-`。

## 地図
- `screen/`: `ChatScreen` → 殻 `ChatShell` → 会話の欄 `ChatColumn`・操作 `createScreenActions`。見出しと「表示」は `display/`、キーは `keys.ts`・`chatHotkeys.ts`・`useReadControls`
- `timeline/`・`streaming/`: 項目 `ui/timelineItems.ts`・種類の表 `rowKinds.tsx`・仮想スクロール `useTimelineWindow`・付いていき `useFollowBottom`・書きかけ `StreamingReply`・子のチップ `childCardHosts.ts`
- `messages/`（`quotable.ts`・`SelectionAttach`・`selectionAttachModel.ts`）・`tools/`（`toolText`・`toolRowViewOf`・`commandOutputs.ts`）・`SideScope.tsx`（`SideScope`・`ToolPanelChatScope`）
- `working/`・`background/`・`todo/`・`activity/`・`approvals/`・`promptList/`・`find/`・`rewind/`（失敗を直す `failedTurnOf`・`FileRestoreDialog`）・`plan/`（`planReadyOf`）

## 決まり
- チャットの画面は `ChatScreen` 1 つ。置き場所の違いは `ChatHost` で受ける。店はチャットごとに 1 つ（読み込みと SSE は 1 回）。
- 部品は要るチャンネルだけ `useSyncExternalStore` で読む（記録は `defineChatSelector`、作業中は `TimelineBusyContext` で props に渡さない）。
- 途中の文は店から読む（不可視時は rAF を回さない）。操作は `TimelineNav` 等で配り、移動は `reveal(ID)` を待つ。
- 行は `toolText()`。拡張点は `toolRowViews`（`Card` は閉じても出す）・`messageActions`。
- 選択は「追加」、引用は `appendToDraft`。`ToolPanelChatScope`（`[data-tool-panel-scope]`。値だけ替える）が `ViewingChatContext` へ「いま見ているチャットに追加」。
- ツールパネルのノートのチャット（`ChatHost.inToolPanel`）は `SideSelectionAttach` を `excludeNoteChat` で外し、自身の `SelectionAttach`（`selectionAttachButtons`）で 3 ボタン＋「ノート ▾」を出す。`useMessageMenu` は子チャットを隠し、`AddToChatItems` は「いま見ている／ノートのチャットに追加」。
- 見出しはドラッグ領域にしない。文字は `--chat-fs-N`。承認の SQL は全文、質問は 1 問ずつ、拒否理由は `approvalDraftStore`。

## 落とし穴
- `ChatScreen` と殻は記録を読まない（隠れても殻ごと描き直す）。`ChatColumn` は `Activity` の hidden で止め（ノート・別ウィンドウは除く）、`resting` で外す（作業中・`keepAlive` 除く。`timelineView`）。
- `.timeline-row` が仮想スクロール単位（選択中・ピント・書く欄は残す）。読み足しは範囲の手前から、scrollTop 0 増加時のみ直す。
- 付いていきは大きさの知らせで（上へ戻す時は先に `holdUp`）。消すときは世代、差し替えで `streamGen` を進める。
- 動いているかは `stall.ts`。ToDo は会話替わりで締め、`promptListOf` 1 回。検索は Custom Highlight、区切りより前の行は `PastWorkplace`。
- テスト: `ui/**/*.test.ts`（索引＋末尾は `chatLogDigest.test.ts`）。
