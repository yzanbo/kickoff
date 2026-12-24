import { useState } from "react";
import { pushBlockedBy } from "@shared/git/pushTarget";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/git/ui/storage";
import { useExternalTerminal } from "@/foundation/ui/external/externalApps";
import type { GitStatusController } from "@/features/git/ui/useGitStatus";
import type { WorktreeOps } from "./useWorktreeOps";
import type { BranchActions } from "./useBranchActions";
import type { GitLogController } from "./useGitLog";
import type { StashActions } from "./useStashActions";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";
import { useProjects } from "@/features/projects/ui";
import { isDiverged } from "./forcePushModel";
import { fullRefOf } from "./refTarget";

/**
 * 履歴のボタンの行と Git の操作のポップオーバーで共有する操作（一覧の開閉・フェッチ・プル・プッシュ・強制プッシュ・退避・ブランチ・外で開く）。
 * プル・プッシュはいまのブランチに対するブランチの操作（確かめ・衝突の扱いも同じ）。外で開くのは見ている作業場所のフォルダ
 */
export function useHistoryOps({
  projectId,
  worktree,
  git,
  log,
  branch,
  stash,
  worktreeActions,
}: {
  projectId: number;
  /** 見ている作業場所（ワークツリーのフォルダ。undefined なら本体） */
  worktree?: string;
  git: GitStatusController;
  log: GitLogController;
  branch: BranchActions;
  stash: StashActions;
  worktreeActions: WorktreeOps;
}) {
  const [listHidden, setListHidden] = useSetting(storage.settings.historyListHidden);
  const [fetching, setFetching] = useState(false);
  const { projectsById } = useProjects();
  const terminal = useExternalTerminal();
  const status = git.status?.repo ? git.status : undefined;
  const current = branch.current;
  const upstream = status?.upstream ?? null;
  const folder = worktree ?? projectsById.get(projectId)?.repo_path ?? null;
  const latestStash = stash.stashes[0]?.hash;
  // ブランチから外れているときは、プル・プッシュ・ブランチの切り替えの「いま」がない
  const noBranch = current === null ? "ブランチから外れています" : null;

  return {
    current,
    upstream,
    /** まだ公開していないブランチを公開するリモート（決められなければ null） */
    publishRemote: branch.publishRemote,
    ahead: status?.ahead ?? 0,
    behind: status?.behind ?? 0,
    folder,
    /** フェッチの途中（押した分と、開いた・ウィンドウに戻ったときの自動の分。履歴のボタンの行のボタンに回る印） */
    fetching: fetching || git.autoFetching,
    busy: branch.busy ?? (fetching ? "フェッチ" : null),
    branches: log.refs?.branches ?? [],
    listHidden,
    toggleList: () => setListHidden(!listHidden),
    /** リモートの情報を取ってくる（作業場所は変えない） */
    fetch: async () => {
      if (fetching) return;
      setFetching(true);
      await git
        .fetchRemote()
        .then(() => log.refresh())
        .finally(() => setFetching(false));
    },
    /** プルできない理由（できれば null） */
    pullBlocked: noBranch ?? (upstream ? null : "追いかけているリモートのブランチがありません"),
    pull: () => current && branch.perform("pull", current),
    pushBlocked: noBranch ?? pushBlockedBy({ publish_remote: status?.publish_remote ?? null, upstream }),
    push: () => current && branch.perform("push", current),
    /** 手元とリモートが分かれたときだけ出す強制プッシュ */
    forcePushShown: current !== null && isDiverged({ upstream, ahead: status?.ahead ?? 0, behind: status?.behind ?? 0 }),
    forcePush: () => current && branch.perform("force_push", current),
    stashSave: stash.save,
    /** 最新の退避を戻す・適用する（なければ知らせる） */
    stashPopLatest: () => (latestStash ? stash.pop(latestStash) : stash.none()),
    stashApplyLatest: () => (latestStash ? stash.apply(latestStash) : stash.none()),
    hasStash: Boolean(latestStash),
    /** いまのコミット（HEAD）から新しいブランチ・タグ */
    newBranch: () => branch.perform("create_branch", "HEAD", current ?? "いまのコミット"),
    newTag: () => branch.perform("create_tag", "HEAD", current ?? "いまのコミット"),
    newWorktree: () => void worktreeActions.createWorktree(),
    checkout: (name: string) => branch.perform("checkout", name),
    merge: (name: string) => branch.perform("merge", fullRefOf({ kind: "branch", name }), name),
    rebase: (name: string) => branch.perform("rebase", fullRefOf({ kind: "branch", name }), name),
    /** 見ている作業場所を外のアプリで開く（Mac のアプリだけ） */
    canOpenOutside: canOpenExternal() && Boolean(folder),
    openFinder: () => folder && void openExternal({ kind: "path", path: folder }),
    openVSCode: () => folder && void openExternal({ kind: "vscode", path: folder }),
    openTerminal: () => folder && terminal.open(folder),
    terminalLabel: terminal.label,
  };
}

export type HistoryOps = ReturnType<typeof useHistoryOps>;
