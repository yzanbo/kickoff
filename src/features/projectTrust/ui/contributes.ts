// projectTrust が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { composerSlots } from "@/features/composer/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { projectTrustItems, projectTrustSection } from "./settings/settingsSections";

export const contributes = [
  // 入力欄の上の MCP のピル（ノートのピルの右）
  composerSlots.item({ kind: "pill", id: "projectTrust.mcps", order: 20, load: () => import("./McpPill").then((m) => m.ComposerMcpPill) }),
  // プロジェクトの設定の「信頼」（AI の次）
  settingsSections.item(projectTrustSection),
  ...projectTrustItems.map((i) => settingsItems.item(i)),
];
