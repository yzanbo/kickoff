# パレットの画面（`features/palette/ui`）

⌘K の部品・状態・並べ方。機能全体の決まりは `../CLAUDE.md`。

## 地図
- `CommandPalette`（描く。対象ごとの hook は `SourceReport` が読む）・`usePaletteState.ts`（状態と操作）・`sources.ts`: 探す対象 `paletteSources`（持ち主が登録。仲間は `withFamily`。操作の行は `group` を持つコマンドで、`commandSources.ts`・行は `commandSource.tsx`）
- 一覧の組み立て `listModel.ts`・並べ方 `arrangeModel.ts`・ピル `pillModel.ts`・画面の中のものの節 `viewSections.tsx`（計算 `sectionModel.ts`）
- 最近開いたもの: 覚える所 `recents.ts`・計算 `recentModel.ts`・何も打たないときの行 `recentItems.tsx`・見出し `idleModel.ts`・保存 `storage.ts`
- 行 `PaletteRow.tsx`（右クリック・下の案内も）・計算 `rowModel.ts`・⌘Enter `keys.ts`・選ぶ行 `selectionModel.ts`

## 行
- `text` は照合の名前（ぴったり・頭から合うかを見る）。番号つきの名前・パス・読み・英語は `aliases`、プロジェクトの名前などは `hint`、ブランチ名・グループ名・本文は `extras`（低い手がかり）。
- `recent`（`RecentRef`）を持つ行は、選ぶと最近開いたものと打った言葉の組に入る。`recentOnly` の行は最近開いたものにだけ出す（ほかの作業場所・プロジェクトのもの）。

## 最近開いたもの
- 「開いた」は描く部品が `useOpenedHere`（見せている間は「いま見ているもの」）、AI のツールの頼みは受け手が `byAi` を見て `recordOpened` で知らせる（例: `ChatScreen`）。画面の中のものは ⌘K・AI から開いたときだけ覚え、描く部品は `useShownHere`（見ているだけ）。続けて届いた同じものは 1 回に数える（`MERGE_MS`。AI の印は残す）。
- プロジェクト・開いた作業場所（`worktree`）ごとに別のものとして覚える。何も打たないときの行は持ち主の行から引く（行がない = もう開けない・OFF・操作は出ない）。

## 画面の中のものの節
- 持ち主の `useSection(enabled, query, wanted)` が節を返す。2 文字から、名前の行の下に種類ごとの見出し（作業場所のチップ）と 3 件・「もっと見る」20 件・「すべて表示」で全部（スクロールで 100 件ずつ。開き直すと 3 件）。
- `wanted` は節に出したい数。続きの頁を読む持ち主は、照合で当たる行（`matchedCount`）がその数になるまで読む。
- 節の `unread` はまだ読んでいない続きの数（`null` は数が分からない続きで「以上」と出す。省けば続きはない）。`note` は見出しの右の知らせ。
- 照合の外で持ち主が見つけた行（`foundOutside`。GitHub の検索）は、照合した行の下に届いた順に足す（あとから届いても上の行を動かさない）。同じ鍵の行が照合で当たっていれば、照合した行のほうを出す。
- 選んでいる行は鍵で覚え、行が届いて位置が変わっても同じ行を選び続ける（その行がなくなったら位置のまま）。打った言葉を変えたら、対象の行と節が新しい言葉で届き直した並びの先頭を選ぶ（`SourceReport` は読んだときの言葉も渡す）。

## 落とし穴
- 節の値は、中身が変わらなければ同じものを返す（描くたびに別の値を返すと `SourceReport` が受け直し続け、描き直しが止まらない）。行は hook をすべて呼んだあとで作る。
- 一覧は ↑↓・ポインタで選び直しても求め直さない（`usePaletteList`・`usePills` に分けて React Compiler に入力で覚えさせる。`usePaletteState` の中で求めると描くたびに求め直す）。照合の作り置き `createFoldCache` は開いている間だけ持つ。
- テスト: `sectionModel`・`arrangeModel` ほか隣の `*.test.ts`。
