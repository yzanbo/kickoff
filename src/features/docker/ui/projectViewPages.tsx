// docker がプロジェクトの画面の表（projectViews）に出す画面の中身
import type { ProjectViewContext } from "@/features/projects/ui";
import { DockerTab } from "./DockerTab";

/** ⌘K から頼まれたサービスは、その行までスクロールして光らせる（受け取ったら頼みを片付ける） */
export const DockerViewPage = ({ project, request, takeRequest }: ProjectViewContext) => (
  <DockerTab key={project.id} projectId={project.id} reveal={request?.kind === "dockerService" ? request : undefined} onRevealTaken={takeRequest} />
);
