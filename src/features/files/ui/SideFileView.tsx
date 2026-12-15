import "./SideFileView.css";
import { FileDiff, SquareArrowOutUpRight } from "lucide-react";
import { open } from "@/foundation/ui/navigation/open";
import { useChatFileLinks } from "@/features/chat/ui";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import { FileView } from "./FileView";
import { useFilesGitStatus } from "./filesGit";
import { resolveSideEditorOpener } from "./links/linkPlace";
import { useIsCommonProject, useProjects } from "@/features/projects/ui";

interface Props {
  projectId: number;
  /** チャットの作業場所のワークツリーのフォルダ（本体ならなし） */
  worktree?: string;
  /** 共通のチャットから開いた別ウィンドウか（ツールパネルのファイルへ開くボタンを出さない） */
  noDock?: number;
  /** 作業場所からの相対パス */
  path: string;
  /** 目立たせる行 */
  line?: number;
}

/**
 * 別ウィンドウの「ファイル」: 作業場所のファイルの中身（ツールパネルのファイルと同じ FileView。編集・保存もできる）。行の番号があればその行を目立たせる。
 * 見出しに、コミットしていない変更があれば「差分を見る」（変更の別ウィンドウへ）と、「ツールパネルのファイルで開く」（共通のチャットはファイルの画面がないので出さない）。
 * 中身の行の右クリックは FileView のメニュー（useCodeMenu。チャットに足す項目も出る）
 */
export function SideFileView(props: Props) {
  return (
    <WorkplaceProvider value={{ projectId: props.projectId, worktree: props.worktree ?? null }}>
      <SideFileBody {...props} />
    </WorkplaceProvider>
  );
}

function SideFileBody({ projectId, worktree, noDock, path, line }: Props) {
  const { projectsById } = useProjects();
  const common = useIsCommonProject(projectId);
  const git = useFilesGitStatus({ projectId, worktree: worktree ?? null }, false);
  const links = useChatFileLinks();
  const changed = git.changeOf(path) !== null;
  const ref = { path, ...(line ? { line } : {}) };
  // 共通のチャット（noDock）にはファイルの画面がない（リンク読込中もフォールバックを出さない）
  const openInEditor = resolveSideEditorOpener({ links, common, noDock, fallback: (target) => open({ kind: "file", projectId, ...target, worktree }) });
  const repoPath = projectsById.get(projectId)?.repo_path ?? "";
  return (
    <div className="side-file">
      <div className="side-file-bar bar">
        {changed && (
          <button type="button" className="btn" data-size="sm" title="このファイルのコミットしていない変更を、変更の別ウィンドウで見ます" onClick={() => links?.openChanges(path)}>
            <FileDiff size={13} aria-hidden /> 差分を見る
          </button>
        )}
        <span className="spacer" />
        {openInEditor && (
          <button type="button" className="btn" data-size="sm" onClick={() => openInEditor(ref)}>
            <SquareArrowOutUpRight size={13} aria-hidden /> ツールパネルのファイルで開く
          </button>
        )}
      </div>
      <FileView
        key={`${path}:${line ?? ""}`}
        projectId={projectId}
        repoPath={repoPath}
        path={path}
        line={line}
        git={git}
        onSaved={() => void git.refresh()}
      />
    </div>
  );
}
