import "./SideChanges.css";
import { ChevronRight, FileCheck2, SquareArrowOutUpRight } from "lucide-react";
import { useRef } from "react";
import type { GitFileChange } from "@shared/git/types";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { cx } from "@/foundation/ui/lib/cx";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton, RefreshButton } from "@/foundation/ui/kit/IconButton";
import { PathParts } from "@/foundation/ui/kit/PathParts";
import { useChatFileLinks } from "@/features/chat/ui";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import { DiffLayoutToggle } from "@/foundation/ui/diff/DiffLayoutToggle";
import { GIT_CHANGE_LABELS } from "@shared/git/labels";
import { DiffView } from "./DiffView";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import { changedFiles } from "@/features/git/ui/changes/changeGroups";
import { DiffStack, type StackFold } from "@/features/git/ui/diff/DiffStack";
import { useGitStatus } from "./useGitStatus";
import { useIsCommonProject, useProjects, GitInitNotice } from "@/features/projects/ui";
import { resolveSideEditorOpener, useCodeMenu } from "@/features/files/ui";

interface Props {
  projectId: number;
  /** チャットの作業場所のワークツリーのフォルダ（本体ならなし） */
  worktree?: string;
  /** 共通のチャットから開いた別ウィンドウか（ツールパネルのファイルへ開くボタンを出さない） */
  noDock?: number;
  /** 移るファイル（作業場所からの相対パス） */
  focus?: string;
  /** 移るように頼んだ時刻（同じファイルを押し直しても移る） */
  focusAt?: number;
}

/**
 * 変更の別ウィンドウの「変更」: 作業場所のコミットしていない変更のあるファイルを、上に一覧、下に差分を縦に並べて出す。
 * 押したファイル（focus）の位置へ移る。ファイルごとに畳め、一覧を押すとそのファイルへ移る。差分はファイルの画面と同じ（DiffView。表示のしかたも共通）。
 * ウィンドウに戻ったら取り直す（useGitStatus）
 */
export function SideChanges(props: Props) {
  return (
    <WorkplaceProvider value={{ projectId: props.projectId, worktree: props.worktree ?? null }}>
      <ChangesStack {...props} />
    </WorkplaceProvider>
  );
}

function ChangesStack({ projectId, worktree, noDock, focus, focusAt }: Props) {
  const git = useGitStatus({ projectId, worktree: worktree ?? null });
  // 差分の行の右クリックは「メインのチャット」に足すメニュー（パスは作業場所のフルパス）
  const { projectsById } = useProjects();
  const codeMenu = useCodeMenu({ projectId, dir: worktree ?? projectsById.get(projectId)?.repo_path });
  const files = changedFiles(git.status).map(({ file, staged }) => ({ path: file.path, file, staged }));
  const scroller = useRef<HTMLDivElement>(null);
  // ファイルの右クリックのメニュー（開き方・外のアプリ・パスのコピー。チャットの画面のファイルのリンクと同じもの）
  const links = useChatFileLinks();

  if (git.status && !git.status.repo) {
    return <GitInitNotice projectId={projectId} onStarted={git.refresh} className="side-changes-empty" />;
  }
  return (
    <div className="side-changes">
      <header className="side-changes-head bar">
        <span className="side-changes-count">{git.status ? `${files.length} 個のファイルを変更` : "読み込み中…"}</span>
        <span className="muted small">{worktree ? "ワークツリー" : "本体"}・コミットしていない変更</span>
        <span className="spacer" />
        <DiffLayoutToggle />
        <RefreshButton label="取り直す" busy={git.refreshing} onClick={git.refresh} />
      </header>
      <ErrorText message={git.error} className="side-changes-error" />
      <div ref={scroller} className="side-changes-body" onContextMenu={codeMenu.onContextMenu}>
        {git.status && files.length === 0 ? (
          <EmptyState icon={FileCheck2} title="コミットしていない変更はありません" className="side-changes-empty">
            この作業場所のファイルは、どれも最後のコミットのままです。
          </EmptyState>
        ) : (
          <DiffStack
            files={files}
            scroller={scroller}
            focus={focus}
            focusAt={focusAt}
            // ファイルの一覧（押すとその差分へ移る）
            list={(reveal) => (
              <ul className="side-changes-list" aria-label="変更のあるファイル">
                {files.map(({ file }) => (
                  <li key={file.path}>
                    <button
                      type="button"
                      className={cx("side-changes-item", file.path === focus && "focused")}
                      title={`${file.path} の差分へ移る（右クリックでほかの開き方）`}
                      onClick={() => reveal(file.path)}
                      onContextMenu={(e) => links?.showMenu(e, { path: file.path })}
                    >
                      <FileIcon name={file.path} />
                      <PathParts path={file.path} nameClass="side-changes-name" dirClass="side-changes-dir" />
                      <span className="change-kind side-changes-kind" data-kind={file.kind}>
                        {GIT_CHANGE_LABELS[file.kind]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            section={({ file, staged }, fold) => <ChangeSection projectId={projectId} worktree={worktree} noDock={noDock} file={file} staged={staged} version={git.version} fold={fold} />}
          />
        )}
      </div>
      {codeMenu.element}
    </div>
  );
}

/** 1 つのファイルの見出し（開閉・名前・変更の種類・ツールパネルのファイルで開く）と差分 */
function ChangeSection({
  projectId,
  worktree,
  noDock,
  file,
  staged,
  version,
  fold,
}: {
  projectId: number;
  worktree?: string;
  noDock?: number;
  file: GitFileChange;
  staged: boolean;
  version: number;
  fold: StackFold;
}) {
  const open = fold.override ?? fold.byDefault;
  const links = useChatFileLinks();
  const common = useIsCommonProject(projectId);
  // 共通のチャット（noDock）にはツールパネルのファイルがないため、リンクの読込中もボタンとフォールバックを出さない
  const openInEditor = resolveSideEditorOpener({
    links,
    common,
    noDock,
    fallback: (ref) => openTarget({ kind: "file", projectId, path: ref.path, worktree }),
  });
  return (
    // data-quote-path: 差分の行を選んでチャットに足すとき（useCodeMenu・SideSelectionAttach）に読む
    <section className="side-change" data-change-path={file.path} data-quote-path={file.path}>
      <div className="side-change-head" onContextMenu={(e) => links?.showMenu(e, { path: file.path })}>
        <button type="button" className="side-change-toggle" aria-expanded={open} title={open ? "差分を畳む" : "差分を開く"} onClick={() => fold.set(!open)}>
          <ChevronRight size={13} className={cx("side-change-chevron", open && "open")} aria-hidden />
          <FileIcon name={file.path} />
          <PathParts path={file.old_path ? `${file.old_path} → ${file.path}` : file.path} nameClass="side-changes-name" dirClass="side-changes-dir" />
          <span className="change-kind side-changes-kind" data-kind={file.kind}>
            {GIT_CHANGE_LABELS[file.kind]}・{staged ? "ステージ済み" : "未ステージ"}
          </span>
        </button>
        {openInEditor && <IconButton icon={SquareArrowOutUpRight} iconSize={13} label="ツールパネルのファイルで開く" onClick={() => openInEditor({ path: file.path })} />}
      </div>
      {open && <DiffView projectId={projectId} file={file} staged={staged} version={version} bare />}
    </section>
  );
}
