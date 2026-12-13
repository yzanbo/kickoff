// github がプロジェクトの設定（設定の節 scope: "project"）に出す節: GitHub（使うアカウント・連携先・PR と CI の見張り）と、節が自分で描く項目
import { GitPullRequest } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { GitHubSection } from "./GitHubSection";
import { GITHUB_DRAWN_ITEMS, GITHUB_SECTION_NAME } from "@shared/github/settingsNames";

export const githubSettingsSection: SettingsSectionDef = { ...GITHUB_SECTION_NAME, icon: GitPullRequest, order: 40, Component: GitHubSection };
/** 共通の設定には GitHub の節がないので、どれも common を付けない */
export const githubSettingsItems = drawnSettingsItems(GITHUB_DRAWN_ITEMS);
