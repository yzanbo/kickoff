// まとめて消した結果と、途中で終わったあとの知らせの文（純粋）
import type { StorageNotice, StorageRemoveHow } from "@shared/storage/types";
import type { StorageRemoveOutcome } from "./sources";
import type { JobState, StorageJob } from "./store";

export interface Finished {
  label: string;
  outcome: StorageRemoveOutcome;
}

/** 消し終えた結果（gone = もうなかったものは数えない） */
export function finishedNotice(how: StorageRemoveHow, finished: readonly Finished[]): StorageNotice {
  const found = finished.filter((f) => f.outcome.kind !== "gone");
  const count = (kind: StorageRemoveOutcome["kind"]) => found.filter((f) => f.outcome.kind === kind).length;
  const details = found.flatMap(({ label, outcome }) => {
    if (outcome.kind === "kept") return [{ label, reason: outcome.reason }];
    return outcome.kind === "trashed" && outcome.note ? [{ label, reason: outcome.note }] : [];
  });
  return { text: textOf(how, found.length, count("purged"), count("trashed")), details };
}

function textOf(how: StorageRemoveHow, total: number, purged: number, trashed: number): string {
  if (total === 0) return "選んだものは、もうありませんでした";
  const of = total === 1 ? "" : `${total} 件中 `;
  const n = (count: number) => (total === 1 ? "" : `${count} 件を`);
  if (purged + trashed === 0) return total === 1 ? "消せませんでした" : `${total} 件とも消せませんでした`;
  if (how === "trash") return `${of}${n(trashed)}ゴミ箱に入れました`;
  if (trashed === 0) return `${of}${n(purged)}消しました`;
  if (purged === 0) return `${of}${n(trashed)}ゴミ箱に入れました（完全には消していません）`;
  return `${of}${n(purged)}消し、${n(trashed)}ゴミ箱に入れました`;
}

/** 消している途中で Kickoff が終わったあとの知らせ（残ったものがなければ null） */
export function interruptedNotice(job: StorageJob): StorageNotice | null {
  const count = (state: JobState) => job.targets.filter((t) => t.state === state).length;
  const [trashed, waiting, purging] = [count("trashed"), count("waiting"), count("purging")];
  const left = [trashed > 0 ? `${trashed} 件がゴミ箱に` : "", waiting > 0 ? `${waiting} 件がそのまま` : ""].filter(Boolean);
  const texts = [left.length > 0 ? `${left.join("、")}残っています` : "", purging > 0 ? `${purging} 件は途中まで消えていて、元に戻せません（残りは自動で消します）` : ""].filter(Boolean);
  return texts.length === 0 ? null : { text: `前に選んだ ${job.targets.length} 件のうち、${texts.join("。")}`, details: [] };
}
