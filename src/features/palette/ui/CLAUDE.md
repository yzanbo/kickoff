# パレットの画面（`features/palette/ui`）

⌘K の部品・状態・並べ方。機能全体の決まりは `../CLAUDE.md`。

## 地図
- `CommandPalette`（描く）・`usePaletteState.ts`（状態と操作）・`sources.ts`: 探す対象 `paletteSources`（持ち主が登録。操作の行は `group` を持つコマンド）
- 画面の中のものの節 `viewSections.tsx`（計算 `sectionModel.ts`）・並べ方 `arrangeModel.ts`
- ピル `pillModel.ts`・「操作」のピル `commandSources.ts`（行は `commandSource.tsx`）
- 最近開いたもの: 覚える所 `recents.ts`・計算 `recentModel.ts`・何も打たないときの行 `recentItems.tsx`・見出し `idleModel.ts`
- 行 `PaletteRow.tsx`（右クリック・下の案内も）・計算 `rowModel.ts`・⌘Enter `keys.ts`

## 画面の中のものの節
- 持ち主の `useSection(enabled, query, wanted)` が節を返す。2 文字から、名前の行の下に種類ごとの見出し（作業場所のチップ）と 3 件・「もっと見る」20 件・「すべて表示」で全部（スクロールで 100 件ずつ。開き直すと 3 件）。
- `wanted` は節に出したい数。続きの頁を読む持ち主は、照合で当たる行（`matchedCount`）がその数になるまで読む。
- 節の `unread` はまだ読んでいない続きの数（`null` は数が分からない続きで「以上」と出す。省けば続きはない）。`note` は見出しの右の知らせ。
- 照合の外で持ち主が見つけた行（`foundOutside`。GitHub の検索）は、照合した行の下に届いた順に足す（あとから届いても上の行を動かさない）。同じ鍵の行が照合で当たっていれば、照合した行のほうを出す。
- 選んでいる行は鍵で覚え、行が届いて位置が変わっても同じ行を選び続ける（その行がなくなったら位置のまま）。

## 落とし穴
- 節の値は、中身が変わらなければ同じものを返す（描くたびに別の値を返すと `ViewRows` が受け直し続け、描き直しが止まらない）。行は hook をすべて呼んだあとで作る。
- テスト: `sectionModel`・`arrangeModel` ほか隣の `*.test.ts`。
