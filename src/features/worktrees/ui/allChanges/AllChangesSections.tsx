import { CircleCheck } from "lucide-react";
import type { ProjectChanges } from "@shared/worktrees/types";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { AllViewOwner, AllViewSection, projectFoldKey } from "@/features/projects/ui";
import { ALL_CHANGES_FOLD_PLACE, projectTotals, splitWorkplaces, type AllChangesSection } from "./allChangesModel";
import { CountTags, WorkplaceRow } from "./AllChangesRow";
import type { AllChangesPageState } from "./useAllChangesPage";

/** プロジェクトの欄（見出しに数の合計。初めは、残っている・数えている途中・数えられなかった欄だけを開く） */
export function ProjectSection({ t, section }: { t: AllChangesPageState; section: AllChangesSection }) {
  const changes = t.counts.get(section.projectId);
  const quiet = section.state === "clean" || section.state === "plain";
  return (
    <AllViewSection
      place={ALL_CHANGES_FOLD_PLACE}
      section={{ foldKey: projectFoldKey(section.projectId), title: section.title, defaultOpen: !quiet }}
      label={<AllViewOwner project={{ id: section.projectId, name: section.title }} />}
      actions={changes && <CountTags counts={projectTotals(changes)} />}
    >
      <ProjectBody t={t} projectId={section.projectId} changes={changes} />
    </AllViewSection>
  );
}

/** プロジェクトの欄の中身: 残っている作業場所の行と、何もない作業場所（「何もない作業場所 N 件」に畳む。どこにも残っていなければそのまま並べる） */
function ProjectBody({ t, projectId, changes }: { t: AllChangesPageState; projectId: number; changes: ProjectChanges | undefined }) {
  if (!changes) return <p className="muted small all-view-note">数えています…</p>;
  if (changes.error !== null) return <ErrorText className="all-view-note" message={changes.error} onRetry={() => t.recount(projectId, true)} />;
  if (!changes.repo) return <p className="muted small all-view-note">Git で管理していないフォルダです。</p>;
  const { left, clean } = splitWorkplaces(changes.workplaces);
  const rows = (list: typeof left) => list.map((w) => <WorkplaceRow key={w.worktree ?? ""} t={t} projectId={projectId} w={w} />);
  if (left.length === 0) return <div className="all-changes-rows">{rows(clean)}</div>;
  return (
    <div className="all-changes-rows">
      {rows(left)}
      {clean.length > 0 && (
        <AllViewSection
          place={ALL_CHANGES_FOLD_PLACE}
          section={{ foldKey: `${projectFoldKey(projectId)}:clean`, title: "何もない作業場所", defaultOpen: false }}
          className="all-changes-clean"
          icon={CircleCheck}
          label={<span className="muted">何もない作業場所 {clean.length} 件</span>}
        >
          {rows(clean)}
        </AllViewSection>
      )}
    </div>
  );
}

/** 何もないプロジェクト（どの作業場所にも残っていない・Git でない）をまとめて畳む（初めは閉じる） */
export function QuietProjects({ t, sections }: { t: AllChangesPageState; sections: AllChangesSection[] }) {
  if (sections.length === 0) return null;
  return (
    <AllViewSection
      place={ALL_CHANGES_FOLD_PLACE}
      section={{ foldKey: "quiet", title: "何もないプロジェクト", defaultOpen: false }}
      className="all-changes-quiet"
      icon={CircleCheck}
      label={<span className="muted">何もないプロジェクト {sections.length} 件</span>}
    >
      {sections.map((s) => (
        <ProjectSection key={s.projectId} t={t} section={s} />
      ))}
    </AllViewSection>
  );
}
