# Git（`features/git`）

作業場所の Git とその画面。

## 地図
- `core/index.ts` が入口（`GitApi`。`status.ts`・`changes.ts`・`history.ts`・`compare.ts`・操作の表 `branches.ts`（`commitActions.ts`・`forcePush.ts` を広げる。共通は `actionKit.ts`）・プッシュ `push.ts`・`resetTrash.ts`（控えの参照 `trashRefs.ts`）・`repoLock.ts`・⌘K のコミット探し `commitSearch.ts`）。取り決めは `@shared/git/contract.ts`（ブランチの PR は github）、画面は `ui/api.ts`（地図は `ui/AGENTS.md`）。ファイルと検索は files。
- `core/tools.ts`: `open_diff`（`WORK_OPEN_PLACES` の `tool_panel`/`window`。省けば `fileOpenIn`）・`open_commit`（`workPathIn`）。`core/paletteItems.ts` のブランチは作業場所の手元のものだけ。
- 別ウィンドウ `ChangesPopoutPage` の「ツールパネルに戻す」（共通チャットは `noDock`）はツールパネル「変更」で選択。`DiffView`・`CommitFileAtView` は `data-quote-path`・`useCodeMenu` を持つ。

## 決まり
- ファイルとパスは土台の `workplaceFiles`（外を断る。保存は開いた時の指紋と比べて 409）。消すのはゴミ箱へ。
- ブランチ・タグの名前は「-」始まりを断る。マージ・リベース・プル・チェリーピック・リバートの衝突は失敗にせずファイルを返す。途中の操作の間はこれらとリセット・書き直しを断る。
- チェリーピック・リバートは選んだ全部を 1 回で渡し、マージが混ざれば `-m 1`。空なら全部取りやめて断る。ファイルを戻すは ref に無いものを消す（未追跡は消さない。改名は画面が新旧を渡す）。
- Git で管理しないプロジェクト（`repo: false`）の一覧・検索は土台の `plainFolder.ts`（中に何も作らない）。ワークツリー・差分・履歴は 400。
- リポジトリの中のフォルダのプロジェクト（`gitPrefix`）はそこから見たパスで返す。外にもステージしたものがあればコミットは 409。
- 取り込みとフォルダの変更は projects の `prepareImportedWorkspace`。登録済みかは実体のパスでも比べる（`projectAt`）。変えたらチャットは `workplaceMove.api.move` で移す。
- GitHub のアカウントは `runAsGitHubAccount` の中で gh に渡す（github が `k.workplace.projectScopes` に登録。ルートで渡さず、有効なアカウントも替えない）。git は remote に触る操作（`k.workplace.git`）だけにトークンを足す。GitHub とみなすホストは `@shared/foundation/codeHost.ts` の `GITHUB_HOSTS` だけ。
- 変更する操作はコアの `withRepoLock`（鍵は共通の .git）の中で。自動のフェッチを飛ばすかもコア（ぶつかると「cannot lock ref」）。
- プッシュの送り先は `docs/push.md`。名前を変えたら `onBranchRenamed`。消す前に `moveBases` を見る。
- ファイルが入れ替わる操作は作業中のチャット・未コミットの変更の注意を添える。マージ・リベースは見込みを、強制プッシュ・リセットは消えるコミットを先に出す（強制プッシュは確かめた位置でリース、リセットで外れたらゴミ箱へ）。衝突したら「変更で解決する」か「取りやめる」を選ぶ。
- 作者の印に外の画像を取らない。対話式のリベースは置かない（HEAD のメッセージだけ直す）。

## 落とし穴
- ⌘K のコミット探しは、解析と表記そろえの済んだ記録を作業場所ごとに 2 つまで・探さないまま 5 分まで覚える。鍵は範囲の参照の指す先（HEAD だけでは、ほかの作業場所のコミット・フェッチ・退避を拾えない）。
- 履歴と ⌘K は `LOG_REVISIONS` を共有（`--all` は控えの枝も出る）。`--follow` は改名をたどるため頭から読む。`git/log-through` は指定の行を含むページまで返す。
