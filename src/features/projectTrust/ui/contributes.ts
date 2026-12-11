// projectTrust が拡張点に出すもの（app/renderer/registry.ts が入れる）
import { composerSlots } from "@/features/composer/ui";

export const contributes = [
  // 入力欄の上の MCP のピル（ノートのピルの右）
  composerSlots.item({ kind: "pill", id: "projectTrust.mcps", order: 20, load: () => import("./McpPill").then((m) => m.ComposerMcpPill) }),
];
