# プロジェクトのグループ（`features/projects/{core,ui}/groups`）

プロジェクトを自分でまとめる（1 つのプロジェクトは 1 つのグループにだけ入る）。チャットのグループ（`features/groups`）とは別のもので、コードでは必ず `ProjectGroup`・`project_group` と書く。

## 地図
- 型と並びの計算 `@shared/projects/groups.ts`・取り決め `@shared/projects/groupContract.ts`
- 画面: 一覧の店 `store.ts`（`useProjectGroups`）・プロジェクトのドラッグ `useProjectDrag`（行き先 `projectDropPlan`）・見出しの並べ替え `useSlotReorder`・名前のバッジ `ProjectGroupChip`・作る / 名前を変える / 消す `groupActions`（消す確かめの選択の拡張点 `deleteChoices`）・欄 `ProjectGroupField`・見出しの右クリック `../ProjectGroupMenu`・絞り込み `useProjectGroupFilter`（計算は `../groupFilterModel`。印 `GroupFilterNotice`）
- コア: 表 `core/groups/schema.ts`・店 `store.ts`・手順 `service.ts`・ルート `routes.ts`

## 決まり
- グループの一覧と No Project Group の位置は、いつも `ProjectGroupLayout` の 1 つの値で読み、書き、知らせる（`project_groups`。手順の最後に 1 回。作ってすぐ入れるときだけ、プロジェクトの知らせより先）。店は書いても知らせない。
- 所属は `Project.group_id`（`null` は No Project Group。もうない ID も同じに扱う）。並びは全体で 1 つの `position` のままで、グループごとの番号は持たない。
- 所属だけを変える・アーカイブから戻すと、`position` を全体の最後にする（グループと固定で分けて並べるので、そのグループの最後になる）。位置を選んで落としたときは `PUT /api/projects/order` の `moved` で、所属と並びを一緒に書く。
- 並びを決める関数は `sidebarOrder` と `projectSections` の 2 つだけ（後者を平らにしたものが前者）。固定の順位は `projectRank`（落とす先の `projectDropPlan` も読む）。`layout` は省けない引数にして、渡し忘れを型の検査で見つける。
- 消すのは手順 `deleteProjectGroup` だけ: 上の機能の処理（`ProjectsApi.addGroupRemoval`）→ 中のプロジェクトを外す → 消す、を 1 つのトランザクションで行う。ゴミ箱のプロジェクトは外部キーで外し、知らせない（知らせると一覧に現れる）。画面は、聞くことを読めなければ消さない。
- 新しいグループの番号は No Project Group の位置も数えて決める。消しても、残りの番号は振り直さない（最後の 1 つを消したら、No Project Group の位置と画面の絞り込みを初めに戻す）。
- プロジェクトのドラッグは画面ごとに作らず `useProjectDrag` を使う（行き先・線の場所・写しに添えるグループの名前がそろう。出しているプロジェクトの ID を渡す）。前後を決める見出しの行には `data-drop-row` を付ける。並びの保存は `../projectOrder.ts`（`saveProjectOrder`・見出しは `saveProjectGroupOrder`）。
- 前のタグの並び順と絞り込みは、メインのウィンドウが起動のたびに引き継ぐ（画面 `legacyTags.ts`・コア `core/groups/legacyTags.ts`。並び順は `tag_order_pending` のときだけ効く）。
- 閉じたグループを開いて見せるのは、利用者が選んだときと開いている画面が変わった・同じチャットを開き直したときだけ（選んでいるプロジェクトの変化に結び付けると、起動や一覧の読み込みでも開く）。
