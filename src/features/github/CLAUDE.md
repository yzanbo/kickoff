# GitHub と CI（`features/github`）

ツールパネルの「GitHub」（issue・PR）と「CI」、PR の知らせ、全 GitHub。

## 地図

| ファイル | 中身 |
|---|---|
| `core/index.ts` | チャットの実行の環境変数（order 20。選んだアカウント） |
| `core/gh.ts`・`account.ts` | gh を動かす唯一の所（失敗の文 `ghFailureMessage`）・アカウントの文脈 `runAsGitHubAccount` |
| `core/service.ts`・`ghApi.ts`・`ci.ts`・`mine.ts` | `GitHubService`（書き込みは `write`）・`CiService`・全 GitHub の上の欄 |
| `core/pulls.ts`・`routes/pulls.ts` | ブランチの PR。「プッシュして PR を作る」は `ui/pushPrItem.ts` |
| `core/prWatch.ts` | PR の見張り `WorktreePrWatch`（CI の失敗も見る） |
| `ui/GitHubTab`・`useGitHubList`・`GitHubFilterBar` | 一覧と絞り込み（検索の文は `@shared/github/searchQuery`） |
| `ui/useGitHubDetail`・`GitHubDetail`・`GitHubPullChanges`・`GitHubHtml` | 中身・PR の変更（git の `DiffStack`）・本文 |
| `ui/githubHandoff.ts`・`githubPrompt.ts` | AI に渡す |
| `ui/MergeDialog`・`githubCheckout.ts`・`GitHubReview.tsx` | 書く操作 |
| `ui/ci/`・`ui/prNotice/` | CI の画面・PR の知らせ（`ui/prNotice/CLAUDE.md`）。ほかの機能は行き先 `githubItem`・`ciRun` で開く |
| `ui/allGitHub/` | 全 GitHub の画面（並び `allGitHubModel.ts`） |

## 決まり

- この Mac のアプリの中だけ（`window.kickoff`。ブラウザ・スマホ・端末に出さない）。PR の知らせと片付けだけは端末にも開く（`ui/prNotice/CLAUDE.md`）。
- 中身は DB に持たない（一覧は ETag で聞き直す）。書いたらそのプロジェクトの覚えを捨てる。
- 絞り込みと開いているものはプロジェクトごとに覚え、タブと右の欄で同じ値（`github:filters`・`github:selected`）。全 GitHub は別（place `"allGitHub"`。中の #番号もその右で開く `onSelectItem`）。
- 全 GitHub の上の欄は連携先の中だけ。「自分に関わるもの」はアカウントごとに 1 回（役割は別名の検索。`githubMineQueries`）、「失敗している実行」はリポジトリごとに ETag で聞く。
- AI に渡すのは入力欄に入れるだけ。チップは外から来た中身（`uploadsApi.capture`）。選んだ文は引用にしてチップにしない。
- 書くボタンは GitHub が許すときだけ出す（`viewer`・`can_*`）。マージはいつも確認し、見ていた `head_sha` で頼む。
- ダイアログは `openNewIssue`・`openMergeDialog`（タブの外からも）。
- 2 欄は土台の `ListDetail`（最小幅 `DETAIL_MIN_WIDTH`）。CI の行は GitHub の画面のクラス、ログの色は `AnsiText`。

## 落とし穴

- `gh api` の文字の変数は `-f`、数は `-F`（`-F` は `@` 始まりをファイルと読む）。REST の書き込みの本文は一時ファイルから（`send`）。304 は終わり値 1 なので状態の行で見分ける。
- GitHub の項目・`ci_watch`・アーカイブを変えたら `prWatch.checkProject` で聞き直す。
- 本文の HTML は `GitHubHtml` が DOMPurify で整える（input は押せない checkbox だけ）。画像は CSP の `img-src` のホストだけ（Enterprise はそのホストも足す）。非公開の画像はコアから読む。
- 覚えた中身（`githubCachedDetail`）は、頼みの番号でなく、未表示の同じものかで受ける。
- 実行中の CI があれば `CI_PENDING_REFRESH_MS` ごと、`ci_failed` でも取り直す。失敗の知らせは `notifications/CLAUDE.md`。
- PR の状態の名前は `PR_STATE_LABELS`（gh の大文字は `prStateOf`）、チェックの状態は `CiState` 1 つ（画面で文字列を分類しない）。
- レビューの行は `reviewLines.ts` が差分の表の `DIFF_ROW_ATTRS` で読む。
- テスト: `setup()` の `ghFake`（`routes.github`・`routes.githubMine`・`routes.ci`）・`ciView`・`allGitHubModel`。
