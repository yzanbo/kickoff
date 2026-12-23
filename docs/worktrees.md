# ワークツリーとブランチの決まり

作業場所・ワークツリー・ブランチの、いくつもの機能にまたがる細かい決まりと語彙。地図は `src/features/worktrees/AGENTS.md`・`src/features/git/AGENTS.md`、受け入れは `docs/features/code.md`。

## フォルダのないワークツリー

- フォルダの有無は `prunable` でなく `folderStateOf` で見る（ある・ない・同じ場所に別のもの）。`prunable` は、ロックの付いたものには付かず、同じ場所に別のリポジトリがあっても付かない。
- 記録を片付けるときは、その 1 件の管理フォルダだけを外す（`dropWorktreeRecord`）。`git worktree prune` はほかの件まで消し、`git worktree remove --force` は確かめた直後に戻ってきたフォルダを消す。
- フォルダのあるディスク（`/Volumes/<名前>`）が見えなければ、どの入口からも片付けない（`missingVolumeOf`。断るのは `WorktreeRemover` の中）。外れているだけの記録を外すと、つなぎ直しても git で使えない。
- 同じ場所にある別のフォルダには触らない（変更を数えない・ターミナルを止めない）。

## 消す前の控え

- ブランチを消すときは、取り込み済みでも必ず先を控えの参照に入れる（`refs/kickoff/trash/<id>/branch`）。squash でマージしてリモートのブランチも消すと、コミットを指すものがなくなり、git の掃除のあとは戻せない。注意の文に出す「失うコミットの数」とは別に決める。
- ブランチを消すのは `deleteSavedBranch` だけ（ワークツリーのないブランチは、それを包む `removeBranch`。取り出している作業場所があれば断る）。控えてから消すまでの間に先が進んでいたら、控えを消えた先に直す。直せなければ `BranchGoneError`（ブランチはもうない）で、フォルダを元へ戻さず、件と控えを残し、片付けを最後まで進めてから知らせる。

## ゴミ箱から戻す

- 戻す操作は、いまあるブランチの先を動かさない。控えのある件で、同じ名前のブランチが別のコミットにあれば断り、控えを残す（戻すと控えの参照を消すので、そのコミットがどこからもたどれなくなる）。戻し方は純粋な `restorePlan` が決める。
- ブランチだけを消した件・フォルダのないワークツリーを片付けた件は、種類 `branch`。戻すのはブランチだけで、ワークツリーは作らない。いまのブランチが控えのコミットを含んでいれば「もう戻っています」で終え、ブランチから外れていた件は `restored-<短い番号>` で作る。
- 途中の変更の控えのない、前の形のワークツリーの件も、同じにブランチだけを戻す。
- 種類を足したら DB の版を上げる。知らない種類の「戻す」は、何も戻さずに件だけを消す。

## GitHub 側のブランチ

- 消してよいかは `remoteVerdict`（`src/shared/worktrees/remoteBranch.ts`）だけが決める。要ることを 1 つでも聞けなければ消さない。消せるのは、GitHub 側の先が、マージ済みの PR に入った最後のコミットのままのときだけ。
- 相手はいつも手元と同じ名前（`remoteTargetOf`）。名前の違う追いかけ先（`develop` など）は相手にせず、「消しません」と添える。
- 事実を聞くのは github の `remoteBranchCheck.ts` で、worktrees の `remoteBranches`（`provide`）に登録する。確かめる相手は、消す命令の届くプッシュ用の URL で決める（2 つ以上なら確かめられない）。PR は、そのリポジトリ・fork の元・プロジェクトの連携先で見て、ほかの fork の同じ名前は除く。
- 一部だけの答え・続きのページ・20 秒の時間切れも「確かめられない」。「取り込み済みか」（`mergeChecks`）とは別の問いなので、答えを使い回さない。

- 消す命令を流すのは `RemoteBranches.remove` だけ。消す直前に全部を聞き直し、確かめたときの先のままのときだけ消す（`--force-with-lease`）。頼み（`RemoteDeleteRequest`）だけでは消せない。
- AI の `finish_worktree` は、`delete_remote` を付けたとき（利用者が GitHub 側も消してと頼んだとき）だけ GitHub 側を消す。確かめは消し始める前に、片付け中の印を付けずに待つ。待つ間に作業が始まったら予約のまま待ち、ブランチが替わったら GitHub 側は消さない。

## 裏の後片付け

- Docker・リモート・本体の pull・外付けからの写しは `WorktreeCleanups` が裏で続け、SSE `worktree_cleanup` で知らせる（なければ `removed`）。画面はトースト 1 つ、失敗はダイアログ（`window_id` のウィンドウ。ないならメイン）。
- フォルダのない後片付け（GitHub 側のブランチだけ）は `path` が `null`。呼び方は `cleanupSubjectText` の 1 か所で作る。同じフォルダか同じ GitHub 側のブランチを重ねて頼むと 409（`CleanupBusy`。ブランチはプロジェクトでなくリポジトリで見る）。
- 終了時は後片付けを `CLEANUP_SETTLE_MS` まで待ち（`lingering`）、打ち切った手順は `worktree_cleanup_leftovers` へ（次の起動でメインが知らせる）。外付けからの写しは起動時に続ける（写し終えるまで `details.place` は隠しフォルダ。戻す・消すは 409）。

## プッシュ

- 追いかけ先の名前が手元と違うプッシュ・PR は、送り先の指定（`PushDestination`）がなければコアが断る（`PUSH_TARGET_REQUIRED`）。黙って `develop` などへ送らない。決まりは `src/shared/git/pushTarget.ts`、送るのは `src/features/git/core/push.ts` だけ。
- 追いかけ先は土台の `trackingOf` で読む。`git status` の見出しは、リモートから消えたブランチでも名前を出し、手元のブランチの追跡とも見分けられない。
- リモートから消えた追いかけ先と、手元のブランチの追跡は、追いかけ先なしと同じに扱う（聞かずに同じ名前のブランチへ送る）。
- 作るブランチは元のブランチを追いかけない（`--no-track`）。追いかけると、はじめのプッシュが元のブランチに入る。
- PR は、GitHub の同じ名前のブランチが最新なら送らずに作る。比べる相手はプッシュ用の URL（取得用と違う設定がある）。
- 画面は送る直前に `git/push-target` を読んで聞く（覚えている状態では古い）。答えは見た追いかけ先と一緒に送り、断られたら 1 回だけ聞き直す（`sendPush`）。

## 語彙

| 画面の言葉 | コードの名前 | ひとこと |
|---|---|---|
| 作業場所 | `Workplace`・`WorkplaceKit`・`WorkplaceCreator` | 本体かワークツリーか |
| 作業場所を移す | `move_workplace`・`workplace_moved`・`workplace_resume` | チャットの作業場所を変える（続けられない AI は新しい会話） |
| ワークツリーの実行環境 / 後片付け / 片付け中 | `WorktreeEnv`・`WorktreeCleanups` / `cleaning`・`holdWorkplace` | ポート番号など / 消したあと裏で進む手順 / 消している間 |
| ポートの範囲 | `range_start`・`WORKTREE_RANGE_SIZE` | ワークツリーごとに割り当てる 100 個ずつのポート番号 |
| PR の知らせ / ボトムシート | `WorktreePrNotice` / `PrCleanupSheet` | マージ・クローズ / スマホの片付け |
| （フォルダの様子） | `FolderState`・`folderStateOf` | ワークツリーのフォルダがある・ない・別のものに替わった |
| ブランチ（ゴミ箱の種類） | `branch`・`BranchTrashDetails` | 消したブランチの控え。戻すとブランチだけを作り直す |
| 追いかけ先 / 送り先を選ぶ | `Tracking`・`trackingOf` / `PushTarget`・`PushDestination` | 手元のブランチがプル・プッシュの相手にするリモートのブランチ / 名前が手元と違うとき、プッシュの前に同じ名前か追いかけ先かを選ぶ |
| GitHub 側のブランチも消す | `RemoteBranchFacts`・`RemoteVerdict` | GitHub に確かめた事実と、そこから決めた「消せる・消せない理由」 |
| 未プッシュ / 消すと失う | `CHANGE_COUNT_LABELS`・`only_here` | 全変更の数。リモートにない / このブランチだけのコミット |
