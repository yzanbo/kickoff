# GitHub と CI（`features/github`）

ツールパネルの「GitHub」（issue・PR）と「CI」、PR の知らせ、全 GitHub、⌘K の PR・Issue・CI の実行。

## 地図

| ファイル | 中身 |
|---|---|
| `core/index.ts` | チャットの実行の環境変数（order 20。選んだアカウント） |
| `core/gh.ts`・`account.ts` | gh を動かす唯一の所（失敗の文 `ghFailureMessage`・つながらないか `ghUnreachable`）・アカウントの文脈 `runAsGitHubAccount` |
| `core/service.ts`・`ghApi.ts`・`ci.ts`・`mine.ts` | `GitHubService`（書き込みは `write`）・`CiService`・全 GitHub の上の欄 |
| `core/pulls.ts`・`routes/pulls.ts` | ブランチの PR。「プッシュして PR を作る」は `ui/pushPrItem.ts` |
| `core/remoteBranchCheck.ts` | GitHub 側のブランチを消してよいかの事実（`docs/worktrees.md`） |
| `core/prWatch.ts` | PR の見張り `WorktreePrWatch`（CI の失敗も見る） |
| `core/palette.ts`・`seen.ts`・`routes/palette.ts` | ⌘K: 最後に読んだもの（`SeenItems`）・検索・番号で引く・CI の実行の頁 |
| `core/paletteItems.ts` | palette の `open_tool_view` が指す PR・Issue・CI の実行（番号・URL で引く） |
| `core/itemLookup.ts` | ほかの機能がリポジトリと番号で PR・Issue の要約を引く（`GitHubApi.lookupItems`。連携先の外も。ホストごとに 1 回。失敗は投げず（つながらなければ `unreachable`）、覚えない）。連携先は `linkedRepo`（gh を呼ばない） |
| `ui/` | 画面（地図は `ui/AGENTS.md`） |

## 決まり

- この Mac のアプリの中だけ（`window.kickoff`。ブラウザ・スマホ・端末に出さない）。PR の知らせと片付けだけは端末にも開く（`ui/prNotice/AGENTS.md`）。
- 中身は DB に持たない（一覧は ETag で聞き直す）。書いたらそのプロジェクトの覚えを捨てる。
- ⌘K の「最後に読んだもの」（`SeenItems`）はコアのメモリにだけ置く（連携先ごとに issue と PR で 500 件、CI の実行 1,000 件。読んだのが古いものから押し出す）。読んだものを足し、GitHub に聞けないときはここから答える。連携先がなければ空。
- 全 GitHub の上の欄は連携先の中だけ。「自分に関わるもの」はアカウントごとに 1 回（役割は別名の検索。`githubMineQueries`）、「失敗している実行」はリポジトリごとに ETag で聞く。

## 落とし穴

- `gh api` の文字の変数は `-f`、数は `-F`（`-F` は `@` 始まりをファイルと読む）。REST の書き込みの本文は一時ファイルから（`send`）。304 は終わり値 1 なので状態の行で見分ける。
- まとめた GraphQL は 1 件がないだけで gh が終わり値 1 になる。答えた分は `GitHubPartialAnswer` の `data`（ない所は null）で読む。つながらなければ `GitHubUnreachable`（どちらも `Invalid`）。
- GitHub の項目・`ci_watch`・アーカイブを変えたら `prWatch.checkProject` で聞き直す。
- 実行中の CI があれば `CI_PENDING_REFRESH_MS` ごと、`ci_failed` でも取り直す。失敗の知らせは `notifications/AGENTS.md`。
- PR の状態の名前は `PR_STATE_LABELS`（gh の大文字は `prStateOf`）、issue・PR の状態の名前と色の種類は `@shared/github/itemState` の `githubItemStateOf`（印の形だけ `GitHubStateIcon`）、PR のブランチの元 → マージ先（フォークの元は「持ち主:ブランチ」）は同じ所の `githubPrBranches`、チェックの状態は `CiState` 1 つ（画面で文字列を分類しない）。
- ⌘K の番号だけの検索（`#12`）は、検索に出なければ番号で引いて先頭に足す（どちらかの種類を覚えていれば聞かない）。
- テスト: `setup()` の `ghFake`（`routes.github`・`routes.githubMine`・`routes.ci`・`routes.palette`）・`seen`・`ciView`・`allGitHubModel`・`itemLookup`（偽の `GitHubApi`）。
