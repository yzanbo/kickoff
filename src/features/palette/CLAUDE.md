# パレット（`features/palette`）

キーで開いて探して移る一覧（⌘K）。開くのはコマンド `palette.open`（`ui/contributes.ts`）。受け入れ: `docs/features.md` の `LST-`。

## 地図
- `ui/CommandPalette`（描く）・`ui/usePaletteState.ts`（状態と操作）・`ui/sources.ts`: 探す対象 `paletteSources`（持ち主が登録。操作の行は `group` を持つコマンド）・画面の中のものの節 `ui/viewSections.tsx`（計算 `ui/sectionModel.ts`）
- 並べ方 `ui/arrangeModel.ts`（照合は `@shared/foundation/search/nameMatch`。AI の探すツールも同じ）
- ピル `ui/pillModel.ts`・「操作」のピル `ui/commandSources.ts`（行は `ui/commandSource.tsx`）
- 最近開いたもの: 覚える所 `ui/recents.ts`・計算 `ui/recentModel.ts`・何も打たないときの行 `ui/recentItems.tsx`・見出し `ui/idleModel.ts`
- 行 `ui/PaletteRow.tsx`（右クリック・下の案内も）・計算 `ui/rowModel.ts`・⌘Enter `ui/keys.ts`
- 全文検索は conversation の `search/SearchPanel`・⇧⌘A は chatList の `activeChats/`

## 決まり
- 探す対象は `paletteSources` で受ける（palette は機能を読まない）。対象は ON の間だけ読む。
- ⌘K は全体、⌘F はページの中（`@/foundation/ui/kit/usePageFind`）。ピントがチャットの中ならチャットの検索が先に受ける。
- 行の印・チップ・まとめ方はサイドバーと同じ（`StatusSlot`・`bucketChats`）。骨組みは `kit/floating/PaletteDialog`。
- 行の `text` は照合の名前（ぴったり・頭から合うかを見る）。番号つきの名前・パス・読み・英語は `aliases`、プロジェクトの名前などは `hint`、ブランチ名・グループ名・本文は `extras`（低い手がかり）。
- 打ったときは種類の順でなく合い方の順。名前がぴったりの行は必ず先頭（その中では `exactFirst` の行が先）。種類ごとに 50 件まで（ほかの種類を押し出さない）。
- 探す対象の仲間は形で決まる（名前 `useItems`・画面の中 `useSection`・中の文 `search`）。初めの値は `byDefault`。ピルは仲間ごとの行で、覚えるのはピルごとの ON / OFF（`pills`。覚えていなければ初めの値）。OFF の対象は何も打たないときも出さない。
- 画面の中のものは 2 文字から、名前の行の下に種類ごとの見出し（作業場所のチップ）と 3 件・「もっと見る」20 件・「すべて表示」で全部（スクロールで 100 件ずつ。開き直すと 3 件）。
- 「開いた」は描く部品が `useOpenedHere`（見せている間は「いま見ているもの」）、AI のツールの頼みは受け手が `byAi` を見て `recordOpened` で知らせる（例: `ChatScreen`）。画面の中のものは ⌘K・AI から開いたときだけ覚え、描く部品は `useShownHere`（見ているだけ）。続けて届いた同じものは 1 回に数える。行は `recent`（`RecentRef`）を持ち、何も打たないときの行は持ち主の行から引く（行がない = もう開けない・OFF・操作は出ない）。
- 何も打たないときは最近開いたもの、その下に `idleHeading` を持つ対象の行（画面の「このプロジェクトの画面」）。`recentOnly` の行は最近開いたものにだけ出す。
- 行の右のキーは `keys`（`null` は出さない）か `keyCommand`（変えたキー。「キーを付ける」`openShortcutRow` も出す）。⌘Enter・「別ウィンドウで開く」は `openInWindow` の行だけ（ほかは Enter と同じ）。枠はウィンドウに合わせる（`PaletteDialog.css`）。

## 落とし穴
- ↑↓ で選んだ行は見える所へ寄せる。
- 操作の行は開いたときに 1 回読む（ピントが ⌘K に移ると、見ているチャット・欄の相手が分からなくなる）。
- テスト: `ui/*.test.ts`・`@shared/foundation/search/nameMatch.test.ts`。
