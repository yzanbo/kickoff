// ⌘K の「操作」のピル（名前の仲間）の行: コマンドの表の group を持つコマンド。登録の宣言は ./commandSources.ts
import { useMemo } from "react";
import { paletteCommands, runCommand } from "@/foundation/ui/commands";
import type { PaletteItem } from "./paletteItem";

const NONE: readonly PaletteItem[] = [];

/**
 * 操作の行（何か入力したときだけ。名前はコマンドの名前、探す言葉（keywords）はほかの言い方、group は右の薄い文）。
 * 選んだら使い方の点数に数える（何も打たないときは操作の行がないので、最近開いたものには出ない）
 */
export function useCommandItems(enabled: boolean, query: string): readonly PaletteItem[] {
  const typed = query.trim() !== "";
  // 残す: 外の値（登録したコマンド・ウィンドウの状態）は打ち始めたときに 1 回だけ読み、同じ配列を返し続ける（⌘K へ渡すかを配列の同じさで決めるため。
  // ⌘K を開いている間はウィンドウの状態が変わらない）
  return useMemo(
    () =>
      enabled && typed
        ? paletteCommands().map((c): PaletteItem => {
            const Icon = c.icon;
            return { key: `cmd-${c.id}`, label: c.title, text: c.title, aliases: c.keywords?.split(/\s+/).filter(Boolean), hint: c.group ?? "", icon: Icon ? <Icon size={15} /> : null, recent: { kind: "command", id: c.id, projectId: null }, run: () => void runCommand(c.id) };
          })
        : NONE,
    [enabled, typed],
  );
}
