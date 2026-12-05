import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { isComposing } from "@/foundation/ui/lib/keys";
import { commandContext, commands, readKeyOverrides, runCommandKey, type CommandContext } from "./commands";
import { editorKeyTurn, editorPlacesAt } from "./editorPlaces";

/** キーを覚える欄（ショートカットの一覧で、新しいキーを押して覚えさせる欄）に付ける印。この中で押したキーは、どこでも効くキーとして走らせない */
export const keyCaptureProps = { "data-key-capture": "" } as const;

const inKeyCapture = (e: KeyboardEvent): boolean => e.target instanceof Element && e.target.closest("[data-key-capture]") !== null;

/** どこでも効くキーは ⌘・⌃・⌥ か F のキー（それ以外のキーはエディタの中で振り分けない。文字を打つたびに一覧を引かない） */
const mayBeCommandKey = (e: KeyboardEvent): boolean => e.metaKey || e.ctrlKey || e.altKey || /^F\d+$/.test(e.key);

/** エディタの中で、捕捉の段階で振り分けを決めたキー（ふだんの段階では、どこでも効くキーを走らせない） */
const settledInEditor = new WeakSet<KeyboardEvent>();

/**
 * 殻が 1 回: window の keydown でキーの登録の一覧を引いて、どこでも効くキーを走らせる（capture の項目はほかより先に受け、受けたらほかへ渡さない = ターミナルに入れない）。
 * エディタの中では、その場所のキーのほかはエディタより先に走らせる（editorPlaces.ts）。キーを覚える欄の中のキーは、欄が覚えるので走らせない（捕捉の段階はその欄より先に来るため、ここで見分ける）
 */
export function useCommandShortcuts(window: "main" | "popout"): void {
  useWindowEvent("keydown", (e) => {
    if (inKeyCapture(e) || settledInEditor.has(e) || !runCommandKey(e, commandContext(window, e), "bubble")) return;
    e.preventDefault();
  });
  useWindowEvent(
    "keydown",
    (e) => {
      if (inKeyCapture(e)) return;
      const ctx = commandContext(window, e);
      if (!runCommandKey(e, ctx, "capture") && !runBeforeEditor(e, ctx)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
    true,
  );
}

/** エディタの中のキーを、エディタより先に、どこでも効くキーとして走らせる（走らせたら true。その場所のキー・エディタだけのキー・変換中はエディタに任せる） */
function runBeforeEditor(e: KeyboardEvent, ctx: CommandContext): boolean {
  const places = mayBeCommandKey(e) ? editorPlacesAt(e.target) : null;
  if (!places) return false;
  const turn = editorKeyTurn(e, places, commands.items(), readKeyOverrides());
  // 変換中のキーは、いままでどおりエディタのあと（ふだんの段階）で見る
  if (turn === "place" || (turn === null && isComposing(e))) return false;
  settledInEditor.add(e);
  return turn === null && runCommandKey(e, ctx, "bubble");
}
