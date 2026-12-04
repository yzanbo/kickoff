# Git（`features/git`）

作業場所の Git とその画面。

## 地図
- `core/index.ts` が入口（`GitApi`。`status.ts`・`changes.ts`・`history.ts`・`compare.ts`・操作の表 `branches.ts`（`commitActions.ts`・`forcePush.ts` を広げる。共通は `actionKit.ts`）・`resetTrash.ts`（控えの参照 `trashRefs.ts`）・`repoLock.ts`）。取り決めは `@shared/git/contract.ts`（ブランチの PR は github）、画面は `ui/api.ts`。ファイルと検索は files。
- `core/tools.ts`: AI の `open_diff`・`open_commit`（パスは files の `workPathIn`）。
- `ui/`: files の口 `filesGit.ts`・変更・差分（`ChangesPane`・`DiffView`・`ChangedFiles`・`DiffStack`。表は土台 `diff/`）と、履歴（`ui/history/`。確かめの表 `BRANCH_ACTION_UI`・操作の窓 `GitCommandPalette`・右クリック `Commit*Menu`・詳細 `useHistoryDetail`。ワークツリーの印 `workplaceDecor`）。

## 決まり
- ファイルとパスは土台の `workplaceFiles`（外を断る。保存は開いた時の指紋と比べて 409）。消すのはゴミ箱へ。
- ブランチ・タグの名前は「-」始まりを断る。マージ・リベース・プル・チェリーピック・リバートの衝突は失敗にせずファイルを返す。途中の操作の間はこれらとリセット・書き直しを断る。
- チェリーピック・リバートは選んだ全部を 1 回で渡し、マージが混ざれば `-m 1`。空なら全部取りやめて断る。ファイルを戻すは ref に無いものを消す（未追跡は消さない。改名は画面が新旧を渡す）。
- Git で管理しないプロジェクト（`repo: false`）の一覧・検索は土台の `plainFolder.ts`（中に何も作らない）。ワークツリー・差分・履歴は 400。
- リポジトリの中のフォルダのプロジェクト（`gitPrefix`）はそこから見たパスで返す。外にもステージしたものがあればコミットは 409。
- 取り込みとフォルダの変更は projects の `prepareImportedWorkspace`。登録済みかは実体のパスでも比べる（`projectAt`）。変えたらチャットは `workplaceMove.api.move` で移す。
- GitHub のアカウントは `runAsGitHubAccount` の中で gh に渡す（github が `k.workplace.projectScopes` に登録。ルートで渡さず、有効なアカウントも替えない）。git は remote に触る操作（`k.workplace.git`）だけにトークンを足す。GitHub とみなすホストは `@shared/foundation/codeHost.ts` の `GITHUB_HOSTS` だけ。
- 変更する操作はコアの `withRepoLock`（鍵は共通の .git）の中で。自動のフェッチを飛ばすかもコア（ぶつかると「cannot lock ref」）。
- ファイルが入れ替わる操作は作業中のチャット・未コミットの変更の注意を添える。マージ・リベースは見込みを、強制プッシュ・リセットは消えるコミットを先に出す（強制プッシュは確かめた位置でリース、リセットで外れたらゴミ箱へ）。衝突したら「変更で解決する」か「取りやめる」を選ぶ。
- 作者の印に外の画像を取らない。対話式のリベースは置かない（HEAD のメッセージだけ直す）。

## 落とし穴
- Git の状態は作業場所ごとの店 `ui/statusStore.ts` 1 つ。知らせが続いても最初から 1.5 秒で取り直す。
- 差分の表の行のクラスは `line-add` など（タイムラインの `.diff-add` と別）。`ui:diff-layout` はどの差分でも共通。
- Git の外・未追跡・未保存の間は行の横の帯・変更の記録を出さない。
- 確認済みの印は差分の指紋（`diffFingerprint`）で覚え、変わったら外す。
- 操作の窓は閉じてから実行し、終わったら Git の状態（`applyStatus`）と履歴を取り直す。
- 履歴は `--all` で読まない（控え `refs/kickoff/` が枝で出る）。`--follow` は `--skip` で改名を見落とす（頭から読む）。
