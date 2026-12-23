// プロジェクトのグループを消す確かめで、そのグループの定型文があるときだけ「使い続ける（初め）/ 定型文も削除する」を聞く
// （projects の拡張点 projectGroupDeleteChoices に contributes.ts が入れる。値はコアの groupRemoval.ts が読む）
import { SNIPPET_GROUP_REMOVAL_KEY, type SnippetGroupRemoval, type SnippetInGroup } from "@shared/snippets/types";
import type { ProjectGroupDeleteChoice } from "@/features/projects/ui";
import { snippetsApi } from "./api";

/** 確かめに名前を並べる数（残りは件数だけ） */
const NAMES_SHOWN = 5;

const KEEP: SnippetGroupRemoval["kind"] = "keep";
const DELETE: SnippetGroupRemoval["kind"] = "delete";

const namesOf = (snippets: readonly SnippetInGroup[]): string => {
  const names = snippets.slice(0, NAMES_SHOWN).map((s) => `「${s.name}」`);
  return names.join("") + (snippets.length > NAMES_SHOWN ? ` ほか ${snippets.length - NAMES_SHOWN} 件` : "");
};

export const snippetGroupDeleteChoice: ProjectGroupDeleteChoice = {
  key: SNIPPET_GROUP_REMOVAL_KEY,
  ask: async (group, empty) => {
    const snippets = await snippetsApi("GET /api/snippets/in-group/:groupId", { params: { groupId: group.id } });
    if (snippets.length === 0) return null;
    const shared = snippets.some((s) => s.shared) ? "\nほかのグループやプロジェクトでも使っている定型文は、削除を選んでも消さず、このグループだけを外します。" : "";
    return {
      select: {
        label: "このグループの定型文",
        options: [
          { value: KEEP, label: empty ? "使うプロジェクトなしで残す" : "いま入っているプロジェクトで使い続ける" },
          { value: DELETE, label: "定型文も削除する" },
        ],
        initial: KEEP,
      },
      message: `このグループで使う定型文が ${snippets.length} 件あります: ${namesOf(snippets)}${shared}`,
      // ほかでも使うもの（消さないと見せたもの）は入れない。確かめを出している間に、このグループだけで使うものに変わったら、コアが断る
      valueOf: (selected): SnippetGroupRemoval => (selected === DELETE ? { kind: "delete", seen: snippets.filter((s) => !s.shared).map((s) => s.id) } : { kind: "keep" }),
    };
  },
};
