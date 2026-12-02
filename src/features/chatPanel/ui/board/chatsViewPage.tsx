// chatPanel がプロジェクトの画面の表（projectViews）に出す画面の中身: チャット
import type { ProjectViewContext } from "@/features/projects/ui";
import { ChatsTab } from "./ChatsTab";

export const ChatsViewPage = ({ project, stale, focus }: ProjectViewContext) => <ChatsTab key={project.id} projectId={project.id} focus={stale ? undefined : focus} />;
