# チャットのパネル（`features/chatPanel`）

チャットのタブの種類と、チャットを並べる欄（チャットのパネル `kanban`・右の欄 `agents`・別ウィンドウ `cwin`）。入れ物は `src/features/panel/AGENTS.md`。受け入れの一覧: `docs/features/lst.md`。別ウィンドウへの写しは `ui/AGENTS.md`。

## 地図
- `ui/chatTabKinds.ts`: チャット・新しいチャット・サブエージェント・子チャット・新しい子チャット（中身 `chatTabPages`・見た目 `chatTabFaces`（完了待ちの印は `docs/task-waits.md`）・右クリック `chatTabMenus`）
- `ui/chatSurfaces.ts`: 欄の決まり（並べ方 `ChatTabStrip`・ボタン `ChatPanelAdds`・「表示」 `ChatViewMenu`）・`startNewChat`・別ウィンドウの ⌘N `newChatInWindow`
- `ui/state/linkedTabs.ts`: サイドバーとの連動（`useLinkedTabs`・`linkedChatsExt`）・`usePanelChats`
- `ui/clusters/`: タブのまとまり（`useTabGrouping`・`useTabClusters`・`clusterTabs`）
- `ui/drafts/panelDrafts.ts`: 送る前の新しいチャットのタブ（`openNewChat`・`restoreDraftTabs`）
- `ui/shownChat.ts`: キー・⌘K で見ているチャット（ピントのある画面・欄の見ているタブ）に効く操作の相手（右の欄の開閉。chat へは `shownChatSources`）
- `ui/openTargets.ts`: 開く先 `chatWindow`（⌘K の ⌘Enter）

## 決まり
- 右の欄の「＋ ▾」はどのウィンドウも同じ: 新しい子チャット・子チャット・サブエージェント・`chatSideAdds`（ノートの最近）。ファイル・変更・プロジェクトの画面はツールパネルに開く。
- タブはチャットを持たず `useKnownChat` で ID から引く。右クリックはサイドバーの行と同じ `ChatMenuItems` / `DraftMenuItems`。
- サイドバーと連動したタブは一覧が届いてからそろえ、足すのは一覧のペイン（`home`）だけ（閉じずにそこへ戻す）。並びはサイドバーと同じ（`orderLikeSidebar`。No Chat Group の位置は写さない）。
- 送った新しいチャットのタブは同じ位置で置き換える（`replaceWithChat`）。右の欄の中身は `moveDraftSidePanel` で移す。
- まとまりはサイドバー・ボードと同じ `bucketChats` の決め方・キー・色・順。チップは一覧のペインだけ。タブをタスク・タスクなしへ落とすとつなぐ・外す（`planTaskDrop`。空のタスクは出さない・下書きは除く）。
- タブの項目は隠したものだけを覚え、まとまりのチップに出る項目はタブに出さない（サイドバーの行と同じ `headShownField`）。
- 下書きの中身は composer の店（`newChatDrafts.ts`）。タブは同じキーで指し、閉じたら種類の `dispose` が下書きと右の欄を捨てる。
- 新しいチャットの作成先をチップ `ProjectPicker`（見出しの項目で隠していても出す）で選び直すと、右クリックと同じ `moveDraftToProject` で移す先のパネルに開き直す（文・添付・名前・固定は残り、グループ・作業場所は初めから）。共通では作業場所のチップ・作業中の作業場所の確かめを出さない。

## 落とし穴
- 新しいチャットの作業場所がもうないワークツリーなら、確かめてから本体に直して知らせる（`useLiveWorktree`。下書きも。送ると断られるため）。
- 表示だけ消したタブは `dismissed` に覚えて出し直さず、一覧にないのに開いたチャットは `extra` で残す。アーカイブ・削除のあとは覚えない。
- 表示中のタブは URL にするが、URL がもうほかのプロジェクトの画面なら書かない（`board/shownTabUrl.ts`。移る途中に元の欄のタブを閉じても書かない）。初めて描いたときは変えない。
- チップの並べ替えとタブをまとまりへ落とすのは同じ枠なので `joinDropHandlers` でつなぐ。
