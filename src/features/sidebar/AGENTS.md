# 左のサイドバー（`features/sidebar`）

上に新しいチャット・「全」の行・検索、下にプロジェクトごとの一覧と設定。まとめ方・並び・行の操作は chatList、プロジェクトの印・メニューは projects の `AGENTS.md`。受け入れ: `docs/features/lst.md`、変え方: `docs/chat-lists.md`。

## 地図（`ui/`）
- 殻と出し分け: `Sidebar`・`ProjectNav`・`ProjectList`（`navLayoutModel`・`navSectionsModel`）・上の行 `NavRows`・ビュー（11 項目の入口 `viewSettings`・表 `viewFields`）
- プロジェクト: `useProjectNav`（役目ごとの `useProject*` を組む）
- まとまりと行: 行の表 `rowTableModel` などを `useWorkspaceRows` が作り、`WorkspacePage`・`BucketTree`（見出し `*Heads.tsx`）・`ChatRow`（`docs/task-waits.md`・`docs/task-progress.md`）・`ChildChatRows` が描く。要対応 `WaitingInbox`
- 落とし先: 表 `sidebarDrops`・`rowDropModel`・`useWorkspaceDrops`・`projectChatDrop`
- キーの操作: 店 `sidebarStores`・並び `rowOrderModel`・ピント `rowFocus`・メニュー `SidebarRowMenu`

## 決まり
- サイドバーは入れ物にしない（chat・projects・chatList・groups・panel を 1 方向に読む）。
- 行の置き場・隠す項目・落とし先の種類・子の行・開閉は行の表が決め、部品は描くだけ。行は行のキー（`data-row-key`。子は `list/12/34`）で指す。表と枠は描いた直後に店へ置き、キーを押したときだけ読む（chatList の決まり）。
- 行の一覧は `ChatRowList` で描く（手で `.map` を書かない）。
- 全プロジェクトに効く設定は一覧の上の見出しに置く（⚙ の中のボタン 1 つに設定は 1 種類）。ビューは値の組を覚え、当てるときに各設定へ書く。
- 押し方はサイドバー全体で同じ: 名前より左（`pressedLeftOfName`）は開閉だけ、ほかは選び直して開く。
- 選び始めは開いているものも入れ、選んでいる間は選んだ行だけを選択の地にする。子・孫も選べる。
- 閉じたまとまりの見出し（要対応・アーカイブ済みを除く）は中の状態ごとの数を `HeadCounts` で出す。
- 新しいチャット・「全」の行・検索は右クリックと設定の「表示」で切り替える（ビュー外。`allViewsShown`。全部隠せば区切り線も消す）。
- 乗せたときだけ出す操作は作らない（右クリックの `useProjectMenu` に足す）。要対応では並べ替えない。空の No Chat Group は運ぶ間だけ出す。
- 見出しのカードの印は「アイコンを表示」（`headIcon`。全プロジェクトで 1 つ）のとおり（名前が切れても隠さない）。丸の列はいつも出す（`ProjectIcon`）。
- 「〜順」は並べる順、「〜別」は見出しに分ける。
- 共通の枠は並べ方によらず先頭（丸の列も）。行は空でも出し（`CommonChatsEmpty`）、ピン・並べ替えは出さない（落とせば共通へ移す）。プロジェクトがないときも出す。
- ウィンドウをまたぐ値: 選んでいるプロジェクトは全ウィンドウで同じ保存の値が正で、写しを持たない（`currentProjectModel`）。開いた画面のプロジェクトをサイドバーで出せないときは、それを覚えておかず保存の値に従う。切り替えて開く最後の画面はメインのウィンドウだけが覚える（`projectScreen`）。別ウィンドウの画面は写し（`useMainWindowRoute`）。

## 落とし穴
- 要対応の数と、見出しの状態ごとの数（`familyCounts`）は子チャット（孫も）も数える（`useChatsWithChildren`）。
- キーは、チャットが先に受けたら見ない（`defaultPrevented`）。
- 下書きの本文は表示だけに使い、名前に保存しない。手動の並びではタブの列の位置に合わせて行の間に置く（固定した下書きは置かない）。
