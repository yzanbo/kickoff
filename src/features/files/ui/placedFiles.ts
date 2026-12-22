// 自分の作業場所を持つコードのタブ（placedFileTabOf）を、名前の変更・ゴミ箱に付いていかせる（ツールパネルのタブは useFileTabs.ts）
import { isUnder, remapPrefix } from "@shared/foundation/path";
import { mapTabs } from "@/features/panel/ui";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { placedFileTabOf, type FileTab } from "./fileTabs";

const inRoot = (t: FileTab, root: string): boolean => t.worktree !== undefined && workplaceKey({ projectId: t.projectId, worktree: t.worktree }) === root;

export const movedPlacedTab = ({ root, from, to }: { root: string; from: string; to: string }) => (t: FileTab): FileTab =>
  inRoot(t, root) && isUnder(t.path, from)
    ? placedFileTabOf({ projectId: t.projectId, worktree: t.worktree ?? null }, { path: remapPrefix(t.path, from, to), ...(t.line !== undefined ? { line: t.line } : {}) })
    : t;

export const trashedPlacedTab = ({ root, path }: { root: string; path: string }) => (t: FileTab): FileTab | null => (inRoot(t, root) && isUnder(t.path, path) ? null : t);

// 欄 panel のタブを、ほかのウィンドウでの変更に付いていかせる（変える前に、書きかけがないことは変えたウィンドウが確かめている）。やめるときは返り値を呼ぶ
export function followPlacedFiles(panel: string): () => void {
  const offs = [
    onWindowMessage("fileMoved", (m) => mapTabs("projectFile", movedPlacedTab(m), [panel])),
    onWindowMessage("fileTrashed", (m) => mapTabs("projectFile", trashedPlacedTab(m), [panel])),
  ];
  return () => offs.forEach((off) => off());
}
