// チャットの AI が定型文の編集欄に名前・本文・使う範囲を入れて開くツール（kickoff_chat の add_snippet）。保存は利用者が「追加」を押したときだけ
// （範囲がこのプロジェクトの中だけでも。編集欄が確かめになるので、権限モード・Auto mode によらず承認カードは出さない）。足すだけで直す・消すはしない
import { z } from "zod";
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import { SNIPPET_LABEL_MAX, SNIPPET_SCOPE_MAX, SNIPPET_TEXT_MAX, type SnippetScope } from "@shared/snippets/types";
import { allProjectsScope, isScopeEmpty, normalizeScope, projectScope } from "@shared/snippets/snippets";
import { COMMON_PROJECT_LABEL, isCommonProject } from "@shared/projects/kinds";
import { PROJECT_GROUP_NAME_MAX, type ProjectGroup } from "@shared/projects/groups";
import type { BusEvent } from "@shared/foundation/contract";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";

/** AI が渡すプロジェクト（名前か ID）を引く。共通は「共通」でも指せる。見つからなければ、指せる名前を添えて断る */
function resolveProjects(refs: readonly (string | number)[], projects: readonly Project[]): number[] {
  return refs.map((ref) => {
    const text = String(ref).trim();
    const hit = projects.find((p) => String(p.id) === text || p.name === text || (text === COMMON_PROJECT_LABEL && isCommonProject(p)));
    if (!hit) {
      const names = projects.filter((p) => !isCommonProject(p)).map((p) => `「${p.name}」`);
      throw new Error(`プロジェクト「${text}」が見つかりません（指せるのは ${[`「${COMMON_PROJECT_LABEL}」`, ...names].join("・")} の名前か ID です）`);
    }
    return hit.id;
  });
}

/** AI が渡すプロジェクトのグループ（名前）を引く。見つからなければ、いまあるグループの名前を添えて断る */
function resolveGroups(names: readonly string[], groups: readonly ProjectGroup[]): number[] {
  return names.map((raw) => {
    const name = raw.trim();
    const hit = groups.find((g) => g.name === name);
    if (hit) return hit.id;
    const known = groups.length > 0 ? `いまあるのは ${groups.map((g) => `「${g.name}」`).join("・")} です` : "プロジェクトのグループはまだありません";
    throw new Error(`プロジェクトのグループ「${name}」が見つかりません（${known}）`);
  });
}

/** 定型文の編集欄を開くツールの組（kickoff_chat のプロジェクトの組 = order 60。ノートを動かす組（61）の前） */
export function snippetToolGroup(d: { chatOf: (chatId: number) => Chat | undefined; projects: () => Project[]; projectGroups: () => ProjectGroup[]; publish: (event: BusEvent) => void }): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 60,
    instructions: [
      "add_snippet は、定型文（チャット欄の定型文の列から入力欄に入れる、よく使う文）のダイアログを開き、新しい定型文の編集欄に名前・本文・使う範囲を入れる。保存するのは利用者（「追加」を押したときだけ）なので、利用者が直す・やめることもある。足すだけで、直す・消すはできない。利用者が「定型文にして」「定型文に登録して」と頼んだときに使う。",
      "使う範囲は、頼まれた内容から選ぶ（「すべてのプロジェクトで」なら all_projects、「仕事のグループで」なら project_groups、プロジェクトの名前を言われたら projects）。言われなければ省く（このチャットのプロジェクトだけになる）。",
    ],
    open: ({ chatId }) => [
      defineAiTool({
        server: "kickoff_chat",
        name: "add_snippet",
        description: "定型文の編集欄に名前・本文・使う範囲を入れて開く（保存は利用者）",
        input: {
          text: z.string().min(1).max(SNIPPET_TEXT_MAX).describe("定型文の本文（入力欄に入る文）"),
          label: z.string().max(SNIPPET_LABEL_MAX).optional().describe("定型文の列のボタンに出す短い名前（省くと本文の 1 行目）"),
          all_projects: z.boolean().optional().describe("すべてのプロジェクト（共通のチャットも）で使う。true なら projects・project_groups は渡さない"),
          projects: z
            .array(z.union([z.string(), z.number()]))
            .max(SNIPPET_SCOPE_MAX)
            .optional()
            .describe(`使うプロジェクトの名前か ID（共通のチャットは「${COMMON_PROJECT_LABEL}」）`),
          project_groups: z
            .array(z.string().max(PROJECT_GROUP_NAME_MAX))
            .max(SNIPPET_SCOPE_MAX)
            .optional()
            .describe("使うプロジェクトのグループの名前（そのグループに入っているプロジェクトすべてで使う。チャットのグループではない）"),
        },
        run(input) {
          const self = d.chatOf(chatId);
          if (!self) throw new Error("このチャットが見つかりません（消された可能性があります）");
          const text = input.text.trim();
          const label = input.label?.trim() || null;
          if (!text) throw new Error("本文（text）が空です");
          if (text.length > SNIPPET_TEXT_MAX) throw new Error(`本文（text）は ${SNIPPET_TEXT_MAX} 文字までです`);
          if (label && label.length > SNIPPET_LABEL_MAX) throw new Error(`名前（label）は ${SNIPPET_LABEL_MAX} 文字までです`);
          if (input.all_projects && (input.projects?.length || input.project_groups?.length)) throw new Error("all_projects を true にしたときは、projects・project_groups を渡さないでください");
          const projectIds = resolveProjects(input.projects ?? [], d.projects());
          const picked: SnippetScope = normalizeScope({ all_projects: false, project_ids: projectIds, project_group_ids: resolveGroups(input.project_groups ?? [], d.projectGroups()) });
          const scope = input.all_projects ? allProjectsScope() : isScopeEmpty(picked) ? projectScope(self.project_id) : picked;
          d.publish({ type: "snippet_form", request: { project_id: self.project_id, label, text, scope } });
          return `定型文「${label ?? text.split("\n")[0]}」を、定型文のダイアログの新しい編集欄に入れて開くよう、画面に頼みました（まだ保存していません。名前・本文・使う範囲を確かめて「追加」を押すのは利用者です）。`;
        },
      }),
    ],
  };
}
