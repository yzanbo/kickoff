import { useEffect, useEffectEvent, useRef } from "react";
import { ArrowLeft, FileDiff, FolderX, Trash2 } from "lucide-react";
import type { Project } from "@shared/projects/types";
import type { WorkplaceChanges } from "@shared/worktrees/types";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import { EditorTab } from "@/features/files/ui";
import { useGitStatus } from "@/features/git/ui";
import { ProjectMark } from "@/features/projects/ui";
import type { AllChangesSelection } from "./allChangesModel";
import { WorkplaceChats } from "./AllChangesRow";
import type { AllChangesPageState } from "./useAllChangesPage";

/**
 * 右の中身: 開いた作業場所の変更（右サイドバーの「変更」と同じ部品。ステージ・コミット・プッシュもここで。上の作業場所の切り替えで同じプロジェクトのほかの作業場所へ）。
 * 開いたファイルのタブは右サイドバーとは別に覚える。選んでいなければ案内、フォルダのなくなったワークツリーは消す案内
 */
export function AllChangesDetail({ t, onBack }: { t: AllChangesPageState; onBack?: () => void }) {
  const s = t.selected;
  const project = s ? t.projectOf(s.projectId) : undefined;
  if (!s || !project) {
    return (
      <EmptyState icon={FileDiff} title="作業場所を選んでください">
        <p>
          どのプロジェクトの本体・ワークツリーに、コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミットが残っているかを並べています。選ぶと、その作業場所の変更をここに出し、ステージ・コミット・プッシュもここでできます。
        </p>
      </EmptyState>
    );
  }
  const workplace = t.counts.get(s.projectId)?.workplaces.find((w) => w.worktree === s.worktree);
  return (
    <div className="all-changes-detail">
      <header className="all-changes-detail-head bar">
        {onBack && <IconButton icon={ArrowLeft} label="一覧へ戻る" onClick={onBack} />}
        <span className="all-changes-project">
          <ProjectMark project={project} /> <span className="all-changes-project-name">{project.name}</span>
        </span>
        <span className="spacer" />
        <WorkplaceChats chats={t.chatsOf(s.projectId, s.worktree)} />
      </header>
      {workplace?.missing ? <MissingWorkplace t={t} projectId={s.projectId} w={workplace} /> : <WorkplaceEditor key={`${s.projectId}:${s.worktree ?? ""}`} project={project} selection={s} t={t} />}
    </div>
  );
}

/** 作業場所の変更（Git の状態が変わったら = コミット・プッシュ・ステージ・ファイルの変化、そのプロジェクトの数も数え直す） */
function WorkplaceEditor({ project, selection, t }: { project: Project; selection: AllChangesSelection; t: AllChangesPageState }) {
  const { projectId, worktree } = selection;
  const git = useGitStatus({ projectId, worktree });
  const status = git.status;
  const shape = status?.repo ? `${git.count}:${status.ahead}:${status.branch ?? ""}:${status.upstream ?? ""}` : "";
  const seen = useRef<string | null>(null);
  const recount = useEffectEvent(() => t.recount(projectId));
  useEffect(() => {
    if (!shape) return;
    if (seen.current !== null && seen.current !== shape) recount();
    seen.current = shape;
  }, [shape]);
  return (
    <WorkplaceProvider value={{ projectId, worktree }}>
      <div className="all-changes-editor">
        <EditorTab
          view="changes"
          projectId={projectId}
          repoPath={project.repo_path}
          worktree={worktree ?? undefined}
          onWorktreeChange={(next) => t.select({ projectId, worktree: next ?? null })}
          panelScope={`view-all-changes-${projectId}-${worktree ?? "main"}`}
        />
      </div>
    </WorkplaceProvider>
  );
}

/** フォルダのなくなったワークツリー（変更は開けない。片付けは行の「…」と同じ流れ） */
function MissingWorkplace({ t, projectId, w }: { t: AllChangesPageState; projectId: number; w: WorkplaceChanges }) {
  return (
    <EmptyState
      icon={FolderX}
      title="ワークツリーのフォルダがありません"
      actions={
        <button type="button" className="btn" onClick={() => void t.removeWorktree(projectId, w)}>
          <Trash2 size={14} aria-hidden /> ワークツリーを消す…
        </button>
      }
    >
      <p>
        {w.worktree} が見つからないか、取り出したブランチにプロジェクトのフォルダがありません。変更は開けません。ブランチにだけあるコミットは、消すときに確かめます。
      </p>
    </EmptyState>
  );
}
