# グループ（`features/groups`）

利用者が作るチャットのグループ（表 `chat_groups`）。受け入れの一覧: `docs/features/lst.md`。

## 地図
- `@shared/groups/contract.ts`・`core/routes.ts`・`core/db/groups.ts`・`core/index.ts`（`requireGroupOf`）
- `ui/groupDialogs.ts`（名前を聞く・作る `createGroup`・名前を変える `renameGroup`・確かめて消す `deleteGroup`。失敗はどれもお知らせで、`createGroup` は作れたかを返す）・名前の欄 `GroupNameInput`（長さの上限 `CHAT_GROUP_NAME_MAX` はコアと同じ）・`splitAtUngrouped`・projects の登録先 `projectChatGroups`（`ui/projectsPort.ts`）。見出しの操作（`useGroupActions`）・並べ替えと落とし先（`useGroupTargets`）は chatList

## 決まり
- ほかの機能は `core/index.ts` だけを読む。チャットを入れるグループは同じプロジェクトのもの（`requireGroupOf`）。
- 子チャットはグループに入らない（HTTP と AI のツールで同じ確かめ）。
- 「No Chat Group」の位置は、サイドバーとボードのグループの列で同じ設定（`ungroupedAt`）。読むのは sidebar・board でも、値を解く `ungroupedPosition` があるので groups が持つ（決まりは chatList の `AGENTS.md`）。サイドバーの並びで置くのは chatList の `arrangeBuckets` だけ（`splitAtUngrouped` を呼ぶ。タブの列は写さない）。
- その位置は、前にあるグループの ID で覚える（`spotAt`。`"last"` = いつもいちばん下・`null` = 覚えていない）。数で覚えると、グループを消す・作るたびに位置がずれる。読むときは、覚えたグループのうち、いまもあるものの数にする（並べ替えの途中でも飛ばない）。
- `useGroupMenu` の「◯ 件を既読にする」（chat の `BulkSeenItem`）は、開く側が右クリック・「…」で `read` に渡す（中のチャットを知っているのは開く場所）。
- サイドバーとボードは、作る・名前の変更・削除・並べ替えを `createGroup`・`useGroupActions`・`useGroupTargets` に任せ、`groupsApi` を直に呼ばない（検査 `list-shared-actions`）。並べ替えの保存は `saveGroupOrder` だけ（検査 `reorder-through-save`）。

## 落とし穴
- 消すときは中のチャットをグループなしに戻してから `group_deleted` を知らせる。
- テスト: `core/routes.test.ts`。
