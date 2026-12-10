# 左のサイドバー（`features/sidebar`）

上に新しいチャット・「全」の行・検索、その下にプロジェクトごとのチャットの一覧、左下に設定。まとめ方・並び・行の操作は chatList、プロジェクトの印・メニューは projects の `CLAUDE.md`。受け入れの一覧: `docs/features.md` の `LST-`。

## 地図
- `ui/Sidebar`・`useSidebar`（殻・開閉と幅）・`useProjectNav`・`ProjectNav`・`ProjectList`
- `ui/AllViewRows`（「全」の行・上の段の右クリック `NavRows`）・`AllViewsField`（設定）・`useAllViewsShown`・`allViewRowsModel.ts`
- `ui/ProjectListHead`・`SidebarViewTuner`・`viewFields.ts`（ビューの項目の表）・`inboxOrder.ts`・`WaitingInbox`（要対応）
- `ui/WorkspacePage`・`WorkspaceHead`・`useWorkspaceRows`・`sidebarHeads.tsx`・`sidebarTaskHeads.tsx`（タスク別）・`inboxHeads.tsx`（要対応）・`useWorkspaceDrops.ts`・`useChatRowRenderer.tsx`
- `ui/ChatRow`・`ChildChatRows`・`DraftRows`

## 決まり
- サイドバーは入れ物にしない（chat・projects・chatList・groups・panel を 1 方向に読む）。
- 全プロジェクトに効く設定は一覧の上の見出しに置く（⚙ の中のボタン 1 つに設定は 1 種類）。ビューの項目は `viewFields.ts` の表 1 つ。ビューは値の組を覚え、当てるときに各設定へ書く。
- 押し方はサイドバー全体で同じ: 名前より左（`pressedLeftOfName`）は開閉だけ、ほかは選び直して開く。
- ⌘ / Shift で選び始めるときは、開いているものも入れる（Finder と同じ）。選んでいる間は選んだ行だけを選択の地にする。子・孫も選べる。
- 閉じたまとまり（グループ・No Group・作業場所・状態・タスク・固定）の見出しには、中の状態ごとの数を `HeadCounts` で出す（開いていれば出さない。押すと開く）。要対応とアーカイブ済みには出さない。
- 上の「全」の行は projects の表 `allViews` から描く。行ごとの表示は `allViewsShown`（既定と違うものだけ覚える）。上の段の右クリックと設定の「表示」で切り替え、ビューには入れない（替えるたびに行が出入りする）。このウィンドウで使えない画面は出さない。
- 乗せたときだけ出す操作は作らない（まず右クリックの `useProjectMenu` に足す）。並べ替えは `useReorder`（要対応ではしない）、落とすと手動の並びにする。
- 見出しのカードの名前の前の印は、右クリックの「アイコンを表示」（`headIcon`。全プロジェクトで 1 つ）のとおりに出す（名前が切れても隠さない）。丸の列は印の中身（文字・画像）をいつも出す（`ProjectIcon`）。
- 言い方: 「〜順」は並べる順、「〜別」は見出しに分ける。
- 共通の枠（見出し「共通」）は並べ方によらず先頭（丸の列も）。チャットの行は空でも出す（`CommonChatsEmpty`）。ピン・並べ替えは出さない（チャットを落とせば共通へ移す。`projectChatDrop.ts`）。プロジェクトがないときも案内の上に出す。選んでいるプロジェクトの覚えがなければ `firstTargetOf`。

## 落とし穴
- 要対応の数と、閉じたまとまりの見出しの状態ごとの数（`familyCounts`）は子チャット（孫も）も数える（`useChatsWithChildren`）。
- ショートカットは、チャットが先に受けたら見ない（`defaultPrevented`）。
- 切り替えたプロジェクトは最後に見ていた画面で開く（覚えはウィンドウごと。別ウィンドウはメインのウィンドウに頼む。`projectScreen.ts`）。
- 下書きの本文は表示だけに使い、名前として保存しない。手動の並びではタブの列の位置に合わせて行の間に置く（固定した下書きは置かない）。
- テスト: `ui/*.test.ts`。
