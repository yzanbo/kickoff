# チャットのパネルの別ウィンドウへの写し（`features/chatPanel/ui`）

メインのウィンドウのパネルの様子を、別ウィンドウへ写す・送るところ。ほかの決まりは `src/features/chatPanel/AGENTS.md`。

## 地図
- `panelFollow.ts`: サイドバーの別ウィンドウへ写す（下書きのタブの欄と位置・右の欄で見えている子チャット。種類の follow）
- `childChatsRelay.ts`: 右の欄で見えている子チャットを、ツールパネルの別ウィンドウ・画面だけの別ウィンドウへ送る・受ける（送るのは sidebar の `popoutHosts.ts` から `publishVisibleChildChats`。受けるのは殻の `chatPanel.visibleChildChats`）
- `visibleChildChats.ts`: 右の欄で見えている子チャット `useVisibleChildChats`（サイドバーの子チャットの行）・中央のチャットの ID を渡して読む `useVisibleChildChatsOf`（`RouteContext` の外の殻からも読める。タスクの一覧の灰色の行と開閉の覚え）。別ウィンドウでは写し・届いた並びを読む（`visibleChildIdsOf`）

## 落とし穴
- `panelFollow` は受けたウィンドウのパネルを写しの店にする（`setPanelReplica`）ので、パネルを自分で持つウィンドウ（ツールパネルの別ウィンドウ・画面だけの別ウィンドウ）には付けない。それらのウィンドウへは `childChatsRelay.ts` で子チャットだけを送る。
- 子チャットは時計でまとめずに、変わるたびすぐ送る。子チャットを開く操作は右の欄を先に変え、中央の URL が後から届くので、すぐ送れば別ウィンドウで親と子が同時に見える。
- 受けるのはツールパネルの別ウィンドウ・画面だけの別ウィンドウだけ。ほかの別ウィンドウは、送るのが止まると古い並びが残る。
