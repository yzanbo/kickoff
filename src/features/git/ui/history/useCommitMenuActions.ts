import type { GitCommit, GitFileChange } from "@shared/git/types";
import { open } from "@/foundation/ui/navigation/open";
import { alert, confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { useLinkOpener } from "@/foundation/ui/external/LinkOpenerProvider";
import { workdirInput } from "@/foundation/ui/api/workdir";
import type { GitStatusController } from "@/features/git/ui/useGitStatus";
import { gitApi } from "@/features/git/ui/api";
import type { BranchActions } from "./useBranchActions";
import type { PreparedBranchAction } from "./branchActionUi";
import type { GitLogController } from "./useGitLog";
import { githubCommitUrl, useProjectGitHub } from "./projectGitHubSource";
import { containsText, shortHash, type CommitMenuState } from "./commitMenuModel";
import { restoreConfirm, restoreRequest, type RestoreTarget } from "./commitFileMenuModel";
import { applyOrder, joinPatches } from "./commitSelectionModel";
import { confirmPickMany } from "./commitActionUi";
import { askReword } from "./forcePushUi";
import { MAX_PATCH_CHARS } from "@shared/git/labels";

/** ⌘・Ctrl を押していないクリック（メニューの項目からリンクを開くとき。設定どおりの開き方にする） */
const PLAIN_PRESS = { metaKey: false, ctrlKey: false };

const copy = (text: string) => void navigator.clipboard.writeText(text);

/**
 * 履歴のコミット・コミットのファイルの右クリックの操作（CommitMenu・CommitFileMenu が描く）。
 * チェックアウト・作る・取り込む・チェリーピック・リバート・リセットはブランチの操作と同じ確かめの表（BRANCH_ACTION_UI）を通して送り、
 * 終わったら Git の状態と履歴を取り直す（衝突したら変更で解くか取りやめるかを選ぶのも同じ）
 */
export function useCommitMenuActions({
  projectId,
  folder,
  log,
  git,
  branch,
}: {
  projectId: number;
  /** 見ている作業場所のフォルダ（帯の操作 useHistoryOps と同じもの。パスのコピー・外のアプリの起点で、コミットのファイルはこのフォルダから見たパス） */
  folder: string | null;
  log: GitLogController;
  git: GitStatusController;
  branch: BranchActions;
}) {
  const target = useWorkplace(projectId);
  const link = useLinkOpener();
  const github = useProjectGitHub(projectId);
  const status = git.status?.repo ? git.status : undefined;
  const state: CommitMenuState = { current: branch.current, operation: status?.operation ?? null, refs: log.refs };
  const commitInput = <Q extends object>(hash: string, query?: Q) => {
    const input = workdirInput(target, query);
    return { params: { ...input.params, hash }, query: input.query };
  };
  /** コミットを相手にした表の操作（相手の見せ方は短い番号） */
  const performOn = (kind: PreparedBranchAction) => (hash: string) => void branch.perform(kind, hash, shortHash(hash));

  return {
    state,
    root: folder,
    githubUrl: (hash: string) => githubCommitUrl(github, hash),
    openGitHub: (hash: string) => {
      const url = githubCommitUrl(github, hash);
      if (url) link.open(PLAIN_PRESS, url, "app");
    },
    checkoutBranch: (name: string) => void branch.perform("checkout", name),
    checkoutCommit: performOn("checkout_detached"),
    createBranch: performOn("create_branch"),
    createTag: performOn("create_tag"),
    merge: performOn("merge"),
    rebase: performOn("rebase"),
    cherryPick: performOn("cherry_pick"),
    revert: performOn("revert"),
    reset: performOn("reset"),
    copy,
    /** メッセージ全体（件名と本文。表の行には本文がないので読みに行く） */
    copyMessage: async (commit: GitCommit) => {
      const detail = await gitApi("GET /api/projects/:projectId/git/commits/:hash", commitInput(commit.hash)).catch(reportFailure("メッセージを読めませんでした"));
      if (detail) copy(detail.body);
    },
    /** パッチ（file を渡せばそのファイルの差分だけ） */
    copyPatch: async (hash: string, file?: GitFileChange) => {
      const query = file ? { path: file.path, ...(file.old_path ? { old: file.old_path } : {}) } : {};
      const got = await gitApi("GET /api/projects/:projectId/git/commits/:hash/patch", commitInput(hash, query)).catch(reportFailure("パッチをコピーできませんでした"));
      if (got) copy(got.patch);
    },
    /** いくつか選んだコミット（newestFirst は表の並び）のチェリーピック・リバート（古い順・新しい順に当てる。確かめに件数と件名を並べる） */
    pickMany: (kind: "cherry_pick" | "revert", newestFirst: GitCommit[]) => void branch.performWith((ctx) => confirmPickMany(ctx, kind, applyOrder(kind, newestFirst))),
    /** いくつか選んだコミットの SHA（表の並びで、改行区切り） */
    copyHashes: (newestFirst: GitCommit[]) => copy(newestFirst.map((c) => c.hash).join("\n")),
    /** いくつか選んだコミットのパッチを古い順につなげて 1 つに（git am でその順に当てられる。全体が上限を超えたら断る） */
    copyPatches: async (newestFirst: GitCommit[]) => {
      const patches: string[] = [];
      let total = 0;
      for (const c of applyOrder("cherry_pick", newestFirst)) {
        const got = await gitApi("GET /api/projects/:projectId/git/commits/:hash/patch", commitInput(c.hash)).catch(reportFailure("パッチをコピーできませんでした"));
        if (!got) return;
        patches.push(got.patch);
        // 上限を超えたら残りは読まない（つなげても断るため）
        total += got.patch.length;
        if (total > MAX_PATCH_CHARS) break;
      }
      const joined = joinPatches(patches, MAX_PATCH_CHARS);
      if (joined === null) await alert("パッチをコピーできませんでした", "パッチが大きすぎて、コピーできません。選ぶコミットを減らしてください。");
      else copy(joined);
    },
    /**
     * いまのブランチの最新のコミットのメッセージを書き直す（いまのメッセージ全体を入れた窓で。変えなければ何もしない）。
     * 窓で「反映する」を選んでいれば、書き直せたあとに強制プッシュする（失敗の見出しを分けるため、送るのは 2 回）
     */
    reword: async (commit: GitCommit) => {
      const current = branch.current;
      if (!current) return;
      const got = await Promise.all([
        gitApi("GET /api/projects/:projectId/git/commits/:hash", commitInput(commit.hash)),
        branch.ctx.forcePushPreview(current, true),
      ]).catch(reportFailure("メッセージを読めませんでした"));
      if (!got) return;
      const [detail, preview] = got;
      const picked = await askReword(branch.ctx, current, detail.body, preview);
      // 変えていなければ書き直さない（書き直すとコミットの番号だけが変わり、プッシュ済みならリモートと分かれるため）
      if (!picked || picked.message === detail.body.trim()) return;
      const done = await branch.run({ action: "reword", hash: commit.hash, message: picked.message });
      if (done && picked.push) await branch.run(picked.push);
    },
    /** 含まれているブランチ・リモートのブランチ・タグを並べたダイアログ */
    showContains: async (commit: GitCommit) => {
      const got = await gitApi("GET /api/projects/:projectId/git/commits/:hash/contains", commitInput(commit.hash)).catch(reportFailure("調べられませんでした"));
      if (got) await alert(`「${shortHash(commit.hash)}」を含むブランチ・タグ`, containsText(got));
    },
    /** 作業場所にいまファイルがあるか（失敗は無いことにする = 開く・外のアプリの項目を出さない） */
    fileExists: (path: string) =>
      gitApi("GET /api/projects/:projectId/git/file-exists", workdirInput(target, { path })).then(
        (r) => r.exists,
        () => false,
      ),
    /** 作業場所のいまの中身を、ツールパネルのファイルで開く */
    openCurrent: (path: string) => open({ kind: "file", projectId, path, worktree: target.worktree }),
    /** ファイルをこのコミットのとき・1 つ前のコミットのときの中身に戻す（確かめてから。作業中のチャット・コミットしていない変更の注意を添える） */
    restoreFile: async (commit: GitCommit, file: GitFileChange, to: RestoreTarget) => {
      const ask = restoreConfirm(commit, file, to);
      const ok = await confirm({ ...ask, message: [ask.message, ...branch.busyWarning()].join("\n\n"), danger: true });
      if (ok) await branch.run({ action: "restore_files", ...restoreRequest(commit, file, to) });
    },
  };
}

export type CommitMenuActions = ReturnType<typeof useCommitMenuActions>;
