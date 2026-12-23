# プロジェクトのグループ（`features/projects/{core,ui}/groups`）

プロジェクトを自分でまとめる（1 つのプロジェクトは 1 つのグループにだけ入る）。チャットのグループ（`features/groups`）とは別のもので、コードでは必ず `ProjectGroup`・`project_group` と書く。

## 地図
- 型と並びの計算 `@shared/projects/groups.ts`・取り決め `@shared/projects/groupContract.ts`
- 画面: 一覧の店 `store.ts`（`useProjectGroups`）
- コア: 表 `core/groups/schema.ts`・店 `store.ts`・手順 `service.ts`・ルート `routes.ts`

## 決まり
- グループの一覧と No Project Group の位置は、いつも `ProjectGroupLayout` の 1 つの値で読み、書き、知らせる（`project_groups`。手順の最後に 1 回）。店は書いても知らせない。
- 所属は `Project.group_id`（`null` は No Project Group。もうない ID も同じに扱う）。並びは全体で 1 つの `position` のままで、グループごとの番号は持たない。
- 所属だけを変える・アーカイブから戻すと、`position` を全体の最後にする（グループと固定で分けて並べるので、そのグループの最後になる）。位置を選んで落としたときは `PUT /api/projects/order` の `moved` で、所属と並びを一緒に書く。
- 並びを決める関数は `sidebarOrder` と `projectSections` の 2 つだけ（後者を平らにしたものが前者）。`layout` は省けない引数にして、渡し忘れを型の検査で見つける。
- 新しいグループの番号は No Project Group の位置も数えて決める。消しても、残りの番号は振り直さない。
