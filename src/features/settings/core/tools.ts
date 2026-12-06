// kickoff_chat のショートカットを読むツール（list_shortcuts。読むだけで、聞かずに使える）。キーを変えるのは利用者（設定の「ショートカット」の欄）
import { z } from "zod";
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import { LIST_SHORTCUTS_VIEW } from "@shared/settings/tools";
import { shortcutsText, type ShortcutsRegistry } from "./shortcuts";

/** ショートカットを読むツールの使い方（MCP の instructions として AI に渡す） */
const SHORTCUTS_INSTRUCTIONS = [
  "list_shortcuts は、Kickoff のいまのショートカット（どこでも効くキー・その場所だけで効くキー・変えられないキー。利用者が設定で変えたキーも）を、設定の「ショートカット」の欄と同じまとまりで返す。query で操作の名前・効く場所・まとまりの名前の一部か、キー（「⇧⌘U」「cmd shift u」。キーの名前だけの「K」なら ⌘K・⇧⌘K なども。1 つのキーなら、それを含む 2 回押すキーも）で絞り、changed_only で既定から変えたものだけにする。2 回押すキーは、修飾キーを 2 回は「⇧⇧」、2 つ続けるキーは「⌘K ⌘S」と書く。",
  "利用者に Kickoff のキーを聞かれたとき・Kickoff の操作を案内するときに使う（覚えている既定のキーで答えない。利用者が変えていることがある）。読むだけなので聞かずに使う。キーを変えるのは利用者（設定の「ショートカット」の欄）。",
];

/** ショートカットを読むツールの組（どのチャットにも出す。並びは kickoff_chat の画面を見る（110）の次・作業場所（130）の前） */
export function shortcutsToolGroup(shortcuts: ShortcutsRegistry): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 115,
    instructions: SHORTCUTS_INSTRUCTIONS,
    open: () => [
      defineAiTool({
        server: "kickoff_chat",
        name: LIST_SHORTCUTS_VIEW.name,
        title: LIST_SHORTCUTS_VIEW.label,
        description: "Kickoff のいまのショートカット（利用者が変えたキーも）を読む。名前・効く場所・キーで絞れる",
        input: {
          query: z.string().max(100).optional().describe("操作の名前・効く場所・まとまりの名前の一部か、キー（「⇧⌘U」「cmd shift u」）。省けば全部"),
          changed_only: z.boolean().optional().describe("true なら、利用者が既定から変えたキーだけ"),
        },
        readOnly: true,
        run: ({ query, changed_only }) => shortcutsText(shortcuts.read(), { query, changedOnly: changed_only }),
      }),
    ],
  };
}
