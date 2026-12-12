// github がプロジェクトの画面の表（projectViews）に出す画面: GitHub（連携先の issue・PR）と CI（GitHub Actions の実行）。どちらもこの Mac のアプリの中だけ
import { GitPullRequest, Workflow } from "lucide-react";
import { GITHUB_VIEW_NAMES } from "@shared/github/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import { CiViewPage, GitHubViewPage } from "./projectViewPages";

export const githubView: ProjectViewDef = {
  id: "github",
  ...GITHUB_VIEW_NAMES.github,
  icon: GitPullRequest,
  group: "github",
  order: 100,
  desktopOnly: true,
  places: ["toolPanel", "chatSide"],
  chatSide: { hint: () => "GitHub（このプロジェクトの連携先の issue・PR）", bare: true },
  Page: GitHubViewPage,
};

export const ciView: ProjectViewDef = {
  id: "ci",
  ...GITHUB_VIEW_NAMES.ci,
  tip: "CI の結果",
  icon: Workflow,
  group: "ci",
  order: 110,
  desktopOnly: true,
  places: ["toolPanel", "chatSide"],
  chatSide: { hint: () => "CI の結果（このプロジェクトの GitHub Actions の実行）", bare: true },
  Page: CiViewPage,
};
