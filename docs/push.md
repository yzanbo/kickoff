# プッシュと PR の相手の決まり

手元のブランチを、どのリモートのどのブランチへ送り、どの PR と結び付けるか（git・github・worktrees にまたがる）。地図は `src/features/git/AGENTS.md`・`src/features/github/AGENTS.md`、語彙は `docs/worktrees.md`。

## プッシュ

- 追いかけ先の名前が手元と違うプッシュ・PR は、送り先の指定（`PushDestination`）がなければコアが断る（`PUSH_TARGET_REQUIRED`）。黙って `develop` などへ送らない。決まりは `src/shared/git/pushTarget.ts`、送るのは `src/features/git/core/push.ts` だけ。
- 追いかけ先は土台の `trackingOf` で読む（`git status` の見出しは、リモートから消えたものも、手元のブランチの追跡も見分けられない）。その 2 つは追いかけ先なしと同じに扱い、同じ名前のブランチへ送る。「履歴」も同じで（`trackedRefOf`）、短い名前では git に渡さない。
- 同じ名前のブランチを公開するリモートは `publishRemoteOf`（`origin`、なければ 1 つだけのリモート。2 つ以上で `origin` がなければ断る）。GitHub 側の相手（`remoteTargetOf`）も同じ関数で決める。
- 送る側も受ける側も `refs/heads/…` の完全な名前で書く。短い名前だと、利用者の設定（`push.default`・`remote.<名前>.push`）で行き先が変わり、同じ名前のタグがあると送れない。
- プッシュできるのは、公開するリモートか追いかけ先のどちらかがあるとき（`pushBlockedBy`）。PR は、同じ名前のブランチを置くリモート（`headRemoteOf`）があるときに、そのプッシュ用の URL のリポジトリから作る（`readPrHeads`）。決められなければ推し量らない（ほかの人の PR と取り違える）。
- PR の見張り（`WorktreePrWatch`）は、GitHub の答えが届いたあとで設定・ワークツリー・プッシュ先を読み直して知らせを作り、待つ間に聞き直していれば古い答えを捨てる。ブランチの切り替え（`worktrees_changed`）でも作り直す（替わる前のブランチの知らせから、いまのブランチを片付けさせない）。
- 送り先に手元にないコミットがあれば、何を取り込めばよいかを添えて断る（`isBehindRemote`）。同じ名前のブランチを追いかけているときだけ、「履歴」の強制プッシュも案内する（ずれていると `develop` などを上書きするため）。
- 作るブランチは元のブランチを追いかけない（`--no-track`）。追いかけると、はじめのプッシュが元のブランチに入る。
- PR は、GitHub の同じ名前のブランチが最新なら送らずに作る。比べる相手はプッシュ用の URL（取得用と違う設定がある。`literalUrl` を付けて使う）。
- 画面は送る直前に `git/push-target` を読んで聞く（覚えている状態では古い）。答えは見た追いかけ先と一緒に送り、断られたら 1 回だけ聞き直す（`sendPush`）。
