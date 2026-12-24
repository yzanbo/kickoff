// ⌘K の「操作」のピル（名前の仲間）の行: コマンドの表の group を持つコマンド。登録の宣言は ./commandSources.ts
import { useState } from "react";
import { paletteCommands, runCommand } from "@/foundation/ui/commands";
import type { PaletteItem } from "./paletteItem";
import { EMPTY_ROWS, type PaletteRows } from "./sources";

/**
 * 操作の行（何か入力したときだけ。名前はコマンドの名前、探す言葉（keywords）はほかの言い方、group は右の薄い文、右端にいまのキー）。
 * 相手を持つ操作（いま見ているチャットに効く・開き直すタブ）は、名前の後ろに相手を添え、選んだらその相手に走らせる。
 * 選んだら使い方の点数に数える（何も打たないときは操作の行がないので、最近開いたものには出ない）
 */
export function useCommandItems(enabled: boolean, query: string): PaletteRows {
  // 外の値（登録したコマンド・ウィンドウの状態・ピントで決まる相手）は ⌘K を開いたとき（ピントを取る前に描く 1 回目）に読む。
  // ⌘K を開いている間はウィンドウの状態が変わらず、ピントは ⌘K にあって相手を決め直せないため
  const [listed] = useState(paletteCommands);
  if (!enabled || query.trim() === "") return EMPTY_ROWS;
  const items = listed.map(({ command: c, target }): PaletteItem => {
    const Icon = c.icon;
    // 右端にいまのキー（利用者が変えたキー・2 回押すキーも）を出し、「キーを付ける」でショートカットのこの行を開ける。照合は操作の名前だけ（相手の名前では探さない）
    // 相手ごとに行を出す操作（detail を持つ相手）は、名前はそのままで右の薄い文を相手にし、相手の名前でも絞れる
    const own = target?.detail !== undefined;
    const id = target?.key ? `${c.id}:${target.key}` : c.id;
    return {
      key: `cmd-${id}`,
      label: target && !own ? `${c.title}（${target.name}）` : c.title,
      text: c.title,
      aliases: c.keywords?.split(/\s+/).filter(Boolean),
      hint: (own ? target.detail : c.group) ?? "",
      extras: own ? [target.name] : undefined,
      icon: Icon ? <Icon size={15} /> : null,
      recent: { kind: "command", id, projectId: null },
      // 相手ごとの行のキーは相手が決める（キーの登録の一覧の外のキーなので「キーを付ける」は出さない）
      ...(own ? { keys: target.keys ? <kbd aria-hidden>{target.keys}</kbd> : null } : { keyCommand: c.id }),
      pickLabel: "実行",
      overDialog: c.overDialog,
      run: target ? target.run : () => void runCommand(c.id),
    };
  });
  return { items };
}
