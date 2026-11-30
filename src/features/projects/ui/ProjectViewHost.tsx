// プロジェクトの画面の表（projectViews.ts）の画面を描く
import { UnsavedSurfaceContext } from "@/foundation/ui/document/unsaved";
import { useLiveWorktree } from "@/foundation/ui/workplace/useLiveWorktree";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import type { ProjectViewContext, ProjectViewDef } from "./projectViews";
import { projectViewSurface } from "./viewLeave";

/**
 * 画面を描く（中の文書の書きかけはこの画面の置き場所の名前で出す。作業場所に付く画面は、見ている作業場所を中の部品に渡す）。
 * 覚えた作業場所がもうないワークツリーなら、描く前に本体に戻す（真ん中のタブ・右サイドバー・チャットの右の欄で共通）。
 * 別のプロジェクトを読み込んでいる途中（stale）は、作業場所が新しいプロジェクトのもので一覧と合わないので確かめない
 */
export function ProjectViewHost({ def, ctx }: { def: ProjectViewDef; ctx: Omit<ProjectViewContext, "view"> }) {
  const checked = useLiveWorktree(ctx.project.id, ctx.stale ? null : ctx.worktree, () => ctx.setWorktree(null));
  const worktree = ctx.stale ? ctx.worktree : checked;
  const unsavedSurface = projectViewSurface({ place: ctx.place, projectId: ctx.project.id, chatId: ctx.chatId, view: def.id });
  const page = (
    <UnsavedSurfaceContext value={unsavedSurface}>
      <def.Page {...ctx} worktree={worktree} view={def.id} />
    </UnsavedSurfaceContext>
  );
  if (!def.followsWorkplace) return page;
  return <WorkplaceProvider value={{ projectId: ctx.project.id, worktree }}>{page}</WorkplaceProvider>;
}
