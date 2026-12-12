# パレット（`features/palette`）

キーで開いて探して移る一覧（⌘K）。開くのはコマンド `palette.open`（`ui/contributes.ts`）。受け入れ: `docs/features.md` の `LST-`。

## 地図
- `ui/CommandPalette`（描く）・`ui/usePaletteState.ts`（状態と操作）・`ui/sources.ts`: 探す対象 `paletteSources`（持ち主が登録: プロジェクト・チャット・ノート・画面・中の文。操作の行は `group` を持つコマンド）
- `ui/arrangeModel.ts`: 行の並べ方（打った言葉との合い方の点数の順。照合は `@shared/foundation/search/nameMatch` で、AI の探すツールも同じ関数を使う）
- `ui/pillModel.ts`: ピル（探す対象の付け外し）の計算。`ui/commandSources.ts`: 「操作」のピル（palette 自身が登録。行は `ui/commandSource.tsx`）
- 最近開いたもの: 覚える所 `ui/recents.ts`（`recordOpened`・`useOpenedHere`）・計算 `ui/recentModel.ts`・何も打たないときの行 `ui/recentItems.tsx`・見出し `ui/idleModel.ts`
- 行 `ui/PaletteRow.tsx`（右クリック・下の案内も）・計算 `ui/rowModel.ts`・⌘Enter `ui/keys.ts`
- チャットの中の文言の全文検索は `@/features/conversation/ui/search/SearchPanel`（開く関数 `openContentSearch`）
- ⇧⌘A（作業中・回答待ち・未読・下書き）は `@/features/chatList/ui/activeChats/`

## 決まり
- 探す対象は `paletteSources` で受ける（palette は機能を読まない）。ノートの一覧は探す対象に入れたときだけ読む。
- ⌘K は全体、⌘F はページの中（`@/foundation/ui/kit/usePageFind`）。ピントがチャットの中ならチャットの検索が先に受ける。
- 行の印・チップ・まとめ方はサイドバーと同じ（`StatusSlot`・`bucketChats`）。骨組みは `kit/floating/PaletteDialog`。
- 行の `text` は照合の名前（ぴったり・頭から合うかを見る）。番号つきの名前・パス・読み・英語は `aliases`、プロジェクトの名前などは `hint`（名前より低い手がかり）に入れる。
- 打ったときは種類の順でなく合い方の順。名前がぴったりの行は必ず先頭。種類ごとに 50 件まで（ほかの種類が押し出されないように）。
- 探す対象は仲間（`family`: 名前・画面の中。中の文は `search` を持つもの）と初めの値（`byDefault`）を持つ。ピルは仲間ごとの行。覚えるのはピルごとの ON / OFF（`pills`）で、覚えていないピルは初めの値。OFF の対象は何も打たないときも出さない。
- 「開いた」は、そのものを描く部品が `useOpenedHere`（見せている間は「いま見ているもの」）で、AI のツールの頼みは受け手が `byAi` を見て `recordOpened` で知らせる（チャットは `ChatScreen`・`chatTarget`、ノートは `NotePage`・`NotePopoutPage`・`noteTarget`）。続けて届いた同じものの知らせは 1 回に数える。行は `recent`（`RecentRef`）を持ち、何も打たないときの行は持ち主の行から引く（行がない = もう開けない・OFF・操作は出ない）。
- 何も打たないときは最近開いたもの、その下に `idleHeading` を持つ対象の行（画面の「このプロジェクトの画面」）。`recentOnly` の行は最近開いたものにだけ出す。
- 行の右のキーは `keys`（`null` は出さない）か `keyCommand`（利用者が変えたキー）。`keyCommand` の行は「キーを付ける」（`openShortcutRow`）を出す。⌘Enter・「別ウィンドウで開く」は `openInWindow` の行だけ（ほかの ⌘Enter は Enter と同じ）。枠はウィンドウに合わせる（`PaletteDialog.css`）。

## 落とし穴
- ↑↓ で選んだ行は見える所へ寄せる。
- テスト: `ui/arrangeModel.test.ts`・`ui/idleModel.test.ts`・`ui/pillModel.test.ts`・`ui/recentModel.test.ts`・`ui/rowModel.test.ts`・`@shared/foundation/search/nameMatch.test.ts`。
