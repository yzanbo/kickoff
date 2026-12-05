// ファイルを戻す計画の純粋な部分: 巻き戻す範囲の控え・作業のあいだ・戻す先の木・控えなかったファイルのうち変わったもの
import type { FileSnapshotRow } from "@/features/chat/core/db/fileSnapshots";

/** 計画に要る控えの項目 */
export type SnapshotPoint = Pick<FileSnapshotRow, "kind" | "prompt_id" | "position" | "workdir" | "tree" | "skipped">;

/**
 * 巻き戻す範囲の控え（頼んだ順）: その発言で始めた作業の始めの控えから最後まで（同じ発言で始め直した作業があれば最初のもの）。
 * 作業の途中に伝えた発言は自分の作業の始めがないので、その発言より前の最後の控えが作業の始めなら、その作業の始めから。どちらでもなければ null
 */
export function pointsFrom<P extends SnapshotPoint>(points: readonly P[], target: { id: number; message_uuid?: string }): P[] | null {
  let start = target.message_uuid ? points.findIndex((p) => p.kind === "start" && p.prompt_id === target.message_uuid) : -1;
  if (start < 0) {
    const before = points.findLastIndex((p) => p.position < target.id);
    if (before >= 0 && points[before].kind === "start") start = before;
  }
  return start < 0 ? null : points.slice(start);
}

/** 作業のあいだ（その作業の始めの木 → 同じ作業場所の次の控えの木。次がなければ to は null = いまの作業場所まで） */
export interface WorkSpan {
  workdir: string;
  from: string;
  to: string | null;
}

/** 範囲の控えから作業のあいだを並べる（始めの控えが取れなかった作業は、変わったものが分からないので入れない） */
export function workSpansOf(points: readonly SnapshotPoint[]): WorkSpan[] {
  const spans: WorkSpan[] = [];
  points.forEach((p, i) => {
    if (p.kind !== "start" || !p.tree) return;
    const next = points.slice(i + 1).find((q) => q.workdir === p.workdir && q.tree);
    spans.push({ workdir: p.workdir, from: p.tree, to: next?.tree ?? null });
  });
  return spans;
}

/**
 * ほかから変わったかを見る基準の木: その作業場所の範囲の最後の控え（いまの作業場所まで見た作業のあいだがあれば null = いま）。
 * いまの中身がこれと違うファイルは、巻き戻す範囲の作業のあとで、利用者・別のチャットが変えたもの
 */
export function baselineOf(points: readonly SnapshotPoint[], spans: readonly WorkSpan[], workdir: string): string | null {
  if (spans.some((s) => s.workdir === workdir && s.to === null)) return null;
  return points.findLast((p) => p.workdir === workdir && p.tree)?.tree ?? null;
}

/**
 * 戻す先の木（パス → 木）: 作業のあいだに変わったファイルを、最初に変わった作業の始めの木に戻す（あとの作業のあいだの外で
 * ほかから変わった分を、戻すときに消さない）。changed[i] は spans[i] で変わったパス。spans は 1 つの作業場所の分
 */
export function restoreTargets(spans: readonly WorkSpan[], changed: readonly (readonly string[])[]): Map<string, string> {
  const targets = new Map<string, string>();
  spans.forEach((span, i) => {
    for (const p of changed[i] ?? []) if (!targets.has(p)) targets.set(p, span.from);
  });
  return targets;
}

/** 控えなかったファイルのうち、範囲の中で大きさか時刻が変わった・できた・消えたもの（その作業場所の、木のある控えで見る。相対パス） */
export function changedSkipped(points: readonly SnapshotPoint[], workdir: string): string[] {
  const taken = points.filter((p) => p.workdir === workdir && p.tree);
  const names = [...new Set(taken.flatMap((p) => p.skipped.map((s) => s.path)))];
  return names
    .filter((name) => {
      const marks = taken.map((p) => {
        const s = p.skipped.find((f) => f.path === name);
        return s ? `${s.size}:${s.mtime}` : "-";
      });
      return new Set(marks).size > 1;
    })
    .sort();
}
