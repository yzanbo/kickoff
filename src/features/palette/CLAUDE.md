# パレット（`features/palette`）

キーで開いて探して移る一覧（⌘K）と、AI が Kickoff の中を探して開くツール。開くのはコマンド `palette.open`（`ui/contributes.ts`）。受け入れ: `docs/features.md` の `LST-`。

## 地図
- `ui/`: ⌘K の部品・状態・並べ方・ピル・最近開いたもの（地図と、行・節の決まりは `ui/CLAUDE.md`）
- `core/`: AI の `search_kickoff`・`open_tool_view`・`open_settings`（`core/CLAUDE.md`）
- 照合は `@shared/foundation/search/nameMatch`、並べ方は `nameRank`（⌘K と AI の探すツールで同じ）。全文検索は conversation の `search/SearchPanel`・⇧⌘A は chatList の `activeChats/`
- 探す対象の持ち主: プロジェクト・画面・設定の欄と項目・ゴミ箱は projects、チャットは chatList、ノートとノート内の文言は notes、チャット内の文言は conversation、操作は palette（コマンドの `group`）。タスク・定型文・ファイル・コミット・ブランチ・コンテナ・DB・PR / Issue / CI・ブラウザのタブ・ターミナルはそれぞれの機能

## 決まり
- 探す対象は `paletteSources` で受ける（palette は機能を読まない）。対象は ON の間だけ読む。
- ⌘K は全体、⌘F はページの中（`@/foundation/ui/kit/usePageFind`）。ピントがチャットの中ならチャットの検索が先に受ける。
- 対象の仲間は形で決まる（名前 `useItems`・画面の中 `useSection`・中の文 `search`）。ピルは仲間ごとの行で、覚えるのはピルごとの ON / OFF（`pills`。覚えていなければ持ち主の `byDefault`）。OFF の対象は何も打たないときも出さない。
- 打ったときは種類の順でなく、合い方と使い方の点数の順（`arrangeModel.ts`）。名前がぴったりの行は必ず先頭（その中では `exactFirst` の行が先）。種類ごとに 50 件まで（ほかの種類を押し出さない）。中の文は名前の行の下。
- 使い方の点数は、最近・よく開いたもの（`opened`）と打った言葉と選んだ行の組（`picks`）で、古いほど軽い（`recentModel.ts`）。「最近開いたものをすべて消す」で両方を消し、右クリックの「最近開いたものから消す」はその行の分だけ消す。
- 何も打たないときは最近開いたもの（5 件・「もっと見る」で 20 件）と、その下に `idleHeading` を持つ対象の行（画面の「このプロジェクトの画面」）。
- 別ウィンドウでも ⌘K・⇧⌘A・全文検索はその上に開く（置き場は `windows: "both"`）。探す所は別ウィンドウが `useDeclareWindowPlace` で宣言し（チャットは前のタブのチャット・作業場所を持つものはその作業場所）、対象は `useWindowPlace`・projects の `useWindowProject` で読む。操作の行はそのウィンドウで押したときと同じ（本体に送る操作も出し、何もしない操作は出さない）。
- 行の右のキーは `keys`（`null` は出さない）か `keyCommand`（変えたキー。「キーを付ける」`openShortcutRow` も出す）。⌘Enter・「別ウィンドウで開く」は `openInWindow` の行だけ（ほかは Enter と同じ）。
- 枠はウィンドウに合わせ、同じ枠の ⇧⌘A・全文検索・DB の ⇧⌘O もそろえる（骨組みは `kit/floating/PaletteDialog`）。行の印・チップ・まとめ方はサイドバーと同じ（`StatusSlot`・`bucketChats`）。

## 落とし穴
- ↑↓ で選んだ行は見える所へ寄せる。
- 操作の行は開いたときに 1 回読む（ピントが ⌘K に移ると、見ているチャット・欄の相手が分からなくなる）。
- 対象を足すときは仲間とピルの初めの値（`byDefault`）を決め、`docs/features.md` に行を足す。
- テスト: `ui/*.test.ts`・`core/*.test.ts`・`@shared/foundation/search/name*.test.ts`。
