// 画面を開く・閉じるキーの表示（ツールバーのアイコンの説明と ⌘K の画面の行で同じ。並べ方は ./toolBarViewsModel.ts の toolViewKeysOf）
import { ariaKeysOf, commands, currentKeysOf, keyLabel, useKeyOverrides, type KeyCombo } from "@/foundation/ui/commands";
import { projectViewOf } from "@/features/projects/ui/projectViews";
import { toolViewKeysOf } from "./toolBarViewsModel";
import { toolViewCommandId, toolViewNthCommand } from "./toolViewKeys";

/** 画面を開く・閉じるキー（label は表示を「 / 」でつないだもの・aria は読み上げの aria-keyshortcuts。キーがなければどちらも null） */
export interface ToolViewKeys {
  label: string | null;
  aria: string | null;
}

/**
 * 画面ごとのキーを引く関数（利用者がキーを変えたら描き直す）。at はツールバーの並びの位置（0 から。並びにない画面は -1）、
 * closes はいま押すとツールパネルを閉じるか（開くだけのほかの操作のキーは添えない）。
 * toolBar: false はツールバーのないウィンドウ（チャット・ノートなどの別ウィンドウ）で、⌘1〜⌘9 と画面のキーは効かないので、開くだけの操作のキー（⇧⌘F）だけ
 */
export function useToolViewKeys(): (view: string, at: number, closes: boolean, options?: { toolBar?: boolean }) => ToolViewKeys {
  const overrides = useKeyOverrides();
  const keysOf = (id: string | undefined): readonly KeyCombo[] => {
    const entry = id === undefined ? undefined : commands.items().find((c) => c.id === id);
    return entry ? currentKeysOf(entry, overrides) : [];
  };
  return (view, at, closes, { toolBar = true } = {}) => {
    const nth = toolBar ? keysOf(toolViewNthCommand.value.id) : [];
    const own = toolBar ? keysOf(toolViewCommandId(view)) : [];
    const combos = toolViewKeysOf({ nth, at, own, open: keysOf(projectViewOf(view)?.openCommand), closes });
    return { label: combos.length > 0 ? combos.map((combo) => keyLabel(combo)).join(" / ") : null, aria: ariaKeysOf(combos) };
  };
}
