// docker がプロジェクトの画面の表（projectViews）に出す画面: Docker（本体とワークツリーの compose のサービス。この Mac のアプリの中だけ）
import { Container } from "lucide-react";
import { DOCKER_VIEW_NAME } from "@shared/docker/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import { DockerViewPage } from "./projectViewPages";

export const dockerView: ProjectViewDef = {
  id: "docker",
  ...DOCKER_VIEW_NAME,
  icon: Container,
  group: "docker",
  order: 90,
  desktopOnly: true,
  places: ["toolPanel", "chatSide"],
  chatSide: { hint: () => "Docker（このプロジェクトの compose のサービス）", bare: true },
  Page: DockerViewPage,
};
