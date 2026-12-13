// ⌘K の「最近開いたもの」と使い方の点数を覚える所と、このウィンドウでいま見ているもの（計算は ./recentModel.ts）。
// 覚えるのは localStorage（ほかのウィンドウも同じものを見る・終了しても残る）。いま見ているものはウィンドウごと（覚えない）
import { useEffect } from "react";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { createCell, useCell } from "@/foundation/ui/store";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { addOpened, addPicked, forgetRecent, RECENT_MORE, recentKey, type RecentEntry, type RecentRef } from "./recentModel";
import { storage } from "./storage";

/** このウィンドウでいま見ているものの鍵（同じものを 2 か所で見ていれば 2 つ。何も打たないときの「最近開いたもの」から除く） */
const shownCell = createCell<readonly string[]>([]);

/** 開いたことを覚える（何をいつ開いたかだけ。byAi は AI のツールが開いたとき） */
export function recordOpened(ref: RecentRef, { byAi = false }: { byAi?: boolean } = {}): void {
  writeSetting(storage.settings.opened, addOpened(readSetting(storage.settings.opened), ref, { now: Date.now(), byAi }));
}

/** ⌘K で打った言葉と選んだ行の組を覚える（空の言葉は覚えない） */
export function recordPicked(query: string, ref: RecentRef): void {
  writeSetting(storage.settings.picks, addPicked(readSetting(storage.settings.picks), query, recentKey(ref), Date.now()));
}

/** 最近開いたものと使い方の点数をすべて消す（並びは初めに戻る） */
export function clearRecents(): void {
  writeSetting(storage.settings.opened, []);
  writeSetting(storage.settings.picks, []);
}

/** 1 件を最近開いたものから消す（その行の使い方の点数も消す） */
export function forgetOpened(ref: RecentRef): void {
  const next = forgetRecent(readSetting(storage.settings.opened), readSetting(storage.settings.picks), recentKey(ref));
  writeSetting(storage.settings.opened, next.entries);
  writeSetting(storage.settings.picks, next.picks);
}

const withoutOne = (keys: readonly string[], key: string): readonly string[] => {
  const at = keys.indexOf(key);
  return at < 0 ? keys : [...keys.slice(0, at), ...keys.slice(at + 1)];
};

/** 見せている間は「いま見ている」にする（record なら、見せ始めたときに開いたことも覚える） */
function useShown(ref: RecentRef | null, record: boolean): void {
  const kind = ref?.kind ?? null;
  const id = ref?.id ?? null;
  const projectId = ref?.projectId ?? null;
  const worktree = ref?.worktree ?? null;
  useEffect(() => {
    if (kind === null || id === null) return;
    const opened: RecentRef = { kind, id, projectId, worktree };
    if (record) recordOpened(opened);
    const key = recentKey(opened);
    shownCell.set((keys) => [...keys, key]);
    return () => shownCell.set((keys) => withoutOne(keys, key));
  }, [kind, id, projectId, worktree, record]);
}

/**
 * そのものを描く部品（チャットの画面・ノートのタブなど）が呼ぶ: 見せ始めたとき（別のものに変わったときも）に開いたことを覚え、
 * 見せている間は「いま見ている」にする。ref が null の間（読み込み中・裏のタブ）は何もしない
 */
export const useOpenedHere = (ref: RecentRef | null): void => useShown(ref, true);

/**
 * 画面の中のもの（ファイル・コミットなど）を描く部品が呼ぶ: 見せている間は「いま見ている」にするだけで、開いたことは覚えない
 * （画面の中のものを覚えるのは、⌘K と AI のツールから開いたときだけ）
 */
export const useShownHere = (ref: RecentRef | null): void => useShown(ref, false);

/** このウィンドウでいま見ているものの鍵 */
export const useShownKeys = (): readonly string[] => useCell(shownCell);

/**
 * 最近開いたもののうち、その種類のもの（新しい順に、何も打たないときに出せる数まで）。画面の中のもの（ファイル・コミットなど）の持ち主が、
 * 探す行にないもの（ほかの作業場所・プロジェクトのもの）の行を作るのに読む。all なら覚えている全部（何も打たないときに出す行は、いま見ているもの・
 * 出せないものを除いてから数えるので、新しい順で後ろのものも出ることがある。持ち主が、探す行のうち ⌘K が引くものだけを作るのに読む）
 */
export function useRecentOf(kind: string, { all = false }: { all?: boolean } = {}): readonly RecentEntry[] {
  const [recents] = useSetting(storage.settings.opened);
  const ofKind = recents.filter((e) => e.kind === kind);
  return all ? ofKind : ofKind.slice(0, RECENT_MORE);
}
