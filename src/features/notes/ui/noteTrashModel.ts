// ゴミ箱に入れるものと組のファイル（会議の録音の音声）の扱い（純粋な関数）: 組のノートと一緒に入れるファイルは、ノートといっしょに入る（コアが組で動かす）ので
// 別に入れず確かめもしない。組のノートを残してファイルだけを入れるときは、ノートの時刻から再生できなくなると確かめる
import { baseName, isUnder } from "@shared/foundation/path";

/** 組のファイルの扱い: rest は入れるもの（ノートといっしょに入るファイルを除く）、warning は確かめに添える文（なければ null） */
export function companionTrashPlan<T extends { path: string; dir: boolean }>(
  targets: readonly T[],
  companionOf: ReadonlyMap<string, string | null>,
): { rest: T[]; warning: string | null } {
  // ノートといっしょに入る = 組のノートそのもの、か、それを含むフォルダも入れる
  const withNote = (note: string) => targets.some((t) => (t.dir ? isUnder(note, t.path) : t.path === note));
  const lonelyNotes: string[] = [];
  const rest = targets.filter((t) => {
    const note = t.dir ? null : (companionOf.get(t.path) ?? null);
    if (note === null) return true;
    if (withNote(note)) return false;
    if (!lonelyNotes.includes(note)) lonelyNotes.push(note);
    return true;
  });
  const warning = lonelyNotes.length === 0 ? null : `${lonelyNotes.map((n) => `「${baseName(n)}」`).join("・")}の時刻から再生できなくなります。`;
  return { rest, warning };
}
