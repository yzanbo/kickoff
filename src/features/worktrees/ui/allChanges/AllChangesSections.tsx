import type { ReactNode } from "react";
import { CircleCheck, type LucideIcon } from "lucide-react";
import type { ProjectChanges } from "@shared/worktrees/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { ProjectMark } from "@/features/projects/ui";
import { ALL_CHANGES_FOLD_PLACE, projectTotals, splitWorkplaces, type AllChangesSection } from "./allChangesModel";
import { CountTags, WorkplaceRow } from "./AllChangesRow";
import type { AllChangesPageState } from "./useAllChangesPage";

/** 開閉できるまとまり 1 つ（見出し = 名前と開閉と右の添え物。中身は開いている間だけ描く） */
function FoldFrame({ foldKey, defaultOpen, title, label, icon, actions, className, children }: { foldKey: string; defaultOpen: boolean; title: string; label: ReactNode; icon?: LucideIcon; actions?: ReactNode; className: string; children: ReactNode }) {
  const fold = useFold(ALL_CHANGES_FOLD_PLACE, foldKey, { defaultOpen });
  return (
    <section className={className} aria-label={title}>
      <FoldHead look={FOLD_ROW} className="all-changes-section-head" open={fold.open} onToggle={fold.toggle} icon={icon} label={label} actions={actions} />
      <Collapse open={fold.open}>{children}</Collapse>
    </section>
  );
}

/** プロジェクトの欄（見出しに数の合計。初めは、残っている・数えている途中・数えられなかった欄だけを開く） */
export function ProjectSection({ t, section }: { t: AllChangesPageState; section: AllChangesSection }) {
  const changes = t.counts.get(section.projectId);
  const quiet = section.state === "clean" || section.state === "plain";
  return (
    <FoldFrame
      foldKey={`p${section.projectId}`}
      defaultOpen={!quiet}
      title={section.title}
      className="all-changes-section"
      label={
        <span className="all-changes-project">
          <ProjectMark project={{ id: section.projectId, name: section.title }} /> <span className="all-changes-project-name">{section.title}</span>
        </span>
      }
      actions={changes && <CountTags counts={projectTotals(changes)} />}
    >
      <ProjectBody t={t} projectId={section.projectId} changes={changes} />
    </FoldFrame>
  );
}

/** プロジェクトの欄の中身: 残っている作業場所の行と、何もない作業場所（「何もない作業場所 N 件」に畳む。どこにも残っていなければそのまま並べる） */
function ProjectBody({ t, projectId, changes }: { t: AllChangesPageState; projectId: number; changes: ProjectChanges | undefined }) {
  if (!changes) return <p className="muted small all-changes-note">数えています…</p>;
  if (changes.error !== null) return <ErrorText className="all-changes-note" message={changes.error} onRetry={() => t.recount(projectId, true)} />;
  if (!changes.repo) return <p className="muted small all-changes-note">Git で管理していないフォルダです。</p>;
  const { left, clean } = splitWorkplaces(changes.workplaces);
  const rows = (list: typeof left) => list.map((w) => <WorkplaceRow key={w.worktree ?? ""} t={t} projectId={projectId} w={w} />);
  if (left.length === 0) return <div className="all-changes-rows">{rows(clean)}</div>;
  return (
    <div className="all-changes-rows">
      {rows(left)}
      {clean.length > 0 && (
        <FoldFrame foldKey={`p${projectId}:clean`} defaultOpen={false} title="何もない作業場所" className="all-changes-clean" icon={CircleCheck} label={<span className="muted">何もない作業場所 {clean.length} 件</span>}>
          {rows(clean)}
        </FoldFrame>
      )}
    </div>
  );
}

/** 何もないプロジェクト（どの作業場所にも残っていない・Git でない）をまとめて畳む（初めは閉じる） */
export function QuietProjects({ t, sections }: { t: AllChangesPageState; sections: AllChangesSection[] }) {
  if (sections.length === 0) return null;
  return (
    <FoldFrame foldKey="quiet" defaultOpen={false} title="何もないプロジェクト" className="all-changes-quiet" icon={CircleCheck} label={<span className="muted">何もないプロジェクト {sections.length} 件</span>}>
      {sections.map((s) => (
        <ProjectSection key={s.projectId} t={t} section={s} />
      ))}
    </FoldFrame>
  );
}
