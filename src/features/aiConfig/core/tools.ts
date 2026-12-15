// チャットの AI が AI の設定ファイルをツールパネルの「AI の設定」タブで開くツール（kickoff_chat の open_ai_config）。
// 開くだけで何も変えないので聞かずに使う。open_view（kind: "tool_view"）を直に流し、画面の aiToolViewItems で開く
import { z } from "zod";
import { AI_CONFIG_VIEW_NAME } from "@shared/aiConfig/viewNames";
import type { BusEvent } from "@shared/foundation/contract";
import { lineageOf, type ChatStoreDeps } from "@/features/chat/core/index";
import { chatWorkplace } from "@/features/files/core/index";
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import type { AiConfigService } from "./service";

/** AI の設定を開くツールの組（kickoff_chat のファイル 42 の次 = 43） */
export function openAiConfigToolGroup(d: {
  store: Pick<ChatStoreDeps, "chats" | "settings" | "projects" | "snippets">;
  service: AiConfigService;
  publish: (event: BusEvent) => void;
}): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 43,
    instructions: [
      "open_ai_config は、AI の設定ファイル（プロジェクトの .claude/settings.json・AGENTS.md や、ホームの ~/.claude/settings.json・~/.codex/config.toml 等）をツールパネルの「AI の設定」タブで開く（開くだけ・編集はしない）。",
    ],
    open: ({ chatId }) => [
      defineAiTool({
        server: "kickoff_chat",
        name: "open_ai_config",
        description: "AI の設定ファイルをツールパネルの「AI の設定」タブで開く（行を目立たせられる。開くだけ）",
        readOnly: true,
        input: {
          path: z.string().min(1).describe("作業場所からの相対パス（「.claude/settings.json」）、~/…（「~/.claude/settings.json」）、または絶対パス"),
          line: z.number().int().min(1).optional().describe("目立たせる行（1 から）"),
        },
        async run(input) {
          const { self, project, dir } = chatWorkplace(d.store, chatId);
          const resolved = await d.service.resolveForAiTool(project, dir, input.path);
          const line = input.line !== undefined && input.line >= 1 ? Math.trunc(input.line) : null;
          d.publish({
            type: "open_view",
            request: {
              kind: "tool_view",
              project_id: project.id,
              worktree: self.worktree_path,
              view: AI_CONFIG_VIEW_NAME.id,
              item: { kind: "ai_config_file", path: resolved.logicalPath, line },
              lineage: lineageOf(d.store.chats, self),
            },
          });
          return `AI の設定「${resolved.displayPath}」${line ? `の ${line} 行目` : ""}をツールパネルで開くよう、画面に頼みました（開けたかは返りません）。`;
        },
      }),
    ],
  };
}
