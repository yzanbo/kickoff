import { ArrowDown, ArrowUp, Check, ChevronsDownUp, ChevronsUpDown, Ellipsis, GitBranch, List, ListTree, Minus, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { GitStatus } from "@shared/git/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import type { ActionState } from "@/foundation/ui/hooks/useAction";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton, RefreshButton } from "@/foundation/ui/kit/IconButton";
import { ListHideButton } from "@/foundation/ui/kit/ListRail";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ChangeGroup, OPEN_FOLD, type ChangeFold, type GitAction } from "./ChangeGroup";
import { CommitBox } from "./CommitBox";
import { useCommitActions, type CommitBusy } from "./useCommitActions";
import { OperationBanner } from "./OperationBanner";
import { useChangeSelection } from "./useChangeSelection";
import { buildTree, folderPaths } from "@/foundation/ui/kit/list/treeModel";
import type { ChangeGroups } from "./changes/changeGroups";
import type { FileRename, Selection } from "@/features/files/ui";
import type { GitStatusController } from "./useGitStatus";
import { gitKeys } from "./keys";

/**
 * ファイルの画面の左の「変更」（ソース管理）: 見出しの左にブランチと進み・遅れ、右に VS Code のソース管理の見出しと同じボタン
 * （コミット ✓・取り直す・ツリー / 一覧で表示・「…」のメニュー（プル・プッシュ・フェッチ・すべてステージ / ステージを取り消す・
 * すべて閉じる / 開く（まとまりとフォルダをまとめて開閉する。開いているまとまりが 1 つでもあれば「すべて閉じる」）））。
 * マージ・リベースの途中なら、コミットの欄の上に取りやめる・続けるの帯（OperationBanner）。下にコミットの欄と「ステージされている変更」「変更」。操作の実行中と失敗は action（親が持ち、表示を切り替えても残る）
 */
export function ChangesPane({
  status,
  git,
  groups,
  empty,
  action,
  selected,
  onSelect,
  rename,
  onHideList,
}: {
  status: Extract<GitStatus, { repo: true }>;
  git: GitStatusController;
  groups: ChangeGroups;
  empty: boolean;
  action: ActionState<CommitBusy>;
  selected?: Selection;
  onSelect: (next: { path: string; staged: boolean }, newTab?: boolean) => void;
  rename: FileRename;
  /** 左の一覧を隠す（見出しの右端のボタン） */
  onHideList: () => void;
}) {
  // 変更の一覧を、フォルダの木で出すか（VS Code の「ツリーで表示 / 一覧で表示」）
  const [changesTree, setChangesTree] = useSetting(storage.settings.changesTree);
  // 「ステージされている変更」「変更」の開閉（見出しの「すべて開く / すべて閉じる」でまとめて変えるため、ここで持つ）
  const commitActions = useCommitActions({ status, git, action });
  // 見出しの ✓ の説明に添える、コミットの欄でコミットするキー（なければ添えない）
  const commitKey = useCommandKeys(gitKeys.commit);
  const moreMenu = useContextMenu({ align: "end" });
  const runGit = (gitAction: GitAction, paths: string[]) => void action.guard(() => git.act(gitAction, paths));
  const unstagedPaths = [...status.conflicts, ...status.unstaged].map((f) => f.path);
  const [folds, setFolds] = useState<{ staged: ChangeFold; unstaged: ChangeFold }>({ staged: OPEN_FOLD, unstaged: OPEN_FOLD });
  const showsStaged = groups.staged.length > 0;
  const anyOpen = (showsStaged && folds.staged.open) || folds.unstaged.open;
  // ⌘ / Shift ＋クリックで選んだいくつかのファイル（まとまりをまたいで 1 つ）
  const picks = useChangeSelection({ groups, folds, tree: changesTree, selected });
  // すべて閉じる: まとまりも、木の中のフォルダも閉じる。すべて開く: どちらも開く
  const closedFold = (files: ChangeGroups["staged"]): ChangeFold => ({ open: false, closed: new Set(folderPaths(buildTree({ files: files.map((f) => f.path), ignored: [] }))) });
  const toggleAll = () =>
    setFolds(anyOpen ? { staged: closedFold(groups.staged), unstaged: closedFold(groups.unstaged) } : { staged: OPEN_FOLD, unstaged: OPEN_FOLD });
  // 「ステージされている変更」「変更」に渡すもの
  const groupProps = {
    tree: changesTree,
    selected,
    onSelect,
    rename,
    onAction: runGit,
  };
  return (
    <>
      <header className="changes-head bar">
        <GitBranch size={14} aria-hidden />
        <span className="changes-branch" title="いまのブランチ">
          {status.branch ?? "（ブランチなし）"}
        </span>
        {status.ahead > 0 && (
          <span className="changes-sync" title={`リモートより ${status.ahead} 件進んでいます`}>
            <ArrowUp size={11} aria-hidden />
            {status.ahead}
          </span>
        )}
        {status.behind > 0 && (
          <span className="changes-sync" title={`リモートより ${status.behind} 件遅れています`}>
            <ArrowDown size={11} aria-hidden />
            {status.behind}
          </span>
        )}
        <span className="spacer" />
        <IconButton icon={Check} iconSize={16} label="コミット" keys={commitKey ?? undefined} disabled={Boolean(commitActions.busy) || !commitActions.canCommit} onClick={() => void commitActions.commit()} />
        <RefreshButton iconSize={16} label="変更を取り直す（リモートの情報も取ってくる）" busy={git.loading} onClick={() => void git.fetchRemote()} />
        <IconButton icon={changesTree ? List : ListTree} iconSize={16} label={changesTree ? "一覧で表示" : "ツリーで表示"} onClick={() => setChangesTree(!changesTree)} />
        <IconButton
          icon={Ellipsis}
          iconSize={16}
          className="changes-more"
          label="その他の操作"
          aria-haspopup="menu"
          aria-expanded={moreMenu.isOpen}
          onClick={(e) => moreMenu.toggle(e)}
        />
        <ListHideButton size={16} label="変更の一覧を隠す" onHide={onHideList} />
      </header>
      {moreMenu.menu && (
        <PopupMenu at={moreMenu.menu.at} label="ソース管理の操作" ignore=".changes-more" onClose={moreMenu.close}>
          <MenuItem disabled={Boolean(commitActions.busy) || status.behind === 0} title="リモートの変更を早送りで取り込みます" onSelect={() => void commitActions.pull()}>
            <ArrowDown size={14} aria-hidden /> プル
          </MenuItem>
          <MenuItem disabled={Boolean(commitActions.busy) || !commitActions.canPush || (status.ahead === 0 && !commitActions.publish)} onSelect={() => void commitActions.push()}>
            <ArrowUp size={14} aria-hidden /> プッシュ
          </MenuItem>
          <MenuItem title="リモートの情報を取ってきます（作業中のファイルは変えません）" onSelect={() => void git.fetchRemote()}>
            <RefreshCw size={14} aria-hidden /> フェッチ
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <MenuItem disabled={unstagedPaths.length === 0} onSelect={() => runGit("stage", unstagedPaths)}>
            <Plus size={14} aria-hidden /> すべての変更をステージ
          </MenuItem>
          <MenuItem disabled={status.staged.length === 0} onSelect={() => runGit("unstage", status.staged.map((f) => f.path))}>
            <Minus size={14} aria-hidden /> すべてのステージを取り消す
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <MenuItem disabled={empty} onSelect={toggleAll}>
            {anyOpen ? <ChevronsDownUp size={14} aria-hidden /> : <ChevronsUpDown size={14} aria-hidden />} {anyOpen ? "すべて閉じる" : "すべて開く"}
          </MenuItem>
        </PopupMenu>
      )}
      {/* 見出しは残し、その下だけを流す */}
      <div className="changes-scroll">
        <ErrorText message={git.error ?? action.error} />
        <OperationBanner status={status} git={git} action={action} />
        <CommitBox status={status} actions={commitActions} />
        {empty ? (
          <p className="muted small changes-empty">変更はありません。</p>
        ) : (
          <div className="change-groups" {...picks.containerProps}>
            {showsStaged && (
              <ChangeGroup
                title="ステージされている変更"
                files={groups.staged}
                staged
                multi={picks.multiFor(true)}
                picked={picks.pickedIn(true)}
                fold={folds.staged}
                onFoldChange={(staged) => setFolds((prev) => ({ ...prev, staged }))}
                {...groupProps}
              />
            )}
            <ChangeGroup
              title="変更"
              files={groups.unstaged}
              staged={false}
              multi={picks.multiFor(false)}
              picked={picks.pickedIn(false)}
              fold={folds.unstaged}
              onFoldChange={(unstaged) => setFolds((prev) => ({ ...prev, unstaged }))}
              {...groupProps}
            />
          </div>
        )}
      </div>
    </>
  );
}
