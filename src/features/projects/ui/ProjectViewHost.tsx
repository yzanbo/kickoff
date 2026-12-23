// プロジェクトの画面の表（projectViews.ts）の画面を描く
import { UnsavedSurfaceContext } from "@/foundation/ui/document/unsaved";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import type { ProjectViewContext, ProjectViewDef } from "./projectViews";
import { useLiveWorktree } from "./useLiveWorktree";
import { projectViewSurface } from "./viewLeave";

/**
 * 画面を描く（中の文書の書きかけはこの画面の置き場所の名前で出す。作業場所に付く画面は、見ている作業場所を中の部品に渡す）。
 * 覚えた作業場所がもうないワークツリーなら本体に戻す（真ん中の画面・ツールパネルで共通）。本当にないかを確かめている間は、前に見せていた作業場所のまま描くか、初めてなら何も描かない。
 * 作業場所に付く画面へは、頼まれた 1 件を、そのものがある作業場所を見ているときだけ渡す（ほかの作業場所のものを、いまの作業場所で開かない。
 * 比べるのは中の部品に渡す作業場所。確かめている間と本体に戻す間は、ツールパネルが覚えた作業場所とずれるため）。
 * 別のプロジェクトを読み込んでいる途中（stale）は、作業場所が新しいプロジェクトのもので一覧と合わないので確かめない
 */
export function ProjectViewHost({ def, ctx }: { def: ProjectViewDef; ctx: Omit<ProjectViewContext, "view"> }) {
  const worktree = useLiveWorktree(ctx.project.id, ctx.worktree, { skip: ctx.stale, onGone: () => ctx.setWorktree(null) });
  if (worktree === undefined) return null;
  const request = def.followsWorkplace && (ctx.request?.worktree ?? null) !== worktree ? undefined : ctx.request;
  const unsavedSurface = projectViewSurface({ place: ctx.place, projectId: ctx.project.id, view: def.id });
  const page = (
    <UnsavedSurfaceContext value={unsavedSurface}>
      <def.Page {...ctx} worktree={worktree} request={request} view={def.id} />
    </UnsavedSurfaceContext>
  );
  if (!def.followsWorkplace) return page;
  return <WorkplaceProvider value={{ projectId: ctx.project.id, worktree }}>{page}</WorkplaceProvider>;
}
