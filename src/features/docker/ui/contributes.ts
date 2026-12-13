// docker が拡張点に出すもの（app/renderer/registry.ts が入れる）: プロジェクトの画面の Docker と、左のサイドバーの「全 Docker」・⌘K のコンテナ
import { allViewContributions, toolViewContributions } from "@/features/projects/ui";
import { allDockerView } from "./allDocker/allDockerView";
import { dockerView } from "./projectViews";
import { allDockerUserView } from "./allDocker/allDockerUserView";
import { userViewAllViews } from "@/features/userView/ui";
import { paletteSources } from "@/features/palette/ui";
import { containerAiItem, containerPaletteSource } from "./paletteSources";
import { aiToolViewItems } from "@/features/chat/ui";

export const contributes = [
  ...toolViewContributions(dockerView),
  // 左のサイドバーの「全 Docker」（真ん中の画面・URL #/docker・⌘K の「全 Docker を開く」）
  ...allViewContributions(allDockerView),
  // AI の get_user_view に返す、全 Docker で右に出しているログ
  userViewAllViews.item(allDockerUserView),
  // ⌘K のコンテナ（「Docker」の画面のサービス）
  paletteSources.item(containerPaletteSource),
  // AI の open_tool_view で開くサービス（その行を光らせ、最近開いたものに AI が開いたと載せる）
  aiToolViewItems.item(containerAiItem),
];
