// docker が「全」の画面の表（allViews）に出す画面: 全 Docker（URL は #/docker。アイコンはツールバーの「Docker」と同じ。Docker と同じく、この Mac のアプリの中だけ）
import { Container } from "lucide-react";
import { DOCKER_VIEW_NAME } from "@shared/docker/viewNames";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";

export const allDockerView: AllViewDef = {
  id: "docker",
  label: "全 Docker",
  reading: ["ぜんどっかー", "zendokkaa"],
  words: DOCKER_VIEW_NAME.words,
  icon: Container,
  order: 40,
  defaultShown: true,
  desktopOnly: true,
  Page: lazyPart(() => import("./AllDockerPage").then((m) => ({ default: m.AllDockerPage }))),
};
