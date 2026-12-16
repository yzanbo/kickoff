# GitHub と CI の画面（`features/github/ui`）

ツールパネルの「GitHub」「CI」、PR の知らせ、全 GitHub、⌘K の PR・Issue・CI の実行の節。

## 地図

| ファイル | 中身 |
|---|---|
| `GitHubTab`・`useGitHubList`・`GitHubFilterBar` | 一覧と絞り込み（検索の文は `@shared/github/searchQuery`） |
| `useGitHubDetail`・`GitHubDetail`・`GitHubPullChanges`・`GitHubHtml` | 中身・PR の変更（git の `DiffStack`）・本文 |
| `githubHandoff.ts`・`githubPrompt.ts` | AI に渡す |
| `MergeDialog`・`githubCheckout.ts`・`GitHubReview.tsx` | 書く操作 |
| `ci/`・`prNotice/` | CI の画面・PR の知らせ（`prNotice/AGENTS.md`）。ほかの機能は行き先 `githubItem`・`ciRun` で開く |
| `allGitHub/` | 全 GitHub の画面（並び `allGitHubModel.ts`） |
| `paletteSources.ts`・`githubItemPaletteSource.tsx`・`ci/ciRunPaletteSource.tsx` | ⌘K の PR・Issue・CI の実行の節（同じ形の hook は `githubPaletteHooks.ts`、計算は `githubPaletteModel.ts`、API は `api/palette.ts`）と AI の `open_tool_view` の開き方（`githubItemAiItem`・`ciRunAiItem`） |

## 決まり

- 絞り込みと開いているものはプロジェクトごとにツールパネルで覚える（`github:filters`・`github:selected`）。全 GitHub は別（place `"allGitHub"`・`onSelectItem`）。個別詳細の取得失敗時は `GitHubDetail` の `fallbackUrl` から URL を開ける。`index.ts` から `IssueFromTextItem` と `GitHubStateIcon`（状態の印）を公開する。
- AI に渡すのは入力欄に入れるだけ。チップは外から来た中身（`uploadsApi.capture`）。選んだ文は引用にしてチップにしない。
- 書くボタンは GitHub が許すときだけ出す（`viewer`・`can_*`）。マージはいつも確認し、見ていた `head_sha` で頼む。
- ダイアログは `openNewIssue`・`openMergeDialog`（タブの外からも）。
- 2 欄は土台の `ListDetail`（最小幅 `DETAIL_MIN_WIDTH`）。CI の行は GitHub の画面のクラス、ログの色は `AnsiText`。
- ⌘K の節（画面の中の仲間・初めは OFF・この Mac のアプリの中だけ）: コアが最後に読んだもの（`seen`。PR と Issue は `useGitHubSeen` の 1 回の読みを分け合う）を照合してすぐ出し、打つのが止まってから GitHub の検索の行を節の下に足す（`foundOutside`）。GitHub に聞けなければ前に読んだものだけで、見出しの右にそう出す。
- 続きは、PR・Issue が GitHub の検索の 1,000 件まで（`searchRest`。前に読んだもので当たった行は残りから引く）。CI の実行は文で探す API がないので、新しい 1,000 件まで頁を読んで照合する（`ciRest`。数が分からない続きは「以上」）。
- ↵ は `openGitHubItem`・`openCiRun` で選んでから画面を開き（AI のツールも同じ）、⌘↵ は選んでから画面の別ウィンドウ（開き方は引数で渡す）。最近開いたものの行き先は `githubItem`・`ciRun` で、画面は見せている間 `useShownHere`。

## 落とし穴

- 本文の HTML は `GitHubHtml` が DOMPurify で整える（input は押せない checkbox だけ）。画像は CSP の `img-src` のホストだけ（Enterprise はそのホストも足す）。非公開の画像はコアから読む。
- 覚えた中身（`githubCachedDetail`）は、頼みの番号でなく、未表示の同じものかで受ける。
- レビューの行は `reviewLines.ts` が差分の表の `DIFF_ROW_ATTRS` で読む。
- ⌘K の節の行は hook をすべて呼んだあとで作る（hook の前や hook を呼ばない `use…` で作ると React Compiler が覚えず、描くたびに別の行になって ⌘K が節を受け直し続ける）。続きは `useLoadMoreWhileShort` で読む（判断は `useEffectEvent` にし、読める間かを依存に入れる）。
- テスト: `githubPaletteModel`・`githubFilters` ほか隣の `*.test.ts`。
