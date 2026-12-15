import { useEffect, useEffectEvent, useState } from "react";
import type { GitCommit } from "@shared/git/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { filesSettings } from "@/features/files/ui";
import { WorktreePicker } from "@/foundation/ui/workplace/WorktreePicker";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { HistoryMain } from "./HistoryMain";
import { HistorySidebar } from "./HistoryView";
import { useGitLog } from "./useGitLog";
import { useGitStatus } from "@/features/git/ui/useGitStatus";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { RefMenu } from "./RefMenu";
import type { RefTarget } from "./refTarget";
import { useBranchActions } from "./useBranchActions";
import { useWorktreeOps } from "./useWorktreeOps";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { HistoryToolbar } from "./HistoryToolbar";
import { useHistoryOps } from "./useHistoryOps";
import { useStashActions } from "./useStashActions";
import { useCommitMenuActions } from "./useCommitMenuActions";
import { CommitMenu } from "./CommitMenu";
import { CommitSelectionMenu } from "./CommitSelectionMenu";
import { useCommitSelection } from "./useCommitSelection";
import { useHistoryDetail } from "./useHistoryDetail";
import { useHistoryRefJump } from "./useHistoryRefJump";
import { CommitFileMenu, type CommitFileTarget } from "./CommitFileMenu";
import { GitInitNotice, useProjects } from "@/features/projects/ui";
import type { OpenCommitRequest } from "./openCommitModel";
import { useOpenCommitRequest } from "./useOpenCommitRequest";
import { useOpenBranchRequest, type OpenBranchRequest } from "./useOpenBranchRequest";
import { useShownHere } from "@/features/palette/ui";
import { branchRecentRef, commitRecentRef } from "@/features/git/ui/gitPaletteModel";
import { pickedBranchOf } from "./refGroups";

/**
 * プロジェクトの「履歴」の画面（上に履歴のボタンの行、左にブランチ・リモート・ワークツリーなどの一覧、右上にコミットの表、右下に詳細）。
 * ボード・ファイル・変更と並ぶタブ。履歴のボタンの行の真ん中の WorktreePicker で見る作業場所を切り替える（ファイル・検索・変更のタブと同じ作業場所）。
 * ブランチ・タグの右クリックで、チェックアウト・プッシュ・マージなどの操作（RefMenu ＋ useBranchActions）、退避の右クリックで戻す・適用・削除（useStashActions）、
 * コミット・コミットのファイルの右クリックで、チェリーピック・リセット・コピー・ファイルを戻すなど（CommitMenu・CommitFileMenu ＋ useCommitMenuActions）
 */
export function HistoryTab({
  projectId,
  worktree,
  onWorktreeChange,
  openCommit,
  openBranch,
  visible = true,
}: {
  projectId: number;
  /** 見ている作業場所（ワークツリーのフォルダ。undefined なら本体） */
  worktree?: string;
  onWorktreeChange: (worktree: string | undefined) => void;
  /** 選ぶよう頼まれたコミット（AI の open_commit。ツールパネルから 1 回だけ） */
  openCommit?: OpenCommitRequest;
  /** 選ぶよう頼まれたブランチ（⌘K。ツールパネルから 1 回だけ） */
  openBranch?: OpenBranchRequest;
  /** 利用者に見せているか（閉じたツールパネル・裏の画面は false。⌘K の「いま見ているもの」に使う） */
  visible?: boolean;
}) {
  // Git の状態（開いている間は一定の間隔でも取り直す。同じ作業場所の変更のタブのバッジとは同じ購読）
  const git = useGitStatus({ projectId, worktree: worktree ?? null }, { active: true });
  const { status } = git;
  // 履歴の見方（ファイルの履歴の絞り込み・比べる表示・「差分｜ファイル全体」）。コミットを選び直したら、比べる表示を閉じてそのコミットの詳細に戻る
  const detail = useHistoryDetail(projectId);
  const log = useGitLog(projectId, Boolean(status?.repo), git.version, detail.fileFilter);
  // 表で選んでいるコミット（いくつでも。下の詳細は最後にクリックした主のコミット）
  const selection = useCommitSelection(projectId, log);
  const { commit } = selection;
  const refJump = useHistoryRefJump(projectId, log, selection.selectOne);
  const selectOne = (picked: GitCommit) => {
    refJump.cancel();
    selection.selectOne(picked);
  };
  useOpenCommitRequest(projectId, openCommit, { log, detail, selectOne });
  // 左の一覧で押した行（⌘K で頼まれたブランチは、その行を選んで、そのコミットを選ぶ）
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const branchCommit = useOpenBranchRequest(openBranch, log, setPickedKey);
  useOpenCommitRequest(projectId, branchCommit, { log, detail, selectOne });
  // 詳細に出しているコミットは ⌘K の「いま見ているもの」にする（覚えるのは ⌘K・AI のツールから開いたときだけ）
  useShownHere(visible && commit ? commitRecentRef(projectId, commit.hash, worktree ?? null) : null);
  const shownBranch = pickedBranchOf(pickedKey, commit?.hash, log.refs?.branches ?? [], log.worktrees ?? []);
  useShownHere(visible && shownBranch !== null ? branchRecentRef(projectId, shownBranch, worktree ?? null) : null);
  const setCommit = (picked: GitCommit) => {
    detail.closeCompare();
    selectOne(picked);
  };
  // 左の一覧の幅（右端のつまみをドラッグで変える。ダブルクリックで元に戻す。ファイルの画面の一覧と同じ幅を覚える）
  const { paneRef: listPaneRef, ...list } = useDragSize({ setting: filesSettings.listWidth, min: 200, keep: 320 });
  // ブランチ・タグの右クリック（左の一覧とコミットのチップで同じメニュー）
  const branchActions = useBranchActions(projectId, log, git, onWorktreeChange);
  const refMenu = useContextMenu<RefTarget>();
  // ワークツリーの作成・削除（左の一覧の「ワークツリー」と、その行の右クリック）
  const worktreeActions = useWorktreeOps(projectId, log);
  const menuTree = refMenu.menu?.value.worktree ? log.worktrees?.find((w) => w.path === refMenu.menu?.value.worktree) : undefined;
  // 退避（履歴のボタンの行の「退避」・左の一覧の退避の行の右クリック）と、履歴のボタンの行の操作
  const stashActions = useStashActions(projectId, branchActions, log);
  const stashMenu = useContextMenu<string>();
  const ops = useHistoryOps({ projectId, worktree, git, log, branch: branchActions, stash: stashActions, worktreeActions });
  // コミットの行・詳細の見出し・変わったファイルの右クリック（右クリックした行を選び、メニューの相手を目で分かるようにする）。
  // いくつか選んだうちの行の右クリックは、選んだすべてのメニュー（commitsMenu）
  const commitActions = useCommitMenuActions({ projectId, folder: ops.folder, log, git, branch: branchActions });
  const commitMenu = useContextMenu<GitCommit>();
  const commitsMenu = useContextMenu<GitCommit[]>();
  const fileMenu = useContextMenu<CommitFileTarget>();
  const { projectName } = useProjects();
  // 履歴を開いたら、裏でリモートの情報を取ってくる（ほかの人の push もすぐチップに出す。変更のタブから移ってきたときも。
  // 前の自動のフェッチから間がなければ飛ばす）。取ってきたら Git の状態と一緒に履歴も読み直す
  const autoFetchOnOpen = useEffectEvent(() => git.autoFetch());
  useEffect(() => {
    autoFetchOnOpen();
  }, []);

  const worktreePicker = <WorktreePicker projectId={projectId} value={worktree} onChange={onWorktreeChange} version={git.version} />;
  if (!status) {
    if (!git.error) return <p className="muted small">読み込み中…</p>;
    // 読み込みに失敗しても作業場所の切り替えは先に描く（作業場所がコアに断られたときに、選び直して抜け出せるように）
    return (
      <>
        <div className="history-error-bar">{worktreePicker}</div>
        <ErrorText message={git.error} onRetry={() => void git.refresh()} />
      </>
    );
  }
  if (!status.repo) return <GitInitNotice projectId={projectId} onStarted={git.refresh} />;

  return (
    <>
      {/* 履歴のボタンの行。真ん中に作業場所（本体・ワークツリー）の切り替え（ワークツリーが本体だけなら出さない） */}
      <HistoryToolbar
        ops={ops}
        projectName={projectName(projectId)}
        worktreePicker={worktreePicker}
      />
      <div className={cx("changes", list.resizing && "resizing")}>
        {!ops.listHidden && (
          <>
            <aside ref={listPaneRef} className="changes-list" style={{ width: list.size }} aria-label="履歴">
              <HistorySidebar
                projectId={projectId}
                log={log}
                busy={ops.busy ?? (refJump.pending ? "コミットを検索" : null)}
                worktreeActions={worktreeActions}
                selectedHash={commit?.hash}
                pickedKey={{ value: pickedKey, set: setPickedKey }}
                onRefMenu={refMenu.open}
                onStashMenu={stashMenu.open}
                onPick={(key, hash) => {
                  if (key.startsWith("tag:") || key.startsWith("stash:")) {
                    refJump.cancel();
                    const found = log.commits?.find((c) => c.hash === hash);
                    if (found) setCommit(found);
                  } else {
                    detail.clearFilter();
                    detail.closeCompare();
                    refJump.jump(hash);
                  }
                }}
              />
            </aside>
            <div className="pane-resizer" aria-label="一覧の幅を変える" {...list.handle} />
          </>
        )}
        <div className="changes-diff">
          <HistoryMain
            projectId={projectId}
            log={log}
            version={git.version}
            detail={detail}
            commit={commit}
            refJump={refJump}
            selected={selection.selected}
            onSelect={setCommit}
            onRowClick={(picked, keys) => {
              refJump.cancel();
              detail.closeCompare();
              selection.click(picked, keys);
            }}
            onRefMenu={refMenu.open}
            onRowMenu={(e, picked) => {
              refJump.cancel();
              const many = selection.menuTargets(picked);
              if (many) commitsMenu.open(e, many);
              else commitMenu.open(e, picked);
            }}
            onCommitMenu={(e, picked) => {
              setCommit(picked);
              commitMenu.open(e, picked);
            }}
            onFileMenu={fileMenu.open}
          />
        </div>
      </div>
      {refMenu.menu && (
        <RefMenu
          at={refMenu.menu.at}
          target={refMenu.menu.value}
          refs={log.refs}
          actions={branchActions}
          worktree={
            menuTree && {
              tree: menuTree,
              viewing: menuTree.path === worktree,
              onShow: () => onWorktreeChange(menuTree.path),
              onRemove: () => void worktreeActions.removeWorktree(menuTree),
            }
          }
          onClose={refMenu.close}
        />
      )}
      {commitMenu.menu && <CommitMenu at={commitMenu.menu.at} commit={commitMenu.menu.value} actions={commitActions} detail={detail} onClose={commitMenu.close} />}
      {commitsMenu.menu && <CommitSelectionMenu at={commitsMenu.menu.at} commits={commitsMenu.menu.value} actions={commitActions} detail={detail} onClose={commitsMenu.close} />}
      {fileMenu.menu && (
        <CommitFileMenu
          at={fileMenu.menu.at}
          target={fileMenu.menu.value}
          actions={commitActions}
          onShowContent={detail.showContent}
          onShowHistory={(target) => {
            refJump.cancel();
            detail.showHistory(target);
          }}
          onClose={fileMenu.close}
        />
      )}
      {stashMenu.menu && (
        <PopupMenu at={stashMenu.menu.at} label="退避のメニュー" onClose={stashMenu.close}>
          <MenuItem title="作業場所に戻して、退避の一覧から消します" onSelect={() => void stashActions.pop(stashMenu.menu!.value)}>
            戻す
          </MenuItem>
          <MenuItem title="作業場所に戻し、退避の一覧にも残します" onSelect={() => void stashActions.apply(stashMenu.menu!.value)}>
            適用
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <MenuItem danger onSelect={() => void stashActions.drop(stashMenu.menu!.value)}>
            削除…
          </MenuItem>
        </PopupMenu>
      )}
    </>
  );
}
