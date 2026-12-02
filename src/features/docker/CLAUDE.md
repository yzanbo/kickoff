# Docker（`features/docker`）

右サイドバーの「Docker」（compose のサービスの一覧・操作・ログ・シェル）と「全 Docker」。

## 地図

| ファイル | 中身 |
|---|---|
| `core/list.ts`・`operations.ts`・`watch.ts` | 読み `DockerLister`（一覧のもとは同時 1 回＋1 秒）・操作 `DockerOperations`・events とログ `DockerWatch`。呼び方は `DockerCli`、compose の覚えは `ComposeConfigCache`。ほかの機能には `DockerApi` だけ |
| `core/outside.ts` | 全 Docker の数と、Kickoff の外のコンテナの操作 `DockerOutside` |
| `core/actions.ts`・`listing.ts`・`overview.ts` | 操作のコマンド・一覧の見出し・全 Docker の数と外のコンテナ（純粋） |
| `core/facts.ts`・`core/guard/` | AI の守りが見る様子・守り（`src/features/guard/CLAUDE.md`） |
| `ui/useDocker.ts`・`ui/useWatchedDocker.ts` | 状態と操作・「見ています」・取り直し（後者は全 Docker と共通） |
| `ui/dockerActions.ts`・`ui/DockerActionItems.tsx` | 操作の表（押せる条件と理由はここだけ）とメニューの項目 |
| `ui/DockerTab`・`ui/DockerComposeBlock`・`ui/DockerServiceRow` | 一覧とその部品 |
| `ui/DockerLogs`・`ui/useDockerLog*.ts*`・`ui/useLog*.ts` | ログの画面（`DockerLogView` は `DockerLogTarget` を受ける） |
| `ui/allDocker/` | 全 Docker（欄の並びと文は `allDockerModel.ts`） |
| `ui/dockerView.ts`・`ui/dockerLogView.ts` | 表示の文と行の形（純粋） |
| `ui/useOpenDockerDb.ts` | 「DB で開く」（受け手・受け口・案は database） |

## 決まり

- エンジンは管理せず `docker` コマンドだけ。DB は使わない。この Mac のアプリの中だけ（`window.kickoff` がなければ出さない）。口は端末に開かない。
- compose の設定は compose 自身に聞く（YAML を読まない）。どのプロジェクトかは `working_dir` の `deepestWorkplace`（Kickoff の外かも同じ前提の `ownerOf`）。
- 停止・再起動・片付けは `-p` だけで `/` から流す（ファイルのあるフォルダで流すと札付きが残る）。片付けに `-v` は付けない。外のコンテナも `/` から流し、片付けは止めてから `rm`（毎回聞く）。
- 操作は compose ごと（外はコンテナごと）に 1 つずつ（予約し、2 つ目は 409）。up は時間で打ち切らず［中止］で止める。
- 確かめを聞くのは元に戻せない操作だけ。別の作業場所と同じ組になる起動（409）は、コアの文で確かめてから `confirm_shared` で送り直す。
- docker events は画面の貸し出し（土台の `Lease`。キーはプロジェクトか全 Docker の `null`）の間だけ流す。ログは保存しない。

## 落とし穴

- ポートの取り合いで相手を止めたら、ぶつかったサービスは `--force-recreate` で作り直す（理由は `core/actions.ts`）。
- AI の守りが見る様子は時間で打ち切り、答えなければ通す側に倒す。
- 「見ています」は 20 秒ごと（コアは 45 秒届かなければ events を止める）。重なった取り直しは 1 回にまとめる（`dedupe: "trailing"`）。
- ログはつなぎ直したら持っている行を捨てる（コアが最新の 500 行から送り直す）。読み返している間は古い行を捨てない。エラー・警告は行の文字で見分ける。
- ログの色は土台の `ansi/`（CI のログと共通）。
- 操作の前後・events の変化では、覚えた一覧のもとを捨ててから `docker_changed` を出す（外の変化は `project_id: null`。全 Docker はどの値でも取り直す）。
- 部品の CSS は `DockerTab.css` でなく部品の隣に置く（全 Docker でも使う）。受け口は `@shared/docker/contract.ts`（`…/docker/db` は database）。
- テストは `core/routes*.test.ts`・`overview.test.ts`・`actions.test.ts`・database の `routes.dockerDb.test.ts`（`dockerFake`）。
