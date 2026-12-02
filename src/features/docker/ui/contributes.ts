// docker が拡張点に出すもの（app/renderer/registry.ts が入れる）: プロジェクトの画面の Docker と、左のサイドバーの「全 Docker」
import { allViewContributions, projectViews } from "@/features/projects/ui";
import { allDockerView } from "./allDocker/allDockerView";
import { dockerView } from "./projectViews";

export const contributes = [
  projectViews.item(dockerView),
  // 左のサイドバーの「全 Docker」（真ん中の画面・URL #/docker・⌘K の「全 Docker を開く」）
  ...allViewContributions(allDockerView),
];
