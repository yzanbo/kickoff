// プロジェクトのグループを消すときの、そのグループの定型文の扱い（projects に登録し、グループを消すのと同じトランザクションの中で流れる）
import { z } from "zod";
import { SNIPPET_GROUP_REMOVAL_KEY, type SnippetGroupRemoval } from "@shared/snippets/types";
import type { GroupRemovalStep } from "@/features/projects/core/index";
import { Conflict } from "@/foundation/core/errors";
import type { SnippetStore } from "./db/snippets";

const removalSchema: z.ZodType<SnippetGroupRemoval> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("keep") }),
  z.object({ kind: z.literal("delete"), seen: z.array(z.number().int()) }),
]);

export function snippetGroupRemoval(snippets: Pick<SnippetStore, "inGroup" | "replaceGroup" | "delete">): GroupRemovalStep<SnippetGroupRemoval> {
  return {
    key: SNIPPET_GROUP_REMOVAL_KEY,
    parse: (value) => removalSchema.parse(value),
    run(group, { live, trashed }, value) {
      if (value?.kind === "delete") {
        const only = snippets.inGroup(group.id).filter((s) => !s.shared);
        // 確かめを出している間に足された・ほかの範囲が外れてこのグループだけになった定型文を、消すと見せないまま消さない
        if (only.some((s) => !value.seen.includes(s.id))) throw new Conflict("このグループの定型文が変わりました。もう一度確かめてから削除してください");
        for (const { id } of only) snippets.delete(id);
        snippets.replaceGroup(group.id, []);
        return;
      }
      // ゴミ箱のプロジェクトだけなら足さない（範囲がゴミ箱だけになると、定型文が一覧から消えて見える）
      snippets.replaceGroup(group.id, live.length > 0 ? [...live, ...trashed] : []);
    },
  };
}
