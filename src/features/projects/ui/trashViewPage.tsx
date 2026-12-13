// プロジェクトの画面の表（projectViews）のゴミ箱の中身
import { TrashTab } from "@/features/trash/ui";
import type { ProjectViewContext } from "./projectViews";

/** ⌘K から頼まれた行は、その行までスクロールして光らせる（受け取ったら頼みを片付ける） */
export const TrashViewPage = ({ project, request, takeRequest }: ProjectViewContext) => (
  <TrashTab key={project.id} projectId={project.id} repoPath={project.repo_path} reveal={request?.kind === "trashItem" ? request : undefined} onRevealTaken={takeRequest} />
);
