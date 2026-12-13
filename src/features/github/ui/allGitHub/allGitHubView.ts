// github が「全」の画面の表（allViews）に出す画面: 全 GitHub（URL は #/github。アイコンはツールバーの「GitHub」と同じ。GitHub・CI と同じく、この Mac のアプリの中だけ）
import { GitPullRequest } from "lucide-react";
import { GITHUB_VIEW_NAMES } from "@shared/github/viewNames";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";

export const allGitHubView: AllViewDef = {
  id: "github",
  label: "全 GitHub",
  reading: ["ぜんぎっとはぶ", "zengittohabu"],
  words: GITHUB_VIEW_NAMES.github.words,
  icon: GitPullRequest,
  order: 30,
  defaultShown: true,
  desktopOnly: true,
  Page: lazyPart(() => import("./AllGitHubPage").then((m) => ({ default: m.AllGitHubPage }))),
};
