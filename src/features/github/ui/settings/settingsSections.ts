// github がプロジェクトの設定（設定の節 scope: "project"）に出す節: GitHub（使うアカウント・連携先・PR と CI の見張り）
import { GitPullRequest } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { GitHubSection } from "./GitHubSection";
import { GITHUB_SECTION_NAME } from "@shared/github/settingsNames";

export const githubSettingsSection: SettingsSectionDef = { ...GITHUB_SECTION_NAME, icon: GitPullRequest, order: 40, Component: GitHubSection };
