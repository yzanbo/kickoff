// Git の状態・差分・履歴・ブランチの操作（とまだ分けていないワークツリー・PR・GitHub の形。P8-2 で worktrees・github へ）
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { GitOperation } from "@shared/foundation/gitOperation";
import type { GitChangeKind, GitResetMode } from "./labels";
import type { PushDestination } from "./pushTarget";

export type { GitChangeKind, GitOperation, GitResetMode };

export interface GitFileChange {
  /** リポジトリの中のパス */
  path: string;
  /** 名前を変えたときの元のパス */
  old_path?: string;
  kind: GitChangeKind;
}

/** プロジェクトのフォルダの Git の状態（repo が false なら Git で管理されていない） */
export type GitStatus =
  | { repo: false }
  | {
      repo: true;
      /** いまのブランチ（コミット前・ブランチから外れているときは null） */
      branch: string | null;
      /** 追いかけているリモートのブランチ（例: origin/main。まだない・リモートから消えた・手元のブランチを追いかけているなら null） */
      upstream: string | null;
      /** 同じ名前のブランチを公開するリモート（origin か、1 つだけのリモート。決められなければ null） */
      publish_remote: string | null;
      /** 同じ名前のブランチを置くリモート（PR を出す所。決められない・ブランチから外れているなら null） */
      head_remote: string | null;
      ahead: number;
      behind: number;
      /** ステージされている変更 */
      staged: GitFileChange[];
      /** ステージされていない変更（未追跡のファイルも含む） */
      unstaged: GitFileChange[];
      /** 競合しているファイル */
      conflicts: GitFileChange[];
      /** 途中で止まっている操作（マージ・リベースなどで衝突したとき。なければ null） */
      operation: GitOperation | null;
    };

/** 1 つのファイルの差分（unified 形式） */
export interface GitDiff {
  diff: string;
  /** バイナリのファイル（差分は出せない） */
  binary: boolean;
  /** 大きすぎて途中で切った */
  truncated: boolean;
}

/** 差分の元の中身（GET /git/original。変更の画面で差分から編集するとき、左に並べる。元にないファイルは空） */
export interface GitOriginal {
  content: string;
  /** バイナリのファイル（中身は出せない） */
  binary: boolean;
  /** 大きすぎて読まなかった */
  truncated: boolean;
}

/** そのコミットのときのファイルの中身（GET /git/commits/:hash/file。exists が false ならそのコミットにない = 消したファイル） */
export interface GitFileAt extends GitOriginal {
  exists: boolean;
}

/** 履歴の 1 つのコミット（一覧に出すもの） */
export interface GitCommit {
  hash: string;
  /** 親のコミット（マージなら 2 つ以上、最初のコミットなら空） */
  parents: string[];
  author: string;
  email: string;
  /** 作った時刻（ISO） */
  date: string;
  /** このコミットを指すブランチ・タグ（完全な名前。例: "HEAD -> refs/heads/main"・"refs/remotes/origin/main"・"tag: refs/tags/v1.0"） */
  refs: string[];
  subject: string;
  /** ファイルの履歴（GET /git/log の path）のとき、そのコミットのときのファイルの名前（名前を変える前は前の名前） */
  file_path?: string;
}

/** 履歴（新しい順。more が true ならまだ続きがある） */
export interface GitLog {
  commits: GitCommit[];
  more: boolean;
}

/** ⌘K で探して当たったコミット（body は本文で当たったときだけ。題・番号で当たったものは持たない） */
export interface GitCommitHit {
  hash: string;
  subject: string;
  /** 作った時刻（ISO） */
  date: string;
  body?: string;
}

/** ⌘K のコミットの探し方の結果（合い方のよい順。truncated: 探す数か返す数の上限で止めた） */
export interface GitCommitSearch {
  commits: GitCommitHit[];
  truncated: boolean;
}

/** ⌘K のブランチの節の 1 行: 手元のブランチの名前と、いまのブランチか */
export interface GitBranchName {
  name: string;
  current: boolean;
}

/** コミットの詳細（メッセージの全文と、変わったファイル） */
export interface GitCommitDetail extends GitCommit {
  body: string;
  committer: string;
  committed_at: string;
  files: GitFileChange[];
}

/** ブランチ・リモート・タグ・stash（履歴の左の一覧） */
export interface GitRefs {
  /** 手元のブランチ（current: いまのブランチ。ahead・behind は追いかけているリモートとの差） */
  branches: {
    name: string;
    hash: string;
    current: boolean;
    upstream: string | null;
    ahead: number;
    behind: number;
    /** このブランチを取り出している作業場所（本体・ワークツリーのフォルダ。どこにも取り出していなければ null） */
    worktree: string | null;
  }[];
  /** リモートごとのブランチ（name は "origin/main" の形。github は GitHub を指す remote か。チップに GitHub のマークを出す） */
  remotes: { name: string; github: boolean; branches: { name: string; hash: string }[] }[];
  tags: { name: string; hash: string }[];
  /** stash（ref は "stash@{0}" の形） */
  stashes: { ref: string; hash: string; message: string }[];
}

/** 新しいワークツリーのブランチ名の案を頼む（やりたいことの概要） */
export interface BranchSuggestBody {
  summary: string;
}

/** ブランチ名の案（Git のブランチ名に使える形にそろえ、いまあるブランチと同じものは除いたもの） */
export interface BranchSuggestions {
  branches: string[];
}

/** ワークツリーを消す前の確かめ（コミットしていない変更・プッシュしていないコミット） */
export interface WorktreeRemovalInfo {
  branch: string | null;
  /** コミットしていない変更のファイル数（フォルダがなくなっていれば 0。数えられなかったときも 0 で、changes_unknown が true） */
  changes: number;
  changes_unknown: boolean;
  /** どのリモートにもないコミットの数（リモートがなければ 0） */
  unpushed: number;
  /** このブランチにしかない（ほかのブランチにもリモートにもない）コミットの数。ブランチも消すとなくなる */
  only_here: number;
  /** ブランチから外れたワークツリーの、どのブランチにもないコミットの数（残すブランチがないので、いつも失う。外れていなければ 0） */
  detached_commits: number;
  /** 失うコミット（only_here・detached_commits）を数えられなかった（数は 0 になる） */
  commits_unknown: boolean;
  /** リモートの追跡先があるか（一度でもプッシュしたか） */
  pushed: boolean;
  /** リポジトリにリモートがあるか（なければプッシュの話はしない） */
  has_remote: boolean;
  /** このブランチを元に移る予約をしたチャットの名前（なければ null。あれば、ブランチは消せない） */
  moving_from: string | null;
  /** Docker の画面の「DB で開く」でこのワークツリーの DB から作った DB クライアントの接続（消す確認の「この接続も消す」） */
  db_connections: { id: number; name: string }[];
  /** そのワークツリーのフォルダ（とその中）で開いている内蔵ターミナル（消す確認の「開いているターミナルも閉じる」。どのプロジェクトのものも） */
  terminals: RunningTerminal[];
}

/**
 * ワークツリーの PR の知らせ（ワークツリーのブランチのいちばん新しい PR が、GitHub でマージされた・マージせずに閉じられた）。
 * ワークツリーを片付けるまで出し続ける。dismissed = 確認を閉じた（同じ PR では確認を出し直さず、印から開き直す）。
 * cleaning = そのワークツリーを消している間（どの画面・端末で頼んだ片付けでも。印は「片付け中」にして押せず、ひとりでにも開かない）
 */
export interface WorktreePrNotice {
  project_id: number;
  /** ワークツリーの作業するフォルダ（GitWorktree の path。チャットの worktree_path と同じ） */
  worktree: string;
  branch: string;
  pr: { number: number; title: string; url: string; state: "MERGED" | "CLOSED" };
  dismissed: boolean;
  cleaning: boolean;
}

/** ブランチの PR（GitHub。gh で調べる） */
export interface PullRequestInfo {
  number: number;
  url: string;
  title: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  is_draft: boolean;
}

/**
 * 履歴の左の一覧・コミットに付いたチップの右クリックから行うブランチ・タグの操作（POST /git/branch-action の本文）。
 * ブランチは手元のブランチの名前、remote_branch は "origin/main" の形
 */
export type GitBranchAction =
  | { action: "checkout"; branch: string }
  | { action: "checkout_remote"; remote_branch: string; name: string }
  | { action: "checkout_detached"; ref: string }
  | { action: "fast_forward"; branch: string }
  | { action: "pull"; branch: string }
  // destination は確かめに出した送り先（追いかけ先の名前がずれていて省けば 409 の PUSH_TARGET_REQUIRED）
  | { action: "push"; branch: string; destination?: PushDestination }
  | { action: "merge"; branch: string }
  | { action: "rebase"; branch: string }
  | { action: "create_branch"; name: string; from: string; checkout: boolean }
  | { action: "create_tag"; name: string; at: string; message: string | null; push: boolean }
  | { action: "set_upstream"; branch: string; upstream: string | null }
  | { action: "rename_branch"; branch: string; name: string }
  | { action: "delete_branch"; branch: string; force: boolean; remote: boolean }
  | { action: "delete_remote_branch"; remote_branch: string }
  | { action: "push_tag"; name: string }
  | { action: "delete_tag"; name: string; remote: boolean }
  // 強制プッシュ（git push --force-with-lease。expect は確かめたときの追いかけ先の位置で、リモートがそこから動いていれば上書きせずに断る）
  | { action: "force_push"; branch: string; expect: string }
  // 退避（stash）: 作業中の変更を退避する（include_untracked なら未追跡のファイルも）・戻す（pop は戻したら消す / apply は残す）・消す。hash = 退避のコミット（位置の stash@{0} は、ほかの作業場所が退避を足すとずれ、違うものを指す）
  | { action: "stash_save"; message: string | null; include_untracked: boolean }
  | { action: "stash_pop"; hash: string }
  | { action: "stash_apply"; hash: string }
  | { action: "stash_drop"; hash: string }
  // コミットの操作（履歴のコミットの右クリック）: hashes の変更だけをいまのブランチへ持ってくる・打ち消すコミットを作る（並びの順に当てる。マージのコミットは 1 つ目の親との差）・
  // いまのブランチを to へ動かす・ファイルを ref のときの中身にする（ref に無い・ref が null ならそのファイルを消す。パスは作業場所から見た形）・
  // いまのブランチの最新のコミット（hash。HEAD でなければ断る）のメッセージを書き直す（ステージしたものは入れない）
  | { action: "cherry_pick"; hashes: string[] }
  | { action: "revert"; hashes: string[] }
  | { action: "reset"; to: string; mode: GitResetMode }
  | { action: "restore_files"; ref: string | null; paths: string[] }
  | { action: "reword"; hash: string; message: string };

/** コミットの操作（コアの表は commitActions.ts、画面の確かめの表は commitActionUi.ts。どちらもブランチの操作の表に広げる） */
export type GitCommitAction = Extract<GitBranchAction, { action: "cherry_pick" | "revert" | "reset" | "restore_files" | "reword" }>;

/** 操作で消える（たどれなくなる）コミットの見込み（強制プッシュ・リセットの確かめのダイアログに添える） */
export interface GitLostCommits {
  /** 消えるコミットの数 */
  lost: number;
  /** そのうち新しい方から 10 件 */
  lost_commits: { hash: string; subject: string }[];
}

/**
 * 強制プッシュの前の見込み（GET /git/force-push-preview）。upstream が null なら追いかけているリモートのブランチがない（ほかも空）。
 * 消えるのはリモートから（どのリモートのブランチからもたどれなくなる）コミット。amend を付けると、ブランチの最新のコミットを書き直したあとにプッシュするとして数える
 */
export interface GitForcePushPreview extends GitLostCommits {
  /** 追いかけているリモートのブランチ（"origin/main" の形） */
  upstream: string | null;
  /** 確かめたときの追いかけ先の位置（強制プッシュの expect に渡す） */
  upstream_hash: string | null;
  /** ブランチの最新のコミットが、もう追いかけ先に入っているか（プッシュ済み） */
  pushed: boolean;
}

/**
 * リセットの前の見込み（GET /git/reset-preview）。外れるのは、いまの HEAD からたどれて、リセット先からも、ほかの手元のブランチ・リモートのブランチ・タグからも
 * たどれないコミット（リセットのあとは、どのブランチからもたどれなくなる。Kickoff のゴミ箱に 3 日残す）
 */
export type GitResetPreview = GitLostCommits;

/** コミットを含むブランチ・リモートのブランチ・タグの名前（GET /git/commits/:hash/contains） */
export interface GitCommitContains {
  branches: string[];
  /** "origin/main" の形（"origin/HEAD" は除く） */
  remotes: string[];
  tags: string[];
}

/** コミットのパッチ（GET /git/commits/:hash/patch。path を付ければそのファイルの差分、なければ git format-patch の形） */
export interface GitCommitPatch {
  patch: string;
}

/** 比べたときに違うファイル（GET /git/compare。履歴のコミットと、いまの作業場所・もう 1 つのコミットとの違い） */
export interface GitCompare {
  files: GitFileChange[];
}

/** 作業場所にいまファイルがあるか（GET /git/file-exists。コミットのファイルの右クリックで、開く・外のアプリの項目を出すか決める） */
export interface GitFileExists {
  exists: boolean;
}

/** ブランチ・タグの操作の結果（操作のあとの状態。衝突したら conflicts に衝突したファイル） */
export interface GitBranchActionResult {
  status: GitStatus;
  conflicts: string[];
  /** リセットで外れたコミットを入れた Kickoff のゴミ箱の項目（画面が「元に戻す」の知らせを出す。入れていなければ null） */
  trashed: { trash_id: string; label: string } | null;
}

/** マージ・リベースの前の見込み（up_to_date: 取り込むものがない / fast_forward: 早送りで済む / conflicts: 衝突しそうなファイル） */
export interface GitMergePreview {
  up_to_date: boolean;
  fast_forward: boolean;
  conflicts: string[];
}

/** 途中で止まっている操作をどうするか（abort: 取りやめて元に戻す / continue: 続ける / skip: このコミットを飛ばす（リベースなど）） */
export type GitOperationAction = "abort" | "continue" | "skip";

/** 衝突したファイルの解き方（ours: こちらの版 / theirs: 取り込む側の版 / mark: いまの中身で解決済みにする） */
export type GitConflictResolution = "ours" | "theirs" | "mark";

/** 行の変更の記録（git blame）の 1 つのコミット。uncommitted はまだコミットしていない行（作業中の変更）、you は自分（git の user.email）が作ったもの */
export interface GitBlameCommit {
  hash: string;
  author: string;
  email: string;
  /** 作った時刻（ISO） */
  date: string;
  summary: string;
  uncommitted: boolean;
  you: boolean;
}

/** ファイルの行ごとの変更の記録（lines[i] は i + 1 行目のコミットの commits の位置）。Git で管理していないファイルは null */
export interface GitBlame {
  commits: GitBlameCommit[];
  lines: number[];
}

/** gh に入っている GitHub のアカウント（active = gh でいま有効なもの。ok = トークンが使える） */
export interface GitHubAccount {
  login: string;
  active: boolean;
  ok: boolean;
}

/** GitHub の remote（host = GitHub のホスト（github.com など）。repo = 「持ち主/名前」） */
export interface GitHubRemote {
  name: string;
  host: string;
  repo: string;
  url: string;
}

/** プロジェクトの GitHub の連携（設定の「GitHub」に出す。選べるアカウント・remote と、いま使うもの） */
export interface ProjectGitHub {
  accounts: GitHubAccount[];
  remotes: GitHubRemote[];
  /** 自動で選ぶ remote の名前（GitHub の remote がなければ null） */
  auto_remote: string | null;
  /** いま連携しているリポジトリ（「持ち主/名前」。GitHub の remote がなければ null） */
  repo: string | null;
  /** そのリポジトリのホスト（github.com など。GitHub の remote がなければ null） */
  host: string | null;
}
