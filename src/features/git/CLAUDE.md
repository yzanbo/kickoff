# Git（`features/git`）

作業場所の Git とその画面。

## 地図

- `core/index.ts` が入口（`GitApi`。`status.ts`・`changes.ts`・`history.ts`・比べる `compare.ts`・操作の表 `branches.ts`（コミットの操作 `commitActions.ts` を広げる。共通は `actionKit.ts`）・`repoLock.ts`）。取り決めは `@shared/git/contract.ts`（ブランチの PR は github）、画面は `ui/api.ts`。ファイルと検索は files、取り込みは projects の `core/workspace.ts`。
- `core/tools.ts`: AI の `open_diff`（パスは files の `workPathIn`）。
- `ui/`: files の口 `filesGit.ts`・変更・差分（`ChangesPane`・`DiffView`・`ChangedFiles`・`DiffStack`。表は土台 `diff/`）と、履歴（`ui/history/`。確かめの表 `BRANCH_ACTION_UI`・操作の窓 `GitCommandPalette`・コミットの右クリック `CommitMenu`・`CommitFileMenu`・複数 `CommitSelectionMenu`・比べる `CompareView`。ワークツリーの印は `workplaceDecor`）。

## 決まり

- ファイルの操作とパスの確かめは土台の `workplaceFiles`（外を断る。保存は開いたときの指紋と比べて 409）。消すのは Kickoff のゴミ箱へ。
- ブランチ・タグの名前は「-」始まりを断る。マージ・リベース・プル・チェリーピック・リバートは衝突で止まっても失敗にせず衝突したファイルを返す。途中の操作の間は、これらとリセットを断る。
- チェリーピック・リバートは選んだ全部を 1 回で渡し、マージが混ざれば `-m 1`。空になれば全部取りやめて断る。ファイルを戻すは ref に無いものを消す（未追跡は消さない。名前の変更は画面が新旧を渡す）。
- Git で管理していないプロジェクト（`repo: false`）の一覧と検索は土台の `workplace/plainFolder.ts`（中に何も作らない）。ワークツリー・差分・履歴は 400。
- リポジトリの中のフォルダのプロジェクト（`gitPrefix`）は、そのフォルダから見たパスで返す。外にもステージしたファイルがあればコミットは 409。
- 取り込みとフォルダの変更は `prepareImportedWorkspace`。登録済みかは実体のパスでも比べる（`projectAt`）。変えたらチャットは `workplaceMove.api.move` で移す。
- GitHub のアカウントは `runAsGitHubAccount` の中で gh に渡す（github が `k.workplace.projectScopes` に登録。ルートで渡さない・有効なアカウントは切り替えない）。git は remote に触る操作（`k.workplace.git`）だけにトークンを足す。
- GitHub として扱うホストは `@shared/foundation/codeHost.ts` の `GITHUB_HOSTS` だけ。
- 変更する操作はコアの `withRepoLock`（鍵は共通の .git）の中で。自動のフェッチを飛ばすかもコア（ぶつかると「cannot lock ref」）。
- ファイルが入れ替わる操作は、作業中のチャット・コミットしていない変更の注意を添えて確かめる。マージ・リベースは先に見込みを出す。衝突したら「変更で解決する」か「取りやめる」を選ぶ。
- 作者の印に外の画像を取りに行かない。対話式のリベースは置かない。

## 落とし穴

- Git の状態は作業場所ごとの店 `ui/statusStore.ts` 1 つ。知らせが続いても最初から 1.5 秒で取り直す。
- 差分の表の行のクラスは `line-add` など（タイムラインの `.diff-add` とは別）。`ui:diff-layout` は差分のどこでも共通。
- Git の外・未追跡・未保存の間は、行の横の帯・変更の記録を出さない。
- 確認済みの印は差分の指紋（`diffFingerprint`）で覚え、変わったら外す。
- 操作の窓は閉じてから実行する。終わったら Git の状態（`applyStatus`）と履歴を取り直す。
- 履歴は `--all` で読まない（控え `refs/kickoff/` が枝で出る）。
- テスト: `core/routes.*.test.ts`・`ui/**/*.test.ts`。
