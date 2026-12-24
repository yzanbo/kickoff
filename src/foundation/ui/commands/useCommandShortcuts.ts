import { useEffect } from "react";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { isComposing, mayBeShortcut } from "@/foundation/ui/lib/keys";
import { revealPage } from "@/foundation/ui/lib/overlays";
import { commands, entryOf, isCommand, readKeyOverrides, type CommandContext } from "./commands";
import { commandContext, runCommandKey, runRequested } from "./runCommands";
import { keyPlacesAt, partKeyTurn, partTakesFirst } from "./keyPlaces";
import { feedDoubleTap, interruptDoubleTap, pendingStep, runSequenceKey } from "./keySequences";
import { onMainCommandRequest } from "./mainWindowRequests";

/** キーを覚える欄（ショートカットの一覧で、新しいキーを押して覚えさせる欄）に付ける印。この中で押したキーは、どこでも効くキーとして走らせない */
export const keyCaptureProps = { "data-key-capture": "" } as const;

const inKeyCapture = (e: KeyboardEvent): boolean => e.target instanceof Element && e.target.closest("[data-key-capture]") !== null;

/** キーを自分で受ける部品の中で、捕捉の段階で振り分けを決めたキー（ふだんの段階では、どこでも効くキーを走らせない） */
const settledInPart = new WeakSet<KeyboardEvent>();

/**
 * 殻が 1 回: window の keydown でキーの登録の一覧を引いて、どこでも効くキーを走らせる（capture の項目はほかより先に受け、受けたらほかへ渡さない = ターミナルに入れない）。
 * キーを自分で受ける部品（エディタ・ターミナル）の中では、その場所のキーのほかは部品より先に走らせる（keyPlaces.ts）。キーを覚える欄の中のキーは、欄が覚えるので走らせない
 * （捕捉の段階はその欄より先に来るため、ここで見分ける）。メインのウィンドウは、別ウィンドウで押した本体の項目（fromPopout）も受けて走らせる。
 * 2 回押すキー（keySequences.ts）は、どこでも効くキーとその場所のキーより先に見る（2 つ続けるキーの 1 つ目・待っている間のキーは、ほかへ渡さない）。
 * ただしターミナルのシェルに送るキー（⌘ のないキー）の 1 つ目は、どこでも効くキーと同じく、部品が使わなかったときだけ見る
 */
export function useCommandShortcuts(window: "main" | "popout"): void {
  useEffect(() => {
    if (window !== "main") return;
    return onMainCommandRequest(({ id, digit }) => {
      // 頼めるのは fromPopout の項目だけ（本体の部分の開閉などを、ほかのウィンドウから動かさない）
      const entry = entryOf(id);
      if (!entry || !isCommand(entry) || entry.fromPopout !== "main") return;
      // 押した人は別ウィンドウを見ていたので、本体で開いたままの設定などは閉じて、替わった画面を見せる（書きかけを持つダイアログが残れば、runRequested が走らせない）
      if (!entry.overDialog) revealPage();
      runRequested(id, { ...commandContext(window), digit });
    });
  }, [window]);
  useWindowEvent("keydown", (e) => {
    if (inKeyCapture(e) || settledInPart.has(e)) return;
    const ctx = commandContext(window, e);
    if (!(partTakesFirst(e) && !e.defaultPrevented && runSequenceKey(e, ctx)) && !runCommandKey(e, ctx, "bubble")) return;
    e.preventDefault();
  });
  useWindowEvent(
    "keydown",
    (e) => {
      if (inKeyCapture(e)) return;
      const ctx = commandContext(window, e);
      feedDoubleTap(e, () => ctx);
      const sequence = (pendingStep.get() !== null || !partTakesFirst(e)) && runSequenceKey(e, ctx);
      if (!sequence && !runCommandKey(e, ctx, "capture") && !runBeforePart(e, ctx)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
    true,
  );
  useWindowEvent(
    "keyup",
    (e) => {
      if (!inKeyCapture(e)) feedDoubleTap(e, () => commandContext(window, e));
    },
    true,
    true,
  );
  useWindowEvent("pointerdown", interruptDoubleTap, true, true);
}

/** 部品の中のキーを、部品より先に、どこでも効くキーとして走らせる（走らせたら true。その場所のキー・部品だけのキー・変換中は部品に任せる） */
function runBeforePart(e: KeyboardEvent, ctx: CommandContext): boolean {
  const places = mayBeShortcut(e) ? keyPlacesAt(e) : null;
  if (!places) return false;
  const turn = partKeyTurn(e, places, commands.items(), readKeyOverrides());
  // 変換中のキーは、いままでどおり部品のあと（ふだんの段階）で見る
  if (turn === "place" || (turn === null && isComposing(e))) return false;
  settledInPart.add(e);
  return turn === null && runCommandKey(e, ctx, "bubble");
}
