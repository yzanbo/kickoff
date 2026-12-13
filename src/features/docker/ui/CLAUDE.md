# Docker の画面（`features/docker/ui`）

ツールパネルの「Docker」・「全 Docker」と、⌘K のコンテナの節。

## 地図

| ファイル | 中身 |
|---|---|
| `useDocker.ts`・`useWatchedDocker.ts` | 状態と操作・「見ています」・取り直し（後者は全 Docker と共通） |
| `dockerActions.ts`・`DockerActionItems.tsx` | 操作の表（押せる条件と理由はここだけ）とメニューの項目 |
| `DockerTab`・`DockerComposeBlock`・`DockerServiceRow` | 一覧とその部品 |
| `DockerLogs`・`useDockerLog*.ts*`・`useLog*.ts` | ログの画面（`DockerLogView` は `DockerLogTarget` を受ける。外は共通のチャットへ渡す） |
| `allDocker/` | 全 Docker（欄の並びと文は `allDockerModel.ts`） |
| `dockerView.ts`・`dockerLogView.ts` | 表示の文と行の形（純粋） |
| `useOpenDockerDb.ts` | 「DB で開く」（受け手・ルート・案は database） |
| `paletteSource.tsx`・`dockerPaletteModel.ts`・`paletteSources.ts` | ⌘K のコンテナの節（ツールバーのプロジェクトの compose のサービスと、最近開いたもの。サービスの並びは AI と同じ `@shared/docker/services`）と計算・登録と AI の `open_tool_view` の開き方 `containerAiItem` |
| `useRevealDockerService.ts` | 頼み `dockerService` を受け、そのサービスの行までスクロールして光らせる（`DockerTab`） |

## 決まり

- ⌘K の行は「Docker」の画面と同じ一覧（`dockerList`）を、ピルが ON の間だけ読む（「見ています」は始めない。この Mac のアプリの中だけ）。ワークツリーの compose の行には作業場所のチップを付ける。
- サービスは compose の見出しのキーとサービスの名前で指す（取り直しても変わらない）。行の目印は `data-docker-service`（`dockerServiceMark`）。
- ↵ は行まで連れて行くだけで、ログ・操作は開かない（選ぶのは利用者）。もうないサービス・エンジンが止まっているときは画面を開くだけ。
