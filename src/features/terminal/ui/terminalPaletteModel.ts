// ⌘K の「ターミナル」の節の計算（ターミナルのある所・最近開いたものの形）。描くのは ./paletteSource.tsx
import type { RecentRef } from "@/features/palette/ui";

/** ⌘K に出すターミナル 1 つ（タブの値から。key は裏のシェルのキー） */
export interface ShownTerminal {
  key: string;
  projectId: number;
  /** タブの名前（terminalTitle） */
  title: string;
  cwd: string;
  /** 決まったコマンドのタブならそのコマンド */
  command?: string;
}

/** ターミナルのある所（下のパネル = その欄、別ウィンドウ = そのウィンドウの ID） */
export type TerminalPlace = { kind: "bottom"; panel: string } | { kind: "window"; window: string };

/** ある所の分かったターミナル */
export interface PlacedTerminal {
  terminal: ShownTerminal;
  place: TerminalPlace;
}

/** 下のパネルの欄 1 つのターミナル */
export interface BottomTerminals {
  panel: string;
  terminals: ShownTerminal[];
}

/** ターミナルの別ウィンドウ 1 つ */
export interface TerminalWindow {
  window: string;
  terminal: ShownTerminal;
}

/** 最近開いたものの形（シェルのキーはウィンドウを移っても変わらない） */
export const terminalRecentRef = (projectId: number, key: string): RecentRef => ({ kind: "terminal", id: key, projectId });

/** 行の右に出すフォルダ（最後の名前。ホームは「~」のまま） */
export function folderTail(cwd: string): string {
  const parts = cwd.split("/").filter(Boolean);
  return parts.at(-1) ?? cwd;
}

/**
 * そのプロジェクトのターミナル（下のパネルのタブ、そのあとに別ウィンドウ）。
 * 別ウィンドウへ移している途中で同じシェルが 2 か所に見えたら、先に見つけたほうだけ
 */
export function terminalsOf(projectId: number, bottoms: readonly BottomTerminals[], windows: readonly TerminalWindow[]): PlacedTerminal[] {
  const seen = new Set<string>();
  const placed: PlacedTerminal[] = [];
  const add = (terminal: ShownTerminal, place: TerminalPlace) => {
    if (terminal.projectId !== projectId || seen.has(terminal.key)) return;
    seen.add(terminal.key);
    placed.push({ terminal, place });
  };
  for (const b of bottoms) for (const t of b.terminals) add(t, { kind: "bottom", panel: b.panel });
  for (const w of windows) add(w.terminal, { kind: "window", window: w.window });
  return placed;
}
