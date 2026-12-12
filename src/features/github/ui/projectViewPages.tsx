// github がプロジェクトの画面の表（projectViews）に出す画面の中身
import type { ProjectViewContext } from "@/features/projects/ui";
import { CiTab } from "./ci/CiTab";
import { GitHubTab } from "./GitHubTab";

export const GitHubViewPage = ({ project, visible = true }: ProjectViewContext) => <GitHubTab key={project.id} projectId={project.id} visible={visible} />;
export const CiViewPage = ({ project, visible = true }: ProjectViewContext) => <CiTab key={project.id} projectId={project.id} visible={visible} />;
