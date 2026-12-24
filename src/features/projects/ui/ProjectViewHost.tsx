// プロジェクトの画面の表（projectViews.ts）の画面を描く
import { useEffect, useEffectEvent } from "react";
import { UnsavedSurfaceContext } from "@/foundation/ui/document/unsaved";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import type { ProjectViewContext, ProjectViewDef } from "./projectViews";
import { requestAt } from "./requestAt";
import { useLiveWorktree } from "./useLiveWorktree";
import { projectViewSurface } from "./viewLeave";

/**
 * 画面を描く（中の文書の書きかけはこの画面の置き場所の名前で出す。作業場所に付く画面は、見ている作業場所を中の部品に渡す）。
 * 覚えた作業場所がもうないワークツリーなら本体に戻す（真ん中の画面・ツールパネルで共通）。本当にないかを確かめている間は、前に見せていた作業場所のまま描くか、初めてなら何も描かない。
 * 作業場所に付く画面へは、頼まれた 1 件を、そのものがある作業場所を見せているときだけ渡し（requestAt）、渡したら片付ける。比べるのも片付けるのも、中の部品に渡す作業場所で決める
 * （ツールパネルが覚えた作業場所は、確かめている間と本体に戻す間、見せているものとずれる。覚えたほうで片付けると、渡す前に頼みが消える）。
 * 別のプロジェクトを読み込んでいる途中（stale）は、作業場所が新しいプロジェクトのもので一覧と合わないので確かめない。作業場所に付かない画面も、待たずに描く
 */
export function ProjectViewHost({ def, ctx }: { def: ProjectViewDef; ctx: Omit<ProjectViewContext, "view"> }) {
  const follows = def.followsWorkplace === true;
  const onGone = () => {
    // もうない作業場所のものは、どこでも開けない（残すと、ツールパネルがまたその作業場所へ切り替える）
    if (requestAt(follows, ctx.request, ctx.worktree)) ctx.takeRequest?.();
    ctx.setWorktree(null);
  };
  const worktree = useLiveWorktree(ctx.project.id, ctx.worktree, { skip: ctx.stale || !follows, onGone });
  const request = requestAt(follows, ctx.request, worktree);
  // 中の部品（子）が受け取ったあとに流れるので、ここで片付ける（受けない種類の頼みも残さない）
  const takeGiven = useEffectEvent(() => {
    if (follows && request) ctx.takeRequest?.();
  });
  useEffect(() => {
    takeGiven();
  }, [request]);
  if (worktree === undefined) return null;
  const unsavedSurface = projectViewSurface({ place: ctx.place, projectId: ctx.project.id, view: def.id });
  const page = (
    <UnsavedSurfaceContext value={unsavedSurface}>
      <def.Page {...ctx} worktree={worktree} request={request} view={def.id} />
    </UnsavedSurfaceContext>
  );
  if (!follows) return page;
  return <WorkplaceProvider value={{ projectId: ctx.project.id, worktree }}>{page}</WorkplaceProvider>;
}
